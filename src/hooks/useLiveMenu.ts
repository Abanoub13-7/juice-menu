import { useCallback, useEffect, useState } from 'react'
import { menu } from '../data/menu'
import { buildLiveCategories, getCatalog } from '../lib/catalog'
import { isSupabaseConfigured } from '../lib/supabase'

export function useLiveMenu() {
  const [categories, setCategories] = useState(menu)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    try {
      setError(null)
      const rows = await getCatalog()
      setCategories(buildLiveCategories(rows, menu))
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
    const onFocus = () => void refresh()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [refresh])

  return { categories, loading, error, refresh }
}
