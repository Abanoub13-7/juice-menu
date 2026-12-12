import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { useShop, useShopPath } from '../context/ShopContext'
import { setPageTitle } from '../lib/pageTitle'

/**
 * The strip under a console page's header: the pages that make up «لوحة التحكم»,
 * with the one you are on lit, and the way back to the hub that lists them all. A page that
 * prints that way back in its own header passes back={false} so it is not printed twice.
 *
 * It wraps instead of scrolling, so every page of the section is visible on a phone
 * without a sideways swipe and without pushing the page itself sideways.
 */
export type ConsoleSectionKey = 'overview' | 'day' | 'online' | 'all' | 'tables' | 'delivery' | 'staff' | 'notifications'

const PAGES: { key: ConsoleSectionKey; path: string; label: string }[] = [
  { key: 'overview', path: 'admin/overview', label: 'نظرة عامة' },
  { key: 'day', path: 'admin/day', label: 'الطلبات والمنتجات' },
  { key: 'online', path: 'admin/orders', label: 'طلبات أونلاين' },
  { key: 'all', path: 'admin/all-orders', label: 'كل الطلبات' },
  { key: 'tables', path: 'admin/tables', label: 'الطاولات' },
  { key: 'delivery', path: 'admin/delivery', label: 'التوصيل' },
  { key: 'staff', path: 'admin/staff', label: 'الموظفين' },
  { key: 'notifications', path: 'admin/notifications', label: 'الإشعارات' },
]

export default function ConsoleSectionNav({ current, back = true }: { current: ConsoleSectionKey; back?: boolean }) {
  const p = useShopPath()
  const shop = useShop()
  // Every console page carried the customer menu's title, so a tab full of consoles was
  // indistinguishable and a bookmark named the menu. The page names itself instead.
  useEffect(() => {
    const page = PAGES.find((entry) => entry.key === current)
    if (!page) return
    setPageTitle(page.label)
    document.title = `${page.label} · ${shop.name_ar}`
    return () => setPageTitle(null)
  }, [current, shop.name_ar])
  return (
    <nav aria-label="أقسام لوحة التحكم" className="mb-4">
      {back && (
        <Link
          to={p('admin/dashboard')}
          className="mb-2 inline-flex min-h-8 items-center gap-1 text-[12px] font-bold text-[#9fb8a8]"
        >
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          كل الأقسام
        </Link>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        {PAGES.map((page) => {
          const active = page.key === current
          return (
            <Link
              key={page.key}
              to={p(page.path)}
              aria-current={active ? 'page' : undefined}
              className={`inline-flex min-h-9 items-center rounded-full border px-3 text-[12px] font-bold transition ${
                active
                  ? 'border-[#8ee035] bg-[#8ee035] text-[#07170f]'
                  : 'border-white/10 text-[#9fb8a8] hover:bg-white/[0.06]'
              }`}
            >
              {page.label}
            </Link>
          )
        })}
      </div>
    </nav>
  )
}
