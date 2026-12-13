import { Lock, Phone } from 'lucide-react'
import { useLanguage } from '../lib/language'

/**
 * What a guest sees instead of the menu when staff have closed the table he scanned.
 *
 * A closed table is not a menu that quietly refuses the order: it keeps its number, its
 * code and its history, and until staff open it again there is nothing to order at it. A
 * scan cannot open a table on its own, so this screen says so plainly and gives the guest
 * the one thing that helps: the shop's phone.
 */
export default function TableClosed({
  nameAr,
  nameEn,
  phone,
  tableNumber,
  expired,
}: {
  nameAr: string
  nameEn?: string | null
  phone?: string | null
  tableNumber?: number | null
  /** Set when the visit ran out of its hour instead of being closed by staff. */
  expired?: string | null
}) {
  const { lang, pick } = useLanguage()
  return (
    <div dir={lang === 'en' ? 'ltr' : 'rtl'} className="flex min-h-screen flex-col items-center justify-center bg-paper px-6 py-10 text-center text-ink">
      <div className="w-full max-w-md rounded-3xl border border-line bg-white p-6 shadow-sm">
        <span className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 text-amber-800">
          <Lock className="h-7 w-7" aria-hidden="true" />
        </span>
        <h1 className="font-display text-xl font-bold">
          {expired ? pick('Table session ended', 'جلسة الطاولة خلصت') : pick('Table closed', 'الطاولة مقفولة')}
          {tableNumber ? ` · ${pick(`Table ${tableNumber}`, `طاولة ${tableNumber}`)}` : ''}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          {expired
            ? expired
            : pick(
                `This table is closed right now at ${pick(nameEn, nameAr)}. Ask the cashier to open it, then scan the code again.`,
                `${tableNumber ? `الطاولة رقم ${tableNumber}` : 'الطاولة دي'} مقفولة دلوقتي في ${pick(nameEn, nameAr)}. كلّم الكاشير يفتحهالك، وبعدها امسح الكود تاني.`,
              )}
        </p>
        {phone && (
          <a
            href={`tel:${phone}`}
            className="mt-5 inline-flex items-center gap-2 rounded-full border border-line-86 px-4 py-2 text-sm font-bold text-brand-strong"
          >
            <Phone className="h-4 w-4" aria-hidden="true" />
            {pick('Call the shop', 'كلّم المحل')}
          </a>
        )}
      </div>
    </div>
  )
}
