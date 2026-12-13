import { Link } from 'react-router-dom'
import { ChevronLeft } from 'lucide-react'
import { healthIssues, subscriptionLine, type BoardShop } from '../lib/platformBoard'
import { count } from './console'

/**
 * One row per shop: who it is, where its subscription stands, and whether anything on it
 * needs a look. The same rows serve the overview and the shops screen, so a shop reads the
 * same wherever the platform owner meets it.
 *
 * Colour here carries meaning only: lime is a shop that is working, gold is something to
 * look at, red is a shop that cannot work. Nothing is coloured for decoration.
 */
export default function PlatformShopRows({ shops }: { shops: BoardShop[] }) {
  if (shops.length === 0) {
    return <p className="px-1 py-2 text-[12px] leading-6 text-white/45">لسه مفيش محلات على المنصة.</p>
  }
  return (
    <div className="overflow-hidden rounded-2xl border border-white/10 bg-white/[0.045]">
      {shops.map((shop) => {
        const sub = subscriptionLine(shop)
        const issues = healthIssues(shop)
        // Red is one thing only: this shop cannot work - it is closed, or its subscription
        // is suspended. A note about something to look at is gold; a shop that is open and
        // paid up is lime even when it has a note against it.
        const cannotWork = !shop.is_active || shop.subscription_status === 'suspended'
        const look = issues.length > 0 || sub.tone === 'orange' || sub.tone === 'red'
        const dot = cannotWork ? 'bg-[#ff6b6b]' : look ? 'bg-[#ff9f1c]' : 'bg-[#8ee035]'
        return (
          <Link
            key={shop.id}
            to={`/platform/shop/${shop.id}`}
            className="flex min-h-16 items-center gap-3 border-b border-white/10 px-3.5 py-3 last:border-b-0 active:bg-white/[0.06]"
          >
            <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${dot}`} aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2">
                <span className="truncate text-[13.5px] font-bold text-white">{shop.name_ar}</span>
                {!shop.is_active && <span className="shrink-0 rounded-full border border-white/15 px-1.5 py-0.5 text-[10px] font-bold text-white/50">مقفول</span>}
              </span>
              <span className="mt-0.5 block truncate text-[11px] text-white/45">
                {sub.text}
                {issues.length > 0 ? ` · ${count(issues.length)} ملاحظة` : ''}
                {shop.tables > 0 ? ` · ${count(shop.tables)} طاولة` : ''}
              </span>
            </span>
            <ChevronLeft className="h-4 w-4 shrink-0 text-white/35" aria-hidden="true" />
          </Link>
        )
      })}
    </div>
  )
}
