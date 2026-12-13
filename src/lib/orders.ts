import { supabase } from './supabase'
import type { CartLine } from '../types/cart'
import type { OrderStatus, OrderWithItems } from '../types/order'
import { nextOrderStatus } from '../types/order'
import { getActiveShopId } from './shop'

export class OrderError extends Error {
  /** Arabic message safe to show directly to a customer. */
  userMessage: string
  /** Set when the refusal has its own line in the interface, so the page shows
   *  it in the reader's language instead of this Arabic fallback. */
  code?: 'table-closed' | 'table-required' | 'captcha_failed' | 'locked' | 'table-expired'
  constructor(
    userMessage: string,
    technicalMessage?: string,
    code?: 'table-closed' | 'table-required' | 'captcha_failed' | 'locked' | 'table-expired',
  ) {
    super(technicalMessage ?? userMessage)
    this.userMessage = userMessage
    this.code = code
  }
}

function requireClient() {
  if (!supabase) {
    throw new OrderError(
      'الطلبات غير مفعّلة على هذا الجهاز حاليًا، برجاء المحاولة لاحقًا',
      'Supabase is not configured (missing VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY)',
    )
  }
  return supabase
}

/** Generates a short, non-sequential, human-readable public order code, e.g. "CD-8F42K".
 *  This is display-only — the actual access token is a separate random UUID
 *  (see `createOrder`) so guessing this code doesn't expose anyone else's order. */
export interface CreatedOrder {
  id: string
  public_token: string
  display_code: string
  total_amount: number
  created_at: string
}

/** The database's own refusal, said in a way the page can act on. */
function refusal(technical?: string): OrderError {
  // The guest's hour on that table ran out while he was sitting there. The visit is over,
  // and the next scan of the card starts a new one: say that, and put the scan in front of
  // him, instead of a generic «try again» that cannot work.
  if (technical?.includes('Table session expired')) {
    return new OrderError('جلسة الطاولة خلصت بعد ساعة. امسح كود الطاولة تاني عشان تطلب.', technical, 'table-expired')
  }
  if (technical?.includes('Table session is closed')) {
    return new OrderError('الطاولة اتقفلت، كلّم الكاشير من فضلك', technical, 'table-closed')
  }
  if (technical?.includes('Table is required')) {
    return new OrderError('الطلب من داخل المحل بس، امسح كود الطاولة', technical, 'table-required')
  }
  return new OrderError('تعذر إرسال الطلب، برجاء المحاولة مرة أخرى', technical)
}

/**
 * Places the order.
 *
 * `tableSessionId` is the visit the guest opened by scanning their table's card.
 * Dine-in only: the database refuses an order with no open session, so the plain
 * menu link browses and builds a cart but cannot submit.
 */
export async function createOrder(cartLines: CartLine[], tableSessionId: string | null): Promise<CreatedOrder> {
  const client = requireClient()

  if (cartLines.length === 0) {
    throw new OrderError('السلة فارغة، أضف منتجًا قبل إرسال الطلب')
  }
  if (!tableSessionId) {
    throw refusal('Table is required to place an order')
  }

  const items = cartLines.map((line) => ({
    product_id: line.productId,
    size: line.sizeLabel,
    quantity: line.quantity,
    notes: line.notes,
    addon_ids: line.addons.map((addon) => addon.id),
  }))
  const { data, error } = await client.rpc('create_order', {
    p_items: items,
    p_shop_id: getActiveShopId(),
    p_table_session: tableSessionId,
  })
  if (error || !data) {
    throw refusal(error?.message)
  }
  return data as CreatedOrder
}

/**
 * Customers (anon key) never get a direct SELECT policy on `orders` /
 * `order_items` — only the barista's authenticated session does (see
 * supabase/schema.sql). Instead, a customer fetches their order through the
 * `get_order_by_token` SQL function: a SECURITY DEFINER RPC that only ever
 * returns the one order matching the token supplied. Knowledge of the
 * (random, unguessable) token is the access control here, same model as a
 * checkout/share link.
 */
export async function getOrderByToken(token: string): Promise<OrderWithItems | null> {
  const client = requireClient()

  const { data, error } = await client.rpc('get_order_by_token', { p_token: token })
  if (error) throw new OrderError('تعذر تحميل بيانات الطلب', error.message)
  if (!data) return null

  return data as OrderWithItems
}

/**
 * Polls for order updates rather than subscribing to Realtime: the anon
 * role has no table-level SELECT on `orders`, so a `postgres_changes`
 * subscription has nothing to authorize against. Polling every few seconds
 * is the "robust fallback" the customer order page uses instead of faking
 * realtime it can't actually have under this RLS model.
 */
