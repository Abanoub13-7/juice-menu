-- Rollback for 20261207230000_subscription_proof_policies_fix.
-- Drops the two storage policies and the membership helper. The bucket is left
-- private and policy-free, which is the state the previous migration's rollback
-- leaves behind: unreachable from the app.

drop policy if exists subscription_proofs_read on storage.objects;
drop policy if exists subscription_proofs_member_insert on storage.objects;
drop function if exists public.is_shop_member(text);
