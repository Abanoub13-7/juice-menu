import ThemeToggle from '../components/ThemeToggle'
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
  confirmPayment,
  dayMonth,
  duePhase,
  markShopPaid,
  platformOverview,
  platformSaveShopPosterLayout,
  platformShopPosterLayout,
  platformShopStats,
  planPrice,
  rejectPayment,
  resetAccountPassword,
  setShopSubscription,
  shopSubscriptionHistory,
  shopSubscriptionStates,
  shopThemeStates,
  subscriptionPlans,
  subscribeToOrders,
  type PlatformShopRow,
  type PlatformShopStats,
  type ResetResult,
  type ShopSubscriptionState,
  type ShopThemeState,
  type SubscriptionEvent,
  type SubscriptionPlan,
  type SubscriptionReason,
  type SubscriptionStatus,
} from '../lib/platform'
import { serializeQrSvg } from '../lib/qrPdf'
import { isSupabaseConfigured, supabase } from '../lib/supabase'
import { listTables, platformTableLimit, setTableLimit, TableError } from '../lib/tables'
import MenuExportProgress from '../components/MenuExportProgress'
import MenuPdfPreview from '../components/MenuPdfPreview'
import DeleteShopDialog from '../components/DeleteShopDialog'
import QrPosterEditor from '../components/QrPosterEditor'
import ShopDetailsForm from '../components/ShopDetailsForm'
import ShopThemePanel from '../components/ShopThemePanel'
import { CONSOLE_PAGE, ConsoleGlow, ConsoleStyle, LIME, Num, ORANGE, PANEL, count, money, tablePhrase } from '../components/console'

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
  const time = new Date(iso).toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Cairo' })
  if (diff <= 0) return { text: `النهارده · ${time}`, quiet: null }
  if (diff === 1) return { text: `امبارح · ${time}`, quiet: null }
  return { text: `${dayMonth(day)} · ${time}`, quiet: diff >= 5 ? `بقاله ${count(diff)} أيام من غير طلب` : null }
}

