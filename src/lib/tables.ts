/**
 * The shop's tables, the session a guest opens by scanning one, and the guest's
 * memory of that session.
 *
 * A printed QR carries the shop and the table number only, so the card never has
 * to be reprinted. The visit is a session: the first scan opens one, the order is
 * bound to it, and closing the table from the staff side ends it. That is what
 * makes a closed table's link stop taking orders.
 */
import { supabase } from './supabase'
import { getActiveShopId } from './shop'
import { scopedGet, scopedRemove, scopedSet } from './scopedStorage'
import { TABLE_TOKEN_KEY, TABLE_VISIT_KEY } from './tableKeys'

export class TableError extends Error {
  /** Arabic message safe to show to staff or to a guest. */
  userMessage: string
  /** Set when the refusal has its own line in the interface. */
  code?: 'table-closed' | 'table-limit' | 'table-delete' | 'table-expired'
  constructor(userMessage: string, technicalMessage?: string, code?: 'table-closed' | 'table-limit' | 'table-delete' | 'table-expired') {
    super(technicalMessage ?? userMessage)
    this.userMessage = userMessage
    this.code = code
  }
}

function requireClient() {
  if (!supabase) {
    throw new TableError('الطاولات غير مفعّلة على هذا الجهاز حاليًا', 'Supabase is not configured')
  }
  return supabase
}

export interface ShopTable {
  table_number: number
  /** The open session on this table, or null when nobody is sitting at it. */
  session_id: string | null
  opened_at: string | null
  /** When the guest's hour on this table runs out. Null until the card is scanned. */
  expires_at?: string | null
  /** True when the hour has passed: the table is still open for staff, not for orders. */
  session_expired?: boolean
  orders_count: number
  orders_total: number
}

export interface TableSession {
  session_id: string
  shop_id: string
  table_number: number
  opened_at: string
  /** The moment the guest's hour ends, decided by the database when the card is scanned. */
  scanned_at?: string | null
  expires_at?: string | null
  /** True when this scan started a new visit because the last one ran out. */
  renewed?: boolean
  /** The card this visit was opened from, when it is known. */
  token?: string | null
}

/** Every table the shop has, with the state of the open one. Staff only. */
export async function listTables(shopId = getActiveShopId()): Promise<ShopTable[]> {
  const { data, error } = await requireClient().rpc('admin_list_tables', { p_shop_id: shopId })
  if (error) throw new TableError('تعذر تحميل الطاولات', error.message)
  return (data ?? []) as ShopTable[]
}

/** Sets how many tables the shop has. Tables above the count are removed, except
 *  the ones with guests sitting at them right now. Staff only. */
export async function setTableCount(count: number, shopId = getActiveShopId(), confirmDelete: number[] = []): Promise<{ count: number; removed: number }> {
  const { data, error } = await requireClient().rpc('admin_set_table_count', {
    p_shop_id: shopId,
    p_count: count,
    // The tables the owner was shown and said yes to. The server removes exactly these
    // and refuses the save when the set it would remove is anything else.
    p_confirm_delete: confirmDelete,
  })
  if (error) {
    // The platform's ceiling: say the number instead of a generic refusal.
    const refused = /table_limit:(\d+)/.exec(error.message)
    if (refused) throw new TableError(`الحد الأقصى اللي حددته المنصة ${refused[1]} طاولات`, error.message, 'table-limit')
    const unconfirmed = /table_delete_unconfirmed:(\d+)/.exec(error.message)
    if (unconfirmed) throw new TableError(`العدد ده هيمسح ${unconfirmed[1]} طاولة. راجع الطاولات اللي هتتشال الأول`, error.message, 'table-delete')
    if (/table_delete_mismatch/.test(error.message)) throw new TableError('الطاولات اتغيرت من وقت ما راجعت العدد. راجع العدد تاني', error.message, 'table-delete')
    throw new TableError('تعذر حفظ عدد الطاولات', error.message)
  }
  return data as { count: number; removed: number }
}

/** What saving this count would delete, without saving anything: the tables that go,
 *  and the ones kept because someone is sitting at them right now. Staff only. */
export async function tableCountPreview(count: number, shopId = getActiveShopId()): Promise<{ current: number; count: number; remove: number[]; kept: number[] }> {
  const { data, error } = await requireClient().rpc('admin_table_count_preview', { p_shop_id: shopId, p_count: count })
  if (error) throw new TableError('تعذر التحقق من الطاولات', error.message)
  const row = (data ?? {}) as { current?: number; count?: number; to_delete?: number[]; kept_open?: number[] }
  return {
    current: Number(row.current ?? 0),
    count: Number(row.count ?? count),
    remove: (row.to_delete ?? []).map(Number),
    kept: (row.kept_open ?? []).map(Number),
  }
}

