import { DEFAULT_SHOP_ID } from './shop'

/** A slug is lowercase letters, digits and dashes. Anything else is not a shop. */
export function isValidSlug(slug: string | undefined | null): slug is string {
  return !!slug && /^[a-z0-9][a-z0-9-]{0,62}$/.test(slug)
}

/** The one place that builds in-app links: shopPath('alharam', 'barista') -> '/s/alharam/barista'. */
export function shopPath(slug: string, path = ''): string {
  const clean = path.replace(/^\/+/, '')
  return `/s/${slug}${clean ? '/' + clean : ''}`
}

export function defaultShopPath(path = ''): string {
  return shopPath(DEFAULT_SHOP_ID, path)
}
