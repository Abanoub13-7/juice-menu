import type { OrderStatus } from '../types/order'

/**
 * When an order counts as money.
 *
 * A delivery order ends at «تم التسليم»: the driver is the one who confirms the order
 * reached the customer, so nothing is counted until then. A dine-in order ends at
 * «مكتمل». Everything before that, an order is still being prepared or is on its way,
 * and a report that counts it is reporting money the shop has not finished earning.
 *
 * One predicate, used by every total: the day report, the dashboard, and the platform
 * console. The database has the same rule as `public.order_is_settled`.
 */
export function isOrderSettled(order: { status: OrderStatus; channel?: string | null }): boolean {
  if (order.status === 'cancelled') return false
  if (order.channel === 'delivery') return order.status === 'delivered' || order.status === 'completed'
  return order.status === 'completed'
}

/** The opposite: placed, not cancelled, not finished yet. Its money is not counted. */
export function isOrderOpen(order: { status: OrderStatus; channel?: string | null }): boolean {
  return order.status !== 'cancelled' && !isOrderSettled(order)
}
