-- The barista does not see the customer's transfer picture.
--
-- The picture exists so the money can be checked, and the money is checked at the
-- cashier: the review card and the orders inbox. The barista only needs to know the
-- order is a wallet order, so the picture is taken away from that board completely -
-- from the card, and from the calls the board can make, so it is a permission and not
-- a hidden element.

-- Owner or admin of a shop, or the platform owner. Used by the storage policy below,
-- because is_shop_member() answers for any role on the shop, barista included.
create or replace function public.is_shop_admin(p_shop_id text)
returns boolean
language sql
stable
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
  select public.am_i_platform_admin() or exists (
    select 1
      from public.shop_members m
     where m.shop_id = p_shop_id
       and m.user_id = auth.uid()
       and m.role in ('owner', 'admin')
  );
$function$;

revoke all on function public.is_shop_admin(text) from public, anon;
grant execute on function public.is_shop_admin(text) to authenticated, service_role;

-- Reading the picture back is the owner's and the admin's, not the whole shop.
drop policy if exists order_proofs_staff_read on storage.objects;
create policy order_proofs_staff_read on storage.objects
  for select to authenticated
  using (bucket_id = 'order-proofs' and public.is_shop_admin(split_part(name, '/', 1)));

-- The board's read of the proof was open to baristas. It now answers only the owner and
-- the admin, and a barista calling it is refused rather than given an empty list.
create or replace function public.list_order_payment_proofs(p_order_ids uuid[])
returns table(id uuid, channel text, payment_method text, payment_proof_path text)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  s text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  if p_order_ids is null or array_length(p_order_ids, 1) is null then
    return;
  end if;
  if array_length(p_order_ids, 1) > 200 then
    raise exception 'Too many orders';
  end if;
  for s in select distinct o.shop_id from public.orders o where o.id = any(p_order_ids) loop
    perform public.assert_shop_member(s, array['owner', 'admin']);
  end loop;
  return query
    select o.id, o.channel, o.payment_method, o.payment_proof_path
      from public.orders o
     where o.id = any(p_order_ids)
       and o.payment_proof_path is not null;
end;
$function$;

revoke all on function public.list_order_payment_proofs(uuid[]) from public, anon;
grant execute on function public.list_order_payment_proofs(uuid[]) to authenticated;

-- What the barista's board is allowed to know: which method, never the picture. This
-- one hands back no path at all, so there is nothing on that board to open.
create or replace function public.list_order_payment_methods(p_order_ids uuid[])
returns table(id uuid, channel text, payment_method text)
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'auth'
as $function$
declare
  s text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  if p_order_ids is null or array_length(p_order_ids, 1) is null then
    return;
  end if;
  if array_length(p_order_ids, 1) > 200 then
    raise exception 'Too many orders';
  end if;
  for s in select distinct o.shop_id from public.orders o where o.id = any(p_order_ids) loop
    perform public.assert_shop_member(s, array['owner', 'admin', 'barista']);
  end loop;
  return query
    select o.id, o.channel, o.payment_method
      from public.orders o
     where o.id = any(p_order_ids);
end;
$function$;

revoke all on function public.list_order_payment_methods(uuid[]) from public, anon;
grant execute on function public.list_order_payment_methods(uuid[]) to authenticated;
