import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Clock, Download, WifiOff } from 'lucide-react'
import { getBaristaSession, isAdminSession, onBaristaAuthChange, signOutBarista } from '../lib/baristaAuth'
import { forgetSessionAnswers } from '../lib/staff'
import { advanceOrderStatus, cancelLiveOrder, deleteOrder, listOrders, subscribeToOrderFeed, OrderError } from '../lib/orders'
import { startOfBusinessDay, todayInBusinessZone } from '../lib/dailyReport'
import type { OrderStatus, OrderWithItems } from '../types/order'
import { ORDER_STATUS_LABELS_AR, nextOrderStatus } from '../types/order'
import StatusBadge from '../components/StatusBadge'
import { isSupabaseConfigured } from '../lib/supabase'
import StaffNav from '../components/StaffNav'
import { PageHeader } from '../components/console'
import OrderInvoicePrint from '../components/OrderInvoicePrint'
import OrderNotificationCenter from '../components/OrderNotificationCenter'
import ConfirmOrderDeleteDialog from '../components/ConfirmOrderDeleteDialog'
import { useOnlineStatus, useTick } from '../hooks/useOnlineStatus'
import { loadBoardSnapshot, preloadBoardSnapshot, saveBoardSnapshot } from '../lib/boardSnapshot'
import { useShop, useShopPath } from '../context/ShopContext'
import { amIPlatformAdmin, shopAccessWithin, type ShopRole } from '../lib/staff'
import { myInvitationState, type InvitationState, type MyInvitationState } from '../lib/staffInvites'
import { listOpenTables, type ShopTable } from '../lib/tables'
import { confirmDeliveryOrder, getDeliveryOrderInfo, type DeliveryOrderInfo } from '../lib/delivery'
import { getOrderPaymentMethods, type OrderPaymentMethod } from '../lib/orderProof'

/** The button that moves an order one step, said in the shop's own words. A
 *  delivery order walks two steps further than a table order. */
function advanceLabelFor(status: OrderStatus, channel?: string | null): string | null {
  const next = nextOrderStatus(status, channel)
  if (!next) return null
  const labels: Partial<Record<OrderStatus, string>> = {
    preparing: 'ابدأ التحضير',
    ready: 'جاهز',
    on_the_way: 'في الطريق',
    delivered: 'تم التسليم',
    completed: 'تم التسليم',
  }
  return labels[next] ?? null
}

