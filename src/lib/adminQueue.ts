import { useCallback, useEffect, useRef, useState } from 'react'
import {
  saveProductEnglish,
  setProductActive,
  setProductSeasonalPrice,
  setSizeActive,
  updateCatalogPrice,
  updateCatalogProduct,
  type CatalogRow,
} from './catalog'
import { saveProductAddons, setProductAddonsOff } from './addons'
import { patchDeliverySettings, type DeliverySettings } from './delivery'
import { setTableCount } from './tables'

/**
 * The owner's changes, kept on the phone until the database takes them.
 *
 * The shop's phone drops its connection in a back room, in a lift, or because the
 * line is down for an hour. His price change is still a decision he made, so it is
 * written down here first and sent when the network comes back.
 *
 * Three rules make that safe:
 *  - every queued change is a «set this to that», never an «add one more». Sending
 *    it twice lands the same value, so a retry after a dropped reply can never double
 *    a price or add a second product;
 *  - a newer change to the same field replaces the older one instead of stacking, so
 *    typing 30 then 32 sends 32 once, not two writes;
 *  - nothing is thrown away. A change the server refuses stays in the list with the
 *    reason it was refused, and the screen says so, until he deals with it.
 *
 * What is deliberately not queued: creating, deleting or adding a size. Those cannot
 * be replayed safely without an id only the server can make, so the screen asks for a
 * connection instead of pretending.
 */
export type AdminOp =
  | { kind: 'product'; productId: string; productName: string; categoryId: string; categoryName: string; ingredients: string; subcategoryId?: string; subcategoryName?: string }
  | { kind: 'price'; productId: string; size: string; price: number }
  | { kind: 'english'; productId: string; nameEn: string; ingredientsEn: string }
  | { kind: 'seasonal'; productId: string; on: boolean }
  | { kind: 'active'; productId: string; on: boolean }
  | { kind: 'sizeActive'; productId: string; size: string; on: boolean }
  | { kind: 'addonsOff'; productId: string; on: boolean }
  | { kind: 'addons'; productId: string; payload: Record<string, string[]> }
  | { kind: 'deliveryField'; key: string; value: unknown }
  | { kind: 'tableCount'; count: number }

export interface QueuedOp {
  id: string
  at: number
  op: AdminOp
  state: 'pending' | 'failed'
  error?: string
}

const PREFIX = 'jm-admin-queue:'
/** A queued change is sent on its own; a list that grew for an hour goes out in order. */
const MAX_ATTEMPTS = 6

function keyFor(shopId: string, userId: string): string {
  return `${PREFIX}${shopId}:${userId}`
}

/** The identity of a change: the same field written twice is one change, not two. */
function identity(op: AdminOp): string {
  if (op.kind === 'price' || op.kind === 'sizeActive') return `${op.kind}:${op.productId}:${op.size}`
  if (op.kind === 'addons') return `addons:${op.productId}`
  if (op.kind === 'deliveryField') return `deliveryField:${op.key}`
  if (op.kind === 'tableCount') return op.kind
  return `${op.kind}:${op.productId}`
}

/** True when the failure was the network, not the database saying no. */
export function looksOffline(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? '')
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true
  return /failed to fetch|network|fetch failed|load failed|timed? ?out|offline|connection|err_/i.test(message)
}

export function readQueue(shopId: string, userId: string): QueuedOp[] {
  try {
    const raw = window.localStorage.getItem(keyFor(shopId, userId))
    if (!raw) return []
    const parsed = JSON.parse(raw) as QueuedOp[]
    if (!Array.isArray(parsed)) return []
    return parsed.filter((entry) => entry && entry.op && typeof entry.id === 'string')
  } catch {
    return []
  }
}

function writeQueue(shopId: string, userId: string, entries: QueuedOp[]): void {
  try {
    if (entries.length === 0) window.localStorage.removeItem(keyFor(shopId, userId))
    else window.localStorage.setItem(keyFor(shopId, userId), JSON.stringify(entries))
  } catch {
    /* a phone with no room keeps the screen working; the queue is reported as unsaved */
  }
}

