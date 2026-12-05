import { useCallback, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronLeft, ClipboardList, Download } from 'lucide-react'
import TableStateDialog from '../components/TableStateDialog'
import { getBaristaSession, isAdminSession, onBaristaAuthChange } from '../lib/baristaAuth'
import { advanceOrderStatus, deleteCompletedOrders, listOrders, subscribeToOrderFeed, OrderError } from '../lib/orders'
import type { OrderStatus, OrderWithItems } from '../types/order'
import { ORDER_STATUS_LABELS_AR, ORDER_STATUS_SEQUENCE } from '../types/order'
import StatusBadge from '../components/StatusBadge'
import { isSupabaseConfigured } from '../lib/supabase'
import StaffNav from '../components/StaffNav'
import DailyOrderReport from '../components/DailyOrderReport'
import OrderInvoicePrint from '../components/OrderInvoicePrint'
import OrderNotificationCenter from '../components/OrderNotificationCenter'
import { useShop, useShopPath } from '../context/ShopContext'
import { shopAccess, type ShopRole } from '../lib/staff'
import { closeTable, listOpenTables, TableError, type ShopTable } from '../lib/tables'

const ADVANCE_LABEL: Record<OrderStatus, string | null> = {
  new: 'ابدأ التحضير',
  preparing: 'جاهز',
  ready: 'تم التسليم',
  completed: null,
}

