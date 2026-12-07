import { useCallback, useEffect, useState } from 'react'
import { Check, Copy, Link2, ShieldOff } from 'lucide-react'
import { driverLinkState, mintDriverLink, revokeDriverLink, driverLinkUrl, type DriverLinkState } from '../lib/driverLink'

/**
 * The owner's side of the driver link, one per order card.
 *
 * A live link is shown with the copy button only while this card holds the token
 * that was just minted: the database keeps a hash, not the token, so a link cannot
 * be read back later. «لينك جديد» mints a fresh one and closes the old one, which
 * is also the way to re-send a link that was lost.
 */
export default function DriverLinkButton({ orderId, status }: { orderId: string; status: string }) {
  const [state, setState] = useState<DriverLinkState | null>(null)
  const [token, setToken] = useState<string | null>(null)
  const [expiresAt, setExpiresAt] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    try {
      const next = await driverLinkState(orderId)
      setState(next)
      if (next.active && next.expires_at) setExpiresAt(next.expires_at)
    } catch {
      setState({ active: false })
    }
  }, [orderId])

  useEffect(() => {
    void refresh()
  }, [refresh])

  // A finished order has no driver page any more.
  const live = ['new', 'preparing', 'ready', 'on_the_way'].includes(status)

  async function mint() {
    setBusy(true)
    setError(null)
    setCopied(false)
    try {
      const made = await mintDriverLink(orderId)
      setToken(made.token)
      setExpiresAt(made.expires_at)
      await refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إنشاء اللينك')
    } finally {
      setBusy(false)
    }
  }

  async function revoke() {
    setBusy(true)
    setError(null)
    try {
      await revokeDriverLink(orderId)
      setToken(null)
      await refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إلغاء اللينك')
    } finally {
      setBusy(false)
    }
  }

  async function copy() {
    if (!token) return
    try {
      await navigator.clipboard.writeText(driverLinkUrl(token))
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setError('انسخ اللينك من تحت')
    }
  }

  if (!live) return null

  // The link now has a 24 hour net, so the end is often tomorrow: saying only the time
  // would read as tonight. The day is added whenever the end is not today.
  const endsAt = expiresAt ? new Date(expiresAt) : null
  const ends = endsAt
    ? endsAt.toDateString() === new Date().toDateString()
      ? endsAt.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })
      : endsAt.toLocaleString('ar-EG', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' })
    : null

  return (
    <div className="mt-2 rounded-2xl border border-white/10 bg-white/[0.03] p-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[12px] font-bold text-white/70">
          <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
          لينك السواق
        </span>
        {state?.active ? (
          <span className="text-[11px] text-white/45">{ends ? `ينتهي ${ends}` : 'شغال'}</span>
        ) : (
          <span className="text-[11px] text-white/45">مفيش لينك</span>
        )}
      </div>

      {token && (
        <div className="mt-2 flex items-center gap-2">
          <input
            readOnly
            value={driverLinkUrl(token)}
            onFocus={(event) => event.currentTarget.select()}
            className="min-w-0 flex-1 rounded-lg border border-white/15 bg-white/[0.06] px-2 py-1.5 text-[16px] md:text-[11px] text-white/80"
            dir="ltr"
          />
          <button
            type="button"
            onClick={() => void copy()}
            className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg bg-[#8ee035] px-2.5 text-[12px] font-bold text-[#07170f]"
          >
            {copied ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
            {copied ? 'اتنسخ' : 'انسخ'}
          </button>
        </div>
      )}

      <div className="mt-2 flex items-center gap-2">
        <button
          type="button"
          onClick={() => void mint()}
          disabled={busy}
          className="inline-flex min-h-9 flex-1 items-center justify-center gap-1 rounded-lg border border-[#8ee035]/40 bg-[#8ee035]/15 text-[12px] font-bold text-[#c8f08a] disabled:opacity-50"
        >
          {state?.active ? 'لينك جديد' : 'اعمل لينك للسواق'}
        </button>
        {state?.active && (
          <button
            type="button"
            onClick={() => void revoke()}
            disabled={busy}
            className="inline-flex min-h-9 shrink-0 items-center justify-center gap-1 rounded-lg border border-[#ff6b6b]/40 bg-[#ff6b6b]/10 px-2.5 text-[12px] font-bold text-[#ffb4b4] disabled:opacity-50"
          >
            <ShieldOff className="h-3.5 w-3.5" aria-hidden="true" />
            إلغاء
          </button>
        )}
      </div>

      {state?.active && !token && (
        <p className="mt-1.5 text-[11px] leading-5 text-white/45">
          اللينك الشغال اتولّد قبل كده، والتوكن مش محفوظ عندنا. اعمل لينك جديد لو محتاج تبعتُه تاني، والقديم هيتقفل.
        </p>
      )}
      {error && <p className="mt-1.5 text-[11px] font-bold text-[#ffb4b4]">{error}</p>}
    </div>
  )
}
