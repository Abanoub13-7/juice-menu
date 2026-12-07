-- Undo 20261206234500_web_push.sql: no more push, no more subscriptions.
drop trigger if exists trg_notify_new_delivery_order on public.orders;
drop function if exists public.notify_new_delivery_order();
drop function if exists public.push_prune_endpoint(text, text);
drop function if exists public.push_subscriptions_for_shop(text, text);
drop function if exists public.push_vapid(text);
drop function if exists public.push_claim_order(text, uuid);
drop function if exists public.push_secret_ok(text);
drop function if exists public.is_shop_staff(text);
drop table if exists public.push_deliveries;
drop table if exists public.push_subscriptions;
drop table if exists public.push_config;
