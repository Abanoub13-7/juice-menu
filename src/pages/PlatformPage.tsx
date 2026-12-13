import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  Activity,
  ArrowUpLeft,
  BadgeCheck,
  CalendarClock,
  CheckCircle2,
  ClipboardCopy,
  LogOut,
  Plus,
  RefreshCw,
  ShieldCheck,
  Store,
  Table2,
  TriangleAlert,
} from 'lucide-react'
import ThemeToggle from '../components/ThemeToggle'
import SecurityPanel from '../components/SecurityPanel'
import { getBaristaSession, signOutBarista } from '../lib/baristaAuth'
import { amIPlatformAdmin } from '../lib/staff'
import { resetAccountPassword, subscribeToOrders, type ResetResult } from '../lib/platform'
import {
  healthIssues,
  lastActivity,
  platformBoard,
  shortDay,
  subscriptionLine,
  weekMarks,
  type BoardShop,
  type HealthIssue,
  type PlatformBoardData,
  type Tone,
} from '../lib/platformBoard'
import { isSupabaseConfigured } from '../lib/supabase'
import { CONSOLE_PAGE, ConsoleGlow, ConsoleStyle, Num, PANEL, count } from '../components/console'
import OfflineBanner from '../components/OfflineBanner'
import { loadAdminSnapshot, saveAdminSnapshot } from '../lib/adminCache'
import { looksOffline } from '../lib/adminQueue'
import { useOnlineRefresh } from '../hooks/useOnlineRefresh'
import TwoStepNotice from '../components/TwoStepNotice'
import { TwoStepError } from '../lib/security'

/**
 * /platform: the platform owner's home page, about the shops rather than about orders.
 *
 * One screen, in the order he reads it: how many shops there are, what each one is
 * doing with the platform this week, where its subscription stands, what needs fixing
 * on it, how many tables it runs, and what the security scan found. Every figure comes
 * from public.platform_board in one call, so nothing on the page is added up here.
 *
 * There is no revenue and no order total on this page on purpose: he owns the platform,
 * and what tells him how the platform is doing is the shops themselves.
 */

const CHIP: Record<Tone, string> = {
  lime: 'border-[#8ee035]/35 bg-[#8ee035]/12 text-[#b9ef7a]',
  orange: 'border-[#ff9f1c]/40 bg-[#ff9f1c]/12 text-[#ffd7a1]',
  red: 'border-[#ff6b6b]/40 bg-[#ff6b6b]/12 text-[#ffb4b4]',
  quiet: 'border-white/15 bg-white/5 text-white/60',
}

