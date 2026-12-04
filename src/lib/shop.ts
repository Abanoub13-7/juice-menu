/**
 * The shop this page is serving.
 *
 * The URL decides the shop (/s/<slug>/...). `ShopLayout` sets it here before
 * any page under that shop renders, and the data layer (orders, catalog,
 * add-ons, daily report) reads it through `getActiveShopId()`. The id is the
 * same value as the slug and must match a row in `public.shops`: the server
 * checks membership for every staff call, so this is never the security
 * boundary, only the routing of the request.
 */
export const DEFAULT_SHOP_ID = 'alharam'

let activeShopId = DEFAULT_SHOP_ID

export function setActiveShopId(id: string) {
  activeShopId = id
}

export function getActiveShopId(): string {
  return activeShopId
}
