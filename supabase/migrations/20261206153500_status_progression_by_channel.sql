-- The steps an order walks depend on how it left the shop.
--
-- The guard that stops an order skipping a step knew only the four dine-in steps,
-- so a delivery order could never reach «في الطريق» or «تم التسليم». It now reads
-- the order's own channel, and a cancellation is allowed from any step: it is a
-- decision, not a step in the flow.
create or replace function public.enforce_status_progression()
returns trigger
language plpgsql
as $function$
declare
  seq text[];
  old_idx int;
  new_idx int;
begin
  if old.status = new.status then
    return new;
  end if;
  if new.status = 'cancelled' then
    return new;
  end if;
  seq := case when new.channel = 'delivery'
    then array['new', 'preparing', 'ready', 'on_the_way', 'delivered']
    else array['new', 'preparing', 'ready', 'completed']
  end;
  old_idx := array_position(seq, old.status);
  new_idx := array_position(seq, new.status);
  if new_idx is null or old_idx is null or new_idx <> old_idx + 1 then
    raise exception 'Invalid status transition: % -> %', old.status, new.status;
  end if;
  return new;
end;
$function$;
