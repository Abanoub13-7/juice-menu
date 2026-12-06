import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { QRCodeSVG } from 'qrcode.react'
import { Check, ChevronDown, Copy, ExternalLink, FileDown, KeyRound, LogIn, Printer, Share2, Trash2 } from 'lucide-react'
import { getBaristaSession } from '../lib/baristaAuth'
import { amIPlatformAdmin } from '../lib/staff'
import {
  addDays,
  cairoToday,
  dayMonth,
  duePhase,
  markShopPaid,
  platformOverview,
  platformSaveShopPosterLayout,
  platformShopPosterLayout,
  platformShopStats,
  resetAccountPassword,
  setShopSubscription,
  shopSubscriptionHistory,
  shopSubscriptionStates,
  shopThemeStates,
  subscribeToOrders,
  type PlatformShopRow,
  type PlatformShopStats,
  type ResetResult,
  type ShopSubscriptionState,
  type ShopThemeState,
  type SubscriptionEvent,
  type SubscriptionReason,
  type SubscriptionStatus,
} from '../lib/platform'
import { serializeQrSvg } from '../lib/qrPdf'
import { isSupabaseConfigured, supabase } from '../lib/supabase'
import MenuExportProgress from '../components/MenuExportProgress'
import MenuPdfPreview from '../components/MenuPdfPreview'
import DeleteShopDialog from '../components/DeleteShopDialog'
import QrPosterEditor from '../components/QrPosterEditor'
import ShopDetailsForm from '../components/ShopDetailsForm'
import ShopThemePanel from '../components/ShopThemePanel'

function money(value: number) {
  return `${Number(value).toLocaleString('ar-EG', { maximumFractionDigits: 2 })} ج.م`
}

function count(value: number) {
  return Number(value).toLocaleString('ar-EG')
}

function cairoDayOf(iso: string) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(iso))
}

/** The last order the way he reads it: today, yesterday, or the date, with a plain line when the shop has gone quiet. */
function lastOrderFigure(iso: string | null): { text: string; quiet: string | null } {
  if (!iso) return { text: 'لسه مفيش طلبات', quiet: null }
  const day = cairoDayOf(iso)
  const today = cairoToday()
  const diff = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / 86_400_000)
  const time = new Date(iso).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Cairo' })
  if (diff <= 0) return { text: `النهارده · ${time}`, quiet: null }
  if (diff === 1) return { text: `امبارح · ${time}`, quiet: null }
  return { text: `${dayMonth(day)} · ${time}`, quiet: diff >= 5 ? `بقاله ${count(diff)} أيام من غير طلب` : null }
}

