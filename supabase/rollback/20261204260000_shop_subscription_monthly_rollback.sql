-- Rollback for 20261204260000_shop_subscription_monthly.sql
-- Removes monthly billing: the nightly suspension job, the payment function, the board's
-- billing reader, and the due date, grace days and reason columns. The subscription state
-- itself (active / suspended, its history and the order refusal) stays exactly as it was.
--
-- pg_cron stays installed: other work may use it later, and only this job is removed.

select cron.unschedule('shop-subscription-overdue')
 where exists (select 1 from cron.job where jobname = 'shop-subscription-overdue');

drop function if exists public.get_shop_billing(text);
drop function if exists public.shop_subscription_suspend_overdue();
drop function if exists public.platform_mark_shop_paid(text, date);
drop function if exists public.shop_next_due_date(date);

-- The readers go back to the shape the shipped UI before this migration expects.
drop function if exists public.platform_shop_subscription_history(text);
create function public.platform_shop_subscription_history(p_shop_id text)
returns table (
  status text,
  previous_status text,
  note text,
  changed_by_email text,
  changed_at timestamptz
)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
begin
  perform public.assert_platform_admin();

  return query
    select e.status, e.previous_status, e.note, e.changed_by_email, e.changed_at
      from public.shop_subscription_events e
     where e.shop_id = p_shop_id
     order by e.changed_at desc
     limit 50;
end;
$function$;

revoke all on function public.platform_shop_subscription_history(text) from public, anon;
grant execute on function public.platform_shop_subscription_history(text) to authenticated, service_role;

drop function if exists public.platform_shop_subscription_state();
create function public.platform_shop_subscription_state()
returns table (
  shop_id text,
  status text,
  changed_at timestamptz,
  changed_by_email text,
  note text
)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
begin
  perform public.assert_platform_admin();

  return query
    select s.id,
           s.subscription_status,
           s.subscription_changed_at,
           (select u.email::text from auth.users u where u.id = s.subscription_changed_by),
           s.subscription_note
      from public.shops s
     order by s.id;
end;
$function$;

revoke all on function public.platform_shop_subscription_state() from public, anon;
grant execute on function public.platform_shop_subscription_state() to authenticated, service_role;

-- The manual switch stops writing a reason.
create or replace function public.platform_set_shop_subscription(p_shop_id text, p_status text, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  v_previous text;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_email text;
begin
  perform public.assert_platform_admin();

  if p_status is null or p_status not in ('active', 'suspended') then
    raise exception 'bad_status' using hint = 'active or suspended';
  end if;

  select s.subscription_status into v_previous
    from public.shops s where s.id = p_shop_id
    for update;

  if v_previous is null then
    raise exception 'shop_not_found';
  end if;

  select u.email::text into v_email from auth.users u where u.id = auth.uid();

  update public.shops
     set subscription_status = p_status,
         subscription_changed_at = now(),
         subscription_changed_by = auth.uid(),
         subscription_note = v_note
   where id = p_shop_id;

  insert into public.shop_subscription_events
    (shop_id, status, previous_status, note, changed_by, changed_by_email)
  values
    (p_shop_id, p_status, v_previous, v_note, auth.uid(), v_email);

  return jsonb_build_object(
    'shop_id', p_shop_id,
    'status', p_status,
    'previous_status', v_previous,
    'changed_at', now(),
    'changed_by_email', v_email
  );
end;
$function$;

alter table public.shop_subscription_events drop constraint if exists shop_subscription_events_reason_check;
alter table public.shop_subscription_events drop column if exists due_on;
alter table public.shop_subscription_events drop column if exists reason;

alter table public.shops drop constraint if exists shops_subscription_grace_days_check;
alter table public.shops drop column if exists subscription_grace_days;
alter table public.shops drop column if exists subscription_due_on;
