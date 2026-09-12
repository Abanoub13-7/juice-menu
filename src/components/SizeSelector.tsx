import type { SizeOption } from '../types/menu'

interface SizeSelectorProps {
  sizes: SizeOption[]
  selectedLabel: string
  onSelect: (label: string) => void
}

export default function SizeSelector({ sizes, selectedLabel, onSelect }: SizeSelectorProps) {
  if (sizes.length === 1) {
    return (
      <div className="inline-flex items-center gap-1.5 rounded-full bg-gold-400/15 px-3 py-1 border border-gold-400/30 self-start">
        <span className="text-sm font-bold text-gold-200">{sizes[0].price} ج.م</span>
      </div>
    )
  }

  return (
    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="اختر الحجم">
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
              'flex flex-col items-center rounded-lg px-2.5 py-1 min-w-[3.4rem] border transition-colors ' +
              (isSelected
                ? 'bg-gold-400 border-gold-400 text-teal-950'
                : 'bg-teal-950/50 border-white/10 text-cream hover:border-gold-400/40')
            }
          >
            <span className={'text-[11px] leading-none font-semibold ' + (isSelected ? 'text-teal-900' : 'text-gold-300/80')}>
              {s.label}
            </span>
            <span className="text-sm font-extrabold leading-tight mt-0.5">{s.price}</span>
          </button>
        )
      })}
    </div>
  )
}
