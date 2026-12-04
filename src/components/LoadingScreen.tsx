import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { BUILT_IN_LOGO, useShopIfReady } from '../context/ShopContext'

/** Brief branded splash screen shown during the initial page startup. */
export default function LoadingScreen() {
  const shop = useShopIfReady()
  // The splash belongs to the platform, not to one shop: it shows the platform badge for the
  // whole startup. Painting the shop's own logo here made the badge appear and then be
  // replaced by that logo a moment later, which read as the old logo coming back.
  const onShopPage = /^\/s\//.test(useLocation().pathname)
  const [visible, setVisible] = useState(true)
  const [fading, setFading] = useState(false)

  useEffect(() => {
    // Keep the splash visible briefly so the logo animation feels intentional,
    // then fade it away without blocking the app or its interactions.
    const fadeTimer = window.setTimeout(() => setFading(true), 950)
    const hideTimer = window.setTimeout(() => setVisible(false), 1350)
    return () => {
      window.clearTimeout(fadeTimer)
      window.clearTimeout(hideTimer)
    }
  }, [])

  if (!visible) return null

  return (
    <div
      className={`brand-splash ${fading ? 'brand-splash--leaving' : ''}`}
      role="status"
      aria-label="جارٍ تجهيز المنيو"
      aria-live="polite"
    >
      <div className="brand-splash__content">
        <div className="brand-splash__logo-wrap">
          <span className="brand-splash__orbit brand-splash__orbit--one" />
          <span className="brand-splash__orbit brand-splash__orbit--two" />
          <img
            src={BUILT_IN_LOGO}
            alt="Juice Menu"
            className="brand-splash__logo"
            fetchPriority="high"
          />
        </div>
        <p className="brand-splash__title">{onShopPage ? shop?.name_ar ?? '\u00a0' : 'منصة المنيو الرقمي'}</p>
        <p className="brand-splash__subtitle">بنحضّرلك الطعم اللي تحبه...</p>
        <span className="brand-splash__progress" aria-hidden="true"><span /></span>
      </div>
    </div>
  )
}
