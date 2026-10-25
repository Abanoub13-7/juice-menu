create table if not exists public._e2e_test_scratch (result jsonb);
insert into public._e2e_test_scratch
select public.get_order_by_token('5b0ff153-c138-4bda-b02c-2804baab896c'::uuid);