-- ---------------------------------------------------------------------------
-- A plan is the foundation of a shop: no plan, no shop.
--
-- Until now a shop that had never paid anything still had subscription_status
-- 'active' (that is the column default), so it was served to customers and its
-- console opened normally, while the billing page said «مفيش باقة مسجّلة» at the
-- same time. This puts the missing half of the rule in the one place that
-- already answers "is this shop open": get_shop_state_by_slug, which every
-- customer page and every console page reads.
--
--   has_plan  there is at least one confirmed payment for the shop
--   serving   has_plan AND the shop is not suspended  -> customers see the menu
--
-- No grace and no exception: a shop with no confirmed plan is not served, and
-- its console is closed except for the subscription page (the console lock is
-- client-side, reading `serving` from this same answer).
-- ---------------------------------------------------------------------------

create or replace function public.get_shop_state_by_slug(p_slug text)
returns jsonb
language sql
security definer
set search_path = pg_catalog, public
as $$
  select jsonb_build_object(
    'shop_id', s.id,
    'subscription_status', s.subscription_status,
    'is_active', s.is_active,
    'has_plan', exists (
      select 1 from public.shop_subscription_payments p
       where p.shop_id = s.id and p.status = 'confirmed'
    ),
    'serving', (
      exists (
        select 1 from public.shop_subscription_payments p
         where p.shop_id = s.id and p.status = 'confirmed'
      )
      and s.subscription_status is distinct from 'suspended'
    )
  )
  from public.shops s
  where s.id = p_slug;
$$;

revoke all on function public.get_shop_state_by_slug(text) from public, anon;
grant execute on function public.get_shop_state_by_slug(text) to anon, authenticated, service_role;

-- The same answer at the last line of defence: no order is created for a shop that has
-- never had a plan, the way a suspended shop already refuses orders.
create or replace function public.orders_refuse_suspended_shop()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
declare
  v_status text;
  v_has_plan boolean;
begin
  select s.subscription_status into v_status from public.shops s where s.id = new.shop_id;

  if v_status = 'suspended' then
    raise exception 'shop_suspended'
      using errcode = '23514',
            hint = 'اشتراك المحل موقوف: مش ممكن يتعمل طلب جديد دلوقتي';
  end if;

  select exists (
    select 1 from public.shop_subscription_payments p
     where p.shop_id = new.shop_id and p.status = 'confirmed'
  ) into v_has_plan;

  if not v_has_plan then
    raise exception 'shop_without_plan'
      using errcode = '23514',
            hint = 'المحل مش مفعّل من غير باقة: مش ممكن يتعمل طلب جديد دلوقتي';
  end if;

  return new;
end;
$function$;

revoke all on function public.orders_refuse_suspended_shop() from public, anon, authenticated;

-- A platform admin is the one login that belongs to the platform rather than to a shop,
-- and the read policy already lets it open a proof. The insert policy did not, so the
-- platform owner submitting a plan on a shop's behalf failed at the upload with an RLS
-- error. Both halves of the policy now say the same thing.
drop policy if exists subscription_proofs_member_insert on storage.objects;
create policy subscription_proofs_member_insert on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'subscription-proofs'
    and (
      public.is_shop_member(split_part(name, '/', 1))
      or public.am_i_platform_admin()
    )
  );
