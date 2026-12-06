-- Undo the product-position helper. Sort orders already changed by it stay as they
-- are, because the catalog still reads them; only the function is removed.
drop function if exists public.admin_set_product_position(text, integer, text);
