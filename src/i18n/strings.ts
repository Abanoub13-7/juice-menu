/**
 * The visitor menu's own words, in both languages.
 *
 * Content (product names, categories, ingredients, addons) comes from the database and is
 * translated there; this file is only the interface around it. Every key falls back to the
 * Arabic when an English line has not been written yet, so the switch never shows a blank.
 */
export type Lang = 'ar' | 'en'

type Entry = { ar: string; en: string }

export const STRINGS = {
  storeInfo: { ar: 'بيانات المحل', en: 'Shop details' },
  searchMenu: { ar: 'بحث في المنيو', en: 'Search the menu' },
  searchPlaceholder: { ar: 'ابحث عن منتج، مثل مانجا أو لبن...', en: 'Search a product, like mango or milk...' },
  searchClear: { ar: 'مسح البحث', en: 'Clear search' },
  searchClose: { ar: 'إغلاق البحث', en: 'Close search' },
  searchHint: { ar: 'اكتب اسم منتج أو مكوّن للبحث في المنيو كله', en: 'Type a product or an ingredient to search the whole menu' },
  searchEmpty: { ar: 'لم نجد منتجات مطابقة لبحثك', en: 'No products match your search' },
  menuCategories: { ar: 'فئات المنيو', en: 'Menu sections' },
  menuTag: { ar: 'المنيو', en: 'MENU' },
  chooseSize: { ar: 'اختر الحجم', en: 'Choose a size' },
  add: { ar: 'أضف', en: 'Add' },
  added: { ar: 'أُضيف', en: 'Added' },
  optionalAddons: { ar: 'إضافات اختيارية', en: 'Optional extras' },
  addonsChosen: { ar: 'تم اختيار', en: 'Selected' },
  addonsNone: { ar: 'اضغط لاختيار إضافات للمنتج', en: 'Tap to add extras' },
  addonsPick: { ar: 'اختيار', en: 'Pick' },
  addonsClose: { ar: 'إغلاق', en: 'Close' },
  addonsTotal: { ar: 'إجمالي الإضافات', en: 'Extras total' },
  notes: { ar: 'ملاحظات على الطلب (اختياري)', en: 'Notes for the order (optional)' },
  decrease: { ar: 'إنقاص الكمية', en: 'Decrease quantity' },
  increase: { ar: 'زيادة الكمية', en: 'Increase quantity' },
  removeItem: { ar: 'إزالة', en: 'Remove' },
  seasonal: { ar: 'حسب الموسم', en: 'Seasonal price' },
  reviewNeeded: { ar: 'السعر قيد المراجعة اليدوية', en: 'Price under review' },
  cart: { ar: 'طلبك', en: 'Your order' },
  cartEmpty: { ar: 'السلة فارغة، اختر منتجًا من المنيو', en: 'Your cart is empty, pick something from the menu' },
  cartReview: { ar: 'مراجعة الطلب', en: 'Review your order' },
  close: { ar: 'إغلاق', en: 'Close' },
  basePrice: { ar: 'السعر الأساسي', en: 'base price' },
  extras: { ar: 'الإضافات', en: 'Extras' },
  lineNotes: { ar: 'ملاحظات', en: 'Notes' },
  total: { ar: 'الإجمالي', en: 'Total' },
  submitOrder: { ar: 'تأكيد الطلب', en: 'Place order' },
  submitting: { ar: 'جارِ إرسال الطلب...', en: 'Sending your order...' },
  ordersOffline: { ar: 'الطلبات غير متاحة الآن — لم يتم ربط قاعدة البيانات بعد', en: 'Orders are unavailable right now' },
  heroTitle: { ar: 'طعم الفاكهة على أصوله', en: 'Fruit, the way it should taste' },
  heroBody: { ar: 'اختار عصيرك المفضل، حدد الحجم، وخلّي طلبك علينا.', en: 'Pick your juice, choose a size, and leave the rest to us.' },
  heroBadge: { ar: 'طازة كل يوم', en: 'Fresh every day' },
  browseMenu: { ar: 'تصفح المنيو', en: 'Browse the menu' },
  loadingMenu: { ar: 'جارِ تحميل المنيو...', en: 'Loading the menu...' },
  menuError: { ar: 'تعذر تحميل المنيو الحالية. برجاء المحاولة لاحقًا.', en: 'We could not load the menu. Please try again shortly.' },
  switchToEnglish: { ar: 'English', en: 'العربية' },
  previousOrders: { ar: 'طلباتك خلال آخر 24 ساعة', en: 'Your orders in the last 24 hours' },
  previousOrdersHint: { ar: 'اختار أي طلب علشان تتابع مرحلته الحالية', en: 'Tap an order to follow its status' },
  followOrder: { ar: 'متابعة', en: 'Track' },
} satisfies Record<string, Entry>

export type StringKey = keyof typeof STRINGS
