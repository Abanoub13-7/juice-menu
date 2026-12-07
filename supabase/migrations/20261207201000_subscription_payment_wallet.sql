-- 20261207201000_subscription_payment_wallet.sql
--
-- The number a shop owner sends the money to. The platform owner gave it on 2026-12-07
-- (01107175122) and did not say which network it belongs to, so the label stays neutral:
-- «محفظة الموبايل». It lives in the table, not in the page, so he changes it from the
-- platform page without a deploy.
--
-- The three brand guesses the previous migration seeded are switched off: only the wallet
-- is live, and a method with no account is never shown to a shop owner as a way to pay.

insert into public.platform_payment_channels
  (method, label_ar, account, holder, note_ar, is_active, sort_order)
values
  ('mobile_wallet', 'محفظة الموبايل', '01107175122', null,
   'حوّل المبلغ على الرقم ده، وبعد كده ابعت طلب التجديد من الصفحة دي واستنى صاحب المنصة يأكّد الدفعة.',
   true, 1)
on conflict (method) do update
  set label_ar = excluded.label_ar,
      account = excluded.account,
      note_ar = excluded.note_ar,
      is_active = true,
      sort_order = excluded.sort_order,
      updated_at = now();

update public.platform_payment_channels
   set is_active = false
 where method in ('instapay', 'vodafone_cash', 'bank_transfer');
