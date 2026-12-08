import { useEffect, useRef, useState } from 'react'
import { ExternalLink, MapPin } from 'lucide-react'
import { useStoreConfig } from '../context/ShopContext'
import { useLanguage } from '../lib/language'

export default function StoreLocation() {
  const storeConfig = useStoreConfig()
  const { t, tf, pick } = useLanguage()
  const shopName = pick(storeConfig.nameEn, storeConfig.nameAr)
  /* The map is a Google embed: its own scripts, tiles and fonts, and by itself it was
     the heaviest thing on the menu after the shop's cover. `loading="lazy"` on the
     iframe did not keep it out of the first load, because the browser starts a lazy
     frame long before it is on screen. So the frame is not created at all until this
     card is about to be seen; a guest who never scrolls this far never pays for it,
     and a guest who does gets the same map a moment later. */
  const boxRef = useRef<HTMLDivElement | null>(null)
  const [showMap, setShowMap] = useState(false)
  useEffect(() => {
    const box = boxRef.current
    if (!box || showMap) return
    if (typeof IntersectionObserver !== 'function') {
      setShowMap(true)
      return
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setShowMap(true)
        observer.disconnect()
      }
    }, { rootMargin: '300px 0px' })
    observer.observe(box)
    return () => observer.disconnect()
  }, [showMap])
  return (
    <div className="overflow-hidden rounded-[24px] border border-line bg-white shadow-[0_10px_30px_rgba(56,44,24,0.06)]">
      <div className="flex items-start justify-between gap-3 p-5 sm:p-6">
        <div className="min-w-0">
          <p className="mb-2 text-xs font-bold uppercase tracking-[0.18em] text-accent-ink">{t('ourLocation')}</p>
          <h2 className="font-display text-2xl font-bold text-ink">{shopName}</h2>
          <p className="mt-2 flex items-start gap-2 text-sm leading-6 text-muted">
            <MapPin className="mt-1 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
            <span>{pick(storeConfig.addressEn, storeConfig.address)}</span>
          </p>
        </div>
        <MapPin className="h-7 w-7 shrink-0 text-brand-strong" aria-hidden="true" />
      </div>
      <div ref={boxRef} className="aspect-[4/3] min-h-[220px] w-full bg-brand-92b sm:aspect-[16/9]">
        {showMap && (
          <iframe
            title={tf('mapOf', { name: shopName })}
            src={storeConfig.location.embedUrl}
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
            className="h-full w-full border-0"
          />
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
        <p className="text-[11px] text-muted-35">© OpenStreetMap</p>
        <a href={storeConfig.location.mapUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-accent px-4 text-sm font-bold text-on-accent transition-colors hover:bg-accent-67 sm:w-auto">
          <ExternalLink className="h-4 w-4" aria-hidden="true" /> {t('openLocationInMaps')}
        </a>
      </div>
    </div>
  )
}
