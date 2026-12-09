import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, ChevronDown, ShieldAlert } from 'lucide-react'
import { PANEL, count } from './console'
import {
  captchaState as loadCaptchaKeys,
  deliveryCap,
  markAlertsSeen,
  mfaStatus,
  securityDigest,
  setCaptcha as saveCaptchaKeys,
  setDeliveryCap,
  type CaptchaState,
  type DeliveryCap,
  type SecurityAlert,
  type SecurityDigest,
} from '../lib/security'

/** "من 3 دقايق" reads faster than a timestamp when the question is "did this just happen". */
function ago(iso: string): string {
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000))
  if (minutes < 1) return 'دلوقتي'
  if (minutes < 60) return `من ${count(minutes)} دقيقة`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `من ${count(hours)} ساعة`
  const days = Math.round(hours / 24)
  return `من ${count(days)} يوم`
}

/** "iPhone · Safari", "Android · Chrome": the two words that say which device it was. */
export function deviceLabel(userAgent: string | null | undefined): string {
  const ua = (userAgent ?? '').toLowerCase()
  if (!ua) return 'جهاز غير معروف'
  const device = ua.includes('iphone')
    ? 'iPhone'
    : ua.includes('ipad')
      ? 'iPad'
      : ua.includes('android')
        ? 'Android'
        : ua.includes('macintosh') || ua.includes('mac os x')
          ? 'Mac'
          : ua.includes('windows')
            ? 'Windows'
            : ua.includes('linux')
              ? 'Linux'
              : 'جهاز تاني'
  const browser = ua.includes('edg/')
    ? 'Edge'
    : ua.includes('crios') || ua.includes('chrome')
      ? 'Chrome'
      : ua.includes('firefox') || ua.includes('fxios')
        ? 'Firefox'
        : ua.includes('safari')
          ? 'Safari'
          : ''
  // Older alerts kept only the first 90 characters of the browser string, so the part that
  // names the browser can be missing. Say the device on its own rather than guess wrong.
  return browser ? `${device} · ${browser}` : device
}

/** One line in the list: a device that signed in, or any other alert. */
interface AlertRow {
  key: string
  device: boolean
  account: string | null
  label: string
  headline: string
  sub: string
  latest: string
  count: number
  unseen: boolean
  userAgent: string | null
  times: string[]
  details: string[]
}

/**
 * Turns the raw alerts into short rows.
 *
 * Sign-ins from the same account on the same kind of device collapse into one row with a
 * count and the newest time, because a person reading this wants "the Alharam owner signed
 * in from a new iPhone", not the same sentence five times. Everything else stays one row.
 */
export function alertRows(alerts: SecurityAlert[]): AlertRow[] {
  const rows = new Map<string, AlertRow>()
  for (const alert of alerts) {
    const device = alert.kind === 'new_device' && Boolean(alert.email)
    const label = device ? deviceLabel(alert.user_agent) : ''
    const key = device ? `device|${(alert.email ?? '').toLowerCase()}|${label}` : `alert|${alert.id}`
    const existing = rows.get(key)
    if (existing) {
      existing.count += 1
      existing.unseen = existing.unseen || !alert.seen
      existing.times.push(alert.created_at)
      if (alert.detail) existing.details.push(alert.detail)
      if (Date.parse(alert.created_at) > Date.parse(existing.latest)) existing.latest = alert.created_at
      if (!existing.userAgent && alert.user_agent) existing.userAgent = alert.user_agent
      continue
    }
    rows.set(key, {
      key,
      device,
      account: device ? alert.email : null,
      label,
      headline: device ? (alert.email ?? 'حساب') : alert.title,
      sub: device ? `${label} · متصفح مش متسجل قبل كده` : alert.detail,
      latest: alert.created_at,
      count: 1,
      unseen: !alert.seen,
      userAgent: alert.user_agent ?? null,
      times: [alert.created_at],
      details: alert.detail ? [alert.detail] : [],
    })
  }
  return [...rows.values()].sort((a, b) => Date.parse(b.latest) - Date.parse(a.latest))
}