export default function BaristaDashboardPage() {
  const p = useShopPath()
  const shop = useShop()
  const [role, setRole] = useState<ShopRole | null>(null)
  const [checkingAuth, setCheckingAuth] = useState(true)
  const [authed, setAuthed] = useState(false)
  const [admin, setAdmin] = useState(false)
  // Deleting the shop's completed orders is the platform owner's control, not the
  // shop's: it destroys the shop's own history. The server refuses it for anyone
  // else, and the button is hidden so a shop owner never reaches for it.
  const [platformAdmin, setPlatformAdmin] = useState(false)
  // A login that is signed in but holds no role in this shop: what is waiting for them.
  // Kept apart from `error`, because "the owner has not confirmed you yet" is not a
  // failure of the board and must never be dressed as one.
  const [pending, setPending] = useState<MyInvitationState | null>(null)
  /** The access check, so the waiting screen can ask again without a page reload. */
  const recheckRef = useRef<() => void>(() => {})
  /** Whether the order feed is already open, so a person who was approved while the page
   *  was open gets a live board and not an empty one. */
  const subscribedRef = useRef(false)
  const [orders, setOrders] = useState<OrderWithItems[]>([])
  const [openTables, setOpenTables] = useState<ShopTable[]>([])
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  // The delivery details of the orders on the board, keyed by order id. A shop with
  // delivery switched off never gets an entry here and the board is what it was.
  const [deliveryInfo, setDeliveryInfo] = useState<Record<string, DeliveryOrderInfo>>({})
  // Which orders were paid by wallet, keyed by order id. The board is told the method
  // and nothing else: the transfer picture belongs to the cashier who checks the money,
  // and the barista has no way to reach it from here.
  const [payments, setPayments] = useState<Record<string, OrderPaymentMethod>>({})
  const [printJob, setPrintJob] = useState<{ order: OrderWithItems; delivery: DeliveryOrderInfo | null; nonce: number } | null>(null)
  // The order waiting on the delete confirmation, so the dialog owns the code typing
  // instead of a browser prompt that cannot be tapped.
  const [deleteTarget, setDeleteTarget] = useState<OrderWithItems | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  // When the board last read the shop successfully. With no connection, or a read that
  // has not landed for a minute, the orders on screen may be old, and saying so is the
  // difference between a stale board and a missed order.
  const [lastLoadedAt, setLastLoadedAt] = useState<number | null>(null)
  // True while what is on screen is the phone's own copy of the last good read rather
  // than an answer from the server. The strip above says how old it is, and nothing on
  // the board can be changed until a real read lands.
  const [fromCopy, setFromCopy] = useState(false)
  // Whose copy it is: the offline snapshot is keyed by the shop and the login together.
  const userIdRef = useRef<string | null>(null)
  const accessRef = useRef<{ role: ShopRole | null; canManage: boolean }>({ role: null, canManage: false })
  const online = useOnlineStatus()
  const clock = useTick()
  const navigate = useNavigate()

  // A notification tap opens the board as ?focus=<order id>: that order is scrolled to
  // and marked in its column, so the tap lands on the work and not just on the board.
  const [searchParams, setSearchParams] = useSearchParams()
  const focusId = searchParams.get('focus')
  const [focusNote, setFocusNote] = useState<string | null>(null)
  /** On a phone the finished lane starts folded, so it never sits between the barista and
   *  the work. From sm up the lane is always open and this is ignored. */
  const [closedOpen, setClosedOpen] = useState(false)
  /** On a phone one lane is on screen at a time; this is which one. Wide screens ignore it. */
  const [phoneTab, setPhoneTab] = useState<OrderStatus>('new')
  const focusHandled = useRef<string | null>(null)

  useEffect(() => {
    if (!focusId || !orders.length || focusHandled.current === focusId) return
    const target = orders.find((order) => order.id === focusId)
    if (!target) {
      setFocusNote(`الطلب مش على اللوحة دلوقتي — يمكن اتحرك لمرحلة مش ظاهرة هنا.`)
      return
    }
    focusHandled.current = focusId
    // On a phone the lane may not be the one on screen: bring its tab forward, or the tap
    // lands on a lane the barista cannot see.
    setPhoneTab(target.status)
    window.dispatchEvent(new CustomEvent('order-alert-opened', { detail: { orderId: focusId } }))
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const timer = window.setTimeout(() => {
      document.getElementById(`board-order-${focusId}`)?.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' })
    }, 150)
    return () => window.clearTimeout(timer)
  }, [focusId, orders])

  function clearFocus() {
    const next = new URLSearchParams(searchParams)
    next.delete('focus')
    setSearchParams(next, { replace: true })
    setFocusNote(null)
    focusHandled.current = null
  }

  const refresh = useCallback(async () => {
    try {
      // The board carries the work still in hand, plus the finished orders of the
      // trading day it is in. Yesterday's completed and delivered orders are history:
      // they live in «كل الطلبات» now, and the board is what the staff work from.
      const finalSince = startOfBusinessDay(todayInBusinessZone()).toISOString()
      const fresh = await listOrders(100, finalSince)
      // The order feed carries no channel, so the delivery details say which orders
      // came from outside. An online order waits at the cashier: the board reads only
      // what the cashier confirmed, and a cancelled order is not work either.
      const allInfo = await getDeliveryOrderInfo(fresh.map((order) => order.id))
      // Delivery and pickup are both ordered from outside the shop, and both wait at the
      // cashier before the kitchen sees them. Reading only «delivery» here left a pickup
      // order sitting on the board and in the review queue at the same time.
      const isOnline = (order: OrderWithItems) => ['delivery', 'pickup'].includes(allInfo[order.id]?.channel ?? order.channel ?? '')
      const board = fresh.filter((order) => !(isOnline(order) && order.status === 'new') && order.status !== 'cancelled')
      setOrders(board)
      const kept: Record<string, DeliveryOrderInfo> = {}
      for (const order of board) if (allInfo[order.id]) kept[order.id] = allInfo[order.id]
      setDeliveryInfo(kept)
      // The payment method of the orders on the board, so a wallet order is labelled.
      // No picture comes with it: that is the cashier's to see.
      setPayments(await getOrderPaymentMethods(board.map((order) => order.id)))
      // The open tables ride along with the feed, so the board shows who is
      // sitting down. Opening and closing a table belongs to the tables screen.
      const tables = await listOpenTables()
      setOpenTables(tables)
      setLastLoadedAt(Date.now())
      setError(null)
      setFromCopy(false)
      // Kept for the next load with no connection: this shop, this login, nothing else.
      const userId = userIdRef.current
      if (userId) {
        saveBoardSnapshot(shop.id, userId, { orders: board, deliveryInfo: kept, tables, ...accessRef.current })
      }
    } catch (err) {
      // A read that did not land is not an empty shop. The board shows the last read it
      // had, the strip above says how old it is, and every change is refused, so a press
      // can never look like it worked when nothing reached the server.
      const userId = userIdRef.current
      const copy = userId ? loadBoardSnapshot(shop.id, userId) : null
      if (copy) {
        setOrders(copy.orders)
        setDeliveryInfo(copy.deliveryInfo)
        setOpenTables(copy.tables)
        setLastLoadedAt(copy.at)
        setFromCopy(true)
        setError(null)
      } else {
        setError(err instanceof OrderError ? err.userMessage : 'تعذر تحميل الطلبات')
      }
    }
  }, [shop.id])

  useEffect(() => {
    let cancelled = false
    void amIPlatformAdmin()
      .catch(() => false)
      .then((value) => { if (!cancelled) setPlatformAdmin(value) })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    let unsubscribeFeed: (() => void) | undefined

    // Same rule as every other shop page: the shop's own role, or a platform
    // admin, which opens any shop. Re-checked on auth events and when the tab
    // comes back, so a token refresh cannot leave the board on a refusal.
    async function evaluate(initial: boolean) {
      const session = await getBaristaSession()
      setAuthed(Boolean(session))
      if (!session) {
        setAdmin(false)
        setRole(null)
        setPending(null)
        subscribedRef.current = false
        setCheckingAuth(false)
        navigate(p('barista/login'))
        return
      }
      // The offline copy belongs to this login, so it is keyed by it as well as the shop.
      userIdRef.current = session.user.id
      const access = await shopAccessWithin(shop.id)
      // With no connection the role cannot be asked for, and it comes back empty rather
      // than as an error. The copy remembers what this login could do last time, so the
      // navigation does not shrink to nothing offline.
      let role = access.role
      let canManage = access.canManage
      if (typeof navigator !== 'undefined' && !navigator.onLine && !role) {
        // The copy lives in IndexedDB, so it is fetched before it is read.
        await preloadBoardSnapshot(shop.id, session.user.id)
        const copy = loadBoardSnapshot(shop.id, session.user.id)
        if (copy) {
          role = copy.role
          canManage = canManage || copy.canManage
        }
      }
      setRole(role)
      setAdmin(isAdminSession(session) || canManage)
      accessRef.current = { role, canManage }
      setCheckingAuth(false)
      if (!role && !canManage) {
        // Signed in, but not a member of this shop yet. The board does not go on to read
        // orders it will be refused: it asks what is actually waiting for this account and
        // says that, so an invitation the owner has not confirmed never reads as a broken
        // screen. Nobody should meet a load error because of a permission they do not have.
        const waiting = await myInvitationState(shop.id).catch(() => null)
        setPending(waiting ?? { state: 'unknown' })
        return
      }
      setPending(null)
      if (initial || !subscribedRef.current) {
        await refresh()
        unsubscribeFeed?.()
        unsubscribeFeed = subscribeToOrderFeed(refresh)
        subscribedRef.current = true
      }
    }
    recheckRef.current = () => { forgetSessionAnswers(); void evaluate(false) }
    void evaluate(true)

    const unsubscribeAuth = onBaristaAuthChange(() => { void evaluate(false) })
    function onVisible() {
      if (document.visibilityState === 'visible') void evaluate(false)
    }
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      unsubscribeFeed?.()
      unsubscribeAuth()
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [navigate, refresh, p])

  // While the owner has not confirmed, the board keeps asking quietly, so the page opens
  // on its own the moment the approval lands. Nobody has to guess whether to reload.
  useEffect(() => {
    if (!pending) return
    const timer = window.setInterval(() => recheckRef.current(), 20000)
    return () => window.clearInterval(timer)
  }, [pending])

  /**
   * Offline, a press must not look like it worked. Nothing reaches the server with no
   * connection, so the board says so and leaves the card exactly as it was.
   */
  function refuseOffline(): boolean {
    if (online) return false
    setError('مفيش نت — التغيير مش هيتحفظ. جرّب أول ما النت يرجع.')
    return true
  }

  async function handleConfirmDelivery(order: OrderWithItems) {
    if (refuseOffline()) return
    try {
      await confirmDeliveryOrder(order.id)
      await refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تأكيد الطلب')
    }
  }

  async function handleAdvance(order: OrderWithItems) {
    if (refuseOffline()) return
    try {
      await advanceOrderStatus(order.id, order.status, deliveryInfo[order.id]?.channel ?? order.channel)
      refresh()
    } catch (err) {
      setError(err instanceof OrderError ? err.userMessage : 'تعذر تحديث حالة الطلب')
    }
  }

  async function handleCancel(order: OrderWithItems) {
    if (refuseOffline()) return
    const typed = window.prompt(`هيتلغي الطلب ${order.display_code}. اكتب سبب الإلغاء — هيظهر في الطلب.`)
    if (typed === null) return
    const reason = typed.trim()
    if (reason.length < 3) return setError('اكتب سبب الإلغاء الأول')
    try {
      const result = await cancelLiveOrder(order.id, reason)
      setError(null)
      setNotice(result.refund_due
        ? `الطلب ${order.display_code} اتلغى. لازم ترجّع ${result.refund_amount} ج.م للعميل — الطلب ظاهر في «فلوس مستحقة تترد للعميل» في صفحة طلبات أونلاين.`
        : `الطلب ${order.display_code} اتلغى.`)
      await refresh()
    } catch (err) {
      setError(err instanceof OrderError ? err.userMessage : 'تعذر إلغاء الطلب')
      void refresh().catch(() => undefined)
    }
  }

  async function confirmDeleteOrder() {
    if (!deleteTarget || deleting) return
    if (refuseOffline()) return
    setDeleting(true)
    setDeleteError(null)
    try {
      await deleteOrder(deleteTarget.id)
      setDeleteTarget(null)
      await refresh()
    } catch (err) {
      setDeleteError(err instanceof OrderError ? err.userMessage : 'تعذر حذف الطلب')
    } finally {
      setDeleting(false)
    }
  }

  if (!isSupabaseConfigured) {
    return <Centered>لوحة الباريستا غير متاحة — لم يتم ربط قاعدة البيانات بعد (راجع README)</Centered>
  }
  if (checkingAuth) return <Centered>جارِ التحقق من الدخول...</Centered>
  if (!authed) return <Centered>يجب تسجيل الدخول لعرض اللوحة</Centered>
  if (pending) {
    return (
      <WaitingForApproval
        state={pending}
        shopName={shop.name_ar}
        onRetry={() => recheckRef.current()}
        onSignOut={() => { void signOutBarista().then(() => navigate(p('barista/login'), { replace: true })) }}
      />
    )
  }

  // The first three columns always stand; the delivery stages and «مكتمل» appear
  // when something is actually in them, so a table-only shop never sees an empty
  // «في الطريق» column.
  const allColumns: OrderStatus[] = ['new', 'preparing', 'ready', 'on_the_way', 'delivered', 'completed']
  const columns = allColumns.filter((status) => ['new', 'preparing', 'ready'].includes(status) || orders.some((order) => order.status === status))

  return (
    <div className="min-h-screen bg-[#07170f] px-3 pb-3 pt-5 text-[#eef6ea] sm:px-4 sm:pb-4 sm:pt-6">
      <StaffNav admin={admin} role={role} shell />
      <OrderNotificationCenter orders={orders} />
      {/* Every page in the console wears the same head, the board included: the shop's band
          above the lane tabs, which stay the navigation here. */}
      <PageHeader
        brand={{ color: shop.brand_color, logo: shop.logo_url, name: shop.name_ar }}
        title="لوحة الباريستا"
        subtitle="الطلبات اللي محتاجة شغل دلوقتي، الأحدث الأول."
      />

      {printJob && <OrderInvoicePrint key={printJob.nonce} order={printJob.order} delivery={printJob.delivery} onDone={() => setPrintJob(null)} />}


      {notice && (
        <div role="status" className="mb-3 rounded-lg bg-[#8ee035]/15 px-3 py-2 text-sm font-bold text-[#c8f08a]">
          {notice}
        </div>
      )}
      {error && (
        <div className="mb-3 flex items-center justify-between gap-3 rounded-lg bg-[#ff6b6b]/15 px-3 py-2 text-sm text-[#ffb4b4]">
          <p>{error}</p>
          <button type="button" onClick={refresh} className="shrink-0 font-bold underline">
            إعادة المحاولة
          </button>
        </div>
      )}

      {(!online || fromCopy || (lastLoadedAt !== null && clock - lastLoadedAt > 60000)) && (
        <div className="mb-3 flex items-start gap-2 rounded-lg border border-line bg-white px-3 py-2 text-[12px] font-bold leading-5 text-ink" role="status">
          <WifiOff className="mt-0.5 h-4 w-4 shrink-0 text-clay-500" aria-hidden="true" />
          <p>
            {online ? 'الطلبات مش بتتحدث' : 'مفيش نت — الشاشة دي مش لايف'}
            {lastLoadedAt
              ? ` — آخر تحديث ${new Date(lastLoadedAt).toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' })}.`
              : '.'}
            {' '}اللي على الشاشة آخر حاجة وصلت للتليفون، وممكن يكون فيه طلبات جديدة مش ظاهرة.
            {!online && ' مفيش تأكيد ولا تحضير ولا إلغاء غير لما النت يرجع.'}
          </p>
        </div>
      )}

      {focusNote && (
        <div className="mb-3 flex items-start justify-between gap-3 rounded-lg bg-[#8ee035]/10 px-3 py-2 text-[12.5px] font-bold leading-6 text-[#c8f08a]">
          <p>{focusNote}</p>
          <button type="button" onClick={clearFocus} aria-label="إغلاق" className="shrink-0 px-1">×</button>
        </div>
      )}

      {openTables.length > 0 && (
        <div className="mb-4 rounded-2xl border border-white/10 bg-white/[0.045] p-3">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-bold">الطاولات المفتوحة</h2>
            <span className="text-[11px] text-[#eef6ea]/40">{openTables.length}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {openTables.map((table) => (
              <div key={table.table_number} className="flex items-center gap-2 rounded-xl bg-white/[0.06] px-2.5 py-1.5">
                <span className="text-[13px] font-bold text-[#c8f08a]">طاولة {table.table_number}</span>
                <span className="text-[11px] text-[#eef6ea]/50">{table.orders_count} طلب</span>
                {/* The table stays here after its hour - there may be an unpaid order on
                    it, and closing it is still the staff's call - but it says the guest
                    can no longer order from it until the card is scanned again. */}
                {table.session_expired && (
                  <span className="rounded-md bg-[#ff9f1c]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#ffcf8a]">انتهت جلستها</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Phone: one lane at a time behind a tab row that stays put while he scrolls a long
          lane. A tab holding new orders carries a dot and a count in the warning colour, so
          an order cannot wait unseen in a lane he is not looking at. From sm up nothing
          changes: the same lanes side by side as before. */}
      <div className="sticky top-[57px] z-20 -mx-3 mb-2 flex gap-1.5 border-b border-white/10 bg-[#07170f]/95 px-3 py-2 backdrop-blur sm:hidden">
        {columns.map((status) => {
          const count = orders.filter((order) => order.status === status).length
          const active = phoneTab === status
          const waiting = status === 'new' && count > 0
          return (
            <button
              key={status}
              type="button"
              onClick={() => { setPhoneTab(status); if (status === 'completed' || status === 'delivered') setClosedOpen(true) }}
              aria-pressed={active}
              className={
                'relative flex min-h-[44px] flex-1 shrink-0 items-center justify-center gap-1.5 rounded-full px-3 py-2 text-[13px] font-extrabold transition ' +
                (active ? 'bg-[#8ee035] text-[#07170f]' : 'bg-white/[0.06] text-white/70')
              }
            >
              {waiting && !active && (
                <span className="absolute -top-0.5 end-1.5 h-2 w-2 rounded-full bg-[#ff9f1c]" aria-hidden="true" />
              )}
              {status === 'completed' || status === 'delivered' ? 'مكتمل' : ORDER_STATUS_LABELS_AR[status]}
              <span className={active ? 'text-[#07170f]' : waiting ? 'text-[#ffcf8a]' : 'text-[#eef6ea]/40'}>{count}</span>
            </button>
          )
        })}
      </div>

      {/* Offline with nothing saved on this phone: never four empty lanes. An empty board
          reads as «مفيش شغل», and a barista would stop looking. A board that DID open from
          its copy says nothing here: the strip above already says the screen is the last
          read, and telling him there is no copy next to it was two answers to one question,
          one of them false. */}
      {!online && orders.length === 0 && !fromCopy && (
        <div role="status" className="mb-3 rounded-2xl border border-[#ff9f1c]/40 bg-[#ff9f1c]/10 p-4 text-[13px] font-bold leading-6 text-[#ffcf8a]">
          مفيش نت، ومفيش نسخة محفوظة على التليفون ده. الشاشة فاضية عشان مفيش اتصال — مش عشان مفيش طلبات.
          افتح الصفحة تاني أول ما الشبكة ترجع.
        </div>
      )}

      <div className="flex flex-col gap-3 sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
        {columns.map((status) => {
          const inColumn = orders.filter((o) => o.status === status)
          const closedLane = status === 'completed' || status === 'delivered'
          const laneOpen = closedLane ? closedOpen : true
          return (
            <div
              key={status}
              id={`board-lane-${status}`}
              className={
                'rounded-xl border border-white/5 bg-white/[0.045] p-3 ' +
                (phoneTab === status ? '' : 'hidden ') +
                'sm:block'
              }
            >
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-bold text-sm">
                  {/* The last column holds what is finished, whether it was handed over or
                      closed afterwards: one heading says both instead of two identical
                      «تم التسليم» headers. The order's own status word is untouched. */}
                  {status === 'completed' ? 'مكتمل / تم التسليم' : ORDER_STATUS_LABELS_AR[status]}
                  {(status === 'completed' || status === 'delivered') && (
                    <span className="ms-1 text-[10px] font-normal text-[#eef6ea]/40">النهارده</span>
                  )}
                </h2>
                <button
                  type="button"
                  onClick={() => closedLane && setClosedOpen((open) => !open)}
                  aria-expanded={closedLane ? closedOpen : undefined}
                  aria-controls={`board-lane-body-${status}`}
                  className="hidden items-center gap-1 text-[11px] text-[#eef6ea]/40 sm:flex"
                >
                  {inColumn.length}
                  {closedLane && <span className="sm:hidden">{closedOpen ? '▲' : '▼'}</span>}
                </button>
              </div>

              <div id={`board-lane-body-${status}`} className={`flex-col gap-2 ${laneOpen ? 'flex' : 'hidden'} sm:flex`}>
                {inColumn.map((order) => (
                  <div
                    key={order.id}
                    id={`board-order-${order.id}`}
                    className={`flex flex-col gap-1 rounded-2xl transition ${focusId === order.id ? 'ring-2 ring-[#8ee035] shadow-[0_0_0_5px_rgba(142,224,53,0.16)]' : ''}`}
                  >
                    <OrderCard
                      order={order}
                      delivery={deliveryInfo[order.id] ?? null}
                      wallet={payments[order.id]?.method === 'vodafone_cash'}
                      readOnly={!online}
                      onConfirm={() => void handleConfirmDelivery(order)}
                      onAdvance={() => void handleAdvance(order)}
                      onCancel={() => void handleCancel(order)}
                      onPrint={() => setPrintJob({ order, delivery: deliveryInfo[order.id] ?? null, nonce: Date.now() })}
                    />
                    {status === 'completed' && platformAdmin && (
                      <button type="button" disabled={!online} onClick={() => { setDeleteError(null); setDeleteTarget(order) }} className="self-end rounded-lg px-2 py-1 text-[10px] font-bold text-[#eef6ea]/30 transition hover:text-[#ff9b9b] disabled:opacity-30">حذف الطلب {order.display_code}</button>
                    )}
                  </div>
                ))}
                {inColumn.length === 0 && (
                  <p className="text-[12px] text-[#eef6ea]/30 text-center py-6">لا توجد طلبات</p>
                )}
              </div>
              {closedLane && !laneOpen && (
                <button type="button" onClick={() => setClosedOpen(true)} className="w-full rounded-lg py-2 text-center text-[12px] font-bold text-[#eef6ea]/50 sm:hidden">
                  اعرض {inColumn.length} طلب مكتمل
                </button>
              )}
            </div>
          )
        })}
      </div>

      {deleteTarget && (
        <ConfirmOrderDeleteDialog
          displayCode={deleteTarget.display_code}
          busy={deleting}
          error={deleteError}
          onClose={() => { if (!deleting) { setDeleteTarget(null); setDeleteError(null) } }}
          onConfirm={() => void confirmDeleteOrder()}
        />
      )}
    </div>
  )
}

function OrderCard({ order, delivery, wallet, readOnly, onConfirm, onAdvance, onPrint, onCancel }: { order: OrderWithItems; delivery: DeliveryOrderInfo | null; wallet: boolean; readOnly: boolean; onConfirm: () => void; onAdvance: () => void; onPrint: () => void; onCancel: () => void }) {
  const channel = delivery?.channel ?? order.channel
  const advanceLabel = advanceLabelFor(order.status, channel)
  const next = nextOrderStatus(order.status, channel)
  // A delivery order is not prepared until the staff have called the customer and
  // pressed confirm. The server refuses the move as well, so this only saves a tap.
  const waitingConfirm = Boolean(delivery) && delivery?.delivery_confirmed === false
  // A time the guest asked for. A later day is said out loud, so nobody starts
  // cooking an 8 PM order at noon.
  const wanted = delivery?.requested_for ? new Date(delivery.requested_for) : null
  const wantedTime = wanted ? wanted.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' }) : null
  const wantedDay = wanted && wanted.toDateString() !== new Date().toDateString()
    ? wanted.toLocaleDateString('ar-EG', { weekday: 'long' })
    : null
  // Never offer the step the order already stands on: on a delivered card the old
  // control repeated «تم التسليم» and looked like it did something.
  const canAdvance = next !== null && next !== order.status && !waitingConfirm
  const cancellable = !readOnly && ['new', 'preparing', 'ready', 'on_the_way'].includes(order.status)
  const guestName = delivery?.customer_name ?? null
  const guestPhone = (delivery?.customer_phone ?? '').replace(/[^\d+]/g, '')
  const canCall = /^\+?\d{7,15}$/.test(guestPhone)

  return (
    <div className="rounded-lg bg-white/[0.06] border border-white/5 p-3 print:text-black print:bg-white">
      <div className="flex items-center justify-between mb-1.5">
        <span dir="ltr" className="font-mono text-xs font-bold text-[#8ee035]">
          {order.display_code}
        </span>
        <span className="flex items-center gap-1.5">
          {delivery ? (
            <span className="rounded-md bg-[#8ee035]/20 px-1.5 py-0.5 text-[11px] font-extrabold text-[#c8f08a]">دليفري</span>
          ) : null}
          {/* A pickup order carries no delivery details at all, so without this chip the
              board would show it as an ordinary order and nobody would know the guest is
              coming to collect it. */}
          {channel === 'pickup' ? (
            <span className="rounded-md bg-[#ff9f1c]/20 px-1.5 py-0.5 text-[11px] font-extrabold text-[#ffd7a1]">استلام</span>
          ) : null}
          {wallet ? (
            <span className="rounded-md bg-[#8ee035]/15 px-1.5 py-0.5 text-[11px] font-extrabold text-[#c8f08a]">فودافون كاش</span>
          ) : null}
          {order.status === 'on_the_way' ? (
            <span className="rounded-md bg-[#ff9f1c] px-1.5 py-0.5 text-[11px] font-extrabold text-[#07170f]">في الطريق</span>
          ) : null}
          {order.table_number ? (
            <span className="rounded-md bg-[#8ee035]/15 px-1.5 py-0.5 text-[11px] font-extrabold text-[#c8f08a]">طاولة {order.table_number}</span>
          ) : null}
          <span className="text-[10.5px] text-[#eef6ea]/40">
            {new Date(order.created_at).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}
          </span>
        </span>
      </div>

      <div className="flex flex-col gap-0.5 mb-2">
        {order.items.map((item) => (
          <div key={item.id} className="text-[13px] text-[#eef6ea]/90">
            <p>{item.product_name_snapshot} <span className="text-[#eef6ea]/50">({item.size})</span> × {item.quantity}</p>
            {item.addons?.length > 0 && <p className="mt-1 rounded-md bg-emerald-300/10 px-2 py-1 text-[12px] leading-5 text-[#c8f08a]"><span className="font-bold">الإضافات: </span>{item.addons.map((addon) => addon.name + ' (+' + addon.price + ' ج.م)').join('، ')}</p>}
            {item.notes && <p className="mt-1 rounded-md bg-[#ff9f1c]/10 px-2 py-1 text-[12px] leading-5 text-[#c8f08a]"><span className="font-bold">ملاحظات: </span>{item.notes}</p>}
          </div>
        ))}
      </div>

      {(guestName || canCall) && (
        <div className="mb-1.5 text-[12px] leading-5 text-[#eef6ea]/90">
          {guestName && <span className="font-extrabold">{guestName}</span>}
          {canCall && (
            <>
              {guestName ? ' · ' : null}
              <a href={`tel:${guestPhone}`} className="font-bold text-[#8ee035] underline underline-offset-2" dir="ltr">{guestPhone}</a>
            </>
          )}
        </div>
      )}
      {delivery && delivery.channel === 'delivery' && (delivery.delivery_area || delivery.customer_address) && (
        <div className="mb-2 rounded-lg bg-[#07170f]/30 px-2 py-1 text-[11.5px] leading-5 text-[#eef6ea]/80">
          {delivery.delivery_area && <span className="font-bold">{delivery.delivery_area}</span>}
          {delivery.delivery_area && delivery.customer_address ? ' · ' : null}
          {delivery.customer_address && <span>{delivery.customer_address}</span>}
        </div>
      )}
      {delivery && (
        <div className="mb-2 rounded-lg bg-[#07170f]/40 px-2 py-1.5 text-[11.5px] leading-5 text-[#eef6ea]/85">
          {waitingConfirm && <p className="mb-1 rounded-md bg-amber-300/20 px-1.5 py-0.5 text-[10.5px] font-extrabold text-amber-100">بانتظار تأكيد العميل</p>}
          <p className="text-[#eef6ea]/60">
            {delivery.delivery_fee ? 'توصيل ' + delivery.delivery_fee + ' ج.م' : 'من غير أجرة توصيل'}
            {delivery.payment_method === 'vodafone_cash' ? ' · فودافون كاش' : ' · كاش'}
          </p>
          {wantedTime && (
            <p className="mt-1 rounded-md bg-[#8ee035]/15 px-1.5 py-0.5 text-[11px] font-extrabold text-[#c8f08a]">
              مطلوب الساعة {wantedTime}{wantedDay ? ' — ' + wantedDay : ''}
            </p>
          )}
        </div>
      )}

      <div className="flex items-center justify-between mb-2">
        <StatusBadge status={order.status} />
        <span className="text-[16px] font-extrabold leading-6 text-[#c8f08a]">{order.total_amount} ج.م</span>
      </div>

      <div className="flex gap-1.5">
        {waitingConfirm && (
          <button
            type="button"
            onClick={onConfirm}
            disabled={readOnly}
            className="flex min-h-[44px] flex-1 items-center justify-center rounded-full bg-[#8ee035] px-3 text-[13px] font-extrabold text-[#07170f] active:scale-95 disabled:opacity-40"
          >
            تأكيد الطلب
          </button>
        )}
        {canAdvance && advanceLabel && (
          <button
            type="button"
            onClick={onAdvance}
            disabled={readOnly}
            className="flex min-h-[44px] flex-1 items-center justify-center rounded-full bg-[#8ee035] px-3 text-[13px] font-extrabold text-[#07170f] active:scale-95 disabled:opacity-40"
          >
            {advanceLabel}
          </button>
        )}
        {cancellable && (
          <button
            type="button"
            onClick={onCancel}
            className="flex min-h-[44px] shrink-0 items-center justify-center rounded-full border border-[#ff9f1c]/40 px-3 text-[12px] font-extrabold text-[#ffcf8a] active:scale-95"
          >
            إلغاء
          </button>
        )}
        <button
          type="button"
          onClick={onPrint}
          aria-label="تحميل الفاتورة PDF" title="تحميل الفاتورة PDF"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/10 bg-[#07170f]/60 text-[#eef6ea]/70 active:scale-95"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}

function Centered({ children }: { children: ReactNode }) {
  return <div className="min-h-screen flex items-center justify-center px-6 text-center text-[#eef6ea]/70 text-sm">{children}</div>
}

/**
 * What a signed-in person sees when the shop has not confirmed them as staff yet. It is
 * deliberately not a refusal and not a load error: it says which of the states this is
 * (waiting on the owner, invitation not accepted, expired, revoked, or none at all) and
 * what to do about it. The board opens by itself once the approval lands.
 */
function WaitingForApproval({ state, shopName, onRetry, onSignOut }: {
  state: MyInvitationState
  shopName: string
  onRetry: () => void
  onSignOut: () => void
}) {
  const copy: Record<InvitationState, { title: string; body: string }> = {
    waiting: {
      title: 'لسه مستني تأكيد صاحب المحل',
      body: `دخلت بحسابك، ودعوتك لـ${shopName} وصلت. صاحب المحل لسه ما أكدش إنك موظف، وأول ما يوافق اللوحة هتفتح لوحدها.`,
    },
    invited: {
      title: 'عندك دعوة لسه ما اتقبلتش',
      body: `في دعوة لـ${shopName} على الإيميل ده لسه ما اتقبلتش. افتح لينك الدعوة اللي وصلك عشان تكمّل، وبعدها صاحب المحل هو اللي بيأكد.`,
    },
    expired: {
      title: 'الدعوة انتهت مدتها',
      body: `دعوتك لـ${shopName} كان صلاحيتها ٢٤ ساعة وخلصت. كلّم صاحب المحل يبعتلك دعوة جديدة على نفس الإيميل.`,
    },
    revoked: {
      title: 'الدعوة اتلغت',
      body: `صاحب المحل لغى الدعوة بتاعتك لـ${shopName}. لو ده مش مقصود، كلّمه.`,
    },
    approved: {
      title: 'صاحب المحل أكدك',
      body: `التأكيد وصل، بس صلاحيات الحساب لسه ما اتحدثتش. جرّب تحديث الصفحة بعد لحظة.`,
    },
    no_email: {
      title: 'أكد إيميلك الأول',
      body: `عشان نعرف دعوتك، لازم الإيميل بتاع الحساب ده يكون متأكد.`,
    },
    unknown: {
      title: 'مش قادرين نتأكد من حالة الدعوة',
      body: `النت أو السيرفر مش راضي يرد. جرّب «إعادة المحاولة»، ولو فضلت كده كلّم صاحب المحل يتأكد من دعوتك.`,
    },
    no_shop: {
      title: 'المحل مش موجود',
      body: `مش لاقيين المحل ده. اتأكد من اللينك اللي جيت منه.`,
    },
    none: {
      title: `الحساب ده مش موظف في ${shopName}`,
      body: `مفيش دعوة على الإيميل ده للمحل. لو صاحب المحل بعتلك دعوة، اتأكد إنك داخل بنفس الإيميل اللي وصله.`,
    },
  }
  const said = copy[state.state] ?? copy.none
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#07170f] px-4 py-10 text-[#eef6ea]">
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-white/[0.045] p-5">
        <div className="mb-3 flex items-center gap-2">
          <Clock className="h-5 w-5 shrink-0 text-[#8ee035]" aria-hidden="true" />
          <h1 className="text-[17px] font-bold leading-7">{said.title}</h1>
        </div>
        <p className="text-[13.5px] leading-6 text-[#cfe3d3]">{said.body}</p>
        {state.state === 'waiting' && (
          <p className="mt-3 text-[12.5px] leading-5 text-[#9db3a4]">الصفحة بتتحقق لوحدها كل شوية — مش محتاج تعمل حاجة.</p>
        )}
        <div className="mt-5 flex items-center gap-3">
          <button
            type="button"
            onClick={onRetry}
            className="rounded-lg bg-[#8ee035] px-4 py-2 text-[13px] font-bold text-[#07170f]"
          >
            إعادة المحاولة
          </button>
          <button type="button" onClick={onSignOut} className="text-[13px] font-bold text-[#eef6ea]/70 underline">
            تسجيل الخروج
          </button>
        </div>
      </div>
    </div>
  )
}
