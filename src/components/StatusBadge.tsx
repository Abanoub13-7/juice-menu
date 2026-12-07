import type { OrderStatus } from '../types/order'
import { orderStatusLabel } from '../types/order'

const STATUS_STYLES: Record<OrderStatus, string> = {
  new: 'bg-[#e8f2f7] text-[#32718a] border-[#c7e0ea]',
  preparing: 'bg-accent-93 text-accent-ink border-accent-80',
  ready: 'bg-brand-92bb text-brand-strong border-brand-82',
  completed: 'bg-paper-93bb text-muted border-line-85',
  // A delivery order on the road is money moving, so it reads in the console's orange.
  on_the_way: 'bg-[#ff9f1c]/15 text-[#a86028] border-[#ff9f1c]/30',
  delivered: 'bg-brand-92bb text-brand-strong border-brand-82',
  cancelled: 'bg-[#c5683e]/10 text-[#c5683e] border-[#c5683e]/25',
}

export default function StatusBadge({ status, large, lang = 'ar', label, tone }: { status: OrderStatus; large?: boolean; lang?: 'ar' | 'en'; label?: string; tone?: 'pending' }) {
  // 'pending' is the money-or-waiting orange, used where the status word itself would
  // read as further along than it is (an online order not yet confirmed, for one).
  const style = tone === 'pending' ? STATUS_STYLES.on_the_way : STATUS_STYLES[status]
  return (
    <span
      className={
        `inline-flex items-center rounded-full border font-bold ${style} ` +
        (large ? 'px-4 py-1.5 text-base' : 'px-2.5 py-1 text-xs')
      }
    >
      {label ?? orderStatusLabel(status, lang)}
    </span>
  )
}
