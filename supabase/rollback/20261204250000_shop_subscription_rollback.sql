-- Rollback for 20261204250000_shop_subscription.sql
-- Removes the subscription state, its history and the order refusal. No shop row is touched.

drop trigger if exists orders_refuse_suspended_shop on public.orders;
drop function if exists public.orders_refuse_suspended_shop();
drop function if exists public.get_shop_state_by_slug(text);
drop function if exists public.platform_shop_subscription_history(text);
drop function if exists public.platform_shop_subscription_state();
drop function if exists public.platform_set_shop_subscription(text, text, text);
drop table if exists public.shop_subscription_events;
alter table public.shops drop constraint if exists shops_subscription_status_check;
alter table public.shops drop column if exists subscription_note;
alter table public.shops drop column if exists subscription_changed_by;
alter table public.shops drop column if exists subscription_changed_at;
alter table public.shops drop column if exists subscription_status;
