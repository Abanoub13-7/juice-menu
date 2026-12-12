import { useLanguage } from '../lib/language'
import { ExternalLink, MapPin } from 'lucide-react'
import { useShopLogo, useStoreConfig } from '../context/ShopContext'
import StoreContact from './StoreContact'
import InstallApp from './InstallApp'

export default function Footer() {
  const storeConfig = useStoreConfig()
  const logo = useShopLogo()
  const { tf, pick, lang } = useLanguage()
  return (
    <footer className="border-t border-line bg-paper-93 px-4 py-8">
      <div className="mx-auto max-w-6xl text-center">
        <img
          src={logo}
          alt={tf('logoOf', { name: pick(storeConfig.nameEn, storeConfig.nameAr) })}
          className="mx-auto mb-3 h-16 w-auto max-w-[180px] object-contain"
          loading="lazy"
        />
        <p className="font-display text-lg font-bold text-brand-strong">{pick(storeConfig.nameEn, storeConfig.nameAr)}</p>
        {/* In English the line above is already the English name, so the Arabic one is not
            repeated: the menu is fully English or fully Arabic, never half of each. */}
        {lang === 'ar' && storeConfig.nameEn && storeConfig.nameEn !== storeConfig.nameAr && (
          <p className="mb-2 text-[11px] tracking-wide text-muted-55">{storeConfig.nameEn}</p>
        )}
        <p className="mx-auto mb-4 max-w-md text-xs leading-6 text-muted-50">{pick(storeConfig.descriptionEn, storeConfig.description)}</p>

        <InstallApp />

        <div className="mt-4 flex flex-col items-center gap-4 text-sm text-muted">
          <StoreContact />
          <a href={storeConfig.location.mapUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-center transition-colors hover:text-brand-strong">
            <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{pick(storeConfig.addressEn, storeConfig.address)}</span>
            <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          </a>
        </div>
      </div>
    </footer>
  )
}
