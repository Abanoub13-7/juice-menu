/**
 * The deploy gate: the test shop's suite, run against one base URL.
 *
 * Against production it is a smoke test, not a staging gate: the staging project cannot be
 * built at the moment (see DEPLOY.md), so this is what runs until it can.
 *
 * Every write it makes lands in shop_id = 'test-lab' and in the two test logins
 * (test-owner@juicemenu.test, test-barista@juicemenu.test). It cleans that shop before it
 * starts and again when it ends, and prints the row counts at each step, so a run that
 * died halfway is cleaned by the next one. It exits non-zero on any failure.
 *
 * Run it through tests/suite.sh, which supplies the keys. See DEPLOY.md.
 */
import puppeteer from 'puppeteer-core'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const BASE = (process.env.BASE_URL || '').replace(/\/$/, '')
const SB = (process.env.VITE_SUPABASE_URL || '').replace(/\/$/, '')
const ANON = process.env.VITE_SUPABASE_ANON_KEY || ''
const SVC = process.env.SUPABASE_SERVICE_ROLE || ''
const BYPASS = process.env.VERCEL_BYPASS || ''
const SHOP = 'test-lab'
// The number the suite types into the guest form. It is the only marker the suite's own
// rows carry, so the cleanup can delete exactly those and leave any order a person placed
// in the test shop alone.
const SUITE_PHONE = '01000000009'
const OTHER_SHOP = process.env.OTHER_SHOP_SLUG || 'alharam'
const OWNER_EMAIL = 'test-owner@juicemenu.test'
const BARISTA_EMAIL = 'test-barista@juicemenu.test'
const AUTH_KEY = 'sb-' + SB.split('//')[1].split('.')[0] + '-auth-token'

if (!BASE || !SB || !ANON || !SVC) {
  console.error('suite: BASE_URL, VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE are required (see DEPLOY.md)')
  process.exit(2)
}

const results = []
const record = (name, ok, detail) => {
  results.push({ name, ok, detail })
  console.log((ok ? 'PASS ' : 'FAIL ') + name + ' :: ' + detail)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const svc = { apikey: SVC, Authorization: 'Bearer ' + SVC, 'Content-Type': 'application/json' }

/** A session for a test login, minted through the admin API: no password in the suite. */
async function mintSession(email) {
  const link = await fetch(`${SB}/auth/v1/admin/generate_link`, {
    method: 'POST',
    headers: svc,
    body: JSON.stringify({ type: 'magiclink', email }),
  })
  const token = await link.json()
  if (!token.hashed_token) throw new Error('generate_link failed for ' + email + ': ' + JSON.stringify(token).slice(0, 160))
  const verify = await fetch(`${SB}/auth/v1/verify`, {
    method: 'POST',
    headers: { apikey: ANON, 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'magiclink', token_hash: token.hashed_token }),
  })
  const session = await verify.json()
  if (!session.access_token) throw new Error('verify failed for ' + email + ': ' + JSON.stringify(session).slice(0, 160))
  return session
}

/** Every call that has to work, or the run fails. A failed read is never a zero. */
async function must(promise, what) {
  const res = await promise
  if (!res.ok) throw new Error(`${what}: HTTP ${res.status} ${(await res.text()).slice(0, 120)}`)
  return res
}

/** Rows in the shop, and rows the suite itself made. A read that fails fails the run. */
async function countRows() {
  const allRes = await must(fetch(`${SB}/rest/v1/orders?shop_id=eq.${SHOP}&select=id`, { headers: svc }), 'reading the shop orders')
  const all = await allRes.json()
  if (!Array.isArray(all)) throw new Error('reading the shop orders did not return a list')
  const mineRes = await must(fetch(`${SB}/rest/v1/orders?shop_id=eq.${SHOP}&customer_phone=eq.${SUITE_PHONE}&select=id`, { headers: svc }), 'reading the suite orders')
  const mine = await mineRes.json()
  if (!Array.isArray(mine)) throw new Error('reading the suite orders did not return a list')
  const ids = mine.map((row) => row.id)
  let items = 0
  if (ids.length) {
    const itemsRes = await must(fetch(`${SB}/rest/v1/order_items?order_id=in.(${ids.join(',')})&select=id`, { headers: svc }), 'reading the suite order items')
    const rows = await itemsRes.json()
    if (!Array.isArray(rows)) throw new Error('reading the suite order items did not return a list')
    items = rows.length
  }
  return { all: all.length, mine: ids.length, items }
}

/**
 * Deletes the suite's own rows and nothing else: an order a person placed in the test shop
 * survives a run. What that costs is stated where it is asserted - the suite can no longer
 * claim the shop is empty, only that it left nothing of its own behind.
 */