function Chip({ tone = 'quiet', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[10.5px] font-bold ${CHIP[tone]}`}>
      {children}
    </span>
  )
}

/** One titled block. Every section on the page wears the same head so the page reads as a list of jobs. */
function Section({
  icon,
  title,
  meta,
  delay = 0,
  children,
}: {
  icon: ReactNode
  title: string
  meta?: ReactNode
  delay?: number
  children: ReactNode
}) {
  return (
    <section className="pf-rise mb-4" style={{ animationDelay: `${delay}ms` }}>
      <div className="mb-2 flex items-center justify-between gap-3 px-1">
        <h2 className="flex min-w-0 items-center gap-2 font-display text-[15px] font-bold text-white">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/10 text-[#8ee035]">
            {icon}
          </span>
          <span className="truncate">{title}</span>
        </h2>
        {meta && <span className="shrink-0 text-[11px] text-white/45">{meta}</span>}
      </div>
      {children}
    </section>
  )
}

function Tile({
  label,
  value,
  hint,
  tone = 'quiet',
  delay = 0,
}: {
  label: string
  value: ReactNode
  hint: string
  tone?: Tone
  delay?: number
}) {
  const accent =
    tone === 'orange'
      ? 'border-[#ff9f1c]/35 bg-[#ff9f1c]/10'
      : tone === 'red'
        ? 'border-[#ff6b6b]/35 bg-[#ff6b6b]/10'
        : 'border-white/10 bg-white/[0.045]'
  return (
    <div className={`pf-rise rounded-2xl border p-3 ${accent}`} style={{ animationDelay: `${delay}ms` }}>
      <p className="text-[11px] leading-4 text-white/50">{label}</p>
      <p className="mt-1 font-display text-[26px] font-extrabold leading-none text-white">{value}</p>
      <p className="mt-1.5 text-[10.5px] leading-4 text-white/40">{hint}</p>
    </div>
  )
}

/** One shop's week: which days it actually used the platform, and when it was last on. */
function ShopCard({ shop, delay }: { shop: BoardShop; delay: number }) {
  const sub = subscriptionLine(shop)
  const marks = weekMarks(shop)
  const issues = healthIssues(shop)
  const high = issues.filter((issue) => issue.level === 'high')
  return (
    <Link
      to={`/platform/shop/${shop.id}`}
      className="pf-rise block rounded-[22px] border border-white/10 bg-white/[0.045] p-3.5 active:bg-white/[0.08]"
      style={{ animationDelay: `${delay}ms` }}
    >
      <div className="flex items-center gap-3">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white/10">
          {shop.logo_url ? (
            <img src={shop.logo_url} alt="" className="h-full w-full object-contain" />
          ) : (
            <Store className="h-5 w-5 text-white/40" aria-hidden="true" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate font-display text-[15px] font-bold text-white">{shop.name_ar}</p>
          <p className="truncate text-[11px] text-white/45">{sub.note ?? sub.text}</p>
        </div>
        <Chip tone={sub.tone}>{sub.text}</Chip>
        <ArrowUpLeft className="h-4 w-4 shrink-0 text-white/30" aria-hidden="true" />
      </div>

      <div className="mt-3 flex items-center justify-between gap-2 text-[10.5px] text-white/40">
        <span>
          آخر نشاط: <span className="font-bold text-white/80">{lastActivity(shop.last_order_at)}</span>
        </span>
        <span className="font-bold text-white/60">{shop.active_days_7d} من آخر ٧ أيام</span>
      </div>
      <div className="mt-1.5 flex items-center justify-between gap-1">
        {marks.map((mark) => (
          <div key={mark.day} className="flex flex-1 flex-col items-center gap-1">
            <span
              className={`h-2.5 w-2.5 rounded-full ${mark.active ? 'bg-[#8ee035]' : 'bg-white/15'} ${mark.today && mark.active ? 'pf-live' : ''}`}
              aria-hidden="true"
            />
            <span className={`text-[9px] leading-none ${mark.today ? 'font-extrabold text-[#8ee035]' : 'text-white/30'}`}>
              {shortDay(mark.day)}
            </span>
          </div>
        ))}
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2 border-t border-white/10 pt-2.5 text-center">
        <div>
          <p className="font-display text-[14px] font-extrabold text-white">{shop.tables}</p>
          <p className="text-[9.5px] text-white/40">طاولات</p>
        </div>
        <div>
          <p className="font-display text-[14px] font-extrabold text-white">{shop.open_tables}</p>
          <p className="text-[9.5px] text-white/40">مفتوحة دلوقتي</p>
        </div>
        <div>
          <p className="font-display text-[14px] font-extrabold text-white">{count(shop.menu_rows)}</p>
          <p className="text-[9.5px] text-white/40">صنف في المنيو</p>
        </div>
      </div>

      {high.length > 0 && (
        <p className="mt-2 flex items-center gap-1.5 text-[11px] text-[#ffb347]">
          <TriangleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {high[0].text}
          {high.length > 1 ? ` +${high.length - 1}` : ''}
        </p>
      )}
    </Link>
  )
}

export default function PlatformPage() {
  const navigate = useNavigate()
  const [loading, setLoading] = useState(true)
  const [allowed, setAllowed] = useState(false)
  const [board, setBoard] = useState<PlatformBoardData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const [live, setLive] = useState(false)
  const [me, setMe] = useState<string | null>(null)
  const [resetting, setResetting] = useState<string | null>(null)
  const [reset, setReset] = useState<ResetResult | null>(null)
  // True while the board on screen is the copy this account saved, not a live read.
  const [offline, setOffline] = useState(false)
  const [savedAt, setSavedAt] = useState<number | null>(null)
  const [userId, setUserId] = useState<string | null>(null)
  const refreshRef = useRef<() => void>(() => {})

  const load = useCallback(async () => {
    try {
      const fresh = await platformBoard()
      setBoard(fresh)
      setError(null)
      setOffline(false)
      setSavedAt(null)
      // The board this account last saw, kept on the phone for a launch with no
      // connection. Keyed by the platform account itself, so a shop account signing
      // in on the same phone can never read it.
      if (userId) saveAdminSnapshot('platform', 'platform', userId, fresh)
    } catch (err) {
      if (err instanceof TwoStepError) { setError(err.message); return }
      const saved = userId ? loadAdminSnapshot<PlatformBoardData>('platform', 'platform', userId) : null
      if (saved && looksOffline(err)) {
        setBoard(saved.data)
        setOffline(true)
        setSavedAt(saved.at)
        setError(null)
        return
      }
      setError('تعذر تحميل بيانات المحلات')
    }
  }, [userId])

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
      setMe(session.user?.email ?? null)
      setUserId(session.user?.id ?? null)
      const isAdmin = await amIPlatformAdmin().catch(() => null)
      if (cancelled) return
      // A phone with no connection cannot ask the database who this account is: the call
      // answers false rather than failing, so the network itself is the second signal. If
      // this account has already opened the console on this phone, the copy it left is the
      // answer - the page opens on that copy with its not-live line, instead of refusing
      // the platform owner at his own console because the question could not be asked. A
      // login with no copy of its own still gets the refusal, offline or not.
      const offlineNow = typeof navigator !== 'undefined' && navigator.onLine === false
      const held = session.user?.id ? loadAdminSnapshot('platform', 'platform', session.user.id) : null
      const allowedNow = isAdmin === true || ((isAdmin === null || offlineNow) && Boolean(held))
      setAllowed(allowedNow)
      if (allowedNow) await load()
      if (!cancelled) setLoading(false)
    }
    void check()
    return () => {
      cancelled = true
    }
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

  const shops = board?.shops ?? []
  const totals = board?.totals
  const subsNeedAttention = (totals?.subs_expired ?? 0) + (totals?.subs_suspended ?? 0) + (totals?.subs_pending ?? 0)
  const shopsNeedingWork = shops.filter((shop) => healthIssues(shop).some((issue) => issue.level === 'high')).length
  const lowIssues = shops.reduce<{ shop: BoardShop; issue: HealthIssue }[]>(
    (all, shop) => all.concat(healthIssues(shop).map((issue) => ({ shop, issue }))),
    [],
  )
  const healthyShops = shops.filter((shop) => healthIssues(shop).length === 0)

  return (
    <div dir="rtl" className={`${CONSOLE_PAGE} pf-console${offline ? ' pf-not-live' : ''}`}>
      <ConsoleStyle />
      <ConsoleGlow />

      <div className="relative mx-auto w-full max-w-3xl lg:max-w-5xl">
        <TwoStepNotice />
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
        <header className="pf-rise mb-4 flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <img src="/platform-logo.webp" alt="Juice Menu" className="h-12 w-12 shrink-0" />
            <div className="min-w-0">
              <p className="text-[10.5px] font-bold tracking-wide text-[#8ee035]">منصة المنيو الرقمي</p>
              <h1 className="font-display text-[21px] font-extrabold leading-tight text-white">لوحة المنصة</h1>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <ThemeToggle className="h-9 w-9" />
            <button
              type="button"
              onClick={() => void load()}
              aria-label="تحديث"
              className="pf-allow flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-white/5 text-[#cfe3d3] active:scale-95"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => void signOutBarista().then(() => navigate('/login', { replace: true }))}
              aria-label="تسجيل الخروج"
              className="flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-white/5 text-[#cfe3d3] active:scale-95"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </header>

        {error && <p className="mb-3 rounded-2xl bg-[#3b1616] px-4 py-3 text-sm text-[#ffb4b4]">{error}</p>}

        {/* 1. The shops, and what they are doing with the platform. */}
        <section
          className="pf-rise relative mb-3 overflow-hidden rounded-[26px] border border-[#8ee035]/25 bg-gradient-to-br from-[#12391f] via-[#0d2b18] to-[#0a2013] p-4"
          style={{ animationDelay: '40ms' }}
        >
          <div aria-hidden="true" className="absolute -left-8 -top-10 h-36 w-36 rounded-full border-[12px] border-[#ff9f1c]/20" />
          <div className="relative flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11.5px] text-[#9fb8a8]">محلات على المنصة</p>
              <p className="mt-1 font-display text-[46px] font-extrabold leading-none text-white">
                <Num value={totals?.shops ?? shops.length} format={count} />
              </p>
            </div>
            <span className="flex shrink-0 items-center gap-1.5 rounded-full bg-black/25 px-2.5 py-1 text-[10px] text-[#cfe3d3]">
              <span className={`h-2 w-2 rounded-full ${live ? 'pf-live bg-[#8ee035]' : 'bg-[#6b7d70]'}`} aria-hidden="true" />
              {live ? 'بيتحدّث لوحده' : 'التحديث التلقائي مش شغال'}
            </span>
          </div>
          <div className="relative mt-3.5 grid grid-cols-3 gap-2 text-center">
            {[
              { label: 'بيشتغلوا النهارده', value: totals?.shops_using_today ?? 0 },
              { label: 'اشتغلوا آخر ٧ أيام', value: totals?.shops_using_7d ?? 0 },
              { label: 'جداد آخر ٣٠ يوم', value: totals?.shops_new_30d ?? 0 },
            ].map((item) => (
              <div key={item.label} className="rounded-xl bg-black/25 px-1 py-2">
                <p className="font-display text-[16px] font-extrabold leading-none text-white">{count(item.value)}</p>
                <p className="mt-1 text-[9.5px] leading-3 text-[#9fb8a8]">{item.label}</p>
              </div>
            ))}
          </div>
        </section>

        {/* 2. Four things he may have to act on today. */}
        <div className="mb-4 grid grid-cols-2 gap-2.5">
          <Tile
            label="اشتراكات محتاجة متابعة"
            value={count(subsNeedAttention)}
            hint={
              subsNeedAttention === 0
                ? `كل الاشتراكات سليمة · ${count(totals?.subs_active ?? 0)} نشط`
                : `${count(totals?.subs_expired ?? 0)} منتهي · ${count(totals?.subs_suspended ?? 0)} موقوف · ${count(totals?.subs_pending ?? 0)} دفعة مستنية`
            }
            tone={subsNeedAttention > 0 ? 'orange' : 'quiet'}
            delay={80}
          />
          <Tile
            label="الطاولات"
            value={count(totals?.tables ?? 0)}
            hint={`${count(totals?.open_tables ?? 0)} مفتوحة دلوقتي · سعة ${count(totals?.table_capacity ?? 0)}`}
            delay={110}
          />
          <Tile
            label="تنبيهات أمان"
            value={count(totals?.alerts_unseen ?? 0)}
            hint={`${count(totals?.alerts_7d ?? 0)} في آخر ٧ أيام`}
            tone={(totals?.alerts_unseen ?? 0) > 0 ? 'orange' : 'quiet'}
            delay={140}
          />
          <Tile
            label="محلات محتاجة تظبيط"
            value={count(shopsNeedingWork)}
            hint={shopsNeedingWork === 0 ? 'مفيش حاجة مقلقلة' : 'فيها حاجة بتمنع الشغل'}
            tone={shopsNeedingWork > 0 ? 'orange' : 'quiet'}
            delay={170}
          />
        </div>

        {/* 3. Each shop and how much it uses the platform. */}
        <Section
          icon={<Activity className="h-4 w-4" aria-hidden="true" />}
          title="نشاط المحلات"
          meta={shops.length > 0 ? `${count(shops.length)} محل` : undefined}
          delay={200}
        >
          <div className="space-y-2.5">
            {shops.map((shop, index) => (
              <ShopCard key={shop.id} shop={shop} delay={220 + index * 50} />
            ))}
            {shops.length === 0 && (
              <p className={`${PANEL} text-center text-[13px] text-white/50`}>لسه مفيش محلات على المنصة</p>
            )}
          </div>
        </Section>

        {/* 4. Subscriptions, one line per shop. The block opens the subscriptions page. */}
        <Section
          icon={<CalendarClock className="h-4 w-4" aria-hidden="true" />}
          title="الاشتراكات"
          meta={<span className="font-bold text-[#8ee035]">كل الاشتراكات</span>}
          delay={260}
        >
          <Link to="/platform/subscriptions" className={`${PANEL} block !p-0 overflow-hidden active:bg-white/[0.08]`}>
            {shops.map((shop) => {
              const sub = subscriptionLine(shop)
              return (
                <div key={shop.id} className="flex items-center gap-2.5 border-b border-white/10 px-3.5 py-3 last:border-b-0">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13.5px] font-bold text-white">{shop.name_ar}</p>
                    <p className="truncate text-[11px] text-white/45">
                      {shop.plan_name_ar ? `${shop.plan_name_ar}${sub.note ? ` · ${sub.note}` : ''}` : sub.note ?? sub.text}
                    </p>
                  </div>
                  {shop.pending_payment_id !== null && <Chip tone="orange">دفعة مستنية</Chip>}
                  <Chip tone={sub.tone}>{sub.text}</Chip>
                </div>
              )
            })}
            {shops.length === 0 && <p className="px-3.5 py-4 text-center text-[12.5px] text-white/45">مفيش محلات</p>}
            <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-[11.5px] font-bold text-[#8ee035]">
              <span>الطلبات والباقات وحالة كل محل</span>
              <ArrowUpLeft className="h-3.5 w-3.5" aria-hidden="true" />
            </div>
          </Link>
        </Section>

        {/* 5. What needs fixing on each shop, and the security scan. */}
        <Section
          icon={<BadgeCheck className="h-4 w-4" aria-hidden="true" />}
          title="صحة المحلات"
          meta={lowIssues.length > 0 ? `${count(lowIssues.length)} ملاحظة` : 'كلها مظبوطة'}
          delay={300}
        >
          <div className="space-y-2.5">
            {shops.map((shop) => {
              const issues = healthIssues(shop)
              if (issues.length === 0) return null
              return (
                <div key={shop.id} className="rounded-[20px] border border-white/10 bg-white/[0.045] p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-[13.5px] font-bold text-white">{shop.name_ar}</p>
                    <Link to={`/platform/shop/${shop.id}`} className="shrink-0 text-[11px] font-bold text-[#8ee035]">
                      افتح المحل
                    </Link>
                  </div>
                  <ul className="mt-2 space-y-1.5">
                    {issues.map((issue) => (
                      <li key={issue.key} className="flex items-start gap-2 text-[12px] leading-5 text-white/70">
                        <span
                          className={`mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full ${issue.level === 'high' ? 'bg-[#ff9f1c]' : 'bg-white/30'}`}
                          aria-hidden="true"
                        />
                        <span>{issue.text}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )
            })}
            {healthyShops.length > 0 && (
              <p className="flex items-center gap-2 rounded-[20px] border border-[#8ee035]/25 bg-[#8ee035]/10 px-3.5 py-3 text-[12.5px] text-[#b9ef7a]">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                {count(healthyShops.length)} محل مفيش عليه أي ملاحظة: منيو وبيانات وطاولات وإشعارات تمام.
              </p>
            )}
          </div>
        </Section>

        {/* 6. Tables. */}
        <Section
          icon={<Table2 className="h-4 w-4" aria-hidden="true" />}
          title="الطاولات"
          meta={`${count(totals?.open_tables ?? 0)} مفتوحة الآن`}
          delay={340}
        >
          <div className={`${PANEL} !p-0 overflow-hidden`}>
            {shops.map((shop) => {
              const full = shop.tables >= shop.table_limit
              return (
                <div key={shop.id} className="flex items-center gap-2.5 border-b border-white/10 px-3.5 py-3 last:border-b-0">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13.5px] font-bold text-white">{shop.name_ar}</p>
                    <p className="text-[11px] text-white/45">
                      {count(shop.tables)} من {count(shop.table_limit)} طاولة
                      {shop.open_tables > 0 ? ` · ${count(shop.open_tables)} مفتوحة دلوقتي` : ' · مفيش طاولة مفتوحة'}
                    </p>
                  </div>
                  <Chip tone={full ? 'orange' : 'quiet'}>{full ? 'وصل للحد' : `${count(shop.table_limit - shop.tables)} فاضلة`}</Chip>
                </div>
              )
            })}
            {shops.length === 0 && <p className="px-3.5 py-4 text-center text-[12.5px] text-white/45">مفيش محلات</p>}
          </div>
        </Section>

        {/* 7. Security: what the scan found, then the switches. */}
        <Section
          icon={<ShieldCheck className="h-4 w-4" aria-hidden="true" />}
          title="الأمان"
          meta={undefined}
          delay={380}
        >
          <SecurityPanel />
        </Section>

        {/* 8. His own account. */}
        {me && (
          <section className={`${PANEL} mb-4 flex flex-wrap items-center justify-between gap-2 !rounded-2xl !p-3.5`}>
            <div className="min-w-0">
              <p className="text-[11px] text-white/45">حسابك انت</p>
              <p dir="ltr" className="truncate text-[13px] text-white/90">{me}</p>
            </div>
            <button
              type="button"
              disabled={resetting === me}
              onClick={() => void newPassword(me)}
              className="rounded-full border border-[#8ee035]/40 px-3 py-1.5 text-[11px] font-bold text-[#8ee035] disabled:opacity-50"
            >
              كلمة مرور جديدة
            </button>
          </section>
        )}

        {reset && (
          <div className="mb-4 rounded-2xl border border-[#8ee035]/30 bg-[#12391f] px-4 py-3">
            <p className="mb-1 text-xs font-bold text-white">كلمة المرور الجديدة لـ {reset.email}</p>
            <div className="flex items-center gap-2">
              <code dir="ltr" className="min-w-0 flex-1 truncate rounded-lg border border-white/15 bg-black/30 px-2 py-1.5 text-xs text-white/90">
                {reset.password}
              </code>
              <button
                type="button"
                onClick={() => void copy(reset.password, 'new-pass')}
                className="flex items-center gap-1 rounded-lg border border-[#8ee035]/40 px-2 py-1.5 text-[11px] font-bold text-[#8ee035]"
              >
                <ClipboardCopy className="h-3.5 w-3.5" aria-hidden="true" />
                {copied === 'new-pass' ? 'اتنسخ' : 'انسخ'}
              </button>
            </div>
            <p className="mt-2 text-[11px] text-white/50">{reset.password_notice}</p>
            {reset.sessions_warning && <p className="mt-1 text-[11px] text-[#ffb4b4]">{reset.sessions_warning}</p>}
            <button type="button" onClick={() => setReset(null)} className="mt-2 text-[11px] font-bold text-[#8ee035]">
              تمام، قفلتها
            </button>
          </div>
        )}

        <div className="mt-5 flex flex-wrap gap-2 pb-2">
          <Link
            to="/shops/new"
            className="inline-flex items-center gap-2 rounded-full px-5 py-3 text-sm font-extrabold text-[#07170f] active:scale-95"
            style={{ background: 'linear-gradient(135deg,#8ee035,#ff9f1c)' }}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            إضافة محل جديد
          </Link>
          <Link
            to="/platform/billing"
            className="inline-flex items-center gap-2 rounded-full border border-[#8ee035]/50 px-5 py-3 text-sm font-extrabold text-[#c8f08a] active:scale-95"
          >
            الباقات والدفع
          </Link>
        </div>
      </div>
    </div>
  )
}
