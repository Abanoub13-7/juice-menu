import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowUpLeft, LogOut, Plus, RefreshCw } from 'lucide-react'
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

// Latin digits everywhere on this page: the owner reads them off his shop screens,
// and an Arabic zero at hero size renders as a dot. Labels stay Arabic.
function money(value: number) {
  return `${Number(value).toLocaleString('en-US', { maximumFractionDigits: 2 })} ج.م`
}

function count(value: number) {
  return Number(value).toLocaleString('en-US')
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
  const time = new Date(iso).toLocaleTimeString('ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Cairo' })
  if (diff <= 0) return { text: `النهارده · ${time}`, quiet: null }
  if (diff === 1) return { text: `امبارح · ${time}`, quiet: null }
  return { text: `${day}`, quiet: diff >= 5 ? `بقاله ${count(diff)} أيام من غير طلب` : null }
}


/** Counts up to the figure once, then follows it. Reduced motion shows the number at once. */
function useCountUp(target: number, duration = 900) {
  const [shown, setShown] = useState(0)
  const from = useRef(0)
  useEffect(() => {
    const quiet = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (quiet) { from.current = target; setShown(target); return }
    const start = performance.now()
    const begin = from.current
    let frame = 0
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration)
      const eased = 1 - Math.pow(1 - t, 3)
      const value = begin + (target - begin) * eased
      setShown(value)
      if (t < 1) frame = requestAnimationFrame(tick)
      else from.current = target
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [target, duration])
  return shown
}

function Num({ value, format }: { value: number; format: (n: number) => string }) {
  const shown = useCountUp(Number(value) || 0)
  const decimals = Number.isInteger(Number(value)) ? 0 : 2
  const rounded = decimals ? Math.round(shown * 100) / 100 : Math.round(shown)
  return <span className="tabular-nums">{format(rounded)}</span>
}

