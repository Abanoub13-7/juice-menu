import { useStoreConfig } from '../context/ShopContext'
import { useLanguage } from '../lib/language'
import StoreBranches from './StoreBranches'
import StoreContact from './StoreContact'
import StoreLocation from './StoreLocation'

/**
 * The complete store-information section for the customer-facing menu.
 * Individual pieces remain reusable in compact contexts such as the footer.
 */
export default function StoreInfo() {
  const storeConfig = useStoreConfig()
  const { t, tf, pick } = useLanguage()
  return (
    <section id="store-info" className="scroll-mt-36 mx-auto grid max-w-6xl gap-5 px-4 pb-12 sm:px-6 lg:grid-cols-[1.15fr_.85fr] lg:items-start">
      <StoreLocation />
      <div className="space-y-6 rounded-[24px] bg-paper-93 p-5 sm:p-6">
        <div>
          <p className="mb-2 text-xs font-bold uppercase tracking-[0.18em] text-accent-ink">{t('aboutPlace')}</p>
          <h2 className="font-display text-2xl font-bold text-ink">{t('closeToYou')}</h2>
          <p className="mt-2 text-sm leading-7 text-muted">{tf('storeIntro', { name: pick(storeConfig.nameEn, storeConfig.nameAr) })}</p>
        </div>
        <StoreContact />
        <StoreBranches />
      </div>
    </section>
  )
}
