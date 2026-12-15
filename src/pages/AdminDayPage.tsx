import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { CalendarDays, Package } from 'lucide-react'
import StaffNav from '../components/StaffNav'
import ConsoleSectionNav from '../components/ConsoleSectionNav'
import { CONSOLE_PAGE, ConsoleGlow, ConsoleStyle, PageHeader } from '../components/console'
import { getBaristaSession, lastUserId } from '../lib/baristaAuth'
import OfflineBanner from '../components/OfflineBanner'
import { loadAdminSnapshot, preloadAdminSnapshot, useAdminCopy } from '../lib/adminCache'
import { savedShopAccess, shopAccessWithin, type ShopRole } from '../lib/staff'
import { useShop, useShopPath } from '../context/ShopContext'
import { isSupabaseConfigured } from '../lib/supabase'
import {
  BUSINESS_DAY_START_HOUR,
  addDaysToDateString,
  isValidDateString,
  listOrdersForDay,
  todayInBusinessZone,
} from '../lib/dailyReport'
import { isOrderSettled } from '../lib/settlement'
import { formatMoney, formatOrderTime } from '../utils/format'
import type { OrderWithItems } from '../types/order'
import { ORDER_STATUS_LABELS_AR } from '../types/order'
import AccessDeniedOrOffline from '../components/AccessDeniedOrOffline'

/**
 * /s/<slug>/admin/day: a trading day, or a stretch of them, order by order, with the
 * stock list under it.
 *
 * Two questions, both asked at closing time: what did we sell, and how much of each
 * product went out. The second is a stock record, so the quantity is the number that
 * matters and the money sits under it. The period he picks drives all three sections -
 * the totals, the products and the orders - and a day is the same trading day the
 * dashboard counts, from the shop's start hour to the next one.
 */

const MAX_SPAN_DAYS = 31

function count(value: number): string {
  return new Intl.NumberFormat('ar-EG-u-nu-latn').format(value)
}

function money(value: number): string {
  return formatMoney(Number(value) || 0)
}

/**
 * A day as a sentence. It answers '' for anything that is not a date, because this runs
 * during a render and a formatter may not throw: the first paint of this page can carry an
 * empty period (before the address is read, or from a copy saved by an older build that had
 * no period in it), and an invalid Date reaching Intl throws a RangeError that takes the
 * whole page to the error boundary.
 */
