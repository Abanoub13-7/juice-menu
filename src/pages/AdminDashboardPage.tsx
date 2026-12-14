import { useOnlineRefresh } from '../hooks/useOnlineRefresh'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Banknote, ChevronLeft, ClipboardList, Clock, LayoutDashboard, ReceiptText, TrendingUp, Users } from 'lucide-react'
import StaffNav from '../components/StaffNav'
import { CONSOLE_PAGE, ConsoleGlow, ConsoleStyle, PageHeader, orderPhrase } from '../components/console'
import ConsoleSectionNav from '../components/ConsoleSectionNav'
import { getBaristaSession, lastUserId } from '../lib/baristaAuth'
import OfflineBanner from '../components/OfflineBanner'
import { loadAdminSnapshot, preloadAdminSnapshot, useAdminCopy } from '../lib/adminCache'
import { savedShopAccess, shopAccessWithin, type ShopRole } from '../lib/staff'
import { useShop, useShopPath } from '../context/ShopContext'
import { isSupabaseConfigured } from '../lib/supabase'
import { addDaysToDateString, listOrdersForDay, todayInBusinessZone } from '../lib/dailyReport'
import { isOrderSettled } from '../lib/settlement'
import { listOpenTables, type ShopTable } from '../lib/tables'
import { BUSINESS_TIME_ZONE, formatMoney } from '../utils/format'
import type { OrderWithItems } from '../types/order'
import { ORDER_STATUS_LABELS_AR, ORDER_STATUS_SEQUENCE } from '../types/order'
import AccessDeniedOrOffline from '../components/AccessDeniedOrOffline'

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

/** A clock hour the same way everywhere: 16:00, never 16:٠٠. */
function clockHour(hour: number): string {
  return `${String(hour).padStart(2, '0')}:00`
}

