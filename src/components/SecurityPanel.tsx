import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, ShieldCheck } from 'lucide-react'
import { LIME, ORANGE, PANEL, count } from './console'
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

const field = 'w-full rounded-xl border border-[#e5ded1] bg-[#fbfaf6] px-3 py-2 text-[13px] text-[#20352a] outline-none placeholder:text-[#8a988c] focus:border-[#2f805e]'

/**
 * The platform page's security panel: what the hourly scan found, the ceiling on
 * delivery orders, and the captcha switch. Everything here is the platform owner's
 * alone; the database refuses anyone else, so the panel simply shows nothing.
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

  return (
    <section className={`${PANEL} pf-rise mb-4`} style={{ animationDelay: '150ms' }}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-display text-base font-bold">
          <ShieldCheck className="h-4 w-4" style={{ color: LIME }} aria-hidden="true" />
          الأمان
          {unseen > 0 && (
            <span className="rounded-full px-2 py-0.5 text-[10px] font-extrabold" style={{ background: ORANGE, color: '#20140a' }}>
              {count(unseen)} جديد
            </span>
          )}
        </h2>
        <div className="flex items-center gap-2">
          {unseen > 0 && (
            <button type="button" onClick={() => void seen()} className="rounded-full border border-white/15 px-3 py-1 text-[11px] text-[#cfe3d3] active:scale-95">
              تم الاطلاع
            </button>
          )}
          <button type="button" onClick={() => void load()} className="rounded-full border border-white/15 px-3 py-1 text-[11px] text-[#cfe3d3] active:scale-95">
            تحديث
          </button>
        </div>
      </div>

      {alerts.length === 0 ? (
        <p className="rounded-2xl border border-[#e5ded1] bg-white px-3 py-3 text-[12px] leading-6 text-[#4a5b4f]">
          مفيش حاجة غريبة حصلت. الفحص بيشتغل كل ساعة لوحده، وبيقول هنا لو حصل حاجة زي محاولات دخول كتير، أو طلبات غريبة، أو حد بيجرّب يخمّن لينك سواق.
        </p>
      ) : (
        <ul className="space-y-2">
          {alerts.slice(0, 6).map((alert) => (
            <li key={alert.id} className={`rounded-2xl border px-3 py-2.5 ${alert.seen ? 'border-[#d8e2d6] bg-white' : 'border-[#ff9f1c] bg-[#fff3e0]'}`}>
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: ORANGE }} aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-[12.5px] font-bold text-[#20352a]">{alert.title}</p>
                  <p className="mt-0.5 text-[11.5px] leading-5 text-[#4a5b4f]">{alert.detail}</p>
                  <p className="mt-1 text-[10px] text-[#687268]">{ago(alert.created_at)}</p>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border border-[#e5ded1] bg-white p-3">
          <p className="text-[12px] font-bold text-[#20352a]">سقف طلبات الدليفري</p>
          <p className="mt-1 text-[11px] leading-5 text-[#4a5b4f]">
            أقصى عدد طلبات دليفري للمحل في الساعة. لو حد حاول يغرق المحل بطلبات، الباقي بيترفض برسالة للزبون.
            آخر ساعة على المنصة: <span className="font-bold text-[#20352a]">{count(cap?.last_hour ?? 0)}</span> طلب.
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
            <button type="button" onClick={() => void saveCap()} disabled={busy} className="rounded-full px-3 py-1.5 text-[11px] font-extrabold disabled:opacity-40" style={{ background: LIME, color: '#07170f' }}>
              حفظ
            </button>
            <span className="text-[10px] text-[#687268]">0 = مفتوح</span>
          </div>
        </div>

        <div className="rounded-2xl border border-[#e5ded1] bg-white p-3">
          <p className="text-[12px] font-bold text-[#20352a]">التحقق قبل الطلب (كابتشا)</p>
          <p className="mt-1 text-[11px] leading-5 text-[#4a5b4f]">
            {captcha?.enabled
              ? 'شغالة: الزبون بيعدي تحقق سريع قبل ما يبعت طلب الدليفري.'
              : 'مقفولة. لما تحط مفتاحي Cloudflare Turnstile بتشتغل لوحدها، والطلب بيتقفل من غير تحقق.'}
          </p>
          <div className="mt-2 space-y-2">
            <input type="text" dir="ltr" placeholder="Site key" value={siteKey} onChange={(e) => setSiteKey(e.target.value)} className={field} aria-label="Turnstile site key" />
            <input type="password" dir="ltr" placeholder={captcha?.has_secret ? 'السر محفوظ — اكتبه من جديد للتغيير' : 'Secret key'} value={secret} onChange={(e) => setSecret(e.target.value)} className={field} aria-label="Turnstile secret key" />
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => void saveCaptcha()} disabled={busy} className="rounded-full px-3 py-1.5 text-[11px] font-extrabold disabled:opacity-40" style={{ background: LIME, color: '#07170f' }}>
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
                  className="rounded-full border border-white/15 px-3 py-1.5 text-[11px] text-[#cfe3d3] disabled:opacity-40"
                >
                  اقفلها
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="mt-3 flex items-center justify-between gap-3 rounded-2xl border border-[#e5ded1] bg-white px-3 py-2.5">
        <div>
          <p className="text-[12px] font-bold text-[#20352a]">التحقق بخطوتين على حسابك</p>
          <p className="mt-0.5 text-[11px] text-[#4a5b4f]">
            {twoStep === 'on' ? 'مفعّل: الدخول بيطلب كود من تطبيق المصادقة.' : 'مقفول. كلمة المرور لوحدها كفاية لحد دلوقتي.'}
          </p>
        </div>
        <Link to="/account/security" className="shrink-0 rounded-full border border-[#2f805e]/40 px-3 py-1.5 text-[11px] font-bold text-[#2f805e]">
          {twoStep === 'on' ? 'إدارة' : 'فعّلها'}
        </Link>
      </div>

      {note && <p className="mt-2 text-[11px] text-[#ffb347]">{note}</p>}
    </section>
  )
}
