/**
 * Two small notes that keep the screens honest about the connection.
 *
 * The first is the moment a screen goes from «مش لايف» back to live. The banner knows it
 * before anything else on the page does - it is the thing that was on screen while the
 * data was a saved copy, and it leaves the moment the screen's own refresh succeeds - so
 * the announcement comes from the banner rather than from a second guess about whether
 * the network really works.
 *
 * The second is whether a new-order alert is on screen. Two cards at once on a phone the
 * owner is holding over a counter is one card too many, so the «رجع النت» line stands
 * down while an order alert is showing.
 */

type Listener = () => void

const liveAgainListeners = new Set<Listener>()
const orderAlertListeners = new Set<Listener>()
let orderAlertsOnScreen = 0

/** The moment of the last announcement, so a screen that notices the same recovery twice
 *  (its own read finishing, and the banner leaving the page) still says it once. */
let announcedAt = 0

/** A screen that was showing its saved copy has just read the live one. */
export function announceLiveAgain(): void {
  const now = Date.now()
  if (now - announcedAt < 1500) return
  announcedAt = now
  for (const listener of Array.from(liveAgainListeners)) {
    try { listener() } catch { /* one listener must not stop the others */ }
  }
}

export function onLiveAgain(listener: Listener): () => void {
  liveAgainListeners.add(listener)
  return () => { liveAgainListeners.delete(listener) }
}

/** Called by the order alert as it appears and leaves, so the two never overlap. */
export function setOrderAlertVisible(visible: boolean): void {
  const next = Math.max(0, orderAlertsOnScreen + (visible ? 1 : -1))
  if (next === orderAlertsOnScreen) return
  orderAlertsOnScreen = next
  for (const listener of Array.from(orderAlertListeners)) {
    try { listener() } catch { /* one listener must not stop the others */ }
  }
}

export function orderAlertShowing(): boolean {
  return orderAlertsOnScreen > 0
}

export function onOrderAlertChange(listener: Listener): () => void {
  orderAlertListeners.add(listener)
  return () => { orderAlertListeners.delete(listener) }
}
