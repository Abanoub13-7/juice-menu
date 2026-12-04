/**
 * The shop this build serves.
 *
 * Right now the app is a single-tenant deployment for one shop, so the id is a
 * constant here instead of being scattered through the data layer. When a
 * second branch opens, this becomes the one place to read the shop from the
 * hostname or a build-time env var (VITE_SHOP_ID) and everything downstream
 * keeps working unchanged.
 *
 * Must match a row in `public.shops` — the server checks membership for it.
 */
export const DEFAULT_SHOP_ID = 'alharam'
