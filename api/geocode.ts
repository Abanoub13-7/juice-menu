/**
 * The one place this app talks to a geocoder.
 *
 * The provider is LocationIQ: the only one of the candidates whose terms allow an
 * address autocomplete, keep the coordinates an order stores, and serve a commercial
 * project on the free plan with attribution. Their free tier is 5,000 requests a day
 * at 2 per second, so the proxy still does what it did before: one shared ceiling,
 * short caching, and answers trimmed to what the map needs.
 *
 * The key lives in the server environment as LOCATIONIQ_KEY and never reaches the
 * browser. The only thing the guest's page knows is this endpoint.
 *
 * Attribution is required on the free plan ("Search by LocationIQ.com") and lives in
 * the form, next to the suggestions.
 *
 * Swapping the provider again means editing `upstream()` and the two result mappers.
 */

type Query = Record<string, string | string[] | undefined>

const LOCATIONIQ = 'https://api.locationiq.com/v1'
const CACHE_TTL_MS = 10 * 60 * 1000
/** Their free plan allows two calls a second across the whole application. */
const MIN_GAP_MS = 550

const cache = new Map<string, { at: number; body: unknown }>()
/** A warm instance is reused for many visitors: without a ceiling, a stranger typing
 *  thousands of unique addresses would grow this map until the function ran out of
 *  memory. Old entries go first, then the oldest. */
const CACHE_MAX = 400
let lastCallAt = 0

function remember(cacheKey: string, body: unknown): void {
  if (cache.size >= CACHE_MAX) {
    const now = Date.now()
    for (const [key, entry] of cache) {
      if (now - entry.at > CACHE_TTL_MS) cache.delete(key)
    }
    while (cache.size >= CACHE_MAX) {
      const oldest = cache.keys().next().value
      if (oldest === undefined) break
      cache.delete(oldest)
    }
  }
  cache.set(cacheKey, { at: Date.now(), body })
}

/** Per-visitor ceiling. Generous on purpose: a guest typing an address and tapping
 *  a few results stays well under it, while a stranger cannot spend the upstream
 *  budget on our account. */
const IP_LIMIT = 60
const IP_WINDOW_MS = 60 * 1000
const perIp = new Map<string, { count: number; windowStart: number }>()

function clientIp(headers: Record<string, unknown>, socket: { remoteAddress?: string } | undefined): string {
  const forwarded = headers['x-forwarded-for']
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded
  const first = typeof raw === 'string' ? raw.split(',')[0].trim() : ''
  return first || socket?.remoteAddress || 'unknown'
}

/** True when this visitor has already spent the window. Also prunes old entries. */
function overLimit(ip: string): boolean {
  const now = Date.now()
  for (const [key, entry] of perIp) {
    if (now - entry.windowStart > IP_WINDOW_MS * 5) perIp.delete(key)
  }
  const entry = perIp.get(ip)
  if (!entry || now - entry.windowStart > IP_WINDOW_MS) {
    perIp.set(ip, { count: 1, windowStart: now })
    return false
  }
  entry.count += 1
  return entry.count > IP_LIMIT
}

function one(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? ''
}

function key(): string {
  return (process.env.LOCATIONIQ_TOKEN || process.env.LOCATIONIQ_KEY || '').trim()
}

/** One upstream call, serialised against every other call in this instance. */
async function upstream(path: string, params: URLSearchParams): Promise<unknown> {
  const token = key()
  if (!token) throw new Error('geocoder-not-configured')
  const wait = MIN_GAP_MS - (Date.now() - lastCallAt)
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
  lastCallAt = Date.now()
  params.set('key', token)
  params.set('format', 'json')
  const response = await fetch(`${LOCATIONIQ}/${path}?${params.toString()}`, {
    headers: { Accept: 'application/json' },
  })
  if (!response.ok) throw new Error(`upstream ${response.status}`)
  return response.json()
}

export default async function handler(req: any, res: any) {
  const ip = clientIp(req.headers ?? {}, req.socket)
  if (overLimit(ip)) {
    // The page already treats a failed lookup as "no results", so a 429 reads the
    // same as an empty answer to the guest.
    res.setHeader('Retry-After', '60')
    res.setHeader('Cache-Control', 'no-store')
    return res.status(429).json({ error: 'too-many-requests' })
  }

  const query: Query = req.query ?? {}
  const kind = one(query.kind) === 'reverse' ? 'reverse' : 'search'
  const lang = one(query.lang) === 'en' ? 'en' : 'ar'

  try {
    if (kind === 'reverse') {
      const lat = one(query.lat)
      const lon = one(query.lon)
      if (!lat || !lon) return res.status(400).json({ error: 'point required' })
      const cacheKey = `reverse|${lang}|${lat},${lon}`
      const hit = cache.get(cacheKey)
      if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
        res.setHeader('Cache-Control', 'public, max-age=600')
        return res.status(200).json(hit.body)
      }
      const row = (await upstream('reverse', new URLSearchParams({
        lat,
        lon,
        zoom: '18',
        'accept-language': lang,
        addressdetails: '1',
      }))) as any
      const body = { display_name: row?.display_name ?? '', address: row?.address ?? {} }
      remember(cacheKey, body)
      res.setHeader('Cache-Control', 'public, max-age=600')
      return res.status(200).json(body)
    }

    const q = one(query.q).trim().slice(0, 160)
    if (q.length < 3) return res.status(400).json({ error: 'query too short' })
    const viewbox = one(query.viewbox)
    const cacheKey = `search|${lang}|${q}|${viewbox}`
    const hit = cache.get(cacheKey)
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
      res.setHeader('Cache-Control', 'public, max-age=600')
      return res.status(200).json(hit.body)
    }
    // Autocomplete is the endpoint built for typing: it answers per keystroke and
    // ranks by proximity when a viewbox is given.
    const params = new URLSearchParams({
      q,
      limit: '5',
      'accept-language': lang,
      countrycodes: 'eg',
      dedupe: '1',
      addressdetails: '1',
    })
    if (viewbox) {
      // A bias, not a fence. The page sends the box around the shop so nearby streets
      // rank first, but a guest typing the name of a district ten minutes away still
      // has to find it: bounding the search to the map hid those entirely.
      params.set('viewbox', viewbox)
    }
    const rows = (await upstream('autocomplete', params)) as any[]
    const body = (Array.isArray(rows) ? rows : []).slice(0, 5).map((row) => ({
      display_name: String(row?.display_name ?? ''),
      lat: String(row?.lat ?? ''),
      lon: String(row?.lon ?? ''),
    }))
    remember(cacheKey, body)
    res.setHeader('Cache-Control', 'public, max-age=600')
    return res.status(200).json(body)
  } catch {
    // A geocoder that is down is not an error the guest should read about.
    return res.status(200).json(kind === 'reverse' ? { display_name: '', address: {} } : [])
  }
}
