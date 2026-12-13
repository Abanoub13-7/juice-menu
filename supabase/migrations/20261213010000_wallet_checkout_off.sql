-- Cash only, at the backend.
--
-- The owner's decision, in his own words on 2026-12-12 at 11:46pm: the wallet payment
-- part is cancelled entirely and every online order is cash on delivery, with every trace
-- of wallet payment removed. The interface stopped offering it (commit 3c76af7), but the
-- flag that guards the reservation path was left on, so the function could still create a
-- wallet reservation for anyone who called it directly.
--
-- Two things here, and nothing else:
--  1. the flag is off;
--  2. reserve_wallet_order refuses a new reservation itself when the flag is off, with a
--     reason a person can read, so the flag is not the only thing standing between the
--     owner and a wallet order.
--
-- Everything that already exists is left alone on purpose: the reservations already made,
-- their receipts, their refunds and the read functions (wallet_reservation_view,
-- shop_wallet_receipt, shop_wallet_receipts, suspended_shop_wallet_receipts,
-- resolve_wallet_receipt, submit_wallet_receipt) are untouched, so an old wallet receipt
-- still opens. The subscription transfer channel on the subscription page is a different
-- thing entirely - the shop paying the platform - and is not part of this.

begin;

update public.platform_settings
   set value = 'false',
       updated_at = now()
 where key = 'wallet_checkout_enabled';

CREATE OR REPLACE FUNCTION public.reserve_wallet_order(p_shop text, p_token uuid, p_items jsonb, p_name text, p_phone text, p_address text, p_area text, p_location jsonb, p_requested timestamp with time zone, p_channel text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
declare v jsonb; cap integer; moment timestamptz; code_candidate text; bytes bytea; alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
begin
  if p_shop is null or p_token is null or p_channel is null or p_channel not in ('pickup','delivery') then raise exception 'Invalid reservation'; end if;
  perform pg_advisory_xact_lock(hashtext('delivery-cap:' || p_shop));
  v := public.wallet_reservation_view(p_shop,p_token);
  if v is not null then return v; end if;
  -- Cash only. The owner cancelled wallet payment outright, and this is where a wallet
  -- order is actually created, so this is where the decision has to hold: not in a button
  -- that a future page could put back. The flag alone would be a setting someone could
  -- flip; this refusal is the order path saying no.
  if not public.wallet_checkout_enabled() then
    raise exception 'wallet_checkout_disabled'
      using detail = 'الدفع بالمحفظة اتوقف. كل الطلبات أونلاين بقت كاش عند الاستلام.',
            hint = 'اختر الدفع كاش عند الاستلام لإتمام الطلب.';
  end if;
  -- The captcha stays a separate refusal: it is a different reason and says so.
  if not public.captcha_enabled() then raise exception 'Vodafone Cash is not available'; end if;
  cap := coalesce((select nullif(btrim(s.value),'')::integer from public.platform_settings s
                  where s.key='delivery_orders_per_hour'),20);
  if cap>0 and (select count(*) from public.orders o where o.shop_id=p_shop and o.channel in ('pickup','delivery')
      and o.created_at>now()-interval '1 hour') + (select count(*) from wallet_private.wallet_reservations r
      where r.shop_id=p_shop and r.order_id is null and r.created_at>now()-interval '1 hour') >=cap
    then raise exception 'This shop has too many delivery orders right now, please try again shortly'; end if;
  v:=public.validate_online_order(p_shop,p_items,p_name,p_phone,p_address,p_area,'vodafone_cash',p_location,p_requested,p_channel,null,true);
  if regexp_replace(coalesce(v->>'shop_phone',''),'[^0-9+]','','g') !~ '^\+?[0-9]{7,15}$'
     or not coalesce(public.normalize_egyptian_mobile(v->>'recipient') ~ '^01[0125][0-9]{8}$',false)
    then raise exception 'Vodafone Cash is not available'; end if;
  v := jsonb_set(v,'{recipient}',to_jsonb(public.normalize_egyptian_mobile(v->>'recipient')));
  moment:=clock_timestamp();
  loop
    bytes := gen_random_bytes(6);
    code_candidate := '';
    for i in 0..5 loop
      code_candidate := code_candidate || substr(alphabet, 1 + get_byte(bytes,i) % length(alphabet), 1);
    end loop;
    insert into wallet_private.wallet_reservations(token_hash,shop_id,code,phone,channel,snapshot,requested_for,created_at,pay_by,recover_by)
    values(digest(p_token::text,'sha256'),p_shop,code_candidate,v->>'phone',p_channel,v,p_requested,moment,moment+interval '15 minutes',moment+interval '30 days')
    on conflict (shop_id,code) do nothing;
    exit when found;
  end loop;
  return public.wallet_reservation_view(p_shop,p_token);
end;
$function$


commit;
