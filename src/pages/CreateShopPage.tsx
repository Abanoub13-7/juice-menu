import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Check, Copy, KeyRound } from 'lucide-react'
import { getBaristaSession } from '../lib/baristaAuth'
import { amIPlatformAdmin, createShop, friendlyStaffError, myShops, type CreateShopResult, type MyShop } from '../lib/staff'
import { isSupabaseConfigured } from '../lib/supabase'
import PlatformNav from '../components/PlatformNav'
import { CONSOLE_PAGE, ConsoleGlow, ConsoleStyle } from '../components/console'

const empty = { shop_id: '', name_ar: '', name_en: '', phone: '', address: '', copy_from: 'alharam', owner_email: '' }

/** /shops/new: creates a shop, its owner login and a copied menu, for the platform owner only. */
export default function CreateShopPage() {
  const navigate = useNavigate()
  const [checking, setChecking] = useState(true)
  const [allowed, setAllowed] = useState(false)
  const [shops, setShops] = useState<MyShop[]>([])
  const [form, setForm] = useState(empty)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<CreateShopResult | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    let cancelled = false
    async function check() {
      if (!isSupabaseConfigured) {
        setChecking(false)
        return
      }
      const session = await getBaristaSession()
      if (!session) {
        navigate('/login', { replace: true })
        return
      }
      const [isAdmin, list] = await Promise.all([amIPlatformAdmin(), myShops().catch(() => [])])
      if (cancelled) return
      setAllowed(isAdmin)
      setShops(list)
      setChecking(false)
    }
    void check()
    return () => { cancelled = true }
  }, [navigate])

  function set<K extends keyof typeof empty>(key: K, value: string) {
    setForm((current) => ({ ...current, [key]: value }))
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (!form.name_en.trim()) {
      setError('اكتب الاسم الإنجليزي للمحل، ده اللي بيظهر في صفحة المحل وفي المنشور.')
      return
    }
    setBusy(true)
    try {
      const created = await createShop({
        shop_id: form.shop_id.trim().toLowerCase(),
        name_ar: form.name_ar.trim(),
        name_en: form.name_en.trim(),
        phone: form.phone.trim() || undefined,
        address: form.address.trim() || undefined,
        copy_from: form.copy_from.trim() || undefined,
        owner_email: form.owner_email.trim().toLowerCase(),
      })
      setResult(created)
    } catch (err) {
      setError(friendlyStaffError(err, 'تعذر إنشاء المحل'))
    } finally {
      setBusy(false)
    }
  }

  async function copyPassword() {
    if (!result) return
    try {
      await navigator.clipboard.writeText(result.password)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2500)
    } catch {
      setError('مش قادر أنسخ تلقائيًا، اكتب كلمة المرور بإيدك قبل ما تقفل الصفحة')
    }
  }

  if (checking) {
    return <div className="min-h-screen bg-[#fbfaf6] px-4 py-10 text-sm text-[#687268]">جارٍ التحميل...</div>
  }

  if (!allowed) {
    return (
      <div className="min-h-screen bg-[#fbfaf6] px-4 py-10 text-center text-[#20352a]">
        <p className="font-display text-xl font-bold">الصفحة دي لصاحب المنصة بس</p>
        <Link to="/shops" className="mt-4 inline-block rounded-full bg-[#2f805e] px-4 py-2 text-sm font-bold text-white">رجوع لمحلاتي</Link>
      </div>
    )
  }

  if (result) {
    return (
      <div className="min-h-screen bg-[#fbfaf6] px-4 py-8 text-[#20352a]">
        <div className="mx-auto w-full max-w-md">
          <h1 className="font-display text-2xl font-bold">تم إنشاء المحل</h1>
          <p className="mt-1 text-sm text-[#687268]">
            {result.shop?.categories ?? 0} قسم · {result.shop?.products ?? 0} صف سعر · {result.shop?.addons ?? 0} إضافة
          </p>

          <div className="mt-5 rounded-2xl border border-[#e8e0d2] bg-white p-4">
            <p className="text-xs text-[#687268]">إيميل صاحب المحل</p>
            <p dir="ltr" className="mt-1 select-all break-all font-mono text-sm">{result.owner_email}</p>

            <p className="mt-4 flex items-center gap-1 text-xs text-[#687268]"><KeyRound className="h-3.5 w-3.5" aria-hidden="true" /> كلمة المرور (تظهر مرة واحدة بس)</p>
            <p dir="ltr" className="mt-1 select-all break-all rounded-lg bg-[#f6f2ea] px-3 py-2 font-mono text-base font-bold">{result.password}</p>

            <button
              type="button"
              onClick={() => void copyPassword()}
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-full bg-[#20352a] px-4 py-3 text-sm font-bold text-white active:scale-[0.99]"
            >
              {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
              {copied ? 'اتنسخ' : 'انسخ كلمة المرور'}
            </button>
            <p className="mt-3 text-xs leading-5 text-[#9b2c2c]">
              لو قفلت الصفحة مش هتقدر تشوفها تاني. ابعت الإيميل وكلمة المرور لصاحب المحل، وقوله يغيّرها من صفحة «كلمة المرور» بعد أول دخول.
            </p>
          </div>

          <div className="mt-5 flex gap-2">
            <Link to={`/s/${result.shop_id}`} className="flex-1 rounded-full border border-[#e5ded1] px-4 py-3 text-center text-sm font-bold text-[#20352a]">فتح منيو المحل</Link>
            <button type="button" onClick={() => { setResult(null); setForm(empty); setCopied(false) }} className="flex-1 rounded-full bg-[#2f805e] px-4 py-3 text-sm font-bold text-white">إضافة محل تاني</button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div dir="rtl" className={`${CONSOLE_PAGE} pf-console`}>
      <ConsoleStyle />
      <ConsoleGlow />
      <PlatformNav />
      <div className="relative z-10 mx-auto w-full max-w-3xl lg:max-w-5xl xl:max-w-6xl pt-4">
      <form onSubmit={handleSubmit} className="paper-card mx-auto w-full max-w-md rounded-2xl bg-[#fbfaf6] px-4 py-5 text-[#20352a]">
        <h1 className="font-display text-2xl font-bold">محل جديد</h1>
        <p className="mt-1 text-sm text-[#687268]">المحل + حساب صاحب المحل + نسخة من المنيو، كله مرة واحدة.</p>

        <div className="mt-5 space-y-3 rounded-2xl border border-[#e8e0d2] bg-white p-4">
          <label className="block">
            <span className="mb-1 block text-xs text-[#687268]">اسم المحل في الرابط (حروف إنجليزي صغيرة وأرقام وشرطات)</span>
            <input required dir="ltr" value={form.shop_id} onChange={(e) => set('shop_id', e.target.value)} placeholder="giza" className="w-full rounded-lg border border-[#e5ded1] px-3 py-2.5 text-[16px] md:text-sm outline-none focus:border-[#2f805e]" />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-[#687268]">الاسم العربي</span>
            <input required value={form.name_ar} onChange={(e) => set('name_ar', e.target.value)} placeholder="سويت درينك الجيزة" className="w-full rounded-lg border border-[#e5ded1] px-3 py-2.5 text-[16px] md:text-sm outline-none focus:border-[#2f805e]" />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-[#687268]">الاسم الإنجليزي</span>
            <input dir="ltr" value={form.name_en} onChange={(e) => set('name_en', e.target.value)} className="w-full rounded-lg border border-[#e5ded1] px-3 py-2.5 text-[16px] md:text-sm outline-none focus:border-[#2f805e]" />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-[#687268]">التليفون (اختياري)</span>
            <input dir="ltr" value={form.phone} onChange={(e) => set('phone', e.target.value)} className="w-full rounded-lg border border-[#e5ded1] px-3 py-2.5 text-[16px] md:text-sm outline-none focus:border-[#2f805e]" />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-[#687268]">العنوان (اختياري)</span>
            <input value={form.address} onChange={(e) => set('address', e.target.value)} className="w-full rounded-lg border border-[#e5ded1] px-3 py-2.5 text-[16px] md:text-sm outline-none focus:border-[#2f805e]" />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-[#687268]">المنيو يتنسخ من (اختياري)</span>
            <select value={form.copy_from} onChange={(e) => set('copy_from', e.target.value)} className="w-full rounded-lg border border-[#e5ded1] bg-white px-3 py-2.5 text-[16px] md:text-sm outline-none focus:border-[#2f805e]">
              <option value="">بدون منيو (فاضي)</option>
              {shops.map((shop) => <option key={shop.shop_id} value={shop.shop_id}>{shop.name_ar}</option>)}
              {!shops.some((shop) => shop.shop_id === 'alharam') && <option value="alharam">alharam</option>}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs text-[#687268]">إيميل صاحب المحل (هيتعمل له حساب جديد)</span>
            <input required type="email" dir="ltr" value={form.owner_email} onChange={(e) => set('owner_email', e.target.value)} placeholder="owner@example.com" className="w-full rounded-lg border border-[#e5ded1] px-3 py-2.5 text-[16px] md:text-sm outline-none focus:border-[#2f805e]" />
          </label>
        </div>

        {error && <p className="mt-3 rounded-xl bg-[#fdecec] px-4 py-3 text-sm text-[#9b2c2c]">{error}</p>}

        <button type="submit" disabled={busy} className="mt-5 w-full rounded-full bg-[#2f805e] py-3 font-bold text-white active:scale-[0.99] disabled:opacity-40">
          {busy ? 'جارٍ الإنشاء...' : 'إنشاء المحل'}
        </button>
        <p className="mt-3 text-xs leading-5 text-[#687268]">
          لو الإيميل ده ليه حساب بالفعل، العملية بتقف ومابتغيّرش حاجة. في الحالة دي ضيف الإيميل من صفحة الموظفين جوه المحل.
        </p>
      </form>
      </div>
    </div>
  )
}
