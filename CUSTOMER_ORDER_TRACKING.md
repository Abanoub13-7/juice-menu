# Customer order recovery (24 hours)

The menu stores a list of recent order recovery references in the customer's browser `localStorage`. The tracking route does not expose the secret token in the URL, and the customer-facing share-link/QR controls have been removed so the recovery token is not deliberately shared. The tracking route does not expose the secret token in the URL, and the customer-facing share-link/QR controls have been removed so the recovery token is not deliberately shared. Each entry contains only the unguessable order token, display code, creation time, and expiry time. Order details and live status continue to come from Supabase; no tracking table is added.

## Supabase deployment

Apply `supabase/migrations/20261025_customer_order_tracking_expiry.sql` to the same Supabase project used by the app (for example, paste and run it in Supabase SQL Editor). This updates `get_order_by_token(uuid)` so it returns an order only when `created_at` is within the last 24 hours. Without this migration, the browser UI will expire local entries, but a copied/old URL could still call the previous RPC implementation.

The same expiry condition is included in `supabase/schema.sql` for fresh database setup.

## Behavior

- After a successful order creation, its recovery reference is saved locally.
- Multiple orders can be restored from the same browser for 24 hours from each order's creation time.
- The menu removes expired local entries when it is opened/refocused.
- The order status is fetched from Supabase, not treated as authoritative local data. This is device/browser-profile recovery, not identity verification: anyone with access to the same unlocked browser profile can view its locally stored orders. This is device/browser-profile recovery, not identity verification: anyone with access to the same unlocked browser profile can view its locally stored orders.
- Storage failures do not prevent order creation.
