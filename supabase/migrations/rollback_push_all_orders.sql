-- Back to online orders only.
drop trigger if exists trg_notify_new_order on public.orders;
drop function if exists public.notify_new_order();

create or replace function public.notify_new_delivery_order()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare cfg record;
begin
  if new.channel is distinct from 'delivery' then return null; end if;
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
create trigger trg_notify_new_delivery_order
  after insert on public.orders
  for each row execute function public.notify_new_delivery_order();
revoke all on function public.notify_new_delivery_order() from public, anon, authenticated;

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
  select o.display_code, o.total_amount, o.shop_id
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
    'shop_id', v_row.shop_id
  );
end;
$$;
