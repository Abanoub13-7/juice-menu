-- Three corrections to the wallet patch, each found against a real database.
--
-- 1. The order insert targeted a unique constraint that does not exist. Postgres
--    refuses the statement outright (42P10) when the conflict target is not a real
--    unique index, so every order written through this path failed - cash and pickup
--    included. The shop-scoped constraint is the one that exists.
-- 2. A conversion failure was caught and reduced to a warning, so a guest saw a stored
--    receipt and could believe an order existed. The failure is recorded on the
--    reservation, the order id stays empty, and the owner sees it as needing attention.
-- 3. A proof photo was allowed to arrive at 8 MiB. The guest's page now downscales and
--    re-encodes it, and refuses anything that would still be too large.

alter table wallet_private.wallet_reservations
  add column if not exists conversion_error text,
  add column if not exists conversion_failed_at timestamptz;

create or replace function public.write_online_order(p_id uuid, p_shop text, p_channel text,
  p_requested timestamptz, p_payment text, v jsonb) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, extensions as $$
declare r public.orders;
begin
  loop
    insert into public.orders (id, shop_id,display_code,status,total_amount,channel,
      customer_name,customer_phone,customer_address,delivery_area,delivery_fee,payment_method,
      delivery_confirmed,customer_location,delivery_distance_km,requested_for)
    values(p_id,p_shop,'CD-' || upper(substr(encode(gen_random_bytes(4),'hex'),1,5)),
      'new',(v->>'subtotal')::numeric+(v->>'fee')::numeric,p_channel,v->>'name',v->>'phone',
      case when p_channel='delivery' then v->>'address' end,
      case when p_channel='delivery' then v->>'area' end,(v->>'fee')::numeric,p_payment,
      p_channel='pickup' and p_payment='cash',nullif(v->'location','null'::jsonb),
      (v->>'distance')::numeric,p_requested)
    -- The constraint that exists is orders_shop_display_code_key: a code is unique
    -- inside its shop, not across the platform.
    on conflict (shop_id, display_code) do nothing returning * into r;
    exit when found;
  end loop;
  insert into public.order_items (order_id,product_id,product_name_snapshot,size,quantity,unit_price,subtotal,notes,addons,addons_total)
  select p_id,product_id,product_name_snapshot,size,quantity,unit_price,subtotal,notes,addons,addons_total
    from jsonb_to_recordset(v->'items') as i(product_id text,product_name_snapshot text,size text,
      quantity integer,unit_price numeric,subtotal numeric,notes text,addons jsonb,addons_total numeric);
  return jsonb_build_object('id',r.id,'public_token',r.public_token,'display_code',r.display_code,
    'total_amount',r.total_amount,'subtotal',v->'subtotal','delivery_fee',v->'fee','delivery_area',r.delivery_area,
    'payment_method',p_payment,'delivery_confirmed',r.delivery_confirmed,'customer_location',r.customer_location,
    'distance_km',r.delivery_distance_km,'requested_for',r.requested_for,'payment_proof_path',null,'created_at',r.created_at);
end;
$$;
revoke all on function public.write_online_order(uuid,text,text,timestamptz,text,jsonb) from public, anon, authenticated, service_role;

create or replace function public.wallet_reservation_view(p_shop text, p_token uuid) returns jsonb
language sql security definer set search_path = pg_catalog, public, extensions as $$
  select jsonb_build_object('reference',r.reference,'code',r.code,'pay_by',r.pay_by,'recover_by',r.recover_by,
    'server_time',statement_timestamp(),'total',(r.snapshot->>'subtotal')::numeric+(r.snapshot->>'fee')::numeric,
    'currency',r.snapshot->>'currency','shop_phone',r.snapshot->>'shop_phone',
    'recipient',case when now()<r.pay_by and r.receipt is null then r.snapshot->>'recipient' end,
    'receipt_received',r.receipt is not null,'late',r.received_at>=r.pay_by,
    -- The receipt is held but no order exists: the guest is told the shop must be
    -- contacted, never that an order was placed.
    'conversion_failed',r.conversion_failed_at is not null,
    'order_token',o.public_token,'order_id',o.id,'display_code',o.display_code,'created_at',o.created_at)
  from wallet_private.wallet_reservations r left join public.orders o on o.id=r.order_id
  where r.shop_id=p_shop and r.token_hash=digest(p_token::text,'sha256')
    and (r.recover_by>now() or r.receipt is not null);
$$;
revoke all on function public.wallet_reservation_view(text,uuid) from public;
grant execute on function public.wallet_reservation_view(text,uuid) to anon,authenticated,service_role;

