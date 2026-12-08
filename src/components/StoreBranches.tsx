import { MapPin, Phone } from 'lucide-react'
import { useStoreConfig } from '../context/ShopContext'
import { useLanguage } from '../lib/language'

export default function StoreBranches() {
  const storeConfig = useStoreConfig()
  const { t, pick } = useLanguage()
  return (
    <section aria-labelledby="branches-heading">
      <div className="mb-4">
        <p className="mb-2 text-xs font-bold uppercase tracking-[0.18em] text-accent-ink">{t('ourBranches')}</p>
        <h2 id="branches-heading" className="font-display text-2xl font-bold text-ink">{pick('العنوان والتليفون', 'Address and phone')}</h2>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {storeConfig.branches.map((branch) => (
          <article key={`${branch.name}-${branch.address}`} className="rounded-[20px] border border-line bg-white p-4 shadow-[0_8px_24px_rgba(56,44,24,0.05)]">
            <h3 className="font-bold text-ink">{pick(branch.nameEn, branch.name)}</h3>
            <p className="mt-3 flex items-start gap-2 text-sm leading-6 text-muted [overflow-wrap:anywhere]"><MapPin className="mt-1 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />{pick(branch.addressEn, branch.address)}</p>
            <a href={`tel:${branch.phone.replace(/\s+/g, '')}`} className="mt-2 flex items-center gap-2 text-sm font-bold text-brand-strong"><Phone className="h-4 w-4" aria-hidden="true" /><span dir="ltr">{branch.phone}</span></a>
            <a href={branch.mapUrl} target="_blank" rel="noreferrer" className="mt-4 inline-flex min-h-10 items-center rounded-full border border-line-86 px-4 text-xs font-bold text-muted-35 transition-colors hover:border-brand/40 hover:text-brand-strong">{t('openInMaps')}</a>
          </article>
        ))}
      </div>
    </section>
  )
}
