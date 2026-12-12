import { useCallback, useEffect, useRef, useState } from 'react'
import { BellRing, Check, ChevronLeft, X } from 'lucide-react'
import { listOrders, subscribeToOrderFeed } from '../lib/orders'
import type { OrderWithItems } from '../types/order'
import { scopedGet, scopedSet } from '../lib/scopedStorage'
import { alertSoundOn, alertSoundRunning, onAlertSoundChange, playAlertChime, unlockAlertSound } from '../lib/alertSound'
import { newOrdersPhrase } from './console'
import { setOrderAlertVisible } from '../lib/liveNotice'

type Props = { orders?: OrderWithItems[] }
type Notice = { id: string; code: string; createdAt: string; total: number; table: number | null; count?: number }

const SEEN_ORDERS_KEY = 'juice-menu-seen-order-ids'

/** How recent an order has to be to count as an arrival worth a card and a chime. */
const ARRIVAL_WINDOW_MS = 15 * 60 * 1000

function readSeenOrderIds(): Set<string> {
  try { return new Set(JSON.parse(scopedGet(SEEN_ORDERS_KEY) || '[]') as string[]) } catch { return new Set() }
}

function saveSeenOrderIds(ids: Set<string>) {
  try { scopedSet(SEEN_ORDERS_KEY, JSON.stringify([...ids].slice(-500))) } catch { /* Storage is optional. */ }
}

/** How far apart the three chimes of one arrival are. Close enough to read as one
 *  repeated alert and to be over in about two seconds, instead of the slow ring that
 *  ran for nearly four. */
const RING_GAP_MS = 650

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


/** Stamps the moment the board actually alerted, so the gap from the row landing to
 *  the sound is a number instead of an impression. Best effort: it never blocks a ring. */
function reportShown(orderId?: string) {
  const url = import.meta.env.VITE_SUPABASE_URL
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY
  if (!orderId || !url || !key) return
  void fetch(`${url}/rest/v1/rpc/push_trace_log`, {
    method: 'POST',
    headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ p_order_id: orderId, p_hop: 'page_shown' }),
  }).catch(() => undefined)
}

