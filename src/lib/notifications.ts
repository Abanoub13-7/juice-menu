import { supabase } from './supabase'
import { getActiveShopId } from './shop'
import { RENEWAL_WARNING_DAYS } from './renewal'

/**
 * The owner's notifications, as the database derives them.
 *
 * Nothing here decides what is worth telling him: the server reads the orders, the
 * renewal requests and the plan dates, and returns the list. This file only carries it
 * across. The list has no history of its own - an item disappears when the thing that
 * caused it is handled - so the only state kept is which items he has read.
 */

export type OwnerNotificationKind =
  | 'order'
  | 'cancel'
  | 'payment_pending'
  | 'payment_confirmed'
  | 'payment_rejected'
  | 'plan'
  | 'trial'

export type OwnerNotification = {
  /** Stable across reads: the row that caused it, so read state survives a reload. */
  key: string
  kind: OwnerNotificationKind
  happened_at: string
  /** A console path without the shop prefix, e.g. 'admin/orders'. */
  href: string
  payload: Record<string, unknown>
  /** The database sends `is_read`; `read` is the shape the page uses. */
  read: boolean
  is_read?: boolean
}

export type OwnerNotificationFeed = { items: OwnerNotification[]; unread: number }

export class NotificationError extends Error {
  userMessage: string
  constructor(userMessage: string, technicalMessage?: string) {
    super(technicalMessage ?? userMessage)
    this.userMessage = userMessage
  }
}

function requireClient() {
  if (!supabase) {
    throw new NotificationError('الإشعارات غير متاحة على هذا الجهاز حاليًا', 'Supabase is not configured')
  }
  return supabase
}

/** Everything the owner has to look at, newest first, plus how many he has not read. */
export async function listOwnerNotifications(): Promise<OwnerNotificationFeed> {
  const client = requireClient()
  const { data, error } = await client.rpc('owner_notifications', { p_shop_id: getActiveShopId(), p_warn_days: RENEWAL_WARNING_DAYS })
  if (error) throw new NotificationError('تعذر تحميل الإشعارات', error.message)
  const feed = (data ?? { items: [], unread: 0 }) as OwnerNotificationFeed
  const items = (Array.isArray(feed.items) ? feed.items : []).map((item) => ({
    ...item,
    read: Boolean(item.is_read ?? item.read),
  }))
  return { items, unread: Number(feed.unread) || 0 }
}

/** The bell's number. Small and cheap, so the header can ask for it on every page. */
export async function ownerNotificationBadge(): Promise<number> {
  const client = requireClient()
  const { data, error } = await client.rpc('owner_notification_badge', { p_shop_id: getActiveShopId(), p_warn_days: RENEWAL_WARNING_DAYS })
  if (error) throw new NotificationError('تعذر تحميل عدد الإشعارات', error.message)
  return Number(data) || 0
}

export async function markOwnerNotificationsRead(keys: string[]): Promise<void> {
  if (!keys.length) return
  const client = requireClient()
  const { error } = await client.rpc('owner_notifications_mark_read', {
    p_shop_id: getActiveShopId(),
    p_keys: keys,
  })
  if (error) throw new NotificationError('تعذر تعليم الإشعار كمقروء', error.message)
}

export async function markAllOwnerNotificationsRead(): Promise<void> {
  const client = requireClient()
  const { error } = await client.rpc('owner_notifications_mark_all_read', { p_shop_id: getActiveShopId() })
  if (error) throw new NotificationError('تعذر تعليم الإشعارات كمقروءة', error.message)
}
