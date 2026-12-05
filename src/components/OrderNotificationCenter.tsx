import { useCallback, useEffect, useRef, useState } from 'react'
import { BellRing, Check, ChevronLeft, Volume2, VolumeX, X } from 'lucide-react'
import { listOrders, subscribeToOrderFeed } from '../lib/orders'
import type { OrderWithItems } from '../types/order'
import { scopedGet, scopedSet } from '../lib/scopedStorage'

type Props = { orders?: OrderWithItems[] }
type Notice = { id: string; code: string; createdAt: string; total: number; table: number | null }

const SOUND_KEY = 'juice-menu-order-alert-sound'
const SEEN_ORDERS_KEY = 'juice-menu-seen-order-ids'

function readSeenOrderIds(): Set<string> {
  try { return new Set(JSON.parse(scopedGet(SEEN_ORDERS_KEY) || '[]') as string[]) } catch { return new Set() }
}

function saveSeenOrderIds(ids: Set<string>) {
  try { scopedSet(SEEN_ORDERS_KEY, JSON.stringify([...ids].slice(-500))) } catch { /* Storage is optional. */ }
}

function playAlert() {
  const AudioContextClass = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AudioContextClass) return
  const context = new AudioContextClass()
  const now = context.currentTime
  ;[880, 1174, 1568].forEach((frequency, index) => {
    const oscillator = context.createOscillator()
    const gain = context.createGain()
    oscillator.type = 'sine'
    oscillator.frequency.setValueAtTime(frequency, now + index * 0.13)
    gain.gain.setValueAtTime(0.0001, now + index * 0.13)
    gain.gain.exponentialRampToValueAtTime(0.28, now + index * 0.13 + 0.025)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + index * 0.13 + 0.22)
    oscillator.connect(gain)
    gain.connect(context.destination)
    oscillator.start(now + index * 0.13)
    oscillator.stop(now + index * 0.13 + 0.24)
  })
  window.setTimeout(() => void context.close(), 1200)
}

