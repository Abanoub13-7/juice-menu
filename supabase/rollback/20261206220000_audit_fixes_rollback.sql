-- Rollback for 20261206220000_audit_fixes.sql
-- Restores the previous behaviour exactly: billing readable by any member, the
-- old table grants, and SVG back in the bucket's accepted types.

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

  perform public.assert_shop_member(v_id);

  return jsonb_build_object(
    'shop_id', v_id,
    'status', v_status,
    'due_on', v_due,
    'grace_days', coalesce(v_grace, 0)
  );
end;
$$;

grant all on public.shop_subscription_events to anon, authenticated;

update storage.buckets
   set allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']
 where id = 'shop-assets';
