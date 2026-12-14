import { useOnlineRefresh } from '../hooks/useOnlineRefresh'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Copy, RefreshCw, Trash2, UserPlus } from 'lucide-react'
import { getBaristaSession, lastUserId } from '../lib/baristaAuth'
import OfflineBanner from '../components/OfflineBanner'
import { loadAdminSnapshot, preloadAdminSnapshot, useAdminCopy } from '../lib/adminCache'
import { friendlyStaffError, savedShopAccess, shopAccessWithin, staffList, staffRemove, staffSetRole, type ShopRole, type StaffMember } from '../lib/staff'
import { useShop } from '../context/ShopContext'
import StaffNav from '../components/StaffNav'
import { CONSOLE_PAGE, ConsoleGlow, ConsoleStyle, PageHeader } from '../components/console'
import ConsoleSectionNav from '../components/ConsoleSectionNav'
import { deleteStaffInvitation, createStaffInvite, decideStaffInvite, listStaffInvites, type Invite, type InviteRole } from '../lib/staffInvites'
import { isEgyptianMobile, normalizeEgyptianMobile } from '../lib/delivery'
import { isSupabaseConfigured } from '../lib/supabase'

const ROLE_AR: Record<ShopRole, string> = { owner: 'صاحب المحل', admin: 'مدير', barista: 'باريستا' }

/** Every refusal the decision can produce, said in Arabic. */
function decisionMessage(message: string | undefined, fallback: string): string {
  const text = (message ?? '').toLowerCase()
  if (text.includes('already a member')) {
    const role = (message ?? '').split('role').pop()?.trim()
    const label = role === 'owner' ? 'صاحب المحل' : role === 'admin' ? 'مدير' : role === 'barista' ? 'باريستا' : ''
    return `الحساب ده عضو في المحل بالفعل${label ? ` بدور ${label}` : ''}. غيّر دوره من قائمة الموظفين بدل ما تعمل دعوة جديدة.`
  }
  if (text.includes('invitation expired')) return 'الدعوة دي انتهت صلاحيتها. اعمل دعوة جديدة وابعت الرابط.'
  if (text.includes('invitation revoked')) return 'الدعوة دي ملغية. اعمل دعوة جديدة لو لسه محتاج.'
  if (text.includes('already approved')) return 'الدعوة دي اتأكدت قبل كده.'
  if (text.includes('not claimed')) return 'الموظف لسه ما طلبش الانضمام. ابعتله رابط الدعوة تاني.'
  if (text.includes('another account')) return 'الموظف داخل بحساب مختلف عن الإيميل اللي في الدعوة. راجع الإيميل معاه.'
  if (text.includes('not found')) return 'الدعوة دي مش موجودة في المحل. حدّث القائمة.'
  if (text.includes('not allowed') || text.includes('shop_not_serving')) return 'مش مسموح: لازم تكون صاحب المحل والاشتراك شغال.'
  return fallback
}


/** /s/<slug>/admin/staff: the people of one shop. Owners change, admins look. */
/** What the staff screen saves: the team and the access it opened under. */
type StaffCopy = { members: StaffMember[]; role: ShopRole | null; canManage: boolean }

