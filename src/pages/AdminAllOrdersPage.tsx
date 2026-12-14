import { useLocation, useNavigate } from 'react-router-dom'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CalendarDays, Download, Search, Trash2 } from 'lucide-react'
import StaffNav from '../components/StaffNav'
import ConsoleSectionNav from '../components/ConsoleSectionNav'
import { CONSOLE_PAGE, ConsoleGlow, ConsoleStyle, PageHeader } from '../components/console'
import { getBaristaSession } from '../lib/baristaAuth'
import OfflineBanner from '../components/OfflineBanner'
import { loadAdminSnapshot, useAdminCopy } from '../lib/adminCache'
import { amIPlatformAdmin, shopAccessWithin, type ShopRole } from '../lib/staff'
import { useShop } from '../context/ShopContext'
import { isSupabaseConfigured } from '../lib/supabase'
import {
  ARCHIVE_PAGE_SIZE,
  ARCHIVE_RETENTION_MONTHS,
  OrderError,
  deleteCompletedOrdersByIds,
  listOrderArchive,
  type ArchiveOrderRow,
  type ArchiveQuery,
} from '../lib/orders'
import { addDaysToDateString, isValidDateString, startOfBusinessDay, todayInBusinessZone } from '../lib/dailyReport'
import { BUSINESS_TIME_ZONE, formatMoney, formatOrderTime } from '../utils/format'
import { ORDER_STATUS_LABELS_AR, type OrderStatus } from '../types/order'
import AccessDeniedOrOffline from '../components/AccessDeniedOrOffline'

/**
 * /s/<slug>/admin/all-orders: every order the shop ever took, in one read-only table.
 *
 * Three questions: what happened on a day, what happened to one order he is holding a
 * receipt for, and how far back the history goes before it can be cleared. The table
 * never writes. The one write on this page is the cleanup at the bottom.
 *
 * The cleanup has its own window, the same one the database deletes: completed orders
 * older than the retention window. It unlocks only after a file of exactly that window
 * has been downloaded and the file's row count matches the window's row count, so a
 * small export of today's orders can never authorise clearing older history that was
 * never exported.
 */

function count(value: number): string {
  return new Intl.NumberFormat('ar-EG-u-nu-latn').format(value)
}

function money(value: number): string {
  return formatMoney(Number(value) || 0)
}

const dayParts = new Intl.DateTimeFormat('en-CA', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: BUSINESS_TIME_ZONE })

/** The calendar date on its own as plain digits: the Arabic date format carries
 *  direction marks that scramble a date printed beside an Arabic clock, so the parts
 *  are joined here instead of formatted in Arabic. */
function shortDay(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  const pick = (type: string) => dayParts.formatToParts(date).find((part) => part.type === type)?.value ?? ''
  return `${pick('year')}/${pick('month')}/${pick('day')}`
}

function channelLabel(channel: string | null): string {
  if (channel === 'delivery') return 'توصيل'
  if (channel === 'table') return 'صالة'
  return 'منيو'
}

const STATUSES: OrderStatus[] = ['new', 'preparing', 'ready', 'on_the_way', 'delivered', 'completed', 'cancelled']

const CSV_HEADERS = ['كود الطلب', 'الوقت', 'القناة', 'الطاولة', 'العميل', 'الموبايل', 'الإجمالي', 'الحالة', 'مين تعامل']

function csvCell(value: string | number | null): string {
  const text = value === null || value === undefined ? '' : String(value)
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

function rowToCsv(row: ArchiveOrderRow): string {
  return [
    row.display_code,
    row.created_at,
    channelLabel(row.channel),
    row.table_number === null ? '' : row.table_number,
    row.customer_name ?? '',
    row.customer_phone ?? '',
    row.total_amount,
    ORDER_STATUS_LABELS_AR[row.status] ?? row.status,
    row.handled_by ?? '',
  ].map(csvCell).join(',')
}

/** What the archive saves: the page of rows it read and the access it opened under. */
type ArchiveCopy = { rows: ArchiveOrderRow[]; total: number; role: ShopRole | null; canManage: boolean }

/** dd/mm/yyyy as the console writes dates, and back to the ISO value the query needs. */
function toConsoleDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  return match ? `${match[3]}/${match[2]}/${match[1]}` : ''
}