function shortDate(iso: string) {
  return new Date(iso).toLocaleDateString('ar-EG', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Africa/Cairo' })
}

function stamp(iso: string) {
  return new Date(iso).toLocaleString('ar-EG', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
}

function reasonText(reason: SubscriptionReason | null, status: SubscriptionStatus) {
  if (reason === 'auto_due') return 'إيقاف تلقائي'
  if (reason === 'payment') return 'دفعة'
  return status === 'suspended' ? 'إيقاف يدوي' : 'تفعيل يدوي'
}

/** One titled block on the shop page, so every group of controls reads the same way. */
/** One collapsed row per area: the title, a one-line summary of what is inside, and a chevron. */
function Accordion({
  title,
  summary,
  defaultOpen = false,
  children,
}: {
  title: string
  summary?: string
  defaultOpen?: boolean
  children: ReactNode
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <section className="mb-2.5 overflow-hidden rounded-2xl border border-[#e8e0d2] bg-white">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center gap-3 px-4 py-3.5 text-right active:bg-[#faf8f2]"
      >
        <span className="min-w-0 flex-1">
          <span className="block font-display text-[15px] font-bold leading-tight text-[#20352a]">{title}</span>
          {summary && !open && <span className="mt-1 block truncate text-[11px] leading-tight text-[#8a9187]">{summary}</span>}
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-[#8a9187] transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>
      {open && <div className="border-t border-[#f2ede2] px-4 py-3.5">{children}</div>}
    </section>
  )
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="mb-4 rounded-3xl border border-[#e8e0d2] bg-white p-4 shadow-sm">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="font-display text-base font-bold">{title}</h2>
        {hint && <span className="text-[11px] text-[#8a9187]">{hint}</span>}
      </div>
      {children}
    </section>
  )
}

/** /platform/shop/:shopId: everything about one shop, split into sections instead of one long card. */
export default function PlatformShopPage() {
  const { shopId = '' } = useParams()
  const navigate = useNavigate()
  const [loading, setLoading] = useState(true)
  const [allowed, setAllowed] = useState(false)
  const [row, setRow] = useState<PlatformShopRow | null>(null)
  const [missing, setMissing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const [resetting, setResetting] = useState<string | null>(null)
  const [reset, setReset] = useState<ResetResult | null>(null)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleted, setDeleted] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)
  const [menuPreview, setMenuPreview] = useState<{ pages: string[]; file: Blob; shop: string } | null>(null)
  const [menuPreviewError, setMenuPreviewError] = useState<string | null>(null)
  const [menuWorking, setMenuWorking] = useState(false)
  const [menuFailure, setMenuFailure] = useState<string | null>(null)
  const [menuBusy, setMenuBusy] = useState(false)
  const [menuNote, setMenuNote] = useState<string | null>(null)
  const [qrOpen, setQrOpen] = useState(false)
  const [qrSvg, setQrSvg] = useState<string | null>(null)
  const [savedLayout, setSavedLayout] = useState<unknown>(null)
  const [state, setState] = useState<ShopSubscriptionState | null>(null)
  const [subsReady, setSubsReady] = useState(false)
  const [theme, setTheme] = useState<ShopThemeState | null>(null)
  const [stats, setStats] = useState<PlatformShopStats | null>(null)
  const [busySub, setBusySub] = useState(false)
  const [payBusy, setPayBusy] = useState(false)
  const [payNotice, setPayNotice] = useState<string | null>(null)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [history, setHistory] = useState<SubscriptionEvent[]>([])
  const qrRef = useRef<HTMLDivElement | null>(null)
  // The menu sheet needs the shop's code even when the links section is collapsed.
  const refreshRef = useRef<() => void>(() => {})

  const load = useCallback(async () => {
    try {
      const [list, states, looks, figures] = await Promise.all([
        platformOverview(),
        shopSubscriptionStates().catch(() => null),
        shopThemeStates().catch(() => [] as ShopThemeState[]),
        platformShopStats(shopId),
      ])
      setStats(figures)
      const found = list.find((item) => item.shop_id === shopId) ?? null
      setRow(found)
      setMissing(!found)
      setSubsReady(states !== null)
      setState((states ?? []).find((item) => item.shop_id === shopId) ?? null)
      setTheme(looks.find((item) => item.shop_id === shopId) ?? null)
      setError(null)
    } catch {
      setError('تعذر تحميل بيانات المحل')
    }
  }, [shopId])

  useEffect(() => {
    refreshRef.current = () => void load()
  }, [load])

  useEffect(() => {
    let cancelled = false
    async function check() {
      if (!isSupabaseConfigured) {
        setError('قاعدة البيانات مش متوصّلة حاليًا')
        setLoading(false)
        return
      }
      const session = await getBaristaSession()
      if (!session) {
        navigate('/login', { replace: true })
        return
      }
      const isAdmin = await amIPlatformAdmin().catch(() => false)
      if (cancelled) return
      setAllowed(isAdmin)
      if (isAdmin) await load()
      if (!cancelled) setLoading(false)
    }
    void check()
    return () => { cancelled = true }
  }, [navigate, load])

  useEffect(() => {
    if (!allowed) return
    const stop = subscribeToOrders(() => refreshRef.current())
    return stop
  }, [allowed])

  async function copy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(key)
      window.setTimeout(() => setCopied(null), 2000)
    } catch {
      setError('مش قادر أنسخ، انسخ الرابط بإيدك')
    }
  }

  async function newPassword(email: string) {
    setResetting(email)
    setError(null)
    try {
      setReset(await resetAccountPassword(email))
    } catch {
      setError('تعذر إنشاء كلمة مرور جديدة')
    } finally {
      setResetting(null)
    }
  }

  async function share(url: string, shopName: string) {
    try {
      if (navigator.share) {
        await navigator.share({ title: shopName, text: `منيو ${shopName}`, url })
        return
      }
      await copy(url, 'share')
    } catch {
      // the share sheet was dismissed; nothing to report
    }
  }

  async function openQr() {
    setExporting(true)
    setError(null)
    try {
      const svg = qrRef.current ? serializeQrSvg(qrRef.current) : null
      if (!svg) throw new Error('no-qr')
      setQrSvg(svg)
      setSavedLayout(row ? await platformShopPosterLayout(row.shop_id) : null)
      setQrOpen(true)
    } catch {
      setError('تعذر تجهيز بوستر الـ QR')
    } finally {
      setExporting(false)
    }
  }

  /**
   * The shop's own A3 menu, printed from this shop's rows.
   *
   * Every read behind it is one the server refuses to anyone outside the platform: the
   * shop details call is platform-admin only, so a shop account cannot produce this sheet
   * even if it asked for it directly. The control is drawn on the platform page for the
   * same reason, and the two together are what keeps the export with the platform owner.
   */
  async function menuToken(): Promise<string> {
    if (!supabase) throw new Error('الاتصال بالسيرفر مش متظبط')
    const { data } = await supabase.auth.getSession()
    const token = data.session?.access_token
    if (!token) throw new Error('الجلسة خلصت، سجّل دخول تاني')
    return token
  }

  async function menuRequest(query: string): Promise<Response> {
    const token = await menuToken()
    const controller = new AbortController()
    const timer = window.setTimeout(() => controller.abort(), 58_000)
    try {
      return await fetch(`/api/menu-pdf?${query}`, { headers: { authorization: `Bearer ${token}` }, signal: controller.signal })
    } catch {
      throw new Error('السيرفر اتأخر في تجهيز المنيو')
    } finally {
      window.clearTimeout(timer)
    }
  }

  async function menuProblem(response: Response): Promise<Error> {
    let reason = ''
    try {
      reason = ((await response.json()) as { error?: string }).error ?? ''
    } catch {
      /* not JSON */
    }
    if (response.status === 401 || reason === 'sign-in-required') return new Error('الجلسة خلصت، سجّل دخول تاني')
    if (response.status === 403) return new Error('الحساب ده مش مسموح له بتصدير المنيو')
    if (reason === 'no-menu') return new Error('المحل ده معندوش منيو يتصدّر')
    return new Error(`السيرفر مقدرش يجهّز الملف (${response.status})`)
  }

  async function exportMenu() {
    if (!row) return
    setMenuBusy(true)
    setMenuWorking(true)
    setMenuFailure(null)
    setMenuNote(null)
    setError(null)
    try {
      // The file and the picture of its pages are asked for together, so he waits once; the
      // file is kept in the page and saved from there when he presses the button.
      const shop = encodeURIComponent(row.shop_id)
      const [fileResponse, previewResponse] = await Promise.all([
        menuRequest(`shop=${shop}`),
        menuRequest(`shop=${shop}&mode=preview`),
      ])
      const type = fileResponse.headers.get('content-type') ?? ''
      if (!fileResponse.ok || !type.includes('application/pdf')) throw await menuProblem(fileResponse)
      if (!previewResponse.ok) throw await menuProblem(previewResponse)
      const file = await fileResponse.blob()
      const preview = (await previewResponse.json()) as { pages?: string[] }
      if (!preview.pages?.length) throw new Error('الرد جه ناقص')
      setMenuPreviewError(null)
      setMenuPreview({ pages: preview.pages, file, shop: row.shop_id })
      setMenuWorking(false)
    } catch (failure) {
      setMenuFailure(`تعذر تجهيز منيو المحل: ${failure instanceof Error ? failure.message : 'خطأ غير معروف'}.`)
    } finally {
      setMenuBusy(false)
    }
  }

  /** Saves the file that was already made and shown; nothing is asked of the server again. */
  function downloadMenu() {
    if (!menuPreview) return
    try {
      const link = document.createElement('a')
      const href = URL.createObjectURL(menuPreview.file)
      link.href = href
      link.download = `${menuPreview.shop}-menu-A3.pdf`
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(href), 60_000)
      setMenuPreview(null)
      setMenuPreviewError(null)
      setMenuNote('اتنزّل ملف المنيو PDF بمقاس A3 بالعرض، هتلاقيه في التحميلات.')
    } catch {
      setMenuPreviewError('تعذر حفظ الملف على الجهاز، اضغط تاني.')
    }
  }

  async function toggleSubscription(target: PlatformShopRow) {
    const next: SubscriptionStatus = state?.status === 'suspended' ? 'active' : 'suspended'
    setBusySub(true)
    setError(null)
    try {
      await setShopSubscription(target.shop_id, next)
      await load()
    } catch {
      setError('تعذر تغيير حالة الاشتراك')
    } finally {
      setBusySub(false)
    }
  }

  async function markPaid(target: PlatformShopRow) {
    setPayBusy(true)
    setError(null)
    try {
      const result = await markShopPaid(target.shop_id)
      setPayNotice(result.due_on)
      await load()
    } catch {
      setError('تعذر تسجيل الدفعة')
    } finally {
      setPayBusy(false)
    }
  }

  async function openHistory(target: PlatformShopRow) {
    if (historyOpen) {
      setHistoryOpen(false)
      return
    }
    setHistoryOpen(true)
    try {
      setHistory(await shopSubscriptionHistory(target.shop_id))
    } catch {
      setHistory([])
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#fbfaf6] px-6 text-sm text-[#687268]">جارِ التحميل...</div>
    )
  }

  if (!allowed) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[#fbfaf6] px-6 text-center">
        <p className="text-sm text-[#687268]">الصفحة دي لصاحب المنصة بس</p>
        <Link to="/shops" className="text-sm font-bold text-[#2f805e]">كل المحلات</Link>
      </div>
    )
  }

  const origin = typeof window === 'undefined' ? '' : window.location.origin

  if (missing || !row) {
    return (
      <div className="min-h-screen bg-[#fbfaf6] px-4 py-6 text-[#20352a]">
        <div className="mx-auto w-full max-w-3xl">
          <Link to="/platform" className="text-[12px] font-bold text-[#2f805e]">رجوع للمحلات</Link>
          <p className="mt-6 rounded-3xl border border-[#e8e0d2] bg-white px-4 py-6 text-center text-sm text-[#687268]">
            {deleted ?? 'المحل ده مش موجود'}
          </p>
        </div>
      </div>
    )
  }

  const menuUrl = `${origin}/s/${row.shop_id}`
  const loginUrl = `${origin}/s/${row.shop_id}/barista/login`
  const status: SubscriptionStatus = state?.status ?? 'active'
  const suspended = status === 'suspended'
  const grace = state?.grace_days ?? 0
  const phase = duePhase(state?.due_on ?? null, grace, cairoToday())
  const late = !suspended && (phase === 'due-today' || phase === 'grace' || phase === 'late')
  const lastOrder = lastOrderFigure(row.last_order_at)
  const dueLine = (() => {
    if (!state?.due_on || phase === 'none') return 'مفيش استحقاق مسجّل'
    const due = dayMonth(state.due_on)
    const lastOpen = addDays(state.due_on, grace)
    if (phase === 'upcoming') return `الاستحقاق الجاي: ${due}${grace > 0 ? ` · سماح ${count(grace)} يوم` : ''}`
    if (phase === 'due-today') return `الاستحقاق النهارده · آخر يوم ${dayMonth(lastOpen)}`
    if (phase === 'grace') {
      return cairoToday() === lastOpen
        ? 'آخر يوم سماح · هيتوقف تلقائي بكرة'
        : `في فترة السماح · هيتوقف ${dayMonth(addDays(lastOpen, 1))}`
    }
    return 'متأخر · هيتوقف في التشغيل الجاي'
  })()

  const subSummary = subsReady ? `${suspended ? 'موقوف' : late ? 'متأخر' : 'نشط'} · ${dueLine}` : 'مش متاح'
  const accountSummary = (row.owner_emails ?? '').split(',')[0]?.trim() || 'إيميل الدخول والروابط'

  return (
    <div className="min-h-screen bg-[#fbfaf6] px-4 py-5 text-[#20352a] sm:py-8">
      <div className="mx-auto w-full max-w-3xl">
        <Link to="/platform" className="inline-flex items-center gap-1 text-[12px] font-bold text-[#2f805e]">
          ← كل المحلات
        </Link>

        <header className="mb-4 mt-3 flex items-center gap-3">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-[#e8e0d2] bg-white">
            {theme?.logo_url
              ? <img src={theme.logo_url} alt="" className="h-full w-full object-contain" />
              : <span className="font-display text-lg text-[#8a9187]">{row.name_ar.slice(0, 1)}</span>}
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="break-words font-display text-xl font-bold leading-tight">{row.name_ar}</h1>
            <p dir="ltr" className="truncate text-[11px] text-[#8a9187]">{row.name_en} · {row.shop_id}</p>
          </div>
          {subsReady && (
            <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${
              suspended ? 'bg-[#fdecec] text-[#9b2c2c]' : late ? 'bg-[#fdf5e7] text-[#8a5a13]' : 'bg-[#eef5f1] text-[#2f805e]'
            }`}>
              {suspended ? 'موقوف' : late ? 'متأخر' : 'نشط'}
            </span>
          )}
        </header>

        {deleted && (
          <div className="mb-4 rounded-2xl border border-[#cfe3d8] bg-[#f1f7f3] px-4 py-3">
            <p className="text-sm font-bold text-[#20352a]">{deleted}</p>
            <Link to="/platform" className="mt-1 inline-block text-[11px] font-bold text-[#2f805e]">رجوع للمحلات</Link>
          </div>
        )}
        {error && <p className="mb-4 rounded-xl bg-[#fdecec] px-4 py-3 text-sm text-[#9b2c2c]">{error}</p>}

        <Section title="الإحصائيات" hint="من ٦ الصبح بتوقيت القاهرة">
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-xl bg-[#f5f0e4] px-3 py-2.5">
              <p className="text-[10px] text-[#687268]">طلبات النهارده</p>
              <p className="mt-1 font-display text-2xl font-bold leading-none">{count(row.orders_today)}</p>
            </div>
            <div className="rounded-xl bg-[#f5f0e4] px-3 py-2.5">
              <p className="text-[10px] text-[#687268]">إيراد النهارده</p>
              <p className="mt-1 font-display text-lg font-bold leading-none">{money(row.revenue_today)}</p>
            </div>
          </div>

          <div className="mt-2 divide-y divide-[#f2ede2] rounded-xl border border-[#eee8dd]">
            {([
              ['إجمالي الطلبات', stats ? count(stats.orders_total) : '—'],
              ['إجمالي الإيراد', stats ? money(stats.revenue_total) : '—'],
              ['آخر طلب', lastOrder.text],
              ['متوسط الطلب ٣٠ يوم', stats ? money(stats.avg_order_30d) : '—'],
            ] as [string, string][]).map(([label, value]) => (
              <div key={label} className="flex items-baseline justify-between gap-3 px-3 py-2">
                <span className="text-[11px] text-[#687268]">{label}</span>
                <span className="font-display text-sm font-bold text-[#20352a]">{value}</span>
              </div>
            ))}
          </div>

          <p className="mt-2 text-[10px] text-[#8a9187]">
            أول طلب {stats?.first_order_at ? shortDate(stats.first_order_at) : '—'} · {count(row.staff_count)} حساب · {count(row.catalog_count)} صف منيو
          </p>

          {lastOrder.quiet && <p className="mt-2 text-[11px] font-bold text-[#9b6b1f]">{lastOrder.quiet}</p>}

          {stats && stats.by_day.length > 0 && (
            <div className="mt-4">
              <div className="mb-2 flex items-baseline justify-between gap-3">
                <p className="text-[11px] font-bold text-[#20352a]">
                  آخر ١٤ يوم
                  <span className="ms-1 font-normal text-[#8a9187]">من {dayMonth(stats.by_day.slice(-14)[0].day)} لـ {dayMonth(stats.by_day.slice(-14).slice(-1)[0].day)}</span>
                </p>
                <span className="text-[10px] text-[#687268]">{count(stats.orders_30d)} طلب في ٣٠ يوم · {money(stats.revenue_30d)}</span>
              </div>
              <div className="flex h-24 items-end justify-between gap-1 pe-0.5">
                {stats.by_day.slice(-14).map((point) => (
                  <div key={point.day} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1">
                    <div
                      className={`w-full rounded-t-md ${point.orders > 0 ? 'bg-[#2f805e]' : 'bg-[#e8e0d2]'}`}
                      style={{ height: `${Math.max(4, Math.round((point.orders / Math.max(1, ...stats.by_day.map((item) => item.orders))) * 72))}px` }}
                      title={`${point.day}: ${point.orders}`}
                    />
                    <span className="truncate text-[9px] text-[#8a9187]">{point.day.slice(8)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {stats && Object.keys(stats.by_status).length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {([['new', 'جديد'], ['preparing', 'قيد التحضير'], ['ready', 'جاهز'], ['completed', 'مكتمل'], ['canceled', 'ملغي']] as [string, string][])
                .filter(([key]) => (stats.by_status[key] ?? 0) > 0)
                .map(([key, label]) => (
                  <span key={key} className="rounded-full border border-[#eee8dd] px-2.5 py-1 text-[10px] text-[#687268]">
                    {label} · {count(stats.by_status[key] ?? 0)}
                  </span>
                ))}
            </div>
          )}

          {stats && stats.by_hour.length > 0 && (
            <p className="mt-3 text-[11px] text-[#687268]">
              أزحم وقت في ٣٠ يوم: {stats.by_hour.slice().sort((a, b) => b.orders - a.orders).slice(0, 2).map((slot) => `${String(slot.hour).padStart(2, '0')}:00 (${count(slot.orders)})`).join(' · ')}
            </p>
          )}

          {stats && stats.top_products.length > 0 && (
            <div className="mt-3 border-t border-[#f0ece2] pt-2">
              <p className="mb-1 text-[11px] font-bold text-[#20352a]">الأكثر طلبًا في ٣٠ يوم</p>
              <ul className="space-y-1">
                {stats.top_products.slice(0, 5).map((product) => (
                  <li key={product.product_id} className="flex items-baseline justify-between gap-2 text-[11px] text-[#20352a]">
                    <span className="min-w-0 flex-1 truncate">{product.name}</span>
                    <span className="shrink-0 text-[#687268]">{count(product.quantity)} · {money(product.revenue)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {!stats && (
            <p className="mt-3 rounded-xl bg-[#f7f4ec] px-3 py-2 text-[10px] leading-relaxed text-[#687268]">
              الأرقام التفصيلية (الإجمالي، آخر ٣٠ يوم، الأكثر طلبًا) بتظهر أول ما دالة الإحصائيات تتطبق على قاعدة البيانات.
            </p>
          )}
        </Section>

        <Accordion title="بيانات المحل" summary="الاسم والوصف والعنوان والموبايل والعملة">
          <ShopDetailsForm shopId={shopId} onSaved={() => void load()} />
        </Accordion>

        {subsReady && (
          <Accordion title="الاشتراك" summary={subSummary}>
            <div className={`rounded-2xl border px-3 py-2.5 ${suspended ? 'border-[#f3d9d9] bg-[#fdecec]' : 'border-[#d8e7de] bg-[#f1f7f3]'}`}>
              <div className="flex items-center justify-between gap-2">
                <span className={`text-[11px] font-bold ${suspended ? 'text-[#9b2c2c]' : 'text-[#2f805e]'}`}>
                  {suspended ? 'الاشتراك موقوف' : 'الاشتراك نشط'}
                </span>
                <button
                  type="button"
                  disabled={busySub}
                  onClick={() => void toggleSubscription(row)}
                  className={`rounded-full border px-3 py-1.5 text-[11px] font-bold disabled:opacity-50 ${suspended ? 'border-[#2f805e] text-[#2f805e]' : 'border-[#e0a0a0] text-[#9b2c2c]'}`}
                >
                  {busySub ? 'بيتغيّر...' : suspended ? 'تفعيل الاشتراك' : 'إيقاف مؤقت'}
                </button>
              </div>
              {suspended && state?.changed_at && (
                <p className="mt-1 text-[10px] leading-relaxed text-[#9b2c2c]">
                  {reasonText(state.last_reason ?? null, status)} — {state.last_reason === 'auto_due'
                    ? `الاستحقاق كان ${state.due_on ? dayMonth(state.due_on) : '—'}`
                    : `${stamp(state.changed_at)}${state.changed_by_email ? ` · ${state.changed_by_email}` : ''}${state.note ? ` · ${state.note}` : ''}`}
                </p>
              )}
              {!suspended && (
                <p className={`mt-1 text-[10px] leading-relaxed ${late ? 'text-[#9b6b1f]' : 'text-[#687268]'}`}>{dueLine}</p>
              )}
              <button
                type="button"
                disabled={payBusy}
                onClick={() => void markPaid(row)}
                className="mt-2 inline-flex min-h-9 w-full items-center justify-center gap-1.5 rounded-full bg-[#2f805e] px-3 text-[11px] font-bold text-white disabled:opacity-50"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                {payBusy ? 'بنسجّل الدفعة...' : 'تم الدفع'}
              </button>
              {payNotice && <p className="mt-1 text-[10px] font-bold text-[#2f805e]">اتسجّلت · الاستحقاق الجاي {dayMonth(payNotice)}</p>}
              <button
                type="button"
                onClick={() => void openHistory(row)}
                className="mt-1 text-[10px] font-bold text-[#687268] underline"
              >
                {historyOpen ? 'إخفاء السجل' : 'سجل الاشتراك'}
              </button>
              {historyOpen && (
                <ul className="mt-1 space-y-0.5">
                  {history.length === 0 && <li className="text-[10px] text-[#687268]">مفيش تغييرات مسجّلة</li>}
                  {history.map((event, index) => (
                    <li key={`${event.changed_at}-${index}`} className="text-[10px] text-[#687268]">
                      {reasonText(event.reason, event.status)} · {stamp(event.changed_at)}
                      {event.due_on ? ` · استحقاق ${dayMonth(event.due_on)}` : ''}
                      {event.changed_by_email ? ` · ${event.changed_by_email}` : ''}
                      {event.note ? ` · ${event.note}` : ''}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Accordion>
        )}

        <Accordion title="الحساب والروابط" summary={accountSummary}>
          <div className="flex items-start gap-3">
            <div ref={qrRef} className="shrink-0 rounded-2xl border border-[#e8e0d2] p-1.5">
              <QRCodeSVG value={menuUrl} size={64} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="mb-1 text-[11px] text-[#687268]">إيميل صاحب المحل</p>
              <div className="flex items-center gap-2">
                <span dir="ltr" className="min-w-0 flex-1 truncate rounded-lg border border-[#e5ded1] px-2 py-1.5 text-xs">
                  {row.owner_emails ?? 'مفيش صاحب محل مسجّل'}
                </span>
                {row.owner_emails && (
                  <button
                    type="button"
                    onClick={() => void copy(row.owner_emails as string, 'mail')}
                    className="rounded-lg border border-[#e5ded1] px-2 py-1.5 text-[11px] font-bold text-[#2f805e]"
                  >
                    {copied === 'mail' ? 'اتنسخ' : 'نسخ'}
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2">
            <Link
              to={`/s/${row.shop_id}/barista`}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-[#2f805e] px-3 text-xs font-bold text-white"
            >
              <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
              فتح المحل
            </Link>
            <a
              href={menuUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-[#e5ded1] bg-white px-3 text-[11px] font-bold text-[#2f805e]"
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              فتح المنيو
            </a>
            <button
              type="button"
              onClick={() => void copy(menuUrl, 'link')}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-[#e5ded1] bg-white px-3 text-[11px] font-bold text-[#2f805e]"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              {copied === 'link' ? 'اتنسخ' : 'نسخ رابط المنيو'}
            </button>
            <button
              type="button"
              onClick={() => void share(menuUrl, row.name_ar)}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-[#e5ded1] bg-white px-3 text-[11px] font-bold text-[#2f805e]"
            >
              <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
              إرسال المنيو
            </button>
            <button
              type="button"
              onClick={() => void copy(loginUrl, 'login')}
              className="col-span-2 inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-[#e5ded1] bg-white px-3 text-[11px] font-bold text-[#2f805e]"
            >
              <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
              {copied === 'login' ? 'اتنسخ' : 'نسخ رابط دخول صاحب المحل'}
            </button>
          </div>

          {(row.owner_emails ?? '').split(',').map((email) => email.trim()).filter(Boolean).length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2 border-t border-[#f0ece2] pt-3">
              {(row.owner_emails ?? '').split(',').map((email) => email.trim()).filter(Boolean).map((email) => (
                <button
                  key={email}
                  type="button"
                  disabled={resetting === email}
                  onClick={() => void newPassword(email)}
                  className="rounded-full border border-[#e5ded1] px-3 py-1.5 text-[11px] font-bold text-[#2f805e] disabled:opacity-50"
                >
                  كلمة مرور جديدة
                </button>
              ))}
            </div>
          )}

          {reset && (
            <div className="mt-3 rounded-2xl border border-[#cfe3d8] bg-[#f1f7f3] px-3 py-2.5">
              <p className="mb-1 text-xs font-bold text-[#20352a]">كلمة المرور الجديدة لـ {reset.email}</p>
              <div className="flex items-center gap-2">
                <code dir="ltr" className="min-w-0 flex-1 truncate rounded-lg border border-[#cfe3d8] bg-white px-2 py-1.5 text-xs">
                  {reset.password}
                </code>
                <button
                  type="button"
                  onClick={() => void copy(reset.password, 'new-pass')}
                  className="rounded-lg border border-[#cfe3d8] bg-white px-2 py-1.5 text-[11px] font-bold text-[#2f805e]"
                >
                  {copied === 'new-pass' ? 'اتنسخ' : 'انسخ'}
                </button>
              </div>
              <p className="mt-2 text-[11px] text-[#687268]">{reset.password_notice}</p>
              {reset.sessions_warning && <p className="mt-1 text-[11px] text-[#9b2c2c]">{reset.sessions_warning}</p>}
              <button type="button" onClick={() => setReset(null)} className="mt-2 text-[11px] font-bold text-[#2f805e]">
                تمام، قفلتها
              </button>
            </div>
          )}
        </Accordion>

        <Accordion title="الشكل والتصميم" summary="الشعار والغلاف والألوان وبوستر الـ QR ومنيو المطبوع">
          <button
            type="button"
            onClick={() => void exportMenu()}
            disabled={menuBusy}
            className="mb-1 flex w-full items-center gap-3 rounded-xl border border-[#e5ded1] bg-white px-3 py-2.5 text-right active:bg-[#faf8f2] disabled:opacity-50"
          >
            <Printer className="h-4 w-4 shrink-0 text-[#2f805e]" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-bold text-[#20352a]">منيو المحل PDF</span>
              <span className="mt-0.5 block text-[10px] text-[#8a9187]">مقاس A3، من أقسام وأسعار المحل ده</span>
            </span>
            <span className="shrink-0 text-[10px] font-bold text-[#2f805e]">{menuBusy ? 'بيتجهز، استنى لحد نص دقيقة...' : 'صدّر'}</span>
          </button>
          <p className="mb-2.5 text-[10px] leading-relaxed text-[#8a9187]">
            بيجهّز المنيو ويعرضه عليك الأول، وبعدها زرار واحد ينزّل نفس الملف على جهازك، من غير شاشة طباعة.
          </p>
          {menuNote && <p className="mb-2.5 rounded-lg bg-[#f1f7f3] px-2.5 py-2 text-[10px] text-[#2f805e]">{menuNote}</p>}
          <button
            type="button"
            onClick={() => void openQr()}
            disabled={exporting}
            className="mb-2.5 flex w-full items-center gap-3 rounded-xl border border-[#e5ded1] bg-white px-3 py-2.5 text-right active:bg-[#faf8f2] disabled:opacity-50"
          >
            <FileDown className="h-4 w-4 shrink-0 text-[#2f805e]" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-bold text-[#20352a]">بوستر الـ QR</span>
              <span className="mt-0.5 block text-[10px] text-[#8a9187]">رتّب اللوجو والاسم والكود ونزّل PDF</span>
            </span>
            <span className="shrink-0 text-[10px] font-bold text-[#2f805e]">{exporting ? 'بيتجهز...' : 'افتح'}</span>
          </button>
          <ShopThemePanel
            shopId={row.shop_id}
            nameAr={row.name_ar}
            theme={theme}
            onSaved={(saved) => setTheme(saved)}
          />
        </Accordion>

        <Accordion title="إدارة المحل" summary="حذف المحل">
          <button
            type="button"
            onClick={() => setDeleteOpen(true)}
            className="inline-flex items-center gap-1 rounded-full border border-[#f0c9c9] px-3 py-1.5 text-[11px] font-bold text-[#9b2c2c]"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            حذف المحل
          </button>
        </Accordion>
      </div>

      {qrOpen && qrSvg && row && (
        <QrPosterEditor
          nameAr={row.name_ar}
          nameEn={row.name_en}
          slug={row.shop_id}
          url={`${origin}/s/${row.shop_id}`}
          qrSvg={qrSvg}
          logoUrl={theme?.logo_url ?? null}
          savedLayout={savedLayout}
          onSave={(layout) => platformSaveShopPosterLayout(row.shop_id, layout)}
          onClose={() => setQrOpen(false)}
        />
      )}

      {menuWorking && !menuPreview && (
        <MenuExportProgress
          shopName={row?.name_ar ?? row?.shop_id ?? ''}
          failure={menuFailure}
          onRetry={() => void exportMenu()}
          onClose={() => {
            setMenuWorking(false)
            setMenuFailure(null)
          }}
        />
      )}

      {menuPreview && (
        <MenuPdfPreview
          shopName={row?.name_ar ?? menuPreview.shop}
          pages={menuPreview.pages}
          busy={menuBusy}
          error={menuPreviewError}
          onDownload={downloadMenu}
          onClose={() => {
            setMenuPreview(null)
            setMenuPreviewError(null)
          }}
        />
      )}

      {deleteOpen && (
        <DeleteShopDialog
          shop={row}
          onClose={() => setDeleteOpen(false)}
          onDeleted={(result) => {
            setDeleteOpen(false)
            setDeleted(
              `اتحذف «${result.name_ar}»: ${count(result.deleted_products)} منتج، ${count(result.deleted_categories)} فئة، ` +
              `${count(result.deleted_addons)} إضافة، ${count(result.deleted_staff)} حساب، ${count(result.deleted_orders)} طلب.`,
            )
            setRow(null)
            setMissing(true)
          }}
        />
      )}
    </div>
  )
}
