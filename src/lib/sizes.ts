/**
 * Size labels in Arabic.
 *
 * The catalog keeps the shop's own letters (J, L, XL) because that is how the shop
 * wrote them. An Arabic menu that suddenly says "XL" reads as a half-translated page,
 * so the letters get their Arabic words here, in one place, and every screen that
 * shows a size reads from it.
 */
const AR: Record<string, string> = {
  // The shop's own letters, in the order he set them: صغير is L, الوسط is XL,
  // والكبير is J. Reading them the other way round put the wrong price under the
  // wrong word on every sheet.
  J: 'كبير',
  L: 'صغير',
  XL: 'وسط',
}

export function sizeLabelAr(label: string): string {
  return AR[label.trim().toUpperCase()] ?? label
}
