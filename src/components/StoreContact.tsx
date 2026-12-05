import { Facebook, Instagram, MessageCircle, Phone } from 'lucide-react'
import { useStoreConfig } from '../context/ShopContext'
import { useLanguage } from '../lib/language'

export default function StoreContact() {
  const storeConfig = useStoreConfig()
  const { t } = useLanguage()
  const telHref = `tel:${storeConfig.phone.replace(/\s+/g, '')}`
  const whatsappHref = storeConfig.whatsapp
    ? `https://wa.me/${storeConfig.whatsapp.replace(/\D/g, '')}`
    : undefined

  return (
    <div>
      <p className="mb-3 text-xs font-bold uppercase tracking-[0.18em] text-accent-ink">{t('contactUs')}</p>
      <div className="flex flex-wrap gap-2">
        <a href={telHref} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-brand px-4 text-sm font-bold text-on-brand transition-colors hover:bg-brand-29">
          <Phone className="h-4 w-4" aria-hidden="true" />
          <span dir="ltr">{storeConfig.phone}</span>
        </a>
        {storeConfig.whatsapp && whatsappHref && (
          <a href={whatsappHref} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-2 rounded-full border border-brand-88 bg-brand-96 px-4 text-sm font-bold text-brand-strong transition-colors hover:bg-brand-92">
            <MessageCircle className="h-4 w-4" aria-hidden="true" /> {t('whatsapp')}
          </a>
        )}
        {storeConfig.social?.facebook && (
          <a href={storeConfig.social.facebook} target="_blank" rel="noreferrer" aria-label={t('facebookPage')} className="flex h-11 w-11 items-center justify-center rounded-full border border-line-86 text-brand-strong transition-colors hover:bg-paper-93">
            <Facebook className="h-4 w-4" aria-hidden="true" />
          </a>
        )}
        {storeConfig.social?.instagram && (
          <a href={storeConfig.social.instagram} target="_blank" rel="noreferrer" aria-label={t('instagramPage')} className="flex h-11 w-11 items-center justify-center rounded-full border border-line-86 text-brand-strong transition-colors hover:bg-paper-93">
            <Instagram className="h-4 w-4" aria-hidden="true" />
          </a>
        )}
      </div>
    </div>
  )
}
