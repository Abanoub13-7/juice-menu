import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ShieldAlert } from 'lucide-react'
import { amIPlatformAdmin } from '../lib/staff'
import { mfaStatus } from '../lib/security'

/**
 * The banner that stands between the owner and a dead admin panel.
 *
 * Two-step verification is now required by the database for every platform-admin call, so
 * a session that has only passed the password stage cannot read or change anything here.
 * If he has a factor enrolled the login already asked for the code and this never appears.
 * If he has none, every call on this page would fail with nothing useful to do about it -
 * so the page says why, in Arabic, and points at the page where he enrols in a couple of
 * minutes. It disappears by itself once the session has passed the second step.
 */
export default function TwoStepNotice() {
  const [needsStep, setNeedsStep] = useState(false)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const admin = await amIPlatformAdmin().catch(() => false)
      if (!admin) return
      const status = await mfaStatus().catch(() => null)
      if (cancelled || !status) return
      // Anything that is not a passed second step counts: aal1, or a token with no level.
      setNeedsStep(status.currentLevel !== 'aal2')
    })()
    return () => { cancelled = true }
  }, [])

  if (!needsStep) return null

  return (
    <div
      dir="rtl"
      role="alert"
      className="mb-4 rounded-2xl border border-[#ff9f1c]/45 bg-[#ff9f1c]/[0.12] p-3.5 text-[#ffd7a1]"
    >
      <p className="flex items-start gap-2 text-[12.5px] font-extrabold leading-6">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>التحقق بخطوتين بقى مطلوب للوحة المنصة.</span>
      </p>
      <p className="mt-1.5 text-[11.5px] font-bold leading-6 opacity-85">
        الجلسة دي دخلت بكلمة السر بس، والمنصة مش هتقبل أي طلب منها غير بعد الكود. فعّل الخطوة التانية من صفحة الأمان — دقيقتين وترجع تدخل عادي.
      </p>
      <Link
        to="/account/security"
        className="mt-2.5 inline-flex min-h-9 items-center justify-center rounded-full bg-[#ff9f1c] px-4 text-[12px] font-extrabold text-[#07170f]"
      >
        افتح صفحة الأمان وفعّل الخطوة التانية
      </Link>
    </div>
  )
}