function dateLabel(date: string): string {
  const [year, month, day] = date.split('-').map(Number)
  return new Intl.DateTimeFormat('ar-EG-u-nu-latn', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(
    new Date(Date.UTC(year, month - 1, day, 12)),
  )
}

function dayLabel(date: string): string {
  const [year, month, day] = date.split('-').map(Number)
  return new Intl.DateTimeFormat('ar-EG-u-nu-latn', { weekday: 'short', timeZone: 'UTC' }).format(
    new Date(Date.UTC(year, month - 1, day, 12)),
  )
}

/** What the overview saves: the days it read and the open tables, with the access it
 *  was opened under, so a phone with no connection still knows it may look. */
type OverviewCopy = { days: DaySlice[]; tables: ShopTable[]; role: ShopRole | null; canManage: boolean }

export default function AdminDashboardPage() {
  const location = useLocation()
  const shop = useShop()
  const p = useShopPath()
  const navigate = useNavigate()
  // First paint comes from what this phone already read: the role it last got for this
  // shop and the figures it last saw. Nothing here waits for the network, because a page
  // that waits for a session before it draws anything is a page that shows a splash on a
  // phone that has just woken up with no signal. The live read replaces the numbers when
  // it lands, and the banner keeps saying they are the saved ones until it does.
  const seedUser = lastUserId()
  const seedCopy = seedUser ? loadAdminSnapshot<OverviewCopy>('overview', shop.id, seedUser) : null
  const seedAccess = savedShopAccess(shop.id)
  const [checking, setChecking] = useState(!seedCopy && !seedAccess)
  const [role, setRole] = useState<ShopRole | null>(seedAccess?.role ?? seedCopy?.data.role ?? null)
  const [admin, setAdmin] = useState(Boolean(seedAccess?.platformAdmin))
  // One answer for every page: shopAccessWithin().canManage already counts a platform admin.
  const [canManage, setCanManage] = useState(
    Boolean(seedAccess?.canManage) || Boolean(seedCopy?.data.canManage),
  )
  const [days, setDays] = useState<DaySlice[]>(seedCopy?.data.days ?? [])
  const [openTables, setOpenTables] = useState<ShopTable[]>(seedCopy?.data.tables ?? [])
  const [loading, setLoading] = useState(!seedCopy)
  const [error, setError] = useState<string | null>(null)
  const [userId, setUserId] = useState<string | null>(seedUser)
  // True while what is on screen is the phone's copy rather than a fresh read.
  const [fromSaved, setFromSaved] = useState(Boolean(seedCopy))
  // The figures this phone last read, so the page opens on them with no connection.
  const copy = useAdminCopy<OverviewCopy>('overview', shop.id, userId)

  // The copy lives in IndexedDB, which is asynchronous but local: reading it costs a few
  // milliseconds and no network, so the page can open on the phone's own figures while the
  // session is still being asked for.
  useEffect(() => {
    if (seedCopy || !seedUser) return
    let cancelled = false
    void preloadAdminSnapshot('overview', shop.id, seedUser).then(() => {
      if (cancelled) return
      const copy = loadAdminSnapshot<OverviewCopy>('overview', shop.id, seedUser)
      if (!copy) return
      setDays(copy.data.days)
      setOpenTables(copy.data.tables)
      setRole((current) => current ?? copy.data.role)
      setCanManage((current) => current || copy.data.canManage)
      setChecking(false)
      setLoading(false)
      setFromSaved(true)
    })
    return () => { cancelled = true }
  }, [seedCopy, seedUser, shop.id])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const today = todayInBusinessZone()
      const dates = Array.from({ length: DAYS }, (_, index) => addDaysToDateString(today, -index))
      const [slices, tables] = await Promise.all([
        Promise.all(dates.map(async (date) => ({ date, orders: await listOrdersForDay(date) }))),
        listOpenTables(shop.id),
      ])
      setDays(slices)
      setOpenTables(tables)
      setError(null)
      setFromSaved(false)
      copy.save({ days: slices, tables, role, canManage: true })
    } catch {
      // No connection is not a broken page: the numbers on screen are the last ones
      // this phone read, and the banner says when that was.
      const saved = copy.restore()
      if (saved) {
        setDays(saved.days)
        setOpenTables(saved.tables)
        setError(null)
        setFromSaved(true)
      } else {
        setError('تعذر تحميل الأرقام، جرّب تحديث الصفحة')
      }
    } finally {
      setLoading(false)
    }
  }, [copy.restore, copy.save, role, shop.id])

  // A dropped connection refreshes itself the moment it is back.
  useOnlineRefresh(() => { void load() })

  useEffect(() => {
    let cancelled = false
    async function evaluate() {
      const session = await getBaristaSession()
      if (cancelled) return
      if (!session) {
        navigate('/login', { replace: true, state: { from: location.pathname } })
        return
      }
      // With no connection shopAccess answers «no role» instead of failing, so the
      // saved copy is consulted whenever the live answer does not grant the console.
      const access = await shopAccessWithin(shop.id).catch(() => null)
      if (cancelled) return
      const saved = access?.canManage ? null : loadAdminSnapshot<OverviewCopy>('overview', shop.id, session.user.id)
      const mayManage = Boolean(access?.canManage) || Boolean(saved?.data.canManage)
      setUserId(session.user.id)
      setRole(access?.role ?? saved?.data.role ?? null)
      setAdmin(Boolean(access?.platformAdmin))
      setCanManage(mayManage)
      setChecking(false)
      if (mayManage) void load()
      else setLoading(false)
    }
    void evaluate()
    return () => { cancelled = true }
  }, [load, navigate, p, shop.id])

  const today = days[0]?.orders ?? []

  // Money is counted only for finished orders: a delivery order when the driver
  // confirms delivery, a dine-in order when it is completed. Anything still in the
  // kitchen or on the way is «شغّال», not revenue.
  const summary = useMemo(() => {
    const settled = today.filter((order) => isOrderSettled(order))
    const cancelled = today.filter((order) => order.status === 'cancelled').length
    const revenue = settled.reduce((sum, order) => sum + Number(order.total_amount || 0), 0)
    const completed = settled.length
    return {
      // Counts wait for the same finish line as the money.
      orders: completed,
      revenue,
      average: completed ? revenue / completed : 0,
      completed,
      live: today.length - completed - cancelled,
    }
  }, [today])

  const week = useMemo(() => {
    const rows = [...days].reverse().map((slice) => ({
      date: slice.date,
      orders: slice.orders.length,
      revenue: slice.orders.filter((order) => isOrderSettled(order)).reduce((sum, order) => sum + Number(order.total_amount || 0), 0),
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
    days.forEach((slice) => slice.orders.forEach((order) => {
      const settled = isOrderSettled(order)
      order.items.forEach((item) => {
        const key = `${item.product_name_snapshot}::${item.size}`
        const current = totals.get(key) ?? { name: item.product_name_snapshot, size: item.size, quantity: 0, revenue: 0 }
        // Units and money both wait for the order to finish.
        if (settled) {
          current.quantity += item.quantity
          current.revenue += Number(item.subtotal || 0)
        }
        totals.set(key, current)
      })
    }))
    return [...totals.values()].sort((a, b) => b.quantity - a.quantity).slice(0, 5)
  }, [days])

  const statuses = useMemo(
    () => ORDER_STATUS_SEQUENCE.map((status) => ({ status, count: today.filter((order) => order.status === status).length })),
    [today],
  )

  // The day report carries the table number itself now, so where an order came from
  // is read straight off today's own orders.
  const channels = useMemo(() => {
    const onTable = today.filter((order) => order.table_number != null).length
    const delivery = today.filter((order) => order.channel === 'delivery').length
    return { onTable, delivery, fromMenu: today.length - onTable - delivery }
  }, [today])

  const todayLabel = days[0] ? `${dayLabel(days[0].date)} ${dateLabel(days[0].date)}` : ''
  const weekLabel = week.rows.length
    ? `من ${dateLabel(week.rows[0].date)} لـ ${dateLabel(week.rows[week.rows.length - 1].date)}`
    : ''

  if (!isSupabaseConfigured) {
    return <div className="flex min-h-screen items-center justify-center bg-[#07170f] px-6 text-center text-white/60">لوحة التحكم غير متاحة — لم يتم ربط قاعدة البيانات بعد</div>
  }
  if (checking) {
    return <div className="flex min-h-screen items-center justify-center bg-[#07170f] px-6 text-center text-white/60">جارِ التحقق من الدخول...</div>
  }

  const manager = canManage

  return (
    <div dir="rtl" className={`${CONSOLE_PAGE} pf-console`}>
      <ConsoleStyle />
      <ConsoleGlow />
      <StaffNav admin={admin} role={role} shell />
      <div className="relative z-10 mx-auto w-full max-w-3xl lg:max-w-5xl xl:max-w-6xl pt-4">
        {(copy.offline || fromSaved) && (
          <OfflineBanner
            offline
            savedAt={copy.savedAt ?? seedCopy?.at ?? null}
            pending={0}
            failed={[]}
            syncing={false}
            keptLabel="أرقام"
            onSync={() => { void load() }}
            onDropFailed={() => undefined}
          />
        )}
        <PageHeader
          brand={{ color: shop.brand_color, logo: shop.logo_url, name: shop.name_ar }}
          icon={<LayoutDashboard className="h-4 w-4" aria-hidden="true" />}
          title="نظرة عامة"
          subtitle="الطلبات والحركة والإيراد، النهارده وآخر ٧ أيام."
        />
        <ConsoleSectionNav current="overview" />

        {!manager && (
          <AccessDeniedOrOffline shopId={shop.id} />
        )}

        {manager && error && (
          <p className="mt-5 rounded-2xl border border-[#ff9f1c]/30 bg-white/[0.045] px-4 py-3 text-sm font-bold text-[#ff9f1c]">{error}</p>
        )}

        {manager && loading && days.length === 0 && (
          <p className="mt-8 text-center text-sm font-bold text-white/50">بنجهّز الأرقام...</p>
        )}

        {manager && days.length > 0 && (
          <>
            {/* The trading day by name first, because the day starts at 06:00 and
                «النهارده» at 2 AM means yesterday. */}
            <div className="mt-4 flex items-baseline justify-between gap-2">
              <h2 className="text-[13px] font-extrabold text-white">النهارده</h2>
              <span className="text-[11.5px] font-bold text-white/50">{todayLabel}</span>
            </div>

            {/* Today in four numbers: what he opens the phone for. The two that open
                the day report say so; the two that are read-only look read-only. */}
            <div className="mt-1.5 grid grid-cols-2 gap-2.5">
              <Stat to={p('admin/day')} icon={<ReceiptText className="h-4 w-4" />} label="طلبات النهارده" value={count(summary.orders)} note={`مكتمل ${count(summary.completed)} · شغّال ${count(summary.live)}`} />
              <Stat to={p('admin/day')} icon={<Banknote className="h-4 w-4" />} label="إيراد النهارده" value={money(summary.revenue)} note={`مكتمل ${count(summary.completed)} · متوسط ${money(summary.average)}`} />
              <Stat icon={<Users className="h-4 w-4" />} label="طاولات مفتوحة" value={count(openTables.length)} note={openTables.length ? `فيها ${orderPhrase(openTables.reduce((sum, table) => sum + table.orders_count, 0))}` : 'مفيش حد قاعد دلوقتي'} />
              <Stat icon={<TrendingUp className="h-4 w-4" />} label="آخر ٧ أيام" value={money(week.revenue)} note={orderPhrase(week.orders)} />
            </div>

            {/* Where today's orders stand, and where they came from, in one strip. */}
            <section className="mt-3 rounded-2xl border border-white/10 bg-white/[0.045] p-3.5">
              <h2 className="flex items-center gap-1.5 text-sm font-extrabold text-white"><ClipboardList className="h-4 w-4 text-[#b9ef7a]" aria-hidden="true" /> حالة طلبات النهارده</h2>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {statuses.map((row) => (
                  <span key={row.status} className="rounded-full bg-[#8ee035]/15 px-2.5 py-1 text-[11px] font-extrabold text-[#b9ef7a]">
                    {ORDER_STATUS_LABELS_AR[row.status]} {count(row.count)}
                  </span>
                ))}
              </div>
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-white/10 pt-2.5">
                <span className="me-0.5 text-[11px] font-extrabold text-white/50">مصدر الطلب</span>
                <span className="rounded-full bg-[#8ee035]/15 px-2.5 py-1 text-[11px] font-extrabold text-[#b9ef7a]">على الطاولة {count(channels.onTable)}</span>
                <span className="rounded-full bg-[#8ee035]/15 px-2.5 py-1 text-[11px] font-extrabold text-[#b9ef7a]">دليفري {count(channels.delivery)}</span>
                <span className="rounded-full bg-[#07170f] px-2.5 py-1 text-[11px] font-extrabold text-white/50">من المنيو مباشرة {count(channels.fromMenu)}</span>
              </div>
            </section>

            {/* A bar per day: the shape of the week. Friday is his day, so it stays
                on the first screen even though it sits under today's numbers. */}
            <section className="mt-3 rounded-2xl border border-white/10 bg-white/[0.045] p-4">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="text-sm font-extrabold text-white">آخر ٧ أيام</h2>
                <span className="text-[11px] font-bold text-white/50">{count(week.orders)} طلب · {money(week.revenue)}</span>
              </div>
              <p className="mt-0.5 text-[10.5px] font-bold text-white/50">{weekLabel}</p>
              <div className="mt-3 flex items-end justify-between gap-1.5">
                {week.rows.map((row) => (
                  <div key={row.date} className="flex min-w-0 flex-1 flex-col items-center gap-1">
                    <span className={`text-[10px] font-bold ${row.orders ? 'text-white/50' : 'text-white/50/50'}`}>{row.orders}</span>
                    <div
                      className={`w-full rounded-t-md ${row.orders ? 'bg-brand-strong/80' : 'bg-line'}`}
                      style={{ height: `${row.orders ? Math.max(6, Math.round((row.orders / week.peak) * 64)) : 2}px` }}
                      title={`${row.date}: ${row.orders} · ${money(row.revenue)}`}
                    />
                    <span className="text-[10px] font-bold text-white/50">{dayLabel(row.date)}</span>
                  </div>
                ))}
              </div>
            </section>

            {/* When the shop is busy: staffing, not vanity. */}
            <section className="mt-3 rounded-2xl border border-white/10 bg-white/[0.045] p-4">
              <div className="flex items-center gap-1.5">
                <Clock className="h-4 w-4 text-[#b9ef7a]" aria-hidden="true" />
                <h2 className="text-sm font-extrabold text-white">أوقات الزحمة</h2>
              </div>
              {hours.busiest.length === 0 ? (
                <p className="mt-2 text-[12px] font-bold text-white/50">مفيش طلبات في آخر ٧ أيام.</p>
              ) : (
                <>
                  <p className="mt-1 text-[12px] font-bold text-white/50">
                    أكتر وقت: {hours.busiest.map((bucket) => `${clockHour(bucket.hour)} (${count(bucket.orders)})`).join(' · ')}
                  </p>
                  <div className="mt-3 flex w-full items-end gap-[3px] overflow-hidden" dir="ltr">
                    {hours.buckets.map((orders, hour) => (
                      <div key={hour} className="min-w-0 flex-1" title={`${clockHour(hour)} · ${orders}`}>
                        <div
                          className={`w-full rounded-t-sm ${orders === 0 ? 'bg-line' : orders === hours.peak ? 'bg-brand-strong' : 'bg-brand-strong/35'}`}
                          style={{ height: `${orders ? Math.max(4, Math.round((orders / hours.peak) * 48)) : 2}px` }}
                        />
                      </div>
                    ))}
                  </div>
                  <div className="mt-1 flex justify-between text-[10px] font-bold text-white/50" dir="ltr">
                    <span>00</span><span>06</span><span>12</span><span>18</span><span>23</span>
                  </div>
                </>
              )}
            </section>

            {/* What sells, by units: the list he would reorder from. */}
            <section className="mt-3 rounded-2xl border border-white/10 bg-white/[0.045] p-4">
              <h2 className="text-sm font-extrabold text-white">الأكثر مبيعًا</h2>
              <p className="mt-0.5 text-[11px] font-bold text-white/50">آخر ٧ أيام، بالوحدات</p>
              {products.length === 0 ? (
                <p className="mt-2 text-[12px] font-bold text-white/50">مفيش مبيعات لسه.</p>
              ) : (
                <ol className="mt-2 space-y-1.5">
                  {products.map((product) => (
                    <li key={`${product.name}-${product.size}`} className="flex items-center justify-between gap-2 text-[12px]">
                      <span className="min-w-0 truncate font-bold text-white">{product.name} <span className="text-white/50">({product.size})</span></span>
                      <span className="shrink-0 font-extrabold text-[#b9ef7a]">{count(product.quantity)} · {money(product.revenue)}</span>
                    </li>
                  ))}
                </ol>
              )}
            </section>

            <Link to={p('admin/day')} className="mt-3 flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.045] px-3 py-2.5 text-[12px] font-extrabold text-[#b9ef7a]">
              طلبات النهارده والمنتجات اللي خرجت
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </Link>
          </>
        )}
      </div>
    </div>
  )
}

function Stat({ icon, label, value, note, to }: { icon: React.ReactNode; label: string; value: string; note: string; to?: string }) {
  const body = (
    <>
      <div className="flex items-center gap-1.5 text-[11px] font-bold text-white/50">
        <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[#8ee035]/15 text-[#b9ef7a]">{icon}</span>
        {label}
        {to && <ChevronLeft className="ms-auto h-3.5 w-3.5 shrink-0 text-[#b9ef7a]" aria-hidden="true" />}
      </div>
      <p className="mt-1.5 font-display text-xl font-bold text-white">{value}</p>
      <p className="mt-0.5 truncate text-[10px] font-bold text-white/50">{note}</p>
    </>
  )
  // A card that opens something looks like a button; a card that only reports a
  // number does not, so nothing on the screen promises a tap that does nothing.
  if (to) {
    return (
      <Link to={to} className="rounded-2xl border border-brand-strong/25 bg-white/[0.045] p-3 transition-colors active:bg-[#8ee035]/15">
        {body}
      </Link>
    )
  }
  return <div className="rounded-2xl border border-white/10 bg-[#07170f]-97 p-3">{body}</div>
}