/** An Arabic keyboard sends ٠١٢٣ where the parser wants 0123. The box shows them as the
 *  digits they are, so what he typed and what he sees agree. */
function asciiDigits(text: string): string {
  return text
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
}

function fromConsoleDate(text: string): string | null {
  // A dash or a dot instead of a slash is still the date he meant.
  const match = /^(\d{1,2})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{4})$/.exec(asciiDigits(text).trim())
  if (!match) return null
  const day = Number(match[1])
  const month = Number(match[2])
  const year = Number(match[3])
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

/** Opens the phone's own calendar. Where the browser has no picker, the field takes the
 *  focus and the guest types instead - either way it is one control, not a format to learn. */
function openPicker(input: HTMLInputElement | null) {
  if (!input) return
  const picker = input as HTMLInputElement & { showPicker?: () => void }
  if (typeof picker.showPicker === 'function') {
    try { picker.showPicker(); return } catch { /* the browser refused; fall back to the field */ }
  }
  input.focus()
  input.click()
}

export default function AdminAllOrdersPage({ embedded = false }: { embedded?: boolean } = {}) {
  const location = useLocation()
  const navigate = useNavigate()
  const shop = useShop()
  const [role, setRole] = useState<ShopRole | null>(null)
  const [admin, setAdmin] = useState(false)
  const [checking, setChecking] = useState(true)
  const [allowed, setAllowed] = useState(false)

  const [from, setFrom] = useState('')
  // What is actually in the two boxes. The box cannot show a date it has not finished
  // parsing: that is what made typing impossible - every keystroke was thrown away and the
  // box stayed empty. The text is kept as typed, the ISO value follows it when it parses.
  const [fromText, setFromText] = useState('')
  const [toText, setToText] = useState('')
  // The phone's own calendar, one tap away, for whoever would rather pick than type.
  const fromPicker = useRef<HTMLInputElement>(null)
  const toPicker = useRef<HTMLInputElement>(null)
  const [dateProblem, setDateProblem] = useState<string | null>(null)
  const [to, setTo] = useState('')
  const [status, setStatus] = useState<'' | OrderStatus>('')
  const [channel, setChannel] = useState<'' | 'table' | 'menu' | 'delivery'>('')
  const [search, setSearch] = useState('')
  const [applied, setApplied] = useState<ArchiveQuery>({})
  const [page, setPage] = useState(0)

  const [rows, setRows] = useState<ArchiveOrderRow[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  // The general export is a tool of its own; it never unlocks the cleanup.
  const [filteredExport, setFilteredExport] = useState(0)
  const [exporting, setExporting] = useState(false)
  // The cleanup: how many orders the database would delete right now, and how many of
  // them the downloaded file actually carried. The delete stays shut until the two
  // numbers are equal, so the file always covers everything it removes.
  const [purgeCount, setPurgeCount] = useState<number | null>(null)
  // The ids the downloaded file carried. The delete is handed exactly this list and
  // nothing else, so a row that was not in the file cannot be removed.
  const [purgeIds, setPurgeIds] = useState<string[] | null>(null)
  const [purgeExported, setPurgeExported] = useState<number | null>(null)
  const [purgeExporting, setPurgeExporting] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [userId, setUserId] = useState<string | null>(null)
  // The page of the archive this phone last read, so it opens on it with no connection.
  const copy = useAdminCopy<ArchiveCopy>('archive', shop.id, userId)

  const canDelete = role === 'owner' || admin
  // The delete opens only when a downloaded file carried exactly the rows the database
  // would remove. A narrower file leaves it shut: the export is the only record that
  // outlives those orders, so it has to cover every one of them.
  const purgeReady = purgeCount !== null && purgeCount > 0 && purgeIds !== null && purgeIds.length === purgeCount

  const load = useCallback(async (query: ArchiveQuery, pageIndex: number) => {
    setLoading(true)
    try {
      const result = await listOrderArchive(query, pageIndex * ARCHIVE_PAGE_SIZE)
      setRows(result.rows)
      setTotal(result.total)
      setError(null)
      copy.save({ rows: result.rows, total: result.total, role, canManage: true })
    } catch (err) {
      // The last page of the archive this phone saw, with the time it was read.
      const saved = copy.restore()
      if (saved) {
        setRows(saved.rows)
        setTotal(saved.total)
        setError(null)
      } else {
        setError(err instanceof OrderError ? err.userMessage : 'تعذر تحميل الطلبات')
      }
    } finally {
      setLoading(false)
    }
  }, [copy.restore, copy.save, role])

  useEffect(() => {
    let cancelled = false
    async function evaluate() {
      if (!isSupabaseConfigured) return setChecking(false)
      const session = await getBaristaSession()
      if (!session) {
        if (!cancelled) { setChecking(false); setAllowed(false); navigate('/login', { replace: true, state: { from: location.pathname } }) }
        return
      }
      const access = await shopAccessWithin(shop.id).catch(() => null)
      const platformAdmin = await amIPlatformAdmin().catch(() => false)
      if (cancelled) return
      const saved = access?.canManage ? null : loadAdminSnapshot<ArchiveCopy>('archive', shop.id, session.user.id)
      setUserId(session.user.id)
      setRole(access?.role ?? saved?.data.role ?? null)
      setAdmin(platformAdmin)
      const canRead = Boolean(access?.canManage) || platformAdmin || Boolean(saved?.data.canManage)
      setAllowed(canRead)
      setChecking(false)
    }
    void evaluate()
    return () => { cancelled = true }
  }, [shop.id])

  useEffect(() => {
    if (!allowed) return
    void load(applied, page)
  }, [allowed, applied, page, load])


  // A date is a trading day, the same one the day report uses: it starts at the shop's
  // own hour, so an order at 1 AM belongs to the night before.
  const queryFromState = useCallback((): ArchiveQuery => {
    const fromDay = isValidDateString(from) ? startOfBusinessDay(from).toISOString() : null
    const toDay = isValidDateString(to)
      ? startOfBusinessDay(addDaysToDateString(to, 1)).toISOString()
      : null
    return {
      from: fromDay,
      to: toDay,
      status: status || null,
      channel: channel || null,
      search: search.trim() || null,
    }
  }, [from, to, status, channel, search])

  function applyFilters() {
    // The dates are checked here, where he asked for the list, not on every keystroke: a
    // half-typed date is not a mistake, it is a date being typed.
    const unfinished = [fromText, toText].some((text) => text.trim() !== '' && fromConsoleDate(text) === null)
    if (unfinished) {
      setDateProblem('اكتب التاريخ بالشكل يوم/شهر/سنة')
      return
    }
    setDateProblem(null)
    setPage(0)
    setApplied(queryFromState())
    setNotice(null)
  }

  function resetFilters() {
    setFrom('')
    setTo('')
    setFromText('')
    setToText('')
    setDateProblem(null)
    setStatus('')
    setChannel('')
    setSearch('')
    setPage(0)
    setApplied({})
    setNotice(null)
  }

  const pages = Math.max(1, Math.ceil(total / ARCHIVE_PAGE_SIZE))

  /** Every order the current filter matches, not only the page on screen: the file is
   *  what survives the cleanup, so it has to be the whole window. */
  async function exportCsv() {
    setExporting(true)
    setError(null)
    try {
      const query = applied
      const collected: ArchiveOrderRow[] = []
      let offset = 0
      for (let guard = 0; guard < 200; guard += 1) {
        const chunk = await listOrderArchive(query, offset, 200)
        collected.push(...chunk.rows)
        offset += chunk.rows.length
        if (chunk.rows.length < 200 || collected.length >= chunk.total) break
      }
      const csv = [CSV_HEADERS.join(','), ...collected.map(rowToCsv)].join('\r\n')
      const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      const stamp = todayInBusinessZone()
      link.href = url
      link.download = `orders-${shop.id}-${stamp}.csv`
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
      setFilteredExport(collected.length)
      setNotice(`تم تنزيل ${count(collected.length)} طلب في ملف CSV. الملف ملخص لكل طلب، مش نسخة تصلح ترجّع منها الطلبات.`)
    } catch (err) {
      setError(err instanceof OrderError ? err.userMessage : 'تعذر تصدير الطلبات')
    } finally {
      setExporting(false)
    }
  }

  /** Downloads the cleanup window itself, which is the only file that unlocks the
   *  delete. Paged the same way the general export is, so the count is the whole
   *  window and not just the page on screen. */
  async function exportPurgeWindow() {
    setPurgeExporting(true)
    setError(null)
    try {
      const collected: ArchiveOrderRow[] = []
      let offset = 0
      for (let guard = 0; guard < 200; guard += 1) {
        const chunk = await listOrderArchive(purgeQuery, offset, 200)
        collected.push(...chunk.rows)
        offset += chunk.rows.length
        if (chunk.rows.length < 200 || collected.length >= chunk.total) break
      }
      const csv = [CSV_HEADERS.join(','), ...collected.map(rowToCsv)].join('\r\n')
      const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `orders-${shop.id}-${todayInBusinessZone()}-cleanup.csv`
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
      setPurgeIds(collected.map((row) => row.id))
      setPurgeExported(collected.length)
      const live = await refreshPurgeCount()
      setNotice(
        live !== null && live === collected.length
          ? `تم تنزيل ${count(collected.length)} طلب — الحذف بيمسح الطلبات دي بالظبط، مش أي طلب تاني.`
          : `تم تنزيل ${count(collected.length)} طلب، بس العدد اتغيّر بعد التنزيل. نزّل الملف تاني.`,
      )
    } catch (err) {
      setError(err instanceof OrderError ? err.userMessage : 'تعذر تصدير الطلبات')
    } finally {
      setPurgeExporting(false)
    }
  }

  async function deleteOld() {
    setDeleting(true)
    try {
      if (!purgeIds || purgeIds.length === 0) return
      const removed = await deleteCompletedOrdersByIds(purgeIds, ARCHIVE_RETENTION_MONTHS)
      setConfirming(false)
      setPurgeIds(null)
      setPurgeExported(null)
      const left = await refreshPurgeCount()
      setNotice(
        left
          ? `تم حذف ${count(removed)} طلب خلص وأقدم من ${windowLabel}، وفاضل ${count(left)} لسه في النافذة دي.`
          : `تم حذف ${count(removed)} طلب خلص وأقدم من ${windowLabel}.`,
      )
      await load(applied, page)
    } catch (err) {
      setError(err instanceof OrderError ? err.userMessage : 'تعذر حذف الطلبات القديمة')
      setConfirming(false)
    } finally {
      setDeleting(false)
    }
  }

  const windowLabel = useMemo(() => `${count(ARCHIVE_RETENTION_MONTHS)} شهور`, [])

  /** The window the cleanup removes: finished orders created before now minus the
   *  retention window. «Finished» is the same rule the money uses, so a delivery order
   *  that was delivered counts here too, not only a dine-in order marked completed.
   *  The archive filter treats `to` as an exclusive upper bound, which is the same
   *  comparison the delete makes. */
  const purgeQuery = useMemo<ArchiveQuery>(() => {
    // Same arithmetic as `now() - make_interval(months => n)`: step back the month and
    // clamp the day, so a cutoff on the 29th-31st lands where the database lands and the
    // file's row count can equal the delete's row count instead of failing shut for no
    // reason.
    const now = new Date()
    const day = now.getDate()
    const cutoff = new Date(now.getTime())
    cutoff.setDate(1)
    cutoff.setMonth(cutoff.getMonth() - ARCHIVE_RETENTION_MONTHS)
    const lastDay = new Date(cutoff.getFullYear(), cutoff.getMonth() + 1, 0).getDate()
    cutoff.setDate(Math.min(day, lastDay))
    return { to: cutoff.toISOString(), status: 'settled' }
  }, [])

  const refreshPurgeCount = useCallback(async () => {
    try {
      const result = await listOrderArchive(purgeQuery, 0, 1)
      setPurgeCount(result.total)
      return result.total
    } catch {
      setPurgeCount(null)
      return null
    }
  }, [purgeQuery])
  useEffect(() => {
    if (!allowed) return
    void refreshPurgeCount()
  }, [allowed, refreshPurgeCount])

  if (!isSupabaseConfigured) {
    return <Centered>السجل غير متاح — لم يتم ربط قاعدة البيانات بعد</Centered>
  }
  if (checking) return <Centered>جارِ التحقق من الدخول...</Centered>
  if (!allowed) return <Centered><AccessDeniedOrOffline shopId={shop.id} /></Centered>

  const field = 'min-h-11 w-full rounded-xl border border-white/10 bg-white/[0.06] px-3 text-[16px] md:text-[13px] font-bold text-[#eef6ea]'

  return (
    <div dir="rtl" className={`${CONSOLE_PAGE} pf-console`}>
      <ConsoleStyle />
      <ConsoleGlow />
      {!embedded && <StaffNav admin={admin} role={role} shell />}
      <div className="relative z-10 mx-auto w-full max-w-3xl lg:max-w-5xl xl:max-w-6xl pt-4">
        {copy.offline && (
          <OfflineBanner
            offline
            savedAt={copy.savedAt}
            pending={0}
            failed={[]}
            syncing={false}
            keptLabel="طلبات"
            onSync={() => { void load(applied, page) }}
            onDropFailed={() => undefined}
          />
        )}
        <PageHeader
          brand={{ color: shop.brand_color, logo: shop.logo_url, name: shop.name_ar }}
          title="كل الطلبات"
          subtitle="كل طلب أخده المحل، الأحدث الأول. للقراءة فقط، واليوم فيها بيبدأ من 6 الصبح زي باقي الشاشات."
        />
        <ConsoleSectionNav current="all" />

        {/* Filters: a date range, a status, a channel, and a code or phone. */}
        <div className="mt-4 rounded-2xl border border-white/10 bg-white/[0.05] p-3">
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="block text-[11px] font-bold text-[#9fb8a8]">من يوم</span>
              <span className="relative mt-1 block">
                <input
                  type="text"
                  inputMode="numeric"
                  dir="ltr"
                  placeholder="التاريخ"
                  aria-label="من يوم، بالشكل يوم/شهر/سنة"
                  value={fromText}
                  onChange={(event) => {
                    const raw = asciiDigits(event.target.value)
                    setFromText(raw)
                    setFrom(fromConsoleDate(raw) ?? '')
                    setDateProblem(null)
                  }}
                  onBlur={() => setDateProblem(fromText.trim() && fromConsoleDate(fromText) === null ? 'اكتب التاريخ بالشكل يوم/شهر/سنة' : null)}
                  className={`${field} pl-12`}
                />
                <input
                  ref={fromPicker}
                  type="date"
                  value={from}
                  aria-hidden="true"
                  tabIndex={-1}
                  onChange={(event) => { setFrom(event.target.value); setFromText(toConsoleDate(event.target.value)); setDateProblem(null) }}
                  className="pointer-events-none absolute h-0 w-0 opacity-0"
                />
                <button type="button" onClick={() => openPicker(fromPicker.current)} aria-label="اختار من يوم من التقويم" className="absolute end-0 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-xl text-[#9fb8a8]">
                  <CalendarDays className="h-4 w-4" aria-hidden="true" />
                </button>
              </span>
            </label>
            <label className="block">
              <span className="block text-[11px] font-bold text-[#9fb8a8]">لـ يوم</span>
              <span className="relative mt-1 block">
                <input
                  type="text"
                  inputMode="numeric"
                  dir="ltr"
                  placeholder="التاريخ"
                  aria-label="لـ يوم، بالشكل يوم/شهر/سنة"
                  value={toText}
                  onChange={(event) => {
                    const raw = asciiDigits(event.target.value)
                    setToText(raw)
                    setTo(fromConsoleDate(raw) ?? '')
                    setDateProblem(null)
                  }}
                  onBlur={() => setDateProblem(toText.trim() && fromConsoleDate(toText) === null ? 'اكتب التاريخ بالشكل يوم/شهر/سنة' : null)}
                  className={`${field} pl-12`}
                />
                <input
                  ref={toPicker}
                  type="date"
                  value={to}
                  aria-hidden="true"
                  tabIndex={-1}
                  onChange={(event) => { setTo(event.target.value); setToText(toConsoleDate(event.target.value)); setDateProblem(null) }}
                  className="pointer-events-none absolute h-0 w-0 opacity-0"
                />
                <button type="button" onClick={() => openPicker(toPicker.current)} aria-label="اختار لـ يوم من التقويم" className="absolute end-0 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-xl text-[#9fb8a8]">
                  <CalendarDays className="h-4 w-4" aria-hidden="true" />
                </button>
              </span>
            </label>
            {dateProblem && <p role="alert" className="col-span-2 text-[11.5px] font-bold text-[#ffcf8a]">{dateProblem}</p>}
            <label className="block">
              <span className="block text-[11px] font-bold text-[#9fb8a8]">الحالة</span>
              <select value={status} onChange={(event) => setStatus(event.target.value as '' | OrderStatus)} className={`mt-1 ${field}`}>
                <option value="">كل الحالات</option>
                {STATUSES.map((value) => (
                  <option key={value} value={value}>{ORDER_STATUS_LABELS_AR[value]}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="block text-[11px] font-bold text-[#9fb8a8]">القناة</span>
              <select value={channel} onChange={(event) => setChannel(event.target.value as '' | 'table' | 'menu' | 'delivery')} className={`mt-1 ${field}`}>
                <option value="">الكل</option>
                <option value="table">صالة</option>
                <option value="menu">منيو</option>
                <option value="delivery">توصيل</option>
              </select>
            </label>
          </div>
          <label className="mt-2 block">
            <span className="block text-[11px] font-bold text-[#9fb8a8]">كود الطلب أو رقم الموبايل</span>
            <span className="relative mt-1 block">
              <Search className="pointer-events-none absolute end-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9fb8a8]" aria-hidden="true" />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                onKeyDown={(event) => { if (event.key === 'Enter') applyFilters() }}
                placeholder="CD-8F42K أو 01012345678"
                className={`${field} pe-9`}
              />
            </span>
          </label>
          <div className="mt-3 flex gap-2">
            <button type="button" onClick={applyFilters} className="min-h-11 flex-1 rounded-xl bg-[#8ee035] px-3 text-[13px] font-extrabold text-[#07170f]">اعرض</button>
            <button type="button" onClick={resetFilters} className="min-h-11 rounded-xl border border-white/10 px-3 text-[13px] font-bold text-[#9fb8a8]">مسح الفلتر</button>
          </div>
        </div>

        {error && (
          <p className="mt-3 rounded-2xl border border-[#ff6b6b]/35 bg-white/[0.05] px-4 py-3 text-sm font-bold text-[#ffb4b4]">{error}</p>
        )}
        {notice && (
          <p className="mt-3 rounded-2xl border border-[#8ee035]/35 bg-white/[0.05] px-4 py-3 text-sm font-bold text-[#c8f08a]">{notice}</p>
        )}

        <div className="mt-3 flex items-center justify-between text-[12px] font-bold text-[#9fb8a8]">
          <span>{loading ? 'بنجهّز الطلبات...' : `${count(total)} طلب`}</span>
          <span>صفحة {count(page + 1)} من {count(pages)}</span>
        </div>

        {/* One row per order. On a phone the row is two lines; on a wide screen the
            same six cells line up as a table without any sideways scrolling. */}
        <div className="mt-2 overflow-hidden rounded-2xl border border-white/10">
          <div className="hidden bg-white/[0.06] px-3 py-2 text-[11px] font-bold text-[#9fb8a8] sm:grid sm:grid-cols-[7.5rem_5rem_3.5rem_1fr_6rem_6rem] sm:gap-2">
            <span>الكود والوقت</span>
            <span>القناة</span>
            <span>الطاولة</span>
            <span>العميل</span>
            <span>الإجمالي</span>
            <span>الحالة / مين تعامل</span>
          </div>
          {!loading && rows.length === 0 && (
            <p className="px-3 py-8 text-center text-[12px] font-bold text-[#9fb8a8]">مفيش طلبات في الفلتر ده</p>
          )}
          {rows.map((row) => (
            <div key={row.id} className="border-t border-white/5 px-3 py-2.5 sm:grid sm:grid-cols-[7.5rem_5rem_3.5rem_1fr_6rem_6rem] sm:items-center sm:gap-2">
              <div className="flex items-baseline justify-between gap-2 sm:block">
                <span className="text-[13px] font-extrabold text-[#eef6ea]">{row.display_code}</span>
                <span className="block text-[11px] font-bold leading-4 text-[#9fb8a8]">
                  <span dir="ltr" className="block tabular-nums">{shortDay(row.created_at)}</span>
                  <span className="block">{formatOrderTime(row.created_at)}</span>
                </span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] font-bold text-[#cfe3d3] sm:mt-0 sm:block">
                <span>{channelLabel(row.channel)}</span>
                <span className="text-[#9fb8a8] sm:hidden">{row.table_number ? `طاولة ${count(row.table_number)}` : ''}</span>
                <span className="sm:hidden">{row.customer_name || 'بدون اسم'}</span>
                <span className="ms-auto text-[#eef6ea] sm:hidden">{money(row.total_amount)}</span>
                <span className="sm:hidden">{ORDER_STATUS_LABELS_AR[row.status] ?? row.status}</span>
              </div>
              <span className="hidden text-[12px] font-bold text-[#cfe3d3] sm:block">{row.table_number ? count(row.table_number) : '—'}</span>
              <span className="hidden truncate text-[12px] font-bold text-[#cfe3d3] sm:block">
                {row.customer_name || '—'}
                {row.customer_phone && <span dir="ltr" className="ms-1 text-[11px] font-normal text-[#9fb8a8]">{row.customer_phone}</span>}
              </span>
              <span className="hidden text-[12px] font-extrabold text-[#eef6ea] sm:block">{money(row.total_amount)}</span>
              <span className="hidden text-[11px] font-bold sm:block">
                <span className="block text-[#cfe3d3]">{ORDER_STATUS_LABELS_AR[row.status] ?? row.status}</span>
                <span className="block text-[#9fb8a8]">{row.handled_by || '—'}</span>
              </span>
              {row.handled_by && (
                <span className="mt-1 block text-[11px] font-bold text-[#9fb8a8] sm:hidden">مين تعامل: {row.handled_by}</span>
              )}
            </div>
          ))}
        </div>

        <div className="mt-3 flex items-center gap-2">
          <button
            type="button"
            disabled={page === 0 || loading}
            onClick={() => setPage((value) => Math.max(0, value - 1))}
            className="min-h-11 flex-1 rounded-xl border border-white/10 px-3 text-[13px] font-bold text-[#cfe3d3] disabled:opacity-35"
          >
            السابق
          </button>
          <button
            type="button"
            disabled={page + 1 >= pages || loading}
            onClick={() => setPage((value) => value + 1)}
            className="min-h-11 flex-1 rounded-xl border border-white/10 px-3 text-[13px] font-bold text-[#cfe3d3] disabled:opacity-35"
          >
            التالي
          </button>
        </div>

        {/* The cleanup. Its file and its delete are the same window, by construction. */}
        <div className="mt-6 rounded-2xl border border-white/10 bg-white/[0.04] p-3">
          <h2 className="text-[13px] font-extrabold text-[#eef6ea]">تنزيل السجل وتنظيف القديم</h2>
          <p className="mt-1 text-[12px] leading-6 text-[#9fb8a8]">
            الحذف بيمسح الطلبات المكتملة الأقدم من {windowLabel} بس. عشان يفتح، نزّل ملف بنفس الطلبات دي بالظبط،
            والفلتر اللي فوق مش بيفتحه.
          </p>
          <p className="mt-1 text-[11.5px] leading-6 text-[#ffcf8a]">
            الملف ده ملخص: فيه كود كل طلب ووقته وإجماليه وحالته. مش فيه أصناف الطلب ولا سجل السواق، والاتنين بيتحذفوا مع
            الطلب ومش بيرجعوا من الملف.
          </p>

          <div className="mt-3 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2">
            <p className="text-[12px] font-bold text-[#eef6ea]">
              {purgeCount === null
                ? 'بنحسب الطلبات القديمة...'
                : purgeCount === 0
                  ? `مفيش طلبات خلصت وأقدم من ${windowLabel}، فمفيش حاجة تتحذف.`
                  : `${count(purgeCount)} طلب خلص (اتسلّم أو اتقفل) وأقدم من ${windowLabel} جاهزين للتنظيف.`}
            </p>
            {purgeExported !== null && (
              <p className="mt-1 text-[11.5px] font-bold text-[#9fb8a8]">
                الملف اللي نزّلته فيه {count(purgeExported)} طلب
                {purgeCount !== null && purgeExported !== purgeCount ? ' — العدد مش مطابق، نزّله تاني.' : '.'}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={() => void exportPurgeWindow()}
            disabled={purgeExporting || purgeCount === null || purgeCount === 0}
            className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-white/15 px-3 text-[13px] font-extrabold text-[#c8f08a] disabled:opacity-40"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            {purgeExporting ? 'بننزّل الملف...' : 'تنزيل ملف الطلبات القديمة'}
          </button>

          <button
            type="button"
            onClick={() => void exportCsv()}
            disabled={exporting}
            className="mt-2 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-white/10 px-3 text-[12px] font-bold text-[#9fb8a8] disabled:opacity-50"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            {exporting ? 'بننزّل الملف...' : 'تنزيل CSV للفلتر الحالي (مش بيفتح الحذف)'}
          </button>
          {filteredExport > 0 && (
            <p className="mt-2 text-[11px] font-bold text-[#9fb8a8]">اتنزّل {count(filteredExport)} طلب في ملف الفلتر.</p>
          )}

          {canDelete && (
            <button
              type="button"
              onClick={() => setConfirming(true)}
              disabled={!purgeReady}
              className="mt-2 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#ff6b6b]/40 px-3 text-[13px] font-extrabold text-[#ffb4b4] disabled:opacity-35"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              حذف اللي خلص وأقدم من {windowLabel}
            </button>
          )}
          {canDelete && !purgeReady && purgeCount !== null && purgeCount > 0 && (
            <p className="mt-2 text-[11px] font-bold text-[#9fb8a8]">
              الحذف مقفول لحد ما ملف الطلبات القديمة ينزل ويطابق العدد ({count(purgeCount)} طلب). الحذف بيمسح الطلبات اللي في الملف بس.
            </p>
          )}
        </div>
      </div>

      {confirming && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-3 sm:items-center">
          <div role="dialog" aria-modal="true" className="w-full max-w-md rounded-2xl border border-white/10 bg-[#07170f] p-4 shadow-2xl">
            <h2 className="text-[15px] font-extrabold text-[#eef6ea]">حذف الطلبات اللي خلصت والأقدم من {windowLabel}</h2>
            <p className="mt-2 text-[12.5px] leading-6 text-[#cfe3d3]">
              ده بيمسح نهائي طلبات مكتملة قديمة من قاعدة البيانات، ومش ممكن الرجوع فيه.
            </p>
            <p className="mt-2 text-[12.5px] leading-6 text-[#ffb4b4]">
              الطلبات دي هي سجل الإيراد بتاع المحل: بعد الحذف تقرير اليوم والأرقام القديمة هتتغيّر.
            </p>
            <p className="mt-2 text-[12.5px] leading-6 text-[#cfe3d3]">
              الملف اللي نزّلته ملخص لكل طلب (الكود والوقت والإجمالي والحالة). أصناف الطلب وسجل السواق مش في الملف،
              وبيتحذفوا مع الطلب ومش بيرجعوا منه.
            </p>
            <p className="mt-2 text-[12px] font-bold text-[#9fb8a8]">
              هيتحذف الطلبات اللي في الملف بالظبط{purgeCount === null ? '' : ` (${count(purgeCount)} طلب)`}، ومش أي طلب تاني.
              الطلبات اللي مش مكتملة مش هتتلمس، والحد {windowLabel} بس.
            </p>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => void deleteOld()}
                disabled={deleting}
                className="min-h-11 flex-1 rounded-xl bg-[#ff6b6b] px-3 text-[13px] font-extrabold text-[#2a0b0b] disabled:opacity-50"
              >
                {deleting ? 'بنحذف...' : 'امسح نهائي'}
              </button>
              <button
                type="button"
                onClick={() => setConfirming(false)}
                disabled={deleting}
                className="min-h-11 flex-1 rounded-xl border border-white/15 px-3 text-[13px] font-bold text-[#cfe3d3]"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#07170f] px-6 text-center text-sm font-bold text-[#9fb8a8]">
      {children}
    </div>
  )
}
