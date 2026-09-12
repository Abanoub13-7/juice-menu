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
const rows = getProducts.flatMap(({ product }) => product.sizes.map((size) => ({
  productId: product.id,
  productName: product.name,
  size: size.label,
  price: size.price,
})))

const quote = (value) => `'${String(value).replaceAll("'", "''")}'`
const lines = [
  '-- Generated from src/data/menu.ts. Do not edit prices here.',
  'insert into public.menu_catalog (product_id, product_name, size, unit_price) values',
  ...rows.map((row, index) => `  (${quote(row.productId)}, ${quote(row.productName)}, ${quote(row.size)}, ${row.price})${index === rows.length - 1 ? '' : ','}`),
  'on conflict (product_id, size) do update set product_name = excluded.product_name, unit_price = excluded.unit_price;',
  '',
  '-- Review removed menu rows before deleting them from production catalog data.',
]
fs.writeFileSync(outputPath, `${lines.join('\n')}\n`)
console.log(`Generated ${rows.length} catalog rows at ${path.relative(root, outputPath)}`)