async function clean() {
  const idsRes = await must(fetch(`${SB}/rest/v1/orders?shop_id=eq.${SHOP}&customer_phone=eq.${SUITE_PHONE}&select=id`, { headers: svc }), 'reading the suite orders to clean')
  const rows = await idsRes.json()
  if (!Array.isArray(rows)) throw new Error('reading the suite orders to clean did not return a list')
  const list = rows.map((row) => row.id)
  if (list.length === 0) return
  await must(fetch(`${SB}/rest/v1/order_items?order_id=in.(${list.join(',')})`, { method: 'DELETE', headers: svc }), 'deleting the suite order items')
  await must(fetch(`${SB}/rest/v1/orders?id=in.(${list.join(',')})`, { method: 'DELETE', headers: svc }), 'deleting the suite orders')
}

/** The test shop's delivery switch, captured before the run and put back exactly. */
const DELIVERY_FIELDS = ['delivery_enabled', 'delivery_areas', 'delivery_hours', 'delivery_estimate', 'latitude', 'longitude']
const HOURS = {}
for (let d = 0; d < 7; d += 1) HOURS[String(d)] = { open: '00:00', close: '23:59' }

async function readDelivery() {
  const res = await must(fetch(`${SB}/rest/v1/shops?id=eq.${SHOP}&select=${DELIVERY_FIELDS.join(',')}`, { headers: svc }), 'reading the shop delivery settings')
  const rows = await res.json()
  if (!Array.isArray(rows) || rows.length !== 1) throw new Error('the test shop row was not returned')
  return rows[0]
}

async function writeDelivery(body) {
  await must(fetch(`${SB}/rest/v1/shops?id=eq.${SHOP}`, {
    method: 'PATCH',
    headers: { ...svc, Prefer: 'return=minimal' },
    body: JSON.stringify(body),
  }), 'writing the shop delivery settings')
}

/** The guest form only exists while the shop takes delivery. */
const DELIVERY_ON = {
  delivery_enabled: true,
  delivery_areas: [{ id: 'tl-area-1', name: 'تجربة', fee: 10, radius_km: 5, active: true }],
  delivery_hours: HOURS,
  delivery_estimate: '20-30 دقيقة',
  latitude: 30.0444,
  longitude: 31.2357,
}

const counts = async (label) => {
  const c = await countRows()
  console.log(`-- ${label}: orders in ${SHOP} ${c.all}, of them the suite's ${c.mine} (${c.items} items)`)
  return c
}

