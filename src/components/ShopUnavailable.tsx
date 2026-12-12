import { Clock3 } from 'lucide-react'
import { useLanguage } from '../lib/language'

/**
 * What a customer sees instead of the menu when the shop is not serving: a shop with no plan,
 * one whose plan has run out, or one suspended by hand. One line, nothing else - the owner
 * chose this page himself, and a customer has nothing to act on here.
 */
export default function ShopUnavailable() {
  const { t, lang } = useLanguage()
  return (
    <div
      dir={lang === 'en' ? 'ltr' : 'rtl'}
      className="flex min-h-screen flex-col items-center justify-center gap-4 bg-paper px-6 text-center text-ink"
    >
      <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-94 text-accent-ink-44">
        <Clock3 className="h-7 w-7" aria-hidden="true" />
      </span>
      <h1 className="font-display text-xl font-bold">{t('shopPausedTitle')}</h1>
    </div>
  )
}
