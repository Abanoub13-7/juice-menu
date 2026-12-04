-- 20261204300000_shop_theme_overrides.sql
--
-- Let the platform admin set every colour the theme panel shows, per shop, instead of
-- only the one brand colour the rest are derived from. Additive.
--
-- What it adds:
--   * shops.theme_overrides - a jsonb object of token -> #RRGGBB, or null. Null (and an
--     empty object) means "derive everything from brand_color", which is exactly what
--     every shop does today, so a shop that never opens the panel renders unchanged;
--   * get_shop_by_slug carries the new column (dropped and recreated; the only reader is
--     the public menu page);
--   * platform_set_shop_theme() takes the overrides as a fifth argument and validates them
--     (known token names only, each value #RRGGBB) so a bad write cannot reach the menu;
--   * platform_shop_theme_state() returns them, so the panel opens on the saved values.
--
-- The editable tokens are the swatches the panel shows:
--   brand-29  أغمق          brand-17  غامق جدًا     brand-94  فاتح
--   brand-82  حدود          ink       النص          accent    التمييز
--   accent-74 تمييز فاتح    paper     الخلفية       line      الفواصل
--   frame     الإطار
-- brand_color stays the seed that fills in everything not listed here. on-hero (the text
-- on the dark hero panel) is deliberately not editable: it is chosen for contrast so the
-- hero can never end up unreadable.
--
-- No row of existing data is touched and every column added is nullable. Safe to run twice.
-- Rollback: supabase/rollback/20261204300000_shop_theme_overrides_rollback.sql

begin;

-- ---------------------------------------------------------------------------
-- A. the overrides on the shop. Null = derive everything, which is today's look.
-- ---------------------------------------------------------------------------
alter table public.shops add column if not exists theme_overrides jsonb;

alter table public.shops drop constraint if exists shops_theme_overrides_shape;
alter table public.shops add constraint shops_theme_overrides_shape
  check (
    theme_overrides is null
    or (jsonb_typeof(theme_overrides) = 'object' and length(theme_overrides::text) <= 2000)
  );

comment on column public.shops.theme_overrides is
  'Colour tokens set by hand: {"brand-29":"#123456", ...}. Null = derive every token from brand_color.';

-- ---------------------------------------------------------------------------
-- B. the customer menu reads them. Recreated to carry one more column.
-- ---------------------------------------------------------------------------
drop function if exists public.get_shop_by_slug(text);
create function public.get_shop_by_slug(p_slug text)
returns table(
  id text,
  name_ar text,
  name_en text,
  description text,
  phone text,
  whatsapp text,
  address text,
  map_url text,
  latitude numeric,
  longitude numeric,
  timezone text,
  currency text,
  currency_label text,
  brand_color text,
  logo_url text,
  cover_url text,
  theme_overrides jsonb
)
language sql
security definer
set search_path to ''
as $function$
  select s.id, s.name_ar, s.name_en, s.description,
         s.phone, s.whatsapp, s.address, s.map_url,
         s.latitude, s.longitude,
         s.timezone, s.currency, s.currency_label,
         s.brand_color, s.logo_url, s.cover_url,
         s.theme_overrides
  from public.shops as s
  where s.id = p_slug
    and s.is_active;
$function$;

revoke all on function public.get_shop_by_slug(text) from public;
grant execute on function public.get_shop_by_slug(text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- C. the platform admin sets the colour, the logo, the cover and the overrides in one
--    call. Sending null clears that value, so one call is one save of the whole panel.
--    A fifth argument means the four-argument version must go, or PostgREST cannot pick
--    between the overloads.
-- ---------------------------------------------------------------------------
drop function if exists public.platform_set_shop_theme(text, text, text, text);

create or replace function public.platform_set_shop_theme(
  p_shop_id text,
  p_brand_color text default null,
  p_logo_url text default null,
  p_cover_url text default null,
  p_theme_overrides jsonb default null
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
  v_over jsonb := nullif(p_theme_overrides, '{}'::jsonb);
  v_exists text;
  v_bad text;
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

  -- every override must be a token the menu actually reads, with a real colour on it
  if v_over is not null then
    if jsonb_typeof(v_over) <> 'object' then
      raise exception 'bad_theme_overrides' using hint = 'json object of token -> #RRGGBB';
    end if;
    select e.key into v_bad
      from jsonb_each(v_over) as e
     where e.key not in (
             'brand-29', 'brand-17', 'brand-94', 'brand-82',
             'ink', 'accent', 'accent-74', 'paper', 'line', 'frame'
           )
        or jsonb_typeof(e.value) <> 'string'
        or (e.value #>> '{}') !~ '^#[0-9A-Fa-f]{6}$'
     limit 1;
    if v_bad is not null then
      raise exception 'bad_theme_override:%', v_bad using hint = 'known token -> #RRGGBB';
    end if;
    v_over := lower(v_over::text)::jsonb;
  end if;

  select s.id into v_exists from public.shops s where s.id = p_shop_id for update;
  if v_exists is null then
    raise exception 'shop_not_found';
  end if;

  update public.shops
     set brand_color = lower(v_color),
         logo_url = v_logo,
         cover_url = v_cover,
         theme_overrides = v_over,
         updated_at = now()
   where id = p_shop_id;

  return jsonb_build_object(
    'shop_id', p_shop_id,
    'brand_color', lower(v_color),
    'logo_url', v_logo,
    'cover_url', v_cover,
    'theme_overrides', v_over
  );
end;
$function$;

revoke all on function public.platform_set_shop_theme(text, text, text, text, jsonb) from public, anon;
grant execute on function public.platform_set_shop_theme(text, text, text, text, jsonb) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- D. the dashboard reads every shop's colour, logo, cover and overrides in one call.
-- ---------------------------------------------------------------------------
drop function if exists public.platform_shop_theme_state();
create function public.platform_shop_theme_state()
returns table (shop_id text, brand_color text, logo_url text, cover_url text, theme_overrides jsonb)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
begin
  perform public.assert_platform_admin();

  return query
    select s.id, s.brand_color, s.logo_url, s.cover_url, s.theme_overrides
      from public.shops s
     order by s.id;
end;
$function$;

revoke all on function public.platform_shop_theme_state() from public, anon;
grant execute on function public.platform_shop_theme_state() to authenticated, service_role;

commit;
