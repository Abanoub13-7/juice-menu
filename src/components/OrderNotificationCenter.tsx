import { useCallback, useEffect, useRef, useState } from 'react'
import { BellRing, Check, Volume2, VolumeX, X } from 'lucide-react'
import { listOrders, subscribeToOrderFeed } from '../lib/orders'
import type { OrderWithItems } from '../types/order'

type Props = { orders?: OrderWithItems[] }
type Notice = { id: string; code: string; createdAt: string; total: number }

const SOUND_KEY = 'juice-menu-order-alert-sound'
const SEEN_ORDERS_KEY = 'juice-menu-seen-order-ids'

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
    gain.gain.exponentialRampToValueAtTime(0.32, now + index * 0.13 + 0.025)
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
  const [notice, setNotice] = useState<Notice | null>(null)
  const [touchStartX, setTouchStartX] = useState<number | null>(null)
  const [soundEnabled, setSoundEnabled] = useState(() => {
    try { return window.localStorage.getItem(SOUND_KEY) !== 'off' } catch { return true }
  })
  const [soundReady, setSoundReady] = useState(false)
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
      const saved = readSeenOrderIds()
      // On first use, don't announce historical orders already in the database.
      if (saved.size === 0) {
        const initialIds = new Set(orders.map((order) => order.id))
        knownIds.current = initialIds
        saveSeenOrderIds(initialIds)
        return
      }
      knownIds.current = saved
    }
    const fresh = orders.find((order) => !knownIds.current?.has(order.id))
    if (!fresh) return
    knownIds.current.add(fresh.id)
    saveSeenOrderIds(knownIds.current)
    setNotice({ id: fresh.id, code: fresh.display_code, createdAt: fresh.created_at, total: fresh.total_amount })
    if (soundEnabled && soundReady) playAlert()
  }, [orders, soundEnabled, soundReady])

  useEffect(() => {
    if (!notice) return
    const timeout = window.setTimeout(() => setNotice(null), 9000)
    return () => window.clearTimeout(timeout)
  }, [notice])

  function toggleSound() {
    // The first click unlocks audio in browsers without unexpectedly muting the default-on setting.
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
      <div className="mx-auto mb-3 w-full max-w-7xl px-0 sm:px-1" dir="rtl">
        <div className="flex w-full items-center justify-between gap-3 rounded-2xl border border-emerald-900/10 bg-white/95 px-3 py-2.5 text-[#183e30] shadow-sm sm:ml-auto sm:w-fit sm:min-w-[19rem] sm:px-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${soundEnabled ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-500'}`}>
              {soundEnabled ? <Volume2 className="h-5 w-5" aria-hidden="true" /> : <VolumeX className="h-5 w-5" aria-hidden="true" />}
            </span>
            <div className="min-w-0">
              <p className="text-sm font-extrabold">تنبيهات الطلبات</p>
              <p className="mt-0.5 text-[11px] text-[#718176]">
                {!soundEnabled ? 'الصوت مكتوم حاليًا' : soundReady ? 'التنبيه الصوتي جاهز للطلبات الجديدة' : 'فعّل الصوت من الزر لاستقبال التنبيه'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={toggleSound}
            title={!soundEnabled || soundReady ? (soundEnabled ? 'كتم صوت الطلبات الجديدة' : 'تفعيل صوت الطلبات الجديدة') : 'تفعيل الصوت وتجربته'}
            aria-label={!soundEnabled || soundReady ? (soundEnabled ? 'كتم صوت التنبيهات' : 'تفعيل صوت التنبيهات') : 'تفعيل الصوت وتجربته'}
            className={`inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-xl px-3 text-xs font-extrabold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 sm:px-4 ${soundEnabled ? 'bg-emerald-700 text-white hover:bg-emerald-800' : 'bg-slate-800 text-white hover:bg-slate-700'}`}
          >
            {soundEnabled ? <Volume2 className="h-4 w-4" aria-hidden="true" /> : <VolumeX className="h-4 w-4" aria-hidden="true" />}
            <span>{soundEnabled && !soundReady ? 'تفعيل الصوت' : soundEnabled ? 'كتم الصوت' : 'تفعيل الصوت'}</span>
          </button>
        </div>
      </div>

      {notice && (
        <div className="order-alert-enter fixed inset-x-3 top-4 z-[110] mx-auto max-w-md touch-pan-y sm:inset-x-4" dir="rtl" role="status" aria-live="assertive" onTouchStart={(event) => setTouchStartX(event.touches[0]?.clientX ?? null)} onTouchEnd={(event) => { if (touchStartX !== null && Math.abs(event.changedTouches[0].clientX - touchStartX) > 65) setNotice(null); setTouchStartX(null) }}>
          <div className="relative overflow-hidden rounded-2xl border border-amber-200/60 bg-[#fffdf6] text-[#183e30] shadow-2xl shadow-black/25">
            <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-l from-emerald-600 via-amber-400 to-orange-500" />
            <div className="flex items-start gap-3 p-4">
              <div className="relative mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800">
                <BellRing className="h-5 w-5" aria-hidden="true" />
                <span className="absolute -right-1 -top-1 h-3 w-3 animate-ping rounded-full bg-orange-400 opacity-70" />
                <span className="absolute -right-1 -top-1 h-3 w-3 rounded-full border-2 border-white bg-orange-500" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <p className="font-display text-base font-extrabold">وصل طلب جديد!</p>
                  <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">طلب جديد</span>
                </div>
                <p className="mt-1 text-sm text-[#52665a]">رقم الطلب <b dir="ltr" className="font-mono text-[#a45e1e]">{notice.code}</b></p>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#64756a]">
                  <span>{new Date(notice.createdAt).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}</span>
                  <span className="font-bold text-[#183e30]">{notice.total} ج.م</span>
                </div>
                {!soundReady && soundEnabled && <p className="mt-2 text-[11px] text-[#a45e1e]">اضغط زر الصوت مرة واحدة لتفعيل التنبيه الصوتي في المتصفح.</p>}
              </div>
              <button type="button" onClick={() => setNotice(null)} aria-label="إغلاق التنبيه" className="rounded-full p-1.5 text-[#718176] transition hover:bg-black/5 hover:text-[#183e30]">
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="flex items-center gap-2 border-t border-[#e8e5d8] bg-[#f7f7ef] px-4 py-2 text-[11px] text-[#64756a]">
              <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
              <span>اسحب الإشعار يمينًا أو يسارًا لإخفائه</span>
            </div>
          </div>
        </div>
      )}
      <style>{`@keyframes order-alert-enter { from { opacity: 0; transform: translateY(-12px) scale(.98); } to { opacity: 1; transform: translateY(0) scale(1); } } .order-alert-enter { animation: order-alert-enter .28s ease-out both; } @media (prefers-reduced-motion: reduce) { .order-alert-enter { animation: none; } }`}</style>
    </>
  )
}
