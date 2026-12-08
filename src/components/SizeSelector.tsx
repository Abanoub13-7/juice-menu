import type { SizeOption } from '../types/menu'
import { useLanguage } from '../lib/language'
import { sizeLabelAr } from '../lib/sizes'

interface SizeSelectorProps {
  sizes: SizeOption[]
  selectedLabel: string
  onSelect: (label: string) => void
}

/** A single-price product has no size to pick, so the header price is the whole story. */
export default function SizeSelector({ sizes, selectedLabel, onSelect }: SizeSelectorProps) {
  const { t, lang } = useLanguage()
  if (sizes.length <= 1) return null

  // Two or four sizes split in halves, otherwise the tiles line up three to a row.
  const columns = sizes.length === 4 ? 2 : Math.min(sizes.length, 3)

  return (
    <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }} role="radiogroup" aria-label={t('chooseSize')}>
      {sizes.map((s) => {
        const isSelected = s.label === selectedLabel
        return (
          <button
            key={s.label}
            type="button"
            role="radio"
            aria-checked={isSelected}
            onClick={() => onSelect(s.label)}
            className={
              'flex h-10 min-w-0 flex-col items-center justify-center rounded-lg border px-1 transition-colors duration-150 motion-reduce:transition-none ' +
              (isSelected ? 'border-brand bg-brand text-white' : 'border-line-86b bg-paper-97 text-muted hover:border-brand/50')
            }
          >
            <span className={'text-[10px] font-semibold leading-none ' + (isSelected ? 'text-on-brand/80' : 'text-accent-ink-42')}>
              {lang === 'en' ? (s.labelEn ?? s.label) : sizeLabelAr(s.label)}
            </span>
            <span className="mt-0.5 text-[13px] font-extrabold leading-tight">{s.price}</span>
          </button>
        )
      })}
    </div>
  )
}
