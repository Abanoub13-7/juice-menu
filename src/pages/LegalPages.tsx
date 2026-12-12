import { useEffect } from 'react'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Mail, ShieldCheck, Wallet } from 'lucide-react'

/**
 * The three public pages a shop owner (and a payment reviewer) looks for: the terms, what
 * the platform does with the data it holds, and what happens to money when a plan stops.
 *
 * Everything written here is what the app actually does today, read from the code and from
 * the live subscription page: the prices, the renewal window, the carried days, the grace
 * period before a shop stops, the outside services the browser really calls, and the fact
 * that no card number is ever stored: a guest's order is cash, and a shop's subscription
 * is the only thing paid by transfer, with a reference number and a private photo. Nothing is a template promise, and there
 * is no company name, address or registration number here because the app has none: the
 * operator is the ABN Code brand.
 */

/** The contact address the shop owner gave for the legal pages. */
const CONTACT_EMAIL = 'abncodee13@gmail.com'
/** The wallet the subscription page tells every shop owner to transfer to. */
const WALLET_PHONE = '01107175122'
const UPDATED = '7 ديسمبر 2026'

const PAGES = [
  { to: '/terms', label: 'الشروط والأحكام' },
  { to: '/privacy', label: 'الخصوصية' },
  { to: '/refunds', label: 'سياسة الاسترجاع' },
]

/**
 * Who runs the service: his brand, ABN Code, and nothing else. No personal name, no address,
 * no company name, no tax or registration number exist on these pages, and none is invented
 * here. The logo is the whole lockup (monogram, ABN CODE wordmark and the FRONT-END DEVELOPER
 * line) cut out of its white background with 3.5% transparent padding on every side, so it
 * sits straight on the page with no box or edge behind it. It is 330x264 for a 110px-wide
 * box, i.e. exported at 3x so it stays sharp on a retina phone.
 */
const BRAND_NAME = 'ABN Code'
const BRAND_LOGO = '/abn-code-logo.png'

function OperatorLines() {
  return (
    <div className="flex flex-col items-center py-1">
      <img
        src={BRAND_LOGO}
        alt={BRAND_NAME}
        width={330}
        height={264}
        className="h-auto w-[110px] select-none"
        draggable={false}
      />
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-7">
      <h2 className="mb-2 font-display text-[17px] font-bold leading-8 text-ink">{title}</h2>
      <div className="space-y-2 text-[13.5px] leading-7 text-muted">{children}</div>
    </section>
  )
}

function LegalShell({ title, intro, current, operator, children }: { title: string; intro: string; current: string; operator?: boolean; children: ReactNode }) {
  useEffect(() => {
    document.title = `${title} | Juice Menu`
    // These pages are for a shop owner and a payment reviewer, not for search results.
    // Kept out of every indexer.
    const robots = document.createElement('meta')
    robots.name = 'robots'
    robots.content = 'noindex, nofollow'
    document.head.appendChild(robots)
    return () => { robots.remove() }
  }, [title])

  return (
    <div className="min-h-screen bg-paper text-ink">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-3xl lg:max-w-5xl items-center justify-between gap-3 px-4 py-3.5">
          <Link to="/" className="flex min-w-0 items-center gap-2">
            <img src="/platform-logo.png" alt="Juice Menu" className="h-8 w-8 rounded-lg object-contain" />
            <span className="min-w-0">
              <span className="block truncate font-display text-[15px] font-bold leading-tight">Juice Menu</span>
              <span className="block text-[10.5px] leading-tight text-muted-50">منصة المنيو الرقمي</span>
            </span>
          </Link>
          <span className="shrink-0 rounded-full bg-paper-93b px-2.5 py-1 text-[10.5px] font-bold text-muted-50">آخر تحديث {UPDATED}</span>
        </div>
      </header>

      <main className="mx-auto max-w-3xl lg:max-w-5xl px-4 pb-14 pt-7">
        <h1 className="font-display text-[22px] font-extrabold leading-9 text-brand-strong">{title}</h1>
        <p className="mb-6 mt-1.5 text-[13px] leading-7 text-muted">{intro}</p>
        {children}

        <div className="mt-8 rounded-[20px] border border-line bg-white p-4">
          <p className="mb-2.5 flex items-center gap-1.5 text-[12.5px] font-bold text-ink">
            <Mail className="h-4 w-4 shrink-0 text-brand-strong" aria-hidden="true" />
            التواصل
          </p>
          <p className="text-[13px] leading-7 text-muted">
            أي سؤال عن الصفحة دي أو عن حساب المحل: <span dir="ltr" className="font-bold text-ink">{CONTACT_EMAIL}</span>
          </p>
        </div>

        {operator && (
          <div className="mt-4">
            <p className="mb-1 text-[12.5px] font-bold text-ink">المسؤول عن البيانات</p>
            <OperatorLines />
          </div>
        )}

        <nav className="mt-6 flex flex-wrap gap-2">
          {PAGES.filter((page) => page.to !== current).map((page) => (
            <Link
              key={page.to}
              to={page.to}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-line bg-white px-3.5 text-[12px] font-bold text-brand-strong"
            >
              {page.label}
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          ))}
        </nav>
      </main>
    </div>
  )
}

