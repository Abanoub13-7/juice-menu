import { Search, Sun } from 'lucide-react'
import { shopInfo } from '../data/menu'

interface HeaderProps {
  onSearchOpen: () => void
}

export default function Header({ onSearchOpen }: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 bg-teal-900/95 backdrop-blur border-b border-gold-400/20">
      <div className="mx-auto flex max-w-2xl items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gold-400/15 border border-gold-400/40">
            <Sun className="h-[18px] w-[18px] text-gold-300" strokeWidth={1.75} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h1 className="font-display text-lg leading-tight text-cream truncate">{shopInfo.nameAr}</h1>
            <p className="text-[11px] tracking-wide text-gold-300/80 leading-tight truncate">{shopInfo.nameEn}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={onSearchOpen}
          aria-label="بحث في المنيو"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-teal-800 text-cream/90 border border-white/10 transition-colors hover:bg-teal-700 active:scale-95"
        >
          <Search className="h-5 w-5" strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
    </header>
  )
}
