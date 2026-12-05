/**
 * GET /api/menu-pdf?shop=<id>  ->  the shop's A3 menu as a PDF.
 *
 * Platform owner only, and checked here rather than only in the page: the caller's own token
 * is handed to the database, and the request stops unless `am_i_platform_admin()` answers
 * true for it. The menu itself is public data (it is the same menu the visitor sees), so the
 * gate is about who may print it, not about what it contains.
 */

import type { MenuSource } from '../src/lib/menuPdfServer'

export const config = { maxDuration: 60 }

/**
 * The headless browser unpacks the system libraries it needs (libnss3 and friends) for the
 * Lambda generation it recognises from this variable, and it only knows Node 20 and 22. This
 * deployment runs a newer Node on the same Amazon Linux 2023 image, so it is told so
 * explicitly, before the browser module is loaded; otherwise it unpacks the wrong set and
 * the launch fails on a missing libnss3.so.
 */
const envBefore = { exec: process.env.AWS_EXECUTION_ENV ?? '', js: process.env.AWS_LAMBDA_JS_RUNTIME ?? '' }
if (process.env.VERCEL || process.env.AWS_EXECUTION_ENV) {
  process.env.AWS_EXECUTION_ENV = 'AWS_Lambda_nodejs22.x'
}

/**
 * The menu renderer is imported when a sheet is actually asked for, not when the function
 * boots: it pulls in a headless browser, and a boot-time import of it is what turns any
 * problem with that dependency into an empty FUNCTION_INVOCATION_FAILED instead of a
 * message. Loaded this way, a failure is caught and reported.
 */
type Renderer = typeof import('../src/lib/menuPdfServer')

async function renderer(): Promise<Renderer> {
  // @ts-ignore generated bundle (scripts/bundle-renderer.mjs), no type declarations
  return (await import('./_menu-renderer.mjs')) as Renderer
}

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
  // Sent as a stream: a response held in memory is cut at 4.5 MB by the platform, and a menu
  // with full-resolution photos is larger than that. Streamed, the size is not limited.
  const CHUNK = 64 * 1024
  let offset = 0
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset >= pdf.byteLength) {
        controller.close()
        return
      }
      controller.enqueue(pdf.subarray(offset, offset + CHUNK))
      offset += CHUNK
    },
  })
  return new Response(body, {
    status: 200,
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `attachment; filename="${shopId}-menu-A3.pdf"`,
      'cache-control': 'no-store',
    },
  })
}

async function handle(request: Request): Promise<Response> {
  try {
    return await route(request)
  } catch (error) {
    // Anything unexpected still answers with a reason, so a failure in production is a
    // readable message rather than an empty server error.
    return fail(500, `crash: ${error instanceof Error ? error.message : 'unknown'}`)
  }
}

/**
 * Web-standard handler. A bare `export default function (request)` is read by the Node
 * runtime as the old (req, res) form, the returned Response is never written out and the
 * request just hangs until the platform times it out; `{ fetch }` is the form that takes a
 * Request and returns a Response.
 */
export default { fetch: handle }

async function route(request: Request): Promise<Response> {
  if (request.method !== 'GET') return fail(405, 'method-not-allowed')

  const url = new URL(request.url)

  // A one-line report of what this deployment can and cannot load, so a failure here says
  // which piece is missing instead of failing silently.
  if (url.searchParams.get('diag') === '1') {
    const report: Record<string, unknown> = {
      node: typeof process === 'undefined' ? 'unknown' : process.version,
      envBefore,
      envNow: process.env.AWS_EXECUTION_ENV ?? '',
      ld: process.env.LD_LIBRARY_PATH ?? '',
      region: typeof process === 'undefined' ? '' : process.env.VERCEL_REGION ?? '',
    }
    try {
      await renderer()
      report.renderer = 'ok'
    } catch (error) {
      report.renderer = 'fail'
      report.rendererError = error instanceof Error ? `${error.name}: ${error.message}` : String(error)
    }
    try {
      const chromium = (await import('@sparticuz/chromium')).default
      report.chromium = 'ok'
      report.chromiumPath = await chromium.executablePath()
    } catch (error) {
      report.chromium = 'fail'
      report.chromiumError = error instanceof Error ? `${error.name}: ${error.message}` : String(error)
    }
    try {
      const puppeteer = (await import('puppeteer-core')).default
      report.puppeteer = typeof puppeteer.launch === 'function' ? 'ok' : 'unexpected'
    } catch (error) {
      report.puppeteer = 'fail'
      report.puppeteerError = error instanceof Error ? `${error.name}: ${error.message}` : String(error)
    }
    return new Response(JSON.stringify(report), {
      status: 200,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
    })
  }
  // A 6 MB streamed answer, to show on the deployment itself that a response past the
  // platform's 4.5 MB limit gets through when it is streamed.
  if (url.searchParams.get('stream') === '1') {
    return pdfResponse(new Uint8Array(6 * 1024 * 1024), 'stream-test')
  }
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
    const { menuInputFrom, buildMenuPdf } = await renderer()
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
