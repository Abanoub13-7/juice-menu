import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Check, CreditCard, RefreshCw, Wallet, X } from 'lucide-react'
import ProofViewer, { type ProofToShow } from '../components/ProofViewer'
import { getBaristaSession } from '../lib/baristaAuth'
import { amIPlatformAdmin } from '../lib/staff'
import {
  confirmPayment,
  dayMonth,
  paymentChannels,
  pendingPayments,
  PLAN_ACTION_LABEL,
  planPrice,
  rejectPayment,
  savePaymentChannel,
  saveSubscriptionPlan,
  saveSubscriptionSettings,
  subscriptionPlans,
  subscriptionProofUrl,
  subscriptionSettings,
  type PaymentChannel,
  type PendingPayment,
  type SubscriptionPlan,
} from '../lib/platform'
import OfflineBanner from '../components/OfflineBanner'
import { loadAdminSnapshot, saveAdminSnapshot } from '../lib/adminCache'
import { looksOffline } from '../lib/adminQueue'
import { useOnlineRefresh } from '../hooks/useOnlineRefresh'
import { isSupabaseConfigured } from '../lib/supabase'
import { CONSOLE_PAGE, ConsoleFailedRead, ConsoleGlow, ConsoleSection, ConsoleStyle, PageHeader } from '../components/console'
import TwoStepNotice from '../components/TwoStepNotice'
import PlatformNav from '../components/PlatformNav'
import { TwoStepError } from '../lib/security'

type PlanDraft = {
  code: string
  name_ar: string
  months: string
  price_egp: string
  list_price_egp: string
  offer_note_ar: string
  features: string
  is_active: boolean
  sort_order: number
}

type ChannelDraft = {
  method: string
  label_ar: string
  account: string
  holder: string
  note_ar: string
  is_active: boolean
}

function toPlanDraft(plan: SubscriptionPlan): PlanDraft {
  return {
    code: plan.code,
    name_ar: plan.name_ar,
    months: String(plan.months),
    price_egp: String(plan.price_egp),
    list_price_egp: plan.list_price_egp === null || plan.list_price_egp === undefined ? '' : String(plan.list_price_egp),
    offer_note_ar: plan.offer_note_ar ?? '',
    features: (plan.features_ar ?? []).join('\n'),
    is_active: plan.is_active,
    sort_order: plan.sort_order ?? 0,
  }
}

function toChannelDraft(channel: PaymentChannel): ChannelDraft {
  return {
    method: channel.method,
    label_ar: channel.label_ar,
    account: channel.account ?? '',
    holder: channel.holder ?? '',
    note_ar: channel.note_ar ?? '',
    is_active: channel.is_active ?? true,
  }
}

/**
 * /platform/billing: the two things the platform owner changes without a deploy — what a
 * plan costs, and the number a shop owner sends the money to — plus the payment requests
 * waiting on him, each with the shop, the plan and the amount.
 */