export function subscribeToOrder(token: string, onChange: (order: OrderWithItems) => void) {
  let cancelled = false
  const interval = window.setInterval(async () => {
    try {
      const fresh = await getOrderByToken(token)
      if (fresh && !cancelled) onChange(fresh)
    } catch {
      // Transient network hiccups shouldn't stop future polls.
    }
  }, 4000)

  return () => {
    cancelled = true
    window.clearInterval(interval)
  }
}

/** Fetches the most recent orders (all statuses) for this shop, newest first — the barista dashboard's main feed.
 *  Requires a signed-in session that is a member of the shop: `list_orders_shop`
 *  checks `shop_members` server-side, so a logged-out visitor gets an error
 *  instead of someone else's orders. The browser never reads the tables directly.
 *
 *  `finalSince` keeps yesterday's finished work off the board: when it is given, an
 *  order that is already completed or delivered comes back only if it was created at
 *  or after it. The board passes the start of the current trading day; a caller that
 *  omits it gets every order, which is what the cashier's queue wants. */
export async function listOrders(limit = 100, finalSince?: string | null): Promise<OrderWithItems[]> {
  const client = requireClient()
  const { data, error } = await client.rpc('list_orders_shop', {
    p_shop_id: getActiveShopId(),
    p_limit: limit,
    p_final_since: finalSince ?? null,
  })

  if (error) throw new OrderError('تعذر تحميل الطلبات', error.message)
  return (data ?? []) as OrderWithItems[]
}

/** Keeps the board live.
 *
 * The push is the fast path: the worker posts a message the instant an order lands,
 * and that refreshes the list immediately, which is what raises the alert card.
 * Underneath it a poll runs, so a phone with no push (permission refused, or a
 * subscription the push service dropped) still sees the order within a couple of
 * seconds instead of never. Realtime `postgres_changes` is still not used: it needs
 * direct table SELECT, and the browser does not have it. */
export function subscribeToOrderFeed(onChange: () => void) {
  const onMessage = (event: MessageEvent) => {
    const data = event.data as { type?: string } | null
    if (data?.type === 'order-alert') onChange()
  }
  const listens = typeof navigator !== 'undefined' && 'serviceWorker' in navigator
  if (listens) navigator.serviceWorker.addEventListener('message', onMessage)
  const poll = window.setInterval(onChange, 2500)

  return () => {
    window.clearInterval(poll)
    if (listens) navigator.serviceWorker.removeEventListener('message', onMessage)
  }
}

/** Moves an order forward one step in the pipeline. Refuses to move backward or skip. */
export async function advanceOrderStatus(orderId: string, currentStatus: OrderStatus, channel?: string | null) {
  const client = requireClient()
  // A delivery order ends at «تم التسليم»; a table order at «مكتمل».
  const next = nextOrderStatus(currentStatus, channel)
  if (!next) return

  // The status the card was drawn with travels with the move: if the order changed on
  // another screen in the meantime, the database refuses instead of applying a step the
  // person did not intend.
  const { error } = await client.rpc('advance_order_status', {
    p_order_id: orderId,
    p_new_status: next,
    p_expected_status: currentStatus,
  })

  if (error) {
    if (error.message.includes('changed on another screen')) {
      throw new OrderError('الطلب اتغير على شاشة تانية. اللوحة هتتحدث دلوقتي — راجع الطلب قبل ما تحركه.', error.message)
    }
    throw new OrderError('تعذر تحديث حالة الطلب', error.message)
  }
}

/**
 * Cancelling an order the shop has already accepted.
 *
 * The reason is required and stored, the order row and its invoice stay, and a wallet
 * order records the refund the shop owes in the same call - the platform cannot move a
 * Vodafone Cash transfer itself, so the money is never quietly kept.
 */
export async function cancelLiveOrder(orderId: string, reason: string): Promise<{ refund_due: boolean; refund_amount: number }> {
  const client = requireClient()
  const { data, error } = await client.rpc('cancel_live_order', { p_order_id: orderId, p_reason: reason })
  if (error || !data) throw new OrderError('تعذر إلغاء الطلب', error?.message)
  const row = data as { refund_due?: boolean; refund_amount?: number }
  return { refund_due: Boolean(row.refund_due), refund_amount: Number(row.refund_amount ?? 0) }
}

/** Which cancelled orders still owe a transfer back to the guest. */
export async function listOrderRefunds(orderIds: string[]): Promise<Record<string, { amount: number; refunded: boolean }>> {
  if (!supabase || orderIds.length === 0) return {}
  const { data, error } = await supabase.rpc('list_order_refunds', { p_order_ids: orderIds.slice(0, 200) })
  if (error || !data) return {}
  const out: Record<string, { amount: number; refunded: boolean }> = {}
  for (const row of data as { order_id: string; amount: number; refunded_at: string | null }[]) {
    out[row.order_id] = { amount: Number(row.amount), refunded: Boolean(row.refunded_at) }
  }
  return out
}

