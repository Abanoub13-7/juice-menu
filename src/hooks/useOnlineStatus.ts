import { useEffect, useState } from 'react'

/**
 * True while the browser believes it has a connection.
 *
 * It is only the browser's own opinion: a phone sitting on a dead Wi-Fi still reads as
 * online. That is why the screens that show this also stamp the last successful read
 * and treat an old stamp as no connection too, which is the case that actually matters.
 */
export function useOnlineStatus(): boolean {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine))
  useEffect(() => {
    const up = () => setOnline(true)
    const down = () => setOnline(false)
    window.addEventListener('online', up)
    window.addEventListener('offline', down)
    return () => {
      window.removeEventListener('online', up)
      window.removeEventListener('offline', down)
    }
  }, [])
  return online
}

/** A clock that ticks, so a screen can notice its data went stale without a re-render. */
export function useTick(intervalMs = 20000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs)
    return () => window.clearInterval(timer)
  }, [intervalMs])
  return now
}
