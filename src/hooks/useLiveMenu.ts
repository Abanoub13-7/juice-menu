import { useCallback, useEffect, useState } from 'react'
import { buildLiveCategories, getCatalog, getMenuCategories, getMenuSizeLabels, type MenuCategory } from '../lib/catalog'
import { clearMenuBundle } from '../lib/menuBundle'
import { loadMenuSnapshot, saveMenuSnapshotMenu } from '../lib/menuSnapshot'
import { getActiveShopId } from '../lib/shop'
import { isSupabaseConfigured } from '../lib/supabase'
import type { Category } from '../types/menu'

/**
 * The shop's menu: the live one when the database answers, and otherwise the copy this
 * phone saved on an earlier visit.
 *
 * The saved copy is never presented as the live menu. `savedAt` is the time of the read
 * it came from, and the page shows it, so a guest who has no connection sees an honest
 * «منيو محفوظ من آخر زيارة» instead of a menu that looks current.
 */
export function useLiveMenu() {
  const [categories, setCategories] = useState<Category[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  /** When the shown menu is a saved copy, the moment it was read. Null for the live one. */
  const [savedAt, setSavedAt] = useState<number | null>(null)

  const refresh = useCallback(async () => {
    // The copy on the phone answers before the network when there is nothing to ask, and
    // answers in place of a read that is taking too long: the menu must never be a
    // «جارِ تحميل المنيو...» line on a page that already has its shop, its address and its
    // pictures, which is exactly what a read with no deadline left on the screen.
    const saved = loadMenuSnapshot(getActiveShopId())
    const showSaved = () => {
      if (!saved || saved.catalog.length === 0) return false
      setCategories(buildLiveCategories(saved.catalog, [], saved.categories, saved.sizeLabels))
      setSavedAt(saved.at)
      setError(null)
      return true
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false && showSaved()) {
      setLoading(false)
      return
    }
    let answered = false
    const deadline = window.setTimeout(() => {
      if (answered) return
      if (showSaved()) setLoading(false)
    }, 6000)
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
      setSavedAt(null)
      // Saved after the page has its menu, never before: a failed save costs the offline
      // copy and nothing else.
      if (rows.length > 0) {
        saveMenuSnapshotMenu(getActiveShopId(), { catalog: rows, categories: managedCategories, sizeLabels })
      }
    } catch (err) {
      if (isSupabaseConfigured) {
        // No database answer: a shop this phone has already opened keeps its menu,
        // clearly marked as the copy from that visit.
        const saved = loadMenuSnapshot(getActiveShopId())
        if (saved && saved.catalog.length > 0) {
          setCategories(buildLiveCategories(saved.catalog, [], saved.categories, saved.sizeLabels))
          setSavedAt(saved.at)
          setError(null)
        } else {
          setCategories([])
          setError(err instanceof Error ? err.message : 'تعذر تحميل المنيو الحالية')
        }
      }
    } finally {
      answered = true
      window.clearTimeout(deadline)
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
    // Coming back to the tab asks the database again, so the cached bundle is dropped first.
    const onFocus = () => { clearMenuBundle(); void refresh() }
    // The connection came back: replace the saved copy with the live menu straight away.
    const onOnline = () => { clearMenuBundle(); void refresh() }
    window.addEventListener('focus', onFocus)
    window.addEventListener('online', onOnline)
    return () => {
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('online', onOnline)
    }
  }, [refresh])

  return { categories, loading, error, refresh, savedAt }
}
