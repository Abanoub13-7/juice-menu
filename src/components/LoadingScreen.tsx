import { useEffect, useState } from 'react'
import { useShopIfReady } from '../context/ShopContext'

/** Brief branded splash screen shown during the initial page startup. */
export default function LoadingScreen() {
  const shop = useShopIfReady()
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
            src="/store-logo.png"
            alt={shop ? `لوجو ${shop.name_ar}` : 'لوجو المحل'}
            className="brand-splash__logo"
            width={180}
            height={180}
            fetchPriority="high"
          />
        </div>
        <p className="brand-splash__title">{shop?.name_ar ?? '\u00a0'}</p>
        <p className="brand-splash__subtitle">بنحضّرلك الطعم اللي تحبه...</p>
        <span className="brand-splash__progress" aria-hidden="true"><span /></span>
      </div>
    </div>
  )
}
