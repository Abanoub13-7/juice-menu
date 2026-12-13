import { useEffect, useState } from 'react'
import { AlertTriangle, Check, Copy, Trash2, X } from 'lucide-react'
import { copyText } from '../lib/clipboard'
import { deleteShop, shopImpact, type PlatformShopRow, type ShopDeleteResult, type ShopImpact } from '../lib/platform'
import { useOverlayLock } from '../lib/overlayLock'

type Props = {
  shop: PlatformShopRow
  onClose: () => void
  onDeleted: (result: ShopDeleteResult) => void
}

function num(value: number) {
  return Number(value).toLocaleString('ar-EG')
}

/**
 * The delete confirmation for one shop. It shows the shop and the counts that go
 * with it, and it does not delete anything until the name or slug is typed back.
 */
export default function DeleteShopDialog({ shop, onClose, onDeleted }: Props) {
  // The page behind does not scroll or take a drag while this is open.
  useOverlayLock()
  const [impact, setImpact] = useState<ShopImpact | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copyState, setCopyState] = useState<'idle' | 'done' | 'failed'>('idle')

  useEffect(() => {
    let cancelled = false
    void shopImpact(shop.shop_id)
      .then((value) => { if (!cancelled) setImpact(value) })
      .catch(() => { if (!cancelled) setLoadError('تعذر قراءة أرقام المحل. اقفل وجرّب تاني.') })
    return () => { cancelled = true }
  }, [shop.shop_id])

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  const matches = [shop.name_ar.trim(), shop.shop_id.trim()].includes(typed.trim())

  async function copyName() {
    const copied = await copyText(shop.name_ar)
    setCopyState(copied ? 'done' : 'failed')
    window.setTimeout(() => setCopyState('idle'), 2500)
  }

  async function confirmDelete() {
    if (!matches || busy) return
    setBusy(true)
    setError(null)
    try {
      const result = await deleteShop(shop.shop_id, typed.trim())
      onDeleted(result)
    } catch (err) {
      const message = String((err as { message?: string } | null)?.message ?? '')
      setError(
        message.includes('Shop not found')
          ? 'المحل مش موجود، ممكن يكون اتحذف قبل كده.'
          : message.includes('Confirmation')
            ? 'الاسم اللي كتبته مش مطابق لاسم المحل.'
            : 'تعذر حذف المحل، ومفيش حاجة اتغيرت.',
      )
      setBusy(false)
    }
  }

  const rows: { label: string; value: number | null }[] = [
    { label: 'منتجات', value: impact ? impact.products : null },
    { label: 'فئات', value: impact ? impact.categories : null },
    { label: 'إضافات', value: impact ? impact.addons : null },
    { label: 'حسابات الموظفين', value: impact ? impact.staff : null },
    { label: 'طلبات', value: impact ? impact.orders : null },
  ]

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 p-0 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="delete-shop-title">
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-[24px] bg-white p-5 text-[#20352a] shadow-xl sm:rounded-[24px]">
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#9b2c2c]" aria-hidden="true" />
            <h2 id="delete-shop-title" className="font-display text-lg font-bold">حذف المحل نهائيًا</h2>
          </div>
          <button type="button" onClick={onClose} disabled={busy} aria-label="إغلاق" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#e5ded1] text-[#667367] disabled:opacity-50">
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <p className="mb-3 text-sm text-[#687268]">
          هيتشال المحل وكل اللي متسجل عليه. الحذف مفيش رجوع فيه.
        </p>

        <button
          type="button"
          onClick={() => void copyName()}
          aria-label={`انسخ اسم المحل ${shop.name_ar}`}
          className="mb-3 flex w-full items-center justify-between gap-3 rounded-2xl border border-dashed border-[#d9cfba] bg-[#fbf8f1] px-3 py-2.5 text-start active:scale-[0.99]"
        >
          <span className="min-w-0">
            <span className="block font-display text-base font-bold">{shop.name_ar}</span>
            <span dir="ltr" className="mt-0.5 block text-xs text-[#8a9187]">{shop.shop_id}</span>
          </span>
          <span className="flex shrink-0 items-center gap-1 text-[10.5px] font-bold text-[#7a857a]">
            {copyState === 'done' ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
            {copyState === 'done' ? 'اتنسخ' : copyState === 'failed' ? 'مش قادر ينسخ' : 'دوس يتنسخ'}
          </span>
        </button>

        <p className="mb-2 text-xs font-bold text-[#687268]">اللي هيتشال مع المحل</p>
        <dl className="mb-3 grid grid-cols-3 gap-2 text-center">
          {rows.map((row) => (
            <div key={row.label} className="rounded-xl bg-[#f5f0e4] px-2 py-2">
              <dt className="text-[10px] text-[#687268]">{row.label}</dt>
              <dd className="font-display text-base">{row.value === null ? '…' : num(row.value)}</dd>
            </div>
          ))}
        </dl>

        <p className="mb-3 rounded-xl bg-[#f4f7f4] px-3 py-2 text-[11px] text-[#526157]">
          حساب صاحب المحل نفسه مش هيتشال، بس هيخرج من المحل ده ومش هيلاقي محلات تانية على حسابه.
        </p>

        {loadError && <p className="mb-3 rounded-xl bg-[#fdecec] px-3 py-2 text-xs text-[#9b2c2c]">{loadError}</p>}

        <label className="mb-1 block text-xs font-bold text-[#687268]">
          اكتب اسم المحل أو الـ slug عشان تأكد
        </label>
        <input
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          placeholder={shop.name_ar}
          disabled={busy}
          className="mb-3 w-full rounded-xl border border-[#e5ded1] px-3 py-2.5 text-[16px] md:text-sm outline-none focus:border-[#9b2c2c] disabled:opacity-60"
        />

        {error && <p className="mb-3 rounded-xl bg-[#fdecec] px-3 py-2 text-xs font-bold text-[#9b2c2c]">{error}</p>}

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void confirmDelete()}
            disabled={!matches || busy || Boolean(loadError)}
            className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-full bg-[#9b2c2c] px-4 text-sm font-bold text-white disabled:opacity-40"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            {busy ? 'بيتحذف...' : 'احذف المحل نهائيًا'}
          </button>
          <button type="button" onClick={onClose} disabled={busy} className="min-h-11 rounded-full border border-[#e5ded1] px-4 text-sm font-bold text-[#526157] disabled:opacity-50">
            إلغاء
          </button>
        </div>
        {!matches && typed.trim().length > 0 && (
          <p className="mt-2 text-[11px] text-[#9b2c2c]">الاسم مش مطابق لسه.</p>
        )}
      </div>
    </div>
  )
}
