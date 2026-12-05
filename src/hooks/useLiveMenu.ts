import { useCallback, useEffect, useState } from 'react'
import { buildLiveCategories, getCatalog, getMenuCategories, getMenuSizeLabels, type MenuCategory } from '../lib/catalog'
import { clearMenuBundle } from '../lib/menuBundle'
import { isSupabaseConfigured } from '../lib/supabase'
import type { Category } from '../types/menu'

export function useLiveMenu() {
  const [categories, setCategories] = useState<Category[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    try {
      setError(null)
      // Category metadata is optional: a missing RPC (for example when the
      // migration is not applied yet) must not take down the live menu that
      // getCatalog() provides.
      const [rows, managedCategories, sizeLabels] = await Promise.all([
        getCatalog(),
        getMenuCategories().catch((err: unknown) => {
          if (import.meta.env.DEV) console.warn('get_menu_categories is unavailable, falling back to the static categories:', err)
          return [] as MenuCategory[]
        }),
        getMenuSizeLabels().catch(() => ({}) as Record<string, string>),
      ])
      // The built-in menu is now only a stand-in for a shop whose catalog came back empty
      // (an offline copy, or a shop that has not loaded anything yet). It is imported on
      // demand, so the 18 KB of static menu never travels to a visitor who has the live one.
      let fallback: Category[] = []
      if (rows.length === 0) fallback = (await import('../data/menu')).menu
      setCategories(buildLiveCategories(rows, fallback, managedCategories, sizeLabels))
    } catch (err) {
      if (isSupabaseConfigured) {
        setCategories([])
        setError(err instanceof Error ? err.message : 'تعذر تحميل المنيو الحالية')
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
    // Coming back to the tab asks the database again, so the cached bundle is dropped first.
    const onFocus = () => { clearMenuBundle(); void refresh() }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [refresh])

  return { categories, loading, error, refresh }
}
