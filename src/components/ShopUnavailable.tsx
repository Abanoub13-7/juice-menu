import { Clock3, Phone } from 'lucide-react'
import { useLanguage } from '../lib/language'

/** What a customer sees instead of the menu when the shop's subscription is suspended. */
export default function ShopUnavailable({
  nameAr,
  nameEn,
  phone,
}: {
  nameAr: string
  nameEn?: string | null
  phone?: string | null
}) {
  const { t, tf, lang, pick } = useLanguage()
  return (
    <div dir={lang === 'en' ? 'ltr' : 'rtl'} className="flex min-h-screen flex-col items-center justify-center bg-paper px-6 py-10 text-center text-ink">
      <div className="w-full max-w-md rounded-3xl border border-line bg-white p-6 shadow-sm">
        <span className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-94 text-accent-ink-44">
          <Clock3 className="h-7 w-7" aria-hidden="true" />
        </span>
        <h1 className="font-display text-xl font-bold">{t('shopPausedTitle')}</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          {tf('shopPausedBody', { name: pick(nameEn, nameAr) })}
        </p>
        {nameEn && nameEn !== nameAr && <p dir="ltr" className="mt-1 text-xs text-muted-55">{nameEn}</p>}
        {phone && (
          <a
            href={`tel:${phone}`}
            className="mt-5 inline-flex items-center gap-2 rounded-full border border-line-86 px-4 py-2 text-sm font-bold text-brand-strong"
          >
            <Phone className="h-4 w-4" aria-hidden="true" />
            {t('callShop')}
          </a>
        )}
      </div>
    </div>
  )
}
