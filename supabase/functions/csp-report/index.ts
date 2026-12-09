/**
 * csp-report: the collection point for Content-Security-Policy reports while the
 * policy runs in report-only mode.
 *
 * Browsers post here with no credentials and no CORS preflight, so this function
 * takes no auth and never echoes anything back. It accepts both wire formats
 * (the legacy `application/csp-report` object and the newer
 * `application/reports+json` array), keeps the fields that matter, and stores the
 * original beside them so nothing is lost when a browser sends something new.
 */
import { createClient } from 'npm:@supabase/supabase-js@2'

const CORS = {
  'Access-Control-Allow-Origin': 'https://juice-menu-eight.vercel.app',
  'Access-Control-Allow-Headers': 'content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function envKey(single: string, group: string): string {
  const direct = Deno.env.get(single)
  if (direct) return direct
  const grouped = Deno.env.get(group)
  if (grouped) {
    try {
      const parsed = JSON.parse(grouped) as Record<string, string>
      if (parsed.default) return parsed.default
    } catch {
      // fall through
    }
  }
  throw new Error(`${single} is not available in this function`)
}

const service = createClient(Deno.env.get('SUPABASE_URL')!, envKey('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS'), {
  auth: { persistSession: false },
})

type Row = {
  document_uri: string | null
  blocked_uri: string | null
  violated_directive: string | null
  effective_directive: string | null
  disposition: string | null
  source_file: string | null
  line_number: number | null
  raw: unknown
}

const cut = (value: unknown, max = 900): string | null => {
  if (typeof value !== 'string') return null
  return value.length > max ? `${value.slice(0, max)}…` : value
}

function fromLegacy(body: Record<string, unknown>): Row | null {
  const report = (body['csp-report'] ?? body) as Record<string, unknown>
  if (!report || typeof report !== 'object') return null
  const line = Number(report['line-number'])
  return {
    document_uri: cut(report['document-uri']),
    blocked_uri: cut(report['blocked-uri']),
    violated_directive: cut(report['violated-directive']),
    effective_directive: cut(report['effective-directive'] ?? report['violated-directive']),
    disposition: cut(report.disposition ?? 'report'),
    source_file: cut(report['source-file']),
    line_number: Number.isFinite(line) ? line : null,
    raw: report,
  }
}

function fromReporting(body: unknown): Row[] {
  if (!Array.isArray(body)) return []
  return body
    .map((entry) => {
      const item = entry as Record<string, unknown>
      const payload = (item.body ?? {}) as Record<string, unknown>
      if (!payload || typeof payload !== 'object') return null
      const line = Number(payload.lineNumber)
      return {
        document_uri: cut(payload.documentURL ?? payload.documentUri),
        blocked_uri: cut(payload.blockedURL ?? payload.blockedUri),
        violated_directive: cut(payload.effectiveDirective),
        effective_directive: cut(payload.effectiveDirective),
        disposition: cut(item.type ?? 'report'),
        source_file: cut(payload.sourceFile),
        line_number: Number.isFinite(line) ? line : null,
        raw: item,
      } as Row
    })
    .filter((row): row is Row => row !== null)
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return new Response(null, { status: 405, headers: CORS })
  let rows: Row[] = []
  try {
    const text = await req.text()
    if (text.length > 200_000) return new Response(null, { status: 204, headers: CORS })
    const body = JSON.parse(text)
    if (Array.isArray(body)) rows = fromReporting(body)
    else {
      const row = fromLegacy(body as Record<string, unknown>)
      if (row) rows = [row]
    }
  } catch {
    return new Response(null, { status: 204, headers: CORS })
  }
  if (rows.length) {
    // A page that trips one rule a thousand times is one finding, not a thousand rows.
    await service.from('csp_reports').insert(rows.slice(0, 20))
  }
  return new Response(null, { status: 204, headers: CORS })
})
