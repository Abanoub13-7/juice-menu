-- 20261212210000_daily_renewal_reminder.sql
--
-- The renewal reminder, once a day while the end is close.
--
-- The feed already told the owner that his plan or trial was running out, but it said it
-- once: the item was keyed by the date it ended, so reading it once silenced it for the
-- whole week before the end. He asked to be reminded every day instead, so that a shop
-- never stops working by surprise. The item is now keyed by the day it is shown on, which
-- makes it appear once a day and no more: a second read the same day finds the same key,
-- and reading it clears only that day.
--
-- The window is passed in by the console, which draws its countdown from the same number
-- (RENEWAL_WARNING_DAYS in src/lib/renewal.ts). 5 is the fallback for a caller that does
-- not send one, and an older page that calls these functions with one argument still works.
--
-- What is NOT changed here: when a shop stops serving. The countdown and the reminder are
-- the same answer the page already had; nothing about the ending itself moves.
--
-- The three functions change signature, so the old ones are dropped first: two overloads
-- would leave the API unable to choose between them.

drop function if exists public.owner_notifications(text);
drop function if exists public.owner_notification_badge(text);
drop function if exists public.owner_notification_feed(text);

create or replace function public.owner_notification_feed(p_shop_id text, p_warn_days integer default 5)
returns table (
  notification_key text,
  kind text,
  happened_at timestamptz,
  href text,
  payload jsonb
)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  v_shop public.shops;
  v_zone text;
  v_today date;
  v_state text;
  v_days integer;
  v_plan_name text;
begin
  perform public.assert_shop_member_any_state(p_shop_id, array['owner', 'admin']);

  select * into v_shop from public.shops s where s.id = p_shop_id;
  if v_shop.id is null then
    return;
  end if;

  v_zone := coalesce(nullif(v_shop.timezone, ''), 'Africa/Cairo');
  v_today := (now() at time zone v_zone)::date;
  v_state := public.shop_serving_state(p_shop_id);

  -- 1. Online orders the kitchen may not start until he approves them.
  return query
  select 'order:' || o.id::text,
         'order'::text,
         o.created_at,
         'admin/orders'::text,
         jsonb_build_object(
           'code', o.display_code,
           'amount', o.total_amount,
           'channel', coalesce(o.channel, 'delivery'),
           'payment_method', o.payment_method
         )
    from public.orders o
   where o.shop_id = p_shop_id
     and o.status = 'new'
     and o.table_session_id is null
     and o.table_number is null;

  -- 2. Online orders the customer cancelled in the last three days. He holds the money
  --    for some of these, so they stay long enough to be seen, and then they go.
  return query
  select 'cancel:' || o.id::text,
         'cancel'::text,
         coalesce(o.cancelled_at, o.updated_at),
         'admin/all-orders'::text,
         jsonb_build_object(
           'code', o.display_code,
           'amount', o.total_amount,
           'reason', o.cancel_reason,
           'channel', coalesce(o.channel, 'delivery')
         )
    from public.orders o
   where o.shop_id = p_shop_id
     and o.status = 'cancelled'
     and o.table_session_id is null
     and o.table_number is null
     and coalesce(o.cancelled_at, o.updated_at) >= now() - interval '3 days';

  -- 3. His renewal request, and the answer to it.
  return query
  select 'pay:' || p.id::text || ':' || p.status,
         case p.status
           when 'pending' then 'payment_pending'
           when 'confirmed' then 'payment_confirmed'
           else 'payment_rejected'
         end::text,
         coalesce(p.decided_at, p.requested_at),
         'admin/subscription'::text,
         jsonb_build_object(
           'amount', p.amount_egp,
           'months', p.months,
           'plan', sp.name_ar,
           'method', p.method,
           'note', p.note,
           'status', p.status,
           'requested_at', p.requested_at,
           'decided_at', p.decided_at,
           'period_end', p.period_end
         )
    from public.shop_subscription_payments p
    left join public.subscription_plans sp on sp.code = p.plan_code
   where p.shop_id = p_shop_id
     and (
       p.status = 'pending'
       or (p.status in ('confirmed', 'rejected')
           and coalesce(p.decided_at, p.requested_at) >= now() - interval '30 days')
     );

  -- 4. The plan or the trial running out.
  --
  --    Inside the warning window this is a reminder for that day: the key carries today's
  --    date, so he is told once a day while it is close, and reading it holds only for that
  --    day rather than silencing the rest of the week. Once the date has passed the key
  --    carries the day it ended instead, so it is said once and stays until he renews.
  --
  --    The window is the caller's (the console sends the same number it draws its countdown
  --    with), and 5 is only the fallback for a caller that does not send one.
  if v_state = 'trial' and v_shop.trial_until is not null then
    v_days := v_shop.trial_until - v_today;
    if v_days <= p_warn_days then
      return query
      select case when v_days >= 0
                  then 'renewal:trial:' || v_today::text
                  else 'renewal:trial:' || v_shop.trial_until::text
             end,
             'trial'::text,
             case when v_days >= 0
                  then (v_today::timestamp at time zone v_zone)
                  else (v_shop.trial_until::timestamp at time zone v_zone)
             end,
             'admin/subscription'::text,
             jsonb_build_object(
               'days', v_days,
               'until', v_shop.trial_until,
               'state', v_state,
               'warn_days', p_warn_days,
               'daily', v_days >= 0
             );
    end if;
  elsif v_shop.subscription_due_on is not null then
    v_days := v_shop.subscription_due_on - v_today;
    if v_days <= p_warn_days then
      select sp.name_ar into v_plan_name
        from public.shop_subscription_payments p
        join public.subscription_plans sp on sp.code = p.plan_code
       where p.shop_id = p_shop_id and p.status = 'confirmed'
       order by p.decided_at desc nulls last, p.id desc
       limit 1;

      return query
      select case when v_days >= 0
                  then 'renewal:plan:' || v_today::text
                  else 'renewal:plan:' || v_shop.subscription_due_on::text
             end,
             'plan'::text,
             case when v_days >= 0
                  then (v_today::timestamp at time zone v_zone)
                  else (v_shop.subscription_due_on::timestamp at time zone v_zone)
             end,
             'admin/subscription'::text,
             jsonb_build_object(
               'days', v_days,
               'due_on', v_shop.subscription_due_on,
               'plan', v_plan_name,
               'state', v_state,
               'warn_days', p_warn_days,
               'daily', v_days >= 0
             );
    end if;
  end if;