export default function BaristaDashboardPage() {
  const p = useShopPath()
  const shop = useShop()
  const [role, setRole] = useState<ShopRole | null>(null)
  const [checkingAuth, setCheckingAuth] = useState(true)
  const [authed, setAuthed] = useState(false)
  const [admin, setAdmin] = useState(false)
  const [orders, setOrders] = useState<OrderWithItems[]>([])
  const [openTables, setOpenTables] = useState<ShopTable[]>([])
  const [closingTable, setClosingTable] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [showReport, setShowReport] = useState(false)
  const [printJob, setPrintJob] = useState<{ order: OrderWithItems; nonce: number } | null>(null)
  const navigate = useNavigate()

  const refresh = useCallback(async () => {
    try {
      const fresh = await listOrders()
      setOrders(fresh)
      // The open tables ride along with the feed, so the board shows who is
      // sitting down and can close a table once the guests leave.
      setOpenTables(await listOpenTables())
      setError(null)
    } catch (err) {
      setError(err instanceof OrderError ? err.userMessage : 'تعذر تحميل الطلبات')
    }
  }, [])

  const handleCloseTable = useCallback(async (tableNumber: number) => {
    setClosingTable(null)
    try {
      await closeTable(tableNumber)
      await refresh()
    } catch (err) {
      setError(err instanceof TableError ? err.userMessage : 'تعذر إغلاق الطاولة')
    }
  }, [refresh])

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
      const access = await shopAccess(shop.id)
      setRole(access.role)
      setAdmin(isAdminSession(session) || access.canManage)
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

  async function handleAdvance(order: OrderWithItems) {
    try {
      await advanceOrderStatus(order.id, order.status)
      refresh()
    } catch (err) {
      setError(err instanceof OrderError ? err.userMessage : 'تعذر تحديث حالة الطلب')
    }
  }

  async function handleDeleteCompleted() {
    if (!window.confirm('هل أنت متأكد من حذف جميع الطلبات المكتملة؟ لا يمكن التراجع عن هذا الإجراء.')) return
    try {
      const removed = await deleteCompletedOrders()
      await refresh()
      window.alert(`تم حذف ${removed} طلب مكتمل`)
    } catch (err) {
      setError(err instanceof OrderError ? err.userMessage : 'تعذر حذف الطلبات المكتملة')
    }
  }

  if (!isSupabaseConfigured) {
    return <Centered>لوحة الباريستا غير متاحة — لم يتم ربط قاعدة البيانات بعد (راجع README)</Centered>
  }
  if (checkingAuth) return <Centered>جارِ التحقق من الدخول...</Centered>
  if (!authed) return <Centered>يجب تسجيل الدخول لعرض اللوحة</Centered>

  const columns: OrderStatus[] = ['new', 'preparing', 'ready', 'completed']

  return (
    <div className="min-h-screen bg-teal-950 px-3 pb-3 pt-5 text-cream sm:px-4 sm:pb-4 sm:pt-6">
      <StaffNav admin={admin} role={role} />
      <OrderNotificationCenter orders={orders} />

      {printJob && <OrderInvoicePrint key={printJob.nonce} order={printJob.order} onDone={() => setPrintJob(null)} />}

      {showReport ? (
        <div className="mx-auto mt-4 max-w-6xl"><DailyOrderReport onClose={() => setShowReport(false)} /></div>
      ) : (
      <>
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-stretch sm:justify-between">
        <button
          type="button"
          onClick={() => setShowReport(true)}
          className="flex min-h-12 w-full items-center justify-between gap-3 rounded-2xl border border-gold-300/70 bg-gold-400 px-3 py-2 text-right text-teal-950 shadow-[0_6px_16px_rgba(0,0,0,0.22)] transition active:scale-[0.99] sm:w-auto sm:min-w-[19rem]"
        >
          <span className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-teal-950/10">
              <ClipboardList className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-bold leading-tight">تقرير الطلبات اليومي</span>
              <span className="mt-0.5 block truncate text-[11px] font-normal leading-tight text-teal-950/70">عدد الطلبات والإجمالي لليوم</span>
            </span>
          </span>
          <ChevronLeft className="h-4 w-4 shrink-0 opacity-60" aria-hidden="true" />
        </button>
        {admin && <button type="button" onClick={() => void handleDeleteCompleted()} className="min-h-12 w-full rounded-2xl border border-clay-500/50 px-4 text-xs font-bold text-clay-500 hover:bg-clay-500/10 sm:w-auto">حذف كل الطلبات المكتملة</button>}
      </div>

      {error && (
        <div className="mb-3 flex items-center justify-between gap-3 rounded-lg bg-clay-500/15 px-3 py-2 text-sm text-clay-500">
          <p>{error}</p>
          <button type="button" onClick={refresh} className="shrink-0 font-bold underline">
            إعادة المحاولة
          </button>
        </div>
      )}

      {openTables.length > 0 && (
        <div className="mb-4 rounded-2xl border border-white/10 bg-teal-900/60 p-3">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-bold">الطاولات المفتوحة</h2>
            <span className="text-[11px] text-cream/40">{openTables.length}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {openTables.map((table) => (
              <div key={table.table_number} className="flex items-center gap-2 rounded-xl bg-teal-800/70 px-2.5 py-1.5">
                <span className="text-[13px] font-bold text-gold-200">طاولة {table.table_number}</span>
                <span className="text-[11px] text-cream/50">{table.orders_count} طلب</span>
                <button
                  type="button"
                  onClick={() => setClosingTable(table.table_number)}
                  aria-label={`إغلاق طاولة ${table.table_number}`}
                  className="rounded-full border border-clay-500/50 px-2 py-0.5 text-[11px] font-extrabold text-clay-200 active:scale-95"
                >
                  إغلاق الطاولة
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {columns.map((status) => {
          const inColumn = orders.filter((o) => o.status === status)
          return (
            <div key={status} className="rounded-xl bg-teal-900/60 border border-white/5 p-3">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-bold text-sm">{ORDER_STATUS_LABELS_AR[status]}</h2>
                <span className="text-[11px] text-cream/40">{inColumn.length}</span>
              </div>

              <div className="flex flex-col gap-2">
                {inColumn.map((order) => (
                  <OrderCard key={order.id} order={order} onAdvance={() => handleAdvance(order)} onPrint={() => setPrintJob({ order, nonce: Date.now() })} />
                ))}
                {inColumn.length === 0 && (
                  <p className="text-[12px] text-cream/30 text-center py-6">لا توجد طلبات</p>
                )}
              </div>
            </div>
          )
        })}
      </div>
      </>
      )}

      {closingTable !== null && (
        <TableStateDialog
          tableNumber={closingTable}
          mode="close"
          onCancel={() => setClosingTable(null)}
          onConfirm={() => void handleCloseTable(closingTable)}
        />
      )}
    </div>
  )
}

function OrderCard({ order, onAdvance, onPrint }: { order: OrderWithItems; onAdvance: () => void; onPrint: () => void }) {
  const advanceLabel = ADVANCE_LABEL[order.status]
  const nextIndex = ORDER_STATUS_SEQUENCE.indexOf(order.status) + 1
  const canAdvance = nextIndex < ORDER_STATUS_SEQUENCE.length

  return (
    <div className="rounded-lg bg-teal-800/60 border border-white/5 p-3 print:text-black print:bg-white">
      <div className="flex items-center justify-between mb-1.5">
        <span dir="ltr" className="font-mono text-xs font-bold text-gold-300">
          {order.display_code}
        </span>
        <span className="flex items-center gap-1.5">
          {order.table_number ? (
            <span className="rounded-md bg-gold-300/20 px-1.5 py-0.5 text-[11px] font-extrabold text-gold-200">طاولة {order.table_number}</span>
          ) : null}
          <span className="text-[10.5px] text-cream/40">
            {new Date(order.created_at).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}
          </span>
        </span>
      </div>

      <div className="flex flex-col gap-0.5 mb-2">
        {order.items.map((item) => (
          <div key={item.id} className="text-[13px] text-cream/90">
            <p>{item.product_name_snapshot} <span className="text-cream/50">({item.size})</span> × {item.quantity}</p>
            {item.addons?.length > 0 && <p className="mt-1 rounded-md bg-emerald-300/10 px-2 py-1 text-[11px] leading-5 text-emerald-100"><span className="font-bold">الإضافات: </span>{item.addons.map((addon) => addon.name + ' (+' + addon.price + ' ج.م)').join('، ')}</p>}
            {item.notes && <p className="mt-1 rounded-md bg-gold-300/10 px-2 py-1 text-[11px] leading-5 text-gold-200"><span className="font-bold">ملاحظات: </span>{item.notes}</p>}
          </div>
        ))}
      </div>

      <div className="flex items-center justify-between mb-2">
        <StatusBadge status={order.status} />
        <span className="font-bold text-sm text-gold-200">{order.total_amount} ج.م</span>
      </div>

      <div className="flex gap-1.5">
        {canAdvance && advanceLabel && (
          <button
            type="button"
            onClick={onAdvance}
            className="flex-1 rounded-full bg-gold-400 py-1.5 text-xs font-bold text-teal-950 active:scale-95"
          >
            {advanceLabel}
          </button>
        )}
        <button
          type="button"
          onClick={onPrint}
          aria-label="تحميل الفاتورة PDF" title="تحميل الفاتورة PDF"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-teal-950/60 border border-white/10 text-cream/70 active:scale-95"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}

function Centered({ children }: { children: ReactNode }) {
  return <div className="min-h-screen flex items-center justify-center px-6 text-center text-cream/70 text-sm">{children}</div>
}
