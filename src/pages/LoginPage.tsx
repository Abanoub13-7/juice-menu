import { useEffect, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { signInBarista } from '../lib/baristaAuth'
import { amIPlatformAdmin, myShops } from '../lib/staff'
import { myStaffInvitations } from '../lib/staffInvites'
import { OrderError } from '../lib/orders'
import { isSupabaseConfigured } from '../lib/supabase'
import { shopPath } from '../lib/shopPath'
import { logSignIn, logSignInFailed, loginCaptchaSiteKey, needsSecondStep, verifySecondStep } from '../lib/security'
import TurnstileWidget from '../components/TurnstileWidget'

/** /login: one login for every shop. Lands in the shop, or in the list when there are several. */
export default function LoginPage() {
  const navigate = useNavigate()
  const routeState = useLocation().state as { staffInvite?: unknown; from?: unknown } | null
  const returnPath: unknown = routeState?.staffInvite
  const useLocationState = routeState
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  // 'password' until the password is right; 'code' only when the account has a
  // second step (two-step verification) enrolled.
  const [stage, setStage] = useState<'password' | 'code'>('password')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  // The robot check, when the platform has one configured. Its token rides with the
  // password to the auth service, which is the only place it is enforced.
  const [siteKey, setSiteKey] = useState('')
  const [captchaToken, setCaptchaToken] = useState<string | null>(null)
  const [captchaNonce, setCaptchaNonce] = useState(0)

  useEffect(() => {
    let cancelled = false
    void loginCaptchaSiteKey().then((key) => { if (!cancelled) setSiteKey(key) })
    return () => { cancelled = true }
  }, [])

  /** Where the account belongs, once it is fully signed in. */
  async function land() {
    if (typeof returnPath === 'string' && /^\/s\/[a-z0-9][a-z0-9-]{0,62}\/staff-invite#[0-9a-f-]{36}$/i.test(returnPath)) {
      navigate(returnPath, { replace: true })
      return
    }
    // A console deep link the person was sent to: back to that page once the account
    // has a role in that shop, instead of dropping them somewhere they did not ask for.
    const wanted = (useLocationState as { from?: unknown } | null)?.from
    const consolePath = typeof wanted === 'string' && /^\/s\/[a-z0-9][a-z0-9-]{0,62}\/(admin|barista)(\/[a-z0-9/-]*)?$/i.test(wanted) ? wanted : null
    if (consolePath) {
      const slug = consolePath.split('/')[2]
      const shops = await myShops().catch(() => [])
      const isPlatform = await amIPlatformAdmin().catch(() => false)
      if (isPlatform || shops.some((row) => row.shop_id === slug)) {
        navigate(consolePath, { replace: true })
        return
      }
      setError('الحساب ده مش تابع للمحل ده. كلّم صاحب المحل يضيفك.')
      return
    }
    const isPlatform = await amIPlatformAdmin().catch(() => false)
    if (isPlatform) {
      navigate('/platform', { replace: true })
      return
    }
    const shops = await myShops().catch(() => [])
    if (shops.length === 1) navigate(shopPath(shops[0].shop_id, 'barista'), { replace: true })
    else if (shops.length === 0) {
      // An invitation waiting for this account is the way on. It is bound to the
      // account's own confirmed email, so it can be found again without the WhatsApp
      // link, and opening it is what asks the shop owner to approve him.
      const pending = await myStaffInvitations().catch(() => [])
      const waiting = pending.find((row) => row.status !== 'activated')
      if (waiting) {
        navigate(shopPath(waiting.shop_id, 'staff-invite'), { replace: true })
        return
      }
      setError('الحساب ده مش تابع لأي محل لسه. لو صاحب المحل بعتلك دعوة، افتح لينك الدعوة اللي وصلك منه وسجّل بيه. الموافقة على حسابك عند صاحب المحل.')
    } else navigate('/shops', { replace: true })
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setLoading(true)
    try {
      await signInBarista(email.trim(), password, captchaToken)
      if (await needsSecondStep()) {
        setStage('code')
        setCode('')
        return
      }
      await logSignIn()
      await land()
    } catch (err) {
      // A refused robot check is not a wrong password: it is not logged as a failed
      // sign-in, and the page asks for a fresh one instead of blaming his password.
      if (err instanceof OrderError && err.code === 'captcha_failed') {
        setError(err.userMessage)
        setCaptchaToken(null)
        setCaptchaNonce((n) => n + 1)
        return
      }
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
            {siteKey && (
              <div className="mb-4">
                {/* The same thin bar the guest checkout uses, so the check never covers
                    the sign-in button on a phone. */}
                <TurnstileWidget size="normal" variant="console" siteKey={siteKey} nonce={captchaNonce} onToken={setCaptchaToken} />
                <p className="mt-1 text-[11px] leading-5 text-[#687268]">
                  تحقق سريع إنك مش روبوت. لو المربع مش ظاهر، اكتب بياناتك واضغط دخول عادي.
                </p>
              </div>
            )}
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
