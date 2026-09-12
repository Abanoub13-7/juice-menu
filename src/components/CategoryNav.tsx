import { useRef, useEffect } from 'react'
import type { Category } from '../types/menu'

interface CategoryNavProps {
  categories: Category[]
  activeId: string
  onSelect: (id: string) => void
}

export default function CategoryNav({ categories, activeId, onSelect }: CategoryNavProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const activeButtonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    activeButtonRef.current?.scrollIntoView({
      behavior: 'smooth',
      inline: 'center',
      block: 'nearest',
    })
  }, [activeId])

  return (
    <nav
      aria-label="فئات المنيو"
      className="sticky top-[60px] z-20 bg-teal-900/95 backdrop-blur border-b border-white/5"
    >
      <div
        ref={containerRef}
        className="no-scrollbar mx-auto flex max-w-2xl gap-2 overflow-x-auto px-4 py-2.5"
      >
        {categories.map((cat) => {
          const isActive = cat.id === activeId
          return (
            <button
              key={cat.id}
              ref={isActive ? activeButtonRef : undefined}
              type="button"
              onClick={() => onSelect(cat.id)}
              aria-current={isActive ? 'true' : undefined}
              className={
                'shrink-0 rounded-full px-4 py-1.5 text-sm font-bold whitespace-nowrap transition-colors ' +
                (isActive
                  ? 'bg-gold-400 text-teal-950'
                  : 'bg-teal-800/70 text-cream/80 border border-white/10 hover:bg-teal-800')
              }
            >
              {cat.name}
            </button>
          )
        })}
      </div>
    </nav>
  )
}
