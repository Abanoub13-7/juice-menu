import { useEffect, useState } from 'react'

/**
 * Whether the phone currently has a connection.
 *
 * `navigator.onLine` is only a hint: it says the device has a network interface, not
 * that the shop's server answers. Nothing that matters is decided by this alone (an
 * order is always refused by the server when it cannot be reached); it is here to let
 * the page say plainly that it is showing a saved copy.
 */
export function useOnline(): boolean {
  const [online, setOnline] = useState<boolean>(() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false))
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
