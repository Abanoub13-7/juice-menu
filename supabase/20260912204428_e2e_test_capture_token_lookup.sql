create temporary table if not exists _test_capture as
select public.get_order_by_token('5b0ff153-c138-4bda-b02c-2804baab896c'::uuid) as result;
-- temp tables are session-scoped and will not persist, this is just to prove callability within this migration transaction
select result from _test_capture;