export default function OrderNotificationCenter({ orders: suppliedOrders }: Props) {
  const [fetchedOrders, setFetchedOrders] = useState<OrderWithItems[]>([])
  const [notices, setNotices] = useState<Notice[]>([])
  const [soundPanelOpen, setSoundPanelOpen] = useState(false)
  const [activeSwipe, setActiveSwipe] = useState<{ id: string; startX: number; deltaX: number; pointerId: number } | null>(null)
  const activeSwipeRef = useRef<{ id: string; startX: number; deltaX: number; pointerId: number } | null>(null)
  const [dismissedNotices, setDismissedNotices] = useState<Record<string, number>>({})
  const [soundEnabled, setSoundEnabled] = useState(() => {
    try { return scopedGet(SOUND_KEY) !== 'off' } catch { return true }
  })
  const [soundReady, setSoundReady] = useState(false)
  const knownIds = useRef<Set<string> | null>(null)
  const pendingSounds = useRef(0)
  const orders = suppliedOrders ?? fetchedOrders

  // The preference survives page reloads; browsers still require a user gesture
  // after each page load before Web Audio can play. Unlock silently on the
  // administrator's first interaction instead of asking them to toggle sound again.
  useEffect(() => {
    if (!soundEnabled || soundReady) return

    const unlockOnInteraction = () => {
      const AudioContextClass = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (AudioContextClass) {
        try {
          const context = new AudioContextClass()
          void context.resume().finally(() => { void context.close() })
        } catch {
          // The browser may not support or allow Web Audio in this context.
        }
      }

      setSoundReady(true)
      const count = pendingSounds.current
      pendingSounds.current = 0
      for (let i = 0; i < Math.min(count, 8); i += 1) {
        window.setTimeout(playAlert, (i + 1) * 450)
      }
      window.removeEventListener('pointerdown', unlockOnInteraction)
      window.removeEventListener('keydown', unlockOnInteraction)
    }

    window.addEventListener('pointerdown', unlockOnInteraction)
    window.addEventListener('keydown', unlockOnInteraction)
    return () => {
      window.removeEventListener('pointerdown', unlockOnInteraction)
      window.removeEventListener('keydown', unlockOnInteraction)
    }
  }, [soundEnabled, soundReady])

  const refresh = useCallback(async () => {
    try { setFetchedOrders(await listOrders()) } catch { /* Keep the current screen usable during brief network errors. */ }
  }, [])

  useEffect(() => {
    if (suppliedOrders) return
    let active = true
    void refresh()
    const unsubscribe = subscribeToOrderFeed(() => { if (active) void refresh() })
    const poll = window.setInterval(() => { if (active) void refresh() }, 15000)
    return () => { active = false; unsubscribe(); window.clearInterval(poll) }
  }, [refresh, suppliedOrders])

  useEffect(() => {
    if (!orders.length) return
    if (knownIds.current === null) {
      const saved = readSeenOrderIds()
      // First-time setup establishes a baseline; later logins detect orders created since last visit.
      if (saved.size === 0) {
        const initialIds = new Set(orders.map((order) => order.id))
        knownIds.current = initialIds
        saveSeenOrderIds(initialIds)
        return
      }
      knownIds.current = saved
    }

    const freshOrders = orders
      .filter((order) => !knownIds.current?.has(order.id))
      .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
    if (!freshOrders.length) return

    const nextKnown = new Set(knownIds.current)
    freshOrders.forEach((order) => nextKnown.add(order.id))
    knownIds.current = nextKnown
    saveSeenOrderIds(nextKnown)
    setNotices((current) => {
      const existing = new Set(current.map((item) => item.id))
      const added = freshOrders.filter((order) => !existing.has(order.id)).map((order) => ({
        id: order.id,
        code: order.display_code,
        createdAt: order.created_at,
        total: order.total_amount,
        // The table is what the barista acts on; the code alone means looking it up.
        table: order.table_number ?? null,
      }))
      return [...added, ...current].slice(0, 8)
    })
    if (soundEnabled) {
      pendingSounds.current += freshOrders.length
      if (soundReady) {
        const count = pendingSounds.current
        pendingSounds.current = 0
        for (let i = 0; i < Math.min(count, 8); i += 1) window.setTimeout(playAlert, i * 450)
      }
    }
  }, [orders, soundEnabled, soundReady])

  function toggleSound() {
    if (!soundEnabled) {
      setSoundEnabled(true)
      setSoundReady(true)
      try { scopedSet(SOUND_KEY, 'on') } catch { /* Storage is optional. */ }
      playAlert()
      const count = pendingSounds.current
      pendingSounds.current = 0
      for (let i = 0; i < Math.min(count, 8); i += 1) window.setTimeout(playAlert, (i + 1) * 450)
      return
    }
    if (!soundReady) {
      // The explicit sound-control click unlocks audio and plays a test tone.
      setSoundReady(true)
      playAlert()
      const count = pendingSounds.current
      pendingSounds.current = 0
      for (let i = 0; i < Math.min(count, 8); i += 1) window.setTimeout(playAlert, (i + 1) * 450)
      return
    }
    setSoundEnabled(false)
    try { scopedSet(SOUND_KEY, 'off') } catch { /* Storage is optional. */ }
    pendingSounds.current = 0
  }

  function dismissNotice(id: string) {
    setNotices((current) => current.filter((item) => item.id !== id))
  }

  return (
    <>
      {/* Always-visible slim side handle; opens the sound controls on demand. */}
      <div className="fixed right-0 top-[52%] z-[120] -translate-y-1/2 sm:top-[30%]" dir="rtl">
        <button
          type="button"
          onClick={() => setSoundPanelOpen((open) => !open)}
          aria-label="إعدادات صوت إشعارات الطلبات"
          title="صوت إشعارات الطلبات"
          className={`group flex h-12 w-7 items-center justify-center rounded-l-xl sm:h-16 sm:w-9 border border-r-0 border-white/20 shadow-md backdrop-blur-sm transition-all duration-200 hover:w-11 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${soundEnabled ? 'bg-emerald-800/55 text-white' : 'bg-slate-700/55 text-white'}`}
        >
          {soundEnabled ? <Volume2 className="h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true" /> : <VolumeX className="h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true" />}
          <span className="absolute -left-1 -top-1 h-3 w-3 rounded-full border-2 border-white bg-amber-400" />
        </button>
        {soundPanelOpen && (
          <div className="absolute right-0 top-[4.5rem] w-64 rounded-l-2xl border border-emerald-900/15 bg-white p-4 text-right text-brand-17 shadow-2xl" dir="rtl">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {soundEnabled ? <Volume2 className="h-5 w-5 text-emerald-700" /> : <VolumeX className="h-5 w-5 text-slate-500" />}
                <p className="text-sm font-extrabold">صوت الطلبات الجديدة</p>
              </div>
              <button type="button" onClick={() => setSoundPanelOpen(false)} aria-label="إغلاق إعدادات الصوت" className="rounded-lg p-1 hover:bg-slate-100"><X className="h-4 w-4" /></button>
            </div>
            <p className="mb-3 text-xs leading-5 text-slate-600">
              {soundEnabled ? soundReady ? 'الصوت مفعّل وسيظل اختيارك محفوظًا عند مغادرة الصفحة والعودة إليها.' : 'الصوت مفعّل ومحفوظ. سيبدأ التشغيل تلقائيًا بعد أول تفاعل لك مع الصفحة.' : 'الصوت مكتوم. فعّله لسماع تنبيهات الطلبات.'}
            </p>
            <button type="button" onClick={toggleSound} className={`flex min-h-10 w-full items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-bold text-white ${soundEnabled && soundReady ? 'bg-slate-700 hover:bg-slate-800' : 'bg-emerald-700 hover:bg-emerald-800'}`}>
              {soundEnabled && soundReady ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              {soundEnabled && soundReady ? 'كتم الصوت' : 'تفعيل الصوت وتجربته'}
            </button>
            {pendingSounds.current > 0 && <p className="mt-2 text-xs font-bold text-amber-700">يوجد {pendingSounds.current} تنبيه صوتي بانتظار التفعيل</p>}
          </div>
        )}
      </div>

      {notices.length > 0 && (
        <div className="pointer-events-none fixed inset-x-3 top-4 z-[110] mx-auto flex max-h-[80vh] max-w-md flex-col gap-3 overflow-y-auto touch-pan-y sm:inset-x-4" dir="rtl" aria-live="assertive">
          {notices.map((notice) => (
            <div
              key={notice.id}
              className="order-alert-enter pointer-events-auto relative shrink-0 select-none overflow-hidden rounded-2xl border border-amber-200/60 bg-accent-98 text-brand-17 shadow-2xl shadow-black/25 touch-pan-y"
              role="status"
              style={{
                transform: dismissedNotices[notice.id]
                  ? `translate3d(${dismissedNotices[notice.id] * 120}%, 0, 0)`
                  : activeSwipe?.id === notice.id
                    ? `translate3d(${activeSwipe.deltaX}px, 0, 0)`
                    : undefined,
                opacity: dismissedNotices[notice.id] ? 0 : activeSwipe?.id === notice.id ? Math.max(0.45, 1 - Math.abs(activeSwipe.deltaX) / 320) : 1,
                transition: activeSwipe?.id === notice.id ? 'none' : 'transform 220ms cubic-bezier(.2,.8,.2,1), opacity 220ms ease',
                willChange: activeSwipe?.id === notice.id || Boolean(dismissedNotices[notice.id]) ? 'transform, opacity' : undefined,
              }}
              onPointerDown={(event) => {
                if (event.button !== 0) return
                const swipe = { id: notice.id, startX: event.clientX, deltaX: 0, pointerId: event.pointerId }
                activeSwipeRef.current = swipe
                event.currentTarget.setPointerCapture(event.pointerId)
                setActiveSwipe(swipe)
              }}
              onPointerMove={(event) => {
                const current = activeSwipeRef.current
                if (!current || current.id !== notice.id || current.pointerId !== event.pointerId) return
                const next = { ...current, deltaX: event.clientX - current.startX }
                activeSwipeRef.current = next
                setActiveSwipe(next)
              }}
              onPointerUp={(event) => {
                const current = activeSwipeRef.current
                if (!current || current.id !== notice.id || current.pointerId !== event.pointerId) return
                const deltaX = event.clientX - current.startX
                activeSwipeRef.current = null
                setActiveSwipe(null)
                if (Math.abs(deltaX) > 64) {
                  setDismissedNotices((items) => ({ ...items, [notice.id]: deltaX > 0 ? 1 : -1 }))
                  window.setTimeout(() => {
                    dismissNotice(notice.id)
                    setDismissedNotices((items) => { const next = { ...items }; delete next[notice.id]; return next })
                  }, 220)
                }
              }}
              onPointerCancel={(event) => {
                if (activeSwipeRef.current?.id === notice.id && activeSwipeRef.current.pointerId === event.pointerId) {
                  activeSwipeRef.current = null
                  setActiveSwipe(null)
                }
              }}
              onLostPointerCapture={(event) => {
                if (activeSwipeRef.current?.id === notice.id && activeSwipeRef.current.pointerId === event.pointerId) {
                  activeSwipeRef.current = null
                  setActiveSwipe(null)
                }
              }}
            >
              <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-l from-emerald-600 via-amber-400 to-orange-500" />
              <div className="flex items-start gap-3 p-4">
                <div className="relative mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800">
                  <BellRing className="h-5 w-5" aria-hidden="true" />
                  <span className="absolute -right-1 -top-1 h-3 w-3 animate-ping rounded-full bg-orange-400 opacity-70" />
                  <span className="absolute -right-1 -top-1 h-3 w-3 rounded-full border-2 border-white bg-orange-500" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-display text-base font-extrabold">وصل طلب جديد!</p>
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">طلب جديد</span>
                  </div>
                  <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-36">
                    <span>رقم الطلب <b dir="ltr" className="font-mono text-accent-ink-38">{notice.code}</b></span>
                    {notice.table ? (
                      <span className="rounded-md bg-emerald-700 px-2 py-0.5 text-[12px] font-extrabold text-white">طاولة {notice.table}</span>
                    ) : null}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-43b">
                    <span>{new Date(notice.createdAt).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}</span>
                    <span className="font-bold text-brand-17">{notice.total} ج.م</span>
                  </div>
                </div>
                <button type="button" onPointerDown={(event) => event.stopPropagation()} onClick={() => dismissNotice(notice.id)} aria-label="إغلاق التنبيه" className="rounded-full p-2 text-muted-47 transition hover:bg-black/5 hover:text-brand-17"><X className="h-4 w-4" aria-hidden="true" /></button>
              </div>
              <div className="flex items-center gap-2 border-t border-line-88 bg-paper-95b px-4 py-2 text-[11px] text-muted-43b">
                <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                <span>اسحب الإشعار يمينًا أو يسارًا لإخفائه</span>
                <span className="mr-auto flex items-center gap-1 text-emerald-800"><ChevronLeft className="h-3 w-3" /> {notices.length} إشعار</span>
              </div>
            </div>
          ))}
        </div>
      )}
      <style>{`@keyframes order-alert-enter { from { opacity: 0; transform: translateY(-12px) scale(.98); } to { opacity: 1; transform: translateY(0) scale(1); } } .order-alert-enter { animation: order-alert-enter .28s ease-out both; } @media (prefers-reduced-motion: reduce) { .order-alert-enter { animation: none; } }`}</style>
    </>
  )
}
