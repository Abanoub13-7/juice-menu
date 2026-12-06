-- One alert path for the whole shop.
--
-- The first version of this rang the phone for online orders only. A table order is
-- just as easy to miss while the phone is in a pocket, and the console already shows
-- both through one notice, so the push follows the same rule: every new order.
--
-- The only thing that differs is where the tap lands, and the route decides that from
-- the channel this function returns.

create or replace function public.push_claim_order(p_secret text, p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_first integer := 0;
  v_row record;
begin
  if not public.push_secret_ok(p_secret) then return null; end if;
  if p_order_id is null then return null; end if;

  select o.display_code, o.total_amount, o.shop_id, o.channel, o.table_number
    into v_row
    from public.orders o
   where o.id = p_order_id;
  if v_row is null then return null; end if;

  insert into public.push_deliveries (order_id) values (p_order_id)
  on conflict (order_id) do nothing;
  get diagnostics v_first = row_count;

  return jsonb_build_object(
    'first', v_first > 0,
    'code', v_row.display_code,
    'total', v_row.total_amount,
    'shop_id', v_row.shop_id,
    'channel', v_row.channel,
    'table_number', v_row.table_number
  );
end;
$$;

/** Any new order on any shop makes its own shop's phone ring. */
create or replace function public.notify_new_order()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare cfg record;
begin
  select c.webhook_secret, c.site_url into cfg from public.push_config c where c.id;
  if cfg is null then return null; end if;

  perform net.http_post(
    url := cfg.site_url || '/api/push-order',
    body := jsonb_build_object('order_id', new.id),
    headers := jsonb_build_object('content-type', 'application/json', 'x-push-secret', cfg.webhook_secret),
    timeout_milliseconds := 8000
  );
  return null;
end;
$$;

drop trigger if exists trg_notify_new_delivery_order on public.orders;
drop trigger if exists trg_notify_new_order on public.orders;
create trigger trg_notify_new_order
  after insert on public.orders
  for each row execute function public.notify_new_order();

revoke all on function public.notify_new_order() from public, anon, authenticated;
drop function if exists public.notify_new_delivery_order();
