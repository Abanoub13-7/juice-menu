import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  CreditCard,
  History,
  Receipt,
  Sparkles,
  Store,
  Wallet,
} from 'lucide-react'
import ProofViewer, { type ProofToShow } from '../components/ProofViewer'
import { getBaristaSession } from '../lib/baristaAuth'
import { saveTrialDays, trialSettings } from '../lib/platformSubscriptions'
import { amIPlatformAdmin } from '../lib/staff'
import { confirmPayment, markShopPaid, rejectPayment, subscriptionProofUrl, PLAN_ACTION_LABEL } from '../lib/platform'
import {
  price,
  REQUEST_STATUS_LABEL,
  shopState,
  stamp,
  STATUS_LABEL,
  subscriptionsBoard,
  type DecidedRequest,
  type ShopStateKey,
  type SubPlan,
  type SubRequest,
  type SubShop,
  type SubscriptionsBoardData,
} from '../lib/platformSubscriptions'
import { isSupabaseConfigured } from '../lib/supabase'
import OfflineBanner from '../components/OfflineBanner'
import { loadAdminSnapshot, saveAdminSnapshot } from '../lib/adminCache'
import { looksOffline } from '../lib/adminQueue'
import { useOnlineRefresh } from '../hooks/useOnlineRefresh'
import { CONSOLE_PAGE, ConsoleFailedRead, ConsoleGlow, ConsoleSection, ConsoleStyle, Num, PANEL, count } from '../components/console'
import TwoStepNotice from '../components/TwoStepNotice'
import { dayMonth, type Tone } from '../lib/platformBoard'
import PlatformNav from '../components/PlatformNav'
import { TwoStepError } from '../lib/security'

