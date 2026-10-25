# تعليمات حزمة التغييرات — Juice Menu

هذه الحزمة تحتوي الملفات الجديدة والمعدلة فقط مقارنةً بـ `juice-menu-main.zip`. مسارات الملفات داخل الحزمة نسبية إلى جذر المشروع، ويمكن فكها مباشرة فوق مجلد المشروع الحالي.

## طريقة الاستخدام
1. خذ نسخة احتياطية من مجلد المشروع/الفرع الحالي.
2. فك ضغط الحزمة فوق جذر المستودع الذي يحتوي مجلد `src/` و`supabase/`، مع الحفاظ على المسارات.
3. احذف الملفات القديمة التالية من المستودع لأنها استُبدلت بملفات migrations ذات أسماء مطابقة لسجل Supabase:
   - `supabase/migrations/20260913_admin_price_management.sql`
   - `supabase/migrations/20260913_live_catalog_management.sql`
   - `supabase/migrations/20260914_order_item_notes.sql`
   - `supabase/migrations/20260915_categories_and_admin_cleanup.sql`
   - `supabase/migrations/20260916_category_management.sql`
   - `supabase/migrations/20261025_customer_order_tracking_expiry.sql`
4. راجع `git status` وتأكد أن التغييرات تشمل الإضافات والتعديلات والحذف المذكور، ثم شغّل `npm run check:migrations`.
5. هذه حزمة لتحديث ملفات المستودع/الفرع، وليست تعليمات لتشغيل SQL يدويًا على قاعدة الإنتاج.

## تنبيهات مهمة
- لا تشغّل `supabase/schema.sql` أو `supabase/catalog.sql` يدويًا على قاعدة الإنتاج؛ هما مرجع/ملف كتالوج، وليسَا طريقة تطبيق التحديث على الإنتاج الحالي.
- `supabase/proposed/20261025_security_hardening.PROPOSED.sql` اقتراح غير مطبّق؛ لا تنفّذه دون مراجعة وموافقة منفصلة.
- `supabase/seed.sql` مخصص لتهيئة قواعد المعاينة/المحلية عبر إعداد Supabase، وفيه شرط حراسة ضيق لتنظيف أثر اختبار؛ لا تشغّله يدويًا على الإنتاج.
- لم نضمّن `tsconfig.tsbuildinfo` و`supabase/.temp/cli-latest` لأنهما ملفات توليد/كاش وليسا تغييرات مصدرية ضرورية.