const field = 'w-full rounded-xl border border-white/15 bg-white/[0.06] px-3 py-2 text-[13px] text-white/90 outline-none placeholder:text-white/30 focus:border-[#8ee035]'
const rowClass = 'flex items-center gap-2.5 border-b border-white/10 px-3.5 py-2.5 last:border-b-0'
const smallButton = 'rounded-full border border-white/15 px-2.5 py-1 text-[10.5px] text-white/70 active:scale-95'

/**
 * The security part of the platform page: what the hourly scan found, then the three
 * switches that belong to it (the delivery ceiling, the captcha, two-step sign-in).
 *
 * Everything here is the platform owner's alone; the database refuses anyone else, so
 * the panel simply shows nothing. Test accounts never reach this list any more - the
 * scan skips them - so a line here is a real account doing something real.
 */
export default function SecurityPanel() {
  const [digest, setDigest] = useState<SecurityDigest | null>(null)
  const [cap, setCap] = useState<DeliveryCap | null>(null)
  const [capDraft, setCapDraft] = useState('')
  const [captcha, setCaptcha] = useState<CaptchaState | null>(null)
  const [siteKey, setSiteKey] = useState('')
  const [secret, setSecret] = useState('')
  const [twoStep, setTwoStep] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const [digestResult, capResult, captchaResult, mfa] = await Promise.allSettled([
      securityDigest(),
      deliveryCap(),
      loadCaptchaKeys(),
      mfaStatus(),
    ])
    if (digestResult.status === 'fulfilled') setDigest(digestResult.value)
    if (capResult.status === 'fulfilled') {
      setCap(capResult.value)
      setCapDraft(String(capResult.value.per_hour))
    }
    if (captchaResult.status === 'fulfilled') {
      setCaptcha(captchaResult.value)
      setSiteKey(captchaResult.value.site_key)
    }
    if (mfa.status === 'fulfilled') setTwoStep(mfa.value.factorId ? 'on' : 'off')
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function saveCap() {
    const value = Number(capDraft)
    if (!Number.isFinite(value) || value < 0 || value > 500) {
      setNote('اكتب رقم من 0 لـ 500. صفر معناه مفتوح.')
      return
    }
    setBusy(true)
    setNote(null)
    try {
      setCap(await setDeliveryCap(Math.round(value)))
      setNote('اتحفظ')
    } catch {
      setNote('مقدرتش أحفظ، جرّب تاني')
    } finally {
      setBusy(false)
    }
  }

  async function saveCaptcha() {
    setBusy(true)
    setNote(null)
    try {
      const next = await saveCaptchaKeys(siteKey.trim(), secret.trim())
      setCaptcha(next)
      setSecret('')
      setNote(next.enabled ? 'الكابتشا شغالة دلوقتي' : 'الكابتشا مقفولة')
    } catch {
      setNote('المفاتيح مش مظبوطة، راجعها وجرّب تاني')
    } finally {
      setBusy(false)
    }
  }

  async function seen() {
    try {
      await markAlertsSeen()
      await load()
    } catch {
      setNote('مقدرتش أعلّمهم')
    }
  }

  const alerts = digest?.alerts ?? []
  const unseen = digest?.unseen ?? 0
  const rows = useMemo(() => alertRows(alerts), [alerts])
  const shown = rows.slice(0, 6)
  const hidden = rows.length - shown.length

  return (
    <div className="space-y-2.5">
      <div className={`${PANEL} !rounded-[20px] !p-0 overflow-hidden`}>
        <div className="flex items-center justify-between gap-2 border-b border-white/10 px-3.5 py-2.5">
          <p className="flex items-center gap-2 text-[12.5px] font-bold text-white">
            <ShieldAlert className="h-4 w-4 text-[#8ee035]" aria-hidden="true" />
            آخر ما لقاه الفحص
            {unseen > 0 && (
              <span className="rounded-full bg-[#ff9f1c]/20 px-1.5 py-0.5 text-[10px] font-bold text-[#ffd7a1]">{count(unseen)}</span>
            )}
          </p>
          <div className="flex items-center gap-1.5">
            {unseen > 0 && (
              <button type="button" onClick={() => void seen()} className={smallButton}>
                تم الاطلاع
              </button>
            )}
            <button type="button" onClick={() => void load()} className={smallButton}>
              تحديث
            </button>
          </div>
        </div>

        {rows.length === 0 ? (
          <p className="flex items-start gap-2 px-3.5 py-3.5 text-[12px] leading-6 text-white/60">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#8ee035]" aria-hidden="true" />
            مفيش حاجة غريبة. الفحص بيشتغل كل ساعة لوحده، وهتلاقي هنا أي محاولات دخول كتير، أو طلبات غريبة، أو حد بيجرّب يخمّن لينك سواق.
          </p>
        ) : (
          <>
            <ul>
              {shown.map((row) => (
                <li key={row.key}>
                  <details className="group border-b border-white/10 last:border-b-0">
                    <summary className={`${rowClass} cursor-pointer ${row.unseen ? 'bg-[#ff9f1c]/10' : ''}`}>
                      <span
                        className={`h-1.5 w-1.5 shrink-0 rounded-full ${row.unseen ? 'bg-[#ff9f1c]' : 'bg-white/25'}`}
                        aria-hidden="true"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline gap-1.5">
                          <span className="truncate text-[12px] font-bold text-white">{row.headline}</span>
                          {row.count > 1 && (
                            <span className="shrink-0 rounded-full bg-white/10 px-1.5 text-[10px] font-bold text-white/70">
                              {count(row.count)}
                            </span>
                          )}
                        </span>
                        <span className="mt-0.5 block truncate text-[10.5px] text-white/45">{row.sub}</span>
                      </span>
                      <span className="shrink-0 text-[10px] text-white/40">{ago(row.latest)}</span>
                      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-white/25 transition group-open:rotate-180" aria-hidden="true" />
                    </summary>
                    <div className="px-3.5 pb-3 text-[10.5px] leading-5 text-white/50">
                      {row.device && row.account && (
                        <p className="mb-1">
                          الحساب: <span dir="ltr" className="font-bold text-white/75">{row.account}</span>
                        </p>
                      )}
                      <p>
                        {row.count > 1 ? `${count(row.count)} مرة · آخرها ${ago(row.latest)}` : `مرة واحدة · ${ago(row.latest)}`}
                      </p>
                      {row.details.slice(0, 1).map((detail, index) => (
                        <p key={index} className="mt-1">{detail}</p>
                      ))}
                      {row.userAgent && (
                        <p dir="ltr" className="mt-1.5 break-all rounded-lg bg-black/25 px-2 py-1.5 text-left text-[10px] text-white/40">
                          {row.userAgent}
                        </p>
                      )}
                    </div>
                  </details>
                </li>
              ))}
            </ul>
            {hidden > 0 && (
              <p className="px-3.5 py-2 text-[10.5px] text-white/35">و{count(hidden)} غيرها من غير عرض</p>
            )}
          </>
        )}
      </div>

      <div className={`${PANEL} !rounded-[20px] !p-0 overflow-hidden`}>
        <details className="border-b border-white/10 last:border-b-0">
          <summary className={rowClass}>
            <div className="min-w-0 flex-1">
              <p className="text-[12.5px] font-bold text-white">سقف طلبات الدليفري</p>
              <p className="truncate text-[11px] text-white/45">
                {cap ? `${count(cap.per_hour)} في الساعة · آخر ساعة على المنصة ${count(cap.last_hour)} طلب` : 'جارِ التحميل'}
              </p>
            </div>
            <ChevronDown className="h-4 w-4 shrink-0 text-white/40" aria-hidden="true" />
          </summary>
          <div className="px-3.5 pb-3.5">
            <p className="text-[11px] leading-5 text-white/50">
              أقصى عدد طلبات دليفري للمحل في الساعة. لو حد حاول يغرق المحل بطلبات، الباقي بيترفض برسالة للزبون. صفر معناه مفتوح.
            </p>
            <div className="mt-2 flex items-center gap-2">
              <input
                type="number"
                min={0}
                max={500}
                dir="ltr"
                value={capDraft}
                onChange={(e) => setCapDraft(e.target.value)}
                className={`${field} w-24 text-center`}
                aria-label="أقصى عدد طلبات في الساعة"
              />
              <button
                type="button"
                onClick={() => void saveCap()}
                disabled={busy}
                className="rounded-full bg-[#8ee035] px-3 py-1.5 text-[11px] font-extrabold text-[#07170f] disabled:opacity-40"
              >
                حفظ
              </button>
            </div>
          </div>
        </details>

        <details className="border-b border-white/10 last:border-b-0">
          <summary className={rowClass}>
            <div className="min-w-0 flex-1">
              <p className="text-[12.5px] font-bold text-white">التحقق قبل الطلب (كابتشا)</p>
              <p className="truncate text-[11px] text-white/45">
                {captcha ? (captcha.enabled ? 'شغالة على طلبات الدليفري' : 'مقفولة') : 'جارِ التحميل'}
              </p>
            </div>
            <ChevronDown className="h-4 w-4 shrink-0 text-white/40" aria-hidden="true" />
          </summary>
          <div className="space-y-2 px-3.5 pb-3.5">
            <p className="text-[11px] leading-5 text-white/50">
              لما تحط مفتاحي Cloudflare Turnstile بتشتغل لوحدها، والطلب بيتقفل من غير تحقق.
            </p>
            <input
              type="text"
              dir="ltr"
              placeholder="Site key"
              value={siteKey}
              onChange={(e) => setSiteKey(e.target.value)}
              className={field}
              aria-label="Turnstile site key"
            />
            <input
              type="password"
              dir="ltr"
              placeholder={captcha?.has_secret ? 'السر محفوظ — اكتبه من جديد للتغيير' : 'Secret key'}
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              className={field}
              aria-label="Turnstile secret key"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void saveCaptcha()}
                disabled={busy}
                className="rounded-full bg-[#8ee035] px-3 py-1.5 text-[11px] font-extrabold text-[#07170f] disabled:opacity-40"
              >
                حفظ
              </button>
              {captcha?.enabled && (
                <button
                  type="button"
                  onClick={() => {
                    setSiteKey('')
                    setSecret('')
                    void saveCaptchaKeys('', '').then(setCaptcha).catch(() => setNote('مقدرتش أقفلها'))
                  }}
                  disabled={busy}
                  className="rounded-full border border-white/15 px-3 py-1.5 text-[11px] text-white/70 disabled:opacity-40"
                >
                  اقفلها
                </button>
              )}
            </div>
          </div>
        </details>

        <div className={rowClass}>
          <div className="min-w-0 flex-1">
            <p className="text-[12.5px] font-bold text-white">التحقق بخطوتين على حسابك</p>
            <p className="truncate text-[11px] text-white/45">
              {twoStep === 'on' ? 'مفعّل: الدخول بيطلب كود من تطبيق المصادقة' : twoStep === 'off' ? 'مقفول: كلمة المرور لوحدها كفاية' : 'جارِ التحميل'}
            </p>
          </div>
          <Link to="/account/security" className="shrink-0 rounded-full border border-[#8ee035]/40 px-3 py-1.5 text-[11px] font-bold text-[#8ee035]">
            {twoStep === 'on' ? 'إدارة' : 'فعّلها'}
          </Link>
        </div>
      </div>

      {note && <p className="px-1 text-[11px] text-[#ffb347]">{note}</p>}
    </div>
  )
}
