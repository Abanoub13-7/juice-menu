import { useEffect, useState, type FormEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { getBaristaSession, signInBarista } from '../lib/baristaAuth'
import { OrderError } from '../lib/orders'
import { isSupabaseConfigured } from '../lib/supabase'
import { useShopPath } from '../context/ShopContext'

export default function BaristaLoginPage() {
  const p = useShopPath()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const navigate = useNavigate()
  const location = useLocation()

  // The sign-in link the platform owner hands out: someone who is already signed
  // in should land on the shop, not on a login form.
  useEffect(() => {
    let cancelled = false
    void getBaristaSession().then((session) => {
      if (cancelled || !session) return
      const destination = (location.state as { from?: string } | null)?.from ?? p('barista')
      navigate(destination, { replace: true })
    })
    return () => { cancelled = true }
  }, [navigate, p, location.state])

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setLoading(true)
    try {
      await signInBarista(email, password)
      const destination = (location.state as { from?: string } | null)?.from ?? p('barista')
      navigate(destination, { replace: true })
    } catch (err) {
      setError(err instanceof OrderError ? err.userMessage : 'تعذر تسجيل الدخول')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-6">
      <form onSubmit={handleSubmit} className="w-full max-w-xs">
        <h1 className="font-display text-xl text-gold-300 mb-1 text-center">دخول الباريستا</h1>
        <p className="text-[12px] text-cream/50 mb-6 text-center">لوحة تجهيز الطلبات — للموظفين فقط</p>

        {!isSupabaseConfigured && (
          <p className="mb-4 rounded-lg bg-clay-500/15 px-3 py-2 text-[12.5px] text-clay-500/90 text-center">
            لم يتم ربط قاعدة البيانات بعد — راجع ملف README
          </p>
        )}

        <label className="block mb-3">
          <span className="block text-[12px] text-cream/60 mb-1">البريد الإلكتروني</span>
          <input
            type="email"
            required
            dir="ltr"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-lg bg-teal-800/60 border border-white/10 px-3 py-2.5 text-cream outline-none focus:border-gold-400/50"
          />
        </label>

        <label className="block mb-4">
          <span className="block text-[12px] text-cream/60 mb-1">كلمة المرور</span>
          <input
            type="password"
            required
            dir="ltr"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full rounded-lg bg-teal-800/60 border border-white/10 px-3 py-2.5 text-cream outline-none focus:border-gold-400/50"
          />
        </label>

        {error && <p className="mb-3 text-[12.5px] text-clay-500 text-center">{error}</p>}

        <button
          type="submit"
          disabled={loading || !isSupabaseConfigured}
          className="w-full rounded-full bg-gold-400 py-3 font-bold text-teal-950 active:scale-[0.98] disabled:opacity-40"
        >
          {loading ? 'جارِ الدخول...' : 'دخول'}
        </button>
      </form>
    </div>
  )
}
