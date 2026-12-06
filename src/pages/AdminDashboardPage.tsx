import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Banknote, ChevronLeft, ClipboardList, Clock, LayoutDashboard, ReceiptText, TrendingUp, Users } from 'lucide-react'
import StaffNav from '../components/StaffNav'
import { getBaristaSession } from '../lib/baristaAuth'
import { shopAccess, type ShopRole } from '../lib/staff'
import { useShop, useShopPath } from '../context/ShopContext'
import { isSupabaseConfigured } from '../lib/supabase'
import { addDaysToDateString, listOrdersForDay, startOfBusinessDay, todayInBusinessZone } from '../lib/dailyReport'
import { listOrders } from '../lib/orders'
import { listOpenTables, type ShopTable } from '../lib/tables'
import { BUSINESS_TIME_ZONE, formatMoney } from '../utils/format'
import type { OrderWithItems } from '../types/order'
import { ORDER_STATUS_LABELS_AR, ORDER_STATUS_SEQUENCE } from '../types/order'

/**
 * /s/<slug>/admin/dashboard: what the shop did, for the person who owns it.
 *
 * It answers the questions an owner opens his phone for - how much came in today,
 * which tables are sitting, what sells, and when the shop gets busy - and it is
 * read only. The orders screen stays the place where the work happens.
 *
 * Everything here is summed from the shop's own orders, day by day in the shop's
 * timezone, so a day means the same thing to the report and to the staff.
 */

const DAYS = 7

type DaySlice = { date: string; orders: OrderWithItems[] }

function money(value: number): string {
  return formatMoney(Number(value) || 0)
}

function count(value: number): string {
  return new Intl.NumberFormat('ar-EG-u-nu-latn').format(value)
}

function hourInShop(iso: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: BUSINESS_TIME_ZONE,
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(iso))
  return Number(parts.find((part) => part.type === 'hour')?.value ?? '0')
}

function dayLabel(date: string): string {
  const [year, month, day] = date.split('-').map(Number)
  return new Intl.DateTimeFormat('ar-EG-u-nu-latn', { weekday: 'short', timeZone: 'UTC' }).format(
    new Date(Date.UTC(year, month - 1, day, 12)),
  )
}

