import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { AlertTriangle, Check, CheckCircle2, Clock3, Copy, ReceiptText, Sparkles, Wallet } from 'lucide-react'
import ProofViewer, { type ProofToShow } from '../components/ProofViewer'
import StaffNav from '../components/StaffNav'
import { CONSOLE_PAGE, ConsoleGlow, ConsoleSection, ConsoleStyle, HeaderBadge, PageHeader, PANEL, count } from '../components/console'
import { SubscriptionCountdownBanner } from '../components/SubscriptionCountdown'
import { useShop, useShopSubscription } from '../context/ShopContext'
import { getBaristaSession } from '../lib/baristaAuth'
import { shopOwnerEmail as readShopOwnerEmail } from '../lib/staff'
import { daysWord } from '../lib/renewal'
import OfflineBanner from '../components/OfflineBanner'
import { loadAdminSnapshot, useAdminCopy } from '../lib/adminCache'
import { shopAccessWithin } from '../lib/staff'
import {
  cancelSubscriptionRequest,
  dayMonth,
  dayMonthLong,
  planPrice,
  PLAN_ACTION_LABEL,
  requestSubscription,
  shopBillingOverview,
  subscriptionProofUrl,
  uploadSubscriptionProof,
  trialDaysLeft,
  type BillingOverview,
  type PaymentChannel,
  type ShopSubscriptionSnapshot,
  type SubscriptionPlan,
} from '../lib/platform'
import { isSupabaseConfigured } from '../lib/supabase'
import AccessDeniedOrOffline from '../components/AccessDeniedOrOffline'

function stamp(iso: string) {
  return new Date(iso).toLocaleString('ar-EG-u-nu-latn', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Africa/Cairo',
  })
}

const REQUEST_LABEL: Record<string, string> = {
  pending: 'مستني التأكيد',
  confirmed: 'اتأكد',
  rejected: 'مرفوض',
  canceled: 'اتلغى',
}

const REQUEST_TONE: Record<string, string> = {
  pending: 'bg-[#ff9f1c]/15 text-[#ffd7a1]',
  confirmed: 'bg-[#8ee035]/15 text-[#c8f08a]',
  rejected: 'bg-[#ff6b6b]/15 text-[#ffb4b4]',
  canceled: 'bg-white/10 text-[#9fb8a8]',
}

/** How much the yearly plan saves against paying monthly for the same number of months. */
function yearlySaving(plans: SubscriptionPlan[], plan: SubscriptionPlan): number | null {
  const monthly = plans.find((entry) => entry.months === 1)
  if (!monthly || plan.months <= 1) return null
  const saving = Number(monthly.price_egp) * plan.months - Number(plan.price_egp)
  return saving > 0 ? saving : null
}

/**
 * /s/<slug>/admin/subscription: the shop's plan, what each plan costs and includes, the
 * number the money goes to, and the log. Prices, features and the number all come from the
 * database, so the platform owner changes them from the platform page with no deploy.
 */
/** What the subscription page saves: the plan and prices it drew, the shop's subscription
 *  dates the status pill reads, and the seat it opened under. */
type SubscriptionCopy = { canManage: boolean; overview: BillingOverview | null; subscription: ShopSubscriptionSnapshot | null }

