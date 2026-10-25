-- Remove one line item and confirm total_amount recalculates from remaining lines
delete from public.order_items
where order_id = '414317e7-aa53-4d72-8644-7674fab47568'::uuid
  and product_id = 'p12-تمر';