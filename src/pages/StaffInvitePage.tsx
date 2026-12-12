import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useShop, useShopPath } from '../context/ShopContext'
import { supabase } from '../lib/supabase'
import { claimStaffInvite } from '../lib/staffInvites'

export default function StaffInvitePage() {
  const shop = useShop()
  const path = useShopPath()
  const { hash } = useLocation()
  const token = hash.slice(1)
  const valid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(token)
  const [email, setEmail] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [state, setState] = useState<'ready' | 'waiting' | 'activated' | 'error'>('ready')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let ignore = false
    void supabase?.auth.getUser().then(({ data }) => { if (!ignore) setEmail(data.user?.email ?? null) })
      .catch(() => undefined).finally(() => { if (!ignore) setLoading(false) })
    if (!supabase) setLoading(false)
    return () => { ignore = true }
  }, [shop.id, token])
  async function claim() {
    setBusy(true)
    try { setState(await claimStaffInvite(shop.id, token)) }
    catch { setState('error') }
    finally { setBusy(false) }
  }
  const button = 'block rounded-xl bg-[#2f805e] px-4 py-3 text-center font-bold text-white disabled:opacity-50'
  return <div className="min-h-screen bg-[#fbfaf6] text-[#20352a]"><main dir="rtl" className="mx-auto max-w-md space-y-4 px-4 py-8">
    <h1 className="font-display text-2xl font-bold">دعوة للعمل في {shop.name_ar}</h1>
    {!valid ? <p>لينك الدعوة ناقص. اطلب لينك جديد من صاحب المحل.</p> : loading ? <p>بنتأكد من الدخول...</p> : !email ? <>
      <p>لو عندك حساب بإيميل مؤكد، سجّل دخولك عشان تطلب الانضمام.</p>
      <Link className={button} to="/login" state={{ staffInvite: `${path('staff-invite')}#${token}` }}>سجّل دخول</Link>
      <p className="text-sm">لو معندكش حساب، اطلب رابط إعداد الحساب من صاحب المحل. بعد ما تجهّز الحساب، افتح الدعوة دي تاني.</p>
    </> : <>
      <p>الحساب الحالي: <bdi className="font-bold">{email}</bdi></p>
      {state === 'ready' && <p>لو ده حسابك، اطلب الانضمام. صاحب المحل لازم يأكد هويتك قبل ما تقدر تدخل.</p>}
      {state === 'waiting' && <p role="status">طلب الانضمام وصل. مستني تأكيد صاحب المحل. ارجع لنفس الرابط بعد ما يأكد.</p>}
      {state === 'error' && <p role="alert">مقدرناش نفتح الدعوة. ممكن تكون انتهت أو اتلغت أو الحساب مش الإيميل المؤكد. راجع صاحب المحل.</p>}
      {state === 'activated'
        ? <Link className={button} to={path('barista')}>ادخل لوحة المحل</Link>
        : <button className={button} disabled={busy} onClick={() => void claim()}>{busy ? 'لحظة...' : state === 'waiting' ? 'اتأكد من حالة الدعوة' : 'اطلب الانضمام بالحساب ده'}</button>}
      {state !== 'activated' && <Link className="text-sm underline" to="/login" state={{ staffInvite: `${path('staff-invite')}#${token}` }}>ادخل بحساب مختلف</Link>}
    </>}
  </main></div>
}
