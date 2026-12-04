# Multi-shop design (one database, many shops)

## The rule
Every shop-owned row carries `shop_id`: `orders`, `menu_catalog`, `menu_categories`,
`menu_addons`, `shop_members`. Every function that reads or writes them takes the shop id
and checks it.

## Who may do what
- Customers (not signed in): read the menu of one active shop, place an order in it,
  open an order by its secret token. Nothing else.
- Staff: a row in `shop_members (shop_id, user_id, role)`.
  - `barista`: see and advance the orders of that shop.
  - `admin`, `owner`: also edit that shop's menu and delete its completed orders.
- The token role `admin` (JWT `app_metadata.role`) is global and does NOT give access to any
  shop by itself. Since batch 6 every staff function calls
  `assert_shop_member(shop_id, roles)`. Before batch 6, 18 functions only checked the global
  role (see `supabase/migrations/20261204200000_admin_requires_shop_membership.sql`).
- The browser roles cannot read the shop tables directly (batch 3 lock). All access goes
  through the functions.
- A wrong shop, a missing order and a different shop's order give the same error text, so
  the error does not reveal what exists in another shop.

## Adding a shop
Run `scripts/create_shop.sql` in the SQL Editor (edit the 7 values). The staff user must
already exist in Supabase Authentication.

## Rules for any new function
1. Take `p_shop_id`. Do not rely on a default for anything new.
2. Staff function: first line `perform public.assert_shop_member(p_shop_id, array['owner','admin']);`
   (add `'barista'` for order handling).
3. Filter every table by `shop_id = p_shop_id`.
4. Run `scripts/check-tenant-scope.sql`, then the leak test (`docs/LEAK_TEST.md`).

## Known, accepted
- Functions still have `p_shop_id DEFAULT 'alharam'` so an old cached browser build keeps
  working. Remove it only in a later, separate step.
- Stale cached browser builds are the reason; there is no other use of the default.
