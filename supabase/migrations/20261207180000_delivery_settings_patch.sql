-- A change to one delivery field must never overwrite another field that a second
-- device changed while this phone had no connection.
--
-- The screen now sends only the fields it changed. This function holds the shop row,
-- reads the settings as they are at that moment, lays the change on top and saves the
-- result through the same validation the whole-form save uses. Because the row is held
-- for the rest of the transaction, a change from another device either lands before
-- this read or waits for it — it can never slip in between the read and the write.

create or replace function public.admin_patch_delivery_settings(p_shop_id text, p_patch jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  allowed constant text[] := array[
    'enabled', 'name', 'minimum', 'hours', 'areas',
    'payment_cash', 'payment_vodafone', 'vodafone_number', 'estimate',
    'latitude', 'longitude'
  ];
  bad text;
  current_settings jsonb;
  merged jsonb;
begin
  perform public.assert_shop_member(p_shop_id, array['owner', 'admin']);

  if p_patch is null or jsonb_typeof(p_patch) <> 'object' or p_patch = '{}'::jsonb then
    raise exception 'Invalid delivery patch';
  end if;

  select k into bad from jsonb_object_keys(p_patch) as k where k <> all (allowed) limit 1;
  if bad is not null then
    raise exception 'Unknown delivery field: %', bad;
  end if;

  -- The row is held until this transaction ends, so another device's save either
  -- lands before the read below or waits for this one to finish.
  perform 1 from public.shops where id = p_shop_id for update;
  if not found then
    raise exception 'Shop not found';
  end if;

  select public.admin_get_delivery_settings(p_shop_id) into current_settings;
  merged := coalesce(current_settings, '{}'::jsonb) || p_patch;
  return public.admin_save_delivery_settings(p_shop_id, merged);
end;
$function$;

-- The app calls this as the signed-in owner, never as an anonymous visitor.
revoke all on function public.admin_patch_delivery_settings(text, jsonb) from public;
revoke all on function public.admin_patch_delivery_settings(text, jsonb) from anon;
grant execute on function public.admin_patch_delivery_settings(text, jsonb) to authenticated;
