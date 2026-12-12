import { useEffect, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { getBaristaSession } from '../lib/baristaAuth'
import { amIPlatformAdmin, myShops } from '../lib/staff'
import { myStaffInvitations } from '../lib/staffInvites'
import { isSupabaseConfigured } from '../lib/supabase'
import { defaultShopPath, shopPath } from '../lib/shopPath'
import LegacyRedirect from '../components/LegacyRedirect'

/**
 * The address the installed app opens on.
 *
 * A phone that taps the home-screen icon must land on the person's own place: the
 * platform owner on the platform, a shop's owner or manager on that shop's board, a
 * barista on the board, and someone whose invitation has not been approved yet on that
 * invitation. A person who is not signed in gets the login, and the login then lands
 * them correctly because it asks the same questions.
 *
 * A plain visit to the site root in a browser tab is not that: it keeps its old job of
 * opening the first shop's menu, so a customer typing the address, and every printed QR
 * code that points at the root, behave exactly as before. Only a launch of the installed
 * app - standalone display, the iOS standalone flag, or the manifest's own `?src=pwa` -
 * routes by who is signed in.
 */
function isAppLaunch(): boolean {
  if (typeof window === 'undefined') return false
  try {
    if (new URLSearchParams(window.location.search).get('src') === 'pwa') return true
    if (window.matchMedia('(display-mode: standalone)').matches) return true
    return (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  } catch {
    return false
  }
}

type Landing = { to: string }

export default function LaunchPage() {
  const [landing, setLanding] = useState<Landing | null>(null)
  const [launch] = useState(isAppLaunch)

  useEffect(() => {
    if (!launch) return
    let cancelled = false
    async function resolve() {
      if (!isSupabaseConfigured) {
        if (!cancelled) setLanding({ to: '/login' })
        return
      }
      const session = await getBaristaSession().catch(() => null)
      if (cancelled) return
      if (!session) {
        setLanding({ to: '/login' })
        return
      }
      const platform = await amIPlatformAdmin().catch(() => false)
      if (cancelled) return
      if (platform) {
        setLanding({ to: '/platform' })
        return
      }
      const shops = await myShops().catch(() => [])
      if (cancelled) return
      if (shops.length === 1) {
        setLanding({ to: shopPath(shops[0].shop_id, 'barista') })
        return
      }
      if (shops.length > 1) {
        setLanding({ to: '/shops' })
        return
      }
      // No shop yet: an invitation waiting for this account is the way on.
      const pending = await myStaffInvitations().catch(() => [])
      if (cancelled) return
      const waiting = pending.find((row) => row.status !== 'activated')
      setLanding({ to: waiting ? shopPath(waiting.shop_id, 'staff-invite') : '/shops' })
    }
    void resolve()
    return () => { cancelled = true }
  }, [launch])

  // A browser tab at the site root: the first shop's menu, exactly as before.
  if (!launch) return <LegacyRedirect />

  if (!landing) {
    return (
      <div dir="rtl" className="brand-splash brand-splash--static" role="status" aria-label="جارٍ فتح التطبيق">
        <div className="brand-splash__content">
          <div className="brand-splash__mark brand-splash__mark--bare">
            <span className="brand-splash__breathe">
              <img src="/platform-logo.webp" alt="" className="brand-splash__logo" fetchPriority="high" />
            </span>
          </div>
          <span className="brand-splash__progress" aria-hidden="true"><span /></span>
        </div>
      </div>
    )
  }
  return <Navigate to={landing.to || defaultShopPath()} replace />
}
