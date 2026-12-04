# Multi-shop design (one database, many shops)

## The rule
Every shop-owned row carries `shop_id`: `orders`, `menu_catalog`, `menu_categories`,
`menu_addons`, `shop_members`. Every function that reads or writes them takes the shop id
and checks it.

## Who may do what
- Customers (not signed in): read the menu of one active shop, place an order in it,
  open an order by its secret token. Nothing else.
- Staff: a row in `shop_members (shop_id, user_id, role)`.
  - `barista`: see and advance the orders of that shop, and the daily report.
  - `admin`: the same, plus the menu editor and a read-only view of the staff list.
  - `owner`: the same, plus adding and removing staff and changing roles.
- The token role `admin` (JWT `app_metadata.role`) is global and does NOT give access to any
  shop by itself. Since batch 6 every staff function calls
  `assert_shop_member(shop_id, roles)`.
- The browser roles cannot read the shop tables directly (batch 3 lock). All access goes
  through the functions.
- A wrong shop, a missing order and a different shop's order give the same error text, so
  the error does not reveal what exists in another shop.

## Platform admins (who may create a shop)
`public.platform_admins (user_id, note)` holds the accounts allowed to call
`shop_create`. It has RLS on, no policy, and no grant to `anon`/`authenticated`, so it is
readable only inside the functions. Today it holds one row: the platform owner's account.
`am_i_platform_admin()` is the safe way for the app to ask "should I show the create-shop
button", and it is the only thing the browser can learn from that table.

## Accounts are created outside SQL
A login is never created by a database function. Creating one means writing into Supabase's
`auth` schema, which is managed by Supabase, so it happens through the Auth Admin API:
- the `create-shop` Edge Function (supabase/functions/create-shop) with
  `email_confirm: true` and a generated password, or
- the same call by hand from a trusted machine for the first shop.
`shop_create`, `staff_add` and `staff_list` only ever attach or list accounts that already
exist. Both refuse an email that has no account, and one whose email is not confirmed.

## Adding a shop
From the app: `/shops/new` (platform admin only) calls the `create-shop` function, which
creates the auth user, then calls `shop_create` in one transaction (shop row, first owner,
copy of another shop's menu). If `shop_create` fails, the function deletes the account it
just made, so nothing is left half-created. The generated password is returned once and
never stored or logged.

By hand, without the app: `scripts/create_shop.sql` (menu copy only, the account must exist)
or the same two steps through the API.

## Rules for any new function
1. Take `p_shop_id`. Do not rely on a default for anything new.
2. Staff function: first line `perform public.assert_shop_member(p_shop_id, array['owner','admin']);`
   (add `'barista'` for order handling, use `array['owner']` for staff changes).
3. Filter every table by `shop_id = p_shop_id`.
4. Run `scripts/check-tenant-scope.sql`, then the leak test (`docs/LEAK_TEST.md`).

## Known, accepted
- Functions still have `p_shop_id DEFAULT 'alharam'` so an old cached browser build keeps
  working. Remove it only in a later, separate step.
- Leaked-password protection (HaveIBeenPwned) is a Pro-plan feature and is off; every
  password the app generates is a random 20 characters instead, and the minimum length is 10.
