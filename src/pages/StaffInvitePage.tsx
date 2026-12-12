import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useShop, useShopPath } from '../context/ShopContext'
import { supabase } from '../lib/supabase'
import { claimMyStaffInvitation, claimStaffInvite, myStaffInvitations, type MyInvite } from '../lib/staffInvites'

/**
 * The invitation, opened from the link the shop owner sent - or, when the link is not
 * on this phone any more, from the account it was addressed to.
 *
 * The invitation names one sign-in address, and only that confirmed account can claim
 * it. So a person who signed in on the phone instead of through the WhatsApp message
 * does not need the message again: the page finds their invitation by their own account.
 * Claiming either way asks the shop owner to approve them, which is still his decision.
 */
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
  // The invitation this account is carrying, when the link is not the way in.
  const [pending, setPending] = useState<MyInvite | null>(null)
  const [looking, setLooking] = useState(false)

  useEffect(() => {
    let ignore = false
    void supabase?.auth.getUser().then(({ data }) => { if (!ignore) setEmail(data.user?.email ?? null) })
      .catch(() => undefined).finally(() => { if (!ignore) setLoading(false) })
    if (!supabase) setLoading(false)
    return () => { ignore = true }
  }, [shop.id, token])

  // No link in the address: the account itself says whether an invitation is waiting.
  useEffect(() => {
    if (valid || loading) return
    if (!email) { setPending(null); return }
    let ignore = false
    setLooking(true)
    void myStaffInvitations()
      .then((rows) => { if (!ignore) setPending(rows.find((row) => row.shop_id === shop.id && row.status !== 'activated') ?? null) })
      .catch(() => { if (!ignore) setPending(null) })
      .finally(() => { if (!ignore) setLooking(false) })
    return () => { ignore = true }
  }, [valid, loading, email, shop.id])

  async function claim() {
    setBusy(true)
    try {
      setState(valid ? await claimStaffInvite(shop.id, token) : await claimMyStaffInvitation(shop.id, pending!.id))
    } catch { setState('error') }
    finally { setBusy(false) }
  }

  const button = 'block rounded-xl bg-[#2f805e] px-4 py-3 text-center font-bold text-white disabled:opacity-50'
  const roleLabel = (role: string) => (role === 'admin' ? 'مدير' : 'بارستا')
  return <div className="min-h-screen bg-[#fbfaf6] text-[#20352a]"><main dir="rtl" className="mx-auto max-w-md space-y-4 px-4 py-8">
    <h1 className="font-display text-2xl font-bold">دعوة للعمل في {shop.name_ar}</h1>
    {loading || (!valid && looking) ? <p>بنتأكد من الدعوة...</p> : !email ? <>
      <p>{valid ? 'لو عندك حساب بإيميل مؤكد، سجّل دخولك عشان تطلب الانضمام.' : 'سجّل دخولك بالحساب اللي جاتلك عليه الدعوة، وهنعرف نفتحها من حسابك.'}</p>
      <Link className={button} to="/login" state={valid ? { staffInvite: `${path('staff-invite')}#${token}` } : undefined}>سجّل دخول</Link>
      <p className="text-sm">لو معندكش حساب، اطلب رابط إعداد الحساب من صاحب المحل. بعد ما تجهّز الحساب، افتح الدعوة دي تاني.</p>
    </> : !valid && !pending ? <>
      <p>مفيش دعوة مفتوحة للحساب ده في {shop.name_ar}.</p>
      <p className="text-sm">الحساب الحالي: <bdi className="font-bold">{email}</bdi>. لو صاحب المحل بعتلك دعوة، اطلب منه يبعتها تاني على نفس الإيميل ده.</p>
      <Link className="text-sm underline" to="/login">ادخل بحساب مختلف</Link>
    </> : <>
      <p>الحساب الحالي: <bdi className="font-bold">{email}</bdi></p>
      {!valid && pending && <p>الدعوة المفتوحة على الحساب ده: <b className="font-bold">{roleLabel(pending.role)}</b> — صالحة لحد {new Date(pending.expires_at).toLocaleString('ar-EG-u-nu-latn')}.</p>}
      {state === 'ready' && <p>لو ده حسابك، اطلب الانضمام. صاحب المحل لازم يأكد هويتك قبل ما تقدر تدخل.</p>}
      {state === 'waiting' && <p role="status">طلب الانضمام وصل. مستني تأكيد صاحب المحل. ارجع لنفس الصفحة بعد ما يأكد.</p>}
      {state === 'error' && <p role="alert">مقدرناش نفتح الدعوة. ممكن تكون انتهت أو اتلغت أو الحساب مش الإيميل المؤكد. راجع صاحب المحل.</p>}
      {state === 'activated'
        ? <Link className={button} to={path('barista')}>ادخل لوحة المحل</Link>
        : <button className={button} disabled={busy} onClick={() => void claim()}>{busy ? 'لحظة...' : state === 'waiting' ? 'اتأكد من حالة الدعوة' : 'اطلب الانضمام بالحساب ده'}</button>}
      {state !== 'activated' && <Link className="text-sm underline" to="/login" state={valid ? { staffInvite: `${path('staff-invite')}#${token}` } : undefined}>ادخل بحساب مختلف</Link>}
    </>}
  </main></div>
}