export function TermsPage() {
  return (
    <LegalShell
      title="الشروط والأحكام"
      current="/terms"
      intro="الشروط دي بتنظم استخدام منصة Juice Menu للمحلات وفريقها. استخدام المحل للمنصة معناه إنه موافق على اللي مكتوب هنا."
    >
      <Section title="١. الخدمة">
        <p>
          Juice Menu منصة منيو رقمي للمحلات: صفحة منيو بكود QR لكل محل، واستقبال طلبات أونلاين وتوصيل وطلبات طاولات، ولوحة
          لفريق المحل والباريستا، وتقارير يومية، وإشعارات طلبات على الموبايل، ودعم على واتساب.
        </p>
        <p>المنصة بتشغّل الموقع وبتوفر الحساب والبنية التقنية. المحل هو المسؤول عن محتواه: المنتجات والأسعار والصور ومواعيد العمل.</p>
        <div className="mt-1">
          <p className="mb-1 text-[12.5px] font-bold text-ink">مقدم الخدمة</p>
          <OperatorLines />
        </div>
      </Section>

      <Section title="٢. مين يقدر يفتح محل">
        <p>الحساب بيتفتح لمحل، وصاحب المنصة هو اللي بيعمل حساب المحل وبيسلّم بيانات الدخول لصاحبه.</p>
        <p>الحساب للمحل وفريقه بس، ومينفعش يتشارك بره الفريق. كل طلب بيتم من حساب المحل هو مسؤولية المحل.</p>
      </Section>

      <Section title="٣. الأسعار">
        <p>كل الأسعار بالجنيه المصري، وبتظهر في صفحة الاشتراك قبل ما تبعت الطلب:</p>
        <div className="space-y-2">
          <div className="rounded-2xl border border-line bg-white p-3.5">
            <p className="text-[13px] font-bold text-ink">الباقة الشهرية</p>
            <p className="mt-1 text-[13px]">
              <span className="font-extrabold text-brand-strong">499 ج.م</span> لكل شهر، بدل <span className="text-muted-50 line-through">900 ج.م</span>.
            </p>
          </div>
          <div className="rounded-2xl border border-line bg-white p-3.5">
            <p className="text-[13px] font-bold text-ink">الباقة السنوية</p>
            <p className="mt-1 text-[13px]">
              <span className="font-extrabold text-brand-strong">4,999 ج.م</span> لكل 12 شهر، بدل <span className="text-muted-50 line-through">10,000 ج.م</span>.
            </p>
            <p className="mt-1 text-[12.5px] text-muted">بتوفّر 989 ج.م عن الدفع الشهري لمدة سنة.</p>
          </div>
        </div>
        <p>السعر اللي بتحاسب عليه هو اللي ظاهر في صفحة الاشتراك وقت ما تبعت الطلب. أي تغيير في الأسعار بيسري على الطلبات الجديدة، مش على مدة مدفوعة ومؤكدة.</p>
      </Section>

      <Section title="٤. إزاي الباقة بتبدأ والتجديد">
        <p>الطلب بيتبعت من صفحة الاشتراك بعد التحويل على محفظة الموبايل <span dir="ltr" className="font-bold text-ink">{WALLET_PHONE}</span> مع رقم العملية وصورة التحويل. الباقة بتتفعل أول ما صاحب المنصة يأكد استلام المبلغ.</p>
        <p>التجديد بيبدأ قبل نهاية الباقة بـ14 يوم، والمدة الجديدة بتتحسب من آخر يوم في الباقة الحالية، مش من يوم الدفع، فمفيش أيام بتضيع.</p>
        <p>لو غيّر المحل باقته، الأيام الفاضلة من الباقة الحالية بتتضاف على آخر المدة الجديدة.</p>
        <p>
          لو الباقة خلصت ومفيش تجديد مؤكد، المحل بيفضل شغال خلال فترة السماح المسجلة للمحل، وبعدها الطلبات الجديدة بتتوقف
          والمنيو مش بيظهر للعملاء. بيانات المحل وطلباته بتفضل محفوظة.
        </p>
      </Section>

      <Section title="٥. الاستخدام العادل">
        <p>ممنوع استخدام المنصة في أي حاجة مخالفة للقانون، أو إرسال طلبات وهمية، أو محاولة الوصول لبيانات محل تاني، أو إساءة استخدام الإشعارات أو الخدمة بشكل يعطلها على غيرك.</p>
        <p>صاحب المنصة من حقه يوقف المحل مؤقتًا أو ينهي الخدمة لو حصلت مخالفة زي دي، أو لو فيه استخدام بيهدد أمان المنصة أو بيانات محلات تانية.</p>
      </Section>

      <Section title="٦. مسؤولية المحل">
        <p>المحل مسؤول عن دقة بياناته وأسعاره وتوفر منتجاته، وعن تنفيذ الطلب وتسليمه للعميل، وعن أي تعامل مع العميل بخصوص الطلب أو الشكاوى.</p>
      </Section>

      <Section title="٧. حدود الخدمة">
        <p>المنصة أداة بتوصل طلب العميل للمحل، ومش طرف في العلاقة بين المحل والعميل.</p>
        <p>مش مسؤولين عن انقطاع الإنترنت أو أعطال الأجهزة عند المحل أو العميل، ولا عن أي خسارة ناتجة عن استخدام المنيو أو الطلبات.</p>
      </Section>

      <Section title="٨. تغييرات الشروط">
        <p>ممكن نحدّث الشروط، والنسخة السارية هي المنشورة على الصفحة دي بتاريخ آخر تحديث.</p>
      </Section>
    </LegalShell>
  )
}

