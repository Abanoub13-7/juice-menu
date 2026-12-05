-- Saves the arrangement the shop owner makes in the QR poster editor, per shop, so the
-- editor opens where he left it. One nullable jsonb column plus a read and a write RPC,
-- both behind the same platform-admin guard as the rest of the platform surface.
begin;

alter table public.shops
  add column if not exists poster_layout jsonb;

comment on column public.shops.poster_layout is
  'The QR poster editor arrangement saved by the platform admin: element positions, sizes, arc and rotation.';

create or replace function public.platform_shop_poster_layout(p_shop_id text)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_layout jsonb;
begin
  perform public.assert_platform_admin();
  select s.poster_layout into v_layout from public.shops s where s.id = p_shop_id;
  if not found then
    raise exception 'Shop not found';
  end if;
  return v_layout;
end;
$function$;

create or replace function public.platform_save_shop_poster_layout(p_shop_id text, p_layout jsonb)
returns void
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
begin
  perform public.assert_platform_admin();
  if p_layout is not null and jsonb_typeof(p_layout) <> 'object' then
    raise exception 'Layout must be an object';
  end if;
  update public.shops set poster_layout = p_layout where id = p_shop_id;
  if not found then
    raise exception 'Shop not found';
  end if;
end;
$function$;

revoke execute on function public.platform_shop_poster_layout(text) from public;
revoke execute on function public.platform_save_shop_poster_layout(text, jsonb) from public;
grant execute on function public.platform_shop_poster_layout(text) to authenticated, service_role;
grant execute on function public.platform_save_shop_poster_layout(text, jsonb) to authenticated, service_role;

commit;
