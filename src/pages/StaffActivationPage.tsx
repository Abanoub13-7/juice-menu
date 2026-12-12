import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { createActivationClient } from '../lib/supabase'

/**
 * Where a provider-issued staff activation lands. Two shapes are accepted because the
 * provider can send either: a session the client establishes from the link itself, or a
 * token_hash this page verifies. Nothing here grants a shop: the invitation still waits
 * for the owner's approval. The session is isolated from any staff login on the phone,
 * and the link's own secret is removed from the address bar once it is used.
 */
export default function StaffActivationPage() {
  const hash = useRef(window.location.hash)
  const client = useRef<ReturnType<typeof createActivationClient> | null>(null)
  const [email, setEmail] = useState<string | null>(null)
  const [checking, setChecking] = useState(true)
  const [expired, setExpired] = useState(false)
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let ignore = false
    const auth = (client.current ??= createActivationClient()).auth
    // Read once, then take it out of the address bar before anything can re-add it.
    const params = new URLSearchParams(hash.current.slice(1))
    if (window.location.hash) window.history.replaceState(window.history.state, '', window.location.pathname)
    async function open() {
      const tokenHash = params.get('token_hash')
      // A link that carries tokens is consumed by the client itself; this page only
      // reads the session it produced. A token_hash is verified here instead.
      if (tokenHash) {
        const { data, error: verifyError } = await auth.verifyOtp({
          token_hash: tokenHash,
          type: (params.get('type') as 'invite' | 'email' | 'magiclink' | null) ?? 'invite',
        })
        if (ignore) return
        if (verifyError || !data.session || !data.user?.email) { setExpired(true); setChecking(false); return }
        setEmail(data.user.email)
        setChecking(false)
        return
      }
      const { data } = await auth.getSession()
      if (ignore) return
      if (data.session?.user.email) setEmail(data.session.user.email)
      else setExpired(true)
      setChecking(false)
    }
    void open().catch(() => { if (!ignore) { setExpired(true); setChecking(false) } })
    return () => { ignore = true }
  }, [])

  // The secret is not left in the address bar, the history entry or a shared screenshot.
  useEffect(() => {
    if (!email) return
    if (window.location.hash) window.history.replaceState(window.history.state, '', window.location.pathname)
  }, [email])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || !email) return
    if (password !== again) { setError('كلمتين المرور مش زي بعض.'); return }
    setBusy(true)
    setError('')
    try {
      const auth = (client.current ??= createActivationClient()).auth
      const { error: updateError } = await auth.updateUser({ password })
      if (updateError) { setError('كلمة المرور ما اتسجلتش. اختار كلمة أقوى وجرّب تاني.'); return }
      setPassword('')
      setAgain('')
      setDone(true)
      await auth.signOut({ scope: 'local' }).catch(() => undefined)
    } finally { setBusy(false) }
  }

  const field = 'block w-full rounded-xl border border-[#e5ded1] bg-white px-3 py-2'
  return <div className="min-h-screen bg-[#fbfaf6] text-[#20352a]"><main dir="rtl" className="mx-auto max-w-sm space-y-4 px-4 py-8">
    <h1 className="font-display text-2xl font-bold">إعداد حساب الموظف</h1>
    {checking ? <p>بنتأكد من رابط الدعوة...</p> : expired ? <div className="space-y-3">
      <p role="alert">الرابط ده مستخدم قبل كده أو انتهت صلاحيته. اطلب من صاحب المحل يبعتلك رابط جديد.</p>
      <Link className="underline" to="/login">سجّل دخول لو عندك حساب جاهز</Link>
    </div> : done ? <div className="space-y-3">
      <p role="status">كلمة المرور اتسجلت للحساب <bdi>{email}</bdi>. إعداد الحساب لوحده مش بيفتح أي محل: ارجع لدعوة المحل، سجّل دخول بنفس الإيميل، وبعدها اطلب الانضمام لحد ما صاحب المحل يأكد.</p>
      <Link className="underline" to="/login">سجّل دخول</Link>
    </div> : <form className="space-y-3" onSubmit={submit}>
      <p className="text-sm">الحساب: <bdi className="font-bold">{email}</bdi></p>
      <p className="text-sm">اكتب كلمة المرور الجديدة. إعداد الحساب لوحده مش بيفتح أي محل.</p>
      <label className="block">كلمة المرور الجديدة<input className={field} type="password" autoComplete="new-password" dir="ltr" minLength={10} required value={password} onChange={e => setPassword(e.target.value)} /></label>
      <label className="block">تأكيد كلمة المرور<input className={field} type="password" autoComplete="new-password" dir="ltr" minLength={10} required value={again} onChange={e => setAgain(e.target.value)} /></label>
      <button className="rounded-xl bg-[#2f805e] px-4 py-2 font-bold text-white disabled:opacity-50" disabled={busy}>{busy ? 'لحظة...' : 'احفظ كلمة المرور'}</button>
    </form>}
    {error && <p role="alert" className="rounded-xl bg-[#fdecec] p-3 text-sm text-[#9b2c2c]">{error}</p>}
  </main></div>
}