/** The most tables the platform allows this shop. Ten when the platform never set one. */
export async function tableLimit(shopId = getActiveShopId()): Promise<number | null> {
  const { data, error } = await requireClient().rpc('admin_table_limit', { p_shop_id: shopId })
  if (error) throw new TableError('تعذر تحميل حد الطاولات', error.message)
  return data === null || data === undefined ? null : Number(data)
}

/** The platform's own view of a shop's tables: what it set (or nothing), the line in
 *  force, and how many tables the shop actually uses. Platform side only. */
export async function platformTableLimit(shopId: string): Promise<{ limit: number | null; ceiling: number; isDefault: boolean; count: number }> {
  const { data, error } = await requireClient().rpc('platform_table_limit', { p_shop_id: shopId })
  if (error) throw new TableError('تعذر تحميل حد الطاولات', error.message)
  const row = (data ?? {}) as { limit: number | null; ceiling: number; is_default: boolean; count: number }
  return {
    limit: row.limit === null || row.limit === undefined ? null : Number(row.limit),
    ceiling: Number(row.ceiling ?? 10),
    isDefault: Boolean(row.is_default),
    count: Number(row.count ?? 0),
  }
}

/** Sets that ceiling. Platform side only: the shop works under it, it does not set it. */
export async function setTableLimit(limit: number, shopId: string): Promise<{ limit: number; count: number }> {
  const { data, error } = await requireClient().rpc('platform_set_table_limit', { p_shop_id: shopId, p_limit: limit })
  if (error) throw new TableError('تعذر حفظ الحد الأقصى', error.message)
  return data as { limit: number; count: number }
}

/** The tables that are open right now, for the board's table strip. Staff only. */
export async function listOpenTables(shopId = getActiveShopId()): Promise<ShopTable[]> {
  const { data, error } = await requireClient().rpc('list_open_tables', { p_shop_id: shopId })
  if (error) throw new TableError('تعذر تحميل الطاولات المفتوحة', error.message)
  return (data ?? []) as ShopTable[]
}

/** Ends the visit on one table. Orders from pages already open on that table are
 *  refused from here on; the next scan starts a new session. */
export async function closeTable(tableNumber: number, shopId = getActiveShopId()): Promise<void> {
  const { error } = await requireClient().rpc('close_table_session', { p_shop_id: shopId, p_table_number: tableNumber })
  if (error) throw new TableError('تعذر إغلاق الطاولة', error.message)
}

/**
 * Joins the visit already open on a table. This is what a scanned card calls,
 * and it can only join: a table nobody opened refuses here, which is what makes
 * closing a table actually stop the code from taking orders.
 */
export async function openTableSessionByToken(
  token: string,
  position?: { lat: number; lng: number } | null,
): Promise<TableSession> {
  const { data, error } = await requireClient().rpc('open_table_session_by_token', {
    p_token: token,
    p_lat: position?.lat ?? null,
    p_lng: position?.lng ?? null,
  })
  if (error || !data) {
    if (error?.message?.includes('Table is closed')) {
      throw new TableError('الطاولة مقفولة، كلّم الكاشير من فضلك', error.message, 'table-closed')
    }
    if (error?.message?.includes('Table session expired')) {
      // The hour is over and the phone is not at the shop: the card alone cannot start a
      // new visit, and the cashier is the way back in.
      const why = error.message.includes('outside the shop')
        ? 'انت بعيد عن المحل دلوقتي.'
        : error.message.includes('no position')
          ? 'مش قادرين نتأكد إنك في المحل.'
          : 'المحل مش متسجل عليه مكان، فمش قادرين نتأكد.'
      throw new TableError(
        `جلسة الطاولة خلصت بعد ساعة. ${why} كلّم الكاشير يفتحلك الطاولة، وبعدها امسح الكود تاني.`,
        error.message,
        'table-expired',
      )
    }
    throw new TableError('الكود مش مقروء، كلّم الكاشير من فضلك', error?.message)
  }
  return data as TableSession
}

/**
 * The phone's own position, for the one case that needs it: renewing a visit that ran out
 * of its hour. It is never asked for on a first scan, and a guest who refuses simply gets
 * the refusal - the card alone cannot open a new visit.
 */