export async function markOrderRefunded(orderId: string): Promise<void> {
  const client = requireClient()
  const { error } = await client.rpc('mark_order_refunded', { p_order_id: orderId })
  if (error) throw new OrderError('تعذر تسجيل الاسترداد', error.message)
}

/**
 * The cashier's decision on an online order, before the kitchen sees it.
 *
 * «تأكيد» sends it into the normal flow at its first kitchen step; «إلغاء» closes
 * it with the reason it was cancelled for. The database refuses both unless the
 * caller owns or manages this shop, and only while the order is still waiting.
 */
export async function reviewOrder(orderId: string, approve: boolean, reason?: string) {
  const { error } = await requireClient().rpc('review_order', {
    p_order_id: orderId,
    p_approve: approve,
    p_reason: approve ? null : (reason ?? null),
  })
  if (error) {
    // The two refusals the database can hand back in words the person can act on. Any
    // other failure keeps the friendly label: the server's own text is for the console,
    // not for the shop owner's screen.
    const technical = error.message ?? ''
    const known = /not waiting for review/i.test(technical)
      ? 'الطلب مش مستني مراجعة دلوقتي — يمكن اتأكد أو اتلغى من جهاز تاني، واللي على الشاشة بقى قديم'
      : /not allowed for this shop/i.test(technical)
        ? 'الطلب ده مش تبع المحل اللي إنت داخل عليه'
        : null
    throw new OrderError(known ?? (approve ? 'تعذر تأكيد الطلب' : 'تعذر إلغاء الطلب'), technical)
  }
}

/** Delete one order by id. Platform admin only; the database enforces it. */
export async function deleteOrder(orderId: string): Promise<string> {
  const { data, error } = await requireClient().rpc('admin_delete_order', { p_order_id: orderId })
  if (error) throw new OrderError('تعذر حذف الطلب', error.message)
  return String(data ?? '')
}

/** The archive keeps this many months of completed orders before the cleanup offers to
 *  delete them. One number: the button's text, the confirm dialog and the database
 *  call all read it, so they cannot disagree about the window. */
export const ARCHIVE_RETENTION_MONTHS = 3

/** One page of «كل الطلبات». */
export const ARCHIVE_PAGE_SIZE = 50

export interface ArchiveOrderRow {
  id: string
  display_code: string
  created_at: string
  channel: string | null
  table_number: number | null
  customer_name: string | null
  customer_phone: string | null
  total_amount: number
  status: OrderStatus
  /** The staff member who last moved the order, or the driver link when the delivery
   *  was the one that moved it. Null for orders older than the audit table. */
  handled_by: string | null
}

export interface ArchiveQuery {
  /** ISO instants, already resolved to trading-day boundaries by the caller. */
  from?: string | null
  to?: string | null
  /** One exact status, or 'settled' for the finished set: a delivery order that was
   *  delivered, or a dine-in order that was completed. */
  status?: OrderStatus | 'settled' | null
  channel?: string | null
  search?: string | null
}

/** Read-only: one page of the shop's orders, newest first, with the total behind the
 *  current filter. `list_orders_archive` checks the membership server-side. */
export async function listOrderArchive(
  query: ArchiveQuery,
  offset = 0,
  limit = ARCHIVE_PAGE_SIZE,
): Promise<{ total: number; rows: ArchiveOrderRow[] }> {
  const client = requireClient()
  const search = query.search?.trim()
  const { data, error } = await client.rpc('list_orders_archive', {
    p_shop_id: getActiveShopId(),
    p_from: query.from ?? null,
    p_to: query.to ?? null,
    p_status: query.status ?? null,
    p_channel: query.channel ?? null,
    p_search: search ? search : null,
    p_limit: limit,
    p_offset: offset,
  })
  if (error) throw new OrderError('تعذر تحميل الطلبات', error.message)
  const payload = (data ?? {}) as { total?: number; rows?: ArchiveOrderRow[] }
  return { total: Number(payload.total ?? 0), rows: payload.rows ?? [] }
}

/** Deletes exactly the orders the caller names, and answers how many went.
 *
 *  The names are the ids the cleanup file carried, so a row that was not in that file
 *  cannot be removed: the database matches on the id list and nothing else. It still
 *  re-checks every row itself (this shop, completed, older than the window), so a
 *  forged id for a live order deletes nothing. Only the shop's owner or the platform
 *  admin: the database refuses everyone else. These rows are the shop's revenue
 *  history, so the CSV exported just before this call is the record that outlives
 *  them. */
export async function deleteCompletedOrdersByIds(ids: string[], months = ARCHIVE_RETENTION_MONTHS): Promise<number> {
  if (ids.length === 0) return 0
  const { data, error } = await requireClient().rpc('delete_completed_orders_by_id', {
    p_shop_id: getActiveShopId(),
    p_ids: ids,
    p_months: months,
  })
  if (error) throw new OrderError('تعذر حذف الطلبات القديمة', error.message)
  return Number(data ?? 0)
}
