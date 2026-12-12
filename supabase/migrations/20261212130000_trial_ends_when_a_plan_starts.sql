-- ---------------------------------------------------------------------------
-- A trial is what a shop has *instead of* a plan, never alongside one.
--
-- The trial date was checked before the plan, so a shop that paid still read
-- 'trial' and the owner saw «تجريبي · 10 يوم» over a live monthly plan. Three
-- fixes, in the order they matter:
--
--   1. The plan is asked first. A live plan answers 'serving'; the trial only
--      answers when there is no live plan to answer with.
--   2. Activating a plan clears the trial date, so nothing downstream can read
--      the shop as trialing: entitlements, limits, grace and reminders all read
--      the same state.
--   3. The page is told the trial date only while the shop is on a trial, so a
--      stale date can never surface as a label again.
-- ---------------------------------------------------------------------------

create or replace function public.shop_serving_state(p_shop_id text)
returns text
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
  select case
    when s.id is null then 'missing'
    when s.subscription_status = 'suspended' then 'suspended'
    when s.subscription_due_on is not null
         and (s.subscription_due_on + coalesce(s.subscription_grace_days, 0))
             >= (now() at time zone 'Africa/Cairo')::date then 'serving'
    when s.trial_until is not null
         and s.trial_until >= (now() at time zone 'Africa/Cairo')::date then 'trial'
    when s.subscription_due_on is null then 'no_plan'
    else 'expired'
  end
  from public.shops s
  where s.id = p_shop_id;
$function$;

create or replace function public.shops_plan_ends_trial()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
begin
  -- Whenever a due date lands in the future, the shop is on a plan and the trial
  -- date is stale by definition. Clearing it here covers every path that starts a
  -- plan: the platform's «تم الدفع», an approved request, or a hand-written update.
  if new.subscription_due_on is not null
     and new.subscription_due_on >= (now() at time zone 'Africa/Cairo')::date then
    new.trial_until := null;
  end if;
  return new;
end;
$function$;

drop trigger if exists shops_plan_ends_trial on public.shops;
create trigger shops_plan_ends_trial
  before insert or update of subscription_due_on on public.shops
  for each row execute function public.shops_plan_ends_trial();

revoke all on function public.shops_plan_ends_trial() from public, anon, authenticated;

update public.shops
   set trial_until = null
 where subscription_due_on is not null
   and subscription_due_on >= (now() at time zone 'Africa/Cairo')::date;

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
    'due_on', s.subscription_due_on,
    'has_plan', s.subscription_due_on is not null,
    'trial_until', case when public.shop_serving_state(s.id) = 'trial' then s.trial_until end,
    'serving_state', public.shop_serving_state(s.id),
    'serving', public.shop_is_serving(s.id)
  )
  from public.shops s
  where s.id = p_slug;
$$;

revoke all on function public.get_shop_state_by_slug(text) from public, anon;
grant execute on function public.get_shop_state_by_slug(text) to anon, authenticated, service_role;
