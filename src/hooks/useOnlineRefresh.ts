import { useEffect, useRef } from 'react'

/**
 * Runs a screen's own refresh the moment the phone's connection comes back.
 *
 * The pages already refresh on a timer or after a write; without this, a page left open
 * across a dropped connection kept showing its saved copy until the person reloaded it
 * by hand. It fires only on the transition from offline to online, never on every render.
 */
export function useOnlineRefresh(refresh: () => void): void {
  const held = useRef(refresh)
  held.current = refresh
  useEffect(() => {
    const onOnline = () => held.current()
    window.addEventListener('online', onOnline)
    return () => window.removeEventListener('online', onOnline)
  }, [])
}
