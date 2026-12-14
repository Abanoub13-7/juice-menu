/**
 * Size labels in the customer's language.
 *
 * The catalog keeps the shop's own letters (J, L, XL) because that is how the shop wrote
 * them, and the console is where he edits them: nothing here touches the stored value. The
 * customer's menu shows words instead of letters, because "J 25" tells a customer nothing.
 *
 * The words follow the rank of the ladder, not the letters: the most expensive size is the
 * largest, which is what his own data says (J is dearer than XL, XL dearer than L) and what
 * his Arabic menu has always shown (كبير / وسط / صغير). The rename log has the origin: his
 * «ك» became J and his «ص» became L, so كبير and صغير are his own words coming back.
 *
 * A label that is not one of these letters - «لتر», «2 لتر», «السعر» - is left exactly as it
 * is, in both languages. Those are already the shop's own words and there is nothing to
 * translate.
 */
const LETTER_RANK: Record<string, number> = { J: 3, XL: 2, M: 2, L: 1, S: 1 }

/** The words for a ladder of n sizes, smallest first. */
function wordsFor(n: number, lang: 'ar' | 'en'): string[] {
  const w = lang === 'ar' ? ['صغير', 'وسط', 'كبير', 'كبير أوي'] : ['Small', 'Medium', 'Large', 'Extra large']
  if (n <= 1) return [lang === 'ar' ? 'الحجم' : 'Size']
  if (n === 2) return [w[0], w[2]]
  if (n === 3) return [w[0], w[1], w[2]]
  // Four or more: the smallest is the smallest, the two biggest keep their own words, and
  // every step in between is the middle. Nothing lands on a word that claims more than it is.
  return [w[0], ...new Array(n - 3).fill(w[1]), w[2], w[3]]
}

function isLetter(label: string): boolean {
  return label.trim().toUpperCase() in LETTER_RANK
}

/**
 * The word for one size, ranked inside the product's own ladder.
 *
 * Price decides the order, because that is the shop's own ranking and it survives a shop
 * that writes its ladder in any order. Two sizes get Small and Large; four get Small,
 * Medium, Large, Extra large; equal prices fall back to the letters themselves.
 */
export function sizeWord(sizes: { label: string; price: number }[], label: string, lang: 'ar' | 'en'): string {
  const key = label.trim().toUpperCase()
  if (!isLetter(label)) return label
  const ladder = sizes.filter((s) => isLetter(s.label))
  const ordered = [...ladder].sort(
    (a, b) => b.price - a.price || (LETTER_RANK[b.label.trim().toUpperCase()] ?? 0) - (LETTER_RANK[a.label.trim().toUpperCase()] ?? 0),
  )
  const fromTop = ordered.findIndex((s) => s.label.trim().toUpperCase() === key)
  if (fromTop < 0) return label
  // The words are listed smallest first, the ladder is sorted biggest first.
  return wordsFor(ordered.length, lang)[ordered.length - 1 - fromTop] ?? label
}

/** The same words when the ladder is not at hand: ranked by the letters alone. */
const ALONE: Record<string, { ar: string; en: string }> = {
  J: { ar: 'كبير', en: 'Large' },
  XL: { ar: 'وسط', en: 'Medium' },
  M: { ar: 'وسط', en: 'Medium' },
  L: { ar: 'صغير', en: 'Small' },
  S: { ar: 'صغير', en: 'Small' },
}

export function sizeWordAlone(label: string, lang: 'ar' | 'en'): string {
  return ALONE[label.trim().toUpperCase()]?.[lang] ?? label
}

/** Kept for callers that only have the label: the Arabic word by the letters' own rank. */
export function sizeLabelAr(label: string): string {
  return sizeWordAlone(label, 'ar')
}

/** The English word by the letters' own rank: J reads Large, not J. */
export function sizeLabelEn(label: string): string {
  return sizeWordAlone(label, 'en')
}
