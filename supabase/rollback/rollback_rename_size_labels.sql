-- Undo rename_size_labels.sql exactly, using the log it wrote.
drop trigger if exists menu_catalog_normalize_size on public.menu_catalog;
drop function if exists public.normalize_menu_catalog_size();
update public.menu_catalog as c
   set size = l.old_label
  from public.menu_size_rename_log as l
 where c.shop_id = l.shop_id
   and c.product_id = l.product_id
   and c.size = l.new_label;

insert into public.menu_size_labels (label_ar, label_en)
values ('ص', 'S'), ('ك', 'L')
on conflict (label_ar) do nothing;

drop table if exists public.menu_size_rename_log;
