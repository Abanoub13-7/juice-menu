-- 20261204300000_shop_theme_overrides_rollback.sql
--
-- Undoes 20261204300000_shop_theme_overrides.sql: the two functions go back to the shape
-- they had after 20261204290000_shop_theme.sql, and the column is dropped, which throws
-- away every hand-set colour. Run it only when you mean to lose those.
begin;

drop function if exists public.get_shop_by_slug(text);
create function public.get_shop_by_slug(p_slug text)
returns table(
  id text, name_ar text, name_en text, description text,
  phone text, whatsapp text, address text, map_url text,
  latitude numeric, longitude numeric, timezone text, currency text, currency_label text,
  brand_color text, logo_url text, cover_url text
)
language sql
security definer
set search_path to ''
as $function$
  select s.id, s.name_ar, s.name_en, s.description,
         s.phone, s.whatsapp, s.address, s.map_url,
         s.latitude, s.longitude,
         s.timezone, s.currency, s.currency_label,
         s.brand_color, s.logo_url, s.cover_url
  from public.shops as s
  where s.id = p_slug
    and s.is_active;
$function$;
revoke all on function public.get_shop_by_slug(text) from public;
grant execute on function public.get_shop_by_slug(text) to anon, authenticated, service_role;

drop function if exists public.platform_set_shop_theme(text, text, text, text, jsonb);
create function public.platform_set_shop_theme(
  p_shop_id text,
  p_brand_color text default null,
  p_logo_url text default null,
  p_cover_url text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_color text := nullif(btrim(coalesce(p_brand_color, '')), '');
  v_logo text := nullif(btrim(coalesce(p_logo_url, '')), '');
  v_cover text := nullif(btrim(coalesce(p_cover_url, '')), '');
  v_exists text;
begin
  perform public.assert_platform_admin();
  if v_color is not null and v_color !~ '^#[0-9A-Fa-f]{6}$' then
    raise exception 'bad_color' using hint = '#RRGGBB';
  end if;
  if v_logo is not null and v_logo not like 'https://%' then
    raise exception 'bad_logo_url' using hint = 'https only';
  end if;
  if v_cover is not null and v_cover not like 'https://%' then
    raise exception 'bad_cover_url' using hint = 'https only';
  end if;
  select s.id into v_exists from public.shops s where s.id = p_shop_id for update;
  if v_exists is null then
    raise exception 'shop_not_found';
  end if;
  update public.shops
     set brand_color = lower(v_color), logo_url = v_logo, cover_url = v_cover, updated_at = now()
   where id = p_shop_id;
  return jsonb_build_object(
    'shop_id', p_shop_id, 'brand_color', lower(v_color),
    'logo_url', v_logo, 'cover_url', v_cover
  );
end;
$function$;
revoke all on function public.platform_set_shop_theme(text, text, text, text) from public, anon;
grant execute on function public.platform_set_shop_theme(text, text, text, text) to authenticated, service_role;

drop function if exists public.platform_shop_theme_state();
create function public.platform_shop_theme_state()
returns table (shop_id text, brand_color text, logo_url text, cover_url text)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
begin
  perform public.assert_platform_admin();
  return query
    select s.id, s.brand_color, s.logo_url, s.cover_url
      from public.shops s
     order by s.id;
end;
$function$;
revoke all on function public.platform_shop_theme_state() from public, anon;
grant execute on function public.platform_shop_theme_state() to authenticated, service_role;

alter table public.shops drop constraint if exists shops_theme_overrides_shape;
alter table public.shops drop column if exists theme_overrides;

commit;
