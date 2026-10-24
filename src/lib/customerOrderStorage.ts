/** Customer-side recovery references. This is intentionally local to the device;
 * order records and their statuses remain in Supabase. */
export const CUSTOMER_ORDER_TTL_MS = 24 * 60 * 60 * 1000
const STORAGE_KEY = 'juice-menu.customer-orders.v1'
const ACTIVE_ORDER_KEY = 'juice-menu.active-customer-order.v1'

export interface StoredCustomerOrder {
  token: string
  displayCode: string
  createdAt: string
  expiresAt: number
}

function canUseStorage() {
  if (typeof window === 'undefined') return false
  try { return !!window.localStorage } catch { return false }
}

function readRaw(): StoredCustomerOrder[] {
  if (!canUseStorage()) return []
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '[]')
    if (!Array.isArray(value)) return []
    return value.filter((entry): entry is StoredCustomerOrder =>
      !!entry && typeof entry.token === 'string' &&
      typeof entry.displayCode === 'string' &&
      typeof entry.createdAt === 'string' &&
      typeof entry.expiresAt === 'number'
    )
  } catch {
    return []
  }
}

/** Prune expired/malformed entries whenever the list is accessed. */
export function getStoredCustomerOrders(now = Date.now()): StoredCustomerOrder[] {
  const valid = readRaw().filter((entry) => entry.expiresAt > now)
  if (canUseStorage()) {
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(valid)) } catch { /* Storage may be disabled/full. */ }
  }
  return valid.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

export function rememberCustomerOrder(order: { public_token: string; display_code: string; created_at: string }) {
  const createdAtMs = Date.parse(order.created_at)
  if (!order.public_token || !Number.isFinite(createdAtMs)) return
  const entry: StoredCustomerOrder = {
    token: order.public_token,
    displayCode: order.display_code,
    createdAt: order.created_at,
    expiresAt: createdAtMs + CUSTOMER_ORDER_TTL_MS,
  }
  const next = getStoredCustomerOrders().filter((item) => item.token !== entry.token)
  next.unshift(entry)
  if (canUseStorage()) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
      window.localStorage.setItem(ACTIVE_ORDER_KEY, entry.token)
    } catch { /* Order creation must not fail because storage is unavailable. */ }
  }
}

export function setActiveCustomerOrderToken(token: string) {
  if (!canUseStorage()) return
  try { window.localStorage.setItem(ACTIVE_ORDER_KEY, token) } catch { /* Best effort. */ }
}

export function getActiveCustomerOrderToken(): string | null {
  if (!canUseStorage()) return null
  try {
    const token = window.localStorage.getItem(ACTIVE_ORDER_KEY)
    return token && getStoredCustomerOrders().some((entry) => entry.token === token) ? token : getStoredCustomerOrders()[0]?.token ?? null
  } catch { return null }
}

export function forgetCustomerOrder(token: string) {
  const next = getStoredCustomerOrders().filter((entry) => entry.token !== token)
  if (canUseStorage()) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
      if (window.localStorage.getItem(ACTIVE_ORDER_KEY) === token) {
        if (next[0]) window.localStorage.setItem(ACTIVE_ORDER_KEY, next[0].token)
        else window.localStorage.removeItem(ACTIVE_ORDER_KEY)
      }
    } catch { /* Best effort cleanup. */ }
  }
}
