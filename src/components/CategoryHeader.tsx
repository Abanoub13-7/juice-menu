import type { Category } from '../types/menu'
import { getCategoryVisual } from '../data/categoryVisuals'
import { getCategoryImage } from '../data/productImages'
import PhotoVeil from './PhotoVeil'
import { useLanguage } from '../lib/language'

export default function CategoryHeader({ category }: { category: Category }) {
  const { t, pick } = useLanguage()
  const visual = getCategoryVisual(category.id)
  const Icon = visual.icon
  const image = category.imageUrl ? { url: category.imageUrl } : getCategoryImage(category.id)

  return (
    // Full width of the menu column. The banner used to size itself from its aspect ratio
    // and a max height, which on a wide screen left it a narrow box with the section's
    // background showing beside it; the height is set here instead and the width fills.
    <header className="relative isolate mb-4 h-40 w-full overflow-hidden rounded-[22px] bg-hero shadow-[0_10px_28px_rgba(56,44,24,0.12)] sm:h-52 lg:h-60">
      <img
        src={image.url}
        alt={pick(category.nameEn, category.name)}
        loading="lazy"
        width={960}
        height={320}
        className="absolute inset-0 -z-10 h-full w-full object-cover object-center opacity-90"
        onError={(event) => { event.currentTarget.style.display = 'none' }}
      />
      {/* the same colour wash the hero uses, so every category belongs to the same palette */}
      <div className="absolute inset-0 -z-10">
        <PhotoVeil />
      </div>
      <div className="absolute inset-0 flex items-end justify-between gap-4 p-4 sm:p-5">
        <div className="min-w-0 text-white">
          <p className="mb-1 text-[11px] font-bold tracking-[0.16em] text-white/70">{t('menuTag')}</p>
          <h2 id={`cat-${category.id}-heading`} className="font-display text-2xl font-bold leading-tight sm:text-3xl">{pick(category.nameEn, category.name)}</h2>
        </div>
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/15 text-white backdrop-blur-sm">
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>
      </div>
    </header>
  )
}
