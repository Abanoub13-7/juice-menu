import { getCategoryVisual } from '../data/categoryVisuals'

interface CategoryTileProps {
  visualKey: string | undefined
  size?: 'sm' | 'lg'
}

/**
 * Renders a decorative gradient tile with a category-appropriate icon in
 * place of a product photo. This is visual flavor only — it is derived
 * purely from the category/subcategory id, never from the product's name or
 * price, and can be swapped for real photography later by editing
 * `data/categoryVisuals.ts` or replacing this component.
 */
export default function CategoryTile({ visualKey, size = 'sm' }: CategoryTileProps) {
  const { icon: Icon, gradient } = getCategoryVisual(visualKey)
  const dims = size === 'lg' ? 'h-16 w-16' : 'h-12 w-12'
  const iconDims = size === 'lg' ? 'h-7 w-7' : 'h-5 w-5'

  return (
    <div
      className={`flex ${dims} shrink-0 items-center justify-center rounded-xl bg-gradient-to-br ${gradient} shadow-inner`}
      aria-hidden="true"
    >
      <Icon className={`${iconDims} text-white/90`} strokeWidth={1.75} />
    </div>
  )
}
