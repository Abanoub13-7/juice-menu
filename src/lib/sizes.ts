/**
 * Size labels in Arabic.
 *
 * The catalog keeps the shop's own letters (J, L, XL) because that is how the shop
 * wrote them. An Arabic menu that suddenly says "XL" reads as a half-translated page,
 * so the letters get their Arabic words here, in one place, and every screen that
 * shows a size reads from it.
 */
const AR: Record<string, string> = {
  J: 'صغير',
  L: 'كبير',
  XL: 'كبير جدًا',
}

export function sizeLabelAr(label: string): string {
  return AR[label.trim().toUpperCase()] ?? label
}