// ---------------------------------------------------------------- separation
const rpc = async (fn, body, token) => {
  const r = await fetch(`${SB}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: ANON, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  return { status: r.status, body: (await r.text()).slice(0, 160) }
}

// ---------------------------------------------------------------- browser
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome',
  headless: true,
  userDataDir: mkdtempSync(join(tmpdir(), 'suite-chrome-')),
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--window-size=430,932'],
})
async function open(session) {
  const page = await browser.newPage()
  await page.setViewport({ width: 390, height: 1000, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
  if (BYPASS) await page.setExtraHTTPHeaders({ 'x-vercel-protection-bypass': BYPASS })
  if (session) {
    const auth = {
      access_token: session.access_token,
      refresh_token: session.refresh_token,
      token_type: 'bearer',
      expires_in: session.expires_in,
      expires_at: Math.floor(Date.now() / 1000) + 3000,
      user: session.user,
    }
    await page.evaluateOnNewDocument((k, v) => { try { localStorage.setItem(k, v) } catch {} }, AUTH_KEY, JSON.stringify(auth))
  }
  return page
}
const text = (page) => page.evaluate(() => (document.body.innerText || '').replace(/\s+/g, ' '))
const dialogState = (page) => page.evaluate(() => {
  const d = document.querySelector('[role=dialog]')
  if (!d) return null
  const submit = Array.from(d.querySelectorAll('button')).find((x) => /تأكيد الطلب|أرسل الطلب/.test(x.innerText || ''))
  return {
    text: (d.innerText || '').replace(/\s+/g, ' '),
    submit: submit ? { disabled: submit.disabled } : null,
    token: (d.querySelector('input[name=cf-turnstile-response]') || {}).value || '',
  }
})

let rc = 1
let baselineDelivery = null
try {
  const owner = await mintSession(OWNER_EMAIL)
  const barista = await mintSession(BARISTA_EMAIL)
  record('the two test logins get a session', Boolean(owner.access_token && barista.access_token), 'minted through the admin API')

  await counts('before the clean')
  await clean()
  const base = await counts('at the baseline')
  // Weaker than it was, on purpose: the shop may hold orders a person placed, so the suite
  // asserts only that nothing of its own was left behind by an earlier run.
  record('no rows from an earlier suite run are left', base.mine === 0 && base.items === 0, JSON.stringify(base))
  baselineDelivery = await readDelivery()
  await writeDelivery(DELIVERY_ON)
  record('the test shop takes delivery for the run', true, 'delivery switched on, restored to the captured baseline at the end')

  // What is being served, before anything else: the site stamps the commit it was built
  // from, and the gate passes the candidate here. A deployment that answers a different
  // commit is a stale build, and testing it would prove nothing about the candidate.
  if (process.env.EXPECTED_COMMIT) {
    const res = await must(fetch(`${BASE}/build-commit.txt`, { headers: BYPASS ? { 'x-vercel-protection-bypass': BYPASS } : {} }), 'reading the served build commit')
    const served = (await res.text()).trim()
    record('the deployment serves the candidate commit', served === process.env.EXPECTED_COMMIT, `${served.slice(0, 7)} vs ${process.env.EXPECTED_COMMIT.slice(0, 7)}`)
  }

  // separation: one session, two shop ids, through the app's own RPC path
  const own = await rpc('get_menu_catalog_admin', { p_shop_id: SHOP }, owner.access_token)
  record('the admin RPC answers for the account own shop', own.status === 200, `${own.status} ${own.body.slice(0, 50)}`)
  const other = await rpc('get_menu_catalog_admin', { p_shop_id: OTHER_SHOP }, owner.access_token)
  record('the admin RPC refuses another shop for the same account', other.status !== 200 && /Not allowed/i.test(other.body), `${other.status} ${other.body.slice(0, 70)}`)
  const leak = await (await fetch(`${SB}/rest/v1/orders?shop_id=eq.${OTHER_SHOP}&select=id`, { headers: { apikey: ANON, Authorization: 'Bearer ' + owner.access_token } })).json()
  record('another shop orders read returns no rows', Array.isArray(leak) && leak.length === 0, JSON.stringify(leak).slice(0, 60))

  // the guest path
  const guest = await open(null)
  await guest.goto(`${BASE}/s/${SHOP}`, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await guest.evaluate(() => { try { localStorage.clear() } catch {} })
  await guest.reload({ waitUntil: 'domcontentloaded' })
  await sleep(5000)
  record('the guest sees the menu', (await text(guest)).includes('عصير مانجا تجربة'), 'menu text present')
  await guest.evaluate(() => { const r = document.querySelector('button[aria-expanded]'); if (r) r.click() })
  await sleep(800)
  const added = await guest.evaluate(() => {
    const b = Array.from(document.querySelectorAll('button[aria-label]')).find((x) => (x.getAttribute('aria-label') || '').includes('أضف'))
    if (!b) return false
    b.click()
    return true
  })
  await sleep(1200)
  const cart = await guest.evaluate(() => {
    const b = Array.from(document.querySelectorAll('button[aria-label]')).find((x) => (x.getAttribute('aria-label') || '').startsWith('طلبك'))
    return b ? b.getAttribute('aria-label') : ''
  })
  record('the guest puts an item in the cart', added && /طلبك: 1/.test(cart), cart || 'no cart button')
  await guest.evaluate(() => {
    const b = Array.from(document.querySelectorAll('button[aria-label]')).find((x) => (x.getAttribute('aria-label') || '').startsWith('طلبك'))
    if (b) b.click()
  })
  await sleep(1500)
  const form = await dialogState(guest)
  record('the order form offers delivery and pickup', Boolean(form && form.text.includes('توصيل') && form.text.includes('استلام من المحل')), form ? form.text.slice(0, 50) : 'no dialog')
  record('delivery asks for the address and shows the check', Boolean(form && form.text.includes('العنوان') && form.text.includes('التحقق')), form ? form.text.slice(-60) : 'no dialog')
  const picked = await guest.evaluate(() => {
    const d = document.querySelector('[role=dialog]')
    const b = d && Array.from(d.querySelectorAll('button')).find((x) => (x.innerText || '').trim() === 'استلام من المحل')
    if (!b) return false
    b.click()
    return true
  })
  await sleep(1200)
  const filled = await guest.evaluate(() => {
    const d = document.querySelector('[role=dialog]')
    if (!d) return 'no dialog'
    const t = Array.from(d.querySelectorAll('input')).filter((i) => i.type === 'text')
    if (t.length < 2) return 'text inputs: ' + t.length
    const set = (el, v) => {
      const s = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
      s.call(el, v)
      el.dispatchEvent(new Event('input', { bubbles: true }))
    }
    set(t[0], 'عميل تجربة')
    set(t[1], '01000000009')
    return 'ok'
  })
  await sleep(7000)
  const gate = await dialogState(guest)
  record('pickup takes a name and a phone', picked && filled === 'ok', filled)
  // The button answers a press now instead of sitting disabled and silent. What that does
  // depends on the check: an order placed when it passed, or the reason when it did not.
  // Either is a visible answer, which is the point.
  record('the send button answers a press', Boolean(gate && gate.submit && !gate.submit.disabled), gate && gate.submit ? `disabled=${gate.submit.disabled} token=${gate.token ? 'yes' : 'no'}` : 'no dialog')
  record('the guest is told why, with a retry', Boolean(gate && /التحقق مش راضي يظهر|مستنيين التحقق/.test(gate.text)), gate ? gate.text.slice(-70) : 'no dialog')
  const pressedSend = await guest.evaluate(() => {
    const d = document.querySelector('[role=dialog]')
    const b = d && Array.from(d.querySelectorAll('button')).find((x) => /أرسل الطلب|تأكيد الطلب/.test(x.innerText || ''))
    if (!b || b.disabled) return false
    b.click()
    return true
  })
  await sleep(2500)
  const afterPressUrl = guest.url()
  const afterPressText = await text(guest)
  const placed = /\/order(\/|$)/.test(afterPressUrl)
  record('pressing the send button does something visible', Boolean(pressedSend && (placed || /التحقق|مش هينفع|أقل من الحد/.test(afterPressText))), placed ? `order placed, now on ${afterPressUrl.replace(BASE, '')}` : afterPressText.slice(-80))

  // the console, the board, and another shop's console
  const ownerPage = await open(owner)
  await ownerPage.goto(`${BASE}/s/${SHOP}/admin/overview`, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await sleep(9000)
  const consoleText = await text(ownerPage)
  record('the owner console opens on its own shop', consoleText.includes('نظرة عامة') && !consoleText.includes('الشاشة دي لصاحب المحل'), consoleText.slice(0, 70))

  const board = await open(barista)
  await board.goto(`${BASE}/s/${SHOP}/barista`, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await sleep(9000)
  const boardText = await text(board)
  record('the barista board opens for the barista login', boardText.includes('لوحة الباريستا'), boardText.slice(0, 70))

  const stranger = await open(owner)
  await stranger.goto(`${BASE}/s/${OTHER_SHOP}/admin/overview`, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await sleep(9000)
  const strangerText = await text(stranger)
  const otherShopName = process.env.OTHER_SHOP_NAME || ''
  record('another shop console is refused', strangerText.includes('الشاشة دي لصاحب المحل'), strangerText.slice(0, 70))
  if (otherShopName) record('another shop name is not drawn', !strangerText.includes(otherShopName), otherShopName)

  // no network, on the shop this login does belong to
  const offline = await open(owner)
  await offline.setRequestInterception(true)
  offline.on('request', (req) => (req.url().includes('supabase.co') ? req.abort() : req.continue()))
  await offline.goto(`${BASE}/s/${SHOP}/admin/overview`, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await sleep(9000)
  const offlineText = await text(offline)
  record('with no network the screen says it is the saved copy', /مفيش نت|آخر حاجة وصلت|مش لايف/.test(offlineText) && !offlineText.includes('جارِ التحقق'), offlineText.slice(0, 70))
} catch (error) {
  record('the suite ran to the end', false, String(error && error.message).slice(0, 160))
} finally {
  await browser.close().catch(() => {})
  // The cleanup itself may fail, and then the run has failed: say so and still print the
  // summary, rather than dying with a stack trace that hides which assertion failed.
  try {
  await counts('after the run, before the clean')
  if (baselineDelivery) {
    try {
      await writeDelivery(baselineDelivery)
      const back = await readDelivery()
      const same = DELIVERY_FIELDS.every((k) => JSON.stringify(back[k]) === JSON.stringify(baselineDelivery[k]))
      record('the shop delivery settings are back as they were', same, same ? 'matches the captured baseline' : JSON.stringify(back).slice(0, 120))
    } catch (error) {
      record('the shop delivery settings are back as they were', false, String(error && error.message).slice(0, 120))
    }
  }
  await clean()
  const end = await counts('after the clean')
  record('the suite leaves nothing of its own behind', end.mine === 0 && end.items === 0, JSON.stringify(end))
  } catch (error) {
    record('the shop could not be cleaned', false, String(error && error.message).slice(0, 160))
  }
  const failed = results.filter((r) => !r.ok)
  console.log('SUMMARY ' + JSON.stringify({ total: results.length, passed: results.length - failed.length, failed: failed.length }))
  rc = failed.length === 0 ? 0 : 1
}
process.exit(rc)
