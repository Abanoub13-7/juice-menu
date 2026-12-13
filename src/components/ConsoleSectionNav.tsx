import { useEffect } from 'react'
import { useShop } from '../context/ShopContext'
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

export default function ConsoleSectionNav({ current }: { current: ConsoleSectionKey }) {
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
  // The sections live in the console's drawer and rail now; this component keeps only the
  // page title, which is what named the tab and the bookmark.
  return null
}
