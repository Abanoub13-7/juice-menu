import type { OrderStatus } from '../types/order'
import { orderStatusLabel } from '../types/order'

const STATUS_STYLES: Record<OrderStatus, string> = {
  new: 'bg-[#e8f2f7] text-[#32718a] border-[#c7e0ea]',
  preparing: 'bg-accent-93 text-accent-ink border-accent-80',
  ready: 'bg-brand-92bb text-brand-strong border-brand-82',
  completed: 'bg-paper-93bb text-muted border-line-85',
}

export default function StatusBadge({ status, large, lang = 'ar' }: { status: OrderStatus; large?: boolean; lang?: 'ar' | 'en' }) {
  return (
    <span
      className={
        `inline-flex items-center rounded-full border font-bold ${STATUS_STYLES[status]} ` +
        (large ? 'px-4 py-1.5 text-base' : 'px-2.5 py-1 text-xs')
      }
    >
      {orderStatusLabel(status, lang)}
    </span>
  )
}
