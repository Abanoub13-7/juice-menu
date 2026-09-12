/**
 * A single line item in the customer's cart. Snapshots the product name,
 * size label, and unit price at the moment it was added so that later menu
 * edits never change what's already sitting in someone's cart.
 */
export interface CartLine {
  /** Stable key: `${productId}__${sizeLabel}` — lets the same product with
   *  two different sizes exist as two separate lines. */
  key: string
  productId: string
  productName: string
  sizeLabel: string
  unitPrice: number
  quantity: number
}

export interface CartTotals {
  itemCount: number
  subtotal: number
}
