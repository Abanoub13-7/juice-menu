-- Three small holes found in the security audit.
--
-- 1) get_shop_billing let a barista read the shop's subscription status, due date
--    and grace days. Billing is the owner's business: owner and admin only.
-- 2) shop_subscription_events was granted every privilege to anon and to
--    authenticated. RLS refuses their reads and writes, but RLS does not cover
--    TRUNCATE, which the grant also allowed. Nothing outside the platform admin
--    read policy needs to touch this table.
-- 3) The public shop-assets bucket accepted image/svg+xml. An SVG can carry
--    script, and a public object is served as its own document, so an uploaded
--    SVG would run on the storage origin. No SVG is stored today; the bucket now
--    accepts the three raster types the app actually uploads.

create or replace function public.get_shop_billing(p_shop_id text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_id text;
  v_status text;
  v_due date;
  v_grace integer;
begin
  select s.id, s.subscription_status, s.subscription_due_on, s.subscription_grace_days
    into v_id, v_status, v_due, v_grace
    from public.shops s
   where s.id = p_shop_id;

  if v_id is null then
    raise exception 'shop_not_found';
  end if;

  -- The owner's business, not the barista's.
  perform public.assert_shop_member(v_id, array['owner', 'admin']);

  return jsonb_build_object(
    'shop_id', v_id,
    'status', v_status,
    'due_on', v_due,
    'grace_days', coalesce(v_grace, 0)
  );
end;
$$;

revoke all on public.shop_subscription_events from anon, authenticated;
grant select on public.shop_subscription_events to authenticated;

update storage.buckets
   set allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp']
 where id = 'shop-assets';