/**
 * /platform/subscriptions: every shop's subscription in one place.
 *
 * Where each shop stands, the requests waiting on him with the transfer confirmation
 * that came with them, the requests already decided, the plans and what each one
 * includes, and the last changes of state per shop. All of it from one call
 * (public.platform_subscriptions_board), and all of it in the console's own language.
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


function Tile({ label, value, hint, tone = 'quiet' }: { label: string; value: number; hint: string; tone?: Tone }) {
  const accent =
    tone === 'orange'
      ? 'border-[#ff9f1c]/35 bg-[#ff9f1c]/10'
      : tone === 'red'
        ? 'border-[#ff6b6b]/35 bg-[#ff6b6b]/10'
        : 'border-white/10 bg-white/[0.045]'
  return (
    <div className={`rounded-2xl border p-3 ${accent}`}>
      <p className="text-[11px] leading-4 text-white/50">{label}</p>
      <p className="mt-1 font-display text-[26px] font-extrabold leading-none text-white">
        <Num value={value} format={count} />
      </p>
      <p className="mt-1.5 text-[10.5px] leading-4 text-white/40">{hint}</p>
    </div>
  )
}

const FILTERS: { key: ShopStateKey | 'all' | 'needs'; label: string }[] = [
  { key: 'all', label: 'الكل' },
  { key: 'needs', label: 'محتاج إجراء' },
  { key: 'due', label: 'قرب يستحق' },
  { key: 'late', label: 'متأخر' },
  { key: 'expired', label: 'منتهي' },
  { key: 'suspended', label: 'موقوف' },
  { key: 'active', label: 'نشط' },
]

/** One shop, with its own history folded inside it so a long list stays short. */
function ShopRow({ shop, windowDays, plans, onActivated }: { shop: SubShop; windowDays: number; plans: SubPlan[]; onActivated: () => void }) {
  const state = shopState(shop, windowDays)
  return (
    <details className="group border-b border-white/10 last:border-b-0">
      <summary className="flex cursor-pointer items-start gap-2.5 px-3.5 py-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white/10">
          {shop.logo_url ? (
            <img src={shop.logo_url} alt="" className="h-full w-full object-contain" />
          ) : (
            <Store className="h-4 w-4 text-white/40" aria-hidden="true" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13.5px] font-bold text-white">{shop.name_ar}</p>
          {/* The plan line wraps instead of truncating, and the chips get their own row,
              so a shop with a payment waiting still shows both in full at phone width. */}
          <p className="text-[11px] leading-4 text-white/45">
            {shop.plan_name_ar ?? 'من غير باقة متسجلة'} · {state.note}
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <Chip tone={state.tone}>{state.text}</Chip>
            {shop.pending_payment_id !== null && <Chip tone="orange">دفعة مستنية</Chip>}
          </div>
        </div>
        <ChevronDown className="mt-2.5 h-4 w-4 shrink-0 text-white/40 transition group-open:rotate-180" aria-hidden="true" />
      </summary>

      <div className="px-3.5 pb-3.5">
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-3 py-2.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-white/60">
            <span>
              آخر دفعة:{' '}
              <span className="font-bold text-white/85">
                {shop.last_paid_on ? `${dayMonth(shop.last_paid_on)} · ${price(shop.last_amount_egp)} ج.م` : 'مفيش دفعة متسجلة'}
              </span>
            </span>
            <span>
              الاستحقاق:{' '}
              <span className="font-bold text-white/85">
                {shop.due_on ? dayMonth(shop.due_on) : 'مش متحدد'}
              </span>
            </span>
            <span>
              أيام السماح: <span className="font-bold text-white/85">{count(shop.grace_days)}</span>
            </span>
          </div>
          {shop.pending_payment_id !== null && (
            <p className="mt-1.5 text-[11.5px] font-bold text-[#ffd7a1]">
              طلب مستني قرارك: {shop.pending_plan_name_ar ?? 'باقة'} · {price(shop.pending_amount_egp)} ج.م
              {shop.pending_requested_at ? ` · اتبعت ${stamp(shop.pending_requested_at)}` : ''}
            </p>
          )}
          {shop.note && <p className="mt-1.5 text-[11.5px] text-white/60">ملاحظتك: {shop.note}</p>}
        </div>

        {/* He takes the money outside the platform - a transfer or cash - and this is how
            that becomes a subscription: the period starts on the day he presses it, and the
            expiry is the plan's months from that day. The database does the dates and
            records who did it; this only picks the plan. */}
        <ActivateControl shop={shop} plans={plans} onActivated={onActivated} />

        <p className="mt-3 mb-1.5 flex items-center gap-1.5 px-0.5 text-[11px] font-bold text-white/45">
          <History className="h-3.5 w-3.5" aria-hidden="true" />
          اللي اتغير على الاشتراك
        </p>
        {shop.events.length === 0 ? (
          <p className="px-0.5 text-[11.5px] text-white/45">مفيش أي تغيير متسجل على اشتراك المحل ده.</p>
        ) : (
          <ul className="space-y-2">
            {shop.events.map((event, index) => (
              <li key={`${event.changed_at}-${index}`} className="flex items-start gap-2">
                <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-[#8ee035]/70" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-[12px] font-bold text-white/90">
                    {STATUS_LABEL[event.status]}
                    {event.previous_status ? (
                      <span className="font-normal text-white/45"> · كان {STATUS_LABEL[event.previous_status]}</span>
                    ) : null}
                    {event.kind ? <span className="font-normal text-white/45"> · {PLAN_ACTION_LABEL[event.kind]}</span> : null}
                  </p>
                  <p className="text-[10.5px] text-white/40">
                    {stamp(event.changed_at)}
                    {event.amount_egp !== null ? ` · ${price(event.amount_egp)} ج.م` : ''}
                    {event.due_on ? ` · استحقاق ${dayMonth(event.due_on)}` : ''}
                    {event.changed_by_email ? ` · ${event.changed_by_email}` : ''}
                  </p>
                  {event.note && <p className="text-[11px] text-white/50">{event.note}</p>}
                </div>
              </li>
            ))}
          </ul>
        )}

        <Link
          to={`/platform/shop/${shop.id}`}
          className="mt-3 inline-flex items-center gap-1 text-[11.5px] font-bold text-[#8ee035]"
        >
          افتح صفحة المحل
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>
    </details>
  )
}

/** What this screen saves: the board it drew, and the trial length it last read.
 *
 * The trial length is a separate server setting rather than part of the board, so it used
 * to be left out of the copy - and an offline open showed an empty box with a dash over it,
 * which reads as "no value set" instead of "the last number I knew". */
type SubscriptionsCopy = { board: SubscriptionsBoardData; trialDays: number | null }

export default function PlatformSubscriptionsPage() {
  const navigate = useNavigate()
  const [loading, setLoading] = useState(true)
  const [allowed, setAllowed] = useState(false)
  const [board, setBoard] = useState<SubscriptionsBoardData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [filter, setFilter] = useState<ShopStateKey | 'all' | 'needs'>('all')
  // True while the board on screen is the copy this account saved, not a live read.
  const [offline, setOffline] = useState(false)
  const [savedAt, setSavedAt] = useState<number | null>(null)
  const [userId, setUserId] = useState<string | null>(null)
  const [proof, setProof] = useState<ProofToShow | null>(null)
  // The trial length he edits here. It is a server setting, so it survives deploys and
  // every new shop starts on it; saving it also moves the shops that are on a trial now.
  const [trialDays, setTrialDays] = useState<string>('')
  // The last trial length this phone read, so the copy can carry it.
  const trialRef = useRef<number | null>(null)
  const [trialSaving, setTrialSaving] = useState(false)
  const [trialError, setTrialError] = useState<string | null>(null)

  const load = useCallback(async () => {
    // The trial length is read first, so the copy saved below carries it: a board saved
    // before the number was known left an offline open with an empty box.
    try {
      const days = await trialSettings()
      trialRef.current = days
      setTrialDays(String(days))
    } catch {
      // the field keeps whatever it had; the board below says what failed
    }
    try {
      const fresh = await subscriptionsBoard()
      setBoard(fresh)
      setError(null)
      setOffline(false)
      setSavedAt(null)
      if (userId) saveAdminSnapshot<SubscriptionsCopy>('platform-subscriptions', 'platform', userId, { board: fresh, trialDays: trialRef.current })
    } catch (failure) {
      const saved = userId
        ? loadAdminSnapshot<SubscriptionsCopy | SubscriptionsBoardData>('platform-subscriptions', 'platform', userId)
        : null
      if (saved && looksOffline(failure)) {
        // A copy saved before this change holds the bare board; both shapes open.
        const held = saved.data as Partial<SubscriptionsCopy>
        const copyBoard = (held && 'board' in held ? held.board : (saved.data as SubscriptionsBoardData)) ?? null
        setBoard(copyBoard)
        if (held && typeof held.trialDays === 'number') setTrialDays(String(held.trialDays))
        setOffline(true)
        setSavedAt(saved.at)
        setError(null)
      } else {
        setError('تعذر تحميل بيانات الاشتراكات')
      }
    }
  }, [userId])

  // A dropped connection refreshes itself the moment it is back.
  useOnlineRefresh(() => { void load() })

  async function saveTrial() {
    setTrialError(null)
    const typed = trialDays.trim()
    const days = Number(typed)
    if (!/^\d+$/.test(typed) || !Number.isFinite(days) || days < 1 || days > 365) {
      return setTrialError('اكتب عدد أيام صحيح من 1 لـ 365')
    }
    setTrialSaving(true)
    try {
      const saved = await saveTrialDays(days)
      trialRef.current = saved.trial_days
      setTrialDays(String(saved.trial_days))
      setNotice(
        saved.trials_moved > 0
          ? `مدة التجربة بقت ${saved.trial_days} يوم · ${saved.trials_moved} محل كان في التجربة اتحسب له من النهارده`
          : `مدة التجربة بقت ${saved.trial_days} يوم`,
      )
      await load()
    } catch (err) {
      setTrialError(err instanceof TwoStepError ? err.message : 'تعذر حفظ مدة التجربة')
    } finally {
      setTrialSaving(false)
    }
  }

  useEffect(() => {
    let cancelled = false
    async function check() {
      if (!isSupabaseConfigured) {
        setError('قاعدة البيانات مش متوصّلة حاليًا')
        setLoading(false)
        return
      }
      const session = await getBaristaSession()
      setUserId(session?.user?.id ?? null)
      if (!session) {
        navigate('/login', { replace: true })
        return
      }
      const admin = await amIPlatformAdmin().catch(() => false)
      if (cancelled) return
      // Same rule as the platform board: with the network down, a login that has this
      // screen's copy saved opens on it; a login with no copy is still refused.
      const offlineNow = typeof navigator !== 'undefined' && navigator.onLine === false
      const held = session?.user?.id ? loadAdminSnapshot('platform-subscriptions', 'platform', session.user.id) : null
      const allowedNow = admin || (offlineNow && Boolean(held))
      setAllowed(allowedNow)
      if (allowedNow) await load()
      if (!cancelled) setLoading(false)
    }
    void check()
    return () => {
      cancelled = true
    }
  }, [load, navigate])

  const windowDays = board?.renewal_window_days ?? 14
  const shops = board?.shops ?? []

  const withState = useMemo(
    () => shops.map((shop) => ({ shop, state: shopState(shop, windowDays) })),
    [shops, windowDays],
  )

  const counts = useMemo(() => {
    const tally: Record<string, number> = { all: withState.length, needs: 0, active: 0, due: 0, late: 0, expired: 0, suspended: 0 }
    for (const item of withState) {
      tally[item.state.key] = (tally[item.state.key] ?? 0) + 1
      if (item.state.needsOwner) tally.needs += 1
    }
    return tally
  }, [withState])

  const shown = withState.filter((item) => {
    if (filter === 'all') return true
    if (filter === 'needs') return item.state.needsOwner
    return item.state.key === filter
  })

  async function openProof(path: string) {
    try {
      const url = await subscriptionProofUrl(path)
      if (url) setProof({ url, pdf: path.toLowerCase().endsWith('.pdf') })
    } catch {
      setError('تعذر فتح إثبات التحويل')
    }
  }

  async function confirm(request: SubRequest) {
    setBusy(`pay-${request.payment_id}`)
    setError(null)
    setNotice(null)
    try {
      const result = await confirmPayment(request.payment_id)
      setNotice(
        `اتأكدت دفعة ${request.shop_name} · ${request.plan_name_ar ?? 'باقة'} · ${price(result.amount_egp)} ج.م · الاستحقاق الجاي ${dayMonth(result.due_on)}`,
      )
      await load()
    } catch {
      setError('تعذر تأكيد الدفعة')
    } finally {
      setBusy(null)
    }
  }

  async function reject(request: SubRequest) {
    const reason = window.prompt('سبب الرفض (اختياري)') ?? ''
    setBusy(`pay-${request.payment_id}`)
    setError(null)
    setNotice(null)
    try {
      await rejectPayment(request.payment_id, reason || null)
      setNotice(`طلب ${request.shop_name} اترفض.`)
      await load()
    } catch {
      setError('تعذر رفض الطلب')
    } finally {
      setBusy(null)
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

  const totals = board?.totals
  const requests = board?.requests ?? []
  const decided = board?.decided ?? []
  const plans = board?.plans ?? []
  // A failed read paints no numbers at all: a card reading 0 is a claim, and this page
  // never made the read that would support it.
  const loaded = Boolean(board)

  // A read that failed is the whole page: no numbers, no chips, no empty list, no editable
  // field with a save beside it. Each of those would be a claim about data we do not have.
  if (!loaded && error) {
    return (
      <div dir="rtl" className={`${CONSOLE_PAGE} pf-console${offline ? ' pf-not-live' : ''}`}>
        <ConsoleStyle />
        <ConsoleGlow />
        <PlatformNav />
        <div className="relative z-10 mx-auto w-full max-w-3xl lg:max-w-5xl xl:max-w-6xl pt-4">
          <TwoStepNotice />
          <ConsoleFailedRead
            message={error.includes('two_step')
              ? 'لوحة المنصة محتاجة التحقق بخطوتين. فعّلها من حسابي وبعدها ارجع هنا.'
              : 'تعذر تحميل بيانات الاشتراكات دلوقتي.'}
            onRetry={() => void load()}
          />
        </div>
      </div>
    )
  }

  return (
    <div dir="rtl" className={`${CONSOLE_PAGE} pf-console${offline ? ' pf-not-live' : ''}`}>
      <ConsoleStyle />
      <ConsoleGlow />
      <PlatformNav />
      <TwoStepNotice />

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
        <header className="pf-rise mb-4">
          <h1 className="font-display text-[23px] font-extrabold leading-tight text-white">الاشتراكات</h1>
          <p className="mt-1 max-w-[46ch] text-[12.5px] leading-6 text-white/50">
            كل محل ووين واقف في اشتراكه، والطلبات المستنية قرارك، والباقات وشروطها، واللي اتغير على كل محل.
          </p>
        </header>

        {/* Never the raw failure: a person reads one sentence, not a code. */}
        {error && (
          <p className="mb-3 rounded-2xl border border-[#ff6b6b]/35 bg-[#ff6b6b]/10 px-3.5 py-2.5 text-[12.5px] font-bold text-[#ffb4b4]">
            {error.includes('two_step') ? 'لوحة المنصة محتاجة التحقق بخطوتين. فعّلها من حسابي وبعدها ارجع هنا.' : 'تعذر تحميل بيانات الاشتراكات دلوقتي. جرّب تحديث الصفحة.'}
          </p>
        )}
        {notice && (
          <p className="mb-3 rounded-2xl border border-[#8ee035]/35 bg-[#8ee035]/10 px-3.5 py-2.5 text-[12.5px] font-bold text-[#c8f08a]">{notice}</p>
        )}

        {/* The four numbers he opens the page for - and none of them when the read failed,
            because a card reading 0 is a claim this page never checked. */}
        <div className="pf-rise mb-4 grid max-w-2xl grid-cols-2 gap-2.5 sm:grid-cols-4" style={{ animationDelay: '40ms' }}>
          <Tile
            label="محلات نشطة"
            value={totals?.active ?? 0}
            hint={`من ${count(totals?.shops ?? 0)} محل · ${count(totals?.no_due ?? 0)} من غير تاريخ استحقاق`}
            tone="lime"
          />
          <Tile
            label="قربت تستحق"
            value={totals?.due_soon ?? 0}
            hint={`في خلال ${count(windowDays)} يوم من النهارده`}
            tone={(totals?.due_soon ?? 0) > 0 ? 'orange' : 'quiet'}
          />
          <Tile
            label="محتاجة متابعة"
            value={(totals?.late ?? 0) + (totals?.expired ?? 0) + (totals?.suspended ?? 0)}
            hint={`${count(totals?.late ?? 0)} متأخر · ${count(totals?.expired ?? 0)} منتهي · ${count(totals?.suspended ?? 0)} موقوف`}
            tone={(totals?.needs_owner ?? 0) > 0 ? 'orange' : 'quiet'}
          />
          <Tile
            label="طلبات مستنية"
            value={totals?.requests_pending ?? 0}
            hint={requests.length > 0 ? 'مستنية قرارك تحت' : 'مفيش حاجة مستنية منك'}
            tone={(totals?.requests_pending ?? 0) > 0 ? 'orange' : 'quiet'}
          />
        </div>

        {/* The trial length: one number he owns, saved on the server. */}
        <ConsoleSection
          icon={<Sparkles className="h-4 w-4" aria-hidden="true" />}
          title="مدة التجربة"
          meta={trialDays ? `${count(Number(trialDays))} يوم` : 'مش متحددة'}
        >
          <div className="flex max-w-md flex-wrap items-end gap-2">
            <label className="flex w-[140px] flex-col gap-1">
              <span className="text-[11.5px] font-bold text-white/50">عدد أيام التجربة للمحل الجديد</span>
              <input
                value={trialDays}
                onChange={(event) => setTrialDays(event.target.value)}
                inputMode="numeric"
                dir="ltr"
                className="h-11 rounded-xl border border-line bg-white px-3 text-base font-bold text-ink outline-none focus:border-brand"
              />
            </label>
            <button
              type="button"
              onClick={() => void saveTrial()}
              disabled={trialSaving}
              className={`inline-flex min-h-11 items-center justify-center rounded-xl px-4 text-[13px] font-extrabold disabled:opacity-50 ${
                requests.length > 0
                  ? 'border border-white/20 text-white/80'
                  : 'bg-[#8ee035] text-[#07170f]'
              }`}
            >
              {trialSaving ? 'بيحفظ...' : 'احفظ'}
            </button>
          </div>
          <p className="mt-2 text-[11.5px] leading-6 text-muted-45">
            المحل الجديد بيبدأ بالتجربة دي، والمحلات اللي في التجربة دلوقتي بتتحسب لها من النهارده لما تحفظ.
            المحل اللي دفع مش بيتغير، والتجربة اللي خلصت مش بترجع.
          </p>
          {trialError && <p className="mt-2 text-[12px] font-bold text-clay-500">{trialError}</p>}
        </ConsoleSection>

        {/* The shops, filtered by where they stand. */}
        <ConsoleSection
          icon={<Store className="h-4 w-4" aria-hidden="true" />}
          title="حالة كل محل"
          meta={`${count(shown.length)} من ${count(shops.length)}`}
          delay={90}
        >
          <div className="mb-2 -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
            {FILTERS.map((item) => {
              const active = filter === item.key
              const value = counts[item.key] ?? 0
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setFilter(item.key)}
                  className={`shrink-0 rounded-full border px-3 py-1.5 text-[11.5px] font-bold active:scale-95 ${
                    active ? 'border-[#8ee035] bg-[#8ee035] text-[#07170f]' : 'border-white/15 bg-white/5 text-white/60'
                  }`}
                >
                  {item.label} · {count(value)}
                </button>
              )
            })}
          </div>

          <div className={`${PANEL} !rounded-[20px] !p-0 overflow-hidden`}>
            {shown.map((item) => (
              <ShopRow key={item.shop.id} shop={item.shop} windowDays={windowDays} plans={plans} onActivated={() => void load()} />
            ))}
            {shown.length === 0 && (
              <p className="px-3.5 py-5 text-center text-[12.5px] text-white/45">
                {shops.length === 0 ? 'لسه مفيش محلات على المنصة' : 'مفيش محل في الحالة دي'}
              </p>
            )}
          </div>
        </ConsoleSection>

        {/* What is waiting on him, with the transfer confirmation that came with it. */}
        <ConsoleSection
          icon={<Wallet className="h-4 w-4" aria-hidden="true" />}
          title="طلبات مستنية قرارك"
          meta={requests.length > 0 ? `${count(requests.length)} طلب` : undefined}
          delay={140}
        >
          {requests.length === 0 ? (
            <p className={`${PANEL} !rounded-[20px] text-[12px] leading-6 text-white/50`}>
              مفيش طلبات مستنية. أول ما محل يبعت طلب تجديد أو تغيير باقة، هيظهر هنا بصوره التحويل وكل تفاصيله.
            </p>
          ) : (
            <div className="space-y-2.5">
              {requests.map((request) => (
                <div key={request.payment_id} className="rounded-[20px] border border-[#ff9f1c]/30 bg-[#ff9f1c]/10 p-3.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-[14px] font-bold text-white">{request.shop_name}</p>
                      <p className="text-[11.5px] text-white/60">
                        {request.kind ? `${PLAN_ACTION_LABEL[request.kind]} · ` : ''}
                        {request.plan_name_ar ?? 'باقة'}
                        {request.months ? ` · ${count(request.months)} شهر` : ''}
                      </p>
                    </div>
                    <p className="shrink-0 font-display text-[17px] font-extrabold text-white">{price(request.amount_egp)} <span className="text-[11px] font-bold text-white/50">ج.م</span></p>
                  </div>

                  <div className="mt-2 space-y-0.5 text-[11px] leading-5 text-white/50">
                    <p>اتبعت {stamp(request.requested_at)}{request.requested_by_email ? ` · ${request.requested_by_email}` : ''}</p>
                    {request.method && <p>طريقة الدفع: {request.method}{request.reference ? ` · رقم العملية ${request.reference}` : ''}</p>}
                    {request.period_end && (
                      <p>
                        المدة: من {dayMonth(request.period_start ?? request.requested_at.slice(0, 10))} لحد {dayMonth(request.period_end)}
                        {request.carried_days ? ` · ${count(request.carried_days)} يوم مرحّلين` : ''}
                      </p>
                    )}
                    {request.note && <p>ملاحظة المحل: {request.note}</p>}
                  </div>

                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {request.proof_path ? (
                      <button
                        type="button"
                        onClick={() => void openProof(request.proof_path as string)}
                        className="inline-flex items-center gap-1.5 rounded-full border border-white/20 px-3 py-1.5 text-[11px] font-bold text-white/80 active:scale-95"
                      >
                        <Receipt className="h-3.5 w-3.5" aria-hidden="true" />
                        شوف إثبات التحويل
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 px-3 py-1.5 text-[11px] text-white/40">
                        <Receipt className="h-3.5 w-3.5" aria-hidden="true" />
                        مفيش إثبات تحويل مرفوع
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={busy === `pay-${request.payment_id}`}
                      onClick={() => void confirm(request)}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#8ee035] px-3 py-1.5 text-[11px] font-extrabold text-[#07170f] disabled:opacity-40"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      تأكيد الدفعة
                    </button>
                    {/* One primary on the row; refusing is real but quiet, and it asks first. */}
                    <button
                      type="button"
                      disabled={busy === `pay-${request.payment_id}`}
                      onClick={() => {
                        if (window.confirm(`ترفض طلب ${request.shop_name}؟ المحل هيفضل على حالته الحالية.`)) void reject(request)
                      }}
                      className="ms-auto text-[11px] font-bold text-[#ffb4b4]/80 underline disabled:opacity-40"
                    >
                      ارفض الطلب
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </ConsoleSection>

        {/* What was decided, so the list does not disappear without a trace. */}
        <ConsoleSection
          icon={<ClipboardList className="h-4 w-4" aria-hidden="true" />}
          title="آخر الطلبات اللي اتحسمت"
          meta={decided.length > 0 ? `${count(decided.length)}` : undefined}
          delay={190}
        >
          <div className={`${PANEL} !rounded-[20px] !p-0 overflow-hidden`}>
            {decided.length === 0 && (
              <p className="px-3.5 py-4 text-center text-[12px] text-white/45">مفيش طلبات اتحسمت لحد دلوقتي</p>
            )}
            {decided.map((request) => (
              <DecidedRow key={request.payment_id} request={request} />
            ))}
          </div>
        </ConsoleSection>

        {/* The plans themselves. Editing them stays on the billing page. */}
        <ConsoleSection
          icon={<CalendarClock className="h-4 w-4" aria-hidden="true" />}
          title="الباقات وشروطها"
          meta={<Link to="/platform/billing" className="text-[#8ee035]">تعديل الباقات</Link>}
          delay={240}
        >
          <div className="space-y-2.5">
            {plans.length === 0 && (
              <p className={`${PANEL} !rounded-[20px] text-center text-[12px] text-white/45`}>مفيش باقات متسجلة</p>
            )}
            {plans.map((plan) => (
              <PlanCard key={plan.code} plan={plan} />
            ))}
          </div>
        </ConsoleSection>

        <div className="mb-2 mt-5 flex flex-wrap gap-2">
          <Link
            to="/platform/billing"
            className="inline-flex items-center gap-2 rounded-full border border-[#8ee035]/50 px-5 py-3 text-sm font-extrabold text-[#c8f08a] active:scale-95"
          >
            <CreditCard className="h-4 w-4" aria-hidden="true" />
            الباقات وأرقام الدفع
          </Link>
          <Link
            to="/platform"
            className="inline-flex items-center gap-2 rounded-full border border-white/15 px-5 py-3 text-sm font-bold text-white/70 active:scale-95"
          >
            رجوع للوحة
          </Link>
        </div>
      </div>

      <ProofViewer open={proof} onClose={() => setProof(null)} />
    </div>
  )
}

function DecidedRow({ request }: { request: DecidedRequest }) {
  const tone: Tone = request.status === 'confirmed' ? 'lime' : request.status === 'rejected' ? 'red' : 'quiet'
  return (
    <div className="flex items-center gap-2.5 border-b border-white/10 px-3.5 py-2.5 last:border-b-0">
      <div className="min-w-0 flex-1">
        <p className="truncate text-[12.5px] font-bold text-white">{request.shop_name}</p>
        <p className="truncate text-[10.5px] text-white/40">
          {request.plan_name_ar ?? 'باقة'}
          {request.kind ? ` · ${PLAN_ACTION_LABEL[request.kind]}` : ''}
          {request.amount_egp !== null ? ` · ${price(request.amount_egp)} ج.م` : ''}
          {` · ${stamp(request.decided_at ?? request.requested_at)}`}
        </p>
      </div>
      <Chip tone={tone}>{REQUEST_STATUS_LABEL[request.status]}</Chip>
    </div>
  )
}

function ActivateControl({ shop, plans, onActivated }: { shop: SubShop; plans: SubPlan[]; onActivated: () => void }) {
  const active = plans.filter((plan) => plan.is_active !== false)
  const [code, setCode] = useState(shop.plan_code ?? active[0]?.code ?? '')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  async function activate() {
    if (busy || !code) return
    setBusy(true)
    setNote(null)
    setProblem(null)
    try {
      const result = await markShopPaid(shop.id, code)
      setNote(`اتفعّل · ${result.plan_name_ar ?? 'الباقة'} · الاستحقاق ${dayMonth(result.due_on)}`)
      onActivated()
    } catch (error) {
      const message = error instanceof Error ? error.message : ''
      setProblem(/two_step|aal2/i.test(message) ? 'محتاج الخطوة التانية (المصادقة) قبل التفعيل' : 'مش عرفنا نفعّل الاشتراك، جرّب تاني')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-2.5 rounded-2xl border border-[#8ee035]/30 bg-[#8ee035]/[0.06] px-3 py-2.5">
      <p className="text-[11.5px] font-bold text-[#c8f08a]">فعّل من الآن</p>
      <p className="mt-0.5 text-[10.5px] leading-5 text-white/50">
        للمحل اللي دفع برة المنصة. الفترة بتبدأ من لحظة التفعيل، والاستحقاق بيطلع من مدة الباقة.
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <select
          value={code}
          onChange={(event) => setCode(event.target.value)}
          disabled={busy || active.length === 0}
          className="min-h-9 rounded-xl border border-white/15 bg-[#0b2018] px-2 text-[11.5px] font-bold text-white"
        >
          {active.length === 0 && <option value="">مفيش باقات متاحة</option>}
          {active.map((plan) => (
            <option key={plan.code} value={plan.code}>
              {plan.name_ar} · {plan.months === 1 ? 'شهر' : plan.months === 12 ? 'سنة' : `${count(plan.months)} شهر`} · {price(plan.price_egp)} ج.م
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => void activate()}
          disabled={busy || !code}
          className="min-h-9 rounded-xl bg-[#8ee035] px-3 text-[11.5px] font-extrabold text-[#07170f] disabled:opacity-50"
        >
          {busy ? 'بيفعّل...' : 'فعّل الاشتراك'}
        </button>
      </div>
      {note && <p className="mt-1.5 text-[11px] font-bold text-[#c8f08a]">{note}</p>}
      {problem && <p className="mt-1.5 text-[11px] font-bold text-[#ffb4b4]">{problem}</p>}
    </div>
  )
}

function PlanCard({ plan }: { plan: SubPlan }) {
  const per = plan.months === 1 ? 'شهر' : plan.months === 12 ? 'سنة' : `${count(plan.months)} شهر`
  const features = plan.features_ar ?? []
  return (
    <div className="rounded-[20px] border border-white/10 bg-white/[0.045] p-3.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-[14px] font-bold text-white">{plan.name_ar}</p>
          <p className="text-[11px] text-white/45">كل {per}</p>
        </div>
        <div className="shrink-0 text-left">
          <p className="font-display text-[18px] font-extrabold leading-none text-white">
            {price(plan.price_egp)} <span className="text-[11px] font-bold text-white/50">ج.م</span>
          </p>
          {plan.list_price_egp ? (
            <p className="mt-0.5 text-[10.5px] text-white/40 line-through">{price(plan.list_price_egp)} ج.م</p>
          ) : null}
        </div>
      </div>

      {plan.offer_note_ar && <p className="mt-1.5 text-[11px] font-bold text-[#ffd7a1]">{plan.offer_note_ar}</p>}

      {features.length > 0 && (
        <ul className="mt-2 space-y-1">
          {features.map((feature) => (
            <li key={feature} className="flex items-start gap-1.5 text-[11.5px] leading-5 text-white/60">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#8ee035]" aria-hidden="true" />
              {feature}
            </li>
          ))}
        </ul>
      )}

      <div className="mt-2.5 flex items-center justify-between gap-2">
        <Chip tone={plan.is_active ? 'lime' : 'quiet'}>{plan.is_active ? 'معروضة للمحلات' : 'مقفولة'}</Chip>
        <Link to="/platform/billing" className="text-[11px] font-bold text-[#8ee035]">تعديل السعر والشروط</Link>
      </div>
    </div>
  )
}
