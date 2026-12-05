/**
 * A single size/price pairing for a product.
 * `label` preserves the PDF's own terminology (e.g. "J", "XL", "L",
 * "ص" (small), "ك" (large), "لتر", "لتر ونصف", "2لتر", "4لتر").
 */
export interface SizeOption {
  label: string
  price: number
  /** The English label from menu_size_labels, when the shop has one. */
  labelEn?: string
}

/**
 * A menu item. `ingredients` is only set for combination drinks
 * (cocktails / diet blends) where the PDF lists a "+" separated recipe
 * instead of a description.
 */
export interface Product {
  id: string
  name: string
  /** English draft typed or generated in the panel; the page falls back to `name`. */
  nameEn?: string
  ingredients?: string
  ingredientsEn?: string
  sizes: SizeOption[]
  /** Set for products flagged in DATA_REVIEW.md as needing manual price confirmation. */
  needsReview?: boolean
  /** Product price can vary with seasonal availability. */
  seasonalPrice?: boolean
}

export interface Subcategory {
  id: string
  name: string
  nameEn?: string
  products: Product[]
}

export interface Category {
  id: string
  name: string
  nameEn?: string
  imageUrl?: string
  /** Flat categories set `products` directly. */
  products?: Product[]
  /** Grouped categories (e.g. fresh fruit by flavor) set `subcategories` instead. */
  subcategories?: Subcategory[]
}
