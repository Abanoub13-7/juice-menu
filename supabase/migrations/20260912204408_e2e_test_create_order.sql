select public.create_order(
  '[{"product_id":"p1-قصب","size":"L","quantity":2},{"product_id":"p12-تمر","size":"J","quantity":1}]'::jsonb
) as create_result;