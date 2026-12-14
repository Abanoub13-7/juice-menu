import { useCallback, useEffect, useState } from 'react'
import { ConsoleSection } from './console'
import { Check, ChevronDown, ListChecks, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { createMenuAddon, deleteMenuAddon, getAddonSettingsAdmin, getAdminMenuAddons, saveAddonEnglish, setAddonBlockedSizes, updateMenuAddon, type AdminMenuAddon } from '../lib/addons'

/**
 * The shop's add-ons: one compact line each, opened for editing on a tap.
 *
 * A closed line carries what he scans the list for - the name, its English name,
 * the price and whether guests can see it - so the whole list fits on a phone
 * screen. The fields live inside the opened line, which is where the editing
 * happens. An open line keeps what was typed even if it is closed again.
 */
export default function AdminAddonManager({ onNotice, sizes }: { onNotice: (message: string) => void; sizes: string[] }) {
  const [addons, setAddons] = useState<AdminMenuAddon[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [savingId, setSavingId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [confirmingId, setConfirmingId] = useState<string | null>(null)
  const [newName, setNewName] = useState('')
  const [newNameEn, setNewNameEn] = useState('')
  const [newPrice, setNewPrice] = useState('')
  const [blockedSizes, setBlockedSizes] = useState<string[]>([])
  const [confirmSize, setConfirmSize] = useState<string | null>(null)
  // One add-on open at a time, and the new-add-on form folded away until asked for.
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [showNew, setShowNew] = useState(false)

  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      const [rows, settings] = await Promise.all([getAdminMenuAddons(), getAddonSettingsAdmin().catch(() => null)])
      setAddons(rows)
      if (settings) setBlockedSizes(settings.blockedSizes)
      setError(null)
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'تعذر تحميل الإضافات')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void refresh() }, [refresh])

  async function save(addon: AdminMenuAddon) {
    if (!addon.name.trim() || !Number.isFinite(addon.price) || addon.price < 0 || Math.round(addon.price * 100) !== addon.price * 100) {
      setError('تحقق من اسم الإضافة والسعر')
      return
    }
    setSavingId(addon.id)
    try {
      await updateMenuAddon(addon)
      await saveAddonEnglish({ id: addon.id, nameEn: addon.nameEn ?? '', reviewed: true })
      await refresh()
      onNotice('تم حفظ بيانات الإضافة')
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'تعذر حفظ الإضافة')
    } finally {
      setSavingId(null)
    }
  }

  async function create() {
    const price = Number(newPrice)
    if (!newName.trim()) { setError('اكتب اسم الإضافة'); return }
    if (!Number.isFinite(price) || price < 0 || Math.round(price * 100) !== price * 100) { setError('أدخل سعرًا صحيحًا للإضافة'); return }
    setCreating(true)
    try {
      await createMenuAddon({ name: newName, nameEn: newNameEn, price })
      setNewName(''); setNewNameEn(''); setNewPrice('')
      await refresh()
      onNotice('تمت إضافة الإضافة الجديدة')
      setShowNew(false)
      setError(null)
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : 'تعذر إضافة الإضافة')
    } finally {
      setCreating(false)
    }
  }

  /** One switch for the whole shop: a size that never gets add-ons, on every product. */
  async function toggleBlockedSize(size: string) {
    const next = blockedSizes.includes(size) ? blockedSizes.filter((item) => item !== size) : [...blockedSizes, size]
    setSavingId('__sizes__')
    try {
      const saved = await setAddonBlockedSizes(next)
      setBlockedSizes(saved)
      setConfirmSize(null)
      onNotice(saved.includes(size) ? `مفيش إضافات على المقاس ${size} في كل المنتجات` : `الإضافات رجعت على المقاس ${size}`)
      setError(null)
    } catch (sizeError) {
      setError(sizeError instanceof Error ? sizeError.message : 'تعذر حفظ المقاسات')
    } finally {
      setSavingId(null)
    }
  }

  async function remove(addon: AdminMenuAddon) {
    setSavingId(addon.id)
    try {
      await deleteMenuAddon(addon.id)
      setConfirmingId(null)
      setExpandedId(null)
      await refresh()
      onNotice('تم حذف الإضافة')
      setError(null)
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : 'تعذر حذف الإضافة')
    } finally {
      setSavingId(null)
    }
  }

  const live = addons.filter((addon) => addon.is_active).length

  return (
    <ConsoleSection
      icon={<ListChecks className="h-4 w-4" aria-hidden="true" />}
      title="إضافات المنتجات"
      meta={loading ? 'بنحمّل' : `${addons.length} ${addons.length === 1 ? 'إضافة' : 'إضافات'} · ${live} ظاهرة`}
    >
    <div dir="rtl" className="rounded-2xl border border-white/10 bg-white/[0.045] p-3 shadow-sm sm:p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] leading-4 text-white/50">دوس على أي إضافة تفتح تفاصيلها.</p>
        </div>
        <button type="button" onClick={() => void refresh()} disabled={loading} aria-label="تحديث الإضافات" className="flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-white/15 px-3 text-[11px] font-bold text-white/70 disabled:opacity-50">
          <RefreshCw className={'h-4 w-4 ' + (loading ? 'animate-spin' : '')} />
          <span>تحديث</span>
        </button>
      </div>

      {error && <p role="alert" className="mt-2 rounded-xl bg-[#ff9f1c]/15 px-3 py-2 text-xs font-bold text-[#ff9f1c]">{error}</p>}

      {sizes.length > 1 && (
        <div className="mt-3 rounded-xl border border-white/10 bg-white/[0.03] p-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-[11px] font-bold text-white">بدون إضافات على المقاسات</p>
            <p className="text-[10px] text-[#ffcf8a]">قاعدة على كل المنتجات</p>
          </div>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {sizes.map((size) => {
              const off = blockedSizes.includes(size)
              return (
                <button key={size} type="button" onClick={() => (off ? void toggleBlockedSize(size) : setConfirmSize(size))} disabled={savingId === '__sizes__'} aria-pressed={off} aria-label={off ? `رجّع الإضافات على مقاس ${size}` : `بدون إضافات على مقاس ${size}`} className={'min-h-8 rounded-full border px-2.5 text-[11px] font-bold disabled:opacity-50 ' + (off ? 'border-white/10 bg-white/5 text-white/50' : 'border-[#8ee035] bg-white/[0.04] text-[#b9ef7a]')}>
                  {off ? `${size} — موقوفة` : size}
                </button>
              )
            })}
          </div>
          {confirmSize && (
            <div className="mt-2 rounded-lg border border-[#ff9f1c]/25 bg-[#ff9f1c]/15 p-2">
              <p className="text-[11px] font-bold text-white/70">مفيش إضافات على المقاس {confirmSize} في كل المنتجات؟</p>
              <div className="mt-1.5 flex gap-1.5">
                <button type="button" onClick={() => void toggleBlockedSize(confirmSize)} disabled={savingId === '__sizes__'} className="flex-1 rounded-lg bg-[#ff9f1c] px-2 py-1.5 text-[11px] font-bold text-white disabled:opacity-50">تأكيد</button>
                <button type="button" onClick={() => setConfirmSize(null)} className="flex-1 rounded-lg border border-white/15 bg-white/[0.045] px-2 py-1.5 text-[11px] font-bold text-white/70">إلغاء</button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* The new add-on form stays folded, so the list of add-ons is what he lands on. */}
      <button
        type="button"
        onClick={() => setShowNew((open) => !open)}
        aria-expanded={showNew}
        className="mt-2.5 flex w-full items-center justify-between gap-2 rounded-xl border border-dashed border-white/15 bg-white/[0.06] px-3 py-2.5 text-right"
      >
        <span className="text-xs font-bold text-white">إضافة جديدة</span>
        <span className="flex items-center gap-1 text-[11px] font-bold text-white/45">
          {showNew ? 'إغلاق' : 'فتح'}
          <ChevronDown className={'h-4 w-4 transition-transform ' + (showNew ? 'rotate-180' : '')} aria-hidden="true" />
        </span>
      </button>

      {showNew && (
        <div className="mt-2 rounded-xl border border-white/15 bg-white/[0.06] p-2.5">
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="block text-[11px] font-bold text-white/60">اسم الإضافة
              <input value={newName} onChange={(event) => setNewName(event.target.value)} maxLength={80} placeholder="إضافة تمر" className="mt-1 w-full rounded-lg border border-white/15 bg-white/[0.045] px-2.5 py-2 text-[16px] md:text-sm text-white" />
            </label>
            <label className="block text-[11px] font-bold text-white/60">الاسم بالإنجليزي
              <input value={newNameEn} onChange={(event) => setNewNameEn(event.target.value)} maxLength={80} dir="ltr" placeholder="Add dates" className="mt-1 w-full rounded-lg border border-white/15 bg-white/[0.045] px-2.5 py-2 text-[16px] md:text-sm text-white" />
            </label>
            <label className="block text-[11px] font-bold text-white/60">السعر بالجنيه
              <input type="number" min="0" step="0.01" value={newPrice} onChange={(event) => setNewPrice(event.target.value)} inputMode="decimal" className="mt-1 w-full rounded-lg border border-white/15 bg-white/[0.045] px-2.5 py-2 text-[16px] md:text-sm font-bold text-white" />
            </label>
          </div>
          <button type="button" onClick={() => void create()} disabled={creating} className="mt-2 inline-flex min-h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-[#ff9f1c] px-3 text-xs font-bold text-white disabled:opacity-50 sm:w-auto sm:px-5">
            <Plus className="h-4 w-4" aria-hidden="true" /> {creating ? 'جارِ الإضافة...' : 'إضافة'}
          </button>
        </div>
      )}

      {loading ? (
        <p className="py-4 text-center text-xs text-white/50">جارِ تحميل الإضافات...</p>
      ) : (
        <div className="mt-2.5 space-y-2">
          {addons.map((addon) => (
            <AddonRow
              key={addon.id}
              addon={addon}
              expanded={expandedId === addon.id}
              onToggle={() => setExpandedId((current) => (current === addon.id ? null : addon.id))}
              saving={savingId === addon.id}
              onSave={save}
              confirming={confirmingId === addon.id}
              onAskDelete={() => setConfirmingId(addon.id)}
              onCancelDelete={() => setConfirmingId(null)}
              onDelete={() => void remove(addon)}
            />
          ))}
        </div>
      )}
    </div>
    </ConsoleSection>
  )
}

function AddonRow({ addon, expanded, onToggle, saving, onSave, confirming, onAskDelete, onCancelDelete, onDelete }: { addon: AdminMenuAddon; expanded: boolean; onToggle: () => void; saving: boolean; onSave: (addon: AdminMenuAddon) => void; confirming: boolean; onAskDelete: () => void; onCancelDelete: () => void; onDelete: () => void }) {
  const [name, setName] = useState(addon.name)
  const [nameEn, setNameEn] = useState(addon.nameEn ?? '')
  const [price, setPrice] = useState(String(addon.price))
  const [isActive, setIsActive] = useState(addon.is_active)

  useEffect(() => {
    setName(addon.name)
    setNameEn(addon.nameEn ?? '')
    setPrice(String(addon.price))
    setIsActive(addon.is_active)
  }, [addon.name, addon.nameEn, addon.price, addon.is_active])

  return (
    <article className={'overflow-hidden rounded-xl border bg-white/[0.03] transition-colors ' + (expanded ? 'border-white/15' : 'border-white/10')}>
      {/* The closed line: everything he scans the list for, in one tap-sized row. */}
      <button type="button" onClick={onToggle} aria-expanded={expanded} className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-right">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-bold text-white">{addon.name}</span>
          <span dir="ltr" className="mt-0.5 block truncate text-left text-[11px] text-white/45">{addon.nameEn || '—'}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          <span className="rounded-lg border border-white/15 bg-white/[0.045] px-2 py-0.5 text-[11px] font-extrabold text-white">{addon.price} ج.م</span>
          <span className={'rounded-full px-2 py-0.5 text-[10px] font-extrabold ' + (addon.is_active ? 'bg-white/[0.04] text-[#b9ef7a]' : 'bg-[#ff9f1c]/15 text-[#ff9f1c]')}>
            {addon.is_active ? 'متاحة للزوار' : 'موقوفة'}
          </span>
          <ChevronDown className={'h-4 w-4 text-white/45 transition-transform ' + (expanded ? 'rotate-180' : '')} aria-hidden="true" />
        </span>
      </button>

      <form
        onSubmit={(event) => { event.preventDefault(); onSave({ ...addon, name, nameEn, price: Number(price), is_active: isActive }) }}
        className={(expanded ? 'block' : 'hidden') + ' border-t border-white/10 p-3'}
      >
        <div className="grid gap-2 sm:grid-cols-3">
          <label className="block text-[11px] font-bold text-white/60">اسم الإضافة
            <input value={name} onChange={(event) => setName(event.target.value)} maxLength={80} className="mt-1 w-full rounded-lg border border-white/15 bg-white/[0.045] px-2.5 py-2 text-[16px] md:text-sm text-white" />
          </label>
          <label className="block text-[11px] font-bold text-white/60">الاسم بالإنجليزي
            <input value={nameEn} onChange={(event) => setNameEn(event.target.value)} maxLength={80} dir="ltr" className="mt-1 w-full rounded-lg border border-white/15 bg-white/[0.045] px-2.5 py-2 text-[16px] md:text-sm text-white" />
          </label>
          <label className="block text-[11px] font-bold text-white/60">السعر بالجنيه
            <input type="number" min="0" step="0.01" value={price} onChange={(event) => setPrice(event.target.value)} className="mt-1 w-full rounded-lg border border-white/15 bg-white/[0.045] px-2.5 py-2 text-[16px] md:text-sm font-bold text-white" />
          </label>
        </div>
        <div className="mt-2.5 flex items-center justify-between gap-2">
          <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-white/70">
            <input type="checkbox" checked={isActive} onChange={(event) => setIsActive(event.target.checked)} className="h-4 w-4 accent-[#2f805e]" />
            متاحة للزوار
          </label>
          <div className="flex items-center gap-1.5">
            {!isActive && !confirming && (
              <button type="button" onClick={onAskDelete} disabled={saving} aria-label={`حذف ${addon.name}`} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#ff9f1c]/30 text-[#ff9f1c] disabled:opacity-50"><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
            )}
            <button type="submit" disabled={saving} className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-[#8ee035] px-4 text-xs font-bold text-white disabled:opacity-50">
              <Check className="h-4 w-4" /> {saving ? 'جارِ الحفظ...' : 'حفظ'}
            </button>
          </div>
        </div>
        {confirming && (
          <div className="mt-2 rounded-lg border border-[#ff9f1c]/30 bg-[#ff9f1c]/10 p-2">
            <p className="text-[11px] font-bold text-[#ff9f1c]">حذف «{addon.name}» نهائيًا؟</p>
            <div className="mt-1.5 flex gap-1.5">
              <button type="button" onClick={onDelete} disabled={saving} className="flex-1 rounded-lg bg-[#ff9f1c] px-2 py-1 text-[11px] font-bold text-white disabled:opacity-50">حذف نهائي</button>
              <button type="button" onClick={onCancelDelete} disabled={saving} className="flex-1 rounded-lg border border-white/15 bg-white/[0.045] px-2 py-1 text-[11px] font-bold text-white/70">إلغاء</button>
            </div>
          </div>
        )}
      </form>
    </article>
  )
}
