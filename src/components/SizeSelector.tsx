import type { SizeOption } from '../types/menu'
import { useLanguage } from '../lib/language'

interface SizeSelectorProps {
  sizes: SizeOption[]
  selectedLabel: string
  onSelect: (label: string) => void
}

export default function SizeSelector({ sizes, selectedLabel, onSelect }: SizeSelectorProps) {
  const { t, lang, money } = useLanguage()
  if (sizes.length === 1) {
    return (
      <div className="inline-flex items-center gap-1.5 rounded-full bg-accent-93 px-3 py-1 border border-accent-80 self-start">
        <span className="text-sm font-bold text-accent-ink">{money(sizes[0].price)}</span>
      </div>
    )
  }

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
              'flex min-h-11 min-w-[2.7rem] flex-col items-center rounded-lg border px-1.5 py-1 transition-colors ' +
              (isSelected
                ? 'bg-brand border-brand text-white'
                : 'bg-paper-97 border-line-86b text-muted hover:border-brand/50')
            }
          >
            <span className={'text-[11px] leading-none font-semibold ' + (isSelected ? 'text-on-brand/80' : 'text-accent-ink-42')}>
              {lang === 'en' ? (s.labelEn ?? s.label) : s.label}
            </span>
            <span className="text-sm font-extrabold leading-tight mt-0.5">{s.price}</span>
          </button>
        )
      })}
    </div>
  )
}
