import { useRef, useEffect, useState } from 'react'
import type { Category } from '../types/menu'
import { useLanguage } from '../lib/language'

interface CategoryNavProps {
  categories: Category[]
  activeId: string
  onSelect: (id: string) => void
}

export default function CategoryNav({ categories, activeId, onSelect }: CategoryNavProps) {
  const { t, pick } = useLanguage()
  const containerRef = useRef<HTMLDivElement>(null)
  const activeButtonRef = useRef<HTMLButtonElement>(null)
  const [headerH, setHeaderH] = useState(86)

  useEffect(() => {
    activeButtonRef.current?.scrollIntoView({
      behavior: 'smooth',
      inline: 'center',
      block: 'nearest',
    })
  }, [activeId])

  useEffect(() => {
    const header = document.querySelector('header')
    if (!header) return
    const sync = () => setHeaderH(header.getBoundingClientRect().height)
    sync()
    const ro = new ResizeObserver(sync)
    ro.observe(header)
    return () => ro.disconnect()
  }, [])

  return (
    <nav
      aria-label={t('menuCategories')}
      style={{ top: headerH }}
      className="sticky z-20 border-b border-line bg-paper/95 backdrop-blur"
    >
      <div
        ref={containerRef}
        className="no-scrollbar mx-auto flex max-w-6xl gap-2 overflow-x-auto px-4 py-3 [mask-image:linear-gradient(to_right,transparent,black_38px,black_calc(100%-38px),transparent)] sm:px-6 sm:[mask-image:none] md:flex-wrap md:overflow-visible"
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
                  ? 'bg-brand text-on-brand shadow-sm'
                  : 'border border-line-86 bg-white text-muted-43 hover:border-brand/40')
              }
            >
              {pick(cat.nameEn, cat.name)}
            </button>
          )
        })}
      </div>
    </nav>
  )
}
