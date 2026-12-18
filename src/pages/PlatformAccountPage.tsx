import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ClipboardCopy, KeyRound, ShieldCheck, UserRound } from 'lucide-react'
import PlatformNav from '../components/PlatformNav'
import SecurityPanel from '../components/SecurityPanel'
import TwoStepNotice from '../components/TwoStepNotice'
import { CONSOLE_PAGE, ConsoleGlow, ConsoleSection, ConsoleStyle, PageHeader } from '../components/console'
import { getBaristaSession } from '../lib/baristaAuth'
import { platformAdminAnswer } from '../lib/staff'
import { resetAccountPassword, type ResetResult } from '../lib/platform'

/**
 * /platform/account: the platform owner's own account, and the safety of the platform,
 * in one place and in groups - the password and the sessions, then the security panel
 * with its scan and its switches. Nothing here is saved implicitly: each group has its
 * own button.
 */
export default function PlatformAccountPage() {
  const navigate = useNavigate()
  const [me, setMe] = useState<string | null>(null)
  // What this login is, said plainly: the page is the platform owner's own account.
  const [platformAdmin, setPlatformAdmin] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [reset, setReset] = useState<ResetResult | null>(null)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void (async () => {
      const session = await getBaristaSession()
      if (!session) { navigate('/login', { replace: true }); return }
      setMe(session.user?.email ?? null)
      // Only a real answer turns the badge off: a phone with no connection is not a
      // person without the role.
      const answer = await platformAdminAnswer()
      if (answer !== null) setPlatformAdmin(answer)
    })()
  }, [navigate])

  async function newPassword() {
    if (!me) return
    setResetting(true)
    setError(null)
    try {
      setReset(await resetAccountPassword(me))
    } catch {
      setError('تعذر إنشاء كلمة مرور جديدة')
    } finally {
      setResetting(false)
    }
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setError('مش قادر أنسخ، انسخ بإيدك')
    }
  }

  return (
    <div dir="rtl" className={`${CONSOLE_PAGE} pf-console`}>
      <ConsoleStyle />
      <ConsoleGlow />
      <PlatformNav />
      <div className="relative z-10 mx-auto w-full max-w-3xl lg:max-w-5xl xl:max-w-6xl pt-4">
        <TwoStepNotice />
        <PageHeader
          bell={false}
          icon={<UserRound className="h-4 w-4" aria-hidden="true" />}
          title="حسابي"
          subtitle="كلمة المرور بتاعتك، والجلسات اللي داخلة، وأمان المنصة كله في مكان واحد."
        />
        {error && <p className="mb-3 rounded-2xl border border-[#ff6b6b]/30 bg-[#ff6b6b]/10 px-4 py-3 text-sm text-[#ffb4b4]">{error}</p>}

        <ConsoleSection icon={<KeyRound className="h-4 w-4" aria-hidden="true" />} title="كلمة المرور والجلسات" delay={40}>
          <div className="max-w-2xl rounded-2xl border border-white/10 bg-white/[0.045] p-4">
            <p className="text-[12px] leading-6 text-white/60">
              كلمة المرور دي بتاعت حسابك انت. لو غيّرتها، كل الأجهزة التانية اللي داخلة بحسابك هتخرج، وهتسجّل دخول من جديد.
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span dir="ltr" className="truncate rounded-lg border border-white/15 bg-black/25 px-2.5 py-1.5 text-[12px] text-white/80">{me ?? '...'}</span>
              {platformAdmin && <span className="rounded-full border border-[#8ee035]/35 bg-[#8ee035]/10 px-2 py-0.5 text-[10.5px] font-bold text-[#c8f08a]">صاحب المنصة</span>}
              <button
                type="button"
                onClick={() => void newPassword()}
                disabled={!me || resetting}
                className="min-h-10 rounded-full bg-[#8ee035] px-4 text-[12.5px] font-extrabold text-[#07170f] disabled:opacity-50"
              >
                {resetting ? '...' : 'كلمة مرور جديدة'}
              </button>
            </div>
            {reset && (
              <div className="mt-3 rounded-xl border border-white/10 bg-black/25 p-3">
                <p className="mb-1 text-[11.5px] font-bold text-white">كلمة المرور الجديدة لـ {reset.email}</p>
                <div className="flex items-center gap-2">
                  <code dir="ltr" className="min-w-0 flex-1 truncate rounded-lg border border-white/15 bg-black/30 px-2 py-1.5 text-xs text-white/90">{reset.password}</code>
                  <button type="button" onClick={() => void copy(reset.password)} className="flex min-h-9 items-center gap-1 rounded-lg border border-white/15 px-2 text-[11px] font-bold text-white/80">
                    <ClipboardCopy className="h-3.5 w-3.5" aria-hidden="true" />
                    {copied ? 'اتنسخ' : 'انسخ'}
                  </button>
                </div>
                <p className="mt-2 text-[11px] text-white/50">{reset.password_notice}</p>
                {reset.sessions_warning && <p className="mt-1 text-[11px] text-[#ffb4b4]">{reset.sessions_warning}</p>}
                <button type="button" onClick={() => setReset(null)} className="mt-2 text-[11px] font-bold text-[#8ee035]">تمام، قفلتها</button>
              </div>
            )}
          </div>
        </ConsoleSection>

        <ConsoleSection icon={<ShieldCheck className="h-4 w-4" aria-hidden="true" />} title="الأمان" delay={80}>
          <SecurityPanel onlyAccount={me} />
        </ConsoleSection>
      </div>
    </div>
  )
}