export default function OrderNotificationCenter({ orders: suppliedOrders }: Props) {
  const [fetchedOrders, setFetchedOrders] = useState<OrderWithItems[]>([])
  const [notices, setNotices] = useState<Notice[]>([])
  const [activeSwipe, setActiveSwipe] = useState<Swipe | null>(null)
  // The finger's own speed, so a quick flick carries the alert away even when it
  // has not travelled far. Smoothed over the last few samples, never a single one.
  const swipeRef = useRef<{ id: string; startX: number; lastX: number; lastT: number; velocity: number; pointerId: number } | null>(null)
  const settleTimer = useRef<number | null>(null)
  const reduceMotion = usePrefersReducedMotion()
  const [dismissedNotices, setDismissedNotices] = useState<Record<string, number>>({})
  // Told to the rest of the page, so the «رجع النت» line stands down while an order card
  // is on screen: two cards at once is one card too many.
  const alertOnScreen = notices.length > 0
  useEffect(() => {
    if (!alertOnScreen) return
    setOrderAlertVisible(true)
    return () => setOrderAlertVisible(false)
  }, [alertOnScreen])
  // The sound preference is shared with the header's alert button, so a tap there is
  // heard here without a reload.
  const [soundEnabled, setSoundEnabled] = useState(alertSoundOn)
  useEffect(() => onAlertSoundChange(setSoundEnabled), [])
  const [soundReady, setSoundReady] = useState(false)
  const knownIds = useRef<Set<string> | null>(null)
  const pendingSounds = useRef(0)
  const orders = suppliedOrders ?? fetchedOrders

  // The ring: one arrival plays the chime three times, spaced out. It stops the moment
  // the person opens that order, swipes its alert away, or mutes the sound - a chime
  // that keeps going after the order is on screen is noise, not an alert.
  const ringTimers = useRef<number[]>([])
  const ringingFor = useRef<string[]>([])

  const stopRinging = useCallback(() => {
    ringTimers.current.forEach((timer) => window.clearTimeout(timer))
    ringTimers.current = []
    ringingFor.current = []
  }, [])

  // A short buzz with the first chime, for the case the silent notification covers: the
  // board is on screen and the person is looking at it. Android only - iOS Safari has no
  // navigator.vibrate - and it never throws, because an alert is worth more than a buzz.
  const buzz = useCallback(() => {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate([0, 120, 90, 120])
      }
    } catch {
      /* a device that will not buzz still rings */
    }
  }, [])

  const ringThrice = useCallback((orderIds: string[]) => {
    stopRinging()
    ringingFor.current = orderIds
    for (let index = 0; index < 3; index += 1) {
      ringTimers.current.push(window.setTimeout(() => {
        if (index === 0) buzz()
        playAlertChime()
      }, index * RING_GAP_MS))
    }
  }, [stopRinging, buzz])

  useEffect(() => stopRinging, [stopRinging])

  // When the last ring started. A push rings the board the instant it lands; the feed
  // then notices the same order a moment later, and must not ring for it again.
  const lastRingAt = useRef(0)

  // The push worker tells this page the moment an order lands, so the chime and the
  // phone's notification are one event instead of two a second apart.
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; orderId?: string | null } | null
      if (data?.type !== 'order-alert') return
      // The sound is attempted whatever the audio context's state was a moment ago:
      // the chime module resumes it itself. Waiting for a previous gesture to have
      // been recorded is what made the sound arrive long after the banner.
      if (!soundEnabled) return
      // The board's own feed can notice the same order before the push lands, and it
      // rings from there. One order is one sound: a chime already playing is not
      // interrupted by a second one arriving a second later.
      if (Date.now() - lastRingAt.current < 4000) return
      ringThrice([])
      lastRingAt.current = Date.now()
      reportShown(typeof data.orderId === 'string' ? data.orderId : undefined)
    }
    navigator.serviceWorker.addEventListener('message', onMessage)
    return () => navigator.serviceWorker.removeEventListener('message', onMessage)
  }, [ringThrice, soundEnabled, soundReady])

  // The worker keeps its own note of whether this board can ring, so it knows whether
  // the phone's sound would be a second sound or the only one.
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return
    // Only claim the ring when this page can actually make it: the tab has to be the
    // one on screen and the audio unlocked. A phone with the screen off, another app in
    // front, or a browser that has suspended Web Audio cannot chime, and a silent
    // notification followed by a chime a minute later is worse than the phone's own
    // sound at the right moment. Anything short of that leaves the sound to the phone.
    const canRing = () => soundEnabled && alertSoundRunning() && document.hasFocus() && document.visibilityState === 'visible'
    const announce = () => {
      // Coming back to the tab is a fresh chance to wake the audio context, and the
      // state the worker is told about has to be the state after that attempt.
      if (document.visibilityState === 'visible') unlockAlertSound()
      setSoundReady(alertSoundRunning())
      void navigator.serviceWorker.ready
        .then((registration) => registration.active?.postMessage({ type: 'alert-ready', ready: canRing() }))
        .catch(() => undefined)
    }
    announce()
    // Resuming is asynchronous: say it again on the next tick, once the context has
    // had its chance to leave 'suspended'.
    const settle = window.setTimeout(announce, 250)
    // A heartbeat, because the worker keeps this note and the browser stops an idle
    // worker: a note that is never refreshed goes stale and the next order would take
    // the phone's own sound on top of the chime.
    const beat = window.setInterval(() => {
      if (document.visibilityState === 'visible') announce()
    }, 20000)
    document.addEventListener('visibilitychange', announce)
    window.addEventListener('focus', announce)
    window.addEventListener('blur', announce)
    return () => {
      window.clearTimeout(settle)
      window.clearInterval(beat)
      document.removeEventListener('visibilitychange', announce)
      window.removeEventListener('focus', announce)
      window.removeEventListener('blur', announce)
    }
  }, [soundEnabled])

  // The preference survives page reloads; browsers still require a user gesture
  // after each page load before Web Audio can play. Unlock silently on the
  // administrator's first interaction instead of asking them to toggle sound again.
  useEffect(() => {
    if (!soundEnabled || soundReady) return

    // Any interaction counts, not only the two this used to listen for: a tap on the
    // page, a scroll fling, a key. The listeners stay until the context is really
    // running, so a first gesture that the browser still refused is not the last one.
    const unlockOnInteraction = () => {
      unlockAlertSound()
      window.setTimeout(() => {
        if (!alertSoundRunning()) return
        setSoundReady(true)
        const count = pendingSounds.current
        pendingSounds.current = 0
        // Orders that landed while the browser still blocked audio: ring once now.
        if (count > 0) ringThrice([])
        detach()
      }, 60)
    }
    const detach = () => {
      window.removeEventListener('pointerdown', unlockOnInteraction)
      window.removeEventListener('touchstart', unlockOnInteraction)
      window.removeEventListener('click', unlockOnInteraction)
      window.removeEventListener('keydown', unlockOnInteraction)
    }
    window.addEventListener('pointerdown', unlockOnInteraction)
    window.addEventListener('touchstart', unlockOnInteraction)
    window.addEventListener('click', unlockOnInteraction)
    window.addEventListener('keydown', unlockOnInteraction)
    return () => { detach() }
  }, [ringThrice, soundEnabled, soundReady])

  const refresh = useCallback(async () => {
    try { setFetchedOrders(await listOrders()) } catch { /* Keep the current screen usable during brief network errors. */ }
  }, [])

  useEffect(() => {
    if (suppliedOrders) return
    let active = true
    void refresh()
    // One feed, one cadence: the feed itself refreshes the instant a push lands and
    // polls underneath it, so a second slower poll here was only extra traffic.
    const unsubscribe = subscribeToOrderFeed(() => { if (active) void refresh() })
    return () => { active = false; unsubscribe() }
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

    // An arrival is an order that just happened. Anything older that this phone has no
    // record of is a backlog, not news: after the site's data was cleared the board
    // announced sixteen orders from the day before as if they had just come in. They
    // are added to the known list below and never raised.
    const arrivalCutoff = Date.now() - ARRIVAL_WINDOW_MS
    const unseen = orders.filter((order) => !knownIds.current?.has(order.id))
    const freshOrders = unseen
      .filter((order) => new Date(order.created_at).getTime() >= arrivalCutoff)
      .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
    if (unseen.length && !freshOrders.length) {
      // Quietly take the backlog into the known list so it stops being "unseen".
      const nextKnown = new Set(knownIds.current)
      unseen.forEach((order) => nextKnown.add(order.id))
      knownIds.current = nextKnown
      saveSeenOrderIds(nextKnown)
      return
    }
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
      // The push already rang for an arrival it announced seconds ago; ringing again
      // here is the second sound he hears on top of the first.
      if (Date.now() - lastRingAt.current < 5000) {
        // nothing to do: this arrival was heard when the notification landed
      } else {
        // Ring now, whether or not a gesture has unlocked audio yet: the chime resumes
        // the context itself, and a locked one is retried on the next interaction.
        ringThrice(freshOrders.map((order) => order.id))
        reportShown(freshOrders[freshOrders.length - 1]?.id)
        if (!alertSoundRunning()) pendingSounds.current += freshOrders.length
      }
    }
  }, [orders, ringThrice, soundEnabled, soundReady])

  // The console announces the order it just opened, so the ring stops there instead
  // of running out its three chimes behind an order that is already on screen.
  useEffect(() => {
    const onOrderOpened = (event: Event) => {
      const orderId = (event as CustomEvent<{ orderId?: string }>).detail?.orderId
      if (!orderId) return
      if (ringingFor.current.length && !ringingFor.current.includes(orderId)) return
      stopRinging()
      setNotices((current) => current.filter((item) => item.id !== orderId && !(item.count && item.count > 1)))
    }
    window.addEventListener('order-alert-opened', onOrderOpened)
    return () => window.removeEventListener('order-alert-opened', onOrderOpened)
  }, [stopRinging])

  function dismissNotice(id: string) {
    if (ringingFor.current.includes(id)) stopRinging()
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
                    <p className="font-display text-base font-extrabold">{newOrdersPhrase(notice.count && notice.count > 1 ? notice.count : 1)}</p>
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">{notice.count && notice.count > 1 ? 'دفعة واحدة' : 'طلب جديد'}</span>
                  </div>
                  <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-36">
                    <span>{notice.count && notice.count > 1 ? 'آخر طلب' : 'رقم الطلب'} <b dir="ltr" className="font-mono text-accent-ink-38">{notice.code}</b></span>
                    {notice.table ? (
                      <span className="rounded-md bg-emerald-700 px-2 py-0.5 text-[12px] font-extrabold text-white">طاولة {notice.table}</span>
                    ) : null}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-43b">
                    <span>{new Date(notice.createdAt).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}
                      {new Date(notice.createdAt).toDateString() !== new Date().toDateString()
                        ? ` · ${new Date(notice.createdAt).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' })}`
                        : ''}
                    </span>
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
