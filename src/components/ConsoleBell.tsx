import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bell } from 'lucide-react'
import { useShopPath } from '../context/ShopContext'
import { ownerNotificationBadge } from '../lib/notifications'
import { count } from './console'

/** How often the bell asks again when nothing else happens. A new order refreshes it
 *  immediately through the push worker, so this is only the floor. */
const POLL_MS = 60000

/**
 * The console header's bell: how many things are waiting for the owner, and the way to
 * the page that lists them.
 *
 * It stays quiet instead of breaking a page: a console page that cannot read the count
 * (offline, or a barista signed in) still renders, without a number on the bell.
 */
export default function ConsoleBell() {
  const p = useShopPath()
  const [unread, setUnread] = useState(0)
  const alive = useRef(true)

  const refresh = useCallback(() => {
    ownerNotificationBadge()
      .then((value) => { if (alive.current) setUnread(value) })
      .catch(() => undefined)
  }, [])

  useEffect(() => {
    alive.current = true
    refresh()
    const poll = window.setInterval(refresh, POLL_MS)
    // The push worker tells the page the moment an order lands. This is the one event
    // that can raise the count, so the bell takes it directly instead of running the
    // board's two-and-a-half-second feed poll inside a header.
    const listens = typeof navigator !== 'undefined' && 'serviceWorker' in navigator
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string } | null
      if (data?.type === 'order-alert') refresh()
    }
    if (listens) navigator.serviceWorker.addEventListener('message', onMessage)
    return () => {
      alive.current = false
      window.clearInterval(poll)
      if (listens) navigator.serviceWorker.removeEventListener('message', onMessage)
    }
  }, [refresh])

  const label = unread > 0 ? `الإشعارات، ${count(unread)} غير مقروء` : 'الإشعارات'

  return (
    <Link
      to={p('admin/notifications')}
      aria-label={label}
      className="relative inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.06] text-[#eef6ea] transition hover:bg-white/10"
    >
      <Bell className="h-4.5 w-4.5" aria-hidden="true" />
      {unread > 0 && (
        <span className="absolute -end-1.5 -top-1.5 inline-flex min-w-5 items-center justify-center rounded-full bg-[#ff9f1c] px-1.5 text-[11px] font-bold leading-5 text-[#07170f] tabular-nums">
          {unread > 99 ? '99+' : count(unread)}
        </span>
      )}
    </Link>
  )
}
