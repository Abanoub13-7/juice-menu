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
  // A phone shows three chips and cuts the next one. The fade alone did not say "there is
  // more"; a line under the strip does, and it goes away as soon as the strip is swiped.
  const [overflowing, setOverflowing] = useState(false)
  const [swiped, setSwiped] = useState(false)

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const check = () => {
      setOverflowing(el.scrollWidth > el.clientWidth + 8)
      setSwiped(Math.abs(el.scrollLeft) > 24)
    }
    check()
    const ro = new ResizeObserver(check)
    ro.observe(el)
    el.addEventListener('scroll', check, { passive: true })
    return () => {
      ro.disconnect()
      el.removeEventListener('scroll', check)
    }
  }, [categories.length])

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
      {overflowing && !swiped && (
        <p className="pointer-events-none -mt-1 px-4 pb-1.5 text-[10.5px] font-bold text-muted-55 sm:hidden">
          اسحب لليسار تشوف باقي الأقسام ←
        </p>
      )}
    </nav>
  )
}
