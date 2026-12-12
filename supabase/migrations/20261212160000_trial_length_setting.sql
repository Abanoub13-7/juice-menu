-- How long a trial lasts is the platform owner's setting, not a number in a function.
--
-- The trial date on a shop was written once with a hard-coded ten days. It is now a
-- value he edits from the platform: a new shop starts with the days this setting holds,
-- and a shop that is mid-trial when he changes it is moved to the new length counted
-- from today. A shop that has paid keeps its plan, and a trial that has already run out
-- stays run out - this never revives one.

insert into public.platform_settings (key, value, note_ar)
values ('trial_days', '5', 'طول الفترة التجريبية بالأيام للمحلات الجديدة')
on conflict (key) do update
  set value = excluded.value,
      note_ar = excluded.note_ar,
      updated_at = now();

-- Read safely: anything unreadable falls back to five days, and the value is kept
-- between one day and a year so a stray edit cannot hand out a ten-year trial.
create or replace function public.trial_days()
returns integer
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
  select coalesce((
    select greatest(least(
             coalesce(nullif(regexp_replace(ps.value, '[^0-9]', '', 'g'), '')::integer, 5),
             365), 1)
      from public.platform_settings ps
     where ps.key = 'trial_days'
  ), 5);
$function$;

revoke all on function public.trial_days() from public, anon;
grant execute on function public.trial_days() to authenticated, service_role;

-- What the page shows and what it saves.
create or replace function public.platform_trial_settings()
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
begin
  perform public.assert_platform_admin();
  return jsonb_build_object('trial_days', public.trial_days());
end;
$function$;

revoke all on function public.platform_trial_settings() from public, anon;
grant execute on function public.platform_trial_settings() to authenticated, service_role;

create or replace function public.platform_set_trial_days(p_days integer)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  v_moved integer := 0;
begin
  perform public.assert_platform_admin();

  -- Nonsense is refused out loud rather than saved and discovered later: zero days is
  -- no trial at all, a negative number is not a length, and a year is the ceiling.
  if p_days is null then
    raise exception 'اكتب عدد أيام التجربة';
  end if;
  if p_days < 1 then
    raise exception 'مدة التجربة لازم تكون يوم واحد على الأقل';
  end if;
  if p_days > 365 then
    raise exception 'مدة التجربة أطول من سنة — اكتب رقم من 1 لـ 365';
  end if;

  insert into public.platform_settings (key, value, note_ar, updated_at, updated_by)
  values ('trial_days', p_days::text, 'طول الفترة التجريبية بالأيام للمحلات الجديدة', now(), auth.uid())
  on conflict (key) do update
    set value = excluded.value,
        updated_at = now(),
        updated_by = auth.uid();

  -- Shops on a trial right now move to the new length counted from today. A paid shop
  -- has no trial date to move, and an expired trial is left where it is.
  update public.shops s
     set trial_until = (now() at time zone 'Africa/Cairo')::date + p_days
   where s.trial_until is not null
     and s.trial_until >= (now() at time zone 'Africa/Cairo')::date
     and (s.subscription_due_on is null
          or s.subscription_due_on < (now() at time zone 'Africa/Cairo')::date);
  get diagnostics v_moved = row_count;

  return jsonb_build_object('trial_days', p_days, 'trials_moved', v_moved);
end;
$function$;

revoke all on function public.platform_set_trial_days(integer) from public, anon;
grant execute on function public.platform_set_trial_days(integer) to authenticated, service_role;

-- A shop that arrives from now on starts on the trial this setting holds, so nobody has
-- to remember to set the date by hand.
create or replace function public.shops_default_trial()
returns trigger
language plpgsql
security definer
set search_path to 'pg_catalog', 'public'
as $function$
begin
  if new.trial_until is null and new.subscription_due_on is null then
    new.trial_until := (now() at time zone 'Africa/Cairo')::date + public.trial_days();
  end if;
  return new;
end;
$function$;

revoke all on function public.shops_default_trial() from public, anon, authenticated;

drop trigger if exists shops_default_trial on public.shops;
create trigger shops_default_trial
  before insert on public.shops
  for each row execute function public.shops_default_trial();

-- The shops that are on a trial today move with the setting, as he asked: five days
-- counted from today, which is 2026-12-17.
update public.shops s
   set trial_until = (now() at time zone 'Africa/Cairo')::date + public.trial_days()
 where s.trial_until is not null
   and s.trial_until >= (now() at time zone 'Africa/Cairo')::date
   and (s.subscription_due_on is null
        or s.subscription_due_on < (now() at time zone 'Africa/Cairo')::date);
