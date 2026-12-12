-- 20261212180000_owner_notifications.sql
--
-- The owner's notifications: the bell in the console header, and the page it opens.
--
-- Nothing is written when a notification appears. Every item is derived from the row
-- that caused it, so the list cannot go stale: an order leaves it the moment it is
-- approved, a payment leaves it when it is decided, a plan warning leaves it when the
-- plan is renewed. The only stored state is which items this owner has already read.
--
-- What a shop owner is told about:
--   * an online order waiting for his approval (the kitchen may not start it)
--   * an online order the customer cancelled in the last three days
--   * his own renewal request, and the platform owner's answer to it
--   * his plan or his trial running out within a week, or already run out
-- Table orders are not here: they reach the barista board directly and he is not the
-- one who has to act on them.
--
-- Read state is per owner, not per shop, so two managers do not clear each other's bell.

create table if not exists public.owner_notification_reads (
  shop_id text not null,
  user_id uuid not null,
  notification_key text not null,
  read_at timestamptz not null default now(),
  primary key (shop_id, user_id, notification_key)
);

comment on table public.owner_notification_reads is
  'Which derived notifications an owner has already read. One row per shop, owner and notification key.';

alter table public.owner_notification_reads enable row level security;
revoke all on table public.owner_notification_reads from public, anon, authenticated;
grant all on table public.owner_notification_reads to service_role;
-- No policies on purpose: the table is only ever touched through the functions below,
-- which check the caller is this shop's owner or admin.

-- The derived list. One row per thing worth telling him about, newest first when the
-- wrappers sort it. `payload` carries the figures the page needs to write the sentence.
create or replace function public.owner_notification_feed(p_shop_id text)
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

  -- 4. The plan or the trial running out. One row, keyed by the date, so it does not
  --    reappear every day and reading it holds until the date itself changes.
  if v_state = 'trial' and v_shop.trial_until is not null then
    v_days := v_shop.trial_until - v_today;
    if v_days <= 7 then
      return query
      select 'trial:' || v_shop.trial_until::text,
             'trial'::text,
             (v_shop.trial_until::timestamp at time zone v_zone),
             'admin/subscription'::text,
             jsonb_build_object('days', v_days, 'until', v_shop.trial_until, 'state', v_state);
    end if;
  elsif v_shop.subscription_due_on is not null then
    v_days := v_shop.subscription_due_on - v_today;
    if v_days <= 7 then
      select sp.name_ar into v_plan_name
        from public.shop_subscription_payments p
        join public.subscription_plans sp on sp.code = p.plan_code
       where p.shop_id = p_shop_id and p.status = 'confirmed'
       order by p.decided_at desc nulls last, p.id desc
       limit 1;

      return query
      select 'plan:' || v_shop.subscription_due_on::text,
             'plan'::text,
             (v_shop.subscription_due_on::timestamp at time zone v_zone),
             'admin/subscription'::text,
             jsonb_build_object(
               'days', v_days,
               'due_on', v_shop.subscription_due_on,
               'plan', v_plan_name,
               'state', v_state
             );
    end if;
  end if;
end;
$function$;

revoke all on function public.owner_notification_feed(text) from public, anon, authenticated;
grant execute on function public.owner_notification_feed(text) to service_role;

-- The page: every item, newest first, each marked read or not, with the unread count.
create or replace function public.owner_notifications(p_shop_id text)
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
      from public.owner_notification_feed(p_shop_id) f
  ) x;

  return jsonb_build_object('items', v_items, 'unread', v_unread);
end;
$function$;

revoke all on function public.owner_notifications(text) from public, anon;
grant execute on function public.owner_notifications(text) to authenticated, service_role;

-- The bell's number. Same list, counted, so the badge and the page never disagree.
create or replace function public.owner_notification_badge(p_shop_id text)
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
    from public.owner_notification_feed(p_shop_id) f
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

revoke all on function public.owner_notification_badge(text) from public, anon;
grant execute on function public.owner_notification_badge(text) to authenticated, service_role;

-- Opening an item marks it read. Idempotent: opening it twice writes one row.
create or replace function public.owner_notifications_mark_read(p_shop_id text, p_keys text[])
returns integer
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  v_written integer;
begin
  perform public.assert_shop_member_any_state(p_shop_id, array['owner', 'admin']);
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  insert into public.owner_notification_reads (shop_id, user_id, notification_key)
  select p_shop_id, auth.uid(), k
    from unnest(coalesce(p_keys, array[]::text[])) as k
   where k is not null and k <> ''
  on conflict (shop_id, user_id, notification_key) do update set read_at = now();

  get diagnostics v_written = row_count;
  return v_written;
end;
$function$;

revoke all on function public.owner_notifications_mark_read(text, text[]) from public, anon;
grant execute on function public.owner_notifications_mark_read(text, text[]) to authenticated, service_role;

-- «تعليم الكل كمقروء»: only the items that are on the list right now.
create or replace function public.owner_notifications_mark_all_read(p_shop_id text)
returns integer
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  v_written integer;
begin
  perform public.assert_shop_member_any_state(p_shop_id, array['owner', 'admin']);
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  insert into public.owner_notification_reads (shop_id, user_id, notification_key)
  select p_shop_id, auth.uid(), f.notification_key
    from public.owner_notification_feed(p_shop_id) f
  on conflict (shop_id, user_id, notification_key) do nothing;

  get diagnostics v_written = row_count;
  return v_written;
end;
$function$;

revoke all on function public.owner_notifications_mark_all_read(text) from public, anon;
grant execute on function public.owner_notifications_mark_all_read(text) to authenticated, service_role;