export default function StaffPage() {
  const location = useLocation()
  const shop = useShop()
  const navigate = useNavigate()
  // The phone's own copy first: the team it last read and the role it last got here.
  const seedUser = lastUserId()
  const seedCopy = seedUser ? loadAdminSnapshot<StaffCopy>('staff', shop.id, seedUser) : null
  const seedAccess = savedShopAccess(shop.id)
  const [checking, setChecking] = useState(!seedCopy && !seedAccess)
  const [role, setRole] = useState<ShopRole | null>(seedAccess?.role ?? seedCopy?.data.role ?? null)
  const [canManage, setCanManage] = useState(
    Boolean(seedAccess?.canManage) || Boolean(seedCopy?.data.canManage),
  )
  const [members, setMembers] = useState<StaffMember[]>(seedCopy?.data.members ?? [])
  const [loading, setLoading] = useState(!seedCopy)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [inviteName, setInviteName] = useState('')
  const [inviteEmail, setInviteEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [newRole, setNewRole] = useState<InviteRole>('barista')
  const [invites, setInvites] = useState<Invite[]>([])
  const [inviteError, setInviteError] = useState(false)
  // The log split in two: what can still be acted on, and what is history. A cancelled and
  // an activated row look nothing alike to a person reading it, so they are not one list.
  const liveInvites = invites.filter((row) => row.status === 'invited' || row.status === 'waiting')
  const historyInvites = invites.filter((row) => row.status !== 'invited' && row.status !== 'waiting')
  // A number is shown on a row only when it can be that person's own. The shop's own number
  // is not theirs, and a number carried by several rows belongs to none of them.
  const shopNumbers = [shop.phone, shop.whatsapp]
    .map((value) => (value ?? '').replace(/[^0-9]/g, '').slice(-11))
    .filter(Boolean)
  const phoneUse = new Map<string, number>()
  invites.forEach((row) => phoneUse.set(row.phone, (phoneUse.get(row.phone) ?? 0) + 1))
  const phoneIsTheirs = (row: Invite) => Boolean(row.phone) && !shopNumbers.includes(row.phone) && (phoneUse.get(row.phone) ?? 0) === 1
  const [draft, setDraft] = useState<{ invitationUrl: string; activationUrl: string | null; phone: string; existingAccount: boolean; activationFailed: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const [userId, setUserId] = useState<string | null>(seedUser)
  // The team this phone last read, so the page opens on it with no connection.
  const copy = useAdminCopy<StaffCopy>('staff', shop.id, userId)
  // IndexedDB holds the whole copy; reading it is local and costs milliseconds.
  useEffect(() => {
    if (seedCopy || !seedUser) return
    let cancelled = false
    void preloadAdminSnapshot('staff', shop.id, seedUser).then(() => {
      if (cancelled) return
      const copy = loadAdminSnapshot<StaffCopy>('staff', shop.id, seedUser)
      if (!copy) return
      setMembers(copy.data.members)
      setRole((current) => current ?? copy.data.role)
      setCanManage((current) => current || copy.data.canManage)
      setChecking(false)
      setLoading(false)
    })
    return () => { cancelled = true }
  }, [seedCopy, seedUser, shop.id])


  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      const rows = await staffList(shop.id)
      setMembers(rows)
      if (role === 'owner') {
        try { setInvites(await listStaffInvites(shop.id)); setInviteError(false) }
        catch { setInvites([]); setInviteError(true) }
      }
      setError(null)
      copy.save({ members: rows, role, canManage: true })
    } catch (err) {
      // The last team this phone saw, with the time it was read.
      const saved = copy.restore()
      if (saved) {
        setMembers(saved.members)
        setError(null)
      } else {
        setError(friendlyStaffError(err, 'تعذر تحميل الموظفين'))
      }
    } finally {
      setLoading(false)
    }
  }, [copy.restore, copy.save, role, shop.id])

  // A dropped connection refreshes itself the moment it is back.
  useOnlineRefresh(() => { void refresh() })

  useEffect(() => {
    let cancelled = false
    async function evaluate() {
      if (!isSupabaseConfigured) {
        setChecking(false)
        setLoading(false)
        return
      }
      const session = await getBaristaSession()
      if (!session) {
        navigate('/login', { replace: true, state: { from: location.pathname } })
        return
      }
      const access = await shopAccessWithin(shop.id).catch(() => null)
      if (cancelled) return
      const saved = access?.canManage ? null : loadAdminSnapshot<StaffCopy>('staff', shop.id, session.user.id)
      const mayManage = Boolean(access?.canManage) || Boolean(saved?.data.canManage)
      // A platform admin manages every shop, so it gets the owner view of this page.
      const effective: ShopRole | null = access?.role ?? saved?.data.role ?? (access?.platformAdmin ? 'owner' : null)
      setUserId(session.user.id)
      setRole(effective)
      setChecking(false)
      setCanManage(mayManage)
      if (mayManage) await refresh()
      else setLoading(false)
    }
    void evaluate()
    function onVisible() {
      if (document.visibilityState === 'visible') void evaluate()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => { cancelled = true; document.removeEventListener('visibilitychange', onVisible) }
  }, [navigate, refresh, shop.id])

  async function handleAdd(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      if (!isEgyptianMobile(phone)) throw new Error('invalid_phone')
      const number = normalizeEgyptianMobile(phone)
      if (!/^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$/.test(inviteEmail.trim())) throw new Error('invalid_email')
      const link = await createStaffInvite(shop.id, inviteName, number, newRole, inviteEmail.trim())
      setDraft({ invitationUrl: link.invitationUrl, activationUrl: link.activationUrl, phone: number, existingAccount: link.existingAccount, activationFailed: link.activationFailed })
      setInviteName('')
      setPhone('')
      setInviteEmail('')
      setNotice('الدعوة اتعملت. لسه ما اتبعتتش.')
      await refresh()
    } catch (err) {
      const msg = (err as { message?: string })?.message
      setError(msg === 'invalid_phone' ? 'اكتب رقم موبايل مصري صحيح' : msg === 'invalid_email'
        ? 'اكتب إيميل صحيح للموظف' : msg === 'An active invitation exists'
        ? 'فيه دعوة سارية للرقم ده. الغِ القديمة قبل ما تعمل واحدة جديدة.' : 'مقدرناش نعمل الدعوة. اتأكد من صلاحيتك والاتصال وجرّب تاني.')
    } finally {
      setBusy(false)
    }
  }

  /** Removes one line from the log. Cancelled and used rows included - it is his record. */
  async function deleteInvite(row: Invite) {
    if (!window.confirm(`تشيل «${row.name}» من سجل الدعوات؟ السطر بس، مش الموظف.`)) return
    setBusy(true)
    try {
      await deleteStaffInvitation(shop.id, row.id)
      setInvites((all) => all.filter((x) => x.id !== row.id))
    } catch {
      setNotice('مقدرناش نشيل السطر، جرّب تاني')
    } finally {
      setBusy(false)
    }
  }

  async function decideInvite(row: Invite, approve: boolean) {
    if (approve && !window.confirm(`اتأكدت إن ${row.claimed_email} هو حساب ${row.name} اللي دعوته؟`)) return
    if (!approve && !window.confirm(`تلغي دعوة ${row.name}؟`)) return
    setBusy(true)
    setError(null)
    setNotice(null)
    let failure: string | null = null
    let success: string | null = null
    try {
      await decideStaffInvite(shop.id, row.id, approve)
      if (!approve && draft?.phone === row.phone) setDraft(null)
      success = approve ? `الدعوة اتأكدت و${row.name} يقدر يدخل المحل دلوقتي.` : `دعوة ${row.name} اتلغت.`
    } catch (err) {
      // A silent card reads as a dead button: every refusal says what it was.
      failure = decisionMessage((err as { message?: string })?.message, 'مقدرناش نغيّر حالة الدعوة. جرّب تاني بعد تحديث الصفحة.')
    } finally {
      // The list is read first and the sentence is set afterwards: refresh() clears the
      // error when it succeeds, so setting it before the refresh wiped it in the same tick.
      await refresh().catch(() => undefined)
      if (failure) setError(failure)
      else if (success) setNotice(success)
      setBusy(false)
    }
  }

  async function copyInviteText(value: string, label: string) {
    try { await navigator.clipboard.writeText(value); setNotice(label) }
    catch { setError('النسخ التلقائي مش متاح. حدّد النص وانسخه.') }
  }

  async function handleRole(member: StaffMember, next: ShopRole) {
    setError(null)
    setNotice(null)
    try {
      await staffSetRole(shop.id, member.user_id, next)
      await refresh()
    } catch (err) {
      setError(friendlyStaffError(err, 'تعذر تغيير الدور'))
    }
  }

  async function handleRemove(member: StaffMember) {
    setError(null)
    setNotice(null)
    try {
      await staffRemove(shop.id, member.user_id)
      await refresh()
    } catch (err) {
      setError(friendlyStaffError(err, 'تعذر مسح الشخص'))
    }
  }

  if (checking) return <div className="min-h-[60vh] bg-[#07170f] px-4 py-10 text-sm text-[rgba(238,246,234,0.6)]">جارٍ التحميل...</div>

  if (!canManage) {
    return (
      <div className="min-h-[60vh] bg-[#07170f] px-4 py-10 text-center text-[#eef6ea]">
        <p className="font-display text-xl font-bold">الصفحة دي لصاحب المحل أو المدير</p>
        <Link to={`/s/${shop.id}/barista`} className="mt-4 inline-block rounded-full bg-[#8ee035] px-4 py-2 text-sm font-bold text-white">رجوع للطلبات</Link>
      </div>
    )
  }

  const canChange = role === 'owner'

  return (
    <div dir="rtl" className={`${CONSOLE_PAGE} pf-console`}>
      <ConsoleStyle />
      <ConsoleGlow />
      <StaffNav admin role={role} shell />
      <div className="relative z-10 mx-auto w-full max-w-3xl lg:max-w-5xl xl:max-w-6xl pt-4">
        {copy.offline && (
          <OfflineBanner
            offline
            savedAt={copy.savedAt}
            pending={0}
            failed={[]}
            syncing={false}
            keptLabel="موظفين"
            onSync={() => { void refresh() }}
            onDropFailed={() => undefined}
          />
        )}
      <PageHeader
        brand={{ color: shop.brand_color, logo: shop.logo_url, name: shop.name_ar }}
        title="الموظفين"
        subtitle="مين بيشتغل في المحل، ودعوات الفريق اللي لسه مستنية."
        action={
          <button type="button" onClick={() => void refresh()} aria-label="تحديث" className="flex h-11 w-11 items-center justify-center rounded-full border border-white/15 text-white/70">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          </button>
        }
      />
      <ConsoleSectionNav current="staff" />

      {error && <p className="mb-3 rounded-xl bg-[#fdecec] px-4 py-3 text-sm text-[#9b2c2c]">{error}</p>}
      {notice && <p className="mb-3 rounded-xl bg-[rgba(255,255,255,0.06)] px-4 py-3 text-sm text-[#8ee035]">{notice}</p>}

      <ul className="grid gap-2 lg:grid-cols-2">
        {members.map((member) => (
          <li key={member.user_id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#e8e0d2] bg-white/[0.045] px-4 py-3">
            <div className="min-w-0">
              <p dir="ltr" className="truncate text-sm font-bold">{member.email ?? member.user_id}</p>
              {!canChange && <p className="mt-0.5 text-xs text-[rgba(238,246,234,0.6)]">{ROLE_AR[member.role] ?? member.role}</p>}
            </div>
            {canChange ? (
              <div className="flex items-center gap-2">
                <select
                  value={member.role}
                  onChange={(e) => void handleRole(member, e.target.value as ShopRole)}
                  className="min-h-11 rounded-lg border border-[rgba(255,255,255,0.15)] bg-white/[0.045] px-2 text-[16px] md:text-[13px]"
                  aria-label={`دور ${member.email ?? member.user_id}`}
                >
                  <option value="owner">صاحب المحل</option>
                  <option value="admin">مدير</option>
                  <option value="barista">باريستا</option>
                </select>
                {/* A person is not offered the control that would remove himself: the
                    server refuses it anyway (a shop keeps at least one owner), and a button
                    that can only fail is a trap. */}
                {member.user_id !== userId && (
                  <button type="button" onClick={() => void handleRemove(member)} aria-label="مسح من المحل" className="flex h-11 w-11 items-center justify-center rounded-full border border-[#f3d6d6] text-[#9b2c2c]">
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            ) : (
              <span className="inline-flex min-h-11 items-center rounded-full bg-[#f6f2ea] px-3 text-[12.5px] font-bold text-[rgba(238,246,234,0.6)]">{ROLE_AR[member.role] ?? member.role}</span>
            )}
          </li>
        ))}
        {!loading && members.length === 0 && <li className="rounded-2xl border border-[#e8e0d2] bg-white/[0.045] px-4 py-6 text-center text-sm text-[rgba(238,246,234,0.6)]">مفيش موظفين لسه.</li>}
      </ul>

      {canChange && <>
        <form onSubmit={handleAdd} autoComplete="off" className="mt-6 space-y-3 rounded-2xl border border-[#e8e0d2] bg-white/[0.045] p-4">
          <p className="flex items-center gap-2 font-bold"><UserPlus className="h-4 w-4" aria-hidden="true" /> دعوة موظف</p>
          <p className="text-xs">الدعوة صالحة ٢٤ ساعة. الموظف مش هيقدر يدخل المحل غير لما تأكد هويته.</p>
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="grid gap-1 text-sm">الاسم<input required minLength={2} maxLength={80} value={inviteName} onChange={e => setInviteName(e.target.value)} className="min-h-11 rounded-lg border border-white/20 bg-transparent px-2 py-2" /></label>
            <label className="grid gap-1 text-sm">رقم الموبايل<input required dir="ltr" type="tel" inputMode="tel" autoComplete="off" name="staff-phone" maxLength={22} value={phone} onChange={e => setPhone(e.target.value)} className="min-h-11 rounded-lg border border-white/20 bg-transparent px-2 py-2" /></label>
            <label className="grid gap-1 text-sm sm:col-span-3">إيميل الموظف (هو اللي هيدخل بيه)<input required dir="ltr" type="email" autoComplete="off" value={inviteEmail} onChange={e => setInviteEmail(e.target.value)} className="min-h-11 rounded-lg border border-white/20 bg-transparent px-2 py-2" /></label>
            <label className="grid gap-1 text-sm">الدور<select value={newRole} onChange={e => setNewRole(e.target.value as InviteRole)} className="min-h-11 rounded-lg border border-white/20 bg-transparent px-2 py-2"><option value="barista">باريستا</option><option value="admin">مدير</option></select></label>
          </div>
          <button type="submit" disabled={busy || copy.offline} className="min-h-11 rounded-full bg-[#8ee035] px-5 text-[14px] font-bold text-[#07170f] disabled:opacity-40">{busy ? 'لحظة...' : 'اعمل دعوة'}</button>
        </form>
        {draft && <section className="mt-3 space-y-2.5">
          <p className="px-1 text-[12.5px] font-bold text-white/70">
            ابعته للرقم ده بس: <bdi dir="ltr" className="font-extrabold text-white">{draft.phone}</bdi>
            {shop.whatsapp && draft.phone === shop.whatsapp.replace(/[^0-9]/g, '').slice(-11) && (
              <span className="ms-2 rounded-full border border-[#ff9f1c]/40 bg-[#ff9f1c]/10 px-2 py-0.5 text-[10.5px] font-bold text-[#ffd7a1]">ده رقم المحل</span>
            )}
          </p>

          {/* One card per link: what it is, the link itself, and the one action it needs. */}
          <div className="rounded-2xl border border-white/10 bg-white/[0.045] p-3.5">
            <p className="text-[12.5px] font-bold text-white">١. رابط إعداد الحساب</p>
            <p className="mt-0.5 text-[11px] leading-5 text-white/45">الموظف بيفتحه وبيحدد كلمة المرور بتاعته. إنت مش بتشوفها.</p>
            {draft.activationUrl ? (
              <div className="mt-2 flex items-center gap-2">
                <code dir="ltr" className="min-w-0 flex-1 truncate rounded-lg border border-white/10 bg-black/25 px-2.5 py-2 text-[11px] text-white/75">{draft.activationUrl}</code>
                <button type="button" onClick={() => void copyInviteText(draft.activationUrl!, 'رابط إعداد الحساب اتنسخ')} className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[#8ee035]/40 px-2.5 text-[11px] font-bold text-[#8ee035]">
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" /> انسخ
                </button>
              </div>
            ) : draft.existingAccount ? (
              <p className="mt-2 text-[11.5px] leading-5 text-white/60">الإيميل ده عنده حساب بالفعل، فمش محتاج إعداد حساب. ابعته رابط الدعوة بس.</p>
            ) : (
              <p className="mt-2 text-[11.5px] leading-5 text-[#ffd7a1]">رابط إعداد الحساب ماتجهزش. الدعوة اتعملت، بس محتاج رابط من الدعم قبل ما الموظف يقدر يدخل.</p>
            )}
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/[0.045] p-3.5">
            <p className="text-[12.5px] font-bold text-white">٢. رابط الدعوة للمحل</p>
            <p className="mt-0.5 text-[11px] leading-5 text-white/45">بيفتحه من نفس الحساب بعد ما يحدد كلمة المرور، وبعدها إنت بتأكد إنه هو.</p>
            <div className="mt-2 flex items-center gap-2">
              <code dir="ltr" className="min-w-0 flex-1 truncate rounded-lg border border-white/10 bg-black/25 px-2.5 py-2 text-[11px] text-white/75">{draft.invitationUrl}</code>
              <button type="button" onClick={() => void copyInviteText(draft.invitationUrl, 'رابط الدعوة اتنسخ')} className="inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg border border-[#8ee035]/40 px-2.5 text-[11px] font-bold text-[#8ee035]">
                <Copy className="h-3.5 w-3.5" aria-hidden="true" /> انسخ
              </button>
            </div>
          </div>

          {/* One message, ready to paste, and the one place to paste it. */}
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-[#8ee035]/25 bg-[#8ee035]/[0.06] p-3">
            <p className="min-w-0 flex-1 text-[11.5px] leading-5 text-white/70">فيه رسالة جاهزة فيها الرابطين بالترتيب اللي الموظف محتاجه.</p>
            <button type="button" onClick={() => void copyInviteText([
              `دعوة للانضمام لفريق ${shop.name_ar}.`,
              draft.activationUrl ? `١) افتح الرابط ده وحدد كلمة المرور: ${draft.activationUrl}` : null,
              `٢) بعدها افتح رابط الدعوة من نفس الحساب: ${draft.invitationUrl}`,
              'الروابط دي ليك لوحدك، ما تبعهاش لحد تاني.',
            ].filter(Boolean).join('\n'), 'الرسالة اتنسخت. افتح واتساب والصقها.')} className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-[#8ee035] px-3 text-[11.5px] font-extrabold text-[#07170f]">
              <Copy className="h-3.5 w-3.5" aria-hidden="true" /> انسخ الرسالة
            </button>
            <a href={`https://wa.me/20${draft.phone.slice(1)}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center rounded-full border border-white/20 px-3 text-[11.5px] font-bold text-white/80">افتح واتساب</a>
          </div>
        </section>}
        <section className="mt-6 space-y-3">
          <h2 className="px-1 font-display text-[15px] font-bold text-white">دعوات الفريق</h2>
          {inviteError && <p role="status" className="px-1 text-[12.5px] text-[#ffb4b4]">مقدرناش نقرأ الدعوات. حدّث الصفحة.</p>}
          {!inviteError && invites.length === 0 && <p className="px-1 text-[12.5px] text-white/45">مفيش دعوات لسه.</p>}

          {/* What is still live: a person who can still act on it, or who is waiting on him. */}
          {liveInvites.length > 0 && (
            <div>
              <p className="px-1 text-[11.5px] font-bold text-white/45">شغالة دلوقتي</p>
              <div className="mt-1.5 grid gap-2 lg:grid-cols-2">
                {liveInvites.map((row) => (
                  <InviteCard key={row.id} row={row} busy={busy} canManage={canChange} showPhone={phoneIsTheirs(row)} onDecide={decideInvite} onDelete={deleteInvite} />
                ))}
              </div>
            </div>
          )}

          {/* The history: what was used, what expired, what was cancelled. His to clear. */}
          {historyInvites.length > 0 && (
            <div>
              <p className="px-1 text-[11.5px] font-bold text-white/45">السجل</p>
              <div className="mt-1.5 grid gap-2 lg:grid-cols-2">
                {historyInvites.map((row) => (
                  <InviteCard key={row.id} row={row} busy={busy} canManage={canChange} showPhone={phoneIsTheirs(row)} onDecide={decideInvite} onDelete={deleteInvite} />
                ))}
              </div>
            </div>
          )}
        </section>
      </>}

      </div>
    </div>
  )
}

/** One line of the invitation log: who, what role, which number, where it stands, and the
 *  one action that applies. A history row keeps its delete. */
function InviteCard({ row, busy, canManage, showPhone, onDecide, onDelete }: {
  row: Invite
  busy: boolean
  canManage: boolean
  showPhone: boolean
  onDecide: (row: Invite, approve: boolean) => Promise<void>
  onDelete: (row: Invite) => Promise<void>
}) {
  const state: Record<string, { label: string; className: string }> = {
    invited: { label: 'في انتظار الموظف', className: 'border-white/15 text-white/60' },
    waiting: { label: 'في انتظار تأكيدك', className: 'border-[#ff9f1c]/45 bg-[#ff9f1c]/10 text-[#ffd7a1]' },
    activated: { label: 'اتفعّلت', className: 'border-[#8ee035]/40 bg-[#8ee035]/10 text-[#c8f08a]' },
    expired: { label: 'انتهت', className: 'border-white/15 text-white/45' },
    revoked: { label: 'اتلغت', className: 'border-white/15 text-white/45' },
  }
  const chip = state[row.status] ?? state.expired
  return (
    <article className="rounded-2xl border border-white/10 bg-white/[0.045] p-3.5">
      <div className="flex items-start gap-2.5">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="truncate text-[13.5px] font-bold text-white">{row.name}</p>
            <span className="shrink-0 rounded-full border border-white/15 px-2 py-0.5 text-[10.5px] font-bold text-white/60">{ROLE_AR[row.role] ?? row.role}</span>
            <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10.5px] font-bold ${chip.className}`}>{chip.label}</span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-white/45">
            {showPhone
              ? <a href={`tel:${row.phone}`} dir="ltr" className="underline decoration-white/20 underline-offset-2">{row.phone}</a>
              : <span className="text-white/30">الرقم مش متسجّل</span>}
            {row.email && <span dir="ltr" className="truncate">{row.email}</span>}
          </div>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={() => void onDelete(row)}
            disabled={busy}
            aria-label={`شيل ${row.name} من السجل`}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/15 text-white/45 disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
      {canManage && (row.status === 'waiting' || row.status === 'invited') && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          {row.status === 'waiting' && (
            <button type="button" disabled={busy} onClick={() => void onDecide(row, true)} className="min-h-9 rounded-full bg-[#8ee035] px-3.5 text-[11.5px] font-extrabold text-[#07170f] disabled:opacity-40">
              أكّد الانضمام
            </button>
          )}
          <button type="button" disabled={busy} onClick={() => void onDecide(row, false)} className="min-h-9 rounded-full border border-white/15 px-3 text-[11.5px] font-bold text-white/70 disabled:opacity-40">
            الغِ الدعوة
          </button>
        </div>
      )}
    </article>
  )
}
