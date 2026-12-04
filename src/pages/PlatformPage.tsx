import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { QRCodeSVG } from 'qrcode.react'
import { ChevronDown, Check, Copy, ExternalLink, FileDown, KeyRound, LogIn, LogOut, RefreshCw, Share2, Trash2 } from 'lucide-react'
import { getBaristaSession, signOutBarista } from '../lib/baristaAuth'
import { amIPlatformAdmin } from '../lib/staff'
import {
  addDays,
  cairoToday,
  dayMonth,
  duePhase,
  markShopPaid,
  platformOverview,
  platformStats,
  resetAccountPassword,
  setShopSubscription,
  shopSubscriptionHistory,
  shopSubscriptionStates,
  shopThemeStates,
  subscribeToOrders,
  type PlatformShopRow,
  type PlatformStats,
  type ResetResult,
  type ShopSubscriptionState,
  type ShopThemeState,
  type SubscriptionEvent,
  type SubscriptionReason,
  type SubscriptionStatus,
} from '../lib/platform'
import { exportShopQrPdf, serializeQrSvg } from '../lib/qrPdf'
import { isSupabaseConfigured } from '../lib/supabase'
import DeleteShopDialog from '../components/DeleteShopDialog'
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

/**
 * The last order the way he reads it: today, yesterday, or the date, and a plain line when
 * the shop has been quiet for days - that is the sign he watches for.
 */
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

