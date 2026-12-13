import { useOnlineRefresh } from '../hooks/useOnlineRefresh'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { RefreshCw, Trash2, UserPlus } from 'lucide-react'
import { getBaristaSession } from '../lib/baristaAuth'
import OfflineBanner from '../components/OfflineBanner'
import { loadAdminSnapshot, useAdminCopy } from '../lib/adminCache'
import { friendlyStaffError, shopAccess, staffList, staffRemove, staffSetRole, type ShopRole, type StaffMember } from '../lib/staff'
import { useShop } from '../context/ShopContext'
import StaffNav from '../components/StaffNav'
import { CONSOLE_PAGE, ConsoleGlow, ConsoleStyle, PageHeader } from '../components/console'
import ConsoleSectionNav from '../components/ConsoleSectionNav'
import { createStaffInvite, decideStaffInvite, listStaffInvites, type Invite, type InviteRole } from '../lib/staffInvites'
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
  const [checking, setChecking] = useState(true)
  const [role, setRole] = useState<ShopRole | null>(null)
  const [canManage, setCanManage] = useState(false)
  const [members, setMembers] = useState<StaffMember[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [inviteName, setInviteName] = useState('')
  const [inviteEmail, setInviteEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [newRole, setNewRole] = useState<InviteRole>('barista')
  const [invites, setInvites] = useState<Invite[]>([])
  const [inviteError, setInviteError] = useState(false)
  const [draft, setDraft] = useState<{ invitationUrl: string; activationUrl: string | null; phone: string; existingAccount: boolean; activationFailed: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const [userId, setUserId] = useState<string | null>(null)
  // The team this phone last read, so the page opens on it with no connection.
  const copy = useAdminCopy<StaffCopy>('staff', shop.id, userId)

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
      const access = await shopAccess(shop.id).catch(() => null)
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

  async function decideInvite(row: Invite, approve: boolean) {
    if (approve && !window.confirm(`اتأكدت إن ${row.claimed_email} هو حساب ${row.name} اللي دعوته على رقم ${row.phone}؟`)) return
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
        title="الموظفين"
        subtitle={shop.name_ar}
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
        <form onSubmit={handleAdd} className="mt-6 space-y-3 rounded-2xl border border-[#e8e0d2] bg-white/[0.045] p-4">
          <p className="flex items-center gap-2 font-bold"><UserPlus className="h-4 w-4" aria-hidden="true" /> دعوة موظف</p>
          <p className="text-xs">الدعوة صالحة ٢٤ ساعة. الموظف مش هيقدر يدخل المحل غير لما تأكد هويته.</p>
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="grid gap-1 text-sm">الاسم<input required minLength={2} maxLength={80} value={inviteName} onChange={e => setInviteName(e.target.value)} className="min-h-11 rounded-lg border border-white/20 bg-transparent px-2 py-2" /></label>
            <label className="grid gap-1 text-sm">رقم الموبايل<input required dir="ltr" type="tel" maxLength={22} value={phone} onChange={e => setPhone(e.target.value)} className="min-h-11 rounded-lg border border-white/20 bg-transparent px-2 py-2" /></label>
            <label className="grid gap-1 text-sm sm:col-span-3">إيميل الموظف (هو اللي هيدخل بيه)<input required dir="ltr" type="email" autoComplete="off" value={inviteEmail} onChange={e => setInviteEmail(e.target.value)} className="min-h-11 rounded-lg border border-white/20 bg-transparent px-2 py-2" /></label>
            <label className="grid gap-1 text-sm">الدور<select value={newRole} onChange={e => setNewRole(e.target.value as InviteRole)} className="min-h-11 rounded-lg border border-white/20 bg-transparent px-2 py-2"><option value="barista">باريستا</option><option value="admin">مدير</option></select></label>
          </div>
          <button type="submit" disabled={busy || copy.offline} className="min-h-11 rounded-full bg-[#8ee035] px-5 text-[14px] font-bold text-[#07170f] disabled:opacity-40">{busy ? 'لحظة...' : 'اعمل دعوة'}</button>
        </form>
        {draft && <section className="mt-3 space-y-3 rounded-xl border border-white/20 p-3 text-sm">
          <p>ابعت الرابطين للرقم ده بس: <bdi>{draft.phone}</bdi>.</p>
          <div className="space-y-1">
            <p className="font-bold">١. رابط إعداد الحساب (كلمة المرور)</p>
            {draft.activationUrl ? <>
              <textarea dir="ltr" readOnly value={draft.activationUrl} aria-label="رابط إعداد الحساب" className="w-full rounded-lg border border-white/20 bg-transparent p-2 text-xs" />
              <button type="button" className="underline" onClick={() => void copyInviteText(draft.activationUrl!, 'رابط إعداد الحساب اتنسخ')}>انسخ رابط إعداد الحساب</button>
            </> : draft.existingAccount
              ? <p className="text-xs text-white/70">الإيميل ده عنده حساب بالفعل، فمش محتاج إعداد حساب. ابعته رابط الدعوة بس.</p>
              : <p className="text-xs text-[#ffcf8a]">رابط إعداد الحساب ماتجهزش. الدعوة اتعملت، بس محتاج رابط من الدعم قبل ما الموظف يقدر يدخل.</p>}
          </div>
          <div className="space-y-1">
            <p className="font-bold">٢. رابط الدعوة للمحل</p>
            <textarea dir="ltr" readOnly value={draft.invitationUrl} aria-label="رابط الدعوة" className="w-full rounded-lg border border-white/20 bg-transparent p-2 text-xs" />
            <div className="flex flex-wrap gap-3 font-bold">
              <button type="button" className="underline" onClick={() => void copyInviteText(draft.invitationUrl, 'رابط الدعوة اتنسخ')}>انسخ رابط الدعوة</button>
              <button type="button" className="underline" onClick={() => void copyInviteText([
                `دعوة للانضمام لفريق ${shop.name_ar}.`,
                draft.activationUrl ? `١) افتح الرابط ده وحدد كلمة المرور: ${draft.activationUrl}` : null,
                `٢) بعدها افتح رابط الدعوة من نفس الحساب: ${draft.invitationUrl}`,
                'الروابط دي ليك لوحدك، ما تبعهاش لحد تاني.',
              ].filter(Boolean).join('\n'), 'الرسالة اتنسخت. افتح واتساب والصقها.')}>انسخ رسالة واتساب</button>
              <a className="underline" href={`https://wa.me/20${draft.phone.slice(1)}`} target="_blank" rel="noopener noreferrer">افتح واتساب</a>
            </div>
          </div>
        </section>}
        <section className="mt-5 space-y-2">
          <h2 className="font-bold">دعوات الفريق</h2>
          {inviteError && <p role="status" className="text-sm">مقدرناش نقرأ الدعوات. حدّث الصفحة.</p>}
          {!inviteError && invites.length === 0 && <p className="text-sm">مفيش دعوات لسه.</p>}
          {invites.map(row => <article key={row.id} className="rounded-xl border border-white/20 p-3 text-sm">
            <p className="font-bold">{row.name} · {ROLE_AR[row.role]} · <a href={`tel:${row.phone}`} className="underline"><bdi>{row.phone}</bdi></a></p>
            {row.email && <p dir="ltr" className="text-xs">{row.email}</p>}
            <p>{({ invited: 'في انتظار الموظف', waiting: 'في انتظار تأكيدك', activated: 'اتفعّلت', expired: 'انتهت', revoked: 'اتلغت' })[row.status]}</p>
            {row.claimed_email && <p>إيميل الحساب: <bdi>{row.claimed_email}</bdi></p>}
            <div className="mt-2 flex gap-3">
              {row.status === 'waiting' && <button type="button" disabled={busy || copy.offline} className="font-bold underline" onClick={() => void decideInvite(row, true)}>أكّد الانضمام</button>}
              {(row.status === 'waiting' || row.status === 'invited') && <button type="button" disabled={busy || copy.offline} className="underline" onClick={() => void decideInvite(row, false)}>الغِ الدعوة</button>}
            </div>
          </article>)}
        </section>
      </>}

      </div>
    </div>
  )
}
