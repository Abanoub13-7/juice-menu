-- Rollback for the 2026-12-09 data change that set the Faisal shop's contact number to the
-- Al Haram number, on the owner's instruction ("حط نفس رقم الهرم").
-- Original value, captured before the update: faisal.phone = '01010764056'.
update public.shops set phone = '01010764056' where id = 'faisal';