const LIME = '#8ee035'
const ORANGE = '#ff9f1c'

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

  const daily = stats?.daily ?? []
  const maxOrders = Math.max(1, ...daily.map((point) => point.orders))
  const full = stats?.full ?? false
  const statusToday = stats?.status_today ?? { new: 0, preparing: 0, ready: 0, completed: 0 }
  const statusTotal = statusToday.new + statusToday.preparing + statusToday.ready + statusToday.completed
  const statusItems: [string, number, string][] = [
    ['جديد', statusToday.new, ORANGE],
    ['قيد التحضير', statusToday.preparing, '#ffd166'],
    ['جاهز', statusToday.ready, LIME],
    ['مكتمل', statusToday.completed, '#3f8f5a'],
  ]
  const allTimeTiles: [string, ReactNode][] = full
    ? [
        ['إجمالي الطلبات', <Num key="a" value={stats?.orders_all ?? 0} format={count} />],
        ['إجمالي الإيراد', <Num key="b" value={stats?.revenue_all ?? 0} format={money} />],
        ['المحلات', `${count(stats?.shops ?? 0)} · ${count(stats?.shops_active ?? 0)} نشط`],
        ['حسابات الموظفين', <Num key="c" value={stats?.staff ?? 0} format={count} />],
        ['صفوف المنيو', <Num key="d" value={stats?.catalog_rows ?? 0} format={count} />],
        ['الفئات', <Num key="e" value={stats?.categories ?? 0} format={count} />],
        ['الإضافات', <Num key="f" value={stats?.addons ?? 0} format={count} />],
        ['آخر طلب', lastOrderFigure(stats?.last_order_at ?? null).text],
      ]
    : [
        ['المحلات', <Num key="a" value={stats?.shops ?? 0} format={count} />],
        ['حسابات الموظفين', <Num key="b" value={stats?.staff ?? 0} format={count} />],
        ['صفوف المنيو', <Num key="c" value={stats?.catalog_rows ?? 0} format={count} />],
        ['آخر طلب', lastOrderFigure(stats?.last_order_at ?? null).text],
      ]

  const panel = 'rounded-[28px] border border-white/10 bg-white/[0.045] p-4 backdrop-blur'
  const chartH = 120
  const barW = 28

  return (
    <div dir="rtl" className="relative min-h-screen overflow-hidden bg-[#07170f] px-4 pb-10 pt-5 text-[#eef6ea]">
      <style>{`
        @keyframes pf-rise{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
        @keyframes pf-grow{from{transform:scaleY(0)}to{transform:scaleY(1)}}
        @keyframes pf-fill{from{transform:scaleX(0)}to{transform:scaleX(1)}}
        @keyframes pf-pulse{0%{box-shadow:0 0 0 0 rgba(142,224,53,.55)}100%{box-shadow:0 0 0 9px rgba(142,224,53,0)}}
        @keyframes pf-float{0%,100%{transform:translateY(0) rotate(-2deg)}50%{transform:translateY(-6px) rotate(2deg)}}
        .pf-rise{animation:pf-rise .6s cubic-bezier(.2,.8,.2,1) both}
        .pf-grow{transform-origin:bottom;animation:pf-grow .8s cubic-bezier(.2,.8,.2,1) both}
        .pf-fill{transform-origin:right;animation:pf-fill .9s cubic-bezier(.2,.8,.2,1) both}
        .pf-live{animation:pf-pulse 1.8s ease-out infinite}
        .pf-float{animation:pf-float 6s ease-in-out infinite}
        @media (prefers-reduced-motion:reduce){.pf-rise,.pf-grow,.pf-fill,.pf-live,.pf-float{animation:none}}
      `}</style>
      <div aria-hidden="true" className="pointer-events-none absolute -left-24 -top-24 h-72 w-72 rounded-full bg-[#8ee035]/15 blur-3xl" />
      <div aria-hidden="true" className="pointer-events-none absolute -right-28 top-72 h-72 w-72 rounded-full bg-[#ff9f1c]/10 blur-3xl" />

      <div className="relative mx-auto w-full max-w-3xl">
        <header className="pf-rise mb-5 flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <img src="/platform-logo.webp" alt="Juice Menu" className="pf-float h-14 w-14 shrink-0 drop-shadow-[0_6px_18px_rgba(142,224,53,.35)]" />
            <div className="min-w-0">
              <p className="text-[11px] font-bold tracking-wide text-[#8ee035]">منصة المنيو الرقمي</p>
              <h1 className="font-display text-2xl font-extrabold leading-tight">لوحة المنصة</h1>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button type="button" onClick={() => void load()} aria-label="تحديث" className="flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-white/5 text-[#cfe3d3] active:scale-95">
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => void signOutBarista().then(() => navigate('/login', { replace: true }))}
              aria-label="تسجيل الخروج"
              title="تسجيل الخروج"
              className="flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-white/5 text-[#cfe3d3] active:scale-95"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </header>

        {error && <p className="mb-4 rounded-2xl bg-[#3b1616] px-4 py-3 text-sm text-[#ffb4b4]">{error}</p>}

        <section className="pf-rise relative mb-4 overflow-hidden rounded-[32px] border border-[#8ee035]/25 bg-gradient-to-br from-[#12391f] via-[#0d2b18] to-[#0a2013] p-5" style={{ animationDelay: '60ms' }}>
          <div aria-hidden="true" className="absolute -left-10 -top-10 h-40 w-40 rounded-full border-[14px] border-[#ff9f1c]/20" />
          <div className="relative flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-[#cfe3d3]">النهارده</h2>
            <span className="flex items-center gap-1.5 rounded-full bg-black/25 px-2.5 py-1 text-[10px] text-[#cfe3d3]">
              <span className={`h-2 w-2 rounded-full ${live ? 'pf-live bg-[#8ee035]' : 'bg-[#6b7d70]'}`} aria-hidden="true" />
              {live ? 'بيتحدّث لوحده مع كل طلب جديد' : 'التحديث التلقائي مش شغال'}
            </span>
          </div>
          <div className="relative mt-4 flex items-end justify-between gap-4">
            <div>
              <p className="text-[11px] text-[#9fb8a8]">طلبات النهارده</p>
              <p className="font-display text-6xl font-extrabold leading-none text-white"><Num value={stats?.orders_today ?? 0} format={count} /></p>
            </div>
            <div className="shrink-0 rounded-2xl border border-[#ff9f1c]/30 bg-[#ff9f1c]/10 px-3 py-2 text-left">
              <p className="text-[11px] text-[#e9c79a]">إيراد النهارده</p>
              <p className="font-display text-2xl font-extrabold leading-tight" style={{ color: ORANGE }}><Num value={stats?.revenue_today ?? 0} format={money} /></p>
            </div>
          </div>
          <div className="relative mt-3 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[11px] text-[#9fb8a8]">
            <span>{count(rows.length)} محل · من 6 الصبح بتوقيت القاهرة</span>
            {full && (
              <span className="rounded-full bg-black/25 px-2 py-0.5">
                متوسط الطلب (30 يوم) <span className="font-bold text-[#cfe3d3]">{money(stats?.avg_order_30d ?? 0)}</span>
              </span>
            )}
          </div>
          {full && (
            <div className="relative mt-4">
              <div
                className={`relative flex w-full items-center overflow-hidden rounded-full ${statusTotal === 0 ? 'h-5 bg-white/[0.16]' : 'h-3 bg-white/10'}`}
                role="img"
                aria-label="حالة طلبات النهارده"
              >
                {statusTotal > 0
                  ? statusItems.map(([label, value, color]) => value > 0 && (
                      <div key={label} className="pf-fill h-full" style={{ width: `${(value / statusTotal) * 100}%`, background: color }} />
                    ))
                  : null}
                {statusTotal === 0 && (
                  <span className="absolute inset-x-0 text-center text-[10px] font-bold leading-none text-[#eef6ea]">لسه مفيش طلبات النهارده</span>
                )}
              </div>
              <div className="mt-3 grid grid-cols-4 gap-2 text-center">
                {statusItems.map(([label, value, color]) => (
                  <div key={label}>
                    <p className="font-display text-lg font-extrabold" style={{ color: value > 0 ? color : '#6b7d70' }}><Num value={value} format={count} /></p>
                    <p className="text-[10px] text-[#9fb8a8]">{label}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {full && (
          <section className={`${panel} pf-rise mb-4`} style={{ animationDelay: '120ms' }}>
            <div className="mb-4 flex items-baseline justify-between gap-3">
              <h2 className="font-display text-base font-bold">آخر 7 أيام</h2>
              <span className="text-[11px] text-[#9fb8a8]">
                {count(stats?.orders_7d ?? 0)} طلب · {money(stats?.revenue_7d ?? 0)}
              </span>
            </div>
            <div className="relative" style={{ height: chartH + 44 }}>
              {[0.25, 0.5, 0.75, 1].map((g) => (
                <div key={g} aria-hidden="true" className="absolute inset-x-0 border-t border-dashed border-white/10" style={{ top: 14 + chartH - chartH * g }} />
              ))}
              <div className="absolute inset-x-0 top-0 flex items-end justify-between gap-1.5" style={{ height: chartH + 44 }}>
                {daily.map((point, index) => {
                  const isToday = index === daily.length - 1
                  const h = point.orders > 0 ? Math.max(8, Math.round((point.orders / maxOrders) * chartH)) : 4
                  return (
                    <div key={point.day} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1" style={{ height: chartH + 44 }} title={`${point.day}: ${point.orders}`}>
                      <span className="text-[10px] font-bold text-[#cfe3d3]">{point.orders > 0 ? count(point.orders) : ''}</span>
                      <div
                        className="pf-grow w-full rounded-t-xl"
                        style={{
                          maxWidth: barW,
                          height: h,
                          animationDelay: `${index * 70}ms`,
                          background: point.orders === 0 ? 'rgba(255,255,255,.12)' : isToday ? `linear-gradient(${ORANGE},#ffcf7a)` : `linear-gradient(${LIME},#3f8f2a)`,
                        }}
                      />
                      <span className={`truncate text-[11px] ${isToday ? 'font-extrabold text-[#ffb347]' : 'font-bold text-[#dceadf]'}`}>{dayLabel(point.day)}</span>
                    </div>
                  )
                })}
              </div>
            </div>
          </section>
        )}

        <section className="pf-rise mb-4" style={{ animationDelay: '180ms' }}>
          <div className="mb-3 flex items-baseline justify-between gap-3 px-1">
            <h2 className="font-display text-base font-bold">المنصة كلها</h2>
            <span className="text-[11px] text-[#9fb8a8]">من أول يوم</span>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            {allTimeTiles.map(([label, value], index) => (
              <div key={label} className={`relative overflow-hidden rounded-2xl border border-white/10 bg-white/[0.05] px-3 py-3 ${index === 1 ? 'border-[#ff9f1c]/35 bg-[#ff9f1c]/10' : ''} ${index === 0 ? 'border-[#8ee035]/35 bg-[#8ee035]/10' : ''}`}>
                <p className="text-[10px] text-[#9fb8a8]">{label}</p>
                <p className="mt-1 font-display text-lg font-extrabold leading-tight">{value}</p>
              </div>
            ))}
          </div>
          {full && (
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 px-1 text-[11px] text-[#9fb8a8]">
              <span>طلبات 30 يوم: {count(stats?.orders_30d ?? 0)} · {money(stats?.revenue_30d ?? 0)}</span>
              <span>محلات جديدة في 30 يوم: {count(stats?.shops_new_30d ?? 0)}</span>
              {stats?.top_shop_30d && (
                <span>أكتر محل طلبات في 30 يوم: {stats.top_shop_30d.name_ar} ({count(stats.top_shop_30d.orders)})</span>
              )}
            </div>
          )}
        </section>

        {me && (
          <div className={`${panel} mb-4 flex flex-wrap items-center justify-between gap-2 !rounded-2xl !p-3.5`}>
            <div className="min-w-0">
              <p className="text-[11px] text-[#9fb8a8]">حسابك انت</p>
              <p dir="ltr" className="truncate text-sm">{me}</p>
            </div>
            <button
              type="button"
              disabled={resetting === me}
              onClick={() => void newPassword(me)}
              className="rounded-full border border-[#8ee035]/40 px-3 py-1.5 text-[11px] font-bold text-[#8ee035] disabled:opacity-50"
            >
              كلمة مرور جديدة
            </button>
          </div>
        )}

        {reset && (
          <div className="mb-4 rounded-2xl border border-[#8ee035]/30 bg-[#12391f] px-4 py-3">
            <p className="mb-1 text-xs font-bold">كلمة المرور الجديدة لـ {reset.email}</p>
            <div className="flex items-center gap-2">
              <code dir="ltr" className="min-w-0 flex-1 truncate rounded-lg border border-white/15 bg-black/30 px-2 py-1.5 text-xs">
                {reset.password}
              </code>
              <button type="button" onClick={() => void copy(reset.password, 'new-pass')} className="rounded-lg border border-[#8ee035]/40 px-2 py-1.5 text-[11px] font-bold text-[#8ee035]">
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

        <div className="mb-3 flex items-baseline justify-between gap-3 px-1">
          <h2 className="font-display text-lg font-bold">المحلات</h2>
          <span className="text-[11px] text-[#9fb8a8]">{count(rows.length)} محل</span>
        </div>

        <div className="space-y-2.5">
          {rows.map((row, index) => {
            const state = subs[row.shop_id]
            const suspended = (state?.status ?? 'active') === 'suspended'
            const logo = themes[row.shop_id]?.logo_url ?? null
            return (
              <Link
                key={row.shop_id}
                to={`/platform/shop/${row.shop_id}`}
                className="pf-rise flex min-h-[68px] items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.05] px-3.5 py-3 transition active:scale-[.99] active:bg-white/10"
                style={{ animationDelay: `${240 + index * 60}ms` }}
              >
                <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white">
                  {logo
                    ? <img src={logo} alt="" className="h-full w-full object-contain" />
                    : <span className="font-display text-sm text-[#5c6b60]">{row.name_ar.slice(0, 1)}</span>}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-display text-[15px] font-bold">{row.name_ar}</p>
                  <p dir="ltr" className="truncate text-right text-[11px] text-[#7f9a88]">{row.name_en}</p>
                </div>
                {subsReady && (
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${suspended ? 'bg-[#ff6b6b]' : 'bg-[#8ee035]'}`} aria-hidden="true" />
                )}
                <ArrowUpLeft className="h-4 w-4 shrink-0 text-[#7f9a88]" aria-hidden="true" />
              </Link>
            )
          })}
          {rows.length === 0 && <p className="px-4 py-6 text-center text-sm text-[#9fb8a8]">لسه مفيش محلات</p>}
        </div>

        <div className="mt-6">
          <Link to="/shops/new" className="inline-flex items-center gap-2 rounded-full px-5 py-3 text-sm font-extrabold text-[#07170f] active:scale-95" style={{ background: `linear-gradient(135deg,${LIME},${ORANGE})` }}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            إضافة محل جديد
          </Link>
        </div>
      </div>
    </div>
  )
}
