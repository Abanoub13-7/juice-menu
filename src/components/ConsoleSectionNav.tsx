import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { useShopPath } from '../context/ShopContext'

/**
 * The strip under a console page's header: the pages that make up «لوحة التحكم»,
 * with the one you are on lit, and the way back to the hub that lists them all. The way
 * back rides in the same wrapping row as the pages, so it costs no line of its own; a
 * page that prints it in its own header passes back="none" so it is not printed twice.
 *
 * It wraps instead of scrolling, so every page of the section is visible on a phone
 * without a sideways swipe and without pushing the page itself sideways.
 */
export type ConsoleSectionKey = 'overview' | 'day' | 'online' | 'all' | 'tables' | 'delivery' | 'staff'

const PAGES: { key: ConsoleSectionKey; path: string; label: string }[] = [
  { key: 'overview', path: 'admin/overview', label: 'نظرة عامة' },
  { key: 'day', path: 'admin/day', label: 'الطلبات والمنتجات' },
  { key: 'online', path: 'admin/orders', label: 'طلبات أونلاين' },
  { key: 'all', path: 'admin/all-orders', label: 'كل الطلبات' },
  { key: 'tables', path: 'admin/tables', label: 'الطاولات' },
  { key: 'delivery', path: 'admin/delivery', label: 'التوصيل' },
  { key: 'staff', path: 'admin/staff', label: 'الموظفين' },
]

export default function ConsoleSectionNav({ current, back = 'inline' }: { current: ConsoleSectionKey; back?: 'inline' | 'none' }) {
  const p = useShopPath()
  return (
    <nav aria-label="أقسام لوحة التحكم" className="mb-3">
      <div className="flex flex-wrap items-center gap-1">
        {PAGES.map((page) => {
          const active = page.key === current
          return (
            <Link
              key={page.key}
              to={p(page.path)}
              aria-current={active ? 'page' : undefined}
              className={`inline-flex min-h-8 items-center rounded-full border px-2.5 text-[11.5px] font-bold transition ${
                active
                  ? 'border-[#8ee035] bg-[#8ee035] text-[#07170f]'
                  : 'border-white/10 text-[#9fb8a8] hover:bg-white/[0.06]'
              }`}
            >
              {page.label}
            </Link>
          )
        })}
        {back === 'inline' && (
          <Link
            to={p('admin/dashboard')}
            className="ms-auto inline-flex min-h-8 items-center gap-1 px-1 text-[11px] font-bold text-[#9fb8a8]"
          >
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            كل الأقسام
          </Link>
        )}
      </div>
    </nav>
  )
}
