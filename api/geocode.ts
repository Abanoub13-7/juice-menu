/**
 * The one place this app talks to a geocoder.
 *
 * The browser never calls OpenStreetMap's Nominatim directly any more. Their usage
 * policy asks for exactly this: an identifying header, a proxy, caching, and a
 * traffic ceiling that belongs to the application rather than to one visitor. It
 * also forbids client-side auto-complete against the public service, which a
 * browser calling it directly cannot avoid.
 *
 * Rules kept here:
 *  - one request to the upstream service at a time, at least a second apart
 *    (their absolute maximum), across every guest who uses this deployment;
 *  - every answer cached for ten minutes, so a repeated street costs nothing;
 *  - a real identifying User-Agent, which a browser is not allowed to set;
 *  - results trimmed to what the map needs, never the full payload.
 *
 * Swapping the provider later means editing `upstream()` and nothing else: the
 * browser only ever sees this endpoint.
 */

type Query = Record<string, string | string[] | undefined>

const NOMINATIM = 'https://nominatim.openstreetmap.org'
/** Who we are, so their operators can reach us instead of blocking us. */
const USER_AGENT = 'juice-menu/1.0 (+https://juice-menu-eight.vercel.app)'
const SITE = 'https://juice-menu-eight.vercel.app/'
const CACHE_TTL_MS = 10 * 60 * 1000
/** Their policy: an absolute maximum of one request per second, per application. */
const MIN_GAP_MS = 1100

const cache = new Map<string, { at: number; body: unknown }>()
let lastCallAt = 0

function one(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? ''
}

/** One upstream call, serialised against every other call in this instance. */
async function upstream(path: string, params: URLSearchParams): Promise<unknown> {
  const wait = MIN_GAP_MS - (Date.now() - lastCallAt)
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
  lastCallAt = Date.now()
  const response = await fetch(`${NOMINATIM}/${path}?${params.toString()}`, {
    headers: {
      'User-Agent': USER_AGENT,
      'Accept-Language': params.get('accept-language') ?? 'ar',
      Referer: SITE,
      Accept: 'application/json',
    },
  })
  if (!response.ok) throw new Error(`upstream ${response.status}`)
  return response.json()
}

export default async function handler(req: any, res: any) {
  const query: Query = req.query ?? {}
  const kind = one(query.kind) === 'reverse' ? 'reverse' : 'search'
  const lang = one(query.lang) === 'en' ? 'en' : 'ar'

  try {
    if (kind === 'reverse') {
      const lat = one(query.lat)
      const lon = one(query.lon)
      if (!lat || !lon) return res.status(400).json({ error: 'point required' })
      const key = `reverse|${lang}|${lat},${lon}`
      const hit = cache.get(key)
      if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
        res.setHeader('Cache-Control', 'public, max-age=600')
        return res.status(200).json(hit.body)
      }
      const row = (await upstream('reverse', new URLSearchParams({
        format: 'jsonv2',
        lat,
        lon,
        zoom: '18',
        'accept-language': lang,
        addressdetails: '1',
      }))) as any
      const body = { display_name: row?.display_name ?? '', address: row?.address ?? {} }
      cache.set(key, { at: Date.now(), body })
      res.setHeader('Cache-Control', 'public, max-age=600')
      return res.status(200).json(body)
    }

    const q = one(query.q).trim()
    if (q.length < 3) return res.status(400).json({ error: 'query too short' })
    const viewbox = one(query.viewbox)
    const key = `search|${lang}|${q}|${viewbox}`
    const hit = cache.get(key)
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
      res.setHeader('Cache-Control', 'public, max-age=600')
      return res.status(200).json(hit.body)
    }
    const params = new URLSearchParams({
      format: 'jsonv2',
      q,
      limit: '5',
      'accept-language': lang,
      countrycodes: 'eg',
      addressdetails: '1',
    })
    if (viewbox) {
      params.set('viewbox', viewbox)
      params.set('bounded', '1')
    }
    const rows = (await upstream('search', params)) as any[]
    const body = (Array.isArray(rows) ? rows : []).slice(0, 5).map((row) => ({
      display_name: String(row?.display_name ?? ''),
      lat: String(row?.lat ?? ''),
      lon: String(row?.lon ?? ''),
    }))
    cache.set(key, { at: Date.now(), body })
    res.setHeader('Cache-Control', 'public, max-age=600')
    return res.status(200).json(body)
  } catch {
    // A geocoder that is down is not an error the guest should read about.
    return res.status(200).json(kind === 'reverse' ? { display_name: '', address: {} } : [])
  }
}
