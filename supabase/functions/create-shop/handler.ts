/**
 * The whole logic of the create-shop function, with no Deno and no Supabase
 * imports, so it can be tested with fake clients (see tests/function/).
 * index.ts is the thin Deno wrapper that supplies the real clients.
 */

export type ShopInput = {
  shop_id: string
  name_ar: string
  name_en?: string
  phone?: string
  address?: string
  copy_from?: string
  owner_email: string
}

export type Deps = {
  /** the caller behind the JWT, or null when the token is missing or invalid */
  getUser(jwt: string): Promise<{ id: string } | null>
  isPlatformAdmin(userId: string): Promise<boolean>
  /** creates an already-confirmed login; returns its id or a message */
  createUser(email: string, password: string): Promise<{ id: string } | { error: string }>
  deleteUser(userId: string): Promise<void>
  /** public.shop_create(...) called with the caller's own token, so its guard sees them */
  shopCreate(input: ShopInput, jwt: string): Promise<{ ok: true; data: unknown } | { ok: false; error: string }>
  makePassword(): string
}

export type Result = { status: number; body: Record<string, unknown> }

const SHOP_ID = /^[a-z0-9][a-z0-9-]{1,39}$/
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function str(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

export async function handleCreateShop(rawBody: unknown, jwt: string | null, deps: Deps): Promise<Result> {
  if (!jwt) return { status: 401, body: { error: 'unauthorized', message: 'Sign in first' } }

  const caller = await deps.getUser(jwt)
  if (!caller) return { status: 401, body: { error: 'unauthorized', message: 'Sign in first' } }

  if (!(await deps.isPlatformAdmin(caller.id))) {
    return { status: 403, body: { error: 'forbidden', message: 'This account cannot create shops' } }
  }

  if (typeof rawBody !== 'object' || rawBody === null || Array.isArray(rawBody)) {
    return { status: 400, body: { error: 'invalid', message: 'Send the shop as a JSON object' } }
  }

  const input = rawBody as Record<string, unknown>
  const shopId = str(input.shop_id).toLowerCase()
  const nameAr = str(input.name_ar)
  const ownerEmail = str(input.owner_email).toLowerCase()

  if (!SHOP_ID.test(shopId)) {
    return { status: 400, body: { error: 'bad_shop_id', message: 'Shop id must be 2-40 characters: lowercase letters, digits and dashes' } }
  }
  if (!nameAr) {
    return { status: 400, body: { error: 'bad_name', message: 'The Arabic name is required' } }
  }
  if (!EMAIL.test(ownerEmail)) {
    return { status: 400, body: { error: 'bad_email', message: 'Enter a valid email for the shop owner' } }
  }

  const shop: ShopInput = {
    shop_id: shopId,
    name_ar: nameAr,
    name_en: str(input.name_en) || undefined,
    phone: str(input.phone) || undefined,
    address: str(input.address) || undefined,
    copy_from: str(input.copy_from) || undefined,
    owner_email: ownerEmail,
  }

  const password = deps.makePassword()
  const created = await deps.createUser(ownerEmail, password)

  if ('error' in created) {
    const taken = /already|exists|registered/i.test(created.error)
    return {
      status: taken ? 409 : 400,
      body: {
        error: taken ? 'email_taken' : 'user_failed',
        message: taken
          ? 'There is already a login with this email. Add it to the shop from the staff screen instead.'
          : created.error,
      },
    }
  }

  const result = await deps.shopCreate(shop, jwt)
  if (result.ok === false) {
    // nothing half-created: the login we just made goes away with the failed shop
    await deps.deleteUser(created.id)
    // shop_create refuses with this when the call reached it without the caller's identity.
    // That is our bug, not theirs, so say "sign in again" rather than "the shop failed".
    if (/authentication required/i.test(result.error)) {
      return {
        status: 401,
        body: { error: 'unauthorized', message: 'The server could not confirm who is calling. Sign in again.' },
      }
    }
    return { status: 400, body: { error: 'shop_failed', message: result.error } }
  }

  return {
    status: 200,
    body: {
      shop_id: shopId,
      owner_email: ownerEmail,
      password,
      password_notice: 'Shown once. Copy it now; it cannot be shown again.',
      shop: result.data,
    },
  }
}