export default function ShopSubscriptionPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const shop = useShop()
  // The two account addresses the old doors page carried: the shop's own account and the
  // login reading this page.
  const [shopOwnerEmail, setShopOwnerEmail] = useState<string | null>(null)
  const [myEmail, setMyEmail] = useState<string | null>(null)
  useEffect(() => {
    void getBaristaSession().then((session) => setMyEmail(session?.user.email ?? null)).catch(() => undefined)
  }, [])
  useEffect(() => {
    if (!shop?.id) return
    void readShopOwnerEmail(shop.id).then((email: string | null) => { if (email) setShopOwnerEmail(email) }).catch(() => undefined)
  }, [shop?.id])
  const subscription = useShopSubscription()
  // The same snapshot the header's countdown reads, kept from the last good read so the
  // status pill can still say «تجريبي · ٤ يوم» with no connection. Without it the page
  // falls back to «من غير باقة», which reads as though the plan had vanished.
  const [savedSubscription, setSavedSubscription] = useState<ShopSubscriptionSnapshot | null>(null)
  const trialDays = trialDaysLeft(subscription ?? savedSubscription)
  const [ready, setReady] = useState(false)
  const [userId, setUserId] = useState<string | null>(null)
  const [allowed, setAllowed] = useState(false)
  const [adminOnly, setAdminOnly] = useState(false)
  const [overview, setOverview] = useState<BillingOverview | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [chosen, setChosen] = useState<string | null>(null)
  const [method, setMethod] = useState<string>('')
  const [reference, setReference] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState<string | null>(null)
  const [proofFile, setProofFile] = useState<File | null>(null)
  const [proofPreview, setProofPreview] = useState<string | null>(null)
  const [proof, setProof] = useState<ProofToShow | null>(null)
  // The plan, its prices and the number to send to, as this phone last read them. The seat
  // travels with the copy, so the owner still opens his own subscription page with no
  // connection; nothing is saved while the seat is refused.
  const copy = useAdminCopy<SubscriptionCopy>('subscription', shop.id, userId)
  // Read at save time rather than captured, so the copy always carries the newest dates
  // without making the page's own read depend on the subscription context.
  const subscriptionRef = useRef(subscription)
  subscriptionRef.current = subscription

  const load = useCallback(async () => {
    try {
      setError(null)
      const next = await shopBillingOverview(shop.id)
      setOverview(next)
      if (userId) copy.save({ canManage: true, overview: next, subscription: subscriptionRef.current })
      const usable = (next?.channels ?? []).filter((channel) => Boolean(channel.account))
      setMethod((current) => current || usable[0]?.method || '')
    } catch (failure) {
      const saved = copy.restore()
      if (saved) {
        setOverview(saved.overview)
        setSavedSubscription(saved.subscription ?? null)
        setError(null)
      } else {
        setError(failure instanceof Error ? failure.message : 'تعذر تحميل بيانات الاشتراك')
      }
    } finally {
      setLoading(false)
    }
  }, [copy.restore, copy.save, shop.id, userId])

  useEffect(() => {
    let mounted = true
    async function check() {
      if (!isSupabaseConfigured) {
        setLoading(false)
        return
      }
      const session = await getBaristaSession()
      if (!mounted) return
      if (!session) {
        navigate('/login', { replace: true, state: { from: location.pathname } })
        setAllowed(false)
        setReady(true)
        setLoading(false)
        return
      }
      const access = await shopAccessWithin(shop.id).catch(() => null)
      if (!mounted) return
      setUserId(session.user.id)
      const saved = access?.canManage ? null : loadAdminSnapshot<SubscriptionCopy>('subscription', shop.id, session.user.id)
      setAllowed(Boolean(access?.canManage) || Boolean(saved?.data.canManage))
      // The platform owner opens a shop as if it were its manager, but is not one of its
      // members, and a proof may only be uploaded into a shop you belong to. So the send
      // form is not offered here: it would fail at the upload. The request comes from the
      // shop's own account, and the platform owner is the one who confirms it.
      setAdminOnly(Boolean(access?.platformAdmin) && !access?.role)
      setReady(true)
      if (access?.canManage || saved?.data.canManage) await load()
      else setLoading(false)
    }
    void check()
    return () => {
      mounted = false
    }
  }, [load, shop.id])

  const usableChannels = useMemo<PaymentChannel[]>(
    () => (overview?.channels ?? []).filter((channel) => Boolean(channel.account)),
    [overview],
  )
  const plans = overview?.plans ?? []

  async function copyAccount(value: string) {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(value)
      window.setTimeout(() => setCopied((current) => (current === value ? null : current)), 2500)
    } catch {
      setCopied(null)
    }
  }

  function chooseProof(file: File | null) {
    if (proofPreview) URL.revokeObjectURL(proofPreview)
    if (!file) {
      setProofFile(null)
      setProofPreview(null)
      return
    }
    if (!['image/jpeg', 'image/png', 'application/pdf'].includes(file.type)) {
      setError('الملف لازم يكون صورة JPG أو PNG، أو PDF.')
      return
    }
    if (file.size > 8 * 1024 * 1024) {
      setError('الملف كبير. خلّيه أقل من 8 ميجا.')
      return
    }
    setError(null)
    setProofFile(file)
    setProofPreview(file.type === 'application/pdf' ? null : URL.createObjectURL(file))
  }

  async function openProof(path: string) {
    try {
      const url = await subscriptionProofUrl(path)
      if (url) setProof({ url, pdf: path.toLowerCase().endsWith('.pdf') })
    } catch {
      setError('تعذر فتح الصورة، جرّب تاني.')
    }
  }

  async function submit(plan: SubscriptionPlan) {
    if (!proofFile) {
      setError('ارفع صورة تأكيد التحويل الأول، الطلب مش بيتبعت من غيرها.')
      return
    }
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const proofPath = await uploadSubscriptionProof(shop.id, proofFile)
      const result = await requestSubscription(shop.id, plan.code, method || null, reference, note, proofPath)
      const what =
        result.kind === 'renewal'
          ? 'طلب التجديد'
          : result.kind === 'upgrade'
            ? 'طلب الترقية'
            : result.kind === 'downgrade'
              ? 'طلب التغيير'
              : 'طلبك'
      setNotice(
        `${what} وصل · ${plan.name_ar} · ${planPrice(result.amount_egp)} ج.م. مستني صاحب المنصة يأكّد الدفعة، والاشتراك هيتفعّل أول ما يأكّدها.`,
      )
      setChosen(null)
      setReference('')
      setNote('')
      chooseProof(null)
      await load()
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : ''
      // Every unknown failure used to end in one sentence, so a refused upload, a full
      // bucket and a dead connection all looked the same. Each refusal the server can
      // send now says what it is; anything still unknown keeps the sentence and carries
      // the reason under it instead of swallowing it.
      const known = /not allowed/i.test(message)
        ? 'الطلب ده لصاحب المحل أو المدير بس.'
        : /row-level security|unauthorized|not authorized|permission denied/i.test(message)
          ? 'الحساب اللي داخل بيه مش مسموح له يرفع صورة على المحل ده. الطلب بيتبعت من حساب صاحب المحل أو المدير.'
          : /bucket not found/i.test(message)
            ? 'مكان تخزين صور التحويل مش متظبط على السيرفر.'
            : /invalid_mime_type|mime type/i.test(message)
              ? 'الملف لازم يكون صورة JPG أو PNG، أو PDF.'
              : /payload too large|too large|exceeded the maximum/i.test(message)
                ? 'الملف كبير. خلّيه أقل من 8 ميجا.'
                : /proof_required|proof_missing|bad_proof_path/.test(message)
                  ? 'صورة التحويل ماوصلتش. ارفعها تاني وابعت الطلب.'
                  : /renewal_not_open/.test(message)
                    ? 'التجديد لسه مقفول. بيفتح قبل ما الباقة تخلص بأيام قليلة.'
                    : /plan_not_found/.test(message)
                      ? 'الباقة دي مش متاحة دلوقتي.'
                      : null
      setError(known ?? `تعذر إرسال الطلب، جرّب تاني.${message ? ` (${message})` : ''}`)
    } finally {
      setBusy(false)
    }
  }

  async function cancelRequest(paymentId: number) {
    setBusy(true)
    setError(null)
    try {
      await cancelSubscriptionRequest(paymentId)
      setNotice('الطلب اتلغى.')
      await load()
    } catch {
      setError('تعذر إلغاء الطلب، جرّب تاني.')
    } finally {
      setBusy(false)
    }
  }

  if (!isSupabaseConfigured) {
    return <Centered>الصفحة دي مش متاحة — قاعدة البيانات مش متوصّلة</Centered>
  }
  if (!ready || loading) return <Centered>جارِ التحميل...</Centered>
  if (!allowed) return <Centered><AccessDeniedOrOffline shopId={shop.id} /></Centered>

  const status = overview?.status ?? 'active'
  const days = overview?.days_left ?? null
  const plan = overview?.plan ?? null
  const pending = overview?.pending ?? null
  const chosenPlan = plans.find((entry) => entry.code === chosen) ?? null
  const chosenAction = chosenPlan?.action ?? 'new'
  // A shop with no plan on record is not "active": saying both at once is how the page
  // ended up reading «نشط» over «مفيش باقة مسجّلة». One true sentence wins.
  const hasPlan = Boolean(plan)
  // A shop on a trial is not "without a plan": it has a date it is running to, and that is
  // what the badge says, so the header and the banner never disagree.
  const statusText =
    trialDays !== null
      ? `تجريبي · ${count(trialDays)} ${daysWord(trialDays)}`
      : !hasPlan
        ? 'من غير باقة'
        : status === 'active'
          ? 'نشط'
          : status === 'expired'
            ? 'منتهي'
            : 'موقوف'
  const dueLine = (() => {
    if (trialDays !== null && subscription?.trial_until) return `تجريبي لحد ${dayMonthLong(subscription.trial_until)}`
    if (!overview?.due_on) return 'مفيش استحقاق مسجّل لسه'
    if (status === 'suspended') return `آخر استحقاق ${dayMonth(overview.due_on)}`
    if (status === 'expired') return `كان مستحق ${dayMonth(overview.due_on)}`
    if (days !== null && days < 0) return `الاستحقاق عدّى (${dayMonth(overview.due_on)})`
    if (days === 0) return `الاستحقاق النهارده (${dayMonth(overview.due_on)})`
    return `الاستحقاق الجاي ${dayMonth(overview.due_on)} · فاضل ${count(days ?? 0)} ${daysWord(days ?? 0)}`
  })()

  return (
    <div dir="rtl" className={`${CONSOLE_PAGE} pf-console`}>
      <ConsoleStyle />
      <ConsoleGlow />
      <StaffNav admin role="owner" shell />
      <div className="relative z-10 mx-auto w-full max-w-3xl lg:max-w-5xl pt-4 lg:max-w-4xl">
        <PageHeader
          brand={{ color: shop.brand_color, logo: shop.logo_url, name: shop.name_ar }}
          icon={<ReceiptText className="h-4 w-4" aria-hidden="true" />}
          title="الاشتراك"
          subtitle="الباقة اللي المحل شغال بيها، والباقات المتاحة، والرقم اللي بتحوّل عليه."
          badge={
            <HeaderBadge tone={!hasPlan ? 'quiet' : status === 'active' ? 'lime' : status === 'expired' ? 'orange' : 'quiet'}>{statusText}</HeaderBadge>
          }
        />

        <ConsoleSection icon={<Wallet className="h-4 w-4" aria-hidden="true" />} title="حساب المحل">
          <section className="rounded-2xl border border-white/10 bg-white/[0.045] px-4 py-3">
            <p className="text-[12.5px] leading-6 text-c-faint">
              حساب صاحب المحل: <bdi dir="ltr">{shopOwnerEmail || '—'}</bdi>
            </p>
            <p className="text-[12.5px] leading-6 text-c-faint">
              الحساب اللي انت داخل بيه: <bdi dir="ltr">{myEmail || '—'}</bdi>
            </p>
          </section>
        </ConsoleSection>

        {copy.offline && (
          <OfflineBanner
            offline
            savedAt={copy.savedAt}
            pending={0}
            failed={[]}
            syncing={false}
            keptLabel="بيانات"
            onSync={() => { void load() }}
            onDropFailed={() => undefined}
          />
        )}
        {error && (
          <p className="mb-3 rounded-2xl border border-[#ff6b6b]/35 bg-[#ff6b6b]/10 px-3.5 py-2.5 text-[12.5px] font-bold text-[#ffb4b4]">{error}</p>
        )}
        {notice && (
          <p className="mb-3 rounded-2xl border border-[#8ee035]/35 bg-[#8ee035]/10 px-3.5 py-2.5 text-[12.5px] font-bold text-[#c8f08a]">{notice}</p>
        )}

        {/* the countdown, once the end is close enough to act on */}
        <SubscriptionCountdownBanner />

        {/* a shop on a trial is told so, and how long is left, right above its plan */}
        {trialDays !== null && (
          <section className="mb-3 flex items-center gap-2 rounded-2xl border border-[#8ee035]/35 bg-[#8ee035]/[0.10] px-3 py-2.5">
            <Sparkles className="h-4 w-4 shrink-0 text-[#c8f08a]" aria-hidden="true" />
            <p className="min-w-0 flex-1 text-[12px] font-bold text-[#eef6ea]">
              تجريبي — باقي {count(trialDays)} {daysWord(trialDays)}
              {subscription?.trial_until ? ` · لحد ${dayMonthLong(subscription.trial_until)}` : ''}
            </p>
          </section>
        )}

        {/* the plan the shop is on, and when it ends */}
        <section
          className={`mb-3 rounded-[28px] border p-4 ${
            !hasPlan
              ? 'border-white/12 bg-white/[0.03]'
              : status === 'active'
                ? 'border-[#8ee035]/30 bg-[#8ee035]/[0.07]'
                : 'border-[#ff9f1c]/40 bg-[#ff9f1c]/[0.08]'
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#7f9a88]">الباقة الحالية</p>
              <p className="mt-0.5 font-display text-[19px] font-extrabold text-[#eef6ea]">
                {plan ? plan.name_ar : 'مفيش باقة مسجّلة'}
              </p>
            </div>
            {plan && (
              <div className="text-left">
                <p className="font-display text-[22px] font-extrabold text-[#c8f08a]">{planPrice(plan.amount_egp)}</p>
                <p className="text-[10.5px] font-bold text-[#7f9a88]">ج.م</p>
              </div>
            )}
          </div>
          <p className={`mt-1.5 text-[12.5px] font-bold ${status === 'active' ? 'text-[#9fb8a8]' : 'text-[#ffd7a1]'}`}>{dueLine}</p>
          {status === 'expired' && (
            <p className="mt-2 flex items-start gap-1.5 rounded-xl bg-[#07170f]/40 px-2.5 py-2 text-[11.5px] leading-relaxed text-[#ffd7a1]">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              المحل شغال عادي دلوقتي. الإيقاف قرار صاحب المنصة، مش حاجة بتحصل لوحدها. جدّد الباقة عشان تفضل مرتاح.
            </p>
          )}
        </section>

        {pending && (
          <section className={`${PANEL} mb-3 border-[#8ee035]/30`}>
            <div className="flex items-center gap-2">
              <Clock3 className="h-4 w-4 shrink-0 text-[#8ee035]" aria-hidden="true" />
              <p className="min-w-0 flex-1 text-[13px] font-bold text-[#eef6ea]">
                طلبك مستني تأكيد · {pending.plan_name_ar} · {planPrice(pending.amount_egp)} ج.م
              </p>
            </div>
            <p className="mt-1 text-[11.5px] leading-relaxed text-[#9fb8a8]">
              اتبعت {stamp(pending.requested_at)}
              {pending.reference ? ` · رقم العملية ${pending.reference}` : ''}
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={() => void cancelRequest(pending.id)}
              className="mt-2 min-h-9 rounded-full border border-white/15 px-3 text-[11.5px] font-bold text-[#cfe3d3] disabled:opacity-50"
            >
              إلغاء الطلب
            </button>
          </section>
        )}

        {/* the plans, on their own light sheet: two cards that sell themselves */}
        <ConsoleSection icon={<Sparkles className="h-4 w-4" aria-hidden="true" />} title="اختار باقتك" meta={`${count(plans.length)} باقات`}>
        <section className="rounded-[26px] bg-[#fbfaf6] p-3.5 text-[#20352a]">
          <p className="text-[11.5px] leading-relaxed text-[#687268]">
            الأسعار بالجنيه المصري، وكل باقة مكتوب فيها اللي بتشمله بالظبط.
          </p>
          <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
            {plans.map((item) => {
              const saving = yearlySaving(plans, item)
              const best = item.months > 1
              const open = chosen === item.code
              const action = item.action ?? 'new'
              const isCurrent = Boolean(item.current)
              const shortName = item.name_ar.replace(/^الباقة\s+/, '')
              const actionLabel =
                action === 'renewal'
                  ? 'طلب تجديد'
                  : action === 'upgrade'
                    ? `ترقية إلى ${shortName}`
                    : action === 'downgrade'
                      ? `تغيير إلى ${shortName}`
                      : 'اطلب الباقة دي'
              const blocked = action === 'renewal' && !overview?.renewal_open
              return (
                <section
                  key={item.code}
                  className={`relative flex flex-col rounded-[22px] bg-white p-4 ${
                    best ? 'border-2 border-[#10281a]' : 'border border-[#e7e3d8]'
                  }${best || isCurrent ? ' pt-6' : ''}${open ? ' ring-2 ring-[#10281a]/35' : ''}`}
                >
                  {isCurrent ? (
                    <span className="absolute -top-2.5 right-4 inline-flex items-center gap-1 rounded-full bg-[#10281a] px-2 py-0.5 text-[10.5px] font-extrabold text-white">
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      باقتك الحالية
                    </span>
                  ) : best ? (
                    <span className="absolute -top-2.5 right-4 inline-flex items-center gap-1 rounded-full bg-[#10281a] px-2 py-0.5 text-[10.5px] font-extrabold text-white">
                      <Sparkles className="h-3 w-3" aria-hidden="true" />
                      الأوفر
                    </span>
                  ) : null}
                  <p className="text-[13.5px] font-extrabold text-[#20352a]">{item.name_ar}</p>
                  <div className="mt-1.5 flex flex-wrap items-baseline gap-1.5">
                    <span className="font-display text-[32px] font-extrabold leading-none text-[#10281a]">
                      {planPrice(item.price_egp)}
                    </span>
                    {item.list_price_egp ? (
                      <span className="text-[12px] font-bold text-[#6f6f66] line-through">{planPrice(item.list_price_egp)}</span>
                    ) : null}
                    <span className="text-[12px] font-bold text-[#687268]">
                      ج.م {item.months === 1 ? '/ شهر' : `/ ${count(item.months)} شهر`}
                    </span>
                  </div>
                  {item.months > 1 && (
                    <p className="mt-1 text-[11.5px] font-extrabold text-[#10281a]">
                      يعني {planPrice(Math.ceil(Number(item.price_egp) / item.months))} ج.م في الشهر
                    </p>
                  )}
                  {isCurrent && item.period_start && item.period_end && (
                    <p className="mt-1 text-[11.5px] font-bold text-[#3d5646]">
                      من {dayMonthLong(item.period_start)} لحد {dayMonthLong(item.period_end)}
                    </p>
                  )}
                  {item.offer_note_ar && (
                    <p className="mt-2 inline-flex w-fit rounded-full bg-[#fff3e0] px-2 py-0.5 text-[11px] font-bold text-[#a35b00]">
                      {item.offer_note_ar}
                    </p>
                  )}
                  {saving !== null && !item.offer_note_ar && (
                    <p className="mt-1.5 inline-flex w-fit rounded-full bg-[#f1f0e8] px-2 py-0.5 text-[11px] font-extrabold text-[#3d5646]">
                      بتوفّر {planPrice(saving)} ج.م عن الدفع الشهري
                    </p>
                  )}
                  {(item.features_ar ?? []).length > 0 && (
                    <ul className="mt-2.5 space-y-1.5">
                      {(item.features_ar ?? []).map((feature) => (
                        <li key={feature} className="flex items-start gap-1.5 text-[11.5px] leading-relaxed text-[#3d5747]">
                          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#10281a]" aria-hidden="true" />
                          {feature}
                        </li>
                      ))}
                    </ul>
                  )}
                  <button
                    type="button"
                    disabled={busy || blocked}
                    onClick={() => setChosen(open ? null : item.code)}
                    className={`mt-3 inline-flex min-h-11 w-full items-center justify-center rounded-full px-3 text-[12.5px] font-extrabold disabled:opacity-60 ${
                      open
                        ? 'border border-[#10281a]/25 text-[#3d5646]'
                        : blocked
                          ? 'border border-[#e7e3d8] text-[#6f6f66]'
                          : best
                            ? 'bg-[#10281a] text-white'
                            : 'bg-[#f1efe6] text-[#20352a]'
                    }`}
                  >
                    {blocked ? 'التجديد لسه مقفول' : actionLabel}
                  </button>
                  {open && (
                    <p className="mt-1.5 text-center text-[11px] font-bold text-[#3d5646]">
                      الطلب مفتوح تحت — كمّل بيانات التحويل وابعته.
                    </p>
                  )}
                  {blocked && overview?.renewal_opens_on && (
                    <p className="mt-1.5 text-[11px] leading-relaxed text-[#687268]">
                      التجديد بيفتح قبل ما الباقة تخلص بـ {count(overview.renewal_window_days)} {daysWord(overview.renewal_window_days)}، يعني من{' '}
                      {dayMonthLong(overview.renewal_opens_on)}
                    </p>
                  )}
                </section>
              )
            })}
          </div>
        </section>
        </ConsoleSection>

        {/* how to pay, and the request that follows */}
        <section className={`${PANEL} mb-3`}>
          <p className="mb-2 text-[13px] font-bold text-[#eef6ea]">إزاي تدفع</p>
          {usableChannels.length === 0 && (
            <p className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5 text-[11.5px] leading-relaxed text-[#9fb8a8]">
              صاحب المنصة لسه ما سجّلش رقم للدفع. ابعت الطلب وسيتواصل معاك.
            </p>
          )}
          {usableChannels.map((channel) => (
            <div key={channel.method} className="mb-2 rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-3">
              <div className="flex items-center gap-2">
                <Wallet className="h-4 w-4 shrink-0 text-[#8ee035]" aria-hidden="true" />
                <span className="min-w-0 flex-1 text-[12px] font-bold text-[#eef6ea]">{channel.label_ar}</span>
              </div>
              <div className="mt-1.5 flex items-center gap-2">
                <span dir="ltr" className="min-w-0 flex-1 font-display text-[19px] font-extrabold tracking-wider text-[#c8f08a]">
                  {channel.account}
                </span>
                <button
                  type="button"
                  onClick={() => void copyAccount(channel.account as string)}
                  className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full border border-white/20 px-3 text-[11.5px] font-bold text-[#cfe3d3]"
                >
                  {copied === channel.account ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                  {copied === channel.account ? 'اتنسخ' : 'نسخ الرقم'}
                </button>
              </div>
              {channel.holder && (
                <p className="mt-1 flex flex-wrap items-baseline gap-1 text-[11px] text-[#9fb8a8]">
                  <span>باسم</span>
                  <bdi dir="auto" className="font-bold text-[#cfe3d3]">{channel.holder}</bdi>
                </p>
              )}
              {channel.note_ar && <p className="mt-1 text-[11.5px] leading-relaxed text-[#9fb8a8]">{channel.note_ar}</p>}
            </div>
          ))}

          {/* The pages that say what he is agreeing to, right where the money leaves his
              hand: the terms, what happens to the data, and the refund policy. Quiet on
              purpose: one line under the number, not a second call to action. */}
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-bold text-[#9fb8a8]">
            <Link to="/terms" className="underline decoration-white/20 underline-offset-4">الشروط والأحكام</Link>
            <span aria-hidden="true">·</span>
            <Link to="/privacy" className="underline decoration-white/20 underline-offset-4">الخصوصية</Link>
            <span aria-hidden="true">·</span>
            <Link to="/refunds" className="underline decoration-white/20 underline-offset-4">سياسة الاسترجاع</Link>
          </p>

          {adminOnly ? (
            <p className="mt-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5 text-[11.5px] leading-relaxed text-[#9fb8a8]">
              انت داخل كصاحب المنصة، والطلب بيتبعت من حساب صاحب المحل أو المدير. من هنا بتأكّد الدفعة أول ما توصلك.
            </p>
          ) : chosenPlan ? (
            <div className="mt-2 rounded-2xl border border-[#8ee035]/30 bg-[#8ee035]/[0.06] px-3 py-3">
              <p className="text-[12px] font-bold text-[#eef6ea]">
                حوّل {planPrice(chosenPlan.price_egp)} ج.م على الرقم، وبعدها ابعت الطلب
              </p>
              <div className="mt-2 grid gap-2">
                {usableChannels.length > 1 && (
                  <label className="block text-[11.5px] font-bold text-[#9fb8a8]">
                    حوّلت على
                    <select
                      value={method}
                      onChange={(event) => setMethod(event.target.value)}
                      className="mt-1 min-h-10 w-full rounded-xl border border-white/15 bg-[#07170f] px-2.5 text-[12.5px] font-bold text-[#eef6ea]"
                    >
                      {usableChannels.map((channel) => (
                        <option key={channel.method} value={channel.method}>{channel.label_ar}</option>
                      ))}
                    </select>
                  </label>
                )}
                <label className="block text-[11.5px] font-bold text-[#9fb8a8]">
                  رقم العملية أو آخر ٤ أرقام من الرقم اللي حوّلت منه (اختياري)
                  <input
                    value={reference}
                    onChange={(event) => setReference(event.target.value)}
                    inputMode="numeric"
                    dir="ltr"
                    className="mt-1 min-h-10 w-full rounded-xl border border-white/15 bg-white/[0.04] px-2.5 text-[12.5px] font-bold text-[#eef6ea]"
                  />
                </label>
                <div className="block min-w-0 text-[11.5px] font-bold text-[#9fb8a8]">
                  <span className="block leading-relaxed">
                    حوّل المبلغ الأول، وبعدين ارفع صورة تأكيد التحويل من المحفظة. الطلب مش بيتبعت من غيرها.
                  </span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,application/pdf"
                    disabled={busy}
                    onChange={(event) => chooseProof(event.target.files?.[0] ?? null)}
                    className="mt-1 block w-full min-w-0 max-w-full cursor-pointer overflow-hidden rounded-xl border border-white/15 bg-white/[0.04] px-2.5 py-2 text-[11.5px] font-bold text-[#cfe3d3] file:mr-2 file:max-w-[55%] file:truncate file:rounded-full file:border-0 file:bg-[#8ee035] file:px-3 file:py-1.5 file:text-[11.5px] file:font-extrabold file:text-[#07170f]"
                  />
                  {proofFile && (
                    <span className="mt-1.5 flex items-center gap-2 rounded-xl border border-[#8ee035]/40 bg-[#8ee035]/[0.06] p-2">
                      {proofPreview ? (
                        <img src={proofPreview} alt="صورة التحويل" className="h-12 w-12 rounded-lg object-cover" />
                      ) : (
                        <span className="flex h-12 w-12 items-center justify-center rounded-lg bg-white/10 text-[10px] font-bold text-[#cfe3d3]">
                          PDF
                        </span>
                      )}
                      <span dir="ltr" className="min-w-0 flex-1 truncate text-[10.5px] font-bold text-[#cfe3d3]">
                        {proofFile.name}
                      </span>
                      <button
                        type="button"
                        onClick={() => chooseProof(null)}
                        className="shrink-0 rounded-full border border-white/20 px-2 py-1 text-[10.5px] font-bold text-[#cfe3d3]"
                      >
                        شيل
                      </button>
                    </span>
                  )}
                </div>
                <label className="block text-[11.5px] font-bold text-[#9fb8a8]">
                  ملاحظة (اختياري)
                  <input
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                    className="mt-1 min-h-10 w-full rounded-xl border border-white/15 bg-white/[0.04] px-2.5 text-[12.5px] font-bold text-[#eef6ea]"
                  />
                </label>
              </div>
              <p className="mt-2 rounded-xl bg-[#07170f]/40 px-2.5 py-2 text-[11.5px] leading-relaxed text-[#cfe3d3]">
                {chosenAction === 'renewal'
                  ? `التجديد بيبدأ من ${chosenPlan.period_start ? dayMonthLong(chosenPlan.period_start) : ''} لحد ${
                      chosenPlan.period_end ? dayMonthLong(chosenPlan.period_end) : ''
                    }، من غير ما تتقطع ولا يوم.`
                  : chosenAction === 'new'
                    ? `الباقة بتبدأ من النهارده لحد ${chosenPlan.period_end ? dayMonthLong(chosenPlan.period_end) : ''}.`
                    : `${count(chosenPlan.carried_days ?? 0)} يوم فاضلين من باقتك الحالية هيتضافوا على آخر المدة، فالباقة الجديدة بتوصل لحد ${
                        chosenPlan.period_end ? dayMonthLong(chosenPlan.period_end) : ''
                      }.`}
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => void submit(chosenPlan)}
                className="mt-2.5 inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-full bg-[#8ee035] px-3 text-[13px] font-extrabold text-[#07170f] disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                {busy
                  ? 'بيبعت...'
                  : `${
                      chosenAction === 'renewal'
                        ? 'ابعت طلب التجديد'
                        : chosenAction === 'upgrade'
                          ? 'ابعت طلب الترقية'
                          : chosenAction === 'downgrade'
                            ? 'ابعت طلب التغيير'
                            : 'ابعت الطلب'
                    } · ${planPrice(chosenPlan.price_egp)} ج.م`}
              </button>
            </div>
          ) : (
            <p className="mt-2 text-[11.5px] leading-relaxed text-[#7f9a88]">
              اختار باقة فوق، وبعد ما تحوّل المبلغ ابعت الطلب. الاشتراك بيتفعّل أول ما صاحب المنصة يأكّد الدفعة.
              التجديد بيكمّل من آخر يوم في باقتك، وتغيير الباقة بيحوّل الأيام الفاضلة على آخر المدة الجديدة.
            </p>
          )}
        </section>

        <section className={`${PANEL} mb-3`}>
          <p className="mb-2 text-[13px] font-bold text-[#eef6ea]">طلباتك</p>
          {(overview?.requests ?? []).length === 0 && <p className="text-[11.5px] text-[#9fb8a8]">مفيش طلبات لسه.</p>}
          <ul className="space-y-1.5">
            {(overview?.requests ?? []).map((request) => (
              <li key={request.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-[#9fb8a8]">
                {request.kind && (
                  <span className="rounded-full bg-white/10 px-1.5 py-0.5 text-[10.5px] font-bold text-[#cfe3d3]">
                    {PLAN_ACTION_LABEL[request.kind]}
                  </span>
                )}
                <span className="font-bold text-[#cfe3d3]">{request.plan_name_ar}</span>
                <span>· {planPrice(request.amount_egp)} ج.م</span>
                <span>· {stamp(request.requested_at)}</span>
                <span className={`rounded-full px-1.5 py-0.5 text-[10.5px] font-bold ${REQUEST_TONE[request.status] ?? 'bg-white/10 text-[#9fb8a8]'}`}>
                  {REQUEST_LABEL[request.status] ?? request.status}
                </span>
                {request.period_end && <span>· لحد {dayMonth(request.period_end)}</span>}
                {request.proof_path && (
                  <button
                    type="button"
                    onClick={() => void openProof(request.proof_path as string)}
                    className="rounded-full border border-white/15 px-1.5 py-0.5 text-[10.5px] font-bold text-[#cfe3d3]"
                  >
                    صورة التحويل
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>

        <section className={PANEL}>
          <p className="mb-2 text-[13px] font-bold text-[#eef6ea]">سجل الاشتراك</p>
          {(overview?.events ?? []).length === 0 && <p className="text-[11.5px] text-[#9fb8a8]">مفيش تغييرات مسجّلة.</p>}
          <ul className="space-y-1">
            {(overview?.events ?? []).map((event, index) => (
              <li key={`${event.changed_at}-${index}`} className="text-[11.5px] leading-relaxed text-[#9fb8a8]">
                {event.status === 'active' ? 'تفعيل' : event.status === 'expired' ? 'انتهاء' : 'إيقاف'}
                {event.kind ? ` · ${PLAN_ACTION_LABEL[event.kind]}` : ''}
                {event.plan_name_ar ? ` · ${event.plan_name_ar}` : ''}
                {event.amount_egp !== null && event.amount_egp !== undefined ? ` · ${planPrice(event.amount_egp)} ج.م` : ''}
                {' · '}
                {stamp(event.changed_at)}
                {event.due_on ? ` · استحقاق ${dayMonth(event.due_on)}` : ''}
              </li>
            ))}
          </ul>
        </section>
      </div>
      <ProofViewer open={proof} onClose={() => setProof(null)} />
    </div>
  )
}

function Centered({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#07170f] px-6 text-center text-sm font-bold text-white/60">
      {children}
    </div>
  )
}