function dayLabel(date: string): string {
  const at = atNoonUtc(date)
  if (!at) return ''
  return new Intl.DateTimeFormat('ar-EG-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(at)
}

function shortDayLabel(date: string): string {
  const at = atNoonUtc(date)
  if (!at) return ''
  return new Intl.DateTimeFormat('ar-EG-u-nu-latn', { weekday: 'short', day: 'numeric', month: 'numeric', timeZone: 'UTC' }).format(at)
}

/** Noon on that calendar day, or null when the string is not a yyyy-mm-dd date. */
function atNoonUtc(date: string): Date | null {
  if (!isValidDateString(date)) return null
  const [year, month, day] = date.split('-').map(Number)
  const at = new Date(Date.UTC(year, month - 1, day, 12))
  return Number.isNaN(at.getTime()) ? null : at
}

function daysBetween(from: string, to: string): string[] {
  const out: string[] = []
  let cursor = from
  for (let guard = 0; guard <= MAX_SPAN_DAYS + 1 && cursor <= to; guard += 1) {
    out.push(cursor)
    cursor = addDaysToDateString(cursor, 1)
  }
  return out
}

type DayGroup = { date: string; orders: OrderWithItems[] }

/** What the day report saves: the days it read and the period it was asked for. */
type DayCopy = { groups: DayGroup[]; from: string; to: string; role: ShopRole | null; canManage: boolean }

export default function AdminDayPage({ embedded = false }: { embedded?: boolean } = {}) {
  const location = useLocation()
  const shop = useShop()
  const p = useShopPath()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  // The phone's copy first: the role it last got here and the days it last read. Nothing
  // on the first paint waits for a session, so اليوم opens on his own numbers.
  const seedUser = lastUserId()
  const seedCopy = seedUser ? loadAdminSnapshot<DayCopy>('day', shop.id, seedUser) : null
  const seedAccess = savedShopAccess(shop.id)
  const [checking, setChecking] = useState(!seedCopy && !seedAccess)
  const [role, setRole] = useState<ShopRole | null>(seedAccess?.role ?? seedCopy?.data.role ?? null)
  const [admin, setAdmin] = useState(Boolean(seedAccess?.platformAdmin))
  const [canManage, setCanManage] = useState(
    Boolean(seedAccess?.canManage) || Boolean(seedCopy?.data.canManage),
  )
  const [groups, setGroups] = useState<DayGroup[]>(seedCopy?.data.groups ?? [])
  const [from, setFrom] = useState(seedCopy?.data.from ?? '')
  const [to, setTo] = useState(seedCopy?.data.to ?? '')
  const [loading, setLoading] = useState(!seedCopy)
  const [error, setError] = useState<string | null>(null)
  // True while the report on screen is the phone's copy rather than a fresh read.
  const [fromSaved, setFromSaved] = useState(Boolean(seedCopy))
  // Which control is open: the chips pick a preset, the inputs open on demand.
  const [picking, setPicking] = useState<'none' | 'day' | 'range'>('none')
  const [userId, setUserId] = useState<string | null>(seedUser)
  // The days this phone last read, so the report opens on them with no connection.
  const copy = useAdminCopy<DayCopy>('day', shop.id, userId)

  const today = todayInBusinessZone()

  // IndexedDB holds the whole copy; reading it is local and costs milliseconds.
  useEffect(() => {
    if (seedCopy || !seedUser) return
    let cancelled = false
    void preloadAdminSnapshot('day', shop.id, seedUser).then(() => {
      if (cancelled) return
      const copy = loadAdminSnapshot<DayCopy>('day', shop.id, seedUser)
      if (!copy) return
      setGroups(copy.data.groups)
      setFrom((current) => current || copy.data.from)
      setTo((current) => current || copy.data.to)
      setRole((current) => current ?? copy.data.role)
      setCanManage((current) => current || copy.data.canManage)
      setChecking(false)
      setLoading(false)
    })
    return () => { cancelled = true }
  }, [seedCopy, seedUser, shop.id])

  const load = useCallback(async (start: string, end: string) => {
    setLoading(true)
    try {
      const dates = daysBetween(start, end)
      const slices = await Promise.all(dates.map(async (date) => ({ date, orders: await listOrdersForDay(date) })))
      setGroups(slices)
      setError(null)
      setFromSaved(false)
      copy.save({ groups: slices, from: start, to: end, role, canManage: true })
    } catch {
      // The report opens on the last days this phone read, and says when.
      const saved = copy.restore()
      if (saved) {
        setGroups(saved.groups)
        setError(null)
      } else {
        setError('تعذر تحميل الطلبات، جرّب تحديث الصفحة')
      }
    } finally {
      setLoading(false)
    }
  }, [copy.restore, copy.save, role])

  // The period lives in the address, so a refresh or a link back lands on the same days.
  useEffect(() => {
    const rawFrom = params.get('from')
    const rawTo = params.get('to')
    const start = rawFrom && isValidDateString(rawFrom) ? rawFrom : today
    const end = rawTo && isValidDateString(rawTo) ? rawTo : start
    const [lo, hi] = start <= end ? [start, end] : [end, start]
    const clipped = daysBetween(lo, hi).length > MAX_SPAN_DAYS ? addDaysToDateString(hi, -(MAX_SPAN_DAYS - 1)) : lo
    setFrom(clipped)
    setTo(hi)
  }, [params, today])

  useEffect(() => {
    if (!from || !to) return
    void load(from, to)
    // userId is here so the first read repeats once the login is known: the copy is
    // saved under that login, and the first pass can run before it arrives.
  }, [from, to, load, userId])

  useEffect(() => {
    let cancelled = false
    async function evaluate() {
      const session = await getBaristaSession()
      if (cancelled) return
      if (!session) {
        navigate('/login', { replace: true, state: { from: location.pathname } })
        return
      }
      const access = await shopAccessWithin(shop.id).catch(() => null)
      if (cancelled) return
      const saved = access?.canManage ? null : loadAdminSnapshot<DayCopy>('day', shop.id, session.user.id)
      setUserId(session.user.id)
      setRole(access?.role ?? saved?.data.role ?? null)
      setAdmin(Boolean(access?.platformAdmin))
      setCanManage(Boolean(access?.canManage) || Boolean(saved?.data.canManage))
      setChecking(false)
    }
    void evaluate()
    return () => { cancelled = true }
  }, [navigate, p, shop.id])

  function applyPeriod(start: string, end: string) {
    const [lo, hi] = start <= end ? [start, end] : [end, start]
    // Only the period changes. Replacing the whole query string dropped the tab that says
    // which orders page is open, so picking a range here threw him onto another tab.
    const next = new URLSearchParams(params)
    next.set('from', lo)
    next.set('to', hi)
    setParams(next, { replace: true })
  }

  const orders = useMemo(() => groups.flatMap((group) => group.orders.map((order) => ({ order, date: group.date }))), [groups])

  // A cancelled order never happened as a sale: its money and its units stay out of
  // «الإيراد» and out of the stock record, and it is listed on its own below.
  const cancelled = useMemo(() => orders.filter((row) => row.order.status === 'cancelled'), [orders])

  // Revenue counts finished orders only: a delivery order once the driver confirms
  // delivery, a dine-in order once it is completed. Units still count every order
  // that was not cancelled, because the stock left the fridge when it was made.
  const summary = useMemo(() => {
    const sold = orders.filter((row) => row.order.status !== 'cancelled')
    const settled = sold.filter((row) => isOrderSettled(row.order))
    const revenue = settled.reduce((sum, row) => sum + Number(row.order.total_amount || 0), 0)
    const completed = settled.length
    // This page is a record of the day, not a record of what got finished. The order count
    // and the units are every order the day had, whatever state it is in; only the money
    // waits for an order to settle, because that is what «إيراد مكتمل» says it is. A
    // cancelled order was created, so it counts as an order, but nothing left the fridge
    // for it, so its units do not count.
    const units = sold.reduce(
      (sum, row) => sum + row.order.items.reduce((line, item) => line + Number(item.quantity || 0), 0),
      0,
    )
    // A cancelled order is not demand he can act on, so it stays out of the count and
    // the units. It is still named in its own line below, so nothing disappears.
    return { orders: sold.length, revenue, completed, live: sold.length - completed, units, cancelled: cancelled.length, days: groups.length }
  }, [orders, groups.length, cancelled.length])

  // The stock record: one line per product and size, biggest quantity first.
  const products = useMemo(() => {
    const totals = new Map<string, { name: string; size: string; quantity: number; revenue: number; orders: number }>()
    orders.forEach(({ order }) => {
      const settled = isOrderSettled(order)
      order.items.forEach((item) => {
        const key = `${item.product_name_snapshot}::${item.size}`
        const current = totals.get(key) ?? { name: item.product_name_snapshot, size: item.size, quantity: 0, revenue: 0, orders: 0 }
        // The same rule as the stats above: the quantity is every order the day had, the
        // money only what settled. A row that said 0 next to a «وحدات» stat of 2 was the
        // page disagreeing with itself.
        if (order.status !== 'cancelled') { current.quantity += Number(item.quantity || 0); current.orders += 1 }
        if (settled) current.revenue += Number(item.subtotal || 0)
        totals.set(key, current)
      })
    })
    return [...totals.values()].sort((a, b) => b.quantity - a.quantity || a.name.localeCompare(b.name, 'ar'))
  }, [orders])

  if (!isSupabaseConfigured) {
    return <div className="flex min-h-screen items-center justify-center bg-white/[0.06] px-6 text-center text-[#9fb8a8]">الشاشة غير متاحة — لم يتم ربط قاعدة البيانات بعد</div>
  }
  if (checking) {
    return <div className="flex min-h-screen items-center justify-center bg-white/[0.06] px-6 text-center text-[#9fb8a8]">جارِ التحقق من الدخول...</div>
  }

  const manager = canManage
  const isToday = from === today && to === today
  const isYesterday = from === addDaysToDateString(today, -1) && to === addDaysToDateString(today, -1)
  const isWeek = from === addDaysToDateString(today, -6) && to === today
  // Empty until the period is known: a first paint may carry no date at all.
  const periodLabel = !from || !to ? '' : from === to ? dayLabel(from) : `${dayLabel(from)} لـ ${dayLabel(to)}`

  const chip = (active: boolean) =>
    `min-h-9 rounded-full px-3 text-[12px] font-extrabold ${active ? 'bg-[#8ee035] text-[#07170f]' : 'bg-white/[0.05] text-[#9fb8a8] border border-white/10'}`

  return (
    <div dir="rtl" className={`${CONSOLE_PAGE} pf-console`}>
      <ConsoleStyle />
      <ConsoleGlow />
      {!embedded && <StaffNav admin={admin} role={role} shell />}
      <div className="relative z-10 mx-auto w-full max-w-3xl lg:max-w-5xl xl:max-w-6xl pt-4">
        {/* The trading-day boundary is stated once, in the subtitle, and the chosen day
            is named once, in the period card below. */}
        {(copy.offline || fromSaved) && (
          <OfflineBanner
            offline
            savedAt={copy.savedAt ?? seedCopy?.at ?? null}
            pending={0}
            failed={[]}
            syncing={false}
            keptLabel="طلبات"
            onSync={() => { void load(from, to) }}
            onDropFailed={() => undefined}
          />
        )}
        <PageHeader
          brand={{ color: shop.brand_color, logo: shop.logo_url, name: shop.name_ar }}
          title="اليوم"
          subtitle={from === to
            ? `يوم المحل من ${count(BUSINESS_DAY_START_HOUR)} الصبح لـ ${count(BUSINESS_DAY_START_HOUR)} الصبح: الطلبات واحد واحد، والكميات اللي خرجت.`
            : periodLabel
              ? `${periodLabel}: كل طلب في الفترة دي، والكميات اللي خرجت فيها. كل يوم فيها بيبدأ ${count(BUSINESS_DAY_START_HOUR)} الصبح زي يوم المحل.`
              : `كل طلب في الفترة دي، والكميات اللي خرجت فيها. كل يوم فيها بيبدأ ${count(BUSINESS_DAY_START_HOUR)} الصبح زي يوم المحل.`}
        />
        <ConsoleSectionNav current="day" />

        {!manager && (
          <AccessDeniedOrOffline shopId={shop.id} />
        )}

        {manager && (
          <>
            {/* The period: three presets he uses at closing, then any day or any stretch. */}
            <div className="mt-4 rounded-2xl border border-white/10 bg-white/[0.05] p-3">
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
                <button type="button" onClick={() => { setPicking('none'); applyPeriod(today, today) }} className={chip(isToday && picking === 'none')}>النهارده</button>
                <button type="button" onClick={() => { setPicking('none'); applyPeriod(addDaysToDateString(today, -1), addDaysToDateString(today, -1)) }} className={chip(isYesterday && picking === 'none')}>امبارح</button>
                <button type="button" onClick={() => { setPicking('none'); applyPeriod(addDaysToDateString(today, -6), today) }} className={chip(isWeek && picking === 'none')}>آخر 7 أيام</button>
                <button type="button" onClick={() => setPicking('day')} className={chip(picking === 'day')}>يوم معيّن</button>
                <button type="button" onClick={() => setPicking('range')} className={`${chip(picking === 'range')} col-span-2 sm:col-span-1`}>من يوم ليوم</button>
              </div>

              {picking === 'day' && (
                <label className="mt-3 flex items-center gap-2">
                  <CalendarDays className="h-4 w-4 shrink-0 text-[#8ee035]" aria-hidden="true" />
                  <input
                    type="date"
                    value={from === to ? from : today}
                    max={today}
                    onChange={(event) => {
                      const value = event.target.value
                      if (isValidDateString(value)) applyPeriod(value, value)
                    }}
                    className="min-h-11 w-full rounded-xl border border-white/10 bg-white/[0.06] px-3 text-[16px] md:text-[13px] font-bold text-[#eef6ea]"
                  />
                </label>
              )}

              {picking === 'range' && (
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="block text-[11px] font-bold text-[#9fb8a8]">من</span>
                    <input
                      type="date"
                      value={from}
                      max={to || today}
                      onChange={(event) => {
                        const value = event.target.value
                        if (isValidDateString(value)) applyPeriod(value, to)
                      }}
                      className="mt-1 min-h-11 w-full rounded-xl border border-white/10 bg-white/[0.06] px-2 text-[16px] md:text-[13px] font-bold text-[#eef6ea]"
                    />
                  </label>
                  <label className="block">
                    <span className="block text-[11px] font-bold text-[#9fb8a8]">لـ</span>
                    <input
                      type="date"
                      value={to}
                      min={from}
                      max={today}
                      onChange={(event) => {
                        const value = event.target.value
                        if (isValidDateString(value)) applyPeriod(from, value)
                      }}
                      className="mt-1 min-h-11 w-full rounded-xl border border-white/10 bg-white/[0.06] px-2 text-[16px] md:text-[13px] font-bold text-[#eef6ea]"
                    />
                  </label>
                </div>
              )}

              <p className="mt-2 text-[11px] font-bold text-[#9fb8a8]">
                {from && to
                  ? from === to
                    ? `بتشوف يوم ${periodLabel}`
                    : `بتشوف ${count(summary.days)} أيام، من ${shortDayLabel(from)} لـ ${shortDayLabel(to)}`
                  : ''}
              </p>
            </div>

            {error && (
              <p className="mt-3 rounded-2xl border border-[#ff6b6b]/35 bg-white/[0.05] px-4 py-3 text-sm font-bold text-[#ffb4b4]">{error}</p>
            )}

            {/* A read in flight does not blank out the days this phone already has: the
                saved report stays on screen until the live one replaces it. */}
            {loading && groups.length === 0 && (
              <p className="mt-8 text-center text-sm font-bold text-[#9fb8a8]">بنجهّز الطلبات...</p>
            )}

            {(!loading || groups.length > 0) && (
              <>
                <div className="mt-3 grid grid-cols-3 gap-2">
                  <div className="rounded-2xl border border-white/10 bg-white/[0.05] p-3 text-center">
                    <p className="text-[10px] font-bold text-[#9fb8a8]">طلبات</p>
                    <p className="mt-1 font-display text-lg font-bold text-[#eef6ea]">{count(summary.orders)}</p>
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-white/[0.05] p-3 text-center">
                    <p className="text-[10px] font-bold text-[#9fb8a8]">وحدات</p>
                    <p className="mt-1 font-display text-lg font-bold text-[#eef6ea]">{count(summary.units)}</p>
                  </div>
                  <div className="rounded-2xl border border-white/10 bg-white/[0.05] p-3 text-center">
                    <p className="text-[10px] font-bold text-[#9fb8a8]">إيراد مكتمل</p>
                    <p className="mt-1 font-display text-lg font-bold text-[#eef6ea]">{money(summary.revenue)}</p>
                  </div>
                </div>

                {cancelled.length > 0 && (
                  <details className="mt-3 rounded-2xl border border-[#ff9f1c]/25 bg-[#ff9f1c]/10 p-4">
                    <summary className="cursor-pointer text-sm font-extrabold text-[#ffcf8a]">
                      ملغي ({count(cancelled.length)}) — مش داخل في الطلبات ولا الوحدات ولا الإيراد
                    </summary>
                    <div className="mt-2 space-y-2">
                      {cancelled.map(({ order }) => (
                        <div key={order.id} className="rounded-xl bg-black/25 px-3 py-2">
                          <div className="flex items-center justify-between gap-2 text-[12px] font-bold text-[#eef6ea]">
                            <span dir="ltr">{order.display_code}</span>
                            <span>{formatOrderTime(order.created_at)} · {money(order.total_amount)}</span>
                          </div>
                          <p className="mt-1 text-[11.5px] font-bold text-[#ffcf8a]">{order.cancel_reason || 'من غير سبب مسجل'}</p>
                        </div>
                      ))}
                    </div>
                  </details>
                )}

                {/* The stock record: what the shop writes down at closing. */}
                <section className="mt-3 rounded-2xl border border-white/10 bg-white/[0.05] p-4">
                  <h2 className="flex items-center gap-1.5 text-sm font-extrabold text-[#eef6ea]">
                    <Package className="h-4 w-4 text-[#8ee035]" aria-hidden="true" /> المنتجات المطلوبة
                  </h2>
                  <p className="mt-0.5 text-[11px] font-bold text-[#9fb8a8]">
                    كل منتج بالكمية اللي خرجت {from === to ? 'في اليوم ده' : 'في الفترة دي'}.
                  </p>
                  {products.length === 0 ? (
                    <p className="mt-3 text-[12px] font-bold text-[#9fb8a8]">مفيش طلبات في الفترة دي.</p>
                  ) : (
                    <>
                      <ul className="mt-3 divide-y divide-white/10">
                        {products.map((product) => (
                          <li key={`${product.name}-${product.size}`} className="flex items-center justify-between gap-2 py-2">
                            <span className="min-w-0">
                              <span className="block truncate text-[13px] font-bold text-[#eef6ea]">{product.name}</span>
                              <span className="block text-[11px] font-bold text-[#9fb8a8]">
                                {product.size} · {count(product.orders)} سطر
                                {product.revenue > 0 ? ` · ${money(product.revenue)} مكتمل` : ''}
                              </span>
                            </span>
                            <span className="shrink-0 rounded-xl bg-white/[0.06] px-3 py-1 font-display text-base font-bold text-[#eef6ea]">
                              {count(product.quantity)}
                            </span>
                          </li>
                        ))}
                      </ul>
                      <p className="mt-2 border-t border-white/10 pt-2 text-[12px] font-extrabold text-[#eef6ea]">
                        إجمالي الوحدات {count(summary.units)} · {count(products.length)} منتج
                      </p>
                    </>
                  )}
                </section>

                {/* The orders themselves, day by day, in the order they came in. */}
                <section className="mt-3">
                  <h2 className="px-1 text-sm font-extrabold text-[#eef6ea]">الطلبات</h2>
                  {orders.length === 0 ? (
                    <p className="mt-2 rounded-2xl border border-white/10 bg-white/[0.05] px-4 py-3 text-[12px] font-bold text-[#9fb8a8]">مفيش طلبات في الفترة دي.</p>
                  ) : (
                    <div className="mt-2 space-y-3">
                      {groups.filter((group) => group.orders.length > 0).map((group) => (
                        <div key={group.date}>
                          {groups.length > 1 && (
                            <div className="mb-1.5 flex items-center justify-between px-1">
                              <span className="text-[11px] font-extrabold text-[#9fb8a8]">{dayLabel(group.date)}</span>
                              <span className="text-[11px] font-bold text-[#9fb8a8]">
                                {count(group.orders.filter((order) => isOrderSettled(order)).length)} طلب · {money(group.orders.filter((order) => isOrderSettled(order)).reduce((sum, order) => sum + Number(order.total_amount || 0), 0))} مؤكد
                              </span>
                            </div>
                          )}
                          <div className="space-y-2">
                            {group.orders.map((order) => (
                              <article key={order.id} className="rounded-2xl border border-white/10 bg-white/[0.05] p-3">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="flex items-center gap-1.5">
                                    <span className="font-display text-[15px] font-bold text-[#eef6ea]">{formatOrderTime(order.created_at)}</span>
                                    <span className="text-[11px] font-bold text-[#9fb8a8]">
                                      {order.table_number != null ? `طاولة ${count(order.table_number)}` : order.channel === 'delivery' ? 'توصيل' : 'من المنيو'}
                                    </span>
                                  </span>
                                  <span className="flex items-center gap-1.5">
                                    <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] font-extrabold text-[#9fb8a8]" dir="ltr">{order.display_code}</span>
                                    <span className={`rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] font-extrabold ${order.status === 'completed' ? 'text-[#9fb8a8]' : 'text-[#eef6ea]'}`}>
                                      {ORDER_STATUS_LABELS_AR[order.status]}
                                    </span>
                                  </span>
                                </div>
                                <ul className="mt-2 space-y-1">
                                  {order.items.map((item) => (
                                    <li key={item.id} className="flex items-baseline justify-between gap-2 text-[12px]">
                                      <span className="min-w-0 truncate font-bold text-[#eef6ea]">
                                        {item.product_name_snapshot} <span className="text-[#9fb8a8]">({item.size})</span>
                                        {item.notes ? <span className="text-[#9fb8a8]"> · {item.notes}</span> : null}
                                      </span>
                                      <span className="shrink-0 font-extrabold text-[#9fb8a8]">× {count(item.quantity)} · {money(item.subtotal)}</span>
                                    </li>
                                  ))}
                                </ul>
                                <p className="mt-2 border-t border-white/10 pt-2 text-[12px] font-extrabold text-[#eef6ea]">الإجمالي {money(order.total_amount)}</p>
                              </article>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </>
            )}
          </>
        )}
      </div>
    </div>
  )
}