export function PrivacyPage() {
  return (
    <LegalShell
      title="الخصوصية"
      current="/privacy"
      operator
      intro="الصفحة دي بتقول بالظبط إيه البيانات اللي بتتجمع، وليه، وفين بتتخزن، ومين بيشوفها، ومين من الخدمات الخارجية بيوصلها حاجة منها."
    >
      <Section title="١. البيانات اللي بنجمعها">
        <p><span className="font-bold text-ink">حساب المحل وفريقه:</span> البريد الإلكتروني، وكلمة المرور (متخزنة مشفرة عند خدمة الدخول، ومحدش يقدر يقراها)، ودور كل واحد في المحل.</p>
        <p>
          <span className="font-bold text-ink">الطلبات:</span> اسم العميل، رقم الموبايل، عنوان التوصيل لو الطلب توصيل، محتوى الطلب
          والملاحظات، رقم الطاولة لو الطلب من طاولة، وحالة الطلب ووقته.
        </p>
        <p><span className="font-bold text-ink">بيانات تشغيل:</span> سجل الطلبات والتقارير اليومية، وإشعارات الطلبات المرتبطة بجهاز الموظف.</p>
      </Section>

      <Section title="٢. بنستخدمها ليه">
        <p>عشان الطلب يوصل للمحل ويتنفذ، ويظهر لفريق المحل في لوحته، وتطلع منه التقارير اليومية، ويوصل إشعار الطلب للموظف. مفيش استخدام تاني للبيانات.</p>
      </Section>

      <Section title="٣. فين البيانات بتتخزن">
        <p>قاعدة البيانات والملفات على Supabase، والموقع مستضاف على Vercel.</p>
        <p>جلسة دخول الموظف بتتخزن في متصفحه، وعلى موبايل العميل بنحفظ نسخة من المنيو واختياراته في المتصفح نفسه (localStorage) عشان تشتغل من غير إنترنت، وبتتمسح بمسح بيانات الموقع من المتصفح.</p>
      </Section>

      <Section title="٤. مين بيشوف بيانات الطلب">
        <p>فريق المحل اللي الطلب بتاعه، وصاحب المنصة لما يحتاج يدعم المحل. كل محل بيشوف طلباته هو بس.</p>
      </Section>

      <Section title="٥. خدمات خارجية بيوصلها جزء من البيانات">
        <p>دي الخدمات اللي المتصفح بيتصل بيها فعلًا، وكل واحدة وبيوصلها إيه:</p>
        <div className="space-y-2">
          <div className="rounded-2xl border border-line bg-white p-3.5">
            <p className="text-[13px] font-bold text-ink">LocationIQ (خرائط OpenStreetMap)</p>
            <p className="mt-1">البحث عن عنوان أو تحويل موقع على الخريطة لعنوان. بيتبعت نص العنوان اللي بيكتبه العميل أو الإحداثيات اللي بيختارها بنفسه على الخريطة، وبيرجع العنوان. اختيار المكان بالدبوس على الخريطة بديل شغّال لو رفض البحث.</p>
          </div>
          <div className="rounded-2xl border border-line bg-white p-3.5">
            <p className="text-[13px] font-bold text-ink">Esri (ArcGIS)</p>
            <p className="mt-1">صور الخريطة (بلاطات Esri) في خريطة موقع المحل في صفحة المنيو، وفي الخريطة اللي بيختار منها العميل عنوان التوصيل. الخريطة نفسها بتترسم في متصفح الزائر، وEsri بتشوف طلب الصور واتصال الزائر زي أي خريطة، من غير ما تعرف اسمه أو رقمه.</p>
          </div>
          <div className="rounded-2xl border border-line bg-white p-3.5">
            <p className="text-[13px] font-bold text-ink">إشعارات المتصفح</p>
            <p className="mt-1">خدمة الإشعارات في نظام الموبايل بتوصلها بيانات الإشعار ووجهة فتحه، عشان تنبه الموظف بطلب جديد.</p>
          </div>
        </div>
        <p>مفيش على الموقع أي أدوات تحليلات أو تتبع إعلاني.</p>
      </Section>

      <Section title="٦. الدفع">
        <p>مفيش أي بيانات كارت على المنصة، ومفيش أي دفع إلكتروني. طلبات العملاء بتتدفع كاش، إما عند الاستلام أو من المحل، ومفيش أي تحويل بيتم من العميل للتطبيق.</p>
        <p>اشتراك المحل هو الحاجة الوحيدة اللي بتتدفع بتحويل على محفظة موبايل، واللي بيتسجل فيه رقم العملية وصورة التحويل، وبيشوفهم صاحب المنصة بس.</p>
      </Section>

      <Section title="٧. مدة الاحتفاظ">
        <p>بنحتفظ ببيانات المحل وطلباته طول ما الحساب شغال، لأن سجل الطلبات والتقارير اليومية جزء من الخدمة. صاحب المحل يقدر يمسح الطلبات المكتملة من لوحة التحكم.</p>
      </Section>

      <Section title="٨. حقوقك">
        <p>
          تقدر تطلب نسخة من بياناتك أو تصحيحها، أو طلب حذف حساب المحل وبياناته، عن طريق التواصل على
          <span dir="ltr" className="mx-1 font-bold text-ink">{CONTACT_EMAIL}</span>. الحذف بيتم بواسطة صاحب المنصة.
        </p>
      </Section>

      <Section title="٩. تغييرات الصفحة">
        <p>ممكن نحدّث الصفحة دي، والنسخة السارية هي المنشورة هنا بتاريخ آخر تحديث.</p>
      </Section>
    </LegalShell>
  )
}

