import type { OrderStatus } from '../types/order'
import { ORDER_STATUS_LABELS_AR } from '../types/order'

const STATUS_STYLES: Record<OrderStatus, string> = {
  new: 'bg-sky-400/15 text-sky-300 border-sky-400/30',
  preparing: 'bg-gold-400/15 text-gold-300 border-gold-400/30',
  ready: 'bg-emerald-400/15 text-emerald-300 border-emerald-400/30',
  completed: 'bg-cream/10 text-cream/60 border-cream/20',
}

export default function StatusBadge({ status, large }: { status: OrderStatus; large?: boolean }) {
  return (
    <span
      className={
        `inline-flex items-center rounded-full border font-bold ${STATUS_STYLES[status]} ` +
        (large ? 'px-4 py-1.5 text-base' : 'px-2.5 py-1 text-xs')
      }
    >
      {ORDER_STATUS_LABELS_AR[status]}
    </span>
  )
}