create or replace function public.submit_wallet_receipt(p_shop text,p_token uuid,p_type text,p_base64 text) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, extensions as $$
declare r wallet_private.wallet_reservations; b bytea; id uuid;
begin
  select * into r from wallet_private.wallet_reservations w where w.shop_id=p_shop
    and w.token_hash=digest(p_token::text,'sha256') for update;
  if not found then raise exception 'Reservation not found'; end if;
  if r.receipt is not null then return public.wallet_reservation_view(p_shop,p_token); end if;
  if r.recover_by<=clock_timestamp() then raise exception 'Receipt recovery ended'; end if;
  if p_type is null or p_type not in ('image/png','image/jpeg','image/webp') or p_base64 is null or length(p_base64)>11184812
    then raise exception 'Invalid receipt image'; end if;
  b:=decode(p_base64,'base64');
  if octet_length(b)>8388608 or not coalesce(case p_type
    when 'image/png' then substring(b from 1 for 8)=decode('89504e470d0a1a0a','hex')
    when 'image/jpeg' then substring(b from 1 for 3)=decode('ffd8ff','hex')
    when 'image/webp' then substring(b from 1 for 4)=convert_to('RIFF','UTF8') and substring(b from 9 for 4)=convert_to('WEBP','UTF8') end,false)
    then raise exception 'Invalid receipt image'; end if;
  update wallet_private.wallet_reservations set receipt=b,receipt_type=p_type,received_at=clock_timestamp() where token_hash=r.token_hash;
  if public.shop_is_serving(p_shop) and (r.requested_for is null or r.requested_for>clock_timestamp()) then
    begin
      id:=gen_random_uuid();
      update wallet_private.wallet_reservations set order_id=id where token_hash=r.token_hash;
      perform public.write_online_order(id,p_shop,r.channel,r.requested_for,'vodafone_cash',r.snapshot);
      update wallet_private.wallet_reservations set conversion_error=null,conversion_failed_at=null where token_hash=r.token_hash;
    exception when others then
      -- The receipt stays, the order does not. The reason is written where the owner
      -- will see it, and the guest's view says the shop must be contacted.
      update wallet_private.wallet_reservations
         set order_id=null, conversion_error=sqlstate || ': ' || sqlerrm, conversion_failed_at=now()
       where token_hash=r.token_hash;
    end;
  else
    update wallet_private.wallet_reservations
       set conversion_error='not_serving_or_slot_passed', conversion_failed_at=now()
     where token_hash=r.token_hash;
  end if;
  return public.wallet_reservation_view(p_shop,p_token);
end;
$$;
revoke all on function public.submit_wallet_receipt(text,uuid,text,text) from public;
grant execute on function public.submit_wallet_receipt(text,uuid,text,text) to anon,authenticated;

-- The owner's lists carry the failure so a receipt can never look like a live order.
create or replace function public.shop_wallet_receipts(p_shop text,p_orders uuid[] default '{}', p_code text default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, public, auth as $$
begin
  if not public.shop_is_serving(p_shop) then raise exception 'Shop is not serving'; end if;
  if not exists(select 1 from public.shop_members m where m.shop_id=p_shop and m.user_id=auth.uid()
    and m.role in ('owner','admin')) then raise exception 'Not allowed'; end if;
  -- A receipt that arrived after the window still became an order: the guest paid in
  -- time and uploaded late, which a bad connection makes ordinary. It is listed here
  -- and marked, so the owner always sees that the money came in late and can decide
  -- whether to honour it or refund it.
  return coalesce((select jsonb_agg(x) from (select reference,code,order_id,received_at>=pay_by as late,
      order_id is not null as converted,
      conversion_failed_at is not null as needs_attention,
      (snapshot->>'subtotal')::numeric+(snapshot->>'fee')::numeric as total,phone
    from wallet_private.wallet_reservations where shop_id=p_shop and receipt is not null and
      ((p_code is not null and code=upper(btrim(p_code)))
       or (p_code is null and (
            (order_id is null and resolved_at is null)
            or (order_id is not null and received_at>=pay_by)
            or order_id=any(p_orders[1:200])))) order by received_at desc limit 250) x),'[]'::jsonb);
end;
$$;
revoke all on function public.shop_wallet_receipts(text,uuid[],text) from public,anon;
grant execute on function public.shop_wallet_receipts(text,uuid[],text) to authenticated;

create or replace function public.suspended_shop_wallet_receipts(p_shop text, p_reference uuid default null, p_code text default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,auth as $$
begin
  if public.shop_serving_state(p_shop) is distinct from 'suspended' or not exists (
    select 1 from public.shop_members m where m.shop_id=p_shop and m.user_id=auth.uid() and m.role='owner'
  ) then raise exception 'Not allowed'; end if;
  if p_reference is not null then
    return (select jsonb_build_object('mime',receipt_type,'image',encode(receipt,'base64'))
      from wallet_private.wallet_reservations where shop_id=p_shop and reference=p_reference
        and receipt is not null and order_id is null and resolved_at is null);
  end if;
  return coalesce((select jsonb_agg(x order by x.received_at desc) from (
    select reference, code, received_at, received_at>=pay_by as late, phone,
      conversion_failed_at is not null as needs_attention,
      (snapshot->>'subtotal')::numeric+(snapshot->>'fee')::numeric as total, snapshot->>'currency' as currency
    from wallet_private.wallet_reservations where shop_id=p_shop and receipt is not null
      and order_id is null and resolved_at is null and (p_code is null or code=upper(btrim(p_code))) order by received_at desc limit 250
  ) x),'[]'::jsonb);
end;
$$;
revoke all on function public.suspended_shop_wallet_receipts(text,uuid,text) from public,anon,service_role;
grant execute on function public.suspended_shop_wallet_receipts(text,uuid,text) to authenticated;
