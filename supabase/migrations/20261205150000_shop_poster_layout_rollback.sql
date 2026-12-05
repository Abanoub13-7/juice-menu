-- Rollback for 20261205150000_shop_poster_layout.
begin;
drop function if exists public.platform_save_shop_poster_layout(text, jsonb);
drop function if exists public.platform_shop_poster_layout(text);
alter table public.shops drop column if exists poster_layout;
commit;
