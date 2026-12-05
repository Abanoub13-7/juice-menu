import type { SizeOption } from '../types/menu'
import { useLanguage } from '../lib/language'

interface SizeSelectorProps {
  sizes: SizeOption[]
  selectedLabel: string
  onSelect: (label: string) => void
}

/** A single-price product has no size to pick, so the header price is the whole story. */
export default function SizeSelector({ sizes, selectedLabel, onSelect }: SizeSelectorProps) {
  const { t, lang } = useLanguage()
  if (sizes.length <= 1) return null

  return (
    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t('chooseSize')}>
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
              'flex h-10 min-w-[calc(33.333%-0.25rem)] flex-1 flex-col items-center justify-center rounded-lg border px-1 transition-colors duration-150 motion-reduce:transition-none ' +
              (isSelected ? 'border-brand bg-brand text-white' : 'border-line-86b bg-paper-97 text-muted hover:border-brand/50')
            }
          >
            <span className={'text-[10px] font-semibold leading-none ' + (isSelected ? 'text-on-brand/80' : 'text-accent-ink-42')}>
              {lang === 'en' ? (s.labelEn ?? s.label) : s.label}
            </span>
            <span className="mt-0.5 text-[13px] font-extrabold leading-tight">{s.price}</span>
          </button>
        )
      })}
    </div>
  )
}
