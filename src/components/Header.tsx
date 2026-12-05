import { Search, MapPin, Languages } from 'lucide-react'
import { useShopLogo, useStoreConfig } from '../context/ShopContext'
import { useLanguage } from '../lib/language'

interface HeaderProps {
  onSearchOpen: () => void
  onStoreInfoOpen: () => void
}

export default function Header({ onSearchOpen, onStoreInfoOpen }: HeaderProps) {
  const storeConfig = useStoreConfig()
  const logo = useShopLogo()
  const { t, pick, toggle } = useLanguage()
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-paper/95 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src={logo}
            alt={storeConfig.nameAr}
            className="h-12 w-auto max-w-[124px] shrink-0 object-contain object-right sm:h-14 sm:max-w-[152px]"
            fetchPriority="high"
          />
          <div className="min-w-0">
            <h1 className="line-clamp-2 font-display text-base leading-tight text-ink sm:text-lg">{pick(storeConfig.nameEn, storeConfig.nameAr)}</h1>
            {storeConfig.nameEn && storeConfig.nameEn !== storeConfig.nameAr && (
              <p className="truncate text-[11px] leading-tight tracking-wide text-muted-55">{storeConfig.nameEn}</p>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onStoreInfoOpen}
            aria-label={t('storeInfo')}
            className="inline-flex h-10 w-10 items-center justify-center gap-1.5 rounded-full border border-line-86 bg-white text-xs font-bold text-brand-strong transition-colors hover:bg-paper-93 active:scale-95 sm:w-auto sm:px-3"
          >
            <MapPin className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
            <span className="hidden sm:inline">{t('storeInfo')}</span>
          </button>
          <button
            type="button"
            onClick={onSearchOpen}
            aria-label={t('searchMenu')}
            className="flex h-10 w-10 items-center justify-center rounded-full border border-line-86 bg-white text-brand-strong transition-colors hover:bg-paper-93 active:scale-95"
          >
            <Search className="h-5 w-5" strokeWidth={2} aria-hidden="true" />
          </button>
          {/* One tap flips the whole menu. The label always names the other language, so it
              reads as the way out of the one you are in. */}
          <button
            type="button"
            onClick={toggle}
            aria-label={t('switchToEnglish')}
            lang={t('switchToEnglish') === 'English' ? 'en' : 'ar'}
            className="flex h-10 min-w-10 items-center justify-center gap-1 rounded-full border border-line-86 bg-white px-2.5 text-xs font-extrabold text-brand-strong transition-colors hover:bg-paper-93 active:scale-95"
          >
            <Languages className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
            {t('switchToEnglish')}
          </button>
        </div>
      </div>
      <div className="mx-auto flex max-w-6xl items-center gap-1.5 px-4 pb-2 text-[11px] text-muted-55 sm:px-6">
        <MapPin className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
        <span className="line-clamp-2 min-w-0 sm:line-clamp-1">{storeConfig.address}</span>
      </div>
    </header>
  )
}
