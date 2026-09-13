import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const sourcePath = path.join(root, 'src', 'data', 'menu.ts')
const outputPath = path.join(root, 'supabase', 'catalog.sql')
let source = fs.readFileSync(sourcePath, 'utf8')

source = source
  .replace(/^import[^\n]+\n/gm, '')
  .replace(/export interface SearchableProduct \{[\s\S]*?\n\}/, '')
  .replace(/export /g, '')
  .replace(/: number/g, '')
  .replace(/: string/g, '')
  .replace(/: SizeOption\[\]/g, '')
  .replace(/: Product\[\]/g, '')
  .replace(/: Category\[\]/g, '')
  .replace(/: Product/g, '')
  .replace(/: SearchableProduct\[\]/g, '')
  .replace(/opts\?\s*:\s*\{ ingredients\?; needsReview\?\s*:\s*boolean \}/g, 'opts')

const getProducts = new Function(`${source}\nreturn getAllProducts();`)()
const rows = getProducts.flatMap(({ product, categoryId, categoryName, subcategoryId, subcategoryName }, productIndex) => product.sizes.map((size, sizeIndex) => ({
  productId: product.id,
  productName: product.name,
  size: size.label,
  price: size.price,
  categoryId,
  categoryName,
  subcategoryId,
  subcategoryName,
  ingredients: product.ingredients,
  productSortOrder: productIndex + 1,
  sizeSortOrder: sizeIndex + 1,
})))

const quote = (value) => value === null || value === undefined ? 'null' : `'${String(value).replaceAll("'", "''")}'`
const lines = [
  '-- Generated from src/data/menu.ts. Do not edit prices here.',
  'insert into public.menu_catalog (product_id, product_name, size, unit_price, ingredients, category_id, category_name, subcategory_id, subcategory_name, product_sort_order, size_sort_order) values',
  ...rows.map((row, index) => `  (${quote(row.productId)}, ${quote(row.productName)}, ${quote(row.size)}, ${row.price}, ${quote(row.ingredients)}, ${quote(row.categoryId)}, ${quote(row.categoryName)}, ${quote(row.subcategoryId)}, ${quote(row.subcategoryName)}, ${row.productSortOrder}, ${row.sizeSortOrder})${index === rows.length - 1 ? '' : ','}`),
  'on conflict (product_id, size) do update set product_name = excluded.product_name, unit_price = excluded.unit_price, ingredients = excluded.ingredients, category_id = excluded.category_id, category_name = excluded.category_name, subcategory_id = excluded.subcategory_id, subcategory_name = excluded.subcategory_name, product_sort_order = excluded.product_sort_order, size_sort_order = excluded.size_sort_order;',
  '',
  '-- Review removed menu rows before deleting them from production catalog data.',
]
fs.writeFileSync(outputPath, `${lines.join('\n')}\n`)
console.log(`Generated ${rows.length} catalog rows at ${path.relative(root, outputPath)}`)
