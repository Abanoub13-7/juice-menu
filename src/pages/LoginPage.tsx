import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { signInBarista } from '../lib/baristaAuth'
import { amIPlatformAdmin, myShops } from '../lib/staff'
import { OrderError } from '../lib/orders'
import { isSupabaseConfigured } from '../lib/supabase'
import { shopPath } from '../lib/shopPath'
import { logSignIn, logSignInFailed, needsSecondStep, verifySecondStep } from '../lib/security'

/** /login: one login for every shop. Lands in the shop, or in the list when there are several. */
export default function LoginPage() {
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  // 'password' until the password is right; 'code' only when the account has a
  // second step (two-step verification) enrolled.
  const [stage, setStage] = useState<'password' | 'code'>('password')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  /** Where the account belongs, once it is fully signed in. */
  async function land() {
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
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setLoading(true)
    try {
      await signInBarista(email.trim(), password)
      if (await needsSecondStep()) {
        setStage('code')
        setCode('')
        return
      }
      await logSignIn()
      await land()
    } catch (err) {
      void logSignInFailed(email.trim())
      setError(err instanceof OrderError ? err.userMessage : 'تعذر تسجيل الدخول')
    } finally {
      setLoading(false)
    }
  }

  async function handleCode(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setLoading(true)
    try {
      await verifySecondStep(code)
      await logSignIn()
      await land()
    } catch {
      setError('الكود مش مظبوط، اكتب الكود اللي في التطبيق دلوقتي')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#fbfaf6] px-6 text-[#20352a]">
      <form onSubmit={stage === 'code' ? handleCode : handleSubmit} className="w-full max-w-xs">
        <p className="mb-3 text-center text-[12px] tracking-wide text-[#687268]">منصة المنيو الرقمي</p>
        <img src="/platform-logo.webp" alt="Juice Menu" className="mx-auto mb-5 h-auto w-[124px]" />
        <h1 className="font-display text-xl font-bold mb-1 text-center">{stage === 'code' ? 'خطوة تانية' : 'دخول'}</h1>
        <p className="text-[12px] text-[#687268] mb-6 text-center">
          {stage === 'code' ? 'اكتب الكود اللي في تطبيق المصادقة' : 'كل محل بيشوف بياناته بس'}
        </p>

        {!isSupabaseConfigured && (
          <p className="mb-4 rounded-lg bg-[#fdecec] px-3 py-2 text-[12.5px] text-[#9b2c2c] text-center">قاعدة البيانات مش متوصّلة حاليًا</p>
        )}

        {stage === 'code' ? (
          <label className="block mb-4">
            <span className="block text-[12px] text-[#687268] mb-1">كود التحقق (6 أرقام)</span>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              autoFocus
              dir="ltr"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/[^0-9]/g, ''))}
              className="w-full rounded-lg border border-[#e5ded1] bg-white px-3 py-2.5 text-center text-[22px] font-bold tracking-[0.3em] outline-none focus:border-[#2f805e]"
            />
          </label>
        ) : (
          <>
            <label className="block mb-3">
              <span className="block text-[12px] text-[#687268] mb-1">البريد الإلكتروني</span>
              <input type="email" required dir="ltr" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full rounded-lg border border-[#e5ded1] bg-white px-3 py-2.5 text-[16px] md:text-sm outline-none focus:border-[#2f805e]" />
            </label>

            <label className="block mb-4">
              <span className="block text-[12px] text-[#687268] mb-1">كلمة المرور</span>
              <input type="password" required dir="ltr" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="w-full rounded-lg border border-[#e5ded1] bg-white px-3 py-2.5 text-[16px] md:text-sm outline-none focus:border-[#2f805e]" />
            </label>
          </>
        )}

        {error && <p className="mb-3 text-[12.5px] text-[#9b2c2c] text-center">{error}</p>}

        <button type="submit" disabled={loading || !isSupabaseConfigured} className="w-full rounded-full bg-[#2f805e] py-3 font-bold text-white active:scale-[0.98] disabled:opacity-40">
          {loading ? (stage === 'code' ? 'جارِ التحقق...' : 'جارِ الدخول...') : stage === 'code' ? 'تأكيد' : 'دخول'}
        </button>

        {stage === 'code' ? (
          <button
            type="button"
            onClick={() => {
              setStage('password')
              setCode('')
              setError(null)
            }}
            className="mt-3 w-full text-center text-[11.5px] font-bold text-[#2f805e]"
          >
            رجوع
          </button>
        ) : (
          <>
            <p className="mt-4 text-center text-[11.5px] leading-5 text-[#687268]">
              نسيت كلمة المرور؟ كلّم صاحب المحل أو مسؤول المنصة يعملك واحدة جديدة.
            </p>
            <p className="mt-2 text-center text-[11.5px]">
              <Link to="/account/password" className="font-bold text-[#2f805e]">تغيير كلمة المرور</Link>
            </p>
          </>
        )}
      </form>
    </div>
  )
}
