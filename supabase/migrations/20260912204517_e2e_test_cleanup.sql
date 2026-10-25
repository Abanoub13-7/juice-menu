-- Clean up all test artifacts created during end-to-end verification
delete from public.orders where id = '414317e7-aa53-4d72-8644-7674fab47568'::uuid;
drop table if exists public._e2e_test_scratch;