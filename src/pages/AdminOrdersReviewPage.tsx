import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bike, Check, MapPin, Phone, ShieldAlert, X } from 'lucide-react'
import StaffNav from '../components/StaffNav'
import DriverLinkButton from '../components/DriverLinkButton'
import { CONSOLE_PAGE, ConsoleGlow, ConsoleStyle, HeaderBadge, PageHeader, PANEL } from '../components/console'
import ConsoleSectionNav from '../components/ConsoleSectionNav'
import { getBaristaSession, isAdminSession } from '../lib/baristaAuth'
import { shopAccess, type ShopRole } from '../lib/staff'
import { listOrders, reviewOrder, OrderError } from '../lib/orders'
import { getDeliveryOrderInfo, type DeliveryOrderInfo } from '../lib/delivery'
import { isSupabaseConfigured } from '../lib/supabase'
import { useShop, useShopPath } from '../context/ShopContext'
import type { OrderWithItems } from '../types/order'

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
export default function AdminOrdersReviewPage() {
  const p = useShopPath()
  const shop = useShop()
  const [role, setRole] = useState<ShopRole | null>(null)
  const [checking, setChecking] = useState(true)
  const [allowed, setAllowed] = useState(false)
  const [orders, setOrders] = useState<OrderWithItems[]>([])
  const [cancelled, setCancelled] = useState<OrderWithItems[]>([])
  const [info, setInfo] = useState<Record<string, DeliveryOrderInfo>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const load = useCallback(async () => {
    const fresh = await listOrders()
    // The feed carries no channel, so the delivery details say which orders came from
    // outside. Newest first, and only the ones still waiting for a decision.
    const allInfo = fresh.length ? await getDeliveryOrderInfo(fresh.map((order) => order.id)) : {}
    const waiting = fresh.filter((order) => order.status === 'new' && allInfo[order.id]?.channel === 'delivery')
    // What was turned away, newest first, with the reason it was turned away for.
    setCancelled(fresh.filter((order) => order.status === 'cancelled' && allInfo[order.id]?.channel === 'delivery'))
    setOrders(waiting)
    const kept: Record<string, DeliveryOrderInfo> = {}
    for (const order of waiting) if (allInfo[order.id]) kept[order.id] = allInfo[order.id]
    setInfo(kept)
  }, [])

  useEffect(() => {
    let cancelled = false
    async function evaluate() {
      if (!isSupabaseConfigured) return setChecking(false)
      const session = await getBaristaSession()
      if (!session) {
        if (!cancelled) { setChecking(false); setAllowed(false) }
        return
      }
      const access = await shopAccess(shop.id)
      if (cancelled) return
      setRole(access.role)
      // The cashier's seat is the shop's owner or admin, and the platform owner
      // inside any shop. A barista never reviews.
      const canReview = access.canManage || isAdminSession(session)
      setAllowed(canReview)
      setChecking(false)
      if (canReview) {
        try {
          await load()
          setError(null)
        } catch (err) {
          setError(err instanceof OrderError ? err.userMessage : 'تعذر تحميل الطلبات')
        }
      }
    }
    void evaluate()
    return () => { cancelled = true }
  }, [shop.id, load])

  async function decide(order: OrderWithItems, approve: boolean) {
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
    } finally {
      setBusy(null)
    }
  }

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
      <main className="relative z-10 mx-auto max-w-3xl pt-4">
        <PageHeader
          title="مراجعة طلبات الأونلاين"
          subtitle="الطلب ما بيوصلش للمطبخ غير لما تأكده هنا."
          badge={<HeaderBadge tone={orders.length ? 'orange' : 'quiet'}>{orders.length} بانتظار المراجعة</HeaderBadge>}
        />
        <ConsoleSectionNav current="online" />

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

        {orders.length === 0 && (
          <div className={`${PANEL} text-center`}>
            <Bike className="mx-auto mb-2 h-7 w-7 text-white/30" aria-hidden="true" />
            <p className="text-sm font-bold text-white/70">مفيش طلبات أونلاين بانتظار المراجعة</p>
            <p className="mt-1 text-[12px] text-white/45">أي طلب أونلاين جديد هيظهر هنا أول ما ييجي</p>
          </div>
        )}

        <div className="flex flex-col gap-3">
          {orders.map((order) => {
            const details = info[order.id] ?? null
            const pin = details?.customer_location
            const when = new Date(order.created_at).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })
            const wanted = details?.requested_for ? new Date(details.requested_for) : null
            const wantedText = wanted
              ? wanted.toLocaleString('ar-EG', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })
              : null
            return (
              <article key={order.id} className={PANEL}>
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
                  </div>
                </div>

                <div className="mb-2 flex flex-col gap-0.5">
                  {order.items.map((item) => (
                    <p key={item.id} className="text-[13px] text-white/85">
                      {item.product_name_snapshot} <span className="text-white/45">({item.size})</span> × {item.quantity}
                    </p>
                  ))}
                </div>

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

function Message({ children }: { children: React.ReactNode }) {
  return (
    <div dir="rtl" className="flex min-h-screen flex-col items-center justify-center bg-[#07170f] px-6 text-center text-white/60">
      {children}
    </div>
  )
}
