import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowRight, Bike, Check, MapPin, Phone, ShieldAlert, X } from 'lucide-react'
import StaffNav from '../components/StaffNav'
import DriverLinkButton from '../components/DriverLinkButton'
import OfflineBanner from '../components/OfflineBanner'
import { loadAdminSnapshot, saveAdminSnapshot } from '../lib/adminCache'
import { looksOffline } from '../lib/adminQueue'
import { CONSOLE_PAGE, ConsoleGlow, ConsoleStyle, HeaderBadge, PANEL } from '../components/console'
import ConsoleSectionNav from '../components/ConsoleSectionNav'
import { getBaristaSession, isAdminSession } from '../lib/baristaAuth'
import { shopAccess, type ShopRole } from '../lib/staff'
import { cancelLiveOrder, listOrderRefunds, listOrders, markOrderRefunded, reviewOrder, OrderError } from '../lib/orders'
import { getDeliveryOrderInfo, type DeliveryOrderInfo } from '../lib/delivery'
import { getOrderProofs, type OrderProof } from '../lib/orderProof'
import { resolveWalletReceipt, shopWalletImage, shopWalletReceipts, type ShopReceipt } from '../lib/wallet'
import ProofViewer, { type ProofToShow } from '../components/ProofViewer'
import { isSupabaseConfigured } from '../lib/supabase'
import { useShop, useShopPath } from '../context/ShopContext'
import { ORDER_STATUS_LABELS_AR } from '../types/order'
import type { OrderStatus, OrderWithItems } from '../types/order'

/**
 * The cashier's review queue: every online order, before the kitchen sees it.
 *
 * An online order is placed as «جديد» and the barista board skips it until the
 * cashier confirms, so nothing is cooked for a customer nobody has checked. A
 * table order never comes through here: it goes to the board the moment it is sent.
 *
 * The decision itself is the database's: `review_order` refuses a caller who is
 * not this shop's owner or admin, and refuses an order that is not waiting.
 */
/** What the review queue saves so it can open on a phone with no connection. */
type ReviewCache = {
  role: ShopRole | null
  canReview: boolean
  orders: OrderWithItems[]
  cancelled: OrderWithItems[]
  confirmed: OrderWithItems[]
  info: Record<string, DeliveryOrderInfo>
}

