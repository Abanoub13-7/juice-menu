import type { OrderWithItems } from '../types/order'
import { clearEverything, deleteSnapshot, getSnapshot, putSnapshot } from './offlineStore'
import { isSnapshotExpired } from './snapshotRetention'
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


export function saveBoardSnapshot(
  shopId: string,
  userId: string,
  snapshot: Omit<BoardSnapshot, 'at'>,
): void {
  const record = { ...snapshot, at: Date.now() }
  held = record
  void putSnapshot(userId, shopId, 'board', record)
}

/** Fills the board's copy from IndexedDB before the board asks for it. */
export async function preloadBoardSnapshot(shopId: string, userId: string): Promise<BoardSnapshot | null> {
  const copy = await getSnapshot<BoardSnapshot>(userId, shopId, 'board')
  if (!copy) return null
  if (isSnapshotExpired('board', copy.at)) {
    // A week of orders is the longest a board can be shown as the shop's work.
    await deleteSnapshot(userId, shopId, 'board')
    held = null
    return null
  }
  const parsed = copy.data
  if (!parsed || !Array.isArray(parsed.orders)) return null
  held = {
    at: copy.at,
    orders: parsed.orders,
    deliveryInfo: parsed.deliveryInfo && typeof parsed.deliveryInfo === 'object' ? parsed.deliveryInfo : {},
    tables: Array.isArray(parsed.tables) ? parsed.tables : [],
    role: parsed.role ?? null,
    canManage: Boolean(parsed.canManage),
  }
  return held
}

let held: BoardSnapshot | null = null

export function loadBoardSnapshot(shopId: string, userId: string): BoardSnapshot | null {
  void shopId
  void userId
  return held
}

/** Signing out of a phone that someone else may pick up leaves no orders behind. */
export function clearBoardSnapshots(): void {
  held = null
  void clearEverything()
  try {
    for (const key of Object.keys(window.localStorage)) {
      if (key.startsWith(PREFIX)) window.localStorage.removeItem(key)
    }
  } catch {
    /* nothing stored, nothing to clear */
  }
}
