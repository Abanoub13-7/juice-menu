-- A delivery order cannot exist without a callable Egyptian mobile.
-- place_delivery_order already refuses one, so this only closes the door at the
-- table itself: nothing that reaches orders another way can write a delivery row
-- with a missing, malformed or all-one-digit phone.
-- Replay-safe: a database that already carries this check would refuse a second copy.
alter table public.orders
  drop constraint if exists orders_delivery_phone_check;

alter table public.orders
  add constraint orders_delivery_phone_check
  check (
    channel <> 'delivery'
    or (
      customer_phone ~ '^01[0125][0-9]{8}$'
      and substr(customer_phone, 3) !~ '^(.)\1{8}$'
    )
  );
