import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Inbox, Store } from 'lucide-react'
import { getBaristaSession } from '../lib/baristaAuth'
import { amIPlatformAdmin } from '../lib/staff'
import {
  confirmPayment,
  pendingPayments,
  rejectPayment,
  subscribeToOrders,
  type PendingPayment,
} from '../lib/platform'
import { platformBoard } from '../lib/platformBoard'
import type { PlatformBoardData } from '../lib/platformBoard'
import { isSupabaseConfigured } from '../lib/supabase'
import { CONSOLE_PAGE, ConsoleGlow, ConsoleSection, ConsoleStyle, Num, count } from '../components/console'
import PlatformShopRows from '../components/PlatformShopRows'
import OfflineBanner from '../components/OfflineBanner'
import { loadAdminSnapshot, saveAdminSnapshot } from '../lib/adminCache'
import { looksOffline } from '../lib/adminQueue'
import { useOnlineRefresh } from '../hooks/useOnlineRefresh'
import TwoStepNotice from '../components/TwoStepNotice'
import { TwoStepError } from '../lib/security'
import PlatformNav from '../components/PlatformNav'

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

export default function PlatformPage() {
  const navigate = useNavigate()
  const [loading, setLoading] = useState(true)
  const [allowed, setAllowed] = useState(false)
  const [board, setBoard] = useState<PlatformBoardData | null>(null)
  const [error, setError] = useState<string | null>(null)
  // The payments waiting on him, with the decision answered on the line itself.
  const [decisions, setDecisions] = useState<PendingPayment[]>([])
  const [decisionError, setDecisionError] = useState<string | null>(null)
  const [answering, setAnswering] = useState<number | null>(null)
  const [live, setLive] = useState(false)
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

  // The pending decisions, read beside the board: they are the day's work.
  const loadDecisions = useCallback(async () => {
    try {
      setDecisions(await pendingPayments())
      setDecisionError(null)
    } catch (err) {
      setDecisionError(err instanceof TwoStepError ? err.message : 'تعذر تحميل الدفعات المستنية')
    }
  }, [])

  useEffect(() => {
    if (!allowed) return
    void loadDecisions()
  }, [allowed, loadDecisions])

  /** Confirms or refuses one payment where it sits, then takes it off the list. */
  async function answer(item: PendingPayment, approve: boolean) {
    setAnswering(item.payment_id)
    setDecisionError(null)
    try {
      if (approve) await confirmPayment(item.payment_id)
      else await rejectPayment(item.payment_id)
      setDecisions((all) => all.filter((x) => x.payment_id !== item.payment_id))
      void load()
    } catch (err) {
      setDecisionError(err instanceof TwoStepError ? err.message : approve ? 'تعذر تأكيد الدفعة' : 'تعذر رفض الدفعة')
    } finally {
      setAnswering(null)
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
  return (
    <div dir="rtl" className={`${CONSOLE_PAGE} pf-console${offline ? ' pf-not-live' : ''}`}>
      <ConsoleStyle />
      <ConsoleGlow />
      <PlatformNav onRefresh={() => void load()} />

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

        {error && <p className="mb-3 rounded-2xl border border-[#ff6b6b]/30 bg-[#ff6b6b]/10 px-4 py-3 text-sm text-[#ffb4b4]">{error}</p>}

        {/* No board, no page: a failed read never also paints zeros, an empty list or an
            empty state, because each of those would read as a fact the page did not get. */}
        {board && (<>


        {/* 1. How the platform is doing, in two numbers and a live line. */}
        <section className="pf-rise mb-3 w-full rounded-2xl border border-white/10 bg-white/[0.045] p-4 sm:w-fit" style={{ animationDelay: '40ms' }}>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-end gap-6 sm:gap-10">
              {[
                { label: 'محلات على المنصة', value: totals?.shops ?? shops.length, live: false },
                { label: 'بيشتغلوا النهارده', value: totals?.shops_using_today ?? 0, live: true },
                { label: 'جداد آخر ٣٠ يوم', value: totals?.shops_new_30d ?? 0, live: false },
              ].map((item) => (
                <div key={item.label}>
                  {/* Lime is the live accent: a zero in lime would say the opposite of zero. */}
                  <p className={`font-display text-[28px] font-extrabold leading-none ${item.live && item.value > 0 ? 'text-[#8ee035]' : 'text-white'}`}>
                    <Num value={item.value} format={count} />
                  </p>
                  <p className="mt-1.5 text-[10.5px] leading-4 text-white/50">{item.label}</p>
                </div>
              ))}
            </div>
            <span className="flex items-center gap-1.5 rounded-full border border-white/10 px-2.5 py-1 text-[10px] text-white/50">
              <span className={`h-2 w-2 rounded-full ${live ? 'pf-live bg-[#8ee035]' : 'bg-white/30'}`} aria-hidden="true" />
              {live ? 'بيتحدّث لوحده' : 'التحديث التلقائي مش شغال'}
            </span>
          </div>
        </section>

        {/* 2. Everything waiting on a decision, with the decision itself on the line. */}
        <ConsoleSection
          icon={<Inbox className="h-4 w-4" aria-hidden="true" />}
          title="محتاج قرارك"
          meta={decisions.length > 0 ? `${count(decisions.length)}` : 'مفيش حاجة مستنية'}
          delay={80}
        >
          {decisionError && <p className="mb-2 rounded-xl border border-[#ff9f1c]/30 bg-[#ff9f1c]/10 px-3 py-2 text-[12px] font-bold text-[#ffd7a1]">{decisionError}</p>}
          {!decisionError && decisions.length === 0 ? (
            <p className="px-1 py-2 text-[12px] leading-6 text-white/45">
              كل حاجة متجاوبة. مفيش دفعة مستنية من أي محل.
            </p>
          ) : decisionError ? null : (
            <div className="overflow-hidden rounded-2xl border border-white/10 bg-white/[0.045]">
              {decisions.map((item) => (
                <div key={item.payment_id} className="border-b border-white/10 px-3.5 py-3 last:border-b-0">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-[13.5px] font-bold text-white">{item.shop_name}</p>
                      <p className="mt-0.5 truncate text-[11px] text-white/50">
                        {item.plan_name_ar} · {count(item.amount_egp)} ج.م · {item.months === 1 ? 'شهر' : `${count(item.months)} شهور`}
                        {item.reference ? ` · ${item.reference}` : ''}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full border border-[#ff9f1c]/35 bg-[#ff9f1c]/10 px-2 py-0.5 text-[10.5px] font-bold text-[#ffd7a1]">دفعة مستنية</span>
                  </div>
                  <div className="mt-2.5 flex items-center gap-2">
                    <button
                      type="button"
                      disabled={answering === item.payment_id}
                      onClick={() => void answer(item, true)}
                      className="min-h-9 rounded-full bg-[#8ee035] px-4 text-[12px] font-extrabold text-[#07170f] disabled:opacity-50"
                    >
                      {answering === item.payment_id ? '...' : 'أكّد الدفع'}
                    </button>
                    <button
                      type="button"
                      disabled={answering === item.payment_id}
                      onClick={() => void answer(item, false)}
                      className="min-h-9 rounded-full border border-white/15 px-4 text-[12px] font-bold text-white/70 disabled:opacity-50"
                    >
                      ارفض
                    </button>
                    <Link to={`/platform/shop/${item.shop_id}`} className="ms-auto text-[11.5px] font-bold text-[#8ee035]">
                      افتح المحل
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </ConsoleSection>

        {/* 3. The shops, one row each: the day's list, not a report. */}
        <ConsoleSection
          icon={<Store className="h-4 w-4" aria-hidden="true" />}
          title="المحلات"
          delay={120}
        >
          <PlatformShopRows shops={shops} />
        </ConsoleSection>
        </>)}
      </div>
    </div>
  )
}