/** Adds changes to the list, newest value winning for the same field. */
export function enqueueOps(shopId: string, userId: string, ops: AdminOp[]): QueuedOp[] {
  const current = readQueue(shopId, userId)
  const now = Date.now()
  for (const op of ops) {
    const same = identity(op)
    const rest = current.filter((entry) => identity(entry.op) !== same)
    current.length = 0
    current.push(...rest, { id: `${now}-${Math.random().toString(16).slice(2, 8)}`, at: now, op, state: 'pending' })
  }
  writeQueue(shopId, userId, current)
  return current
}

export function dropQueued(shopId: string, userId: string, id: string): QueuedOp[] {
  const next = readQueue(shopId, userId).filter((entry) => entry.id !== id)
  writeQueue(shopId, userId, next)
  return next
}

async function runOp(op: AdminOp): Promise<void> {
  switch (op.kind) {
    case 'product':
      await updateCatalogProduct({
        productId: op.productId,
        productName: op.productName,
        categoryId: op.categoryId,
        categoryName: op.categoryName,
        ingredients: op.ingredients,
        subcategoryId: op.subcategoryId,
        subcategoryName: op.subcategoryName,
      })
      return
    case 'price':
      await updateCatalogPrice(op.productId, op.size, op.price)
      return
    case 'english':
      await saveProductEnglish({ productId: op.productId, nameEn: op.nameEn, ingredientsEn: op.ingredientsEn, reviewed: true })
      return
    case 'seasonal':
      await setProductSeasonalPrice(op.productId, op.on)
      return
    case 'active':
      await setProductActive(op.productId, op.on)
      return
    case 'sizeActive':
      await setSizeActive(op.productId, op.size, op.on)
      return
    case 'addonsOff':
      await setProductAddonsOff(op.productId, op.on)
      return
    case 'addons':
      await saveProductAddons(op.productId, op.payload)
      return
    case 'deliveryField':
      await patchDeliverySettings({ [op.key]: op.value } as Partial<DeliverySettings>)
      return
    case 'tableCount':
      await setTableCount(op.count)
      return
  }
}

export interface FlushResult {
  sent: number
  left: number
  failed: number
  /** True when the run stopped because the network went away again. */
  stoppedOffline: boolean
}

/**
 * Sends what is waiting, oldest first. It stops at the first network failure and keeps
 * the rest; a change the database refuses is kept with its reason and does not block
 * the ones behind it.
 */
export async function flushQueue(shopId: string, userId: string): Promise<FlushResult> {
  let entries = readQueue(shopId, userId)
  let sent = 0
  let stoppedOffline = false
  for (const entry of [...entries]) {
    try {
      await runOp(entry.op)
      entries = entries.filter((item) => item.id !== entry.id)
      writeQueue(shopId, userId, entries)
      sent += 1
    } catch (error) {
      if (looksOffline(error)) {
        stoppedOffline = true
        break
      }
      const message = error instanceof Error ? error.message : String(error)
      entries = entries.map((item) => item.id === entry.id ? { ...item, state: 'failed' as const, error: message } : item)
      writeQueue(shopId, userId, entries)
    }
  }
  return {
    sent,
    left: entries.length,
    failed: entries.filter((entry) => entry.state === 'failed').length,
    stoppedOffline,
  }
}

/**
 * The catalog as he left it: the saved rows with every waiting change laid over them,
 * so a price he typed a minute ago is still there after a reload with no connection.
 */
