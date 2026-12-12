import { useEffect, useRef, useState } from 'react'
import { Wifi } from 'lucide-react'
import { onLiveAgain, onOrderAlertChange, orderAlertShowing } from '../lib/liveNotice'

/** How long the line stays. Long enough to read once, short enough to be gone before it
 *  becomes something to dismiss. */
const VISIBLE_MS = 3500

/**
 * «رجع النت — الشاشة دي لايف تاني».
 *
 * One line, once, the moment a screen stops showing its saved copy: the same words the
 * banner used while it was not live, said the other way round. It is not a second alert
 * and it never stacks on the new-order card - if an order arrives in that same second,
 * the order wins and this line stays away.
 */
export default function LiveAgainNotice() {
  const [visible, setVisible] = useState(false)
  const timer = useRef<number | null>(null)

  useEffect(() => {
    const clear = () => {
      if (timer.current !== null) {
        window.clearTimeout(timer.current)
        timer.current = null
      }
    }
    const show = () => {
      if (orderAlertShowing()) return
      clear()
      setVisible(true)
      timer.current = window.setTimeout(() => {
        timer.current = null
        setVisible(false)
      }, VISIBLE_MS)
    }
    const stop = () => {
      if (!orderAlertShowing()) return
      clear()
      setVisible(false)
    }
    const offLive = onLiveAgain(show)
    const offOrder = onOrderAlertChange(stop)
    return () => {
      clear()
      offLive()
      offOrder()
    }
  }, [])

  if (!visible) return null

  return (
    <div
      dir="rtl"
      role="status"
      aria-live="polite"
      className="live-again-enter pointer-events-none fixed inset-x-3 top-4 z-[100] mx-auto flex max-w-md items-center justify-center gap-2 rounded-full border border-[#8ee035]/40 bg-[#07170f]/95 px-4 py-2 text-[12.5px] font-extrabold text-[#8ee035] shadow-2xl shadow-black/40 backdrop-blur"
    >
      <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
      رجع النت — الشاشة دي لايف تاني
      <style>{`@keyframes live-again-enter { from { opacity: 0; transform: translate3d(0, -10px, 0); } to { opacity: 1; transform: translate3d(0, 0, 0); } } .live-again-enter { animation: live-again-enter 260ms cubic-bezier(.22,1,.36,1) both; } @media (prefers-reduced-motion: reduce) { .live-again-enter { animation: none; } }`}</style>
    </div>
  )
}
