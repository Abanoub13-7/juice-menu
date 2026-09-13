import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
let source = fs.readFileSync(path.join(root, 'src', 'data', 'menu.ts'), 'utf8')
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

const products = new Function(`${source}\nreturn getAllProducts();`)()
const expected = products.flatMap(({ product, categoryId, categoryName, subcategoryId, subcategoryName }, productIndex) => product.sizes.map((size, sizeIndex) => ({
  product_id: product.id,
  product_name: product.name,
  size: size.label,
  unit_price: size.price,
  ingredients: product.ingredients ?? null,
  category_id: categoryId,
  category_name: categoryName,
  subcategory_id: subcategoryId ?? null,
  subcategory_name: subcategoryName ?? null,
  product_sort_order: productIndex + 1,
  size_sort_order: sizeIndex + 1,
})))

const url = process.env.VITE_SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !key) {
  console.error('Set VITE_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY for the read-only live comparison.')
  console.log(JSON.stringify({ expectedProducts: products.length, expectedRows: expected.length, productsWithIngredients: products.filter(({ product }) => product.ingredients).length }, null, 2))
  process.exitCode = 2
} else {
  const supabase = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data, error } = await supabase.from('menu_catalog').select('product_id,product_name,size,unit_price,ingredients,category_id,category_name,subcategory_id,subcategory_name,product_sort_order,size_sort_order,is_active,product_is_active').order('product_sort_order').order('size_sort_order')
  if (error) throw error
  const actual = data ?? []
  const mismatches = []
  if (actual.length !== expected.length) mismatches.push(`row count: expected ${expected.length}, got ${actual.length}`)
  if (new Set(actual.map((row) => row.product_id)).size !== products.length) mismatches.push(`product count: expected ${products.length}, got ${new Set(actual.map((row) => row.product_id)).size}`)
  const fields = ['product_id', 'product_name', 'size', 'unit_price', 'ingredients', 'category_id', 'category_name', 'subcategory_id', 'subcategory_name', 'product_sort_order', 'size_sort_order']
  const actualByKey = new Map(actual.map((row) => [`${row.product_id}__${row.size}`, row]))
  for (const row of expected) {
    const found = actualByKey.get(`${row.product_id}__${row.size}`)
    if (!found) { mismatches.push(`missing row: ${row.product_id} / ${row.size}`); continue }
    for (const field of fields) if (String(found[field] ?? '') !== String(row[field] ?? '')) mismatches.push(`${field} mismatch for ${row.product_id} / ${row.size}: expected ${JSON.stringify(row[field])}, got ${JSON.stringify(found[field])}`)
  }
  const inactive = actual.filter((row) => !row.is_active || !row.product_is_active)
  console.log(JSON.stringify({ expectedProducts: products.length, expectedRows: expected.length, actualProducts: new Set(actual.map((row) => row.product_id)).size, actualRows: actual.length, productsWithIngredients: products.filter(({ product }) => product.ingredients).length, inactiveRows: inactive.length, mismatchCount: mismatches.length, mismatches: mismatches.slice(0, 100) }, null, 2))
  if (mismatches.length) process.exitCode = 1
}