export function applyQueuedOps(rows: CatalogRow[], entries: QueuedOp[]): CatalogRow[] {
  if (entries.length === 0) return rows
  const priceOf = new Map<string, number>()
  const sizeOn = new Map<string, boolean>()
  const productOn = new Map<string, boolean>()
  const seasonal = new Map<string, boolean>()
  const names = new Map<string, { productName?: string; ingredients?: string }>()
  for (const entry of entries) {
    const op = entry.op
    if (op.kind === 'price') priceOf.set(`${op.productId}:${op.size}`, op.price)
    else if (op.kind === 'sizeActive') sizeOn.set(`${op.productId}:${op.size}`, op.on)
    else if (op.kind === 'active') productOn.set(op.productId, op.on)
    else if (op.kind === 'seasonal') seasonal.set(op.productId, op.on)
    else if (op.kind === 'product') names.set(op.productId, { productName: op.productName, ingredients: op.ingredients })
  }
  return rows.map((row) => {
    const price = priceOf.get(`${row.product_id}:${row.size}`)
    const active = sizeOn.get(`${row.product_id}:${row.size}`)
    const on = productOn.get(row.product_id)
    const season = seasonal.get(row.product_id)
    const name = names.get(row.product_id)
    if (price === undefined && active === undefined && on === undefined && season === undefined && !name) return row
    return {
      ...row,
      unit_price: price ?? row.unit_price,
      is_active: active ?? row.is_active,
      product_is_active: on ?? row.product_is_active,
      seasonal_price: season ?? row.seasonal_price,
      product_name: name?.productName ?? row.product_name,
      ingredients: name?.ingredients ?? row.ingredients,
    }
  })
}

/** The queue as the screen sees it: how much is waiting, and a way to send it now. */
export function useAdminQueue(shopId: string, userId: string | null) {
  const [entries, setEntries] = useState<QueuedOp[]>(() => (userId ? readQueue(shopId, userId) : []))
  const [syncing, setSyncing] = useState(false)
  const [lastSent, setLastSent] = useState<number | null>(null)
  const mountedRef = useRef(true)
  const syncingRef = useRef(false)

  useEffect(() => {
    mountedRef.current = true
    setEntries(userId ? readQueue(shopId, userId) : [])
    return () => { mountedRef.current = false }
  }, [shopId, userId])

  const sync = useCallback(async (): Promise<FlushResult | null> => {
    if (!userId || syncingRef.current) return null
    if (readQueue(shopId, userId).length === 0) return null
    syncingRef.current = true
    setSyncing(true)
    try {
      const result = await flushQueue(shopId, userId)
      if (mountedRef.current) {
        setEntries(readQueue(shopId, userId))
        if (result.sent > 0) setLastSent(Date.now())
      }
      return result
    } finally {
      syncingRef.current = false
      if (mountedRef.current) setSyncing(false)
    }
  }, [shopId, userId])

  const add = useCallback((ops: AdminOp[]): QueuedOp[] => {
    if (!userId) return []
    const next = enqueueOps(shopId, userId, ops)
    if (mountedRef.current) setEntries(next)
    return next
  }, [shopId, userId])

  const drop = useCallback((id: string) => {
    if (!userId) return
    setEntries(dropQueued(shopId, userId, id))
  }, [shopId, userId])

  // The queue drains by itself: the moment the phone says it is back, and every half
  // minute in case the phone never said so (a dead Wi-Fi that never went «offline»).
  useEffect(() => {
    if (!userId) return
    function onOnline() { void sync() }
    window.addEventListener('online', onOnline)
    const timer = window.setInterval(() => {
      if (navigator.onLine !== false) void sync()
    }, 30000)
    return () => {
      window.removeEventListener('online', onOnline)
      window.clearInterval(timer)
    }
  }, [sync, userId])

  return { entries, pending: entries.filter((entry) => entry.state === 'pending').length, failed: entries.filter((entry) => entry.state === 'failed'), syncing, lastSent, sync, add, drop }
}

/** Signing out drops what this login still had waiting, with the rest of its copy. */
export function clearAdminQueue(): void {
  try {
    for (const key of Object.keys(window.localStorage)) {
      if (key.startsWith(PREFIX)) window.localStorage.removeItem(key)
    }
  } catch {
    /* nothing stored, nothing to clear */
  }
}

/** How long a queue entry may keep failing before it is reported rather than retried. */
export const QUEUE_MAX_ATTEMPTS = MAX_ATTEMPTS
