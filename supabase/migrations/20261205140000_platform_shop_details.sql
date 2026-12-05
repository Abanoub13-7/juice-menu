-- The shop's own details, readable and editable from the platform dashboard.
--
-- What it adds: two functions, nothing else.
--   * platform_shop_details(p_shop_id): the editable fields of one shop as jsonb.
--   * platform_update_shop(p_shop_id, p_patch): writes only the whitelisted keys below,
--     trims them, stores an empty string as NULL, and returns the shop's details after the
--     write. A blank Arabic name is refused, because every page falls back to it, and so
--     are a blank timezone, currency or currency label (those columns are not nullable),
--     and a latitude or longitude that is not a number.
-- Both are platform admin only (assert_platform_admin). No table, column or existing
-- function is touched, and no grant is widened.
-- Rollback: supabase/rollback/20261205140000_platform_shop_details_rollback.sql

begin;

create or replace function public.platform_shop_details(p_shop_id text)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  result jsonb;
begin
  perform public.assert_platform_admin();

  select jsonb_build_object(
    'id', s.id,
    'name_ar', s.name_ar,
    'name_en', s.name_en,
    'description', s.description,
    'description_en', s.description_en,
    'address', s.address,
    'address_en', s.address_en,
    'phone', s.phone,
    'whatsapp', s.whatsapp,
    'map_url', s.map_url,
    'timezone', s.timezone,
    'currency', s.currency,
    'currency_label', s.currency_label,
    'latitude', s.latitude,
    'longitude', s.longitude,
    'is_active', s.is_active
  )
  into result
  from public.shops as s
  where s.id = p_shop_id;

  return result;
end;
$function$;

create or replace function public.platform_update_shop(p_shop_id text, p_patch jsonb)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  allowed text[] := array[
    'name_ar','name_en','description','description_en',
    'address','address_en','phone','whatsapp','map_url',
    'timezone','currency','currency_label','latitude','longitude'
  ];
  bad text;
begin
  perform public.assert_platform_admin();

  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    raise exception 'patch must be an object';
  end if;

  select key into bad from jsonb_object_keys(p_patch) as key
   where not (key = any(allowed))
   limit 1;
  if bad is not null then
    raise exception 'field not editable: %', bad;
  end if;

  if p_patch ? 'name_ar' and coalesce(btrim(p_patch->>'name_ar'), '') = '' then
    raise exception 'the Arabic shop name cannot be empty';
  end if;

  if (p_patch ? 'timezone' and coalesce(btrim(p_patch->>'timezone'), '') = '')
     or (p_patch ? 'currency' and coalesce(btrim(p_patch->>'currency'), '') = '')
     or (p_patch ? 'currency_label' and coalesce(btrim(p_patch->>'currency_label'), '') = '') then
    raise exception 'the timezone, currency and currency label cannot be empty';
  end if;

  if (p_patch ? 'latitude' and coalesce(btrim(p_patch->>'latitude'), '') <> ''
      and (p_patch->>'latitude') !~ '^-?[0-9]+([.][0-9]+)?$')
     or (p_patch ? 'longitude' and coalesce(btrim(p_patch->>'longitude'), '') <> ''
      and (p_patch->>'longitude') !~ '^-?[0-9]+([.][0-9]+)?$') then
    raise exception 'latitude and longitude must be numbers';
  end if;

  if not exists (select 1 from public.shops as s0 where s0.id = p_shop_id) then
    raise exception 'shop not found: %', p_shop_id;
  end if;

  update public.shops as s
     set name_ar        = case when p_patch ? 'name_ar'        then nullif(btrim(p_patch->>'name_ar'), '')        else s.name_ar end,
         name_en        = case when p_patch ? 'name_en'        then nullif(btrim(p_patch->>'name_en'), '')        else s.name_en end,
         description    = case when p_patch ? 'description'    then nullif(btrim(p_patch->>'description'), '')    else s.description end,
         description_en = case when p_patch ? 'description_en' then nullif(btrim(p_patch->>'description_en'), '') else s.description_en end,
         address        = case when p_patch ? 'address'        then nullif(btrim(p_patch->>'address'), '')        else s.address end,
         address_en     = case when p_patch ? 'address_en'     then nullif(btrim(p_patch->>'address_en'), '')     else s.address_en end,
         phone          = case when p_patch ? 'phone'          then nullif(btrim(p_patch->>'phone'), '')          else s.phone end,
         whatsapp       = case when p_patch ? 'whatsapp'       then nullif(btrim(p_patch->>'whatsapp'), '')       else s.whatsapp end,
         map_url        = case when p_patch ? 'map_url'        then nullif(btrim(p_patch->>'map_url'), '')        else s.map_url end,
         timezone       = case when p_patch ? 'timezone'       then nullif(btrim(p_patch->>'timezone'), '')       else s.timezone end,
         currency       = case when p_patch ? 'currency'       then nullif(btrim(p_patch->>'currency'), '')       else s.currency end,
         currency_label = case when p_patch ? 'currency_label' then nullif(btrim(p_patch->>'currency_label'), '') else s.currency_label end,
         latitude       = case when p_patch ? 'latitude'       then nullif(btrim(p_patch->>'latitude'), '')::numeric else s.latitude end,
         longitude      = case when p_patch ? 'longitude'      then nullif(btrim(p_patch->>'longitude'), '')::numeric else s.longitude end,
         updated_at     = now()
   where s.id = p_shop_id;

  return public.platform_shop_details(p_shop_id);
end;
$function$;

revoke execute on function public.platform_shop_details(text) from public;
revoke execute on function public.platform_update_shop(text, jsonb) from public;
grant execute on function public.platform_shop_details(text) to authenticated, service_role;
grant execute on function public.platform_update_shop(text, jsonb) to authenticated, service_role;

commit;
