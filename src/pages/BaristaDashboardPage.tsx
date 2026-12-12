import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Download, WifiOff } from 'lucide-react'
import { getBaristaSession, isAdminSession, onBaristaAuthChange } from '../lib/baristaAuth'
import { advanceOrderStatus, deleteOrder, listOrders, subscribeToOrderFeed, OrderError } from '../lib/orders'
import { startOfBusinessDay, todayInBusinessZone } from '../lib/dailyReport'
import type { OrderStatus, OrderWithItems } from '../types/order'
import { ORDER_STATUS_LABELS_AR, nextOrderStatus } from '../types/order'
import StatusBadge from '../components/StatusBadge'
import { isSupabaseConfigured } from '../lib/supabase'
import StaffNav from '../components/StaffNav'
import OrderInvoicePrint from '../components/OrderInvoicePrint'
import OrderNotificationCenter from '../components/OrderNotificationCenter'
import ConfirmOrderDeleteDialog from '../components/ConfirmOrderDeleteDialog'
import { useOnlineStatus, useTick } from '../hooks/useOnlineStatus'
import { loadBoardSnapshot, saveBoardSnapshot } from '../lib/boardSnapshot'
import { useShop, useShopPath } from '../context/ShopContext'
import { amIPlatformAdmin, shopAccess, type ShopRole } from '../lib/staff'
import { listOpenTables, type ShopTable } from '../lib/tables'
import { confirmDeliveryOrder, getDeliveryOrderInfo, type DeliveryOrderInfo } from '../lib/delivery'
import { getOrderProofs, type OrderProof } from '../lib/orderProof'
import ProofViewer, { type ProofToShow } from '../components/ProofViewer'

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
  const [orders, setOrders] = useState<OrderWithItems[]>([])
  const [openTables, setOpenTables] = useState<ShopTable[]>([])
  const [error, setError] = useState<string | null>(null)
  // The delivery details of the orders on the board, keyed by order id. A shop with
  // delivery switched off never gets an entry here and the board is what it was.
  const [deliveryInfo, setDeliveryInfo] = useState<Record<string, DeliveryOrderInfo>>({})
  // The picture a wallet payment carries, keyed by order id. A guest who pays by
  // Vodafone Cash has already sent the money, and the order is not prepared until
  // someone has looked at the transfer.
  const [proofs, setProofs] = useState<Record<string, OrderProof>>({})
  const [proof, setProof] = useState<ProofToShow | null>(null)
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
  const focusHandled = useRef<string | null>(null)

  useEffect(() => {
    if (!focusId || !orders.length || focusHandled.current === focusId) return
    const target = orders.find((order) => order.id === focusId)
    if (!target) {
      setFocusNote(`الطلب مش على اللوحة دلوقتي — يمكن اتحرك لمرحلة مش ظاهرة هنا.`)
      return
    }
    focusHandled.current = focusId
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
      const isDelivery = (order: OrderWithItems) => (allInfo[order.id]?.channel ?? order.channel) === 'delivery'
      const board = fresh.filter((order) => !(isDelivery(order) && order.status === 'new') && order.status !== 'cancelled')
      setOrders(board)
      const kept: Record<string, DeliveryOrderInfo> = {}
      for (const order of board) if (allInfo[order.id]) kept[order.id] = allInfo[order.id]
      setDeliveryInfo(kept)
      // The transfer pictures of the orders on the board, with a signed link that lasts
      // this visit. A shop that takes no wallet payments never gets an entry here.
      setProofs(await getOrderProofs(board.map((order) => order.id)))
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
        setCheckingAuth(false)
        navigate(p('barista/login'))
        return
      }
      // The offline copy belongs to this login, so it is keyed by it as well as the shop.
      userIdRef.current = session.user.id
      const access = await shopAccess(shop.id)
      // With no connection the role cannot be asked for, and it comes back empty rather
      // than as an error. The copy remembers what this login could do last time, so the
      // navigation does not shrink to nothing offline.
      let role = access.role
      let canManage = access.canManage
      if (typeof navigator !== 'undefined' && !navigator.onLine && !role) {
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
      if (initial) {
        await refresh()
        unsubscribeFeed = subscribeToOrderFeed(refresh)
      }
    }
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

  // The first three columns always stand; the delivery stages and «مكتمل» appear
  // when something is actually in them, so a table-only shop never sees an empty
  // «في الطريق» column.
  const allColumns: OrderStatus[] = ['new', 'preparing', 'ready', 'on_the_way', 'delivered', 'completed']
  const columns = allColumns.filter((status) => ['new', 'preparing', 'ready'].includes(status) || orders.some((order) => order.status === status))

  return (
    <div className="min-h-screen bg-[#07170f] px-3 pb-3 pt-5 text-[#eef6ea] sm:px-4 sm:pb-4 sm:pt-6">
      <StaffNav admin={admin} role={role} />
      <OrderNotificationCenter orders={orders} />

      {printJob && <OrderInvoicePrint key={printJob.nonce} order={printJob.order} delivery={printJob.delivery} onDone={() => setPrintJob(null)} />}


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
            {online ? 'الطلبات مش بتتحدث' : 'مفيش نت'}
            {lastLoadedAt
              ? ` — آخر تحديث ${new Date(lastLoadedAt).toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' })}.`
              : '.'}
            {' '}اللي على الشاشة ممكن يكون قديم، متعتمدش عليه في قرار.
            {!online && ' التعديل مقفول لحد ما النت يرجع.'}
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
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {columns.map((status) => {
          const inColumn = orders.filter((o) => o.status === status)
          return (
            <div key={status} className="rounded-xl bg-white/[0.045] border border-white/5 p-3">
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
                <span className="text-[11px] text-[#eef6ea]/40">{inColumn.length}</span>
              </div>

              <div className="flex flex-col gap-2">
                {inColumn.map((order) => (
                  <div
                    key={order.id}
                    id={`board-order-${order.id}`}
                    className={`flex flex-col gap-1 rounded-2xl transition ${focusId === order.id ? 'ring-2 ring-[#8ee035] shadow-[0_0_0_5px_rgba(142,224,53,0.16)]' : ''}`}
                  >
                    <OrderCard
                      order={order}
                      delivery={deliveryInfo[order.id] ?? null}
                      proof={proofs[order.id] ?? null}
                      onShowProof={() => {
                        const shown = proofs[order.id]
                        if (shown?.url) setProof({ url: shown.url, pdf: false, label: `تحويل ${order.display_code}` })
                      }}
                      readOnly={!online}
                      onConfirm={() => void handleConfirmDelivery(order)}
                      onAdvance={() => void handleAdvance(order)}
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
            </div>
          )
        })}
      </div>

      <ProofViewer open={proof} onClose={() => setProof(null)} />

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

function OrderCard({ order, delivery, proof, onShowProof, readOnly, onConfirm, onAdvance, onPrint }: { order: OrderWithItems; delivery: DeliveryOrderInfo | null; proof: OrderProof | null; onShowProof: () => void; readOnly: boolean; onConfirm: () => void; onAdvance: () => void; onPrint: () => void }) {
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
  const canAdvance = next !== null && !waitingConfirm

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
            {item.addons?.length > 0 && <p className="mt-1 rounded-md bg-emerald-300/10 px-2 py-1 text-[11px] leading-5 text-[#c8f08a]"><span className="font-bold">الإضافات: </span>{item.addons.map((addon) => addon.name + ' (+' + addon.price + ' ج.م)').join('، ')}</p>}
            {item.notes && <p className="mt-1 rounded-md bg-[#ff9f1c]/10 px-2 py-1 text-[11px] leading-5 text-[#c8f08a]"><span className="font-bold">ملاحظات: </span>{item.notes}</p>}
          </div>
        ))}
      </div>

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

      {proof && (
        <button
          type="button"
          onClick={onShowProof}
          className="mb-2 flex w-full items-center gap-2 rounded-lg border border-[#8ee035]/40 bg-[#8ee035]/10 p-1.5 text-start print:border-black print:bg-white"
        >
          {proof.url ? (
            <img src={proof.url} alt={`صورة تحويل ${order.display_code}`} className="h-16 w-16 shrink-0 rounded-md object-cover" />
          ) : (
            <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-md bg-black/30 text-[10px] text-[#eef6ea]/60">صورة</span>
          )}
          <span className="min-w-0">
            <span className="block text-[12px] font-extrabold text-[#c8f08a]">فودافون كاش · صورة التحويل</span>
            <span className="block text-[10.5px] leading-4 text-[#eef6ea]/60">دوس تشوف الصورة قبل ما تبدأ التحضير</span>
          </span>
        </button>
      )}

      <div className="flex items-center justify-between mb-2">
        <StatusBadge status={order.status} />
        <span className="font-bold text-sm text-[#c8f08a]">{order.total_amount} ج.م</span>
      </div>

      <div className="flex gap-1.5">
        {waitingConfirm && (
          <button
            type="button"
            onClick={onConfirm}
            disabled={readOnly}
            className="flex-1 rounded-full bg-emerald-400 py-1.5 text-xs font-extrabold text-[#07170f] active:scale-95 disabled:opacity-40"
          >
            تأكيد الطلب
          </button>
        )}
        {canAdvance && advanceLabel && (
          <button
            type="button"
            onClick={onAdvance}
            disabled={readOnly}
            className="flex-1 rounded-full bg-[#8ee035] py-1.5 text-xs font-extrabold text-[#07170f] active:scale-95 disabled:opacity-40"
          >
            {advanceLabel}
          </button>
        )}
        <button
          type="button"
          onClick={onPrint}
          aria-label="تحميل الفاتورة PDF" title="تحميل الفاتورة PDF"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#07170f]/60 border border-white/10 text-[#eef6ea]/70 active:scale-95"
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
