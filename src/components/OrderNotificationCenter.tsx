import { useCallback, useEffect, useRef, useState } from 'react'
import { BellRing, Check, ChevronLeft, Volume2, VolumeX, X } from 'lucide-react'
import { listOrders, subscribeToOrderFeed } from '../lib/orders'
import type { OrderWithItems } from '../types/order'

type Props = { orders?: OrderWithItems[] }
type Notice = { id: string; code: string; createdAt: string; total: number }

const SOUND_KEY = 'juice-menu-order-alert-sound'
const SEEN_ORDERS_KEY = 'juice-menu-seen-order-ids'
const INITIALIZED_KEY = 'juice-menu-notifications-initialized'

function readSeenOrderIds(): Set<string> {
  try { return new Set(JSON.parse(window.localStorage.getItem(SEEN_ORDERS_KEY) || '[]') as string[]) } catch { return new Set() }
}

function saveSeenOrderIds(ids: Set<string>) {
  try { window.localStorage.setItem(SEEN_ORDERS_KEY, JSON.stringify([...ids].slice(-500))) } catch { /* Storage is optional. */ }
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
    gain.gain.exponentialRampToValueAtTime(0.25, now + index * 0.13 + 0.025)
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
  const [soundEnabled, setSoundEnabled] = useState(() => {
    try { return window.localStorage.getItem(SOUND_KEY) !== 'off' } catch { return true }
  })
  const [soundReady, setSoundReady] = useState(false)
  const [soundPanelOpen, setSoundPanelOpen] = useState(false)
  const touchStart = useRef<{ id: string; x: number; y: number } | null>(null)
  const knownIds = useRef<Set<string> | null>(null)
  const orders = suppliedOrders ?? fetchedOrders

  const refresh = useCallback(async () => {
    try { setFetchedOrders(await listOrders()) } catch { /* Keep the current screen usable during brief network errors. */ }
  }, [])

  useEffect(() => {
    if (suppliedOrders) return
    let active = true
    void refresh()
    const unsubscribe = subscribeToOrderFeed(() => { if (active) void refresh() })
    return () => { active = false; unsubscribe() }
  }, [refresh, suppliedOrders])

  useEffect(() => {
    if (knownIds.current === null) {
      let initialized = false
      try { initialized = window.localStorage.getItem(INITIALIZED_KEY) === 'yes' } catch { /* Storage is optional. */ }
      // Wait for the first non-empty result so the dashboard's initial [] state is not mistaken for loaded history.
      if (!initialized) {
        if (orders.length === 0) return
        const baseline = new Set(orders.map((order) => order.id))
        knownIds.current = baseline
        saveSeenOrderIds(baseline)
        try { window.localStorage.setItem(INITIALIZED_KEY, 'yes') } catch { /* Storage is optional. */ }
        return
      }
      knownIds.current = readSeenOrderIds()
    }

    const fresh = orders.filter((order) => !knownIds.current?.has(order.id))
    if (fresh.length === 0) return

    // Mark every new order and queue a separate visible notice for each one.
    fresh.forEach((order) => knownIds.current?.add(order.id))
    saveSeenOrderIds(knownIds.current)
    setNotices((current) => {
      const existing = new Set(current.map((notice) => notice.id))
      const additions = fresh.filter((order) => !existing.has(order.id)).map((order) => ({
        id: order.id,
        code: order.display_code,
        createdAt: order.created_at,
        total: order.total_amount,
      }))
      return [...additions, ...current]
    })
    if (soundEnabled && soundReady) {
      fresh.forEach((_, index) => window.setTimeout(() => playAlert(), index * 650))
    }
  }, [orders, soundEnabled, soundReady])

  function dismissNotice(id: string) {
    setNotices((current) => current.filter((notice) => notice.id !== id))
  }

  function toggleSound() {
    // Browser audio requires a user gesture before it can reliably play.
    if (soundEnabled && !soundReady) {
      setSoundReady(true)
      playAlert()
      return
    }
    const next = !soundEnabled
    setSoundEnabled(next)
    try { window.localStorage.setItem(SOUND_KEY, next ? 'on' : 'off') } catch { /* Storage is optional. */ }
    if (next) {
      setSoundReady(true)
      playAlert()
    }
  }

  return (
    <>
      <div className="fixed right-0 top-1/2 z-[100] -translate-y-1/2" dir="rtl">
        <div className={`flex items-center transition-transform duration-300 ${soundPanelOpen ? 'translate-x-0' : 'translate-x-[calc(100%-12px)]'}`}>
          <button
            type="button"
            onClick={() => setSoundPanelOpen((open) => !open)}
            aria-label={soundPanelOpen ? 'إخفاء إعدادات الصوت' : 'فتح إعدادات الصوت'}
            title="إعدادات صوت الطلبات"
            className="flex h-14 w-7 shrink-0 items-center justify-center rounded-r-xl border border-r-0 border-emerald-200/20 bg-emerald-700 text-white shadow-lg"
          >
            {soundPanelOpen ? <ChevronLeft className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
          <div className="w-60 rounded-l-2xl border border-r-0 border-emerald-200/20 bg-[#fffdf6] p-3 text-[#183e30] shadow-2xl">
            <div className="flex items-center gap-2">
              <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${soundEnabled ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-500'}`}>
                {soundEnabled ? <Volume2 className="h-4 w-4" aria-hidden="true" /> : <VolumeX className="h-4 w-4" aria-hidden="true" />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-extrabold">تنبيهات الطلبات</p>
                <p className="mt-0.5 text-[10px] text-[#718176]">{!soundEnabled ? 'الصوت مكتوم' : soundReady ? 'الصوت مفعّل' : 'اضغط لتفعيل الصوت'}</p>
              </div>
              <button
                type="button"
                onClick={toggleSound}
                aria-label={!soundEnabled ? 'تفعيل صوت التنبيهات' : soundReady ? 'كتم صوت التنبيهات' : 'تفعيل الصوت وتجربته'}
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition ${soundEnabled ? 'bg-emerald-700 text-white hover:bg-emerald-800' : 'bg-slate-800 text-white hover:bg-slate-700'}`}
              >
                {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              </button>
            </div>
            {notices.length > 0 && <p className="mt-2 text-[10px] font-bold text-emerald-800">عدد التنبيهات الظاهرة: {notices.length}</p>}
          </div>
        </div>
      </div>

      <div className="pointer-events-none fixed inset-x-2 top-3 z-[110] mx-auto flex max-h-[calc(100dvh-24px)] w-full max-w-md flex-col gap-2 overflow-y-auto px-1 pb-2 sm:inset-x-4" dir="rtl" aria-live="assertive">
        {notices.map((notice, index) => (
          <div
            key={notice.id}
            className="order-alert-enter pointer-events-auto relative shrink-0 overflow-hidden rounded-2xl border border-amber-200/70 bg-[#fffdf6] text-[#183e30] shadow-2xl shadow-black/25"
            role="status"
            onTouchStart={(event) => { touchStart.current = { id: notice.id, x: event.touches[0]?.clientX ?? 0, y: event.touches[0]?.clientY ?? 0 } }}
            onTouchEnd={(event) => {
              const start = touchStart.current
              const end = event.changedTouches[0]
              if (start?.id === notice.id && end && Math.abs(end.clientX - start.x) > 55) dismissNotice(notice.id)
              touchStart.current = null
            }}
          >
            <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-l from-emerald-600 via-amber-400 to-orange-500" />
            <div className="flex items-start gap-3 p-3.5 sm:p-4">
              <div className="relative mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800">
                <BellRing className="h-5 w-5" aria-hidden="true" />
                <span className="absolute -right-1 -top-1 h-3 w-3 rounded-full border-2 border-white bg-orange-500" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-display text-sm font-extrabold">وصل طلب جديد!</p>
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">تنبيه {notices.length - index}</span>
                </div>
                <p className="mt-1 text-sm text-[#52665a]">رقم الطلب <b dir="ltr" className="font-mono text-[#a45e1e]">{notice.code}</b></p>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#64756a]">
                  <span>{new Date(notice.createdAt).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}</span>
                  <span className="font-bold text-[#183e30]">{notice.total} ج.م</span>
                </div>
                {!soundReady && soundEnabled && <p className="mt-2 text-[10px] text-[#a45e1e]">اضغط زر الصوت الجانبي لتفعيل التنبيه الصوتي.</p>}
              </div>
              <button type="button" onClick={() => dismissNotice(notice.id)} aria-label={`إغلاق تنبيه الطلب ${notice.code}`} className="rounded-full p-1.5 text-[#718176] transition hover:bg-black/5 hover:text-[#183e30]">
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="flex items-center gap-2 border-t border-[#e8e5d8] bg-[#f7f7ef] px-4 py-2 text-[10px] text-[#64756a]">
              <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
              <span>اسحب التنبيه يمينًا أو يسارًا لإخفائه</span>
            </div>
          </div>
        ))}
      </div>
      <style>{`@keyframes order-alert-enter { from { opacity: 0; transform: translateY(-12px) scale(.98); } to { opacity: 1; transform: translateY(0) scale(1); } } .order-alert-enter { animation: order-alert-enter .28s ease-out both; } @media (prefers-reduced-motion: reduce) { .order-alert-enter { animation: none; } }`}</style>
    </>
  )
}