export function currentPosition(timeoutMs = 8000): Promise<{ lat: number; lng: number } | null> {
  return new Promise((resolve) => {
    try {
      if (typeof navigator === 'undefined' || !navigator.geolocation) return resolve(null)
      let done = false
      const finish = (value: { lat: number; lng: number } | null) => {
        if (done) return
        done = true
        resolve(value)
      }
      window.setTimeout(() => finish(null), timeoutMs)
      navigator.geolocation.getCurrentPosition(
        (pos) => finish({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
        () => finish(null),
        { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 30000 },
      )
    } catch {
      resolve(null)
    }
  })
}

/** Each table's own code token, for printing the cards. Staff only. */
export async function listTableTokens(shopId = getActiveShopId()): Promise<{ table_number: number; access_token: string }[]> {
  const { data, error } = await requireClient().rpc('admin_table_tokens', { p_shop_id: shopId })
  if (error) throw new TableError('تعذر تحميل أكواد الطاولات', error.message)
  return (data ?? []) as { table_number: number; access_token: string }[]
}

export async function openTableSession(tableNumber: number, shopId = getActiveShopId()): Promise<TableSession> {
  const { data, error } = await requireClient().rpc('open_table_session', { p_shop_id: shopId, p_table_number: tableNumber })
  if (error || !data) {
    if (error?.message?.includes('Table is closed')) {
      throw new TableError('الطاولة مقفولة، كلّم الكاشير من فضلك', error.message, 'table-closed')
    }
    throw new TableError('الكود مش مقروء، كلّم الكاشير من فضلك', error?.message)
  }
  return data as TableSession
}

/** Opens a table for new guests. Staff only: the code itself never opens one. */
export async function staffOpenTable(tableNumber: number, shopId = getActiveShopId()): Promise<void> {
  const { error } = await requireClient().rpc('staff_open_table', { p_shop_id: shopId, p_table_number: tableNumber })
  if (error) throw new TableError('تعذر فتح الطاولة', error.message)
}

/** Whether the guest's session is still open, so the page can say the table closed. */
export async function tableSessionStatus(sessionId: string): Promise<'open' | 'closed' | 'unknown'> {
  const { data, error } = await requireClient().rpc('table_session_status', { p_session_id: sessionId })
  if (error) return 'unknown'
  const status = (data as { status?: string } | null)?.status
  return status === 'open' || status === 'closed' ? status : 'unknown'
}

const STORAGE_KEY = 'table-session'

/** The guest's own visit, kept per shop so a reload or a walk to the order page
 *  does not lose the table. It is only a pointer; the database decides whether
 *  the session is still open when the order is placed. */
export function rememberTableSession(session: TableSession): void {
  try {
    scopedSet(STORAGE_KEY, JSON.stringify(session))
  } catch {
    // A phone with storage turned off still orders; it just forgets on reload.
  }
}

export function storedTableSession(): TableSession | null {
  try {
    const raw = scopedGet(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as TableSession
    return typeof parsed?.session_id === 'string' && typeof parsed?.table_number === 'number' ? parsed : null
  } catch {
    return null
  }
}

/** The visit this tab opened from one card, if that is the card it is looking at now.
 *  With no connection there is no way to ask the database whether the table is still
 *  open, so the page shows this and says plainly that nothing can be sent. */
export function storedTableSessionForToken(token: string): TableSession | null {
  const session = storedTableSession()
  if (!session) return null
  return session.token && session.token.toLowerCase() === token.toLowerCase() ? session : null
}

export function forgetTableSession(): void {
  try {
    scopedRemove(STORAGE_KEY)
  } catch {
    // nothing to clear
  }
}

/** The table number in the scanned link, or null for the plain menu link. */
/** Marks this browser tab as one that arrived from a table's code. A plain shop
 *  link never sets it, so it never inherits a table left open by an earlier scan. */
export function markTableVisit(): void {
  try { window.sessionStorage.setItem(TABLE_VISIT_KEY, '1') } catch { /* private mode */ }
}

export function isTableVisit(): boolean {
  try { return window.sessionStorage.getItem(TABLE_VISIT_KEY) === '1' } catch { return false }
}

/** Drops the visit marker. A load with no token in its link does this first, so a
 *  plain shop link can never inherit a table from an earlier scan in this tab. */
export function clearTableVisit(): void {
  try { window.sessionStorage.removeItem(TABLE_VISIT_KEY) } catch { /* private mode */ }
}

/** The token of the card this tab scanned, kept only so an in-app trip to the
 *  order page and back can put the same table's code back in the link. */
export function rememberTableToken(token: string): void {
  try { window.sessionStorage.setItem(TABLE_TOKEN_KEY, token) } catch { /* private mode */ }
}

export function storedTableToken(): string | null {
  try { return window.sessionStorage.getItem(TABLE_TOKEN_KEY) } catch { return null }
}

export function forgetTableToken(): void {
  try { window.sessionStorage.removeItem(TABLE_TOKEN_KEY) } catch { /* private mode */ }
}

/** The code on a table's card: the table's own token, never the table number. */
export function tableTokenFromSearch(search: string): string | null {
  const value = new URLSearchParams(search).get('t')
  return value && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value) ? value : null
}

export function tableFromSearch(search: string): number | null {
  const value = new URLSearchParams(search).get('table')
  if (!value) return null
  const parsed = Number.parseInt(value, 10)
  return Number.isFinite(parsed) && parsed >= 1 && parsed <= 200 ? parsed : null
}