export default function PlatformBillingPage() {
  const navigate = useNavigate()
  const [loading, setLoading] = useState(true)
  const [allowed, setAllowed] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [pending, setPending] = useState<PendingPayment[]>([])
  const [plans, setPlans] = useState<PlanDraft[]>([])
  const [channels, setChannels] = useState<ChannelDraft[]>([])
  // The row as the server last returned it, keyed by code/method: a save button is only the
  // page's primary action when there is actually something to save.
  const [storedPlans, setStoredPlans] = useState<Record<string, string>>({})
  const [storedChannels, setStoredChannels] = useState<Record<string, string>>({})
  const [windowDays, setWindowDays] = useState('14')
  const [savedWindowDays, setSavedWindowDays] = useState('14')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [proof, setProof] = useState<ProofToShow | null>(null)

  // True while what is on screen is the copy this account saved, not a live read.
  const [offline, setOffline] = useState(false)
  const [savedAt, setSavedAt] = useState<number | null>(null)
  const [userId, setUserId] = useState<string | null>(null)
  // Whether the page has ever been filled from a real read. Nothing renders until it has.
  const [loaded, setLoaded] = useState(false)

  const load = useCallback(async () => {
    try {
      setError(null)
      const [waiting, storedPlans, storedChannels, settings] = await Promise.all([
        pendingPayments(),
        subscriptionPlans(),
        paymentChannels(),
        subscriptionSettings(),
      ])
      setPending(waiting)
      setPlans(storedPlans.map(toPlanDraft))
      setChannels(storedChannels.map(toChannelDraft))
      setStoredPlans(Object.fromEntries(storedPlans.map((plan) => [plan.code, JSON.stringify(toPlanDraft(plan))])))
      setStoredChannels(Object.fromEntries(storedChannels.map((channel) => [channel.method, JSON.stringify(toChannelDraft(channel))])))
      setWindowDays(String(settings.renewal_window_days))
      setSavedWindowDays(String(settings.renewal_window_days))
      setOffline(false)
      setSavedAt(null)
      setLoaded(true)
      if (userId) saveAdminSnapshot('platform-billing', 'platform', userId, { waiting, plans: storedPlans, channels: storedChannels, settings })
    } catch (failure) {
      const saved = userId
        ? loadAdminSnapshot<{ waiting: unknown[]; plans: unknown[]; channels: unknown[]; settings: unknown }>('platform-billing', 'platform', userId)
        : null
      if (saved && looksOffline(failure)) {
        setOffline(true)
        setSavedAt(saved.at)
        setError(null)
        setLoaded(true)
        return
      }
      setError(failure instanceof TwoStepError ? failure.message : 'تعذر تحميل البيانات')
    } finally {
      setLoading(false)
    }
  }, [userId])

  // A dropped connection refreshes itself the moment it is back.
  useOnlineRefresh(() => { void load() })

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
      const held = session?.user?.id ? loadAdminSnapshot('platform-billing', 'platform', session.user.id) : null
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

  async function openProof(path: string) {
    try {
      const url = await subscriptionProofUrl(path)
      if (url) setProof({ url, pdf: path.toLowerCase().endsWith('.pdf') })
    } catch {
      setError('تعذر فتح صورة التحويل')
    }
  }

  async function saveWindow() {
    setBusyId('window')
    setError(null)
    setNotice(null)
    try {
      const saved = await saveSubscriptionSettings(Number(windowDays) || 0)
      setWindowDays(String(saved.renewal_window_days))
      setSavedWindowDays(String(saved.renewal_window_days))
      setNotice(`اتحفظ · التجديد بيفتح قبل الانتهاء بـ ${saved.renewal_window_days} يوم`)
    } catch {
      setError('تعذر حفظ إعداد التجديد')
    } finally {
      setBusyId(null)
    }
  }

  async function confirm(payment: PendingPayment) {
    setBusyId(`pay-${payment.payment_id}`)
    setError(null)
    setNotice(null)
    try {
      const result = await confirmPayment(payment.payment_id)
      setNotice(
        `اتأكدت دفعة ${payment.shop_name} · ${payment.plan_name_ar} · ${planPrice(result.amount_egp)} ج.م · الاستحقاق الجاي ${dayMonth(result.due_on)}`,
      )
      await load()
    } catch {
      setError('تعذر تأكيد الدفعة')
    } finally {
      setBusyId(null)
    }
  }

  async function reject(payment: PendingPayment) {
    const reason = window.prompt('سبب الرفض (اختياري)') ?? ''
    setBusyId(`pay-${payment.payment_id}`)
    setError(null)
    setNotice(null)
    try {
      await rejectPayment(payment.payment_id, reason || null)
      setNotice(`طلب ${payment.shop_name} اترفض.`)
      await load()
    } catch {
      setError('تعذر رفض الطلب')
    } finally {
      setBusyId(null)
    }
  }

  async function savePlan(draft: PlanDraft) {
    setBusyId(`plan-${draft.code}`)
    setError(null)
    setNotice(null)
    try {
      await saveSubscriptionPlan({
        code: draft.code,
        name_ar: draft.name_ar,
        months: Number(draft.months),
        price_egp: Number(draft.price_egp),
        list_price_egp: draft.list_price_egp === '' ? null : Number(draft.list_price_egp),
        offer_note_ar: draft.offer_note_ar || null,
        features_ar: draft.features
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean),
        is_active: draft.is_active,
        sort_order: draft.sort_order,
      })
      setNotice(`الباقة ${draft.name_ar} اتسجلت.`)
      await load()
    } catch (failure) {
      setError(failure instanceof TwoStepError ? failure.message : 'تعذر حفظ الباقة')
    } finally {
      setBusyId(null)
    }
  }

  async function saveChannel(draft: ChannelDraft) {
    setBusyId(`channel-${draft.method}`)
    setError(null)
    setNotice(null)
    try {
      await savePaymentChannel({
        method: draft.method,
        label_ar: draft.label_ar,
        account: draft.account,
        holder: draft.holder || null,
        note_ar: draft.note_ar || null,
        is_active: draft.is_active,
      })
      setNotice(`طريقة الدفع ${draft.label_ar} اتسجلت.`)
      await load()
    } catch (failure) {
      setError(failure instanceof TwoStepError ? failure.message : 'تعذر حفظ طريقة الدفع')
    } finally {
      setBusyId(null)
    }
  }

  const planIsDirty = (draft: PlanDraft) => JSON.stringify(draft) !== (storedPlans[draft.code] ?? '')
  const channelIsDirty = (draft: ChannelDraft) => JSON.stringify(draft) !== (storedChannels[draft.method] ?? '')

  if (loading) {
    return <div className="flex min-h-screen items-center justify-center bg-[#07170f] px-6 text-sm text-[#9fb8a8]">جارِ التحميل...</div>
  }

  if (!allowed) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[#07170f] px-6 text-center">
        <p className="text-sm text-[#9fb8a8]">الصفحة دي لصاحب المنصة بس</p>
        <Link to="/shops" className="text-sm font-bold text-[#8ee035]">كل المحلات</Link>
      </div>
    )
  }

  // A failed read is the whole page: one sentence and a retry, nothing that could be read
  // as a figure or an empty state.
  if (!loaded && error) {
    return (
      <div dir="rtl" className={`${CONSOLE_PAGE}${offline ? ' pf-not-live' : ''}`}>
        <ConsoleStyle />
        <ConsoleGlow />
        <PlatformNav />
        <div className="relative z-10 mx-auto w-full max-w-3xl lg:max-w-5xl xl:max-w-6xl pt-4">
          <TwoStepNotice />
          <ConsoleFailedRead
            message={error.includes('two_step')
              ? 'لوحة المنصة محتاجة التحقق بخطوتين. فعّلها من حسابي وبعدها ارجع هنا.'
              : 'تعذر تحميل بيانات الاشتراكات والدفع دلوقتي.'}
            onRetry={() => void load()}
          />
        </div>
      </div>
    )
  }

  return (
    <div dir="rtl" className={`${CONSOLE_PAGE}${offline ? ' pf-not-live' : ''}`}>
      <ConsoleStyle />
      <ConsoleGlow />
      <PlatformNav />
      <div className="relative z-10 mx-auto w-full max-w-3xl lg:max-w-5xl xl:max-w-6xl pt-4">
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
        <PageHeader
          bell={false}
          title="الباقات والدفع"
          subtitle="الباقات وأسعارها، والرقم اللي المحلات بتحوّل عليه، والدفعات المستنية منك."
        />

        {/* Never the raw failure: a person reads one sentence, not a code. */}
        {error && (
          <p className="mb-3 rounded-2xl border border-[#ff6b6b]/35 bg-[#ff6b6b]/10 px-3.5 py-2.5 text-[12.5px] font-bold text-[#ffb4b4]">
            {error.includes('two_step') ? 'لوحة المنصة محتاجة التحقق بخطوتين. فعّلها من حسابي وبعدها ارجع هنا.' : 'تعذر تحميل بيانات الاشتراكات والدفع دلوقتي. جرّب تحديث الصفحة.'}
          </p>
        )}
        {notice && (
          <p className="mb-3 rounded-2xl border border-[#8ee035]/35 bg-[#8ee035]/10 px-3.5 py-2.5 text-[12.5px] font-bold text-[#c8f08a]">{notice}</p>
        )}

        <ConsoleSection
          icon={<Check className="h-4 w-4" aria-hidden="true" />}
          title="دفعات مستنية التأكيد"
          meta={pending.length > 0 ? `${pending.length} مستنية` : 'مفيش حاجة مستنية'}
        >
          {pending.length === 0 && (
            <p className="text-[11.5px] text-[#9fb8a8]">مفيش دفعات مستنية. أول ما محل يبعت طلب تجديد هيظهر هنا.</p>
          )}
          <ul className="space-y-2">
            {pending.map((payment) => (
              <li key={payment.payment_id} className="rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link to={`/platform/shop/${payment.shop_id}`} className="text-[13px] font-bold text-[#eef6ea] underline">
                    {payment.shop_name}
                  </Link>
                  <span className="text-[12.5px] font-extrabold text-[#c8f08a]">
                    {payment.kind ? `${PLAN_ACTION_LABEL[payment.kind]} · ` : ''}
                    {payment.plan_name_ar} · {planPrice(payment.amount_egp)} ج.م
                  </span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-[#9fb8a8]">
                  اتبعت {new Date(payment.requested_at).toLocaleString('ar-EG-u-nu-latn', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Cairo' })}
                  {payment.method ? ` · عن طريق ${channels.find((c) => c.method === payment.method)?.label_ar || payment.method}` : ''}
                  {payment.reference ? ` · رقم العملية ${payment.reference}` : ''}
                  {payment.requested_by_email ? ` · ${payment.requested_by_email}` : ''}
                  {payment.note ? ` · ${payment.note}` : ''}
                </p>
                {payment.period_end && (
                  <p className="mt-0.5 text-[11px] font-bold text-[#cfe3d3]">
                    المدة: من {dayMonth(payment.period_start ?? payment.requested_at.slice(0, 10))} لحد{' '}
                    {dayMonth(payment.period_end)}
                    {payment.carried_days
                      ? ` · فيه ${payment.carried_days} يوم مرحّلين من الباقة القديمة`
                      : ''}
                  </p>
                )}
                <div className="mt-2 flex flex-wrap gap-2">
                  {payment.proof_path && (
                    <button
                      type="button"
                      onClick={() => void openProof(payment.proof_path as string)}
                      className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full border border-white/20 px-3 text-[11.5px] font-bold text-[#cfe3d3]"
                    >
                      صورة التحويل
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busyId === `pay-${payment.payment_id}`}
                    onClick={() => void confirm(payment)}
                    className="inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-full bg-[#8ee035] px-3 text-[11.5px] font-bold text-[#07170f] disabled:opacity-50"
                  >
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    تأكيد الدفع
                  </button>
                  <button
                    type="button"
                    disabled={busyId === `pay-${payment.payment_id}`}
                    onClick={() => void reject(payment)}
                    className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full border border-[#ff6b6b]/45 px-3 text-[11.5px] font-bold text-[#ffb4b4] disabled:opacity-50"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    رفض
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </ConsoleSection>

        <ConsoleSection
          icon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
          title="إعدادات التجديد"
          meta={`${savedWindowDays} يوم`}
          delay={40}
        >
          <p className="mb-2 text-[11px] leading-relaxed text-[#9fb8a8]">
            المحل بيقدر يجدّد قبل ما باقته تخلص بالأيام دي. قبل كده بتظهرله الباقة الحالية من غير زرار تجديد.
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <label className="block text-[11.5px] font-bold text-[#9fb8a8]">
              التجديد بيفتح قبل الانتهاء بـ (يوم)
              <input
                type="number"
                min={0}
                max={365}
                value={windowDays}
                onChange={(event) => setWindowDays(event.target.value)}
                className="mt-1 min-h-10 w-28 rounded-xl border border-white/15 bg-white/[0.04] px-2.5 text-[12.5px] font-bold text-[#eef6ea]"
              />
            </label>
            <button
              type="button"
              disabled={busyId === 'window' || windowDays === savedWindowDays}
              onClick={() => void saveWindow()}
              className="inline-flex min-h-10 items-center justify-center rounded-full bg-[#8ee035] px-4 text-[11.5px] font-extrabold text-[#07170f] disabled:opacity-50"
            >
              حفظ
            </button>
            <span className="text-[11px] text-[#7f9a88]">دلوقتي: {savedWindowDays} يوم</span>
          </div>
        </ConsoleSection>

        <ConsoleSection
          icon={<CreditCard className="h-4 w-4" aria-hidden="true" />}
          title="الباقات"
          meta={`${plans.filter((plan) => plan.is_active).length} من ${plans.length} متاحة`}
          delay={80}
        >
          <p className="mb-2 text-[11px] leading-relaxed text-[#9fb8a8]">
            السعر القديم بيظهر مشطوب جانب السعر الجديد. أي تعديل هنا بيظهر للمحلات على طول، من غير نشر جديد.
          </p>
          <div className="space-y-2">
            {plans.map((draft, index) => (
              <div key={draft.code} className="max-w-2xl rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-2.5">
                {/* What the shop actually pays, before the fields that change it. */}
                <p className="mb-1 flex flex-wrap items-baseline gap-x-2 text-[11.5px] text-[#9fb8a8]">
                  <span className="font-display text-[17px] font-extrabold leading-none text-[#c8f08a]">{draft.price_egp || '—'} ج.م</span>
                  {draft.list_price_egp && <s className="text-[#7f9a88]">{draft.list_price_egp} ج.م</s>}
                  {!planIsDirty(draft) && <span className="text-[10.5px] text-[#7f9a88]">· محفوظة</span>}
                </p>
                <div className="flex max-w-2xl items-center justify-between gap-2">
                  <input
                    value={draft.name_ar}
                    onChange={(event) => {
                      const next = [...plans]
                      next[index] = { ...draft, name_ar: event.target.value }
                      setPlans(next)
                    }}
                    className="min-w-0 flex-1 rounded-lg border border-white/15 bg-transparent px-2 py-1.5 text-[12.5px] font-bold text-[#eef6ea]"
                  />
                  <label className="flex shrink-0 items-center gap-1.5 text-[11px] font-bold text-[#9fb8a8]">
                    <input
                      type="checkbox"
                      checked={draft.is_active}
                      onChange={(event) => {
                        const next = [...plans]
                        next[index] = { ...draft, is_active: event.target.checked }
                        setPlans(next)
                      }}
                    />
                    متاحة
                  </label>
                </div>
                <div className="mt-2 grid max-w-2xl grid-cols-3 gap-2">
                  <label className="block text-[10.5px] font-bold text-[#7f9a88]">
                    السعر
                    <input
                      value={draft.price_egp}
                      onChange={(event) => {
                        const next = [...plans]
                        next[index] = { ...draft, price_egp: event.target.value }
                        setPlans(next)
                      }}
                      inputMode="decimal"
                      dir="ltr"
                      className="mt-0.5 w-full rounded-lg border border-white/15 bg-transparent px-2 py-1.5 text-[12px] font-bold text-[#eef6ea]"
                    />
                  </label>
                  <label className="block text-[10.5px] font-bold text-[#7f9a88]">
                    السعر القديم
                    <input
                      value={draft.list_price_egp}
                      onChange={(event) => {
                        const next = [...plans]
                        next[index] = { ...draft, list_price_egp: event.target.value }
                        setPlans(next)
                      }}
                      inputMode="decimal"
                      dir="ltr"
                      className="mt-0.5 w-full rounded-lg border border-white/15 bg-transparent px-2 py-1.5 text-[12px] font-bold text-[#eef6ea]"
                    />
                  </label>
                  <label className="block text-[10.5px] font-bold text-[#7f9a88]">
                    عدد الشهور
                    <input
                      value={draft.months}
                      onChange={(event) => {
                        const next = [...plans]
                        next[index] = { ...draft, months: event.target.value }
                        setPlans(next)
                      }}
                      inputMode="numeric"
                      dir="ltr"
                      className="mt-0.5 w-full rounded-lg border border-white/15 bg-transparent px-2 py-1.5 text-[12px] font-bold text-[#eef6ea]"
                    />
                  </label>
                </div>
                <input
                  value={draft.offer_note_ar}
                  onChange={(event) => {
                    const next = [...plans]
                    next[index] = { ...draft, offer_note_ar: event.target.value }
                    setPlans(next)
                  }}
                  placeholder="سطر العرض اللي يظهر للمحل"
                  className="mt-2 w-full max-w-2xl rounded-lg border border-white/15 bg-transparent px-2 py-1.5 text-[11.5px] text-[#cfe3d3] placeholder:text-[#5f7a6a]"
                />
                <label className="mt-2 block max-w-2xl text-[10.5px] font-bold text-[#7f9a88]">
                  اللي داخل في الباقة (سطر لكل حاجة)
                  <textarea
                    value={draft.features}
                    onChange={(event) => {
                      const next = [...plans]
                      next[index] = { ...draft, features: event.target.value }
                      setPlans(next)
                    }}
                    rows={Math.max(3, draft.features.split('\n').length)}
                    className="mt-0.5 w-full max-w-2xl rounded-lg border border-white/15 bg-transparent px-2 py-1.5 text-[11.5px] leading-relaxed text-[#cfe3d3]"
                  />
                </label>
                {/* Nothing to save: no button, just the word. The primary appears with the edit. */}
                {planIsDirty(draft) && (
                  <button
                    type="button"
                    disabled={busyId === `plan-${draft.code}`}
                    onClick={() => void savePlan(draft)}
                    className="mt-2 inline-flex min-h-9 w-full items-center justify-center rounded-full bg-[#8ee035] px-3 text-[11.5px] font-extrabold text-[#07170f] disabled:opacity-40"
                  >
                    {busyId === `plan-${draft.code}` ? 'بيتحفظ...' : 'احفظ التعديل'}
                  </button>
                )}
              </div>
            ))}
          </div>
        </ConsoleSection>

        <ConsoleSection
          icon={<Wallet className="h-4 w-4" aria-hidden="true" />}
          title="طرق الدفع"
          meta={`${channels.filter((channel) => channel.is_active).length} متاحة`}
          delay={120}
        >
          <p className="mb-2 text-[11px] leading-relaxed text-[#9fb8a8]">
            الرقم اللي بيظهر لصاحب المحل. طريقة من غير رقم متظهرش ليه، فمش ممكن حد يحوّل على حاجة فاضية.
          </p>
          <div className="space-y-2">
            {channels.map((draft, index) => (
              <div key={draft.method} className="max-w-2xl rounded-2xl border border-white/10 bg-white/[0.04] px-3 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-1.5 text-[12.5px] font-bold text-[#eef6ea]">
                    <Wallet className="h-3.5 w-3.5 shrink-0 text-[#8ee035]" aria-hidden="true" />
                    <input
                      value={draft.label_ar}
                      onChange={(event) => {
                        const next = [...channels]
                        next[index] = { ...draft, label_ar: event.target.value }
                        setChannels(next)
                      }}
                      className="min-w-0 rounded-lg border border-white/15 bg-transparent px-2 py-1.5 text-[12.5px] font-bold text-[#eef6ea]"
                    />
                  </span>
                  <label className="flex shrink-0 items-center gap-1.5 text-[11px] font-bold text-[#9fb8a8]">
                    <input
                      type="checkbox"
                      checked={draft.is_active}
                      onChange={(event) => {
                        const next = [...channels]
                        next[index] = { ...draft, is_active: event.target.checked }
                        setChannels(next)
                      }}
                    />
                    متاحة
                  </label>
                </div>
                <p className="mt-1 text-[10.5px] font-bold">
                  {draft.is_active && draft.account
                    ? <span className="rounded-full bg-[#8ee035]/15 px-2 py-0.5 text-[#c8f08a]">ده الرقم اللي المحلات بتحوّل عليه</span>
                    : <span className="text-[#7f9a88]">{draft.account ? 'مقفولة - مش بتظهر للمحلات' : 'من غير رقم - مش بتظهر للمحلات'}</span>}
                  {!channelIsDirty(draft) && <span className="ms-1.5 text-[10.5px] font-normal text-[#7f9a88]">· محفوظة</span>}
                </p>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <label className="block text-[10.5px] font-bold text-[#7f9a88]">
                    الرقم أو الحساب
                    <input
                      value={draft.account}
                      onChange={(event) => {
                        const next = [...channels]
                        next[index] = { ...draft, account: event.target.value }
                        setChannels(next)
                      }}
                      inputMode="numeric"
                      dir="ltr"
                      className="mt-0.5 w-full rounded-lg border border-white/15 bg-transparent px-2 py-1.5 text-[12.5px] font-extrabold tracking-wide text-[#c8f08a]"
                    />
                  </label>
                  <label className="block text-[10.5px] font-bold text-[#7f9a88]">
                    الاسم على الحساب
                    <input
                      value={draft.holder}
                      onChange={(event) => {
                        const next = [...channels]
                        next[index] = { ...draft, holder: event.target.value }
                        setChannels(next)
                      }}
                      className="mt-0.5 w-full rounded-lg border border-white/15 bg-transparent px-2 py-1.5 text-[12px] text-[#eef6ea]"
                    />
                  </label>
                </div>
                <input
                  value={draft.note_ar}
                  onChange={(event) => {
                    const next = [...channels]
                    next[index] = { ...draft, note_ar: event.target.value }
                    setChannels(next)
                  }}
                  placeholder="سطر توضيحي يظهر تحت الرقم"
                  className="mt-2 w-full rounded-lg border border-white/15 bg-transparent px-2 py-1.5 text-[11.5px] text-[#cfe3d3] placeholder:text-[#5f7a6a]"
                />
                {channelIsDirty(draft) && (
                  <button
                    type="button"
                    disabled={busyId === `channel-${draft.method}`}
                    onClick={() => void saveChannel(draft)}
                    className="mt-2 inline-flex min-h-9 w-full items-center justify-center rounded-full bg-[#8ee035] px-3 text-[11.5px] font-extrabold text-[#07170f] disabled:opacity-40"
                  >
                    {busyId === `channel-${draft.method}` ? 'بيتحفظ...' : 'احفظ التعديل'}
                  </button>
                )}
              </div>
            ))}
          </div>
        </ConsoleSection>
      </div>
      {/* The same three pages the shop owner reads before he transfers, here for the
          platform side, in the same quiet one-line row. */}
      <p className="mx-auto mt-2 flex max-w-5xl flex-wrap items-center gap-x-2 gap-y-1 px-3 pb-3 text-[11px] font-bold text-[#7f9a88]">
        <Link to="/terms" className="underline decoration-white/20 underline-offset-4">الشروط والأحكام</Link>
        <span aria-hidden="true">·</span>
        <Link to="/privacy" className="underline decoration-white/20 underline-offset-4">الخصوصية</Link>
        <span aria-hidden="true">·</span>
        <Link to="/refunds" className="underline decoration-white/20 underline-offset-4">سياسة الاسترجاع</Link>
      </p>
      <ProofViewer open={proof} onClose={() => setProof(null)} />
    </div>
  )
}
