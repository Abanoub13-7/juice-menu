/**
 * How long a saved copy may live on the phone.
 *
 * The copies exist so a shop with no connection opens on the last thing it knew instead of
 * an empty page. Past a certain age that stops being helpful: a week-old order list shown as
 * the shop's state is worse than an honest "no connection", because nothing on the screen
 * says how old it is except the label nobody reads twice. So each kind has a life, and an
 * expired copy is deleted the next time anything opens it rather than kept in the hope it
 * becomes true again.
 *
 * Orders, the day view and staff move fastest and expire in a week. A plan and a bill move
 * in months, so those keep a month. Everything else follows the week.
 */
export const DEFAULT_RETENTION_DAYS = 7
export const PLAN_RETENTION_DAYS = 30

/** The kinds that hold a plan or a bill rather than a day of trading. */
const PLAN_KINDS = new Set(['subscription', 'platform', 'platform-shop', 'platform-billing', 'platform-subscriptions'])

export function retentionDays(kind: string): number {
  return PLAN_KINDS.has(kind) ? PLAN_RETENTION_DAYS : DEFAULT_RETENTION_DAYS
}

/** True when a copy read at `at` is older than its kind's life. */
export function isSnapshotExpired(kind: string, at: number, now: number = Date.now()): boolean {
  if (!Number.isFinite(at) || at <= 0) return true
  return now - at > retentionDays(kind) * 24 * 60 * 60 * 1000
}
