import { useState } from 'react'
import { ConsoleSection } from './console'
import { ArrowDown, ArrowUp, Layers, Pencil, Plus, Power, Trash2 } from 'lucide-react'
import { CatalogError, deleteMenuCategory, moveMenuCategory, saveCategoryEnglish, saveMenuCategory, type MenuCategory } from '../lib/catalog'
import { uploadCategoryImage } from '../lib/platform'
import { getActiveShopId } from '../lib/shop'
import { CATEGORY_IMAGE_MAX_SIDE, resizeToWebp } from '../lib/imageResize'

const blankCategory = (sortOrder: number): MenuCategory => ({ id: '', name: '', name_en: null, image_url: null, sort_order: sortOrder, is_active: true })

type Props = { categories: MenuCategory[]; onRefresh: () => Promise<void>; onNotice: (message: string) => void }

function categoryError(error: unknown, fallback: string) {
  if (!(error instanceof CatalogError)) return fallback
  if (error.message.toLowerCase().includes('has products')) return 'لا يمكن حذف فئة مرتبطة بمنتجات. عطّلها بدلاً من ذلك.'
  if (error.message.toLowerCase().includes('admin role')) return 'هذا الإجراء متاح لحسابات الإدارة فقط'
  return error.userMessage || fallback
}

export default function CategoryManager({ categories, onRefresh, onNotice }: Props) {
  const [draft, setDraft] = useState<MenuCategory | null>(null)
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const editing = Boolean(draft && categories.some((category) => category.id === draft.id))

  async function run(action: () => Promise<void>, success: string, failure: string) {
    setSaving(true)
    try { await action(); await onRefresh(); onNotice(success); setError(null) }
    catch (actionError) { setError(categoryError(actionError, failure)) }
    finally { setSaving(false) }
  }

  async function uploadImage(file: File) {
    if (!draft) return
    setUploading(true)
    setError(null)
    try {
      const shopId = getActiveShopId()
      // The original is kept as uploaded; the menu links to the small copy.
      await uploadCategoryImage(shopId, file, '-orig').catch(() => null)
      const resized = await resizeToWebp(file)
      const url = await uploadCategoryImage(shopId, resized.file)
      setDraft((current) => (current ? { ...current, image_url: url } : current))
    } catch {
      setError('تعذر رفع الصورة، جرّب صورة أخرى')
    } finally {
      setUploading(false)
    }
  }

  async function save() {
    if (!draft?.name.trim()) { setError('اسم الفئة مطلوب'); return }
    if (!draft.id.trim() || !/^[a-z0-9-]+$/.test(draft.id.trim())) { setError('المعرف يستخدم حروفًا إنجليزية صغيرة وأرقامًا وشرطة فقط'); return }
    const wasEditing = categories.some((category) => category.id === draft.id)
    await run(async () => {
      const id = draft.id.trim()
      await saveMenuCategory({ ...draft, id, name: draft.name.trim(), image_url: draft.image_url?.trim() || null })
      await saveCategoryEnglish({ id, nameEn: draft.name_en ?? '', reviewed: true })
    }, wasEditing ? 'تم تحديث الفئة بنجاح' : 'تمت إضافة الفئة بنجاح', 'تعذر حفظ الفئة')
    setDraft(null)
  }

  return (
    <ConsoleSection
      icon={<Layers className="h-4 w-4" aria-hidden="true" />}
      title="إدارة الفئات"
      meta={`${categories.length} فئة`}
    >
    <div className="rounded-2xl border border-white/10 bg-white/[0.045] p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-white/50">الاسم والصورة والترتيب والحالة تظهر فورًا في المنيو الحي.</p>
        <button type="button" onClick={() => { setError(null); setDraft(blankCategory(categories.length + 1)) }} className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-full bg-white px-3 text-xs font-extrabold text-[#07170f]"><Plus className="h-4 w-4" aria-hidden="true" />إضافة فئة</button>
      </div>
      {error && <p className="mb-3 rounded-xl bg-[#ff9f1c]/15 px-3 py-2 text-xs font-bold text-[#ff9f1c]">{error}</p>}
      {categories.length === 0 ? <p className="rounded-xl bg-white/[0.03] p-3 text-sm text-white/50">لا توجد فئات بعد.</p> : <div className="grid gap-2 sm:grid-cols-2">
        {categories.map((category, index) => <div key={category.id} className="flex flex-wrap items-center gap-3 rounded-xl bg-white/[0.03] p-2">
          <div className="flex h-12 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-white/[0.04]">{category.image_url ? <img src={category.image_url} alt="" className="h-full w-full object-contain" onError={(event) => { event.currentTarget.style.display = 'none' }} /> : '—'}</div>
          <div className="min-w-0 flex-1 basis-32"><p className="truncate font-bold">{category.name}</p>{category.name_en ? <p className="truncate text-[11px] text-white/50" dir="ltr">{category.name_en}</p> : <p className="truncate text-[11px] text-[#ffcf8a]">بلا اسم إنجليزي</p>}<p className="text-[11px] text-white/50">ترتيب {category.sort_order} · {category.is_active ? 'نشطة' : 'متوقفة'}</p></div>
          <div className="flex w-full shrink-0 justify-end gap-1 sm:w-auto">
            <button type="button" title="تحريك لأعلى" aria-label={`تحريك ${category.name} لأعلى`} onClick={() => void run(() => moveMenuCategory(category.id, -1), 'تم تغيير ترتيب الفئة', 'تعذر تغيير ترتيب الفئة')} disabled={saving || index === 0} className="rounded-lg p-1.5 disabled:opacity-35"><ArrowUp className="h-4 w-4" /></button>
            <button type="button" title="تحريك لأسفل" aria-label={`تحريك ${category.name} لأسفل`} onClick={() => void run(() => moveMenuCategory(category.id, 1), 'تم تغيير ترتيب الفئة', 'تعذر تغيير ترتيب الفئة')} disabled={saving || index === categories.length - 1} className="rounded-lg p-1.5 disabled:opacity-35"><ArrowDown className="h-4 w-4" /></button>
            <button type="button" title={category.is_active ? 'تعطيل' : 'تفعيل'} aria-label={`${category.is_active ? 'تعطيل' : 'تفعيل'} ${category.name}`} onClick={() => void run(() => saveMenuCategory({ ...category, is_active: !category.is_active }), category.is_active ? 'تم تعطيل الفئة' : 'تم تفعيل الفئة', 'تعذر تغيير حالة الفئة')} disabled={saving} className={`rounded-lg p-1.5 ${category.is_active ? 'text-[#ff9f1c]' : 'text-[#b9ef7a]'}`}><Power className="h-4 w-4" /></button>
            <button type="button" title="تعديل" aria-label={`تعديل ${category.name}`} onClick={() => { setError(null); setDraft({ ...category }) }} disabled={saving} className="rounded-lg p-1.5"><Pencil className="h-4 w-4" /></button>
            <button type="button" title="حذف" aria-label={`حذف ${category.name}`} onClick={() => { if (window.confirm(`هل أنت متأكد من حذف الفئة «${category.name}»؟ لن تُحذف أي منتجات.`)) void run(() => deleteMenuCategory(category.id), 'تم حذف الفئة بنجاح', 'تعذر حذف الفئة') }} disabled={saving} className="rounded-lg p-1.5 text-[#ff9f1c]"><Trash2 className="h-4 w-4" /></button>
          </div>
        </div>)}
      </div>}
      {draft && (
        <div
          className="fixed inset-0 z-[80] flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={editing ? 'تعديل الفئة' : 'إضافة فئة'}
          onClick={() => { if (!saving) { setDraft(null); setError(null) } }}
        >
          {/* A sheet with its own surface, not a panel laid over the list: the form used
              to be drawn on a 4% white wash, so the categories behind it read straight
              through the fields. It now sits on a solid forest surface over a dark scrim,
              takes the whole height it needs, scrolls by itself, and keeps save and cancel
              in a row pinned to its bottom, clear of everything behind it. */}
          <div
            onClick={(event) => event.stopPropagation()}
            className="pf-paper flex max-h-[calc(100dvh-0.5rem)] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-line bg-paper shadow-2xl sm:max-h-[calc(100dvh-2rem)] sm:rounded-2xl"
          >
            <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
              <h3 className="font-display text-lg font-bold text-ink">{editing ? 'تعديل الفئة' : 'إضافة فئة'}</h3>
              <button
                type="button"
                onClick={() => { if (!saving) { setDraft(null); setError(null) } }}
                disabled={saving}
                aria-label="إغلاق"
                className="flex h-8 w-8 items-center justify-center rounded-full text-muted-50 active:scale-95 disabled:opacity-40"
              >
                ×
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
              {error && <p className="mb-3 rounded-xl bg-[#ff9f1c]/15 px-3 py-2 text-xs font-bold text-[#ff9f1c]">{error}</p>}
              <div className="space-y-3">
                <label className="block text-[16px] font-bold text-muted-55 md:text-xs">معرف الفئة<input disabled={editing || saving} value={draft.id} onChange={(event) => setDraft({ ...draft, id: event.target.value })} placeholder="مثال: hot-drinks" dir="ltr" className="mt-1 w-full rounded-xl border border-line bg-white p-2 text-[16px] text-ink outline-none focus:border-brand md:text-sm disabled:bg-paper-95" /></label>
                <label className="block text-[16px] font-bold text-muted-55 md:text-xs">اسم الفئة<input disabled={saving} value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} className="mt-1 w-full rounded-xl border border-line bg-white p-2 text-[16px] text-ink outline-none focus:border-brand md:text-sm" /></label>
                <label className="block text-[16px] font-bold text-muted-55 md:text-xs">اسم الفئة بالإنجليزي<input disabled={saving} value={draft.name_en ?? ''} onChange={(event) => setDraft({ ...draft, name_en: event.target.value })} dir="ltr" className="mt-1 w-full rounded-xl border border-line bg-white p-2 text-[16px] text-ink outline-none focus:border-brand md:text-sm" /></label>
                <label className="block text-[16px] font-bold text-muted-55 md:text-xs">رابط الصورة (اختياري)<input disabled={saving} value={draft.image_url ?? ''} onChange={(event) => setDraft({ ...draft, image_url: event.target.value })} type="url" dir="ltr" className="mt-1 w-full rounded-xl border border-line bg-white p-2 text-[16px] text-ink outline-none focus:border-brand md:text-sm" /></label>
                <div className="flex flex-wrap items-center gap-2">
                  <label className={`inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-full border border-line px-3 text-xs font-bold text-brand-strong ${saving || uploading ? 'opacity-50' : ''}`}>
                    {uploading ? 'جارِ رفع الصورة...' : 'أو ارفع صورة من الجهاز'}
                    <input type="file" accept="image/*" className="hidden" disabled={saving || uploading} onChange={(event) => { const file = event.target.files?.[0]; if (file) void uploadImage(file); event.target.value = '' }} />
                  </label>
                  <span className="text-[11px] text-muted-55">تُصغَّر تلقائيًا إلى {CATEGORY_IMAGE_MAX_SIDE} بكسل بصيغة WebP، والأصل محفوظ.</span>
                </div>
                <label className="flex items-center gap-2 text-[16px] text-ink md:text-sm"><input disabled={saving} type="checkbox" checked={draft.is_active} onChange={(event) => setDraft({ ...draft, is_active: event.target.checked })} />نشطة وتظهر للزوار</label>
              </div>
            </div>

            <div className="flex gap-2 border-t border-line bg-paper px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3">
              <button type="button" onClick={() => void save()} disabled={saving} className="min-h-11 flex-1 rounded-xl bg-brand px-4 text-sm font-extrabold text-on-brand disabled:opacity-50">{saving ? 'جارِ الحفظ...' : 'حفظ'}</button>
              <button type="button" onClick={() => { if (!saving) { setDraft(null); setError(null) } }} disabled={saving} className="min-h-11 rounded-xl border border-line px-4 text-sm text-muted">إلغاء</button>
            </div>
          </div>
        </div>
      )}
    </div>
    </ConsoleSection>
  )
}
