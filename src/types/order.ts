export type OrderStatus = 'new' | 'preparing' | 'ready' | 'on_the_way' | 'delivered' | 'completed' | 'cancelled'

export const ORDER_STATUS_LABELS_AR: Record<OrderStatus, string> = {
  new: 'جديد',
  preparing: 'قيد التحضير',
  ready: 'جاهز',
  on_the_way: 'في الطريق',
  delivered: 'تم التسليم',
  completed: 'مكتمل',
  cancelled: 'ملغي',
}

/** The customer-facing label in the reader's language. Staff screens keep the Arabic. */
export function orderStatusLabel(status: OrderStatus, lang: 'ar' | 'en' = 'ar'): string {
  if (lang === 'ar') return ORDER_STATUS_LABELS_AR[status]
  return { new: 'New', preparing: 'Preparing', ready: 'Ready', on_the_way: 'On the way', delivered: 'Delivered', completed: 'Completed', cancelled: 'Cancelled' }[status]
}

/** Order of statuses in the barista pipeline, used for the dashboard columns
 *  and for validating that a status only ever moves forward. */
export const ORDER_STATUS_SEQUENCE: OrderStatus[] = ['new', 'preparing', 'ready', 'completed']

/** A delivery order has two more steps than a table order: it leaves the shop and
 *  it is handed over. A table order ends when it is completed. */
export const DELIVERY_STATUS_SEQUENCE: OrderStatus[] = ['new', 'preparing', 'ready', 'on_the_way', 'delivered']

/** The steps this order walks, decided by how it left the shop. */
export function orderStatusSequence(channel?: string | null): OrderStatus[] {
  return channel === 'delivery' ? DELIVERY_STATUS_SEQUENCE : ORDER_STATUS_SEQUENCE
}

/** The next step, or null at the end of this order's own sequence. */
export function nextOrderStatus(status: OrderStatus, channel?: string | null): OrderStatus | null {
  const sequence = orderStatusSequence(channel)
  const index = sequence.indexOf(status)
  if (index < 0) return null
  return sequence[index + 1] ?? null
}

export interface OrderAddonSnapshot {
  id: string
  name: string
  price: number
}

export interface OrderItemRecord {
  id: string
  order_id: string
  product_id: string
  product_name_snapshot: string
  size: string
  quantity: number
  unit_price: number
  subtotal: number
  notes: string | null
  addons: OrderAddonSnapshot[]
  addons_total: number
}

export interface OrderRecord {
  id: string
  /** Which shop the order belongs to. Returned by the shop-scoped functions. */
  shop_id?: string
  public_token: string
  display_code: string
  status: OrderStatus
  total_amount: number
  created_at: string
  updated_at: string
  /** The table this order was placed from, when it came from a table card. */
  table_number?: number | null
  /** How the order left the shop: 'delivery', or null/'table' for dine-in. */
  channel?: string | null
  /** True once the shop has confirmed a delivery order (by calling the customer).
   *  Returned with the customer's own order so the tracking page knows whether its
   *  first step is a confirmation yet. */
  delivery_confirmed?: boolean
  /** Why an online order was cancelled at the cashier, when it was. */
  cancel_reason?: string | null
  table_session_id?: string | null
}

/** The shop's public details, as returned with a single order for the
 *  customer's order page (name shown on screen and on the printed invoice). */
export interface OrderShop {
  id: string
  name_ar: string
  name_en: string
  phone: string | null
  address: string | null
  currency_label: string | null
}

export interface OrderWithItems extends OrderRecord {
  items: OrderItemRecord[]
  shop?: OrderShop
}

/** Shape sent from the client when creating an order — the server/DB layer
 *  re-derives unit_price and subtotal from trusted data rather than trusting
 *  these values outright (see lib/orders.ts). */
export interface NewOrderItemInput {
  productId: string
  productName: string
  size: string
  quantity: number
  unitPrice: number
  notes?: string
}
