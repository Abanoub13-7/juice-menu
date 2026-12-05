-- Rename the size labels he uses for the same physical size: ص -> L, ك -> J.
-- «السعر» stays exactly as it is (it is what a single-price product carries).
-- Only rows where the product does not already have the target label are touched, so no
-- product can end up with two rows for the same size. Checked beforehand: zero such rows.
-- order_items keeps its snapshot, so a past order that says ص still reads ص.
-- Every renamed row is logged so the rename can be undone exactly.

create table if not exists public.menu_size_rename_log (
  shop_id    text not null,
  product_id text not null,
  old_label  text not null,
  new_label  text not null,
  renamed_at timestamptz not null default now(),
  primary key (shop_id, product_id, old_label)
);

alter table public.menu_size_rename_log enable row level security;
revoke all on public.menu_size_rename_log from anon, authenticated;

insert into public.menu_size_rename_log (shop_id, product_id, old_label, new_label)
select c.shop_id, c.product_id, c.size, 'L'
  from public.menu_catalog as c
 where c.size = 'ص'
   and not exists (
     select 1 from public.menu_catalog as x
      where x.shop_id = c.shop_id and x.product_id = c.product_id and x.size = 'L'
   )
on conflict do nothing;

update public.menu_catalog as c
   set size = 'L'
 where c.size = 'ص'
   and not exists (
     select 1 from public.menu_catalog as x
      where x.shop_id = c.shop_id and x.product_id = c.product_id and x.size = 'L'
   );

insert into public.menu_size_rename_log (shop_id, product_id, old_label, new_label)
select c.shop_id, c.product_id, c.size, 'J'
  from public.menu_catalog as c
 where c.size = 'ك'
   and not exists (
     select 1 from public.menu_catalog as x
      where x.shop_id = c.shop_id and x.product_id = c.product_id and x.size = 'J'
   )
on conflict do nothing;

update public.menu_catalog as c
   set size = 'J'
 where c.size = 'ك'
   and not exists (
     select 1 from public.menu_catalog as x
      where x.shop_id = c.shop_id and x.product_id = c.product_id and x.size = 'J'
   );

-- The English label rows for the old spellings are dead now; L and J already have theirs.
delete from public.menu_size_labels where label_ar in ('ص', 'ك');

-- Every shop, including any shop created later: a size written as ص or ك is stored as L or J.
-- If that would duplicate a size the product already has, the write fails instead of merging,
-- so nobody's data is silently changed into a duplicate.
create or replace function public.normalize_menu_catalog_size()
returns trigger
language plpgsql
as $$
begin
  new.size := coalesce(public.canonical_size(new.size), new.size);
  return new;
end;
$$;

drop trigger if exists menu_catalog_normalize_size on public.menu_catalog;
create trigger menu_catalog_normalize_size
  before insert or update of size on public.menu_catalog
  for each row execute function public.normalize_menu_catalog_size();
