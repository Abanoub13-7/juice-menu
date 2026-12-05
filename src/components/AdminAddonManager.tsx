import { useCallback, useEffect, useState } from 'react'
import { Check, RefreshCw } from 'lucide-react'
import { getAdminMenuAddons, saveAddonEnglish, updateMenuAddon, type AdminMenuAddon } from '../lib/addons'

export default function AdminAddonManager({ onNotice }: { onNotice: (message: string) => void }) {
  const [addons, setAddons] = useState<AdminMenuAddon[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [savingId, setSavingId] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      setAddons(await getAdminMenuAddons())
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

  return (
    <section dir="rtl" className="mb-5 rounded-2xl border border-[#e8e0d2] bg-white p-4 shadow-sm sm:p-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div>
          <h2 className="font-bold text-[#20352a]">إدارة إضافات المنتجات</h2>
          <p className="mt-1 text-xs text-[#7c847b]">غيّر السعر أو الاسم، أو أخفِ إضافة من المنيو دون حذفها</p>
        </div>
        <button type="button" onClick={() => void refresh()} disabled={loading} aria-label="تحديث الإضافات" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#e5ded1] text-[#526157] disabled:opacity-50">
          <RefreshCw className={'h-4 w-4 ' + (loading ? 'animate-spin' : '')} />
        </button>
      </div>
      {error && <p role="alert" className="mb-3 rounded-xl bg-[#fff0e7] px-3 py-2 text-xs font-bold text-[#c5683e]">{error}</p>}
      {loading ? (
        <p className="py-4 text-center text-xs text-[#7c847b]">جارِ تحميل الإضافات...</p>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {addons.map((addon) => <AddonRow key={addon.id} addon={addon} saving={savingId === addon.id} onSave={save} />)}
        </div>
      )}
    </section>
  )
}

function AddonRow({ addon, saving, onSave }: { addon: AdminMenuAddon; saving: boolean; onSave: (addon: AdminMenuAddon) => void }) {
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
    <form onSubmit={(event) => { event.preventDefault(); onSave({ ...addon, name, nameEn, price: Number(price), is_active: isActive }) }} className="rounded-xl border border-[#eee8dd] bg-[#faf8f3] p-3">
      <label className="block text-[11px] font-bold text-[#687268]">اسم الإضافة
        <input value={name} onChange={(event) => setName(event.target.value)} maxLength={80} className="mt-1 w-full rounded-lg border border-[#e5ded1] bg-white px-2.5 py-2 text-sm text-[#20352a]" />
      </label>
      <label className="mt-2 block text-[11px] font-bold text-[#687268]">الاسم بالإنجليزي
        <input value={nameEn} onChange={(event) => setNameEn(event.target.value)} maxLength={80} dir="ltr" className="mt-1 w-full rounded-lg border border-[#e5ded1] bg-white px-2.5 py-2 text-sm text-[#20352a]" />
      </label>
      <label className="mt-2 block text-[11px] font-bold text-[#687268]">السعر بالجنيه
        <input type="number" min="0" step="0.01" value={price} onChange={(event) => setPrice(event.target.value)} className="mt-1 w-full rounded-lg border border-[#e5ded1] bg-white px-2.5 py-2 text-sm font-bold text-[#20352a]" />
      </label>
      <label className="mt-3 flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#526157]">
        <input type="checkbox" checked={isActive} onChange={(event) => setIsActive(event.target.checked)} className="h-4 w-4 accent-[#2f805e]" />
        متاحة للزوار
      </label>
      <button type="submit" disabled={saving} className="mt-3 inline-flex min-h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-[#2f805e] px-3 text-xs font-bold text-white disabled:opacity-50">
        <Check className="h-4 w-4" /> {saving ? 'جارِ الحفظ...' : 'حفظ الإضافة'}
      </button>
    </form>
  )
}
