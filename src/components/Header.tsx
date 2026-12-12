import { Search, MapPin, Languages, ClipboardList, Utensils } from 'lucide-react'
import { useShopLogo, useStoreConfig } from '../context/ShopContext'
import { useLanguage } from '../lib/language'

interface HeaderProps {
  onSearchOpen: () => void
  onStoreInfoOpen: () => void
  /** The table this phone is ordering from, when it came in on a table code. */
  tableNumber?: number | null
  /** Orders this phone placed, when there are any to look back at. */
  ordersCount?: number
  ordersOpen?: boolean
  onOrdersOpen?: () => void
  ordersButtonRef?: React.Ref<HTMLButtonElement>
}

export default function Header({
  onSearchOpen,
  onStoreInfoOpen,
  tableNumber = null,
  ordersCount = 0,
  ordersOpen = false,
  onOrdersOpen,
  ordersButtonRef,
}: HeaderProps) {
  const storeConfig = useStoreConfig()
  const logo = useShopLogo()
  const { t, tf, pick, toggle, lang } = useLanguage()
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-paper/95 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3 py-3 sm:gap-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
          <img
            src={logo}
            alt={pick(storeConfig.nameEn, storeConfig.nameAr)}
            className="h-10 w-auto max-w-[92px] shrink-0 object-contain object-right sm:h-14 sm:max-w-[152px]"
            fetchPriority="high"
          />
          <div className="min-w-0">
            <h1 className="break-words font-display text-[15px] leading-tight text-ink sm:text-lg">{pick(storeConfig.nameEn, storeConfig.nameAr)}</h1>
            {/* In English the line above is already the English name, so repeating it here
                would only eat the room the name needs. In Arabic it stays as the second line. */}
            {lang === 'ar' && storeConfig.nameEn && storeConfig.nameEn !== storeConfig.nameAr && (
              <p className="truncate text-[11px] leading-tight tracking-wide text-muted-55">{storeConfig.nameEn}</p>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={onStoreInfoOpen}
            aria-label={t('storeInfo')}
            className="inline-flex h-9 w-9 items-center justify-center gap-1.5 rounded-full border border-line-86 bg-white text-xs font-bold text-brand-strong transition-colors hover:bg-paper-93 active:scale-95 sm:h-10 sm:w-auto sm:px-3"
          >
            <MapPin className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
            <span className="hidden sm:inline">{t('storeInfo')}</span>
          </button>
          <button
            type="button"
            onClick={onSearchOpen}
            aria-label={t('searchMenu')}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-line-86 bg-white text-brand-strong transition-colors hover:bg-paper-93 active:scale-95 sm:h-10 sm:w-10"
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
            className="flex h-9 min-w-9 items-center justify-center gap-1 rounded-full border border-line-86 bg-white px-2 text-[11px] font-extrabold text-brand-strong transition-colors hover:bg-paper-93 active:scale-95 sm:h-10 sm:min-w-10 sm:px-2.5 sm:text-xs"
          >
            <Languages className="h-4 w-4" strokeWidth={2} aria-hidden="true" />
            {t('switchToEnglish')}
          </button>
        </div>
      </div>
      {/* The shop's address, and on the same line the two things a guest at a table needs:
          the table the order will go to and the orders they already sent. Both are chips on
          this line rather than bars of their own, so the menu starts that much higher, and
          they stay on screen because the header is sticky. */}
      <div className="mx-auto flex max-w-6xl items-center gap-1.5 px-3 pb-2 text-[11px] text-muted-55 sm:px-6">
        <MapPin className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
        {/* The address follows the language like the name does: the English line when the shop
            has one and the menu is in English, the Arabic one otherwise. */}
        <span className="min-w-0 flex-1 leading-snug line-clamp-2">{pick(storeConfig.addressEn, storeConfig.address)}</span>
        {tableNumber ? (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-brand-94b px-2 py-0.5 text-[10px] font-extrabold text-brand-strong">
            <Utensils className="h-3 w-3" aria-hidden="true" />
            {tf('tableChip', { n: String(tableNumber) })}
          </span>
        ) : null}
        {ordersCount > 0 && onOrdersOpen ? (
          <button
            ref={ordersButtonRef}
            type="button"
            onClick={onOrdersOpen}
            aria-haspopup="dialog"
            aria-expanded={ordersOpen}
            aria-label={`${t('previousOrders')} · ${ordersCount}`}
            className="inline-flex shrink-0 items-center gap-1 rounded-full border border-line-86 bg-white px-2 py-0.5 text-[10px] font-bold text-brand-strong transition-colors hover:bg-paper-95 active:scale-95"
          >
            <ClipboardList className="h-3 w-3" aria-hidden="true" />
            {t('previousOrdersShort')}
            <span className="flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-brand-94b px-1 text-[10px] font-extrabold text-brand-strong">{ordersCount}</span>
          </button>
        ) : null}
      </div>
    </header>
  )
}
