-- Rollback for 20261207201000_subscription_payment_wallet.sql
-- Removes the wallet number and puts the three seeded methods back the way the first
-- migration left them.

delete from public.platform_payment_channels where method = 'mobile_wallet';

update public.platform_payment_channels
   set is_active = true
 where method in ('instapay', 'vodafone_cash', 'bank_transfer');
