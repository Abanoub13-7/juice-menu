import { useCallback, useEffect, useMemo, useState } from 'react'
import { Download, Search, Trash2 } from 'lucide-react'
import StaffNav from '../components/StaffNav'
import ConsoleSectionNav from '../components/ConsoleSectionNav'
import { CONSOLE_PAGE, ConsoleGlow, ConsoleStyle, PageHeader } from '../components/console'
import { getBaristaSession } from '../lib/baristaAuth'
import { amIPlatformAdmin, shopAccess, type ShopRole } from '../lib/staff'
import { useShop } from '../context/ShopContext'
import { isSupabaseConfigured } from '../lib/supabase'
import {
  ARCHIVE_PAGE_SIZE,
  ARCHIVE_RETENTION_MONTHS,
  OrderError,
  deleteOldCompletedOrders,
  listOrderArchive,
  type ArchiveOrderRow,
  type ArchiveQuery,
} from '../lib/orders'
import { addDaysToDateString, isValidDateString, startOfBusinessDay, todayInBusinessZone } from '../lib/dailyReport'
import { BUSINESS_TIME_ZONE, formatMoney, formatOrderTime } from '../utils/format'
import { ORDER_STATUS_LABELS_AR, type OrderStatus } from '../types/order'

/**
 * /s/<slug>/admin/all-orders: every order the shop ever took, in one read-only table.
 *
 * Three questions: what happened on a day, what happened to one order he is holding a
 * receipt for, and how far back the history goes before it can be cleared. The table
 * never writes. The one write on this page is the cleanup at the bottom, and it only
 * unlocks after the export has been downloaded: those rows are the shop's revenue
 * history, so the file is the record that outlives them.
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

export default function AdminAllOrdersPage() {
  const shop = useShop()
  const [role, setRole] = useState<ShopRole | null>(null)
  const [admin, setAdmin] = useState(false)
  const [checking, setChecking] = useState(true)
  const [allowed, setAllowed] = useState(false)

  const [from, setFrom] = useState('')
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

  // The cleanup: the export has to finish in this session before the delete unlocks,
  // so nobody can delete a window they have not saved first.
  const [exported, setExported] = useState(0)
  const [exporting, setExporting] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const canDelete = role === 'owner' || admin

  const load = useCallback(async (query: ArchiveQuery, pageIndex: number) => {
    setLoading(true)
    try {
      const result = await listOrderArchive(query, pageIndex * ARCHIVE_PAGE_SIZE)
      setRows(result.rows)
      setTotal(result.total)
      setError(null)
    } catch (err) {
      setError(err instanceof OrderError ? err.userMessage : 'تعذر تحميل الطلبات')
    } finally {
      setLoading(false)
    }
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
      const platformAdmin = await amIPlatformAdmin().catch(() => false)
      if (cancelled) return
      setRole(access.role)
      setAdmin(platformAdmin)
      const canRead = access.canManage || platformAdmin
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
    setPage(0)
    setApplied(queryFromState())
    setNotice(null)
  }

  function resetFilters() {
    setFrom('')
    setTo('')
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
      setExported(collected.length)
      setNotice(`تم تنزيل ${count(collected.length)} طلب في ملف CSV.`)
    } catch (err) {
      setError(err instanceof OrderError ? err.userMessage : 'تعذر تصدير الطلبات')
    } finally {
      setExporting(false)
    }
  }

  async function deleteOld() {
    setDeleting(true)
    try {
      const removed = await deleteOldCompletedOrders(ARCHIVE_RETENTION_MONTHS)
      setConfirming(false)
      setExported(0)
      setNotice(`تم حذف ${count(removed)} طلب مكتمل أقدم من ${count(ARCHIVE_RETENTION_MONTHS)} شهور.`)
      await load(applied, page)
    } catch (err) {
      setError(err instanceof OrderError ? err.userMessage : 'تعذر حذف الطلبات القديمة')
      setConfirming(false)
    } finally {
      setDeleting(false)
    }
  }

  const windowLabel = useMemo(() => `${count(ARCHIVE_RETENTION_MONTHS)} شهور`, [])

  if (!isSupabaseConfigured) {
    return <Centered>السجل غير متاح — لم يتم ربط قاعدة البيانات بعد</Centered>
  }
  if (checking) return <Centered>جارِ التحقق من الدخول...</Centered>
  if (!allowed) return <Centered>الشاشة دي لصاحب المحل أو المدير.</Centered>

  const field = 'min-h-11 w-full rounded-xl border border-white/10 bg-white/[0.06] px-3 text-[13px] font-bold text-[#eef6ea]'

  return (
    <div dir="rtl" className={`${CONSOLE_PAGE} pf-console`}>
      <ConsoleStyle />
      <ConsoleGlow />
      <StaffNav admin={admin} role={role} />
      <div className="relative z-10 mx-auto w-full max-w-3xl pt-4">
        <PageHeader
          title="كل الطلبات"
          subtitle="كل طلب أخده المحل، الأحدث الأول. للقراءة فقط، واليوم فيها بيبدأ من 6 الصبح زي باقي الشاشات."
        />
        <ConsoleSectionNav current="all" />

        {/* Filters: a date range, a status, a channel, and a code or phone. */}
        <div className="mt-4 rounded-2xl border border-white/10 bg-white/[0.05] p-3">
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="block text-[11px] font-bold text-[#9fb8a8]">من يوم</span>
              <input type="date" value={from} max={to || undefined} onChange={(event) => setFrom(event.target.value)} className={`mt-1 ${field}`} />
            </label>
            <label className="block">
              <span className="block text-[11px] font-bold text-[#9fb8a8]">لـ يوم</span>
              <input type="date" value={to} min={from || undefined} onChange={(event) => setTo(event.target.value)} className={`mt-1 ${field}`} />
            </label>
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

        {/* The cleanup. Export first, delete second: the file is the only record left. */}
        <div className="mt-6 rounded-2xl border border-white/10 bg-white/[0.04] p-3">
          <h2 className="text-[13px] font-extrabold text-[#eef6ea]">تنزيل السجل وتنظيف القديم</h2>
          <p className="mt-1 text-[12px] leading-6 text-[#9fb8a8]">
            الأول نزّل الطلبات اللي في الفلتر فوق كملف CSV، وبعد ما التنزيل يبدأ تقدر تحذف الطلبات المكتملة الأقدم من {windowLabel}.
          </p>
          <button
            type="button"
            onClick={() => void exportCsv()}
            disabled={exporting}
            className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-white/15 px-3 text-[13px] font-extrabold text-[#c8f08a] disabled:opacity-50"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            {exporting ? 'بننزّل الملف...' : 'تنزيل CSV للفلتر الحالي'}
          </button>
          {exported > 0 && <p className="mt-2 text-[11px] font-bold text-[#9fb8a8]">اتنزّل {count(exported)} طلب في الملف.</p>}

          {canDelete && (
            <button
              type="button"
              onClick={() => setConfirming(true)}
              disabled={exported === 0}
              className="mt-2 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#ff6b6b]/40 px-3 text-[13px] font-extrabold text-[#ffb4b4] disabled:opacity-35"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              حذف المكتملة الأقدم من {windowLabel}
            </button>
          )}
          {canDelete && exported === 0 && (
            <p className="mt-2 text-[11px] font-bold text-[#9fb8a8]">الحذف مقفول لحد ما تنزّل الملف الأول.</p>
          )}
        </div>
      </div>

      {confirming && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-3 sm:items-center">
          <div role="dialog" aria-modal="true" className="w-full max-w-md rounded-2xl border border-white/10 bg-[#07170f] p-4 shadow-2xl">
            <h2 className="text-[15px] font-extrabold text-[#eef6ea]">حذف الطلبات المكتملة الأقدم من {windowLabel}</h2>
            <p className="mt-2 text-[12.5px] leading-6 text-[#cfe3d3]">
              ده بيمسح نهائي طلبات مكتملة قديمة من قاعدة البيانات، ومش ممكن الرجوع فيه.
            </p>
            <p className="mt-2 text-[12.5px] leading-6 text-[#ffb4b4]">
              الطلبات دي هي سجل الإيراد بتاع المحل: بعد الحذف تقرير اليوم والأرقام القديمة هتتغيّر، وملف الـ CSV اللي نزّلته هو النسخة الوحيدة اللي هتفضل.
            </p>
            <p className="mt-2 text-[12px] font-bold text-[#9fb8a8]">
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
