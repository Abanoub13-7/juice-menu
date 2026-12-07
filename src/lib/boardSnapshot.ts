import type { OrderWithItems } from '../types/order'
import type { ShopTable } from './tables'
import type { DeliveryOrderInfo } from './delivery'
import type { ShopRole } from './staff'

/**
 * The board's last good read, kept on the phone so a reload with no connection opens
 * something the person can actually look at instead of an empty page.
 *
 * Two rules hold this together:
 *  - it is one snapshot only. Saving throws the previous one away, so a phone that
 *    changes hands or switches shop never shows the other shop's orders;
 *  - it is thrown away on sign-out, and the key carries the login's id as well as the
 *    shop's, so a different account cannot read it.
 *
 * It holds what the board already had on screen: orders, their delivery details, the
 * open tables and the role. Nothing else, and nothing from the server that the board
 * did not ask for.
 */
const PREFIX = 'jm-board:'

export interface BoardSnapshot {
  at: number
  orders: OrderWithItems[]
  deliveryInfo: Record<string, DeliveryOrderInfo>
  tables: ShopTable[]
  role: ShopRole | null
  canManage: boolean
}

function keyFor(shopId: string, userId: string): string {
  return `${PREFIX}${shopId}:${userId}`
}

export function saveBoardSnapshot(
  shopId: string,
  userId: string,
  snapshot: Omit<BoardSnapshot, 'at'>,
): void {
  try {
    const key = keyFor(shopId, userId)
    for (const existing of Object.keys(window.localStorage)) {
      if (existing.startsWith(PREFIX) && existing !== key) window.localStorage.removeItem(existing)
    }
    window.localStorage.setItem(key, JSON.stringify({ ...snapshot, at: Date.now() }))
  } catch {
    /* a full phone loses the offline copy, never the board itself */
  }
}

export function loadBoardSnapshot(shopId: string, userId: string): BoardSnapshot | null {
  try {
    const raw = window.localStorage.getItem(keyFor(shopId, userId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as BoardSnapshot
    if (!parsed || typeof parsed.at !== 'number' || !Array.isArray(parsed.orders)) return null
    return {
      at: parsed.at,
      orders: parsed.orders,
      deliveryInfo: parsed.deliveryInfo && typeof parsed.deliveryInfo === 'object' ? parsed.deliveryInfo : {},
      tables: Array.isArray(parsed.tables) ? parsed.tables : [],
      role: parsed.role ?? null,
      canManage: Boolean(parsed.canManage),
    }
  } catch {
    return null
  }
}

/** Signing out of a phone that someone else may pick up leaves no orders behind. */
export function clearBoardSnapshots(): void {
  try {
    for (const key of Object.keys(window.localStorage)) {
      if (key.startsWith(PREFIX)) window.localStorage.removeItem(key)
    }
  } catch {
    /* nothing stored, nothing to clear */
  }
}
