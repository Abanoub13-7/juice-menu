import { useCallback, useEffect, useMemo, useState } from 'react'
import { Check, Loader2 } from 'lucide-react'
import {
  CatalogError,
  getAdminCatalog,
  getAdminMenuCategories,
  saveCategoryEnglish,
  saveProductEnglish,
  type CatalogRow,
  type MenuCategory,
} from '../lib/catalog'
import { getAdminMenuAddons, saveAddonEnglish, type AdminMenuAddon } from '../lib/addons'

interface ProductLine {
  id: string
  nameAr: string
  nameEn: string
  ingredientsAr: string
  ingredientsEn: string
  reviewed: boolean
}

type Props = { onNotice: (message: string) => void }

/**
 * The English beside the Arabic, in one place.
 *
 * Every line here is a draft until the owner marks it reviewed: the menu shows the English
 * as soon as it exists, and the flag is how he knows what he has actually read. A line with
 * no English at all falls back to the Arabic on the page, so nothing is ever blank.
 */
export default function EnglishReviewPanel({ onNotice }: Props) {
  const [rows, setRows] = useState<CatalogRow[]>([])
  const [categories, setCategories] = useState<MenuCategory[]>([])
  const [addons, setAddons] = useState<AdminMenuAddon[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [onlyUnreviewed, setOnlyUnreviewed] = useState(true)
  const [savingKey, setSavingKey] = useState<string | null>(null)
  const [drafts, setDrafts] = useState<Record<string, { name: string; ingredients: string }>>({})

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [catalogRows, categoryRows, addonRows] = await Promise.all([
        getAdminCatalog(),
        getAdminMenuCategories().catch(() => [] as MenuCategory[]),
        getAdminMenuAddons().catch(() => [] as AdminMenuAddon[]),
      ])
      setRows(catalogRows)
      setCategories(categoryRows)
      setAddons(addonRows)
      setError(null)
    } catch (err) {
      setError(err instanceof CatalogError ? err.userMessage : 'تعذر تحميل الترجمة')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  const products = useMemo<ProductLine[]>(() => {
    const map = new Map<string, ProductLine>()
    for (const row of rows) {
      if (map.has(row.product_id)) continue
      map.set(row.product_id, {
        id: row.product_id,
        nameAr: row.product_name,
        nameEn: row.product_name_en ?? '',
        ingredientsAr: row.ingredients ?? '',
        ingredientsEn: row.ingredients_en ?? '',
        reviewed: Boolean(row.en_reviewed),
      })
    }
    return Array.from(map.values()).sort((a, b) => a.nameAr.localeCompare(b.nameAr, 'ar'))
  }, [rows])

  const pendingProducts = products.filter((item) => !item.reviewed)
  const pendingCategories = categories.filter((item) => !item.en_reviewed)
  const pendingAddons = addons.filter((item) => !item.en_reviewed)
  const totalPending = pendingProducts.length + pendingCategories.length + pendingAddons.length

  const draftFor = (key: string, name: string, ingredients = '') => drafts[key] ?? { name, ingredients }

  async function saveProduct(item: ProductLine) {
    const key = `p:${item.id}`
    const draft = draftFor(key, item.nameEn, item.ingredientsEn)
    setSavingKey(key)
    try {
      const updated = await saveProductEnglish({
        productId: item.id,
        nameEn: draft.name,
        ingredientsEn: draft.ingredients,
        reviewed: true,
      })
      onNotice(updated > 0 ? 'تم حفظ ترجمة المنتج' : 'لم يتغير شيء — تأكد أن المنتج موجود')
      setDrafts((current) => { const next = { ...current }; delete next[key]; return next })
      await load()
    } catch (err) {
      setError(err instanceof CatalogError ? err.userMessage : 'تعذر حفظ الترجمة')
    } finally {
      setSavingKey(null)
    }
  }

  async function saveCategory(item: MenuCategory) {
    const key = `c:${item.id}`
    const draft = draftFor(key, item.name_en ?? '')
    setSavingKey(key)
    try {
      await saveCategoryEnglish({ id: item.id, nameEn: draft.name, reviewed: true })
      onNotice('تم حفظ ترجمة الفئة')
      setDrafts((current) => { const next = { ...current }; delete next[key]; return next })
      await load()
    } catch (err) {
      setError(err instanceof CatalogError ? err.userMessage : 'تعذر حفظ الترجمة')
    } finally {
      setSavingKey(null)
    }
  }

  async function saveAddon(item: AdminMenuAddon) {
    const key = `a:${item.id}`
    const draft = draftFor(key, item.nameEn ?? '')
    setSavingKey(key)
    try {
      await saveAddonEnglish({ id: item.id, nameEn: draft.name, reviewed: true })
      onNotice('تم حفظ ترجمة الإضافة')
      setDrafts((current) => { const next = { ...current }; delete next[key]; return next })
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ الترجمة')
    } finally {
      setSavingKey(null)
    }
  }

  const inputClass = 'mt-1 w-full rounded-lg border border-[#e5ded1] p-2 text-sm'
  const cardClass = 'flex flex-wrap items-end gap-2 rounded-xl bg-[#faf8f3] p-2'

  return (
    <section className="mb-8 rounded-2xl border border-[#e8e0d2] bg-white p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-xl font-bold">الترجمة الإنجليزية</h2>
          <p className="text-xs text-[#7c847b]">
            {loading ? 'جارِ التحميل...' : `${totalPending} سطر محتاج مراجعة من ${products.length + categories.length + addons.length}`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs font-bold text-[#687268]">
            <input type="checkbox" checked={onlyUnreviewed} onChange={(event) => setOnlyUnreviewed(event.target.checked)} />
            غير المراجَع فقط
          </label>
        </div>
      </div>

      {error && <p className="mb-3 rounded-xl bg-[#fff0e7] px-3 py-2 text-xs font-bold text-[#c5683e]">{error}</p>}

      {!loading && (
        <div className="space-y-5">
          <div>
            <h3 className="mb-2 text-sm font-bold">الفئات</h3>
            <div className="grid gap-2 sm:grid-cols-2">
              {(onlyUnreviewed ? pendingCategories : categories).map((item) => {
                const key = `c:${item.id}`
                const draft = draftFor(key, item.name_en ?? '')
                return (
                  <div key={key} className={cardClass}>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-bold text-[#687268]">{item.name}</p>
                      <input dir="ltr" value={draft.name} onChange={(event) => setDrafts((current) => ({ ...current, [key]: { ...draft, name: event.target.value } }))} className={inputClass} placeholder="English name" />
                    </div>
                    <button type="button" onClick={() => void saveCategory(item)} disabled={savingKey === key} className="mb-0.5 inline-flex min-h-9 items-center gap-1 rounded-full bg-[#2f805e] px-3 text-xs font-bold text-white disabled:opacity-50">
                      {savingKey === key ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} حفظ
                    </button>
                  </div>
                )
              })}
            </div>
          </div>

          <div>
            <h3 className="mb-2 text-sm font-bold">الإضافات</h3>
            <div className="grid gap-2 sm:grid-cols-2">
              {(onlyUnreviewed ? pendingAddons : addons).map((item) => {
                const key = `a:${item.id}`
                const draft = draftFor(key, item.nameEn ?? '')
                return (
                  <div key={key} className={cardClass}>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-bold text-[#687268]">{item.name}</p>
                      <input dir="ltr" value={draft.name} onChange={(event) => setDrafts((current) => ({ ...current, [key]: { ...draft, name: event.target.value } }))} className={inputClass} placeholder="English name" />
                    </div>
                    <button type="button" onClick={() => void saveAddon(item)} disabled={savingKey === key} className="mb-0.5 inline-flex min-h-9 items-center gap-1 rounded-full bg-[#2f805e] px-3 text-xs font-bold text-white disabled:opacity-50">
                      {savingKey === key ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} حفظ
                    </button>
                  </div>
                )
              })}
            </div>
          </div>

          <div>
            <h3 className="mb-2 text-sm font-bold">المنتجات</h3>
            <div className="max-h-[28rem] space-y-2 overflow-y-auto pr-1">
              {(onlyUnreviewed ? pendingProducts : products).map((item) => {
                const key = `p:${item.id}`
                const draft = draftFor(key, item.nameEn, item.ingredientsEn)
                return (
                  <div key={key} className={cardClass}>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-bold text-[#687268]">{item.nameAr}</p>
                      <input dir="ltr" value={draft.name} onChange={(event) => setDrafts((current) => ({ ...current, [key]: { ...draft, name: event.target.value } }))} className={inputClass} placeholder="English name" />
                      {item.ingredientsAr && (
                        <input dir="ltr" value={draft.ingredients} onChange={(event) => setDrafts((current) => ({ ...current, [key]: { ...draft, ingredients: event.target.value } }))} className={inputClass} placeholder="English ingredients" />
                      )}
                    </div>
                    <button type="button" onClick={() => void saveProduct(item)} disabled={savingKey === key} className="mb-0.5 inline-flex min-h-9 items-center gap-1 rounded-full bg-[#2f805e] px-3 text-xs font-bold text-white disabled:opacity-50">
                      {savingKey === key ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} حفظ
                    </button>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
