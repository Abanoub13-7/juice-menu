import { createPortal } from 'react-dom'
import { useCallback, useEffect, useRef, useState } from 'react'
import { BellRing, Check, ChevronLeft, Volume2, VolumeX, X } from 'lucide-react'
import { listOrders, subscribeToOrderFeed } from '../lib/orders'
import type { OrderWithItems } from '../types/order'
import { scopedGet, scopedSet } from '../lib/scopedStorage'

type Props = { orders?: OrderWithItems[] }
type Notice = { id: string; code: string; createdAt: string; total: number; table: number | null; count?: number }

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

/** True when the phone asks for less motion: the alert then arrives and leaves
 *  without travelling, instead of animating. */
function usePrefersReducedMotion() {
  const [reduce, setReduce] = useState(false)
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)')
    const sync = () => setReduce(query.matches)
    sync()
    query.addEventListener('change', sync)
    return () => query.removeEventListener('change', sync)
  }, [])
  return reduce
}

type Swipe = { id: string; deltaX: number; dragging: boolean; pointerId: number }

export default function OrderNotificationCenter({ orders: suppliedOrders }: Props) {
  const [fetchedOrders, setFetchedOrders] = useState<OrderWithItems[]>([])
  const [notices, setNotices] = useState<Notice[]>([])
  const [soundPanelOpen, setSoundPanelOpen] = useState(false)
  // The control is rendered into the staff header, so it is always one tap away
  // without a floating button covering an order card.
  const [headerSlot, setHeaderSlot] = useState<HTMLElement | null>(null)
  const [panelPos, setPanelPos] = useState<{ top: number; left: number } | null>(null)
  const chipRef = useRef<HTMLButtonElement | null>(null)
  const [activeSwipe, setActiveSwipe] = useState<Swipe | null>(null)
  // The finger's own speed, so a quick flick carries the alert away even when it
  // has not travelled far. Smoothed over the last few samples, never a single one.
  const swipeRef = useRef<{ id: string; startX: number; lastX: number; lastT: number; velocity: number; pointerId: number } | null>(null)
  const settleTimer = useRef<number | null>(null)
  const reduceMotion = usePrefersReducedMotion()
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
      // One card per order is right when one order lands. A browser that has been
      // away comes back to several at once, and a stack of them covers the page, so
      // a batch arrives as one card that says how many and shows the newest.
      const added = freshOrders.length > 2
        ? [{
            id: `summary-${freshOrders[0].id}-${freshOrders.length}`,
            code: freshOrders[freshOrders.length - 1].display_code,
            createdAt: freshOrders[freshOrders.length - 1].created_at,
            total: freshOrders.reduce((sum, order) => sum + Number(order.total_amount || 0), 0),
            table: null,
            count: freshOrders.length,
          }]
        : freshOrders.filter((order) => !existing.has(order.id)).map((order) => ({
            id: order.id,
            code: order.display_code,
            createdAt: order.created_at,
            total: order.total_amount,
            // The table is what the barista acts on; the code alone means looking it up.
            table: order.table_number ?? null,
          }))
      return [...added, ...current].slice(0, 3)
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

  function toggleSoundPanel() {
    if (soundPanelOpen) {
      setSoundPanelOpen(false)
      return
    }
    const rect = chipRef.current?.getBoundingClientRect()
    if (rect) setPanelPos({ top: rect.bottom + 6, left: Math.max(8, Math.min(Math.round(rect.left), window.innerWidth - 264)) })
    setSoundPanelOpen(true)
  }

  useEffect(() => {
    const find = () => setHeaderSlot(document.getElementById('alert-sound-slot'))
    find()
    const timer = window.setTimeout(find, 400)
    return () => window.clearTimeout(timer)
  }, [])

  function dismissNotice(id: string) {
    setNotices((current) => current.filter((item) => item.id !== id))
    setDismissedNotices((items) => { const next = { ...items }; delete next[id]; return next })
  }

  /** Leaves the way a phone notification does: a smooth slide out, then gone. */
  function dismissWithMotion(id: string, direction: 1 | -1) {
    if (reduceMotion) {
      dismissNotice(id)
      return
    }
    setDismissedNotices((items) => ({ ...items, [id]: direction }))
    window.setTimeout(() => dismissNotice(id), 320)
  }

  /** Back to rest when the drag was not enough to count. */
  function settleBack(id: string, pointerId: number) {
    setActiveSwipe({ id, deltaX: 0, dragging: false, pointerId })
    if (settleTimer.current) window.clearTimeout(settleTimer.current)
    settleTimer.current = window.setTimeout(() => {
      setActiveSwipe((current) => (current && current.id === id ? null : current))
      settleTimer.current = null
    }, 420)
  }

  return (
    <>
      {/* The alert-sound control lives in the staff header so it is always one tap
          away without a floating button covering an order card. */}
      {headerSlot ? createPortal(
        <>
          <button
            ref={chipRef}
            type="button"
            onClick={toggleSoundPanel}
            aria-label={soundEnabled ? 'صوت إشعارات الطلبات مفعّل' : 'صوت إشعارات الطلبات مكتوم'}
            title={soundEnabled ? 'صوت إشعارات الطلبات مفعّل' : 'صوت إشعارات الطلبات مكتوم'}
            aria-expanded={soundPanelOpen}
            className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#e5ded1] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${soundEnabled ? 'text-[#667367]' : 'text-clay-500'}`}
          >
            {soundEnabled ? <Volume2 className="h-4 w-4" aria-hidden="true" /> : <VolumeX className="h-4 w-4" aria-hidden="true" />}
            {!soundEnabled && <span className="absolute -left-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-amber-400" aria-hidden="true" />}
          </button>
          {soundPanelOpen && panelPos && (
            <div style={{ top: panelPos.top, left: panelPos.left }} className="fixed z-[130] w-64 rounded-2xl border border-emerald-900/15 bg-white p-4 text-right text-brand-17 shadow-2xl" dir="rtl">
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
        </>,
        headerSlot,
      ) : null}

      {notices.length > 0 && (
        <div className="pointer-events-none fixed inset-x-3 top-4 z-[110] mx-auto flex max-h-[80vh] max-w-md flex-col gap-3 overflow-y-auto touch-pan-y sm:inset-x-4" dir="rtl" aria-live="assertive">
          {notices.map((notice) => (
            <div
              key={notice.id}
              className="order-alert-enter pointer-events-auto relative shrink-0 select-none overflow-hidden rounded-2xl border border-amber-200/60 bg-accent-98 text-brand-17 shadow-2xl shadow-black/25 touch-pan-y"
              role="status"
              style={{
                transform: dismissedNotices[notice.id]
                  ? `translate3d(${dismissedNotices[notice.id] * 110}%, 0, 0)`
                  : activeSwipe?.id === notice.id
                    ? `translate3d(${activeSwipe.deltaX}px, 0, 0)`
                    : undefined,
                opacity: dismissedNotices[notice.id] ? 0 : 1,
                // Under the finger the alert tracks it exactly; released, it either glides
                // back to rest or continues off the screen. No overshoot, no bounce.
                transition: reduceMotion
                  ? 'none'
                  : activeSwipe?.id === notice.id && activeSwipe.dragging
                    ? 'none'
                    : dismissedNotices[notice.id]
                      ? 'transform 300ms cubic-bezier(.32,.72,0,1), opacity 260ms ease-out'
                      : 'transform 340ms cubic-bezier(.22,1,.36,1)',
                willChange: activeSwipe?.id === notice.id || dismissedNotices[notice.id] ? 'transform, opacity' : undefined,
              }}
              onPointerDown={(event) => {
                if (event.button !== 0) return
                const now = performance.now()
                swipeRef.current = {
                  id: notice.id,
                  startX: event.clientX,
                  lastX: event.clientX,
                  lastT: now,
                  velocity: 0,
                  pointerId: event.pointerId,
                }
                event.currentTarget.setPointerCapture(event.pointerId)
                if (settleTimer.current) { window.clearTimeout(settleTimer.current); settleTimer.current = null }
                setActiveSwipe({ id: notice.id, deltaX: 0, dragging: true, pointerId: event.pointerId })
              }}
              onPointerMove={(event) => {
                const current = swipeRef.current
                if (!current || current.id !== notice.id || current.pointerId !== event.pointerId) return
                const now = performance.now()
                const elapsed = now - current.lastT
                if (elapsed > 0) {
                  // A moving average, so one jittery sample cannot fling the alert away.
                  const instant = (event.clientX - current.lastX) / elapsed
                  current.velocity = current.velocity * 0.7 + instant * 0.3
                  current.lastX = event.clientX
                  current.lastT = now
                }
                setActiveSwipe({ id: notice.id, deltaX: event.clientX - current.startX, dragging: true, pointerId: event.pointerId })
              }}
              onPointerUp={(event) => {
                const current = swipeRef.current
                if (!current || current.id !== notice.id || current.pointerId !== event.pointerId) return
                const deltaX = event.clientX - current.startX
                const velocity = current.velocity
                const width = event.currentTarget.getBoundingClientRect().width || 320
                swipeRef.current = null
                const direction: 1 | -1 = deltaX === 0 ? (velocity >= 0 ? 1 : -1) : deltaX > 0 ? 1 : -1
                const flung = Math.abs(velocity) > 0.45 && velocity * direction > 0 && Math.abs(deltaX) > 16
                const travelled = Math.abs(deltaX) > Math.min(120, width * 0.32)
                if (flung || travelled) {
                  setActiveSwipe(null)
                  dismissWithMotion(notice.id, direction)
                } else {
                  settleBack(notice.id, event.pointerId)
                }
              }}
              onPointerCancel={(event) => {
                if (swipeRef.current?.id === notice.id && swipeRef.current.pointerId === event.pointerId) {
                  swipeRef.current = null
                  settleBack(notice.id, event.pointerId)
                }
              }}
              onLostPointerCapture={(event) => {
                if (swipeRef.current?.id === notice.id && swipeRef.current.pointerId === event.pointerId) {
                  swipeRef.current = null
                  settleBack(notice.id, event.pointerId)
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
                    <p className="font-display text-base font-extrabold">{notice.count && notice.count > 1 ? `وصلت ${notice.count} طلبات جديدة` : 'وصل طلب جديد!'}</p>
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">{notice.count && notice.count > 1 ? 'دفعة واحدة' : 'طلب جديد'}</span>
                  </div>
                  <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-36">
                    <span>{notice.count && notice.count > 1 ? 'آخر طلب' : 'رقم الطلب'} <b dir="ltr" className="font-mono text-accent-ink-38">{notice.code}</b></span>
                    {notice.table ? (
                      <span className="rounded-md bg-emerald-700 px-2 py-0.5 text-[12px] font-extrabold text-white">طاولة {notice.table}</span>
                    ) : null}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-43b">
                    <span>{new Date(notice.createdAt).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}</span>
                    <span className="font-bold text-brand-17">{notice.total} ج.م</span>
                  </div>
                </div>
                <button type="button" onPointerDown={(event) => event.stopPropagation()} onClick={() => dismissWithMotion(notice.id, 1)} aria-label="إغلاق التنبيه" className="rounded-full p-2 text-muted-47 transition hover:bg-black/5 hover:text-brand-17"><X className="h-4 w-4" aria-hidden="true" /></button>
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
      <style>{`@keyframes order-alert-enter { from { opacity: 0; transform: translate3d(0, -14px, 0); } to { opacity: 1; transform: translate3d(0, 0, 0); } } /* backwards, not both: once the alert has arrived the inline transform owns it,
   so the card can follow a finger. */ .order-alert-enter { animation: order-alert-enter 340ms cubic-bezier(.22,1,.36,1) backwards; } @media (prefers-reduced-motion: reduce) { .order-alert-enter { animation: none; } }`}</style>
    </>
  )
}