export default function AdminDashboardPage() {
  const shop = useShop()
  const p = useShopPath()
  const navigate = useNavigate()
  const [checking, setChecking] = useState(true)
  const [role, setRole] = useState<ShopRole | null>(null)
  const [admin, setAdmin] = useState(false)
  const [days, setDays] = useState<DaySlice[]>([])
  const [openTables, setOpenTables] = useState<ShopTable[]>([])
  // The day report does not carry the table number, so where an order came from is
  // read from the same feed the board uses.
  const [feed, setFeed] = useState<OrderWithItems[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const today = todayInBusinessZone()
      const dates = Array.from({ length: DAYS }, (_, index) => addDaysToDateString(today, -index))
      const [slices, tables, liveFeed] = await Promise.all([
        Promise.all(dates.map(async (date) => ({ date, orders: await listOrdersForDay(date) }))),
        listOpenTables(shop.id),
        listOrders(100),
      ])
      setDays(slices)
      setOpenTables(tables)
      setFeed(liveFeed)
      setError(null)
    } catch {
      setError('تعذر تحميل الأرقام، جرّب تحديث الصفحة')
    } finally {
      setLoading(false)
    }
  }, [shop.id])

  useEffect(() => {
    let cancelled = false
    async function evaluate() {
      const session = await getBaristaSession()
      if (cancelled) return
      if (!session) {
        navigate(p('barista/login'), { replace: true })
        return
      }
      const access = await shopAccess(shop.id)
      if (cancelled) return
      setRole(access.role)
      setAdmin(access.platformAdmin)
      setChecking(false)
      if (access.role === 'owner' || access.role === 'admin' || access.platformAdmin) void load()
      else setLoading(false)
    }
    void evaluate()
    return () => { cancelled = true }
  }, [load, navigate, p, shop.id])

  const today = days[0]?.orders ?? []

  const summary = useMemo(() => {
    const revenue = today.reduce((sum, order) => sum + Number(order.total_amount || 0), 0)
    const completed = today.filter((order) => order.status === 'completed').length
    const live = today.length - completed
    return {
      orders: today.length,
      revenue,
      average: today.length ? revenue / today.length : 0,
      completed,
      live,
    }
  }, [today])

  const week = useMemo(() => {
    const rows = [...days].reverse().map((slice) => ({
      date: slice.date,
      orders: slice.orders.length,
      revenue: slice.orders.reduce((sum, order) => sum + Number(order.total_amount || 0), 0),
    }))
    return {
      rows,
      orders: rows.reduce((sum, row) => sum + row.orders, 0),
      revenue: rows.reduce((sum, row) => sum + row.revenue, 0),
      peak: Math.max(1, ...rows.map((row) => row.orders)),
    }
  }, [days])

  const hours = useMemo(() => {
    const buckets = new Array(24).fill(0) as number[]
    days.forEach((slice) => slice.orders.forEach((order) => { buckets[hourInShop(order.created_at)] += 1 }))
    const busiest = buckets
      .map((orders, hour) => ({ hour, orders }))
      .filter((bucket) => bucket.orders > 0)
      .sort((a, b) => b.orders - a.orders)
      .slice(0, 3)
    return { buckets, busiest, peak: Math.max(1, ...buckets) }
  }, [days])

  const products = useMemo(() => {
    const totals = new Map<string, { name: string; size: string; quantity: number; revenue: number }>()
    days.forEach((slice) => slice.orders.forEach((order) => order.items.forEach((item) => {
      const key = `${item.product_name_snapshot}::${item.size}`
      const current = totals.get(key) ?? { name: item.product_name_snapshot, size: item.size, quantity: 0, revenue: 0 }
      current.quantity += item.quantity
      current.revenue += Number(item.subtotal || 0)
      totals.set(key, current)
    })))
    return [...totals.values()].sort((a, b) => b.quantity - a.quantity).slice(0, 5)
  }, [days])

  const statuses = useMemo(
    () => ORDER_STATUS_SEQUENCE.map((status) => ({ status, count: today.filter((order) => order.status === status).length })),
    [today],
  )

  const channels = useMemo(() => {
    const start = startOfBusinessDay(todayInBusinessZone()).getTime()
    const todays = feed.filter((order) => new Date(order.created_at).getTime() >= start)
    const onTable = todays.filter((order) => order.table_number != null).length
    return { onTable, fromMenu: todays.length - onTable }
  }, [feed])

  if (!isSupabaseConfigured) {
    return <div className="flex min-h-screen items-center justify-center bg-paper px-6 text-center text-muted">لوحة التحكم غير متاحة — لم يتم ربط قاعدة البيانات بعد</div>
  }
  if (checking) {
    return <div className="flex min-h-screen items-center justify-center bg-paper px-6 text-center text-muted">جارِ التحقق من الدخول...</div>
  }

  const manager = role === 'owner' || role === 'admin' || admin

  return (
    <div className="min-h-screen bg-paper pb-16">
      <StaffNav admin={admin} role={role} />
      <div className="mx-auto w-full max-w-3xl px-4 pt-5 sm:px-6">
        <div className="flex items-center gap-2">
          <LayoutDashboard className="h-5 w-5 text-brand-strong" aria-hidden="true" />
          <h1 className="font-display text-2xl font-bold text-ink">لوحة التحكم</h1>
        </div>
        <p className="mt-1 text-[13px] leading-6 text-muted-50">الطلبات والحركة والإيراد، النهارده وآخر ٧ أيام.</p>

        {!manager && (
          <p className="mt-5 rounded-2xl border border-line bg-white px-4 py-3 text-sm font-bold text-muted-50">الشاشة دي لصاحب المحل أو المدير.</p>
        )}

        {manager && error && (
          <p className="mt-5 rounded-2xl border border-clay-500/30 bg-white px-4 py-3 text-sm font-bold text-clay-500">{error}</p>
        )}

        {manager && loading && days.length === 0 && (
          <p className="mt-8 text-center text-sm font-bold text-muted-50">بنجهّز الأرقام...</p>
        )}

        {manager && days.length > 0 && (
          <>
            {/* Today, in four numbers: what he opens the phone for. */}
            <div className="mt-4 grid grid-cols-2 gap-2.5">
              <Stat to={p('admin/day')} icon={<ReceiptText className="h-4 w-4" />} label="طلبات النهارده" value={count(summary.orders)} note={`${count(summary.completed)} مكتمل · ${count(summary.live)} شغّال`} />
              <Stat to={p('admin/day')} icon={<Banknote className="h-4 w-4" />} label="إيراد النهارده" value={money(summary.revenue)} note={`متوسط الطلب ${money(summary.average)}`} />
              <Stat icon={<Users className="h-4 w-4" />} label="طاولات مفتوحة" value={count(openTables.length)} note={openTables.length ? `فيها ${count(openTables.reduce((sum, table) => sum + table.orders_count, 0))} طلب` : 'مفيش حد قاعد دلوقتي'} />
              <Stat icon={<TrendingUp className="h-4 w-4" />} label="آخر ٧ أيام" value={money(week.revenue)} note={`${count(week.orders)} طلب`} />
            </div>

            <Link to={p('admin/day')} className="mt-2 flex items-center justify-between rounded-xl border border-line bg-white px-3 py-2 text-[12px] font-extrabold text-brand-strong">
              شوف طلبات النهارده والمنتجات اللي خرجت
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </Link>

            {/* A bar per day: the shape of the week at a glance. */}
            <section className="mt-3 rounded-2xl border border-line bg-white p-4">
              <div className="flex items-baseline justify-between">
                <h2 className="text-sm font-extrabold text-ink">آخر ٧ أيام</h2>
                <span className="text-[11px] font-bold text-muted-50">{count(week.orders)} طلب · {money(week.revenue)}</span>
              </div>
              <div className="mt-3 flex items-end justify-between gap-1.5" dir="ltr">
                {week.rows.map((row) => (
                  <div key={row.date} className="flex min-w-0 flex-1 flex-col items-center gap-1">
                    <span className="text-[10px] font-bold text-muted-50">{row.orders}</span>
                    <div
                      className="w-full rounded-t-md bg-brand-strong/80"
                      style={{ height: `${Math.max(6, Math.round((row.orders / week.peak) * 64))}px` }}
                      title={`${row.date}: ${row.orders} · ${money(row.revenue)}`}
                    />
                    <span className="text-[10px] font-bold text-muted-50">{dayLabel(row.date)}</span>
                  </div>
                ))}
              </div>
            </section>

            {/* When the shop is busy: staffing, not vanity. */}
            <section className="mt-3 rounded-2xl border border-line bg-white p-4">
              <div className="flex items-center gap-1.5">
                <Clock className="h-4 w-4 text-brand-strong" aria-hidden="true" />
                <h2 className="text-sm font-extrabold text-ink">أوقات الزحمة</h2>
              </div>
              {hours.busiest.length === 0 ? (
                <p className="mt-2 text-[12px] font-bold text-muted-50">مفيش طلبات في آخر ٧ أيام.</p>
              ) : (
                <>
                  <p className="mt-1 text-[12px] font-bold text-muted-50">
                    أكتر وقت: {hours.busiest.map((bucket) => `${count(bucket.hour)}:٠٠ (${count(bucket.orders)})`).join(' · ')}
                  </p>
                  <div className="mt-3 flex w-full items-end gap-[3px] overflow-hidden" dir="ltr">
                    {hours.buckets.map((orders, hour) => (
                      <div key={hour} className="min-w-0 flex-1" title={`${hour}:00 · ${orders}`}>
                        <div
                          className={`w-full rounded-t-sm ${orders === hours.peak ? 'bg-brand-strong' : 'bg-brand-strong/35'}`}
                          style={{ height: `${Math.max(3, Math.round((orders / hours.peak) * 48))}px` }}
                        />
                      </div>
                    ))}
                  </div>
                  <div className="mt-1 flex justify-between text-[10px] font-bold text-muted-50" dir="ltr">
                    <span>00</span><span>06</span><span>12</span><span>18</span><span>23</span>
                  </div>
                </>
              )}
            </section>

            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {/* What sells, by units: the list he would reorder from. */}
              <section className="rounded-2xl border border-line bg-white p-4">
                <h2 className="text-sm font-extrabold text-ink">الأكثر مبيعًا</h2>
                <p className="mt-0.5 text-[11px] font-bold text-muted-50">آخر ٧ أيام، بالوحدات</p>
                {products.length === 0 ? (
                  <p className="mt-2 text-[12px] font-bold text-muted-50">مفيش مبيعات لسه.</p>
                ) : (
                  <ol className="mt-2 space-y-1.5">
                    {products.map((product) => (
                      <li key={`${product.name}-${product.size}`} className="flex items-center justify-between gap-2 text-[12px]">
                        <span className="min-w-0 truncate font-bold text-ink">{product.name} <span className="text-muted-50">({product.size})</span></span>
                        <span className="shrink-0 font-extrabold text-brand-strong">{count(product.quantity)} · {money(product.revenue)}</span>
                      </li>
                    ))}
                  </ol>
                )}
              </section>

              <div className="grid gap-3">
                {/* Where the orders stand right now. */}
                <section className="rounded-2xl border border-line bg-white p-4">
                  <h2 className="flex items-center gap-1.5 text-sm font-extrabold text-ink"><ClipboardList className="h-4 w-4 text-brand-strong" aria-hidden="true" /> حالة طلبات النهارده</h2>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {statuses.map((row) => (
                      <span key={row.status} className="rounded-full bg-brand-94b px-2.5 py-1 text-[11px] font-extrabold text-brand-strong">
                        {ORDER_STATUS_LABELS_AR[row.status]} {count(row.count)}
                      </span>
                    ))}
                  </div>
                </section>

                {/* Dine-in today; online and delivery land here when they exist. */}
                <section className="rounded-2xl border border-line bg-white p-4">
                  <h2 className="text-sm font-extrabold text-ink">مصدر الطلب</h2>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <span className="rounded-full bg-brand-94b px-2.5 py-1 text-[11px] font-extrabold text-brand-strong">على الطاولة {count(channels.onTable)}</span>
                    <span className="rounded-full bg-paper px-2.5 py-1 text-[11px] font-extrabold text-muted-50">من المنيو مباشرة {count(channels.fromMenu)}</span>
                  </div>
                  <p className="mt-2 text-[11px] font-bold leading-5 text-muted-50">أونلاين والتوصيل هيتضافوا هنا لما يشتغلوا.</p>
                </section>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function Stat({ icon, label, value, note, to }: { icon: React.ReactNode; label: string; value: string; note: string; to?: string }) {
  const body = (
    <>
      <div className="flex items-center gap-1.5 text-[11px] font-bold text-muted-50">
        <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-brand-94b text-brand-strong">{icon}</span>
        {label}
        {to && <ChevronLeft className="ms-auto h-3.5 w-3.5 text-brand-strong" aria-hidden="true" />}
      </div>
      <p className="mt-1.5 font-display text-xl font-bold text-ink">{value}</p>
      <p className="mt-0.5 truncate text-[10px] font-bold text-muted-50">{note}</p>
    </>
  )
  if (to) {
    return (
      <Link to={to} className="rounded-2xl border border-line bg-white p-3 transition-colors active:bg-paper">
        {body}
      </Link>
    )
  }
  return <div className="rounded-2xl border border-line bg-white p-3">{body}</div>
}
