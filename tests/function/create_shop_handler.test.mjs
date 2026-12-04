// Tests for the create-shop handler, with fake clients. No network, no Supabase.
// Run: tests/function/run.sh   (compiles handler.ts with tsc, then runs this file)
import assert from 'node:assert/strict'
const { handleCreateShop } = await import(process.env.FN_HANDLER || '/tmp/fn-build/handler.js')

const PLATFORM_ADMIN = 'platform-admin-id'
const OTHER_USER = 'some-owner-id'

function makeDeps(overrides = {}) {
  const calls = { getUser: [], isPlatformAdmin: [], createUser: [], deleteUser: [], shopCreate: [], shopCreateJwt: [] }
  const deps = {
    async getUser(jwt) {
      calls.getUser.push(jwt)
      if (jwt === 'good-admin' || jwt === 'good-other') return { id: jwt === 'good-admin' ? PLATFORM_ADMIN : OTHER_USER }
      return null
    },
    async isPlatformAdmin(uid) {
      calls.isPlatformAdmin.push(uid)
      return uid === PLATFORM_ADMIN
    },
    async createUser(email, password) {
      calls.createUser.push({ email, password })
      return { id: 'new-user-id' }
    },
    async deleteUser(uid) {
      calls.deleteUser.push(uid)
    },
    async shopCreate(input, jwt) {
      calls.shopCreate.push(input)
      calls.shopCreateJwt.push(jwt)
      return { ok: true, data: { shop_id: input.shop_id, categories: 15, products: 609, addons: 4 } }
    },
    makePassword() {
      return 'Generated-Pass-1234567'
    },
    ...overrides,
  }
  return { deps, calls }
}

const good = {
  shop_id: 'giza',
  name_ar: 'سويت درينك الجيزة',
  name_en: 'Sweet Drink Giza',
  phone: '01000000000',
  address: 'عنوان',
  copy_from: 'alharam',
  owner_email: 'Owner@Example.com',
}

const cases = []
function test(name, fn) {
  cases.push({ name, fn })
}

test('no token is refused before anything else', async () => {
  const { deps, calls } = makeDeps()
  const r = await handleCreateShop(good, null, deps)
  assert.equal(r.status, 401)
  assert.equal(calls.createUser.length, 0)
})

test('an invalid token is refused', async () => {
  const { deps, calls } = makeDeps()
  const r = await handleCreateShop(good, 'bad', deps)
  assert.equal(r.status, 401)
  assert.equal(calls.shopCreate.length, 0)
})

test('a signed-in shop owner who is not the platform admin is refused', async () => {
  const { deps, calls } = makeDeps()
  const r = await handleCreateShop(good, 'good-other', deps)
  assert.equal(r.status, 403)
  assert.equal(calls.createUser.length, 0)
})

test('a bad shop id is refused before any account is created', async () => {
  const { deps, calls } = makeDeps()
  const r = await handleCreateShop({ ...good, shop_id: 'Giza Shop!' }, 'good-admin', deps)
  assert.equal(r.status, 400)
  assert.equal(r.body.error, 'bad_shop_id')
  assert.equal(calls.createUser.length, 0)
})

test('a missing Arabic name is refused', async () => {
  const { deps, calls } = makeDeps()
  const r = await handleCreateShop({ ...good, name_ar: '   ' }, 'good-admin', deps)
  assert.equal(r.status, 400)
  assert.equal(r.body.error, 'bad_name')
  assert.equal(calls.createUser.length, 0)
})

test('a bad owner email is refused', async () => {
  const { deps, calls } = makeDeps()
  const r = await handleCreateShop({ ...good, owner_email: 'not-an-email' }, 'good-admin', deps)
  assert.equal(r.status, 400)
  assert.equal(r.body.error, 'bad_email')
  assert.equal(calls.createUser.length, 0)
})

test('an email that already has a login stops with 409 and creates no shop', async () => {
  const { deps, calls } = makeDeps({
    async createUser() {
      return { error: 'A user with this email address has already been registered' }
    },
  })
  const r = await handleCreateShop(good, 'good-admin', deps)
  assert.equal(r.status, 409)
  assert.equal(r.body.error, 'email_taken')
  assert.equal(calls.shopCreate.length, 0)
})

test('a failed shop deletes the login it just created', async () => {
  const { deps, calls } = makeDeps({
    async shopCreate() {
      return { ok: false, error: 'A shop with id "giza" already exists' }
    },
  })
  const r = await handleCreateShop(good, 'good-admin', deps)
  assert.equal(r.status, 400)
  assert.equal(r.body.error, 'shop_failed')
  assert.deepEqual(calls.deleteUser, ['new-user-id'])
})

test('the happy path creates the login, the shop, and returns the password once', async () => {
  const { deps, calls } = makeDeps()
  const r = await handleCreateShop(good, 'good-admin', deps)
  assert.equal(r.status, 200)
  assert.equal(r.body.shop_id, 'giza')
  assert.equal(r.body.owner_email, 'owner@example.com')
  assert.equal(r.body.password, 'Generated-Pass-1234567')
  assert.match(String(r.body.password_notice), /once/i)
  assert.deepEqual(calls.createUser, [{ email: 'owner@example.com', password: 'Generated-Pass-1234567' }])
  assert.equal(calls.shopCreate.length, 1)
  assert.equal(calls.shopCreate[0].copy_from, 'alharam')
  assert.equal(calls.deleteUser.length, 0)
  assert.deepEqual(r.body.shop, { shop_id: 'giza', categories: 15, products: 609, addons: 4 })
})

test('an empty copy_from becomes "no menu copy", not an empty string', async () => {
  const { deps, calls } = makeDeps()
  await handleCreateShop({ ...good, copy_from: '' }, 'good-admin', deps)
  assert.equal(calls.shopCreate[0].copy_from, undefined)
})

test('a non-object body is refused', async () => {
  const { deps } = makeDeps()
  for (const body of [null, 'text', 42, [good]]) {
    const r = await handleCreateShop(body, 'good-admin', deps)
    assert.equal(r.status, 400, `body ${JSON.stringify(body)}`)
    assert.equal(r.body.error, 'invalid')
  }
})

test('the password never appears in an error response', async () => {
  const { deps } = makeDeps({
    async shopCreate() {
      return { ok: false, error: 'boom' }
    },
  })
  const r = await handleCreateShop(good, 'good-admin', deps)
  assert.equal(JSON.stringify(r.body).includes('Generated-Pass-1234567'), false)
})

test('the shop is created with the caller own token, not the service role', async () => {
  const { deps, calls } = makeDeps()
  const r = await handleCreateShop(good, 'good-admin', deps)
  assert.equal(r.status, 200)
  assert.deepEqual(calls.shopCreateJwt, ['good-admin'])
})

test('a shop_create that lost the caller identity comes back as 401, not a shop failure', async () => {
  const { deps, calls } = makeDeps({
    async shopCreate() {
      return { ok: false, error: 'Authentication required' }
    },
  })
  const r = await handleCreateShop(good, 'good-admin', deps)
  assert.equal(r.status, 401)
  assert.equal(r.body.error, 'unauthorized')
  assert.match(String(r.body.message), /sign in again/i)
  assert.deepEqual(calls.deleteUser, ['new-user-id'])
})

let failed = 0
for (const c of cases) {
  try {
    await c.fn()
    console.log(`PASS  ${c.name}`)
  } catch (err) {
    failed++
    console.log(`FAIL  ${c.name}`)
    console.log(`      ${err && err.message}`)
  }
}
console.log(`\n${cases.length - failed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
