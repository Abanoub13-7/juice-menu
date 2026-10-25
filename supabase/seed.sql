-- supabase/seed.sql
-- Runs ONLY on databases that are built from the migrations and then seeded:
-- local `supabase db reset` and Supabase Preview branches. It is NOT a migration,
-- it is not part of the migration history, and Supabase does not run seed files on
-- the production (persistent) branch unless a [remotes] block in config.toml names
-- it — config.toml deliberately has none.
--
-- Purpose: the historical migration 20260912204408_e2e_test_create_order calls
-- public.create_order(), which creates an order with a RANDOM id, while
-- 20260912204517_e2e_test_cleanup deletes a FIXED id that never matches it.
-- Replaying the history on an empty database therefore leaves one test order.
-- Those two migrations are already applied on production and must stay
-- byte-identical, so the leftover is removed here instead.
--
-- Safety guard: delete only when the database holds exactly ONE order, it was
-- created within the last hour, and its items are exactly the two lines the e2e
-- migration created (p1-قصب / L x2 and p12-تمر / J x1). Any real database (more
-- than one order, or an older order) is left untouched. Safe to run repeatedly.

do $$
declare
  leftover uuid;
begin
  select o.id
    into leftover
  from public.orders o
  where (select count(*) from public.orders) = 1
    and o.created_at > now() - interval '1 hour'
    and (select count(*) from public.order_items i where i.order_id = o.id) = 2
    and exists (
      select 1 from public.order_items i
      where i.order_id = o.id and i.product_id = 'p1-قصب' and i.size = 'L' and i.quantity = 2
    )
    and exists (
      select 1 from public.order_items i
      where i.order_id = o.id and i.product_id = 'p12-تمر' and i.size = 'J' and i.quantity = 1
    );

  if leftover is not null then
    delete from public.orders where id = leftover;
  end if;
end
$$;