export function RefundsPage() {
  return (
    <LegalShell
      title="سياسة الاسترجاع"
      current="/refunds"
      intro="السياسة دي بتقول بوضوح امتى المبلغ بيرجع وامتى لأ. مفيش استرجاع بعد تفعيل الباقة، إلا لو المنصة هي اللي وقفت خدمة المحل."
    >
      <Section title="القاعدة">
        <p className="rounded-2xl border border-line bg-white p-3.5 text-[13.5px] font-bold text-ink">
          الباقة مش بترجع فلوس بعد ما تتفعل. المبلغ المدفوع مقابل مدة بتشتغل من يوم تأكيد الدفع.
        </p>
      </Section>

      <Section title="الحالة الوحيدة اللي بيرجع فيها مبلغ">
        <p>
          لو المنصة هي اللي أوقفت خدمة المحل، بيرجع للمحل مقابل الأيام الكاملة المتبقية من المدة المدفوعة، بتحويل على نفس
          محفظة الموبايل اللي اتدفع منها.
        </p>
        <p>لو المحل هو اللي وقف الخدمة أو خالف الشروط، المبلغ مش بيرجع.</p>
      </Section>

      <Section title="تفاصيل">
        <p>الأيام اللي استخدمها المحل مش بترجع.</p>
        <p>لو المحل غيّر باقته، الأيام الفاضلة بتتضاف على المدة الجديدة ومش بترجع كفلوس.</p>
        <p>لو الطلب لسه مستني التأكيد ومفيش مبلغ اتحوّل، المحل يقدر يلغي الطلب من صفحة الاشتراك.</p>
      </Section>

      <Section title="إزاي تطلب">
        <p>
          ابعت على <span dir="ltr" className="font-bold text-ink">{CONTACT_EMAIL}</span> باسم المحل ورقم العملية، وبنراجع الطلب
          ونرد على نفس البريد.
        </p>
        <p className="flex items-center gap-1.5">
          <Wallet className="h-4 w-4 shrink-0 text-brand-strong" aria-hidden="true" />
          <span>محفظة الموبايل اللي الدفع بيتم عليها: <span dir="ltr" className="font-bold text-ink">{WALLET_PHONE}</span></span>
        </p>
      </Section>

      <Section title="ملاحظة">
        <p className="flex items-start gap-1.5">
          <ShieldCheck className="mt-1 h-4 w-4 shrink-0 text-brand-strong" aria-hidden="true" />
          <span>الاسترجاع بيتم على نفس المحفظة اللي اتدفع منها، ومفيش استرجاع على محفظة أو حساب تاني.</span>
        </p>
      </Section>
    </LegalShell>
  )
}
