import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { QRCodeSVG } from 'qrcode.react'
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileDown,
  KeyRound,
  Link2,
  LogIn,
  Printer,
  Share2,
  Trash2,
  Wallet,
} from 'lucide-react'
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
  platformShopLive,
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
  type PlatformShopLive,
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
import OfflineBanner from '../components/OfflineBanner'
import { loadAdminSnapshot, saveAdminSnapshot } from '../lib/adminCache'
import { looksOffline } from '../lib/adminQueue'
import { useOnlineRefresh } from '../hooks/useOnlineRefresh'
import { CONSOLE_PAGE, ConsoleGlow, ConsoleStyle, LIME, Num, ORANGE, PANEL, count, money, tablePhrase } from '../components/console'
import PlatformNav from '../components/PlatformNav'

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

/** "من 3 ساعات" for a moment that already happened. */
function sinceText(iso: string): string {
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000))
  if (minutes < 1) return 'دلوقتي'
  if (minutes < 60) return `من ${count(minutes)} دقيقة`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `من ${count(hours)} ساعة`
  return `من ${count(Math.round(hours / 24))} يوم`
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
  // The tab lives in the URL, so a refresh, a back press or a shared link lands on the same
  // one. Each tab is a plain render of the same page - no route, no reload.
  const [params, setParams] = useSearchParams()
  const TABS = [
    { key: 'overview', label: 'نظرة عامة' },
    { key: 'numbers', label: 'الأرقام والتحليلات' },
    { key: 'subscription', label: 'الاشتراك' },
    { key: 'tables', label: 'الطاولات' },
    { key: 'data', label: 'البيانات والدخول' },
    { key: 'look', label: 'الشكل والطباعة' },
    { key: 'manage', label: 'إدارة المحل' },
  ] as const
  const tab = (TABS.find((t) => t.key === params.get('tab'))?.key ?? 'overview') as typeof TABS[number]['key']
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
  const [shopLive, setShopLive] = useState<PlatformShopLive | null>(null)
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
  // True while this shop's page is the copy the phone saved, not a live read.
  const [offline, setOffline] = useState(false)
  const [savedAt, setSavedAt] = useState<number | null>(null)
  const [userId, setUserId] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const [list, states, looks, figures, planRows, liveNow] = await Promise.all([
        platformOverview(),
        shopSubscriptionStates().catch(() => null),
        shopThemeStates().catch(() => [] as ShopThemeState[]),
        platformShopStats(shopId),
        subscriptionPlans().catch(() => [] as SubscriptionPlan[]),
        platformShopLive(shopId).catch(() => null),
      ])
      setStats(figures)
      setShopLive(liveNow)
      setPlans(planRows)
      const found = list.find((item) => item.shop_id === shopId) ?? null
      setRow(found)
      setMissing(!found)
      setSubsReady(states !== null)
      setState((states ?? []).find((item) => item.shop_id === shopId) ?? null)
      setTheme(looks.find((item) => item.shop_id === shopId) ?? null)
      setError(null)
      setOffline(false)
      setSavedAt(null)
      if (userId) {
        saveAdminSnapshot('platform-shop', shopId, userId, {
          stats: figures, shopLive: liveNow, plans: planRows, found,
          subsReady: states !== null,
          state: (states ?? []).find((item) => item.shop_id === shopId) ?? null,
          theme: looks.find((item) => item.shop_id === shopId) ?? null,
        })
      }
    } catch (failure) {
      const saved = userId
        ? loadAdminSnapshot<{
            stats: PlatformShopStats | null
            shopLive: PlatformShopLive | null
            plans: SubscriptionPlan[]
            found: PlatformShopRow | null
            subsReady: boolean
            state: ShopSubscriptionState | null
            theme: ShopThemeState | null
          }>('platform-shop', shopId, userId)
        : null
      if (saved && looksOffline(failure)) {
        setStats(saved.data.stats)
        setShopLive(saved.data.shopLive)
        setPlans(saved.data.plans)
        setRow(saved.data.found)
        setMissing(!saved.data.found)
        setSubsReady(saved.data.subsReady)
        setState(saved.data.state)
        setTheme(saved.data.theme)
        setOffline(true)
        setSavedAt(saved.at)
        setError(null)
        return
      }
      setError('تعذر تحميل بيانات المحل')
    }
  }, [shopId, userId])

  // A dropped connection refreshes itself the moment it is back.
  useOnlineRefresh(() => { void load() })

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
      setUserId(session.user?.id ?? null)
      const isAdmin = await amIPlatformAdmin().catch(() => false)
      if (cancelled) return
      // The role check answers false when it cannot reach the database, so the network
      // being down is the second signal. A login that has this shop's copy saved opens on
      // it with the not-live line; a login with no copy still gets the refusal.
      const offlineNow = typeof navigator !== 'undefined' && navigator.onLine === false
      const held = session.user?.id ? loadAdminSnapshot('platform-shop', shopId, session.user.id) : null
      const allowedNow = isAdmin || (offlineNow && Boolean(held))
      setAllowed(allowedNow)
      if (allowedNow) await load()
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

  /**
   * Opens one of the shop's pages in a new tab, and goes there in this tab when the browser
   * will not give it one. A phone's in-app browser refuses the popup outright, and a plain
   * `target="_blank"` link then answers the press with nothing at all.
   */
  function openElsewhere(url: string) {
    const opened = window.open(url, '_blank', 'noopener')
    if (!opened) window.location.assign(url)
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
        <div className="relative z-10 mx-auto w-full max-w-3xl lg:max-w-5xl xl:max-w-6xl pt-4">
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

  // What the shop is doing at this moment. One call holds all of it, so the top of the page
  // never has to wait on three different reads to say whether anything is wrong.
  const liveOrders = shopLive?.orders
  const liveTables = shopLive?.tables
  const staffRows = shopLive?.staff ?? []
  const hourAgo = Date.now() - 60 * 60 * 1000
  const activeStaff = staffRows.filter((person) => person.last_seen && Date.parse(person.last_seen) >= hourAgo)
  const signupUrl = `${origin}/login`
  const openTableLine = liveTables && liveTables.open > 0
    ? `طاولة ${(liveTables.open_numbers ?? []).slice(0, 8).map((number) => count(number)).join(' · ')}`
    : 'مفيش طاولة مفتوحة'
  const pushQuietDays = shopLive?.push.last_seen
    ? Math.floor((Date.now() - Date.parse(shopLive.push.last_seen)) / 86_400_000)
    : null
  const quietHours = liveOrders?.last_order_at
    ? Math.floor((Date.now() - Date.parse(liveOrders.last_order_at)) / 3_600_000)
    : null

  // The faults worth waking him for, the ones that grow if nobody looks: an order nobody
  // accepted, a table left open for days, a menu that emptied, a phone that stopped
  // receiving. Each line says what is wrong and why it matters, in one breath.
  const faults: { key: string; tone: 'red' | 'orange'; title: string; detail: string }[] = []
  if (liveOrders && liveOrders.new > 0 && (liveOrders.oldest_new_minutes ?? 0) >= 10) {
    faults.push({
      key: 'unaccepted',
      tone: 'red',
      title: 'طلبات مستنية القبول',
      detail: `${count(liveOrders.new)} طلب مستني من ${count(liveOrders.oldest_new_minutes ?? 0)} دقيقة`,
    })
  }
  if (liveTables && (liveTables.oldest_open_hours ?? 0) >= 12) {
    faults.push({
      key: 'tables',
      tone: 'orange',
      title: 'طاولات مفتوحة من غير ما تتقفل',
      detail: `${count(liveTables.open)} طاولة · أقدمها مفتوحة من ${count(liveTables.oldest_open_hours ?? 0)} ساعة`,
    })
  }
  if (suspended) faults.push({ key: 'suspended', tone: 'red', title: 'الاشتراك موقوف', detail: dueLine })
  else if (expired) faults.push({ key: 'expired', tone: 'red', title: 'الاشتراك منتهي', detail: dueLine })
  else if (late) faults.push({ key: 'late', tone: 'orange', title: 'الاشتراك متأخر', detail: dueLine })
  if (shopLive && shopLive.menu.products === 0) {
    faults.push({ key: 'menu', tone: 'red', title: 'مفيش منيو على المحل', detail: 'المنيو فاضي، يعني الزبون مش هيلاقي حاجة يطلبها' })
  }
  if (shopLive && !shopLive.shop.delivery_enabled && shopLive.shop.delivery_areas > 0) {
    faults.push({
      key: 'delivery',
      tone: 'orange',
      title: 'التوصيل مقفول',
      detail: `فيه ${count(shopLive.shop.delivery_areas)} منطقة توصيل متسجلة، والتوصيل مقفول`, 
    })
  }
  if (shopLive && shopLive.push.active === 0) {
    faults.push({ key: 'push', tone: 'red', title: 'الإشعارات مش واصلة', detail: 'مفيش جهاز مسجل يستقبل طلبات المحل' })
  } else if (pushQuietDays !== null && pushQuietDays >= 2) {
    faults.push({ key: 'push-quiet', tone: 'orange', title: 'أجهزة المحل مش بتسجل', detail: `آخر جهاز سجّل من ${count(pushQuietDays)} يوم` })
  }
  if (shopLive && shopLive.push.dead > 0) {
    faults.push({ key: 'push-dead', tone: 'orange', title: 'أجهزة إشعارات ميتة', detail: `${count(shopLive.push.dead)} جهاز رفضته خدمة الإشعارات` })
  }
  if (shopLive && !shopLive.captcha_configured) {
    faults.push({ key: 'captcha', tone: 'red', title: 'التحقق (كابتشا) مش مظبوط', detail: 'من غير مفاتيح Turnstile الطلبات بتتقفل' })
  }
  if (shopLive && shopLive.payment_channels === 0) {
    faults.push({ key: 'channels', tone: 'orange', title: 'مفيش رقم دفع للمحلات', detail: 'المحل مش هيقدر يحوّل ولا يبعت طلب تجديد' })
  }
  if (shopLive && !shopLive.shop.is_active) {
    faults.push({ key: 'closed', tone: 'red', title: 'المحل مقفول', detail: 'المحل مش ظاهر للزباين دلوقتي' })
  }
  if (shopLive && staffRows.length === 0) {
    faults.push({ key: 'no-staff', tone: 'red', title: 'مفيش حساب لصاحب المحل', detail: 'مفيش حد يقدر يدخل يدير المحل' })
  }
  if (shopLive && shopLive.alerts_open > 0) {
    faults.push({ key: 'alerts', tone: 'orange', title: 'تنبيهات أمنية مفتوحة', detail: `${count(shopLive.alerts_open)} تنبيه على المحل ده` })
  }
  if (quietHours !== null && quietHours >= 24 && !suspended && !expired) {
    faults.push({ key: 'quiet', tone: 'orange', title: 'المحل من غير طلبات', detail: `آخر طلب من ${count(quietHours)} ساعة` })
  }
  const redFaults = faults.filter((fault) => fault.tone === 'red').length

  return (
    <div dir="rtl" className={`${CONSOLE_PAGE}${offline ? ' pf-not-live' : ''}`}>
      <ConsoleStyle />
      <ConsoleGlow />
      <PlatformNav />

      <div className="relative z-10 mx-auto w-full max-w-3xl lg:max-w-5xl xl:max-w-6xl pt-4">
        {offline && (
          <OfflineBanner
            offline
            savedAt={savedAt}
            pending={0}
            failed={[]}
            syncing={false}
            keptLabel="تغييرات"
            onSync={() => { void load() }}
            onDropFailed={() => undefined}
          />
        )}
        {/* Who this shop is, and the three things he does from here, above the tabs. */}
        <header className="pf-rise mb-3 mt-2 flex flex-wrap items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.045] p-3">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-white p-1">
            {theme?.logo_url
              ? <img src={theme.logo_url} alt="" className="h-full w-full object-contain" />
              : <span className="font-display text-lg text-[#5c6b60]">{row.name_ar.slice(0, 1)}</span>}
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="break-words font-display text-[17px] font-extrabold leading-tight text-white">{row.name_ar}</h1>
            <p dir="ltr" className="truncate text-right text-[10.5px] text-white/45">{row.name_en} · {row.shop_id}</p>
            <p dir="ltr" className="truncate text-right text-[10.5px] text-white/35">{row.owner_emails as string}</p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
            {subsReady && (
              <span className={`rounded-full border px-2 py-0.5 text-[10.5px] font-bold ${
                suspended ? 'border-[#ff6b6b]/40 bg-[#ff6b6b]/15 text-[#ffb4b4]'
                  : expired || late ? 'border-[#ff9f1c]/45 bg-[#ff9f1c]/15 text-[#ffd7a1]'
                    : 'border-[#8ee035]/40 bg-[#8ee035]/15 text-[#c8f08a]'
              }`}>
                {suspended ? 'موقوف' : expired ? 'منتهي' : late ? 'متأخر' : 'نشط'}
              </span>
            )}
          </div>
          <div className="flex w-full flex-wrap items-center gap-1.5 sm:w-auto">
            <a
              href={menuUrl}
              target="_blank"
              rel="noreferrer"
              onClick={(event) => { event.preventDefault(); openElsewhere(menuUrl) }}
              className="inline-flex min-h-9 items-center rounded-full border border-white/15 px-3 text-[11.5px] font-bold text-white/75"
            >
              افتح المحل
            </a>
            <a
              href={loginUrl}
              target="_blank"
              rel="noreferrer"
              onClick={(event) => { event.preventDefault(); openElsewhere(loginUrl) }}
              className="inline-flex min-h-9 items-center rounded-full border border-white/15 px-3 text-[11.5px] font-bold text-white/75"
            >
              دخول المحل
            </a>
            <button type="button" onClick={() => void copy(signupUrl, 'reg-strip')} className="inline-flex min-h-9 items-center rounded-full border border-white/15 px-3 text-[11.5px] font-bold text-white/75">
              {copied === 'reg-strip' ? 'اتنسخ' : 'انسخ رابط التسجيل'}
            </button>
          </div>
        </header>

        {/* The tabs. Horizontal scroll on a phone rather than two wrapped lines. */}
        <nav aria-label="أقسام المحل" className="pf-rise -mx-4 mb-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <div className="flex w-max items-center gap-1.5">
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setParams(t.key === 'overview' ? {} : { tab: t.key }, { replace: true })}
                aria-current={tab === t.key ? 'page' : undefined}
                className={`min-h-10 shrink-0 rounded-full px-3.5 text-[12.5px] font-bold transition ${
                  tab === t.key ? 'bg-[#8ee035] text-[#07170f]' : 'border border-white/10 text-white/60'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </nav>

        {deleted && (
          <div className="mb-4 rounded-2xl border border-[#8ee035]/30 bg-[#8ee035]/10 px-4 py-3">
            <p className="text-sm font-bold">{deleted}</p>
            <Link to="/platform" className="mt-1 inline-block text-[11px] font-bold text-[#8ee035]">رجوع للمحلات</Link>
          </div>
        )}
        {error && <p className="mb-4 rounded-2xl bg-[#3b1616] px-4 py-3 text-sm text-[#ffb4b4]">{error}</p>}

        {tab === 'overview' && (
          <>
        {/* 4. Anything wrong, early, in the order it hurts. */}
        <section className="pf-rise mb-3" style={{ animationDelay: '120ms' }}>
          <div className="mb-2 flex items-center justify-between gap-3 px-1">
            <h2 className="flex items-center gap-1.5 font-display text-base font-bold">
              <AlertTriangle
                className={`h-4 w-4 ${redFaults > 0 ? 'text-[#ff6b6b]' : faults.length > 0 ? 'text-[#ff9f1c]' : 'text-[#8ee035]'}`}
                aria-hidden="true"
              />
              مشاكل ومحتاجة نظرة
            </h2>
            {faults.length > 0 && (
              <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold text-[#cfe3d3]">{count(faults.length)}</span>
            )}
          </div>

          {faults.length === 0 ? (
            <p className={`${PANEL} !rounded-[20px] flex items-start gap-2 text-[11.5px] leading-6 text-[#9fb8a8]`}>
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#8ee035]" aria-hidden="true" />
              مفيش حاجة بايظة دلوقتي: المنيو موجود، والتوصيل شغال، والإشعارات واصلة.
            </p>
          ) : (
            <ul className={`${PANEL} !rounded-[20px] !p-0 overflow-hidden`}>
              {faults.map((fault) => (
                <li key={fault.key} className="flex items-start gap-2 border-b border-white/10 px-3.5 py-2.5 last:border-b-0">
                  <span
                    className={`mt-[6px] h-1.5 w-1.5 shrink-0 rounded-full ${fault.tone === 'red' ? 'bg-[#ff6b6b]' : 'bg-[#ff9f1c]'}`}
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[12px] font-bold text-white">{fault.title}</span>
                    <span className="mt-0.5 block text-[10.5px] leading-5 text-white/50">{fault.detail}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* 1. What the shop is doing right now: the tables, the orders, the last one, who is there. */}
        <section className="pf-rise mb-3" style={{ animationDelay: '40ms' }}>
          <div className="mb-2 flex items-center justify-between gap-3 px-1">
            <h2 className="flex items-center gap-1.5 font-display text-base font-bold">
              <Activity className="h-4 w-4 text-[#8ee035]" aria-hidden="true" />
              المحل دلوقتي
            </h2>
            <span className="flex items-center gap-1.5 text-[10px] text-[#9fb8a8]">
              <span className={`h-2 w-2 rounded-full ${live ? 'pf-live bg-[#8ee035]' : 'bg-[#6b7d70]'}`} aria-hidden="true" />
              {live ? 'بيتحدّث مع كل طلب' : 'التحديث التلقائي مش شغال'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className={`rounded-2xl border px-3 py-3 ${(liveTables?.open ?? 0) > 0 ? 'border-[#8ee035]/35 bg-[#8ee035]/10' : 'border-white/10 bg-white/[0.05]'}`}>
              <p className="text-[10.5px] text-[#9fb8a8]">طاولات مفتوحة</p>
              <p className="mt-1 font-display text-2xl font-extrabold leading-none text-white">
                <Num value={liveTables?.open ?? 0} format={count} />
                <span className="text-[11px] font-bold text-[#7f9a88]"> من {count(liveTables?.total ?? 0)}</span>
              </p>
              <p className="mt-1 truncate text-[10px] text-[#7f9a88]">{openTableLine}</p>
            </div>

            <div className={`rounded-2xl border px-3 py-3 ${(liveOrders?.in_flight ?? 0) > 0 ? 'border-[#ff9f1c]/35 bg-[#ff9f1c]/10' : 'border-white/10 bg-white/[0.05]'}`}>
              <p className="text-[10.5px] text-[#9fb8a8]">طلبات شغالة</p>
              <p className="mt-1 font-display text-2xl font-extrabold leading-none text-white">
                <Num value={liveOrders?.in_flight ?? 0} format={count} />
              </p>
              <p className="mt-1 truncate text-[10px] text-[#7f9a88]">
                {(liveOrders?.in_flight ?? 0) === 0
                  ? 'مفيش طلب في النص'
                  : `${count(liveOrders?.new ?? 0)} مستني · ${count(liveOrders?.preparing ?? 0)} بيتجهّز · ${count(liveOrders?.ready ?? 0)} جاهز`}
              </p>
            </div>

            <div className="rounded-2xl border border-white/10 bg-white/[0.05] px-3 py-3">
              <p className="text-[10.5px] text-[#9fb8a8]">آخر طلب</p>
              <p className="mt-1 font-display text-[15px] font-extrabold leading-tight text-white">{lastOrder.text}</p>
              <p className="mt-1 truncate text-[10px] text-[#7f9a88]">
                {lastOrder.quiet ?? `${count(liveOrders?.today ?? row.orders_today)} طلب النهارده · ${count(liveOrders?.settled_7d ?? 0)} في آخر 7 أيام`}
              </p>
            </div>

            <div className={`rounded-2xl border px-3 py-3 ${activeStaff.length > 0 ? 'border-[#8ee035]/30 bg-[#8ee035]/10' : 'border-white/10 bg-white/[0.05]'}`}>
              <p className="text-[10.5px] text-[#9fb8a8]">مين شغال</p>
              <p className="mt-1 font-display text-2xl font-extrabold leading-none text-white">
                <Num value={activeStaff.length} format={count} />
                <span className="text-[11px] font-bold text-[#7f9a88]"> من {count(staffRows.length)}</span>
              </p>
              <p className="mt-1 truncate text-[10px] text-[#7f9a88]">
                {activeStaff.length > 0 ? 'فيه جهاز مفتوح على المحل دلوقتي' : 'مفيش جهاز مفتوح دلوقتي'}
              </p>
            </div>
          </div>

          {staffRows.length > 0 && (
            <div className={`${PANEL} mt-2.5 !rounded-[20px] !p-0 overflow-hidden`}>
              <ul>
                {staffRows.map((person) => {
                  const onNow = Boolean(person.last_seen && Date.parse(person.last_seen) >= hourAgo)
                  return (
                    <li key={person.email} className="flex items-center gap-2 border-b border-white/10 px-3.5 py-2.5 last:border-b-0">
                      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${onNow ? 'bg-[#8ee035]' : 'bg-white/25'}`} aria-hidden="true" />
                      <span className="min-w-0 flex-1">
                        <span dir="ltr" className="block truncate text-left text-[11.5px] font-bold text-white/85">{person.email}</span>
                        <span className="block truncate text-[10px] text-white/40">
                          {person.role === 'owner' ? 'صاحب المحل' : person.role === 'manager' ? 'مدير' : 'موظف'}
                          {' · '}
                          {person.last_seen ? `آخر ظهور ${sinceText(person.last_seen)}` : 'مسجلش دخول من جهاز'}
                          {person.last_action_at ? ` · حرّك طلب ${sinceText(person.last_action_at)}` : ''}
                        </span>
                      </span>
                      <span className="shrink-0 text-[10px] text-white/35">{count(person.actions_7d)} حركة في ٧ أيام</span>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}
        </section>

          </>
        )}

        {tab === 'numbers' && (
          <>

        <section
          className={`${PANEL} pf-rise relative mb-4 overflow-hidden !rounded-[24px]`}
          style={{ animationDelay: '60ms' }}
        >
          <div className="relative flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-white">النهارده</h2>
            <span className="flex items-center gap-1.5 rounded-full border border-white/10 px-2.5 py-1 text-[10px] text-white/60">
              <span className={`h-2 w-2 rounded-full ${live ? 'pf-live bg-[#8ee035]' : 'bg-white/30'}`} aria-hidden="true" />
              {live ? 'بيتحدّث لوحده مع كل طلب جديد' : 'التحديث التلقائي مش شغال'}
            </span>
          </div>

          <div className="relative mt-4 flex items-end justify-between gap-3">
            <div>
              <p className="text-[11px] text-white/50">طلبات النهارده</p>
              <p className="font-display text-6xl font-extrabold leading-none text-white"><Num value={row.orders_today} format={count} /></p>
            </div>
            <div className="shrink-0 rounded-2xl border border-[#ff9f1c]/30 bg-[#ff9f1c]/10 px-3 py-2 text-left">
              <p className="text-[11px] text-[#ffd7a1]">إيراد النهارده</p>
              <p className="font-display text-2xl font-extrabold leading-tight" style={{ color: ORANGE }}><Num value={row.revenue_today} format={money} /></p>
            </div>
          </div>

          <div className="relative mt-3 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[11px] text-white/50">
            <span>{count(row.staff_count)} حساب · {count(row.catalog_count)} صف منيو</span>
            <span className="rounded-full border border-white/10 px-2 py-0.5">
              أول طلب {stats?.first_order_at ? shortDate(stats.first_order_at) : '—'}
            </span>
            <span className="rounded-full border border-white/10 px-2 py-0.5">من 6 الصبح بتوقيت القاهرة</span>
          </div>

          {lastOrder.quiet && <p className="relative mt-2 text-[11px] font-bold text-[#ffd7a1]">{lastOrder.quiet}</p>}
        </section>

        {window14.length > 0 && (
          <section className={`${PANEL} pf-rise mb-4`} style={{ animationDelay: '120ms' }}>
            <div className="mb-4 flex items-baseline justify-between gap-3">
              <h2 className="font-display text-base font-bold">آخر 14 يوم</h2>
              <span className="text-[11px] text-white/50">
                {count(windowOrders)} طلب · {money(windowRevenue)} في 14 يوم
              </span>
            </div>
            {/* A quiet fortnight is a sentence, not an empty grid with axes drawn on it. */}
            {!window14.some((point) => point.orders > 0) ? (
              <p className="text-[12px] leading-6 text-white/45">مفيش طلبات في آخر ١٤ يوم.</p>
            ) : (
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
            )}
          </section>
        )}

        <section className="pf-rise mb-4" style={{ animationDelay: '180ms' }}>
          <div className="mb-3 flex items-baseline justify-between gap-3 px-1">
            <h2 className="font-display text-base font-bold">المحل من أول يوم</h2>
            <span className="text-[11px] text-[#9fb8a8]">{stats ? `${count(stats.orders_total)} طلب` : 'مش متاح'}</span>
          </div>
          {!stats ? (
            <p className="px-1 text-[12px] leading-6 text-white/45">الإجماليات لسه مش متاحة للمحل ده.</p>
          ) : (
          <div className="grid grid-cols-2 gap-2.5">
            {([
              ['إجمالي الطلبات', <Num key="a" value={stats.orders_total} format={count} />],
              ['إجمالي الإيراد', <Num key="b" value={stats.revenue_total} format={money} />],
              ['متوسط الطلب (30 يوم)', <Num key="c" value={stats.avg_order_30d} format={money} />],
              ['آخر طلب', lastOrder.text],
            ] as [string, ReactNode][]).map(([label, value]) => (
              <div key={label} className="relative overflow-hidden rounded-2xl border border-white/10 bg-white/[0.05] px-3 py-3">
                <p className="text-[10px] text-white/50">{label}</p>
                <p className="mt-1 font-display text-lg font-extrabold leading-tight text-white">{value}</p>
              </div>
            ))}
          </div>
          )}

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

        {stats && stats.top_products.length === 0 && (
          <p className="mb-4 px-1 text-[12px] leading-6 text-white/45">مفيش طلبات في آخر ٣٠ يوم، فمفيش أكثر طلبًا لسه.</p>
        )}

        {stats && stats.top_products.length > 0 && (
          <section className={`${PANEL} pf-rise mb-4`} style={{ animationDelay: '210ms' }}>
            <div className="mb-3 flex items-baseline justify-between gap-3">
              <h2 className="font-display text-base font-bold">الأكثر طلبًا</h2>
              <span className="text-[11px] text-white/50">آخر 30 يوم</span>
            </div>
            <ul className="space-y-2">
              {stats.top_products.slice(0, 5).map((product, index) => (
                <li key={product.product_id} className="flex items-center gap-2.5">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/[0.07] text-[10px] font-bold text-[#cfe3d3]">{index + 1}</span>
                  <span className="min-w-0 flex-1 truncate text-[12px]">{product.name}</span>
                  <span className="shrink-0 text-[11px] font-bold text-white/70">{count(product.quantity)}</span>
                  <span className="shrink-0 text-[11px] text-white/45">{money(product.revenue)}</span>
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
                  </>
        )}

        {tab === 'subscription' && (
          <>
        {/* 2. Where the subscription stands, and the one button that answers it. */}
        <section className="pf-rise mb-3" style={{ animationDelay: '70ms' }}>
          <div className="mb-2 flex items-center justify-between gap-3 px-1">
            <h2 className="flex items-center gap-1.5 font-display text-base font-bold">
              <Wallet className="h-4 w-4 text-[#8ee035]" aria-hidden="true" />
              الاشتراك
            </h2>
            <Link to="/platform/subscriptions" className="text-[10.5px] font-bold text-[#8ee035]">كل الاشتراكات</Link>
          </div>

          <div
            className={`rounded-[20px] border px-3.5 py-3 ${
              suspended
                ? 'border-[#ff6b6b]/35 bg-[#ff6b6b]/10'
                : expired || late
                  ? 'border-[#ff9f1c]/35 bg-[#ff9f1c]/10'
                  : 'border-[#8ee035]/30 bg-[#8ee035]/10'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-display text-[15px] font-extrabold text-white">
                  {suspended ? 'موقوف' : expired ? 'منتهي' : late ? 'متأخر' : 'نشط'}
                  {state?.plan_name_ar ? ` · ${state.plan_name_ar}` : ''}
                  {state?.amount_egp !== null && state?.amount_egp !== undefined ? ` · ${planPrice(state.amount_egp)} ج.م` : ''}
                </p>
                <p className="mt-0.5 text-[11px] leading-5 text-[#cfe3d3]">{dueLine}</p>
                {suspended && state?.changed_at && (
                  <p className="mt-0.5 text-[10px] leading-5 text-[#ffb4b4]">
                    {reasonText(state.last_reason ?? null, status)}
                    {state.last_reason === 'auto_due'
                      ? ` · الاستحقاق كان ${state.due_on ? dayMonth(state.due_on) : '—'}`
                      : ` · ${stamp(state.changed_at)}${state.note ? ` · ${state.note}` : ''}`}
                  </p>
                )}
              </div>
              <button
                type="button"
                disabled={busySub}
                onClick={() => void toggleSubscription(row)}
                className={`shrink-0 rounded-full border px-3 py-1.5 text-[11px] font-bold disabled:opacity-50 ${suspended ? 'border-[#8ee035]/50 text-[#8ee035]' : 'border-[#ff6b6b]/50 text-[#ffb4b4]'}`}
              >
                {busySub ? 'بيتغيّر...' : suspended ? 'فعّله' : 'إيقاف مؤقت'}
              </button>
            </div>

            {state?.pending_payment_id && (
              <div className="mt-2 rounded-xl border border-[#ff9f1c]/35 bg-black/20 px-2.5 py-2">
                <p className="text-[11px] font-bold text-[#ffd7a1]">
                  طلب من المحل · {plans.find((plan) => plan.code === state.pending_plan_code)?.name_ar ?? state.pending_plan_code}
                  {state.pending_amount_egp !== null ? ` · ${planPrice(state.pending_amount_egp)} ج.م` : ''}
                </p>
                <div className="mt-1.5 flex gap-1.5">
                  <button
                    type="button"
                    disabled={requestBusy}
                    onClick={() => void confirmRequest()}
                    className="inline-flex min-h-9 flex-1 items-center justify-center gap-1 rounded-full bg-[#8ee035] px-2.5 text-[11px] font-extrabold text-[#07170f] disabled:opacity-50"
                  >
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    تأكيد الدفعة
                  </button>
                  <button
                    type="button"
                    disabled={requestBusy}
                    onClick={() => void rejectRequest()}
                    className="inline-flex min-h-9 items-center justify-center rounded-full border border-[#ff6b6b]/45 px-3 text-[11px] font-bold text-[#ffb4b4] disabled:opacity-50"
                  >
                    رفض
                  </button>
                </div>
              </div>
            )}

            <details className="mt-2 border-t border-white/10 pt-2">
              <summary className="cursor-pointer text-[11px] font-bold text-[#cfe3d3]">سجّل دفعة بإيدك</summary>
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
                className="mt-1.5 inline-flex min-h-9 w-full items-center justify-center gap-1.5 rounded-full bg-[#8ee035] px-3 text-[11px] font-extrabold text-[#07170f] disabled:opacity-50"
              >
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                {payBusy ? 'بنسجّل الدفعة...' : 'تم الدفع'}
              </button>
              <p className="mt-1 text-[10px] leading-5 text-[#9fb8a8]">الاستحقاق بيتحسب من يوم الدفع: شهر للشهرية، وسنة كاملة للسنوية.</p>
              {payNotice && <p className="mt-1 text-[10px] font-bold text-[#8ee035]">اتسجّلت · {payNotice}</p>}
            </details>

            <button type="button" onClick={() => void openHistory(row)} className="mt-1.5 text-[10px] font-bold text-[#9fb8a8] underline">
              {historyOpen ? 'إخفاء السجل' : 'سجل الاشتراك'}
            </button>
            {historyOpen && (
              <ul className="mt-1 space-y-0.5">
                {history.length === 0 && <li className="text-[10px] text-[#9fb8a8]">مفيش تغييرات مسجّلة</li>}
                {history.map((event, index) => (
                  <li key={`${event.changed_at}-${index}`} className="text-[10px] leading-5 text-[#9fb8a8]">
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
          <p className="mt-1.5 px-1 text-[10px] text-[#7f9a88]">{subSummary}</p>
        </section>

          </>
        )}

        {tab === 'tables' && (
          <>

          <PlatformTablesCard shopId={shopId} />
                  </>
        )}

        {tab === 'data' && (
          <>
        {/* 3. The link he hands a shop: the code to scan, the link to copy, and the login it goes with. */}
        <section className="pf-rise mb-3" style={{ animationDelay: '95ms' }}>
          <div className="mb-2 flex items-center justify-between gap-3 px-1">
            <h2 className="flex items-center gap-1.5 font-display text-base font-bold">
              <Link2 className="h-4 w-4 text-[#8ee035]" aria-hidden="true" />
              لينك التسجيل
            </h2>
            <span className="truncate text-[10px] text-[#7f9a88]">{accountSummary}</span>
          </div>

          <div className={`${PANEL} !rounded-[20px]`}>
            <div className="flex items-start gap-3">
              <div className="shrink-0 rounded-xl bg-white p-1.5">
                <QRCodeSVG value={signupUrl} size={84} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[11px] leading-5 text-[#9fb8a8]">ابعته للمحل مع الإيميل وكلمة المرور، وهو يسجّل ويدخل من هنا</p>
                <p dir="ltr" className="mt-1 truncate rounded-lg border border-white/15 bg-black/25 px-2 py-1.5 text-[11px] text-[#cfe3d3]">{signupUrl}</p>
                <div className="mt-2 grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => void copy(signupUrl, 'signup')}
                    className="inline-flex min-h-9 items-center justify-center gap-1 rounded-xl bg-[#8ee035] px-2 text-[11px] font-extrabold text-[#07170f]"
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    {copied === 'signup' ? 'اتنسخ' : 'انسخ اللينك'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void share(signupUrl, row.name_ar)}
                    className="inline-flex min-h-9 items-center justify-center gap-1 rounded-xl border border-white/15 bg-white/5 px-2 text-[11px] font-bold text-[#cfe3d3]"
                  >
                    <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                    إرسال
                  </button>
                </div>
              </div>
            </div>

            <div className="mt-2.5 border-t border-white/10 pt-2.5">
              <p className="text-[11px] text-[#9fb8a8]">إيميل صاحب المحل</p>
              <div className="mt-1 flex items-center gap-2">
                <span dir="ltr" className="min-w-0 flex-1 truncate rounded-lg border border-white/15 bg-white/5 px-2 py-1.5 text-[11px] text-[#cfe3d3]">
                  {row.owner_emails ?? 'مفيش صاحب محل مسجّل'}
                </span>
                {row.owner_emails && (
                  <button
                    type="button"
                    onClick={() => void copy(row.owner_emails as string, 'mail')}
                    className="shrink-0 rounded-lg border border-white/15 px-2 py-1.5 text-[11px] font-bold text-[#8ee035]"
                  >
                    {copied === 'mail' ? 'اتنسخ' : 'نسخ'}
                  </button>
                )}
              </div>
              {(row.owner_emails ?? '').split(',').map((email) => email.trim()).filter(Boolean).length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {(row.owner_emails ?? '').split(',').map((email) => email.trim()).filter(Boolean).map((email) => (
                    <button
                      key={email}
                      type="button"
                      disabled={resetting === email}
                      onClick={() => void newPassword(email)}
                      className="inline-flex items-center gap-1 rounded-full border border-white/15 px-2.5 py-1 text-[10.5px] font-bold text-[#8ee035] disabled:opacity-50"
                    >
                      <KeyRound className="h-3 w-3" aria-hidden="true" />
                      كلمة مرور جديدة
                    </button>
                  ))}
                </div>
              )}
              {reset && (
                <div className="mt-2 rounded-xl border border-[#8ee035]/30 bg-[#12391f] px-2.5 py-2">
                  <p className="mb-1 text-[11px] font-bold">كلمة المرور الجديدة لـ {reset.email}</p>
                  <div className="flex items-center gap-2">
                    <code dir="ltr" className="min-w-0 flex-1 truncate rounded-lg border border-white/15 bg-black/30 px-2 py-1.5 text-[11px]">
                      {reset.password}
                    </code>
                    <button
                      type="button"
                      onClick={() => void copy(reset.password, 'new-pass')}
                      className="rounded-lg border border-[#8ee035]/40 px-2 py-1.5 text-[10.5px] font-bold text-[#8ee035]"
                    >
                      {copied === 'new-pass' ? 'اتنسخ' : 'انسخ'}
                    </button>
                  </div>
                  <p className="mt-1.5 text-[10px] leading-5 text-[#9fb8a8]">{reset.password_notice}</p>
                  {reset.sessions_warning && <p className="mt-1 text-[10px] text-[#ffb4b4]">{reset.sessions_warning}</p>}
                  <button type="button" onClick={() => setReset(null)} className="mt-1.5 text-[10px] font-bold text-[#8ee035]">
                    تمام، قفلتها
                  </button>
                </div>
              )}
            </div>

            <div className="mt-2.5 grid grid-cols-2 gap-1.5 border-t border-white/10 pt-2.5">
              <button
                type="button"
                onClick={() => void copy(menuUrl, 'link')}
                className="inline-flex min-h-9 items-center justify-center gap-1 rounded-xl border border-white/15 bg-white/5 px-2 text-[10.5px] font-bold text-[#cfe3d3]"
              >
                <Copy className="h-3 w-3" aria-hidden="true" />
                {copied === 'link' ? 'اتنسخ' : 'نسخ رابط المنيو'}
              </button>
              <button
                type="button"
                onClick={() => void copy(loginUrl, 'login')}
                className="inline-flex min-h-9 items-center justify-center gap-1 rounded-xl border border-white/15 bg-white/5 px-2 text-[10.5px] font-bold text-[#cfe3d3]"
              >
                <KeyRound className="h-3 w-3" aria-hidden="true" />
                {copied === 'login' ? 'اتنسخ' : 'نسخ رابط الموظفين'}
              </button>
              <a
                href={menuUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-9 items-center justify-center gap-1 rounded-xl border border-white/15 bg-white/5 px-2 text-[10.5px] font-bold text-[#cfe3d3]"
              >
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
                افتح المنيو
              </a>
              <Link
                to={`/s/${row.shop_id}/barista`}
                className="inline-flex min-h-9 items-center justify-center gap-1 rounded-xl border border-white/15 bg-white/5 px-2 text-[10.5px] font-bold text-[#cfe3d3]"
              >
                <LogIn className="h-3 w-3" aria-hidden="true" />
                افتح المحل
              </Link>
            </div>
          </div>
        </section>


          <ShopDetailsForm shopId={shopId} onSaved={() => void load()} />
                  </>
        )}

        {tab === 'look' && (
          <>

          {/* The poster draws the shop's code from this node, so it has to be in the page
              while the poster button is pressable. It takes no space and is not read out. */}
          <div ref={qrRef} aria-hidden="true" className="pointer-events-none h-0 w-0 overflow-hidden opacity-0">
            <QRCodeSVG value={menuUrl} size={64} />
          </div>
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
                  </>
        )}

        {tab === 'manage' && (
          <>

          <button
            type="button"
            onClick={() => setDeleteOpen(true)}
            className="inline-flex items-center gap-1 rounded-full border border-[#ff6b6b]/40 px-3 py-1.5 text-[11px] font-bold text-[#ffb4b4]"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            حذف المحل
          </button>
                  </>
        )}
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