function stamp(iso: string) {
  return new Date(iso).toLocaleString('ar-EG', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
}

/** Today in Cairo, so the dashboard agrees with the nightly run about what is late. */
function reasonText(reason: SubscriptionReason | null, status: SubscriptionStatus) {
  if (reason === 'auto_due') return 'إيقاف تلقائي'
  if (reason === 'payment') return 'دفعة'
  return status === 'suspended' ? 'إيقاف يدوي' : 'تفعيل يدوي'
}

function dayLabel(day: string) {
  return new Date(`${day}T00:00:00`).toLocaleDateString('ar-EG', { weekday: 'short' })
}

/** /platform: the whole platform in one page — the numbers, then each shop. */
export default function PlatformPage() {
  const navigate = useNavigate()
  const [loading, setLoading] = useState(true)
  const [allowed, setAllowed] = useState(false)
  const [rows, setRows] = useState<PlatformShopRow[]>([])
  const [stats, setStats] = useState<PlatformStats | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const [live, setLive] = useState(false)
  const [me, setMe] = useState<string | null>(null)
  const [resetting, setResetting] = useState<string | null>(null)
  const [reset, setReset] = useState<ResetResult | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<PlatformShopRow | null>(null)
  const [deleted, setDeleted] = useState<string | null>(null)
  const [exporting, setExporting] = useState<string | null>(null)
  const [subs, setSubs] = useState<Record<string, ShopSubscriptionState>>({})
  const [subsReady, setSubsReady] = useState(false)
  const [themes, setThemes] = useState<Record<string, ShopThemeState>>({})
  const [busySub, setBusySub] = useState<string | null>(null)
  const [payBusy, setPayBusy] = useState<string | null>(null)
  const [payNotice, setPayNotice] = useState<Record<string, string>>({})
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [historyFor, setHistoryFor] = useState<string | null>(null)
  const [history, setHistory] = useState<SubscriptionEvent[]>([])
  const refreshRef = useRef<() => void>(() => {})
  const qrRefs = useRef<Record<string, HTMLDivElement | null>>({})

  const load = useCallback(async () => {
    try {
      let statesOk = true
      const [list, figures, states, looks] = await Promise.all([
        platformOverview(),
        platformStats().catch(() => null),
        shopSubscriptionStates().catch(() => {
          // the subscription feature is not installed yet: show no state rather than a guess
          statesOk = false
          return [] as ShopSubscriptionState[]
        }),
        // the theme feature is not installed yet: the panel then shows the built-in look
        shopThemeStates().catch(() => [] as ShopThemeState[]),
      ])
      setRows(list)
      if (figures) setStats(figures)
      setSubs(Object.fromEntries(states.map((state) => [state.shop_id, state])))
      setThemes(Object.fromEntries(looks.map((look) => [look.shop_id, look])))
      setSubsReady(statesOk)
      setError(null)
    } catch {
      setError('تعذر تحميل بيانات المحلات')
    }
  }, [])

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
      setMe(session.user?.email ?? null)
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
    const ok = window.confirm(
      `هيتعمل كلمة مرور جديدة لـ ${email}.\n\nكلمة المرور القديمة مش هتشتغل بعدها، والحساب هيتسجّل خروج من كل الأجهزة.\n\nتكمل؟`,
    )
    if (!ok) return
    setResetting(email)
    setError(null)
    try {
      const result = await resetAccountPassword(email)
      setReset(result)
    } catch {
      setError('تعذر تغيير كلمة المرور، جرّب تاني')
    } finally {
      setResetting(null)
    }
  }

  async function share(url: string, shopName: string, key: string) {
    const text = `منيو ${shopName}: ${url}`
    try {
      if (navigator.share) {
        await navigator.share({ title: shopName, text, url })
        return
      }
    } catch {
      // the user closed the share sheet: fall back to copying, never to an error
    }
    await copy(text, key)
  }

  async function downloadQr(row: PlatformShopRow) {
    const svg = serializeQrSvg(qrRefs.current[row.shop_id] ?? null)
    if (!svg) {
      setError('مش لاقي كود الـ QR على الصفحة، جرّب تحديثها')
      return
    }
    setExporting(row.shop_id)
    setError(null)
    try {
      await exportShopQrPdf({
        nameAr: row.name_ar,
        nameEn: row.name_en,
        slug: row.shop_id,
        logoUrl: themes[row.shop_id]?.logo_url ?? null,
        url: `${window.location.origin}/s/${row.shop_id}`,
        qrSvg: svg,
      })
    } catch {
      setError('تعذر تجهيز ملف الـ PDF')
    } finally {
      setExporting(null)
    }
  }

  async function toggleSubscription(row: PlatformShopRow) {
    const current: SubscriptionStatus = subs[row.shop_id]?.status ?? 'active'
    const next: SubscriptionStatus = current === 'active' ? 'suspended' : 'active'
    const question = next === 'suspended'
      ? `هيتوقف اشتراك «${row.name_ar}».\n\nالمنيو بتاعه مش هيظهر للعملاء، وأي طلب جديد هيترفض من السيرفر. مفيش أي بيانات هتتحذف، وتقدر تفعله تاني في أي وقت.\n\nتكمل؟`
      : `هيتفعل اشتراك «${row.name_ar}» تاني، والمنيو والطلبات هيرجعوا زي ما كانوا.\n\nتكمل؟`
    if (!window.confirm(question)) return
    setBusySub(row.shop_id)
    setError(null)
    try {
      await setShopSubscription(row.shop_id, next)
      const states = await shopSubscriptionStates()
      setSubs(Object.fromEntries(states.map((state) => [state.shop_id, state])))
    } catch {
      setError('تعذر تغيير حالة الاشتراك، جرّب تاني')
    } finally {
      setBusySub(null)
    }
  }

  async function markPaid(row: PlatformShopRow) {
    const state = subs[row.shop_id]
    const from = state?.due_on ? `من ${dayMonth(state.due_on)}` : 'من النهارده'
    const question = `هنسجّل دفعة لـ «${row.name_ar}» والاستحقاق هيتحرّك شهر لقدام ${from}.\n\nالاشتراك هيفضل شغال، والمنيو والطلبات مش هيتأثروا.\n\nتكمل؟`
    if (!window.confirm(question)) return
    setPayBusy(row.shop_id)
    setError(null)
    try {
      const result = await markShopPaid(row.shop_id)
      const states = await shopSubscriptionStates()
      setSubs(Object.fromEntries(states.map((item) => [item.shop_id, item])))
      setPayNotice((current) => ({ ...current, [row.shop_id]: result.due_on }))
      if (historyFor === row.shop_id) setHistory(await shopSubscriptionHistory(row.shop_id))
    } catch {
      setError('تعذر تسجيل الدفعة، جرّب تاني')
    } finally {
      setPayBusy(null)
    }
  }

  async function openHistory(shopId: string) {
    if (historyFor === shopId) {
      setHistoryFor(null)
      return
    }
    try {
      setHistory(await shopSubscriptionHistory(shopId))
      setHistoryFor(shopId)
    } catch {
      setError('تعذر تحميل سجل الاشتراك')
    }
  }

  const origin = window.location.origin

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#fbfaf6] text-sm text-[#687268]">
        بنحمّل المحلات...
      </div>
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

  const daily = stats?.daily ?? []
  const maxOrders = Math.max(1, ...daily.map((point) => point.orders))
  const full = stats?.full ?? false
  const allTimeTiles: [string, string][] = full
    ? [
        ['إجمالي الطلبات', count(stats?.orders_all ?? 0)],
        ['إجمالي الإيراد', money(stats?.revenue_all ?? 0)],
        ['المحلات', `${count(stats?.shops ?? 0)} · ${count(stats?.shops_active ?? 0)} نشط`],
        ['حسابات الموظفين', count(stats?.staff ?? 0)],
        ['صفوف المنيو', count(stats?.catalog_rows ?? 0)],
        ['الفئات', count(stats?.categories ?? 0)],
        ['الإضافات', count(stats?.addons ?? 0)],
        ['آخر طلب', lastOrderFigure(stats?.last_order_at ?? null).text],
      ]
    : [
        ['المحلات', count(stats?.shops ?? 0)],
        ['حسابات الموظفين', count(stats?.staff ?? 0)],
        ['صفوف المنيو', count(stats?.catalog_rows ?? 0)],
        ['آخر طلب', lastOrderFigure(stats?.last_order_at ?? null).text],
      ]

  return (
    <div className="min-h-screen bg-[#fbfaf6] px-4 py-6 text-[#20352a] sm:py-8">
      <div className="mx-auto w-full max-w-6xl">
        <p className="text-[11px] tracking-wide text-[#8a9187]">منصة المنيو الرقمي</p>
        <img src="/platform-logo.webp" alt="Juice Menu" className="mb-4 mt-1.5 h-9 w-auto sm:h-10" />
        <header className="mb-5 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-bold sm:text-3xl">لوحة المنصة</h1>
            <p className="mt-1 text-sm text-[#687268]">
              {count(rows.length)} محل · {count(stats?.orders_today ?? 0)} طلب النهارده · {money(stats?.revenue_today ?? 0)}
            </p>
            <p className="mt-1 text-[11px] text-[#8a9187]">
              {live ? 'بيتحدّث لوحده مع كل طلب جديد' : 'التحديث التلقائي مش شغال'}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => void load()}
              aria-label="تحديث"
              className="flex h-10 w-10 items-center justify-center rounded-full border border-[#e5ded1] text-[#667367]"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => void signOutBarista().then(() => navigate('/login', { replace: true }))}
              aria-label="تسجيل الخروج"
              title="تسجيل الخروج"
              className="flex h-10 w-10 items-center justify-center rounded-full border border-[#e5ded1] text-[#667367]"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </header>

        {deleted && (
          <div className="mb-4 rounded-2xl border border-[#cfe3d8] bg-[#f1f7f3] px-4 py-3">
            <p className="text-sm font-bold text-[#20352a]">{deleted}</p>
            <button type="button" onClick={() => setDeleted(null)} className="mt-1 text-[11px] font-bold text-[#2f805e]">تمام</button>
          </div>
        )}

        {error && <p className="mb-4 rounded-xl bg-[#fdecec] px-4 py-3 text-sm text-[#9b2c2c]">{error}</p>}

        {/* today */}
        <section className="mb-4 rounded-3xl border border-[#e8e0d2] bg-white p-4 shadow-sm">
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <h2 className="font-display text-base font-bold">النهارده</h2>
            <span className="text-[11px] text-[#8a9187]">من نص الليل بتوقيت القاهرة</span>
          </div>
          <div className={`grid gap-2 text-center ${full ? 'grid-cols-3' : 'grid-cols-2'}`}>
            <div className="rounded-2xl bg-[#f5f0e4] px-2 py-3">
              <p className="text-[10px] text-[#687268]">طلبات النهارده</p>
              <p className="font-display text-xl">{count(stats?.orders_today ?? 0)}</p>
            </div>
            <div className="rounded-2xl bg-[#f5f0e4] px-2 py-3">
              <p className="text-[10px] text-[#687268]">إيراد النهارده</p>
              <p className="font-display text-base">{money(stats?.revenue_today ?? 0)}</p>
            </div>
            {full && (
              <div className="rounded-2xl bg-[#f5f0e4] px-2 py-3">
                <p className="text-[10px] text-[#687268]">متوسط الطلب (٣٠ يوم)</p>
                <p className="font-display text-base">{money(stats?.avg_order_30d ?? 0)}</p>
              </div>
            )}
          </div>
          {full && (
          <div className="mt-2 grid grid-cols-4 gap-2 text-center">
            {([
              ['جديد', stats?.status_today.new ?? 0],
              ['قيد التحضير', stats?.status_today.preparing ?? 0],
              ['جاهز', stats?.status_today.ready ?? 0],
              ['مكتمل', stats?.status_today.completed ?? 0],
            ] as [string, number][]).map(([label, value]) => (
              <div key={label} className="rounded-xl border border-[#eee8dd] px-1 py-2">
                <p className="text-[10px] text-[#687268]">{label}</p>
                <p className="font-display text-sm">{count(value)}</p>
              </div>
            ))}
          </div>
          )}
        </section>

        {/* last seven days */}
        {full && (
        <section className="mb-4 rounded-3xl border border-[#e8e0d2] bg-white p-4 shadow-sm">
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <h2 className="font-display text-base font-bold">آخر ٧ أيام</h2>
            <span className="text-[11px] text-[#687268]">
              {count(stats?.orders_7d ?? 0)} طلب · {money(stats?.revenue_7d ?? 0)}
            </span>
          </div>
          <div className="flex h-28 items-end justify-between gap-1.5">
            {daily.map((point) => (
              <div key={point.day} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1">
                <span className="text-[10px] text-[#687268]">{point.orders > 0 ? count(point.orders) : ''}</span>
                <div
                  className={`w-full rounded-t-lg ${point.orders > 0 ? 'bg-[#2f805e]' : 'bg-[#e8e0d2]'}`}
                  style={{ height: `${Math.max(6, Math.round((point.orders / maxOrders) * 84))}px` }}
                  title={`${point.day}: ${point.orders}`}
                />
                <span className="truncate text-[10px] text-[#8a9187]">{dayLabel(point.day)}</span>
              </div>
            ))}
          </div>
        </section>
        )}

        {/* all time */}
        <section className="mb-4 rounded-3xl border border-[#e8e0d2] bg-white p-4 shadow-sm">
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <h2 className="font-display text-base font-bold">المنصة كلها</h2>
            <span className="text-[11px] text-[#8a9187]">من أول يوم</span>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {allTimeTiles.map(([label, value]) => (
              <div key={label} className="rounded-2xl border border-[#eee8dd] px-2 py-2.5 text-center">
                <p className="text-[10px] text-[#687268]">{label}</p>
                <p className="font-display text-sm">{value}</p>
              </div>
            ))}
          </div>
          {full && (
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#687268]">
              <span>طلبات ٣٠ يوم: {count(stats?.orders_30d ?? 0)} · {money(stats?.revenue_30d ?? 0)}</span>
              <span>محلات جديدة في ٣٠ يوم: {count(stats?.shops_new_30d ?? 0)}</span>
              {stats?.top_shop_30d && (
                <span>أكتر محل طلبات في ٣٠ يوم: {stats.top_shop_30d.name_ar} ({count(stats.top_shop_30d.orders)})</span>
              )}
            </div>
          )}
        </section>

        {me && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#e8e0d2] bg-white px-4 py-3">
            <div className="min-w-0">
              <p className="text-[11px] text-[#687268]">حسابك انت</p>
              <p dir="ltr" className="truncate text-sm">{me}</p>
            </div>
            <button
              type="button"
              disabled={resetting === me}
              onClick={() => void newPassword(me)}
              className="rounded-full border border-[#e5ded1] px-3 py-1.5 text-[11px] font-bold text-[#2f805e] disabled:opacity-50"
            >
              كلمة مرور جديدة
            </button>
          </div>
        )}

        {reset && (
          <div className="mb-4 rounded-2xl border border-[#cfe3d8] bg-[#f1f7f3] px-4 py-3">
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

        <div className="mb-3 flex items-baseline justify-between gap-3">
          <h2 className="font-display text-lg font-bold">المحلات</h2>
          <span className="text-[11px] text-[#687268]">{count(rows.length)} محل</span>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {rows.map((row) => {
            const menuUrl = `${origin}/s/${row.shop_id}`
            const loginUrl = `${origin}/s/${row.shop_id}/barista/login`
            const state = subs[row.shop_id]
            const status: SubscriptionStatus = state?.status ?? 'active'
            const suspended = status === 'suspended'
            const grace = state?.grace_days ?? 0
            const phase = duePhase(state?.due_on ?? null, grace, cairoToday())
            const late = !suspended && (phase === 'due-today' || phase === 'grace' || phase === 'late')
            const open = Boolean(expanded[row.shop_id])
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
            return (
              <article key={row.shop_id} className="rounded-3xl border border-[#e8e0d2] bg-white p-4 shadow-sm">
                {/* who the shop is, and whether it is open */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <Link to={`/s/${row.shop_id}/barista`} className="block truncate font-display text-base font-bold hover:text-[#2f805e]">
                      {row.name_ar}
                    </Link>
                    <p dir="ltr" className="truncate text-[11px] text-[#8a9187]">{row.name_en} · {row.shop_id}</p>
                  </div>
                  {subsReady && (
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                        suspended ? 'bg-[#fdecec] text-[#9b2c2c]' : late ? 'bg-[#fdf5e7] text-[#8a5a13]' : 'bg-[#eef5f1] text-[#2f805e]'
                      }`}
                    >
                      {suspended ? 'موقوف' : late ? 'متأخر' : 'نشط'}
                    </span>
                  )}
                </div>

                {/* what he actually reads: when the last order was, and today's count */}
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <div className="rounded-2xl bg-[#f5f0e4] px-3 py-2">
                    <p className="text-[10px] text-[#687268]">آخر طلب</p>
                    <p className="mt-0.5 font-display text-sm font-bold text-[#20352a]">{lastOrder.text}</p>
                  </div>
                  <div className="rounded-2xl bg-[#f5f0e4] px-3 py-2">
                    <p className="text-[10px] text-[#687268]">طلبات النهارده</p>
                    <p className="mt-0.5 font-display text-lg font-bold text-[#20352a]">{count(row.orders_today)}</p>
                  </div>
                </div>
                {lastOrder.quiet && <p className="mt-1.5 text-[11px] font-bold text-[#9b6b1f]">{lastOrder.quiet}</p>}

                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => setExpanded((current) => ({ ...current, [row.shop_id]: !current[row.shop_id] }))}
                  className="mt-3 flex w-full items-center justify-between rounded-full border border-[#e5ded1] px-3 py-2 text-[12px] font-bold text-[#2f805e]"
                >
                  <span>{open ? 'إخفاء التفاصيل' : 'التفاصيل'}</span>
                  <ChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
                </button>

                <div className={open ? 'mt-3 space-y-3 border-t border-[#efe7d8] pt-3' : 'hidden'}>
                  <div className="flex items-start gap-3">
                    <div
                      ref={(element) => { qrRefs.current[row.shop_id] = element }}
                      className="shrink-0 rounded-2xl border border-[#e8e0d2] p-1.5"
                    >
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
                            onClick={() => void copy(row.owner_emails as string, `mail-${row.shop_id}`)}
                            className="rounded-lg border border-[#e5ded1] px-2 py-1.5 text-[11px] font-bold text-[#2f805e]"
                          >
                            {copied === `mail-${row.shop_id}` ? 'اتنسخ' : 'نسخ'}
                          </button>
                        )}
                      </div>
                      <p className="mt-2 text-[11px] text-[#687268]">
                        {count(row.staff_count)} حساب · {count(row.catalog_count)} صف سعر · {money(row.revenue_today)} النهارده
                      </p>
                    </div>
                  </div>

                  {subsReady && (
                    <div className={`rounded-2xl border px-3 py-2 ${suspended ? 'border-[#f3d9d9] bg-[#fdecec]' : 'border-[#d8e7de] bg-[#f1f7f3]'}`}>
                      <div className="flex items-center justify-between gap-2">
                        <span className={`text-[11px] font-bold ${suspended ? 'text-[#9b2c2c]' : 'text-[#2f805e]'}`}>
                          {suspended ? 'الاشتراك موقوف' : 'الاشتراك نشط'}
                        </span>
                        <button
                          type="button"
                          disabled={busySub === row.shop_id}
                          onClick={() => void toggleSubscription(row)}
                          className={`rounded-full border px-3 py-1.5 text-[11px] font-bold disabled:opacity-50 ${suspended ? 'border-[#2f805e] text-[#2f805e]' : 'border-[#e0a0a0] text-[#9b2c2c]'}`}
                        >
                          {busySub === row.shop_id ? 'بيتغيّر...' : suspended ? 'تفعيل الاشتراك' : 'إيقاف مؤقت'}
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
                        <p className={`mt-1 text-[10px] leading-relaxed ${late ? 'text-[#9b6b1f]' : 'text-[#687268]'}`}>
                          {dueLine}
                        </p>
                      )}
                      <button
                        type="button"
                        disabled={payBusy === row.shop_id}
                        onClick={() => void markPaid(row)}
                        className="mt-2 inline-flex min-h-9 w-full items-center justify-center gap-1.5 rounded-full bg-[#2f805e] px-3 text-[11px] font-bold text-white disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        {payBusy === row.shop_id ? 'بنسجّل الدفعة...' : 'تم الدفع'}
                      </button>
                      {payNotice[row.shop_id] && (
                        <p className="mt-1 text-[10px] font-bold text-[#2f805e]">
                          اتسجّلت · الاستحقاق الجاي {dayMonth(payNotice[row.shop_id])}
                        </p>
                      )}
                      <button
                        type="button"
                        onClick={() => void openHistory(row.shop_id)}
                        className="mt-1 text-[10px] font-bold text-[#687268] underline"
                      >
                        {historyFor === row.shop_id ? 'إخفاء السجل' : 'سجل الاشتراك'}
                      </button>
                      {historyFor === row.shop_id && (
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
                  )}

                  <ShopThemePanel
                    shopId={row.shop_id}
                    nameAr={row.name_ar}
                    theme={themes[row.shop_id] ?? null}
                    onSaved={(saved) => setThemes((current) => ({ ...current, [row.shop_id]: saved }))}
                  />

                  <div className="flex flex-wrap gap-2">
                    <Link
                      to={`/s/${row.shop_id}/barista`}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-[#2f805e] px-4 text-xs font-bold text-white"
                    >
                      <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                      فتح المحل
                    </Link>
                    <button
                      type="button"
                      onClick={() => void downloadQr(row)}
                      disabled={exporting === row.shop_id}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-[#e5ded1] px-3 text-[11px] font-bold text-[#2f805e] disabled:opacity-50"
                    >
                      <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
                      {exporting === row.shop_id ? 'بيتجهز...' : 'QR كـ PDF'}
                    </button>
                    <a href={menuUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-[#e5ded1] px-3 text-[11px] font-bold text-[#2f805e]">
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      المنيو
                    </a>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void copy(menuUrl, `link-${row.shop_id}`)}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-[#e5ded1] px-3 text-[11px] font-bold text-[#2f805e]"
                    >
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      {copied === `link-${row.shop_id}` ? 'اتنسخ' : 'نسخ رابط المنيو'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void share(menuUrl, row.name_ar, `share-${row.shop_id}`)}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-[#e5ded1] px-3 text-[11px] font-bold text-[#2f805e]"
                    >
                      <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                      إرسال المنيو
                    </button>
                    <button
                      type="button"
                      onClick={() => void copy(loginUrl, `login-${row.shop_id}`)}
                      className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-[#e5ded1] px-3 text-[11px] font-bold text-[#2f805e]"
                    >
                      <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                      {copied === `login-${row.shop_id}` ? 'اتنسخ' : 'رابط دخول صاحب المحل'}
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-2 border-t border-[#f0ece2] pt-3">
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
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(row)}
                      className="inline-flex items-center gap-1 rounded-full border border-[#f0c9c9] px-3 py-1.5 text-[11px] font-bold text-[#9b2c2c]"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      حذف المحل
                    </button>
                  </div>
                </div>
              </article>
            )
          })}
        </div>

        <div className="mt-6">
          <Link to="/shops/new" className="inline-block rounded-full bg-[#2f805e] px-5 py-2.5 text-sm font-bold text-white">
            إضافة محل جديد
          </Link>
        </div>
      </div>

      {deleteTarget && (
        <DeleteShopDialog
          shop={deleteTarget}
          onClose={() => setDeleteTarget(null)}
          onDeleted={(result) => {
            setDeleteTarget(null)
            setDeleted(
              `اتحذف «${result.name_ar}»: ${count(result.deleted_products)} منتج، ${count(result.deleted_categories)} فئة، ` +
              `${count(result.deleted_addons)} إضافة، ${count(result.deleted_staff)} حساب، ${count(result.deleted_orders)} طلب.`,
            )
            void load()
          }}
        />
      )}
    </div>
  )
}
