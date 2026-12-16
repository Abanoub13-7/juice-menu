/**
 * What this phone already knows about a login's role in a shop, kept out of lib/staff.ts.
 *
 * A guest's page needs one answer from here - whether the copy it saved may open a console
 * shell - and lib/staff.ts is the console's staff layer: the RPCs, the invitations, the
 * shop creation. Reading that one answer must not put the staff layer in a customer's
 * download, so the saved-access half lives here. It imports nothing but a type: the rest
 * is localStorage and the session this phone already holds.
 */
import type { ShopRole } from './staff'

export interface ShopAccess {
  /** The role this login holds inside the shop, or null when it holds none. */
  role: ShopRole | null
  /** True when the login is a platform admin, which manages every shop. */
  platformAdmin: boolean
  /** True when the login may use this shop's manager sections. */
  canManage: boolean
  /**
   * True only when the server answered this question. False means the question could not
   * be asked (no connection, a timeout, a dead DNS) and what is here is the last answer
   * this phone got, or nothing at all.
   *
   * The difference is the whole point: a transport failure is not a refusal. Only
   * `reachable` with `canManage` false is the server saying no, and only that may be shown
   * as a permission answer. Everything else is «offline».
   */
  reachable: boolean
}

/** The answer the last call reached for each shop, so a screen can tell an offline
 *  «no role» from a real one without threading a second value through every page. */
export const lastAnswers = new Map<string, ShopAccess>()

/** The answer this phone last got for the shop, read synchronously, for a first paint.
 *  `reachable` is false: nothing was asked now, so a screen may use it to draw but may not
 *  present it as the live answer. */
export function savedShopAccess(shopId: string): ShopAccess | null {
  const saved = readSavedAccess(shopId)
  return saved ? accessFrom(shopId, saved, false) : null
}

/** The last answer this visit reached for the shop, or null when none was asked. */
export function lastShopAccess(shopId: string): ShopAccess | null {
  return lastAnswers.get(shopId) ?? null
}

/** True when this phone holds a real role in the shop, or that the login is a platform
 *  admin. An answer of «no role» is a real answer and is saved too, so the saved record
 *  alone does not make someone a member: the role has to be there. */
export function isSavedMember(shopId: string): boolean {
  const saved = readSavedAccess(shopId)
  return Boolean(saved && (saved.role !== null || saved.platformAdmin))
}

/** «May I manage this shop?» read off one answer, with the reachability kept separate. */
export function accessFrom(shopId: string, answer: { role: ShopRole | null; platformAdmin: boolean }, reachable: boolean): ShopAccess {
  const canManage = answer.platformAdmin || answer.role === 'owner' || answer.role === 'admin'
  const access: ShopAccess = { role: answer.role, platformAdmin: answer.platformAdmin, canManage, reachable }
  lastAnswers.set(shopId, access)
  return access
}

/** The signed-in login, read straight off the session this phone already keeps. */
function accessOwner(): string {
  try {
    for (const key of Object.keys(window.localStorage)) {
      if (!/^sb-.*-auth-token$/.test(key)) continue
      const parsed = JSON.parse(window.localStorage.getItem(key) || 'null') as
        | { user?: { id?: unknown }; currentSession?: { user?: { id?: unknown } } }
        | null
      const id = parsed?.user?.id ?? parsed?.currentSession?.user?.id
      if (typeof id === 'string' && id) return id
    }
  } catch {
    /* no session to read: the answer is kept under the anonymous key */
  }
  return 'anon'
}

interface SavedAccess {
  role: ShopRole | null
  platformAdmin: boolean
  at: number
}

function savedAccessKey(shopId: string): string {
  return `jm-shop-access:${accessOwner()}:${shopId}`
}

export function readSavedAccess(shopId: string): { role: ShopRole | null; platformAdmin: boolean } | null {
  try {
    const raw = window.localStorage.getItem(savedAccessKey(shopId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<SavedAccess> | null
    if (!parsed || typeof parsed !== 'object') return null
    const role = parsed.role === 'owner' || parsed.role === 'admin' || parsed.role === 'barista' ? parsed.role : null
    return { role, platformAdmin: Boolean(parsed.platformAdmin) }
  } catch {
    return null
  }
}

export function writeSavedAccess(shopId: string, answer: { role: ShopRole | null; platformAdmin: boolean }): void {
  try {
    const record: SavedAccess = { role: answer.role, platformAdmin: answer.platformAdmin, at: Date.now() }
    window.localStorage.setItem(savedAccessKey(shopId), JSON.stringify(record))
  } catch {
    /* no storage: the answer still holds for this visit, through lastAnswers */
  }
}

export function forgetSavedAccess(shopId: string): void {
  try {
    window.localStorage.removeItem(savedAccessKey(shopId))
  } catch {
    /* nothing stored, nothing to drop */
  }
}
