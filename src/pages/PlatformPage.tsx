import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { LogOut, RefreshCw } from 'lucide-react'
import { getBaristaSession, signOutBarista } from '../lib/baristaAuth'
import { amIPlatformAdmin } from '../lib/staff'
import {
  platformOverview,
  platformStats,
  resetAccountPassword,
  shopSubscriptionStates,
  shopThemeStates,
  subscribeToOrders,
  type PlatformShopRow,
  type PlatformStats,
  type ResetResult,
  type ShopSubscriptionState,
  type ShopThemeState,
} from '../lib/platform'
import { isSupabaseConfigured } from '../lib/supabase'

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

/** The last order the way he reads it: today, yesterday, or the date. */
function lastOrderFigure(iso: string | null): { text: string; quiet: string | null } {
  if (!iso) return { text: 'لسه مفيش طلبات', quiet: null }
  const day = cairoDayOf(iso)
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
  const diff = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / 86_400_000)
  const time = new Date(iso).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Cairo' })
  if (diff <= 0) return { text: `النهارده · ${time}`, quiet: null }
  if (diff === 1) return { text: `امبارح · ${time}`, quiet: null }
  return { text: `${day}`, quiet: diff >= 5 ? `بقاله ${count(diff)} أيام من غير طلب` : null }
}

function dayLabel(day: string) {
  return new Date(`${day}T00:00:00`).toLocaleDateString('ar-EG', { weekday: 'short' })
}

/**
 * /platform: the platform's own numbers, then a short list of the shops.
 * Each shop has its own page (/platform/shop/<id>) with its subscription, links, look and figures.
 */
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
  const [subs, setSubs] = useState<Record<string, ShopSubscriptionState>>({})
  const [subsReady, setSubsReady] = useState(false)
  const [themes, setThemes] = useState<Record<string, ShopThemeState>>({})
  const refreshRef = useRef<() => void>(() => {})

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
        // the theme feature is not installed yet: the list then shows the built-in look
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
      setError('مش قادر أنسخ، انسخ بإيدك')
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
      <div className="mx-auto w-full max-w-3xl">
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

        {error && <p className="mb-4 rounded-xl bg-[#fdecec] px-4 py-3 text-sm text-[#9b2c2c]">{error}</p>}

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

        <div className="overflow-hidden rounded-3xl border border-[#e8e0d2] bg-white shadow-sm">
          {rows.map((row, index) => {
            const state = subs[row.shop_id]
            const suspended = (state?.status ?? 'active') === 'suspended'
            const logo = themes[row.shop_id]?.logo_url ?? null
            return (
              <Link
                key={row.shop_id}
                to={`/platform/shop/${row.shop_id}`}
                className={`flex min-h-[64px] items-center gap-3 px-4 py-3 transition-colors hover:bg-[#f7f4ec] active:bg-[#f2eee2] ${index > 0 ? 'border-t border-[#f0ece2]' : ''}`}
              >
                <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#eee8dd] bg-[#fbfaf6]">
                  {logo
                    ? <img src={logo} alt="" className="h-full w-full object-contain" />
                    : <span className="font-display text-sm text-[#8a9187]">{row.name_ar.slice(0, 1)}</span>}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-display text-[15px] font-bold">{row.name_ar}</p>
                  <p dir="ltr" className="truncate text-[11px] text-[#8a9187]">{row.name_en}</p>
                </div>
                {subsReady && (
                  <span className={`h-2 w-2 shrink-0 rounded-full ${suspended ? 'bg-[#c0564f]' : 'bg-[#2f805e]'}`} aria-hidden="true" />
                )}
                <span className="shrink-0 text-[#b3b8ae]" aria-hidden="true">›</span>
              </Link>
            )
          })}
          {rows.length === 0 && (
            <p className="px-4 py-6 text-center text-sm text-[#687268]">لسه مفيش محلات</p>
          )}
        </div>

        <div className="mt-6">
          <Link to="/shops/new" className="inline-block rounded-full bg-[#2f805e] px-5 py-2.5 text-sm font-bold text-white">
            إضافة محل جديد
          </Link>
        </div>
      </div>
    </div>
  )
}
