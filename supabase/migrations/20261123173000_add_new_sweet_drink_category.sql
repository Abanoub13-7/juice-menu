insert into public.menu_categories (id, name, image_url, sort_order, is_active)
values ('new-sweet-drink', 'جديد سويت درينك', '/images/new-sweet-drink.svg', 114, true)
on conflict (id) do update
set name = excluded.name,
    image_url = excluded.image_url,
    sort_order = excluded.sort_order,
    is_active = excluded.is_active;
