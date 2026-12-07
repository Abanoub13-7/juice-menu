import { scopedGet, scopedSet, scopedRemove } from './scopedStorage'
import type { DeliveryLocation } from './delivery'

/**
 * The delivery details a guest has typed so far, kept on his own phone and for this
 * shop only.
 *
 * A delivery order is the one place in the menu where a person types personal data, and
 * it is easy to leave it half done: the phone rings, he goes back to add a drink, the
 * tab closes. Coming back to an empty form meant typing his name, number, address and
 * pin again, so every keystroke is written here as it happens.
 *
 * The copy never leaves the device: it lives in this browser's storage under the shop's
 * own key, so a different shop on the same phone starts clean and the server never holds
 * a customer's details before an order exists. The customer can wipe it himself from the
 * form («مسح البيانات»), and the app keeps it after an order too, because a repeat
 * customer on the same phone is the person most likely to order again.
 */
const KEY = 'juice-menu.delivery-draft.v1'

export interface DeliveryDraft {
  name: string
  phone: string
  address: string
  areaId: string
  location: DeliveryLocation | null
}

function readText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.slice(0, max) : ''
}

/** The draft saved on this device for the shop in view, or null when there is none. */
export function readDeliveryDraft(): DeliveryDraft | null {
  try {
    const raw = scopedGet(KEY)
    if (!raw) return null
    const value = JSON.parse(raw) as Partial<DeliveryDraft> | null
    if (!value || typeof value !== 'object') return null
    const lat = Number(value.location?.lat)
    const lng = Number(value.location?.lng)
    const draft: DeliveryDraft = {
      name: readText(value.name, 80),
      phone: readText(value.phone, 20),
      address: readText(value.address, 400),
      areaId: readText(value.areaId, 64),
      location: Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null,
    }
    return draft.name || draft.phone || draft.address || draft.location ? draft : null
  } catch {
    return null
  }
}

/** Save what he has typed so far. An empty form removes the key instead of storing blanks. */
export function writeDeliveryDraft(draft: DeliveryDraft): void {
  try {
    if (!draft.name && !draft.phone && !draft.address && !draft.location) {
      scopedRemove(KEY)
      return
    }
    scopedSet(KEY, JSON.stringify({
      name: draft.name.slice(0, 80),
      phone: draft.phone.slice(0, 20),
      address: draft.address.slice(0, 400),
      areaId: draft.areaId.slice(0, 64),
      location: draft.location ? { lat: draft.location.lat, lng: draft.location.lng } : null,
    }))
  } catch {
    /* A full or blocked storage must never stop an order from being sent. */
  }
}

/** Wipe this device's copy, for the «مسح البيانات» control. */
export function clearDeliveryDraft(): void {
  try {
    scopedRemove(KEY)
  } catch {
    /* Nothing to do: the form is cleared on screen either way. */
  }
}