export default function AdminOrdersReviewPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const p = useShopPath()
  const shop = useShop()
  const [role, setRole] = useState<ShopRole | null>(null)
  const [checking, setChecking] = useState(true)
  const [allowed, setAllowed] = useState(false)
  const [orders, setOrders] = useState<OrderWithItems[]>([])
  const [cancelled, setCancelled] = useState<OrderWithItems[]>([])
  // Confirmed online orders that the kitchen or the driver still has. They stay on this
  // page until the driver confirms delivery, so the cashier can see what was confirmed
  // and has not landed yet instead of watching the page go empty.
  const [confirmed, setConfirmed] = useState<OrderWithItems[]>([])
  const [info, setInfo] = useState<Record<string, DeliveryOrderInfo>>({})
  // The picture a wallet payment carries. The cashier confirms the money before the
  // order reaches the kitchen, so the picture belongs on this card and not only on the
  // board the order lands on afterwards.
  const [proofs, setProofs] = useState<Record<string, OrderProof>>({})
  const [proof, setProof] = useState<ProofToShow | null>(null)
  const [walletReceipts, setWalletReceipts] = useState<ShopReceipt[]>([])
  const [refunds, setRefunds] = useState<Record<string, { amount: number; refunded: boolean }>>({})
  const [walletCode, setWalletCode] = useState('')
  const [walletSearch, setWalletSearch] = useState<ShopReceipt[] | null>(null)
  const [walletReadFailed, setWalletReadFailed] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [userId, setUserId] = useState<string | null>(null)
  // True while the queue on screen is the copy this phone saved, not a live read.
  const [offline, setOffline] = useState(false)
  const [savedAt, setSavedAt] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  // A notification tap opens this page as ?focus=<order id>. The order it names is
  // brought into view and marked, and if it is no longer waiting the page says so
  // instead of looking like the alert was wrong.
  const [searchParams, setSearchParams] = useSearchParams()
  const focusParam = searchParams.get('focus')
  const [focus, setFocus] = useState<{ id: string; state: 'found' | 'handled' | 'missing'; code?: string; status?: string } | null>(null)

  const load = useCallback(async () => {
    const fresh = await listOrders()
    // An order from outside the shop is one the customer placed: delivery, or pickup
    // from the counter. Both wait for the same decision, and both are in this queue.
    // The details map is preferred because it is the fresher of the two, and the feed's
    // own channel covers an order whose details have not arrived.
    const allInfo = fresh.length ? await getDeliveryOrderInfo(fresh.map((order) => order.id)) : {}
    const channelOf = (order: OrderWithItems) => allInfo[order.id]?.channel ?? order.channel ?? null
    const online = (order: OrderWithItems) => channelOf(order) === 'delivery' || channelOf(order) === 'pickup'
    const waiting = fresh.filter((order) => order.status === 'new' && online(order))
    const inFlight = fresh.filter((order) => online(order)
      && (order.status === 'preparing' || order.status === 'ready' || order.status === 'on_the_way'))
    setConfirmed(inFlight)
    // What was turned away, newest first, with the reason it was turned away for.
    setCancelled(fresh.filter((order) => order.status === 'cancelled' && online(order)))
    setOrders(waiting)
    const kept: Record<string, DeliveryOrderInfo> = {}
    for (const order of waiting) if (allInfo[order.id]) kept[order.id] = allInfo[order.id]
    setInfo(kept)
    // A wallet transfer's picture, with a signed link that lasts this visit.
    const proofIds = [...waiting, ...inFlight, ...fresh.filter(order => order.status === 'cancelled' && online(order))].map(order => order.id)
    // Money the shop owes a guest on a cancelled wallet order, in the same place the
    // cashier already works, so it cannot be missed.
    setRefunds(await listOrderRefunds(proofIds))
    setProofs(await getOrderProofs(proofIds))
    // This read is shop-staff-only; the platform view continues to load existing orders.
    try {
      setWalletReceipts(await shopWalletReceipts(shop.id, proofIds))
      setWalletReadFailed(false)
    } catch {
      setWalletReceipts([])
      setWalletReadFailed(true)
    }

    if (!focusParam) setFocus(null)
    else {
      const target = fresh.find((order) => order.id === focusParam)
      setFocus({
        id: focusParam,
        state: waiting.some((order) => order.id === focusParam) ? 'found' : target ? 'handled' : 'missing',
        code: target?.display_code,
        status: target?.status,
      })
    }
  }, [focusParam, shop.id])

  useEffect(() => {
    let cancelled = false
    async function evaluate() {
      if (!isSupabaseConfigured) return setChecking(false)
      const session = await getBaristaSession()
      if (!session) {
        if (!cancelled) { setChecking(false); setAllowed(false); navigate('/login', { replace: true, state: { from: location.pathname } }) }
        return
      }
      // The role comes from the database, and with no connection from the copy this
      // phone saved the last time it asked. A saved answer only decides what the
      // screen shows; confirming or cancelling an order is still refused by the
      // database on its own, and is never queued.
      const access = await shopAccess(shop.id).catch(() => null)
      if (cancelled) return
      setUserId(session.user.id)
      // With no connection shopAccess answers «no role» instead of failing, so the
      // saved copy is consulted whenever the live answer does not grant the seat.
      const copy = access?.canManage ? null : loadAdminSnapshot<ReviewCache>('review', shop.id, session.user.id)
      setRole(access?.role ?? copy?.data.role ?? null)
      // The cashier's seat is the shop's owner or admin, and the platform owner
      // inside any shop. A barista never reviews.
      const canReview = Boolean(access?.canManage) || isAdminSession(session) || Boolean(copy?.data.canReview)
      setAllowed(canReview)
      setChecking(false)
      if (canReview) {
        try {
          await load()
          setError(null)
          setOffline(false)
        } catch (err) {
          const saved = loadAdminSnapshot<ReviewCache>('review', shop.id, session.user.id)
          if (saved && looksOffline(err)) {
            setOrders(saved.data.orders)
            setCancelled(saved.data.cancelled)
            setConfirmed(saved.data.confirmed)
            setInfo(saved.data.info)
            setOffline(true)
            setSavedAt(saved.at)
            setError(null)
          } else {
            setError(err instanceof OrderError ? err.userMessage : 'تعذر تحميل الطلبات')
          }
        }
      }
    }
    void evaluate()
    return () => { cancelled = true }
  }, [shop.id, load])

  // The queue keeps itself current. A customer's order lands while the page is open,
  // and a page that only read once on mount showed «0 بانتظار» a minute after an order
  // arrived. The push worker says so the moment it happens; the slow poll covers a
  // phone with no push.
  useEffect(() => {
    if (!allowed) return
    const refresh = () => { void load().catch(() => undefined) }
    const listens = typeof navigator !== 'undefined' && 'serviceWorker' in navigator
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string } | null
      if (data?.type === 'order-alert') refresh()
    }
    if (listens) navigator.serviceWorker.addEventListener('message', onMessage)
    const poll = window.setInterval(refresh, 15000)
    return () => {
      window.clearInterval(poll)
      if (listens) navigator.serviceWorker.removeEventListener('message', onMessage)
    }
  }, [allowed, load])

  // Every good read replaces the copy on the phone, so the next visit with no
  // connection opens on the queue as it last stood.
  useEffect(() => {
    if (!userId || offline) return
    if (orders.length === 0 && confirmed.length === 0 && cancelled.length === 0) return
    saveAdminSnapshot<ReviewCache>('review', shop.id, userId, {
      role,
      canReview: allowed,
      orders,
      cancelled,
      confirmed,
      info,
    })
  }, [orders, cancelled, confirmed, info, userId, offline, shop.id, role, allowed])

  // Bring the tapped order into view once it is rendered, and tell the console the
  // person is looking at it so the chime stops instead of finishing its three rounds.
  useEffect(() => {
    if (focus?.state !== 'found') return
    window.dispatchEvent(new CustomEvent('order-alert-opened', { detail: { orderId: focus.id } }))
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const timer = window.setTimeout(() => {
      document.getElementById(`order-${focus.id}`)?.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' })
    }, 150)
    return () => window.clearTimeout(timer)
  }, [focus])

  function clearFocus() {
    const next = new URLSearchParams(searchParams)
    next.delete('focus')
    setSearchParams(next, { replace: true })
  }

  async function decide(order: OrderWithItems, approve: boolean) {
    if (navigator.onLine === false) {
      setError('تأكيد الطلبات محتاج اتصال — الطلبات اللي على الشاشة دي آخر نسخة محفوظة، والتأكيد هيفتح أول ما الشبكة ترجع')
      return
    }
    let reason = ''
    if (!approve) {
      const typed = window.prompt(`هيتلغي الطلب ${order.display_code}. اكتب سبب الإلغاء — هيظهر في الطلب.`)
      if (typed === null) return
      reason = typed.trim()
      if (reason.length < 3) return setError('اكتب سبب الإلغاء الأول')
    }
    setBusy(order.id)
    setError(null)
    try {
      await reviewOrder(order.id, approve, reason)
      setNotice(approve ? `الطلب ${order.display_code} اتأكد وراح للمطبخ` : `الطلب ${order.display_code} اتلغى`)
      await load()
    } catch (err) {
      setError(err instanceof OrderError ? err.userMessage : 'تعذر تنفيذ الإجراء')
      // A refusal usually means the queue on screen is behind the database. Read it
      // again so the card shows what is actually true instead of staying on a decision
      // that can no longer be taken.
      void load().catch(() => undefined)
    } finally {
      setBusy(null)
    }
  }

  async function cancelAccepted(order: OrderWithItems) {
    const typed = window.prompt(`هيتلغي الطلب ${order.display_code} بعد ما اتأكد. اكتب سبب الإلغاء — هيظهر في الطلب.`)
    if (typed === null) return
    const reason = typed.trim()
    if (reason.length < 3) return setError('اكتب سبب الإلغاء الأول')
    setBusy(order.id)
    setError(null)
    try {
      const result = await cancelLiveOrder(order.id, reason)
      setNotice(result.refund_due
        ? `الطلب ${order.display_code} اتلغى. مطلوب ترد ${result.refund_amount} ج.م للعميل — ظاهرة تحت في «فلوس مستحقة تترد للعميل».`
        : `الطلب ${order.display_code} اتلغى.`)
      await load()
    } catch (err) {
      setError(err instanceof OrderError ? err.userMessage : 'تعذر إلغاء الطلب')
      void load().catch(() => undefined)
    } finally {
      setBusy(null)
    }
  }

  async function viewWalletReceipt(receipt: ShopReceipt) {
    setError(null)
    try {
      setProof({ url: await shopWalletImage(shop.id, receipt.reference), pdf: false, label: 'إيصال فودافون كاش' })
    } catch { setError('مقدرناش نفتح الإيصال. جرّب تاني قبل ما تأكد الطلب.') }
  }

  const unfulfilledReceipts = walletReceipts.filter(receipt => !receipt.order_id)
  // Paid in time, uploaded after the window, converted anyway. Shown on its own so the
  // owner decides whether to honour or refund it rather than never seeing it.
  const lateConverted = walletReceipts.filter(receipt => receipt.order_id && receipt.late)

  if (!isSupabaseConfigured) return <Message>المراجعة غير متاحة — لم يتم ربط قاعدة البيانات بعد</Message>
  if (checking) return <Message>جارِ التحقق من الدخول...</Message>
  if (!allowed) {
    return (
      <Message>
        <ShieldAlert className="mx-auto mb-3 h-8 w-8 text-[#ff9f1c]" aria-hidden="true" />
        <p>مراجعة طلبات الأونلاين للكاشير بس — صاحب المحل أو الإدارة</p>
        <Link to={p('barista')} className="mt-4 inline-flex rounded-full bg-[#8ee035] px-4 py-2 font-bold text-[#07170f]">العودة للطلبات</Link>
      </Message>
    )
  }

  return (
    <div dir="rtl" className={`${CONSOLE_PAGE} pf-console`}>
      <ConsoleStyle />
      <ConsoleGlow />
      <StaffNav admin role={role} />
      <main className="relative z-10 mx-auto max-w-3xl lg:max-w-5xl xl:max-w-6xl pt-4">
        {/* One thin row: what the page is, how many orders are waiting, and the way back to
            the hub. Nothing here grows with the page; it only takes colour when orders are
            actually waiting, so a quiet day costs a single line. */}
        <div
          className={`mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 ${
            orders.length ? 'rounded-xl border border-[#ff9f1c]/25 bg-[#ff9f1c]/10 px-2.5 py-1.5' : 'py-0.5'
          }`}
        >
          <h1 className="font-display text-[18px] font-bold leading-tight text-white">مراجعة طلبات الأونلاين</h1>
          <HeaderBadge tone={orders.length ? 'orange' : 'quiet'}>{orders.length} بانتظار</HeaderBadge>
          <Link
            to={p('admin/dashboard')}
            className="ms-auto inline-flex min-h-8 shrink-0 items-center gap-1 text-[11px] font-bold text-[#9fb8a8]"
          >
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            كل الأقسام
          </Link>
        </div>
        <ConsoleSectionNav current="online" back={false} />
        <ProofViewer open={proof} onClose={() => setProof(null)} />

        {role === 'owner' && walletReadFailed && (
          <p role="status" className="mb-3 rounded-lg bg-[#ff9f1c]/10 p-2 text-xs text-[#ffcf8a]">إيصالات فودافون كاش مش ظاهرة دلوقتي. اعمل تحديث قبل ما تأكد طلب محفظة.</p>
        )}
        {(role === 'owner' || role === 'admin') && !walletReadFailed && (
          <details className="my-2 rounded-lg border border-white/15 p-2 text-sm text-white">
            <summary className="cursor-pointer font-bold">دوّر على إيصال برقم الحجز</summary>
            <form className="my-2 flex gap-2" onSubmit={async event => {
              event.preventDefault()
              try { setWalletSearch(await shopWalletReceipts(shop.id, [], walletCode.trim().toUpperCase())) }
              catch { setWalletSearch(null); setError('مقدرناش ندوّر على الإيصال دلوقتي') }
            }}>
              <input aria-label="رقم الحجز" dir="ltr" className="w-28 rounded-lg border border-white/25 bg-transparent p-2 uppercase" value={walletCode} onChange={e => setWalletCode(e.target.value)} required minLength={6} maxLength={6} pattern="[A-Za-z2-9]{6}" />
              <button className="underline" type="submit">دوّر</button>
            </form>
            {walletSearch?.length === 0 && <p>مفيش إيصال بالرقم ده في المحل.</p>}
            {walletSearch?.map(row => <div key={row.reference} className="space-y-1">
              <p>رقم الحجز: <bdi className="font-mono">{row.code}</bdi></p>
              <p dir="ltr" className="break-all text-xs">{row.reference}</p>
              <button className="underline" onClick={() => void viewWalletReceipt(row)}>افتح الإيصال</button>
            </div>)}
          </details>
        )}
        {lateConverted.length > 0 && (
          <section className="my-3 space-y-2 rounded-xl border border-[#ff9f1c]/40 p-3 text-white">
            <h2 className="font-bold">إيصالات وصلت بعد المهلة واتعمل لها طلب</h2>
            <p className="text-xs text-white/70">العميل حوّل قبل ما المهلة تخلص ورفع الإيصال متأخر. راجع الإيصال وقرر تسلّمه أو ترجّعه.</p>
            {lateConverted.map(receipt => (
              <article key={receipt.reference} className="space-y-2 rounded-lg border border-white/15 p-2 text-sm">
                <p>رقم الحجز: <bdi className="font-mono font-bold">{receipt.code}</bdi> · {Number(receipt.total).toFixed(2)} ج.م</p>
                <p dir="ltr" className="break-all text-xs">{receipt.reference}</p>
                <div className="flex flex-wrap gap-3 font-bold">
                  <button className="underline" onClick={() => void viewWalletReceipt(receipt)}>افتح الإيصال</button>
                  <a className="underline" href={`tel:${receipt.phone}`}>اتصل بالعميل</a>
                </div>
              </article>
            ))}
          </section>
        )}
        {Object.entries(refunds).filter(([, row]) => !row.refunded).length > 0 && (
          <section className="my-3 space-y-2 rounded-xl border border-[#ff6b6b]/40 p-3 text-white">
            <h2 className="font-bold">فلوس مستحقة تترد للعميل</h2>
            <p className="text-xs text-white/70">طلبات محفظة اتلغت بعد ما العميل حوّل. المحل لازم يرجّع المبلغ على فودافون كاش بنفسه، وبعدها يعلّم هنا إنه رجّعه.</p>
            {Object.entries(refunds).filter(([, row]) => !row.refunded).map(([orderId, row]) => {
              const order = [...confirmed, ...cancelled].find((item) => item.id === orderId)
              const details = info[orderId]
              const phone = (details?.customer_phone ?? '').replace(/[^\d+]/g, '')
              return (
                <article key={orderId} className="space-y-1 rounded-lg border border-white/15 p-2 text-sm">
                  <p className="font-bold">{Number(row.amount)} ج.م مستحقة للعميل {details?.customer_name ?? ''}</p>
                  <p dir="ltr" className="font-mono text-xs">{order?.display_code ?? orderId}</p>
                  {phone && <a className="font-bold underline" href={`tel:${phone}`} dir="ltr">{phone}</a>}
                  <button
                    type="button"
                    disabled={busy === orderId}
                    onClick={async () => {
                      if (!window.confirm('اتأكدت إنك رجّعت المبلغ للعميل على فودافون كاش؟')) return
                      setBusy(orderId)
                      try { await markOrderRefunded(orderId); await load(); setNotice('المبلغ اتعلّم إنه اترد للعميل.') }
                      catch { setError('مقدرناش نسجل إن المبلغ اترد') }
                      finally { setBusy(null) }
                    }}
                    className="mt-1 inline-flex min-h-9 items-center rounded-full bg-[#8ee035] px-3 text-[12px] font-extrabold text-[#07170f] disabled:opacity-50"
                  >
                    رجّعت المبلغ للعميل
                  </button>
                </article>
              )
            })}
          </section>
        )}
        {unfulfilledReceipts.length > 0 && (
          <section className="my-3 space-y-2 rounded-xl border border-[#ff9f1c]/40 p-3 text-white">
            <h2 className="font-bold">إيصالات وصلت من غير طلب قابل للتنفيذ</h2>
            <p className="text-xs text-white/70">الحجوزات دي مش طلبات. راجع الإيصال واتواصل مع العميل قبل ما تعتبر الحالة خلصت.</p>
            {unfulfilledReceipts.map(receipt => (
              <article key={receipt.reference} className="space-y-2 rounded-lg border border-white/15 p-2 text-sm">
                <p>{receipt.late ? 'الإيصال وصل بعد انتهاء مهلة التحويل' : 'الإيصال وصل، والطلب ماتسجلش'}</p>
                {receipt.needs_attention && <p className="text-[#ffcf8a]">محتاج مراجعة: تحويل الطلب لطلب ماشي فشل. الإيصال محفوظ والطلب مش موجود.</p>}
                <p>رقم الحجز: <bdi className="font-mono font-bold">{receipt.code}</bdi></p>
                <p dir="ltr" className="break-all text-xs">{receipt.reference}</p>
                <p>{Number(receipt.total).toFixed(2)} ج.م · <a className="underline" href={`tel:${receipt.phone}`}><bdi>{receipt.phone}</bdi></a></p>
                <div className="flex flex-wrap gap-3 font-bold">
                  <button className="underline" onClick={() => void viewWalletReceipt(receipt)}>افتح الإيصال</button>
                  <button className="underline" disabled={busy === receipt.reference} onClick={async () => {
                    if (!window.confirm('علّم الحالة إنها اتعالجت بعد ما تراجع الإيصال وتتواصل مع العميل؟')) return
                    setBusy(receipt.reference)
                    try { await resolveWalletReceipt(shop.id, receipt.reference); await load() }
                    catch { setError('مقدرناش نسجل إن الحالة اتعالجت') }
                    finally { setBusy(null) }
                  }}>اتعالجت</button>
                </div>
              </article>
            ))}
          </section>
        )}

        {offline && (
          <OfflineBanner
            offline
            savedAt={savedAt}
            pending={0}
            failed={[]}
            syncing={false}
            keptLabel="طلبات"
            onSync={() => { void load().then(() => setOffline(false)).catch(() => undefined) }}
            onDropFailed={() => undefined}
          />
        )}

        {notice && (
          <div className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-[#8ee035]/25 bg-[#8ee035]/10 px-3 py-2 text-sm font-bold text-[#b9ef7a]">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice(null)} aria-label="إغلاق">×</button>
          </div>
        )}
        {error && (
          <div className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-[#ff9f1c]/30 bg-[#ff9f1c]/10 px-3 py-2 text-sm font-bold text-[#ffcf8a]">
            <span>{error}</span>
            <button type="button" onClick={() => setError(null)} aria-label="إغلاق">×</button>
          </div>
        )}

        {focus && focus.state !== 'found' && (
          <div className="mb-3 flex items-start justify-between gap-3 rounded-xl border border-[#8ee035]/25 bg-[#8ee035]/10 px-3 py-2 text-[12.5px] font-bold leading-6 text-[#b9ef7a]">
            <span>
              {focus.state === 'missing'
                ? `مفيش طلب بالرقم ده في المحل (${focus.code ?? 'الطلب المطلوب'}). يمكن يكون اتشال.`
                : `الطلب ${focus.code ?? ''} ${handledLabel(focus.status)} — مش بانتظار مراجعة دلوقتي.`}
            </span>
            <button type="button" onClick={clearFocus} aria-label="إغلاق" className="shrink-0 px-1">×</button>
          </div>
        )}

        {orders.length === 0 && confirmed.length === 0 && (
          <div className={`${PANEL} text-center`}>
            <Bike className="mx-auto mb-2 h-7 w-7 text-white/30" aria-hidden="true" />
            <p className="text-sm font-bold text-white/70">مفيش طلبات أونلاين بانتظار المراجعة</p>
            <p className="mt-1 text-[12px] text-white/45">أي طلب أونلاين جديد هيظهر هنا أول ما ييجي</p>
          </div>
        )}

        {confirmed.length > 0 && (
          <section className="mt-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 className="text-[13px] font-extrabold text-white">مؤكد</h2>
              <span className="text-[11px] font-bold text-white/45">
                {confirmed.length} طلب — هيفضل هنا لحد ما السواق يأكد التسليم
              </span>
            </div>
            <div className="flex flex-col gap-2">
              {confirmed.map((order) => {
                const details = info[order.id] ?? null
                const when = new Date(order.created_at).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })
                return (
                  <article key={order.id} id={`order-${order.id}`} className="rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span dir="ltr" className="font-mono text-[13px] font-bold text-[#8ee035]">{order.display_code}</span>
                      <span className="flex items-center gap-1.5">
                        <span className="rounded-md bg-[#ff9f1c]/15 px-1.5 py-0.5 text-[11px] font-extrabold text-[#ffcf8a]">
                          {ORDER_STATUS_LABELS_AR[order.status as OrderStatus] ?? order.status}
                        </span>
                        <span className="text-[11px] text-white/40">{when}</span>
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <span className="text-[12px] text-white/60">
                        {order.items.length ? `${order.items.length} صنف` : 'من غير أصناف'}
                        {details?.delivery_area ? ` · ${details.delivery_area}` : ''}
                      </span>
                      <span className="font-display text-[15px] text-[#ffcf8a]">{Number(order.total_amount)} ج.م</span>
                    </div>
                  </article>
                )
              })}
            </div>
          </section>
        )}

        <div className="flex flex-col gap-3">
          {orders.map((order) => {
            const details = info[order.id] ?? null
            const orderProof = proofs[order.id] ?? null
            const walletReceipt = walletReceipts.find(receipt => receipt.order_id === order.id)
            const isDelivery = (details?.channel ?? order.channel) === 'delivery'
            const pin = details?.customer_location
            const when = new Date(order.created_at).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })
            const wanted = details?.requested_for ? new Date(details.requested_for) : null
            const wantedText = wanted
              ? wanted.toLocaleString('ar-EG', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })
              : null
            return (
              <article
                key={order.id}
                id={`order-${order.id}`}
                className={`${PANEL} transition ${focus?.state === 'found' && focus.id === order.id ? 'ring-2 ring-[#8ee035] shadow-[0_0_0_5px_rgba(142,224,53,0.16)]' : ''}`}
              >
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span dir="ltr" className="font-mono text-[13px] font-bold text-[#8ee035]">{order.display_code}</span>
                  <span className="flex items-center gap-1.5">
                    <span className="rounded-md bg-[#ff9f1c]/15 px-1.5 py-0.5 text-[11px] font-extrabold text-[#ffcf8a]">أونلاين</span>
                    <span className="text-[11px] text-white/40">{when}</span>
                  </span>
                </div>

                <div className="mb-2 flex flex-col gap-1 text-[13px] text-white/90">
                  <p className="font-bold">{details?.customer_name ?? 'بدون اسم'}</p>
                  {details?.customer_phone && (
                    <a href={`tel:${details.customer_phone}`} className="inline-flex items-center gap-1 text-[12.5px] font-bold text-[#b9ef7a]" dir="ltr">
                      <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                      {details.customer_phone}
                    </a>
                  )}
                  {details?.customer_address && <p className="text-[12.5px] text-white/70">{details.customer_address}</p>}
                  <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-white/50">
                    {/* A pickup order has no address, no fee and no pin: it says so
                        instead of asking where to deliver it. */}
                    {isDelivery ? (
                      <>
                        {details?.delivery_area && <span>{details.delivery_area}</span>}
                        {details?.delivery_fee != null && <span>التوصيل {details.delivery_fee} ج.م</span>}
                        {wantedText && <span className="text-[#ffcf8a]">مطلوب {wantedText}</span>}
                        {pin ? (
                          <a
                            href={`https://www.google.com/maps?q=${pin.lat},${pin.lng}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-bold text-[#b9ef7a]"
                          >
                            <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                            اللوكيشن
                          </a>
                        ) : (
                          <span className="text-[#ffcf8a]">من غير لوكيشن</span>
                        )}
                      </>
                    ) : (
                      <>
                        <span className="font-bold text-[#b9ef7a]">استلام من المحل</span>
                        {wantedText && <span className="text-[#ffcf8a]">مطلوب {wantedText}</span>}
                      </>
                    )}
                  </div>
                </div>

                <div className="mb-2 flex flex-col gap-0.5">
                  {order.items.map((item) => (
                    <p key={item.id} className="text-[13px] text-white/85">
                      {item.product_name_snapshot} <span className="text-white/45">({item.size})</span> × {item.quantity}
                    </p>
                  ))}
                </div>

                {walletReceipt && <button type="button" onClick={() => void viewWalletReceipt(walletReceipt)}
                  className="mb-2 block w-full rounded-xl border border-[#8ee035]/40 bg-[#8ee035]/10 p-2 text-start text-sm font-bold text-[#b9ef7a]">
                  فودافون كاش · افتح الإيصال · <bdi>{walletReceipt.code}</bdi>
                  <span dir="ltr" className="block break-all text-xs font-normal">{walletReceipt.reference}</span>
                  {walletReceipt.late && <span className="mt-1 block text-xs text-[#ffcf8a]">الإيصال وصل بعد انتهاء مهلة التحويل. راجعه قبل التأكيد.</span>}
                </button>}

                {orderProof && (
                  <button
                    type="button"
                    onClick={() => {
                      if (orderProof.url) setProof({ url: orderProof.url, pdf: false, label: `تحويل ${order.display_code}` })
                    }}
                    className="mb-2 flex w-full items-center gap-2 rounded-xl border border-[#8ee035]/40 bg-[#8ee035]/10 p-1.5 text-start"
                  >
                    {orderProof.url ? (
                      <img src={orderProof.url} alt={`صورة تحويل ${order.display_code}`} className="h-16 w-16 shrink-0 rounded-md object-cover" />
                    ) : (
                      <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-md bg-black/30 text-[10px] text-white/60">صورة</span>
                    )}
                    <span className="min-w-0">
                      <span className="block text-[12.5px] font-extrabold text-[#b9ef7a]">فودافون كاش · صورة التحويل</span>
                      <span className="block text-[11px] leading-4 text-white/60">دوس تشوف الصورة قبل ما تأكد الطلب</span>
                    </span>
                  </button>
                )}

                <div className="mb-3 flex items-center justify-between border-t border-white/10 pt-2">
                  <span className="text-[12px] text-white/50">الإجمالي</span>
                  <span className="font-display text-lg text-[#ffcf8a]">{Number(order.total_amount)} ج.م</span>
                </div>

                {(details?.channel ?? order.channel) === 'delivery' && (
                  <DriverLinkButton orderId={order.id} status={order.status} />
                )}

                <div className="mt-2 grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2">
                  <button
                    type="button"
                    onClick={() => void cancelAccepted(order)}
                    disabled={busy === order.id}
                    className="col-span-2 inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-[#ff9f1c]/40 text-[12.5px] font-bold text-[#ffcf8a] disabled:opacity-50"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                    إلغاء الطلب بعد التأكيد
                  </button>
                  <button
                    type="button"
                    onClick={() => void decide(order, true)}
                    disabled={busy === order.id}
                    className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-[#8ee035] text-[13px] font-bold text-[#07170f] disabled:opacity-50"
                  >
                    <Check className="h-4 w-4" aria-hidden="true" />
                    تأكيد
                  </button>
                  <button
                    type="button"
                    onClick={() => void decide(order, false)}
                    disabled={busy === order.id}
                    className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-[#ff9f1c]/40 text-[13px] font-bold text-[#ffcf8a] disabled:opacity-50"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                    إلغاء
                  </button>
                </div>
              </article>
            )
          })}
        </div>
        {cancelled.length > 0 && (
          <details className="mt-4 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
            <summary className="cursor-pointer text-sm font-extrabold text-white/70">ملغي ({cancelled.length})</summary>
            <div className="mt-2 space-y-2">
              {cancelled.map((order) => (
                <div key={order.id} className="rounded-xl bg-black/25 px-3 py-2">
                  <div className="flex items-center justify-between gap-2 text-[12px] font-bold text-white/85">
                    <span dir="ltr" className="font-mono text-[#8ee035]">{order.display_code}</span>
                    <span className="text-white/45">
                      {new Date(order.created_at).toLocaleString('ar-EG', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })}
                      {' · '}
                      {Number(order.total_amount)} ج.م
                    </span>
                  </div>
                  <p className="mt-1 text-[11.5px] font-bold text-[#ffcf8a]">{order.cancel_reason || 'من غير سبب مسجل'}</p>
                </div>
              ))}
            </div>
          </details>
        )}
      </main>
    </div>
  )
}

/** How an order that is no longer waiting reads, in the words the console uses. */
function handledLabel(status?: string): string {
  if (status === 'cancelled') return 'اتلغى'
  if (status === 'confirmed' || status === 'preparing') return 'اتأكد وراح للمطبخ'
  if (status === 'ready') return 'جاهز للتسليم'
  if (status === 'completed') return 'اتسلّم خلاص'
  return 'مش بانتظار مراجعة'
}

function Message({ children }: { children: React.ReactNode }) {
  return (
    <div dir="rtl" className="flex min-h-screen flex-col items-center justify-center bg-[#07170f] px-6 text-center text-white/60">
      {children}
    </div>
  )
}
