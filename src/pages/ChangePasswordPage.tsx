import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { changeMyPassword, friendlyStaffError } from '../lib/staff'
import { isSupabaseConfigured } from '../lib/supabase'

/** /account/password: change the signed-in account's own password. */
export default function ChangePasswordPage() {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (password.length < 10) {
      setError('كلمة المرور لازم تكون 10 حروف على الأقل')
      return
    }
    if (password !== confirm) {
      setError('الكلمتين مش زي بعض')
      return
    }
    setBusy(true)
    try {
      await changeMyPassword(password)
      setDone(true)
      setPassword('')
      setConfirm('')
    } catch (err) {
      setError(friendlyStaffError(err, 'تعذر تغيير كلمة المرور'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="min-h-screen bg-[#fbfaf6] px-4 py-8 text-[#20352a]">
      <form onSubmit={handleSubmit} className="mx-auto w-full max-w-sm">
        <h1 className="font-display text-2xl font-bold">كلمة المرور</h1>
        <p className="mt-1 text-sm text-[#687268]">غيّر كلمة المرور اللي جاتلك من صاحب المنصة.</p>

        {done && <p className="mt-4 rounded-xl bg-[#eef5f1] px-4 py-3 text-sm text-[#2f805e]">اتغيّرت. استخدم كلمة المرور الجديدة في الدخول الجاي.</p>}
        {!isSupabaseConfigured && <p className="mt-4 rounded-xl bg-[#fdecec] px-4 py-3 text-sm text-[#9b2c2c]">قاعدة البيانات مش متوصّلة حاليًا</p>}

        <label className="mt-5 block">
          <span className="mb-1 block text-xs text-[#687268]">كلمة المرور الجديدة (10 حروف على الأقل)</span>
          <input type="password" required dir="ltr" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className="w-full rounded-lg border border-[#e5ded1] px-3 py-2.5 text-[16px] md:text-sm outline-none focus:border-[#2f805e]" />
        </label>
        <label className="mt-3 block">
          <span className="mb-1 block text-xs text-[#687268]">تأكيد كلمة المرور</span>
          <input type="password" required dir="ltr" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className="w-full rounded-lg border border-[#e5ded1] px-3 py-2.5 text-[16px] md:text-sm outline-none focus:border-[#2f805e]" />
        </label>

        {error && <p className="mt-3 rounded-xl bg-[#fdecec] px-4 py-3 text-sm text-[#9b2c2c]">{error}</p>}

        <button type="submit" disabled={busy || !isSupabaseConfigured} className="mt-5 w-full rounded-full bg-[#2f805e] py-3 font-bold text-white disabled:opacity-40">
          {busy ? 'جارٍ التغيير...' : 'تغيير كلمة المرور'}
        </button>

        <Link to="/shops" className="mt-4 block text-center text-sm font-bold text-[#667367]">رجوع لمحلاتي</Link>
      </form>
    </div>
  )
}
