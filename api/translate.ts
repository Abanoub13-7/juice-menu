/**
 * POST /api/translate { text } -> { configured, en, source }
 *
 * Arabic to English for the product form. The service and its key come from the deployment's
 * environment, read here at request time; nothing is stored in the app and the key never
 * reaches the browser. With no key configured this answers `configured: false` and the form
 * keeps the dictionary draft it already built, so the feature works either way.
 *
 * Platform owner only, checked here rather than only in the page, the same way the PDF
 * endpoint is gated.
 */

const PROVIDER = (process.env.TRANSLATE_PROVIDER || 'google').toLowerCase()
const KEY = process.env.TRANSLATE_API_KEY || ''

function supabaseEnv() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || ''
  const anon = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || ''
  return { url: url.replace(/\/$/, ''), anon }
}

async function rpc(url: string, anon: string, fn: string, args: unknown, token: string) {
  const response = await fetch(`${url}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: anon, authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(args),
  })
  if (!response.ok) throw new Error(`rpc ${fn} ${response.status}`)
  return response.json()
}

async function google(text: string): Promise<string> {
  const response = await fetch(`https://translation.googleapis.com/language/translate/v2?key=${encodeURIComponent(KEY)}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ q: [text], source: 'ar', target: 'en', format: 'text' }),
  })
  if (!response.ok) throw new Error(`google ${response.status}`)
  const body = (await response.json()) as { data?: { translations?: Array<{ translatedText?: string }> } }
  return body.data?.translations?.[0]?.translatedText?.trim() ?? ''
}

async function deepl(text: string): Promise<string> {
  const response = await fetch('https://api-free.deepl.com/v2/translate', {
    method: 'POST',
    headers: { authorization: `DeepL-Auth-Key ${KEY}`, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ text, source_lang: 'AR', target_lang: 'EN' }).toString(),
  })
  if (!response.ok) throw new Error(`deepl ${response.status}`)
  const body = (await response.json()) as { translations?: Array<{ text?: string }> }
  return body.translations?.[0]?.text?.trim() ?? ''
}

export default {
  async fetch(request: Request): Promise<Response> {
    const json = (status: number, body: unknown) =>
      new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } })

    if (request.method !== 'POST') return json(405, { error: 'method-not-allowed' })
    const token = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim()
    if (!token) return json(401, { error: 'sign-in-required' })

    const { url, anon } = supabaseEnv()
    if (!url || !anon) return json(500, { error: 'supabase-not-configured' })
    try {
      const allowed = await rpc(url, anon, 'am_i_platform_admin', {}, token)
      if (allowed !== true) return json(403, { error: 'not-allowed' })
    } catch {
      return json(403, { error: 'not-allowed' })
    }

    if (!KEY) return json(200, { configured: false, en: null, source: 'none' })

    let text = ''
    try {
      const body = (await request.json()) as { text?: string }
      text = (body.text || '').trim()
    } catch {
      return json(400, { error: 'bad-request' })
    }
    if (!text) return json(400, { error: 'text-required' })

    try {
      const en = PROVIDER === 'deepl' ? await deepl(text) : await google(text)
      return json(200, { configured: true, en: en || null, source: PROVIDER })
    } catch (error) {
      return json(200, { configured: true, en: null, source: PROVIDER, error: error instanceof Error ? error.message : 'translate-failed' })
    }
  },
}
