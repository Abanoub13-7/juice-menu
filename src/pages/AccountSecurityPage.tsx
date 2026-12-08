import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { confirmTotpEnrollment, disableTotp, mfaStatus, startTotpEnrollment, type TotpEnrollment } from '../lib/security'
import { isSupabaseConfigured } from '../lib/supabase'

/**
 * /account/security: two-step verification on the signed-in account.
 *
 * He asked for it on his own account, and it is the platform owner's account that
 * can move money and see every shop, so the page is written for that person first:
 * a code from an authenticator app, nothing to install on the server.
 */
export default function AccountSecurityPage() {
  const [factorId, setFactorId] = useState<string | null>(null)
  const [enrollment, setEnrollment] = useState<TotpEnrollment | null>(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)

  async function refresh() {
    try {
      const status = await mfaStatus()
      setFactorId(status.factorId)
    } catch {
      setError('مقدرتش أقرأ حالة الحساب، جرّب تحديث الصفحة')
    }
  }

  useEffect(() => {
    void refresh()
  }, [])

  async function begin() {
    setError(null)
    setDone(null)
    setBusy(true)
    try {
      setEnrollment(await startTotpEnrollment())
    } catch {
      setError('مقدرتش أبدأ التفعيل، جرّب تاني')
    } finally {
      setBusy(false)
    }
  }

  async function confirm(e: FormEvent) {
    e.preventDefault()
    if (!enrollment) return
    setError(null)
    setBusy(true)
    try {
      await confirmTotpEnrollment(enrollment.factorId, code)
      setEnrollment(null)
      setCode('')
      setDone('اتفعّل. المرة الجاية اللي تدخل، هيكتب الكود اللي في التطبيق بعد كلمة المرور.')
      await refresh()
    } catch {
      setError('الكود مش مظبوط. اتأكد إن الساعة في التليفون مظبوطة واكتب الكود الجديد.')
    } finally {
      setBusy(false)
    }
  }

  async function turnOff() {
    if (!factorId) return
    const sure = window.confirm('متأكد؟ التحقق بخطوتين هيتقفل على حسابك.')
    if (!sure) return
    setError(null)
    setDone(null)
    setBusy(true)
    try {
      await disableTotp(factorId)
      setDone('اتقفل.')
      await refresh()
    } catch {
      setError('مقدرتش أقفله، جرّب تاني')
    } finally {
      setBusy(false)
    }
  }

  const field = 'w-full rounded-lg border border-[#e5ded1] px-3 py-2.5 text-[16px] md:text-sm outline-none focus:border-[#2f805e]'

  return (
    <div className="min-h-screen bg-[#fbfaf6] px-4 py-8 text-[#20352a]">
      <div className="mx-auto w-full max-w-sm">
        <h1 className="font-display text-2xl font-bold">التحقق بخطوتين</h1>
        <p className="mt-1 text-sm leading-6 text-[#687268]">
          بعد كلمة المرور، الحساب بيطلب كود من تطبيق على تليفونك. لو حد عرف كلمة المرور لوحده، مش هيعرف يدخل.
        </p>

        {!isSupabaseConfigured && <p className="mt-4 rounded-xl bg-[#fdecec] px-4 py-3 text-sm text-[#9b2c2c]">قاعدة البيانات مش متوصّلة حاليًا</p>}
        {done && <p className="mt-4 rounded-xl bg-[#eef5f1] px-4 py-3 text-sm text-[#2f805e]">{done}</p>}
        {error && <p className="mt-4 rounded-xl bg-[#fdecec] px-4 py-3 text-sm text-[#9b2c2c]">{error}</p>}

        {factorId && !enrollment && (
          <div className="mt-5 rounded-xl border border-[#e5ded1] bg-white px-4 py-3">
            <p className="text-sm font-bold text-[#2f805e]">مفعّل على حسابك</p>
            <p className="mt-1 text-[12.5px] leading-5 text-[#687268]">كل دخول هيطلب الكود بعد كلمة المرور.</p>
            <button type="button" onClick={() => void turnOff()} disabled={busy} className="mt-3 rounded-full border border-[#e5ded1] px-3 py-1.5 text-[12px] font-bold text-[#9b2c2c] disabled:opacity-40">
              إلغاء التفعيل
            </button>
          </div>
        )}

        {!factorId && !enrollment && (
          <button type="button" onClick={() => void begin()} disabled={busy} className="mt-5 w-full rounded-full bg-[#2f805e] py-3 font-bold text-white disabled:opacity-40">
            {busy ? 'جارٍ التحضير...' : 'فعّل التحقق بخطوتين'}
          </button>
        )}

        {enrollment && (
          <form onSubmit={confirm} className="mt-5">
            <p className="text-[13px] leading-6 text-[#687268]">
              افتح Google Authenticator أو أي تطبيق مصادقة، وامسح الكود ده:
            </p>
            <img src={enrollment.qr} alt="كود التحقق" className="mx-auto mt-3 h-44 w-44 rounded-xl border border-[#e5ded1] bg-white p-2" />
            <p className="mt-2 text-center text-[11.5px] text-[#687268]">
              مش عارف تمسحه؟ اكتب السر ده في التطبيق: <span dir="ltr" className="font-bold">{enrollment.secret}</span>
            </p>
            <label className="mt-4 block">
              <span className="mb-1 block text-xs text-[#687268]">الكود اللي ظهر في التطبيق</span>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                required
                dir="ltr"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/[^0-9]/g, ''))}
                className={`${field} text-center text-[22px] font-bold tracking-[0.3em]`}
              />
            </label>
            <button type="submit" disabled={busy} className="mt-4 w-full rounded-full bg-[#2f805e] py-3 font-bold text-white disabled:opacity-40">
              {busy ? 'جارٍ التحقق...' : 'تأكيد وتفعيل'}
            </button>
          </form>
        )}

        <div className="mt-6 space-y-2 text-center text-[12.5px]">
          <Link to="/account/password" className="block font-bold text-[#2f805e]">تغيير كلمة المرور</Link>
          <Link to="/platform" className="block font-bold text-[#667367]">رجوع للوحة المنصة</Link>
          <Link to="/shops" className="block font-bold text-[#667367]">رجوع لمحلاتي</Link>
        </div>
      </div>
    </div>
  )
}
