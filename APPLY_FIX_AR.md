# إصلاح مسار Supabase migrations

هذه الحزمة تحتوي على ملفات الـ migrations الـ16 الصحيحة داخل المسار الذي يتوقعه Supabase: `supabase/migrations/`.

## خطوات التطبيق
1. فك ضغط هذه الحزمة فوق جذر مستودع GitHub الحالي مع الحفاظ على المسارات.
2. من `supabase/migrations/` احذف الملفات القديمة الستة التالية:
   - `20260913_admin_price_management.sql`
   - `20260913_live_catalog_management.sql`
   - `20260914_order_item_notes.sql`
   - `20260915_categories_and_admin_cleanup.sql`
   - `20260916_category_management.sql`
   - `20261025_customer_order_tracking_expiry.sql`
3. لا تحذف ملفات SQL الموجودة مباشرةً داخل `supabase/` ضمن هذا الإصلاح؛ هذه الحزمة لا تطلب أي تعديل على قاعدة البيانات. بعد التأكد من نجاح Preview، يمكن ترتيب الملفات المكررة لاحقًا كتغيير منفصل.
4. ارفع التغييرات إلى GitHub، ثم افتح تفاصيل فحص Supabase Preview من جديد.
5. شغّل محليًا `npm run check:migrations` إن كانت dependencies مثبتة. يجب أن تظهر رسالة تفيد بمطابقة 16 migration.

## تنبيه
لا تشغّل ملفات SQL يدويًا على قاعدة الإنتاج، ولا تستخدم `migration repair` أو Reset كجزء من هذا الإصلاح. هذه الخطوة تصحح مسارات ملفات المستودع فقط.
