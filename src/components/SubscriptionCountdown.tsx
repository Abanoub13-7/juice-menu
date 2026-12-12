import { Link } from 'react-router-dom'
import { Clock3 } from 'lucide-react'
import { useShopPath } from '../context/ShopContext'
import { countdownPhrase, daysInArabic, reminderLines, useRenewal, type Renewal } from '../lib/renewal'

/**
 * How much time the shop has left, in the console header.
 *
 * It rides beside the bell on every owner and manager page, because a subscription that is
 * about to run out is not something he should have to go looking for. Quiet while there is
 * time left, amber from the last five days, red once the date has passed. It reads the same
 * dates the subscription page reads, and taps through to that page.
 */
export default function SubscriptionCountdown() {
  const p = useShopPath()
  const renewal = useRenewal()
  if (renewal.state === 'none' || renewal.days === null) return null

  const label = chipLabel(renewal)
  const tone =
    renewal.state === 'expired'
      ? 'border-[#ff6b6b]/45 bg-[#ff6b6b]/[0.12] text-[#ffb4b4]'
      : renewal.state === 'warning' || renewal.state === 'today'
        ? 'border-[#ff9f1c]/45 bg-[#ff9f1c]/[0.12] text-[#ffd7a1]'
        : 'border-white/10 bg-white/[0.06] text-[#eef6ea]'

  return (
    <Link
      to={p('admin/subscription')}
      aria-label={countdownPhrase(renewal)}
      className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border px-2.5 text-[11.5px] font-bold tabular-nums transition hover:brightness-110 ${tone}`}
    >
      <Clock3 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span className="whitespace-nowrap">{label}</span>
    </Link>
  )
}

/** The header has one line to say it in, so the trial keeps one short word of its own. */
function chipLabel(renewal: Renewal): string {
  const trial = renewal.onTrial
  if (renewal.state === 'expired') return trial ? 'انتهت التجربة' : 'انتهى الاشتراك'
  if (renewal.state === 'today') return trial ? 'التجربة تنتهي اليوم' : 'ينتهي اليوم'
  const left = `متبقي ${daysInArabic(renewal.days ?? 0)}`
  return trial ? `تجربة · ${left}` : left
}

/**
 * The same countdown as a line on the subscription page, where there is room to say what
 * it means and what to do about it. It only appears once the end is inside the warning
 * window: before that the page's own plan and trial sections already say everything.
 */
export function SubscriptionCountdownBanner() {
  const renewal = useRenewal()
  if (renewal.state === 'none' || renewal.days === null) return null
  if (renewal.state === 'ok') return null

  const lines = reminderLines(renewal)
  const urgent = renewal.state !== 'warning'
  const tone = urgent
    ? 'border-[#ff6b6b]/40 bg-[#ff6b6b]/[0.08] text-[#ffb4b4]'
    : 'border-[#ff9f1c]/40 bg-[#ff9f1c]/[0.08] text-[#ffd7a1]'
  const until = renewal.until ? dateInArabic(renewal.until) : ''

  return (
    <section className={`mb-3 flex items-start gap-2 rounded-2xl border px-3 py-2.5 ${tone}`} aria-live="polite">
      <Clock3 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0">
        <p className="text-[13px] font-extrabold">{lines.title}</p>
        <p className="mt-0.5 text-[11.5px] font-bold opacity-85">
          {lines.body}
          {until ? ` · ${until}` : ''}
        </p>
      </div>
    </section>
  )
}

const dateFormatter = new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
  day: 'numeric',
  month: 'long',
  timeZone: 'Africa/Cairo',
})

/** A date as words: an all-numeric date inside an Arabic sentence reads backwards. */
function dateInArabic(value: string): string {
  const date = new Date(value.length === 10 ? `${value}T00:00:00` : value)
  return Number.isNaN(date.getTime()) ? value : dateFormatter.format(date)
}