function shortDate(iso: string) {
  return new Date(iso).toLocaleDateString('ar-EG-u-nu-latn', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Africa/Cairo' })
}

function stamp(iso: string) {
  return new Date(iso).toLocaleString('ar-EG-u-nu-latn', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
}

function reasonText(reason: SubscriptionReason | null, status: SubscriptionStatus) {
  if (reason === 'auto_due') return status === 'expired' ? 'انتهاء تلقائي' : 'إيقاف تلقائي'
  if (reason === 'payment') return 'دفعة'
  if (status === 'expired') return 'انتهاء'
  return status === 'suspended' ? 'إيقاف يدوي' : 'تفعيل يدوي'
}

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
    <section className="mb-2.5 overflow-hidden rounded-[24px] border border-white/10 bg-white/[0.045]">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center gap-3 px-4 py-3.5 text-right active:bg-white/[0.08]"
      >
        <span className="min-w-0 flex-1">
          <span className="block font-display text-[15px] font-bold leading-tight text-[#eef6ea]">{title}</span>
          {summary && !open && <span className="mt-1 block truncate text-[11px] leading-tight text-[#7f9a88]">{summary}</span>}
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-[#7f9a88] transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>
      {open && <div className="border-t border-white/10 px-4 py-3.5">{children}</div>}
    </section>
  )
}

/**
 * The most tables this shop may have, set from the platform side.
 *
 * The shop owner sets how many of them he actually uses from his own tables tab;
 * this number is only the ceiling over it. The shop cannot save past it, and
 * lowering it here never removes a table: one with guests on it keeps working
 * until it empties.
 */
function PlatformTablesCard({ shopId }: { shopId: string }) {
  const [current, setCurrent] = useState<number | null>(null)
  const [limit, setLimit] = useState<number | null>(null)
  const [defaultLimit, setDefaultLimit] = useState(false)
  const [limitInput, setLimitInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    Promise.all([listTables(shopId), platformTableLimit(shopId)])
      .then(([rows, state]) => {
        if (cancelled) return
        setCurrent(rows.length)
        setLimit(state.ceiling)
        setDefaultLimit(state.isDefault)
        setLimitInput(String(state.ceiling))
      })
      .catch(() => {
        if (!cancelled) setProblem('تعذر تحميل عدد الطاولات')
      })
    return () => { cancelled = true }
  }, [shopId])

  async function save() {
    const parsed = Number.parseInt(limitInput, 10)
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 200) {
      setProblem('اكتب رقم من 0 لـ 200')
      return
    }
    setBusy(true)
    setProblem(null)
    setNote(null)
    try {
      const result = await setTableLimit(parsed, shopId)
      setLimit(result.limit)
      setDefaultLimit(false)
      setLimitInput(String(result.limit))
      setCurrent(result.count)
      setNote(`تم حفظ الحد الأقصى: ${tablePhrase(result.limit)}`)
    } catch (err) {
      setProblem(err instanceof TableError ? err.userMessage : 'تعذر حفظ الحد الأقصى')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-[12px] font-bold text-[#cfe3d3]">
          الطاولات الحالية: {current === null ? '...' : count(current)}
        </p>
        <span className="text-[10.5px] text-[#9fb8a8]">
          الحد الأقصى الحالي: {limit === null ? 'مش محدد' : `${tablePhrase(limit)}${defaultLimit ? ' (افتراضي)' : ''}`}
        </span>
      </div>
      <div className="mt-2 flex items-stretch gap-2">
        <input
          type="number"
          inputMode="numeric"
          min={0}
          max={200}
          value={limitInput}
          onChange={(event) => setLimitInput(event.target.value)}
          aria-label="الحد الأقصى للطاولات"
          placeholder="الحد الأقصى"
          className="h-11 w-24 rounded-xl border border-white/10 bg-[#07170f] px-3 text-center text-base font-bold text-white outline-none focus:border-[#8ee035]"
        />
        <button
          type="button"
          onClick={() => void save()}
          disabled={busy}
          className="h-11 flex-1 rounded-xl bg-[#8ee035] px-4 text-sm font-extrabold text-[#07170f] active:scale-[0.99] disabled:opacity-50"
        >
          {busy ? 'بيتحفظ...' : 'حفظ الحد الأقصى'}
        </button>
      </div>
      <p className="mt-2 text-[11px] leading-5 text-[#9fb8a8]">
        صاحب المحل أو المدير بيحدد عدد الطاولات اللي بيستخدمها، من 0 لـ الحد الأقصى ده. لو طلب أكتر منه بيترفض ومش بيتحفظ. ولو نزّلت الحد تحت العدد المستخدم، الطاولات اللي فيها ناس دلوقتي مش بتتحذف. لو المحل ما حددش حد، الافتراضي 10 طاولات.
      </p>
      {note && <p className="mt-1.5 text-[11px] font-bold text-[#b9ef7a]">{note}</p>}
      {problem && <p className="mt-1.5 text-[11px] font-bold text-[#ffb4b4]">{problem}</p>}
    </div>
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
  const [live, setLive] = useState(false)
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
  const [plans, setPlans] = useState<SubscriptionPlan[]>([])
  const [payPlan, setPayPlan] = useState<string>('')
  const [payDay, setPayDay] = useState<string>('')
  const [requestBusy, setRequestBusy] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [history, setHistory] = useState<SubscriptionEvent[]>([])
  const qrRef = useRef<HTMLDivElement | null>(null)
  // The menu sheet needs the shop's code even when the links section is collapsed.
  const refreshRef = useRef<() => void>(() => {})

  const load = useCallback(async () => {
    try {
      const [list, states, looks, figures, planRows] = await Promise.all([
        platformOverview(),
        shopSubscriptionStates().catch(() => null),
        shopThemeStates().catch(() => [] as ShopThemeState[]),
        platformShopStats(shopId),
        subscriptionPlans().catch(() => [] as SubscriptionPlan[]),
      ])
      setStats(figures)
      setPlans(planRows)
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
    setLive(true)
    return () => {
      setLive(false)
      stop()
    }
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
    setPayNotice(null)
    try {
      const result = await markShopPaid(target.shop_id, payPlan || null)
      setPayNotice(`${result.plan_name_ar} · ${planPrice(result.amount_egp)} ج.م · الاستحقاق الجاي ${dayMonth(result.due_on)}`)
      setPayPlan('')
      setPayDay('')
      await load()
    } catch {
      setError('تعذر تسجيل الدفعة')
    } finally {
      setPayBusy(false)
    }
  }

  /** Confirms the request the shop owner sent, so his own page shows the new period. */
  async function confirmRequest() {
    const id = state?.pending_payment_id
    if (!id) return
    setRequestBusy(true)
    setError(null)
    setPayNotice(null)
    try {
      const result = await confirmPayment(id, payDay || null)
      setPayNotice(`${result.plan_name_ar} · ${planPrice(result.amount_egp)} ج.م · الاستحقاق الجاي ${dayMonth(result.due_on)}`)
      setPayDay('')
      await load()
    } catch {
      setError('تعذر تأكيد الدفعة')
    } finally {
      setRequestBusy(false)
    }
  }

  async function rejectRequest() {
    const id = state?.pending_payment_id
    if (!id) return
    const reason = window.prompt('سبب الرفض (اختياري)') ?? ''
    setRequestBusy(true)
    setError(null)
    setPayNotice(null)
    try {
      await rejectPayment(id, reason || null)
      await load()
    } catch {
      setError('تعذر رفض الطلب')
    } finally {
      setRequestBusy(false)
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
      <div className="flex min-h-screen items-center justify-center bg-[#07170f] px-6 text-sm text-[#9fb8a8]">جارِ التحميل...</div>
    )
  }

  if (!allowed) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[#07170f] px-6 text-center">
        <p className="text-sm text-[#9fb8a8]">الصفحة دي لصاحب المنصة بس</p>
        <Link to="/shops" className="text-sm font-bold text-[#8ee035]">كل المحلات</Link>
      </div>
    )
  }

  const origin = typeof window === 'undefined' ? '' : window.location.origin

  if (missing || !row) {
    return (
      <div dir="rtl" className={CONSOLE_PAGE}>
        <ConsoleStyle />
        <div className="relative mx-auto w-full max-w-3xl lg:max-w-5xl xl:max-w-6xl">
          <Link to="/platform" className="text-[12px] font-bold text-[#8ee035]">← كل المحلات</Link>
          <p className="mt-6 rounded-[28px] border border-white/10 bg-white/[0.045] px-4 py-6 text-center text-sm text-[#9fb8a8]">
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
  const expired = status === 'expired'
  const grace = state?.grace_days ?? 0
  const phase = duePhase(state?.due_on ?? null, grace, cairoToday())
  const late = !suspended && !expired && (phase === 'due-today' || phase === 'grace' || phase === 'late')
  const lastOrder = lastOrderFigure(row.last_order_at)
  const dueLine = (() => {
    if (!state?.due_on || phase === 'none') return 'مفيش استحقاق مسجّل'
    const due = dayMonth(state.due_on)
    const lastOpen = addDays(state.due_on, grace)
    if (expired) return `الاشتراك منتهي · كان مستحق ${due} · المحل شغال لحد ما تقرر`
    if (phase === 'upcoming') return `الاستحقاق الجاي: ${due}${grace > 0 ? ` · سماح ${count(grace)} يوم` : ''}`
    if (phase === 'due-today') return `الاستحقاق النهارده · آخر يوم ${dayMonth(lastOpen)}`
    if (phase === 'grace') return `في فترة السماح · آخر يوم ${dayMonth(lastOpen)}`
    return `متأخر · المحل شغال لحد ما تقرر`
  })()

  const subSummary = subsReady
    ? `${suspended ? 'موقوف' : expired ? 'منتهي' : late ? 'متأخر' : 'نشط'}${state?.plan_name_ar ? ` · ${state.plan_name_ar}` : ''} · ${dueLine}`
    : 'مش متاح'
  const accountSummary = (row.owner_emails ?? '').split(',')[0]?.trim() || 'إيميل الدخول والروابط'

  // The shop's own figures, in the same rhythm as the platform dashboard: the day's
  // numbers first, then the shape of the last two weeks, then the lifetime totals.
  const window14 = (stats?.by_day ?? []).slice(-14)
  const maxDay = Math.max(1, ...window14.map((point) => point.orders))
  // The line beside the chart states the same window the chart draws.
  const windowOrders = window14.reduce((total, point) => total + point.orders, 0)
  const windowRevenue = window14.reduce((total, point) => total + point.revenue, 0)
  const statusItems = ([
    ['جديد', stats?.by_status.new ?? 0, ORANGE],
    ['قيد التحضير', stats?.by_status.preparing ?? 0, '#ffd166'],
    ['جاهز', stats?.by_status.ready ?? 0, LIME],
    ['مكتمل', stats?.by_status.completed ?? 0, '#3f8f5a'],
    ['ملغي', stats?.by_status.canceled ?? 0, '#ff6b6b'],
  ] as [string, number, string][]).filter((item) => item[1] > 0)
  const busiest = (stats?.by_hour ?? []).slice().sort((a, b) => b.orders - a.orders).slice(0, 2)

  return (
    <div dir="rtl" className={CONSOLE_PAGE}>
      <ConsoleStyle />
      <ConsoleGlow />

      <div className="relative mx-auto w-full max-w-3xl lg:max-w-5xl xl:max-w-6xl">
        <div className="flex items-center justify-between gap-3">
          <Link to="/platform" className="inline-flex items-center gap-1 text-[12px] font-bold text-[#8ee035]">
            ← كل المحلات
          </Link>
          <ThemeToggle className="h-9 w-9" />
        </div>

        <header className="pf-rise mb-4 mt-3 flex items-center gap-3">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-white p-1">
            {theme?.logo_url
              ? <img src={theme.logo_url} alt="" className="h-full w-full object-contain" />
              : <span className="font-display text-lg text-[#5c6b60]">{row.name_ar.slice(0, 1)}</span>}
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="break-words font-display text-xl font-extrabold leading-tight">{row.name_ar}</h1>
            <p dir="ltr" className="truncate text-right text-[11px] text-[#7f9a88]">{row.name_en} · {row.shop_id}</p>
          </div>
          {subsReady && (
            <span
              className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-bold ${
                suspended
                  ? 'border-[#ff6b6b]/40 bg-[#ff6b6b]/15 text-[#ffb4b4]'
                  : expired
                    ? 'border-[#ff9f1c]/45 bg-[#ff9f1c]/15 text-[#ffd7a1]'
                    : late
                      ? 'border-[#ff9f1c]/40 bg-[#ff9f1c]/15 text-[#ffd7a1]'
                      : 'border-[#8ee035]/40 bg-[#8ee035]/15 text-[#c8f08a]'
              }`}
            >
              {suspended ? 'موقوف' : expired ? 'منتهي' : late ? 'متأخر' : 'نشط'}
            </span>
          )}
        </header>

        {deleted && (
          <div className="mb-4 rounded-2xl border border-[#8ee035]/30 bg-[#8ee035]/10 px-4 py-3">
            <p className="text-sm font-bold">{deleted}</p>
            <Link to="/platform" className="mt-1 inline-block text-[11px] font-bold text-[#8ee035]">رجوع للمحلات</Link>
          </div>
        )}
        {error && <p className="mb-4 rounded-2xl bg-[#3b1616] px-4 py-3 text-sm text-[#ffb4b4]">{error}</p>}

        <section
          className="pf-rise relative mb-4 overflow-hidden rounded-[32px] border border-[#8ee035]/25 bg-gradient-to-br from-[#12391f] via-[#0d2b18] to-[#0a2013] p-5"
          style={{ animationDelay: '60ms' }}
        >
          <div aria-hidden="true" className="absolute -left-10 -top-10 h-40 w-40 rounded-full border-[14px] border-[#ff9f1c]/20" />
          <div className="relative flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-[#cfe3d3]">النهارده</h2>
            <span className="flex items-center gap-1.5 rounded-full bg-black/25 px-2.5 py-1 text-[10px] text-[#cfe3d3]">
              <span className={`h-2 w-2 rounded-full ${live ? 'pf-live bg-[#8ee035]' : 'bg-[#6b7d70]'}`} aria-hidden="true" />
              {live ? 'بيتحدّث لوحده مع كل طلب جديد' : 'التحديث التلقائي مش شغال'}
            </span>
          </div>

          <div className="relative mt-4 flex items-end justify-between gap-3">
            <div>
              <p className="text-[11px] text-[#9fb8a8]">طلبات النهارده</p>
              <p className="font-display text-6xl font-extrabold leading-none text-white"><Num value={row.orders_today} format={count} /></p>
            </div>
            <div className="shrink-0 rounded-2xl border border-[#ff9f1c]/30 bg-[#ff9f1c]/10 px-3 py-2 text-left">
              <p className="text-[11px] text-[#e9c79a]">إيراد النهارده</p>
              <p className="font-display text-2xl font-extrabold leading-tight" style={{ color: ORANGE }}><Num value={row.revenue_today} format={money} /></p>
            </div>
          </div>

          <div className="relative mt-3 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[11px] text-[#9fb8a8]">
            <span>{count(row.staff_count)} حساب · {count(row.catalog_count)} صف منيو</span>
            <span className="rounded-full bg-black/25 px-2 py-0.5">
              أول طلب {stats?.first_order_at ? shortDate(stats.first_order_at) : '—'}
            </span>
            <span className="rounded-full bg-black/25 px-2 py-0.5">من 6 الصبح بتوقيت القاهرة</span>
          </div>

          {lastOrder.quiet && <p className="relative mt-2 text-[11px] font-bold text-[#ffd7a1]">{lastOrder.quiet}</p>}
        </section>

        {window14.length > 0 && (
          <section className={`${PANEL} pf-rise mb-4`} style={{ animationDelay: '120ms' }}>
            <div className="mb-4 flex items-baseline justify-between gap-3">
              <h2 className="font-display text-base font-bold">آخر 14 يوم</h2>
              <span className="text-[11px] text-[#9fb8a8]">
                {count(windowOrders)} طلب · {money(windowRevenue)} في 14 يوم
              </span>
            </div>
            <div className="relative" style={{ height: 164 }}>
              {[0.25, 0.5, 0.75, 1].map((g) => (
                <div key={g} aria-hidden="true" className="absolute inset-x-0 border-t border-dashed border-white/10" style={{ top: 14 + 120 - 120 * g }} />
              ))}
              <div className="absolute inset-x-0 top-0 flex items-end justify-between gap-1" style={{ height: 164 }}>
                {window14.map((point, index) => {
                  const isToday = index === window14.length - 1
                  const h = point.orders > 0 ? Math.max(8, Math.round((point.orders / maxDay) * 120)) : 4
                  return (
                    <div
                      key={point.day}
                      // Fourteen days do not fit a phone: the older bars step aside below
                      // the sm breakpoint and the last week keeps the room it needs.
                      className={`min-w-0 flex-1 flex-col items-center justify-end gap-1 ${index < window14.length - 7 ? 'hidden sm:flex' : 'flex'}`}
                      style={{ height: 164 }}
                      title={`${point.day}: ${point.orders}`}
                    >
                      <span className="text-[10px] font-bold text-[#cfe3d3] sm:text-[11px]">{point.orders > 0 ? count(point.orders) : ''}</span>
                      <div
                        className="pf-grow w-full rounded-t-lg"
                        style={{
                          height: h,
                          animationDelay: `${index * 45}ms`,
                          background: point.orders === 0
                            ? 'rgba(255,255,255,.12)'
                            : isToday ? `linear-gradient(${ORANGE},#ffcf7a)` : `linear-gradient(${LIME},#3f8f2a)`,
                        }}
                      />
                      <span className={`text-[10px] sm:text-[11px] ${isToday ? 'font-extrabold text-[#ffb347]' : 'font-bold text-[#a9c3b2]'}`}>{point.day.slice(8)}</span>
                    </div>
                  )
                })}
              </div>
            </div>
          </section>
        )}

        <section className="pf-rise mb-4" style={{ animationDelay: '180ms' }}>
          <div className="mb-3 flex items-baseline justify-between gap-3 px-1">
            <h2 className="font-display text-base font-bold">المحل من أول يوم</h2>
            <span className="text-[11px] text-[#9fb8a8]">{stats ? `${count(stats.orders_total)} طلب` : 'مش متاح'}</span>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            {([
              ['إجمالي الطلبات', stats ? <Num key="a" value={stats.orders_total} format={count} /> : '—', true],
              ['إجمالي الإيراد', stats ? <Num key="b" value={stats.revenue_total} format={money} /> : '—', false],
              ['متوسط الطلب (30 يوم)', stats ? <Num key="c" value={stats.avg_order_30d} format={money} /> : '—', false],
              ['آخر طلب', lastOrder.text, false],
            ] as [string, ReactNode, boolean][]).map(([label, value, lead]) => (
              <div
                key={label}
                className={`relative overflow-hidden rounded-2xl border px-3 py-3 ${
                  lead ? 'border-[#8ee035]/35 bg-[#8ee035]/10' : 'border-white/10 bg-white/[0.05]'
                }`}
              >
                <p className="text-[10px] text-[#9fb8a8]">{label}</p>
                <p className="mt-1 font-display text-lg font-extrabold leading-tight">{value}</p>
              </div>
            ))}
          </div>

          {statusItems.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5 px-1">
              <span className="text-[10px] text-[#7f9a88]">كل الطلبات:</span>
              {statusItems.map(([label, value, color]) => (
                <span key={label} className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.05] px-2.5 py-1 text-[10px] text-[#cfe3d3]">
                  <span className="h-1.5 w-1.5 rounded-full" style={{ background: color }} aria-hidden="true" />
                  {label} · {count(value)}
                </span>
              ))}
            </div>
          )}

          {busiest.length > 0 && (
            <p className="mt-3 px-1 text-[11px] text-[#9fb8a8]">
              أزحم وقت في 30 يوم: {busiest.map((slot) => `${String(slot.hour).padStart(2, '0')}:00 (${count(slot.orders)})`).join(' · ')}
            </p>
          )}
        </section>

        {stats && stats.top_products.length > 0 && (
          <section className={`${PANEL} pf-rise mb-4`} style={{ animationDelay: '210ms' }}>
            <div className="mb-3 flex items-baseline justify-between gap-3">
              <h2 className="font-display text-base font-bold">الأكثر طلبًا</h2>
              <span className="text-[11px] text-[#9fb8a8]">آخر 30 يوم</span>
            </div>
            <ul className="space-y-2">
              {stats.top_products.slice(0, 5).map((product, index) => (
                <li key={product.product_id} className="flex items-center gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/[0.07] text-[10px] font-bold text-[#cfe3d3]">{index + 1}</span>
                  <span className="min-w-0 flex-1 truncate text-[12px]">{product.name}</span>
                  <span className="shrink-0 text-[11px] font-bold text-[#cfe3d3]">{count(product.quantity)}</span>
                  <span className="shrink-0 text-[11px] text-[#7f9a88]">{money(product.revenue)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {!stats && (
          <p className="mb-4 rounded-2xl border border-white/10 bg-white/[0.045] px-4 py-3 text-[11px] leading-relaxed text-[#9fb8a8]">
            الأرقام التفصيلية (الإجمالي، آخر 30 يوم، الأكثر طلبًا) بتظهر أول ما دالة الإحصائيات تتطبق على قاعدة البيانات.
          </p>
        )}

        <Accordion title="بيانات المحل" summary="الاسم والوصف والعنوان والموبايل والعملة">
          <ShopDetailsForm shopId={shopId} onSaved={() => void load()} />
        </Accordion>

        <Accordion title="الطاولات" summary="الحد الأقصى للطاولات وأكواد الـQR">
          <PlatformTablesCard shopId={shopId} />
        </Accordion>

        {subsReady && (
          <Accordion title="الاشتراك" summary={subSummary}>
            <div className={`rounded-2xl border px-3 py-2.5 ${suspended ? 'border-[#ff6b6b]/35 bg-[#ff6b6b]/10' : expired ? 'border-[#ff9f1c]/35 bg-[#ff9f1c]/10' : 'border-[#8ee035]/30 bg-[#8ee035]/10'}`}>
              <div className="flex items-center justify-between gap-2">
                <span className={`text-[11px] font-bold ${suspended ? 'text-[#ffb4b4]' : expired ? 'text-[#ffd7a1]' : 'text-[#8ee035]'}`}>
                  {suspended ? 'الاشتراك موقوف' : expired ? 'الاشتراك منتهي' : 'الاشتراك نشط'}
                  {state?.plan_name_ar ? ` · ${state.plan_name_ar}` : ''}
                  {state?.amount_egp !== null && state?.amount_egp !== undefined ? ` · ${planPrice(state.amount_egp)} ج.م` : ''}
                </span>
                <button
                  type="button"
                  disabled={busySub}
                  onClick={() => void toggleSubscription(row)}
                  className={`rounded-full border px-3 py-1.5 text-[11px] font-bold disabled:opacity-50 ${suspended ? 'border-[#8ee035]/50 text-[#8ee035]' : 'border-[#ff6b6b]/50 text-[#ffb4b4]'}`}
                >
                  {busySub ? 'بيتغيّر...' : suspended ? 'تفعيل الاشتراك' : 'إيقاف مؤقت'}
                </button>
              </div>
              {suspended && state?.changed_at && (
                <p className="mt-1 text-[10px] leading-relaxed text-[#ffb4b4]">
                  {reasonText(state.last_reason ?? null, status)} — {state.last_reason === 'auto_due'
                    ? `الاستحقاق كان ${state.due_on ? dayMonth(state.due_on) : '—'}`
                    : `${stamp(state.changed_at)}${state.changed_by_email ? ` · ${state.changed_by_email}` : ''}${state.note ? ` · ${state.note}` : ''}`}
                </p>
              )}
              {!suspended && (
                <p className={`mt-1 text-[10px] leading-relaxed ${late || expired ? 'text-[#ffd7a1]' : 'text-[#9fb8a8]'}`}>{dueLine}</p>
              )}

              {/* what the shop owner asked for, and the two buttons that answer it */}
              {state?.pending_payment_id && (
                <div className="mt-2 rounded-xl border border-[#ff9f1c]/35 bg-[#ff9f1c]/10 px-2.5 py-2">
                  <p className="text-[11px] font-bold text-[#ffd7a1]">
                    طلب تجديد من المحل · {plans.find((plan) => plan.code === state.pending_plan_code)?.name_ar ?? state.pending_plan_code}
                    {state.pending_amount_egp !== null ? ` · ${planPrice(state.pending_amount_egp)} ج.م` : ''}
                  </p>
                  <div className="mt-1.5 flex gap-1.5">
                    <button
                      type="button"
                      disabled={requestBusy}
                      onClick={() => void confirmRequest()}
                      className="inline-flex min-h-8 flex-1 items-center justify-center gap-1 rounded-full bg-[#8ee035] px-2.5 text-[11px] font-bold text-[#07170f] disabled:opacity-50"
                    >
                      <Check className="h-3 w-3" aria-hidden="true" />
                      تأكيد الدفع
                    </button>
                    <button
                      type="button"
                      disabled={requestBusy}
                      onClick={() => void rejectRequest()}
                      className="inline-flex min-h-8 items-center justify-center rounded-full border border-[#ff6b6b]/45 px-2.5 text-[11px] font-bold text-[#ffb4b4] disabled:opacity-50"
                    >
                      رفض
                    </button>
                  </div>
                </div>
              )}

              {/* recording a payment himself: which plan, and the day the money arrived */}
              <div className="mt-2 grid grid-cols-2 gap-1.5">
                <select
                  value={payPlan}
                  onChange={(event) => setPayPlan(event.target.value)}
                  aria-label="الباقة"
                  className="min-h-9 rounded-lg border border-white/15 bg-[#07170f] px-2 text-[11px] font-bold text-[#eef6ea]"
                >
                  <option value="">الباقة (حسب الطلب)</option>
                  {plans.map((plan) => (
                    <option key={plan.code} value={plan.code}>
                      {plan.name_ar} · {planPrice(plan.price_egp)} ج.م
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  value={payDay}
                  onChange={(event) => setPayDay(event.target.value)}
                  aria-label="يوم الدفع"
                  dir="ltr"
                  className="min-h-9 rounded-lg border border-white/15 bg-[#07170f] px-2 text-[11px] font-bold text-[#eef6ea]"
                />
              </div>
              <button
                type="button"
                disabled={payBusy}
                onClick={() => void markPaid(row)}
                className="mt-1.5 inline-flex min-h-9 w-full items-center justify-center gap-1.5 rounded-full bg-[#8ee035] px-3 text-[11px] font-bold text-[#07170f] disabled:opacity-50"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                {payBusy ? 'بنسجّل الدفعة...' : 'تم الدفع'}
              </button>
              <p className="mt-1 text-[10px] leading-relaxed text-[#7f9a88]">
                الاستحقاق بيتحسب من يوم الدفع: شهر للباقة الشهرية، وسنة كاملة على نفس اليوم للسنوية.
              </p>
              {payNotice && <p className="mt-1 text-[10px] font-bold text-[#8ee035]">اتسجّلت · {payNotice}</p>}
              <button
                type="button"
                onClick={() => void openHistory(row)}
                className="mt-1 text-[10px] font-bold text-[#9fb8a8] underline"
              >
                {historyOpen ? 'إخفاء السجل' : 'سجل الاشتراك'}
              </button>
              {historyOpen && (
                <ul className="mt-1 space-y-0.5">
                  {history.length === 0 && <li className="text-[10px] text-[#9fb8a8]">مفيش تغييرات مسجّلة</li>}
                  {history.map((event, index) => (
                    <li key={`${event.changed_at}-${index}`} className="text-[10px] text-[#9fb8a8]">
                      {reasonText(event.reason, event.status)} · {stamp(event.changed_at)}
                      {event.plan_name_ar ? ` · ${event.plan_name_ar}` : ''}
                      {event.amount_egp !== null && event.amount_egp !== undefined ? ` · ${planPrice(event.amount_egp)} ج.م` : ''}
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
            <div ref={qrRef} className="shrink-0 rounded-2xl bg-white p-1.5">
              <QRCodeSVG value={menuUrl} size={64} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="mb-1 text-[11px] text-[#9fb8a8]">إيميل صاحب المحل</p>
              <div className="flex items-center gap-2">
                <span dir="ltr" className="min-w-0 flex-1 truncate rounded-lg border border-white/15 bg-white/5 px-2 py-1.5 text-xs">
                  {row.owner_emails ?? 'مفيش صاحب محل مسجّل'}
                </span>
                {row.owner_emails && (
                  <button
                    type="button"
                    onClick={() => void copy(row.owner_emails as string, 'mail')}
                    className="rounded-lg border border-white/15 px-2 py-1.5 text-[11px] font-bold text-[#8ee035]"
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
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-[#8ee035] px-3 text-xs font-bold text-[#07170f]"
            >
              <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
              فتح المحل
            </Link>
            <a
              href={menuUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 text-[11px] font-bold text-[#cfe3d3]"
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              فتح المنيو
            </a>
            <button
              type="button"
              onClick={() => void copy(menuUrl, 'link')}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 text-[11px] font-bold text-[#cfe3d3]"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              {copied === 'link' ? 'اتنسخ' : 'نسخ رابط المنيو'}
            </button>
            <button
              type="button"
              onClick={() => void share(menuUrl, row.name_ar)}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 text-[11px] font-bold text-[#cfe3d3]"
            >
              <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
              إرسال المنيو
            </button>
            <button
              type="button"
              onClick={() => void copy(loginUrl, 'login')}
              className="col-span-2 inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 text-[11px] font-bold text-[#cfe3d3]"
            >
              <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
              {copied === 'login' ? 'اتنسخ' : 'نسخ رابط دخول صاحب المحل'}
            </button>
          </div>

          {(row.owner_emails ?? '').split(',').map((email) => email.trim()).filter(Boolean).length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2 border-t border-white/10 pt-3">
              {(row.owner_emails ?? '').split(',').map((email) => email.trim()).filter(Boolean).map((email) => (
                <button
                  key={email}
                  type="button"
                  disabled={resetting === email}
                  onClick={() => void newPassword(email)}
                  className="rounded-full border border-white/15 px-3 py-1.5 text-[11px] font-bold text-[#8ee035] disabled:opacity-50"
                >
                  كلمة مرور جديدة
                </button>
              ))}
            </div>
          )}

          {reset && (
            <div className="mt-3 rounded-2xl border border-[#8ee035]/30 bg-[#12391f] px-3 py-2.5">
              <p className="mb-1 text-xs font-bold">كلمة المرور الجديدة لـ {reset.email}</p>
              <div className="flex items-center gap-2">
                <code dir="ltr" className="min-w-0 flex-1 truncate rounded-lg border border-white/15 bg-black/30 px-2 py-1.5 text-xs">
                  {reset.password}
                </code>
                <button
                  type="button"
                  onClick={() => void copy(reset.password, 'new-pass')}
                  className="rounded-lg border border-[#8ee035]/40 px-2 py-1.5 text-[11px] font-bold text-[#8ee035]"
                >
                  {copied === 'new-pass' ? 'اتنسخ' : 'انسخ'}
                </button>
              </div>
              <p className="mt-2 text-[11px] text-[#9fb8a8]">{reset.password_notice}</p>
              {reset.sessions_warning && <p className="mt-1 text-[11px] text-[#ffb4b4]">{reset.sessions_warning}</p>}
              <button type="button" onClick={() => setReset(null)} className="mt-2 text-[11px] font-bold text-[#8ee035]">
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
            className="mb-1 flex w-full items-center gap-3 rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-right active:bg-white/10 disabled:opacity-50"
          >
            <Printer className="h-4 w-4 shrink-0 text-[#8ee035]" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-bold">منيو المحل PDF</span>
              <span className="mt-0.5 block text-[10px] text-[#7f9a88]">مقاس A3، من أقسام وأسعار المحل ده</span>
            </span>
            <span className="shrink-0 text-[10px] font-bold text-[#8ee035]">{menuBusy ? 'بيتجهز، استنى لحد نص دقيقة...' : 'صدّر'}</span>
          </button>
          <p className="mb-2.5 text-[10px] leading-relaxed text-[#7f9a88]">
            بيجهّز المنيو ويعرضه عليك الأول، وبعدها زرار واحد ينزّل نفس الملف على جهازك، من غير شاشة طباعة.
          </p>
          {menuNote && <p className="mb-2.5 rounded-lg bg-[#8ee035]/10 px-2.5 py-2 text-[10px] text-[#8ee035]">{menuNote}</p>}
          <button
            type="button"
            onClick={() => void openQr()}
            disabled={exporting}
            className="mb-2.5 flex w-full items-center gap-3 rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-right active:bg-white/10 disabled:opacity-50"
          >
            <FileDown className="h-4 w-4 shrink-0 text-[#8ee035]" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-bold">بوستر الـ QR</span>
              <span className="mt-0.5 block text-[10px] text-[#7f9a88]">رتّب اللوجو والاسم والكود ونزّل PDF</span>
            </span>
            <span className="shrink-0 text-[10px] font-bold text-[#8ee035]">{exporting ? 'بيتجهز...' : 'افتح'}</span>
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
            className="inline-flex items-center gap-1 rounded-full border border-[#ff6b6b]/40 px-3 py-1.5 text-[11px] font-bold text-[#ffb4b4]"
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
