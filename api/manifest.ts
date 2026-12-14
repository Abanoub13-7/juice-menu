/**
 * A shop's own web manifest.
 *
 * A customer who installs the app from a shop's menu should open that shop's menu, not
 * the platform's home. The platform manifest answers the second case; this function
 * answers the first, one manifest per shop, served at /api/manifest?shop=<slug>.
 *
 * The shop's name, colour and logo come from the same public record the menu reads, so
 * the icon on the home screen is the shop's own. Nothing private is in a manifest: it is
 * a name, a colour, a start address and an icon.
 */
import type { VercelRequest, VercelResponse } from '@vercel/node'

type ShopRow = {
  id: string
  name_ar: string | null
  name_en: string | null
  brand_color: string | null
  logo_url: string | null
}

const SUPABASE_URL = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').replace(/\/+$/, '')
const SUPABASE_ANON = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || ''

const BRAND = '#0a3d33'
const CREAM = '#f6f3e9'

function manifestFor(shop: ShopRow) {
  const name = (shop.name_ar || shop.name_en || shop.id).trim()
  const slug = encodeURIComponent(shop.id)
  const colour = /^#[0-9a-f]{6}$/i.test(shop.brand_color || '') ? (shop.brand_color as string) : BRAND
  const hasOwnMark = Boolean(shop.logo_url && /^https?:\/\//.test(shop.logo_url))
  const icon = hasOwnMark ? (shop.logo_url as string) : '/icon-192.png'
  return {
    name,
    short_name: name.length > 12 ? name.slice(0, 12) : name,
    description: `منيو ${name} — الطلب أونلاين أو من الطاولة.`,
    lang: 'ar',
    dir: 'rtl',
    id: `/s/${slug}`,
    start_url: `/s/${slug}?src=pwa`,
    scope: `/s/${slug}/`,
    display: 'standalone',
    orientation: 'portrait',
    background_color: CREAM,
    theme_color: colour,
    icons: [
      { src: icon, sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: icon, sizes: '512x512', type: 'image/png', purpose: 'any' },
      // A shop with its own mark wears it on the home screen in every slot. The platform's
      // maskable icon stays for a shop that has none, so an install from a shop never lands
      // with the platform's picture on it.
      {
        src: hasOwnMark ? icon : '/icon-maskable-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const raw = req.query.shop
  const slug = Array.isArray(raw) ? raw[0] : raw
  if (!slug || !/^[a-z0-9][a-z0-9-]{0,62}$/i.test(slug)) {
    res.status(400).json({ error: 'shop_required' })
    return
  }
  try {
    if (!SUPABASE_URL || !SUPABASE_ANON) throw new Error('not configured')
    const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/get_shop_by_slug`, {
      method: 'POST',
      headers: { apikey: SUPABASE_ANON, authorization: `Bearer ${SUPABASE_ANON}`, 'content-type': 'application/json' },
      body: JSON.stringify({ p_slug: slug }),
    })
    if (!response.ok) throw new Error('shop read failed')
    const rows = (await response.json()) as ShopRow[]
    const shop = Array.isArray(rows) ? rows[0] : null
    if (!shop) {
      res.status(404).json({ error: 'shop_not_found' })
      return
    }
    res.setHeader('content-type', 'application/manifest+json; charset=utf-8')
    res.setHeader('cache-control', 'public, max-age=300, s-maxage=3600')
    res.status(200).json(manifestFor(shop))
  } catch {
    // A manifest that cannot be built is not an error page for the customer: the
    // platform's own manifest keeps the app installable while the shop answers again.
    res.setHeader('content-type', 'application/manifest+json; charset=utf-8')
    res.setHeader('cache-control', 'public, max-age=60')
    res.status(200).json({
      name: 'Juice Menu',
      short_name: 'Juice Menu',
      lang: 'ar',
      dir: 'rtl',
      start_url: `/s/${encodeURIComponent(slug)}?src=pwa`,
      scope: `/s/${encodeURIComponent(slug)}/`,
      display: 'standalone',
      background_color: CREAM,
      theme_color: BRAND,
      icons: [
        { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    })
  }
}
