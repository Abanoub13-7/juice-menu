import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { signInBarista } from '../lib/baristaAuth'
import { amIPlatformAdmin, myShops } from '../lib/staff'
import { OrderError } from '../lib/orders'
import { isSupabaseConfigured } from '../lib/supabase'
import { shopPath } from '../lib/shopPath'

/** /login: one login for every shop. Lands in the shop, or in the list when there are several. */
export default function LoginPage() {
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setLoading(true)
    try {
      await signInBarista(email.trim(), password)
      const isPlatform = await amIPlatformAdmin().catch(() => false)
      if (isPlatform) {
        navigate('/platform', { replace: true })
        return
      }
      const shops = await myShops().catch(() => [])
      if (shops.length === 1) navigate(shopPath(shops[0].shop_id, 'barista'), { replace: true })
      else if (shops.length === 0) {
        setError('الحساب ده مش تابع لأي محل لسه. كلّم صاحب المنصة يضيفك.')
      } else navigate('/shops', { replace: true })
    } catch (err) {
      setError(err instanceof OrderError ? err.userMessage : 'تعذر تسجيل الدخول')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#fbfaf6] px-6 text-[#20352a]">
      <form onSubmit={handleSubmit} className="w-full max-w-xs">
        <p className="mb-3 text-center text-[12px] tracking-wide text-[#687268]">منصة المنيو الرقمي</p>
        <img src="/platform-logo.webp" alt="Juice Menu" className="mx-auto mb-5 h-auto w-[124px]" />
        <h1 className="font-display text-xl font-bold mb-1 text-center">دخول</h1>
        <p className="text-[12px] text-[#687268] mb-6 text-center">كل محل بيشوف بياناته بس</p>

        {!isSupabaseConfigured && (
          <p className="mb-4 rounded-lg bg-[#fdecec] px-3 py-2 text-[12.5px] text-[#9b2c2c] text-center">قاعدة البيانات مش متوصّلة حاليًا</p>
        )}

        <label className="block mb-3">
          <span className="block text-[12px] text-[#687268] mb-1">البريد الإلكتروني</span>
          <input type="email" required dir="ltr" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full rounded-lg border border-[#e5ded1] bg-white px-3 py-2.5 text-[16px] md:text-sm outline-none focus:border-[#2f805e]" />
        </label>

        <label className="block mb-4">
          <span className="block text-[12px] text-[#687268] mb-1">كلمة المرور</span>
          <input type="password" required dir="ltr" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="w-full rounded-lg border border-[#e5ded1] bg-white px-3 py-2.5 text-[16px] md:text-sm outline-none focus:border-[#2f805e]" />
        </label>

        {error && <p className="mb-3 text-[12.5px] text-[#9b2c2c] text-center">{error}</p>}

        <button type="submit" disabled={loading || !isSupabaseConfigured} className="w-full rounded-full bg-[#2f805e] py-3 font-bold text-white active:scale-[0.98] disabled:opacity-40">
          {loading ? 'جارِ الدخول...' : 'دخول'}
        </button>

        <p className="mt-4 text-center text-[11.5px] leading-5 text-[#687268]">
          نسيت كلمة المرور؟ كلّم صاحب المنصة يعملك واحدة جديدة.
        </p>
        <p className="mt-2 text-center text-[11.5px]">
          <Link to="/account/password" className="font-bold text-[#2f805e]">تغيير كلمة المرور</Link>
        </p>
      </form>
    </div>
  )
}