end;
$function$;

revoke all on function public.owner_notification_feed(text, integer) from public, anon, authenticated;
grant execute on function public.owner_notification_feed(text, integer) to service_role;

create or replace function public.owner_notifications(p_shop_id text, p_warn_days integer default 5)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  v_items jsonb;
  v_unread integer;
begin
  perform public.assert_shop_member_any_state(p_shop_id, array['owner', 'admin']);

  select coalesce(jsonb_agg(x order by x.happened_at desc), '[]'::jsonb),
         count(*) filter (where not x.is_read)
    into v_items, v_unread
  from (
    select f.notification_key as key,
           f.kind,
           f.happened_at,
           f.href,
           f.payload,
           exists (
             select 1
               from public.owner_notification_reads r
              where r.shop_id = p_shop_id
                and r.user_id = auth.uid()
                and r.notification_key = f.notification_key
           ) as is_read
      from public.owner_notification_feed(p_shop_id, p_warn_days) f
  ) x;

  return jsonb_build_object('items', v_items, 'unread', v_unread);
end;
$function$;

revoke all on function public.owner_notifications(text, integer) from public, anon;
grant execute on function public.owner_notifications(text, integer) to authenticated, service_role;

create or replace function public.owner_notification_badge(p_shop_id text, p_warn_days integer default 5)
returns integer
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  v_unread integer;
begin
  perform public.assert_shop_member_any_state(p_shop_id, array['owner', 'admin']);

  select count(*) into v_unread
    from public.owner_notification_feed(p_shop_id, p_warn_days) f
   where not exists (
     select 1
       from public.owner_notification_reads r
      where r.shop_id = p_shop_id
        and r.user_id = auth.uid()
        and r.notification_key = f.notification_key
   );

  return coalesce(v_unread, 0);
end;
$function$;

revoke all on function public.owner_notification_badge(text, integer) from public, anon;
grant execute on function public.owner_notification_badge(text, integer) to authenticated, service_role;
