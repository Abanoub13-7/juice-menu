/**
 * GET /api/menu-pdf?shop=<id>  ->  the shop's A3 menu as a PDF.
 *
 * Platform owner only, and checked here rather than only in the page: the caller's own token
 * is handed to the database, and the request stops unless `am_i_platform_admin()` answers
 * true for it. The menu itself is public data (it is the same menu the visitor sees), so the
 * gate is about who may print it, not about what it contains.
 */

import { buildMenuPdf, menuInputFrom, type MenuSource } from '../src/lib/menuPdfServer'

export const config = { maxDuration: 60 }

function supabaseEnv() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || ''
  const anon = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || ''
  return { url: url.replace(/\/$/, ''), anon }
}

/**
 * The PDF a preview was taken from, kept for a few minutes so the download hands back that
 * exact file. A cold start or an expired entry simply prints it again from the same rows.
 */
const printed = new Map<string, { pdf: Uint8Array; at: number }>()
const PRINTED_TTL = 15 * 60 * 1000
const PRINTED_MAX = 12

function remember(pdf: Uint8Array): string {
  const key = Math.random().toString(36).slice(2) + Date.now().toString(36)
  const now = Date.now()
  for (const [oldKey, entry] of printed) {
    if (now - entry.at > PRINTED_TTL || printed.size >= PRINTED_MAX) printed.delete(oldKey)
  }
  printed.set(key, { pdf, at: now })
  return key
}

function fail(status: number, message: string) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })
}

async function rpc(url: string, key: string, fn: string, body: unknown, token: string) {
  const response = await fetch(`${url}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: {
      apikey: key,
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  })
  if (!response.ok) throw new Error(`${fn}: ${response.status}`)
  return response.json()
}

function pdfResponse(pdf: Uint8Array, shopId: string): Response {
  return new Response(pdf, {
    status: 200,
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `attachment; filename="${shopId}-menu-A3.pdf"`,
      'content-length': String(pdf.byteLength),
      'cache-control': 'no-store',
    },
  })
}

export default async function handler(request: Request): Promise<Response> {
  try {
    return await route(request)
  } catch (error) {
    // Anything unexpected still answers with a reason, so a failure in production is a
    // readable message rather than an empty server error.
    return fail(500, `crash: ${error instanceof Error ? error.message : 'unknown'}`)
  }
}

async function route(request: Request): Promise<Response> {
  if (request.method !== 'GET') return fail(405, 'method-not-allowed')

  const url = new URL(request.url)
  const shopId = (url.searchParams.get('shop') || '').trim()
  if (!shopId) return fail(400, 'shop-required')

  const token = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim()
  if (!token) return fail(401, 'sign-in-required')

  const { url: supabaseUrl, anon } = supabaseEnv()
  if (!supabaseUrl || !anon) return fail(500, 'supabase-not-configured')

  try {
    const allowed = await rpc(supabaseUrl, anon, 'am_i_platform_admin', {}, token)
    if (allowed !== true) return fail(403, 'not-allowed')
  } catch {
    return fail(403, 'not-allowed')
  }

  let source: MenuSource
  try {
    source = (await rpc(supabaseUrl, anon, 'get_menu_bundle', { p_slug: shopId }, token)) as MenuSource
    if (!source || typeof source !== 'object') throw new Error('empty')
  } catch {
    return fail(404, 'shop-not-found')
  }

  const mode = url.searchParams.get('mode') || ''
  const key = url.searchParams.get('key') || ''

  try {
    if (key) {
      const kept = printed.get(key)
      if (kept) return pdfResponse(kept.pdf, shopId)
    }
    const input = await menuInputFrom(source, shopId, url.origin)
    if (!input.sections.length) return fail(422, 'no-menu')
    const { pdf, pages, previews } = await buildMenuPdf(input, mode === 'preview')
    if (mode === 'preview') {
      const fresh = remember(pdf)
      return new Response(
        JSON.stringify({ pages: previews ?? [], key: fresh, filename: `${shopId}-menu-A3.pdf`, count: pages }),
        {
          status: 200,
          headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
        },
      )
    }
    return pdfResponse(pdf, shopId)
  } catch (error) {
    const message = error instanceof Error ? error.message : 'unknown'
    return fail(500, `render-failed: ${message}`)
  }
}
