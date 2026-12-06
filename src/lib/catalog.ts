import type { Category, Product } from '../types/menu'
import { supabase } from './supabase'
import { getActiveShopId } from './shop'
import { getMenuBundle } from './menuBundle'

export interface CatalogRow {
  product_id: string
  product_name: string
  size: string
  unit_price: number
  ingredients: string | null
  category_id: string
  category_name: string
  subcategory_id: string | null
  subcategory_name: string | null
  product_sort_order: number
  size_sort_order: number
  is_active: boolean
  product_is_active: boolean
  seasonal_price: boolean
  product_name_en?: string | null
  ingredients_en?: string | null
  category_name_en?: string | null
  subcategory_name_en?: string | null
  en_reviewed?: boolean | null
}
export interface MenuCategory { id: string; name: string; image_url: string | null; sort_order: number; is_active: boolean; name_en?: string | null; en_reviewed?: boolean | null }

/**
 * Raw row shape returned by the category RPCs.
 * `get_menu_categories` (public) lists active rows only, so it has no
 * `is_active` column, while `get_menu_categories_admin` always returns it.
 */
interface MenuCategoryRow {
  id: string
  name: string
  image_url: string | null
  sort_order: number
  is_active?: boolean | null
  name_en?: string | null
  en_reviewed?: boolean | null
}

export interface CatalogProduct {
  product_id: string
  product_name: string
  product_name_en: string | null
  ingredients_en: string | null
  category_id: string
  category_name: string
  subcategory_id: string | null
  subcategory_name: string | null
  sizes: CatalogRow[]
  is_active: boolean
  product_is_active: boolean
  seasonal_price: boolean
}

export class CatalogError extends Error {
  userMessage: string

  constructor(userMessage: string, technicalMessage?: string) {
    super(technicalMessage ?? userMessage)
    this.userMessage = userMessage
  }
}

function requireClient() {
  if (!supabase) {
    throw new CatalogError('المنيو غير متاحة حاليًا، برجاء المحاولة لاحقًا', 'Supabase is not configured')
  }
  return supabase
}

export async function getCatalog(): Promise<CatalogRow[]> {
  // One bundle read serves the catalog, the categories and the size labels at once. It is
  // null when the function is not installed, and then the separate read below runs.
  const bundle = await getMenuBundle(getActiveShopId())
  if (bundle) return parseCatalogResponse(bundle.catalog, null)
  const { data, error } = await requireClient().rpc('get_menu_catalog_v2', { p_shop_id: getActiveShopId() })
  return parseCatalogResponse(data, error)
}
/**
 * Maps a raw RPC row to `MenuCategory`.
 * A missing `is_active` means the row came from the public RPC, which lists
 * active rows only, so it is reported as active.
 */
function mapMenuCategory(row: MenuCategoryRow): MenuCategory {
  return {
    id: String(row.id),
    name: String(row.name),
    image_url: row.image_url ? String(row.image_url) : null,
    sort_order: Number(row.sort_order),
    is_active: row.is_active === undefined || row.is_active === null ? true : Boolean(row.is_active),
    name_en: row.name_en ? String(row.name_en) : null,
    en_reviewed: row.en_reviewed === undefined || row.en_reviewed === null ? false : Boolean(row.en_reviewed),
  }
}

export async function getMenuCategories(): Promise<MenuCategory[]> {
  const bundle = await getMenuBundle(getActiveShopId())
  if (bundle) return bundle.categories.map((row) => mapMenuCategory(row as unknown as MenuCategoryRow))
  const { data, error } = await requireClient().rpc('get_menu_categories', { p_shop_id: getActiveShopId() })
  if (error || !Array.isArray(data)) throw new CatalogError('تعذر تحميل الفئات', error?.message)
  return (data as MenuCategoryRow[]).map((row) => mapMenuCategory(row))
}
export async function getAdminMenuCategories(): Promise<MenuCategory[]> {
  const { data, error } = await requireClient().rpc('get_menu_categories_admin', { p_shop_id: getActiveShopId() })
  if (error || !Array.isArray(data)) throw new CatalogError('تعذر تحميل الفئات', error?.message)
  return (data as MenuCategoryRow[]).map((row) => mapMenuCategory(row))
}
export async function saveMenuCategory(input: MenuCategory): Promise<void> {
  const id = input.id.trim(); const name = input.name.trim()
  if (!/^[a-z0-9-]+$/.test(id) || !name) throw new CatalogError('بيانات الفئة غير صالحة')
  const { error } = await requireClient().rpc('admin_upsert_menu_category', { p_id: id, p_name: name, p_image_url: input.image_url?.trim() || null, p_sort_order: input.sort_order, p_is_active: input.is_active, p_shop_id: getActiveShopId() })
  if (error) throw new CatalogError('تعذر حفظ الفئة', error.message)
}
export async function moveMenuCategory(id:string,direction:number): Promise<void> { const {error}=await requireClient().rpc('admin_move_menu_category',{p_id:id,p_direction:direction,p_shop_id:getActiveShopId()}); if(error) throw new CatalogError('تعذر ترتيب الفئة',error.message) }
export async function deleteMenuCategory(id:string): Promise<void> { const {error}=await requireClient().rpc('admin_delete_menu_category',{p_id:id,p_shop_id:getActiveShopId()}); if(error) throw new CatalogError('تعذر حذف الفئة',error.message) }

/**
 * Saves a product's English line for every size of that product in one call.
 * The reviewed flag is what the panel shows as "needs review".
 */
export async function saveProductEnglish(input: { productId: string; nameEn: string; ingredientsEn: string; reviewed: boolean }): Promise<number> {
  const { data, error } = await requireClient().rpc('admin_set_product_english', {
    p_product_id: input.productId,
    p_product_name_en: input.nameEn.trim() || null,
    p_ingredients_en: input.ingredientsEn.trim() || null,
    p_en_reviewed: input.reviewed,
    p_shop_id: getActiveShopId(),
  })
  if (error) throw new CatalogError('تعذر حفظ الترجمة', error.message)
  return Number(data ?? 0)
}

export async function saveCategoryEnglish(input: { id: string; nameEn: string; reviewed: boolean }): Promise<void> {
  const { error } = await requireClient().rpc('admin_set_category_english', {
    p_id: input.id,
    p_name_en: input.nameEn.trim() || null,
    p_en_reviewed: input.reviewed,
    p_shop_id: getActiveShopId(),
  })
  if (error) throw new CatalogError('تعذر حفظ الترجمة', error.message)
}

export async function getAdminCatalog(): Promise<CatalogRow[]> {
  const { data, error } = await requireClient().rpc('get_menu_catalog_admin_v2', { p_shop_id: getActiveShopId() })
  return parseCatalogResponse(data, error)
}

function parseCatalogResponse(data: unknown, error: { message?: string } | null): CatalogRow[] {
  if (error || !Array.isArray(data)) {
    throw new CatalogError('تعذر تحميل الأسعار الحالية', error?.message)
  }

  return data.map((row) => ({
    product_id: String(row.product_id),
    product_name: String(row.product_name),
    size: String(row.size),
    unit_price: Number(row.unit_price),
    ingredients: row.ingredients ? String(row.ingredients) : null,
    category_id: String(row.category_id),
    category_name: String(row.category_name),
    subcategory_id: row.subcategory_id ? String(row.subcategory_id) : null,
    subcategory_name: row.subcategory_name ? String(row.subcategory_name) : null,
    product_sort_order: Number(row.product_sort_order),
    size_sort_order: Number(row.size_sort_order),
    is_active: Boolean(row.is_active),
    product_is_active: Boolean(row.product_is_active),
    seasonal_price: Boolean(row.seasonal_price),
    product_name_en: row.product_name_en ? String(row.product_name_en) : null,
    ingredients_en: row.ingredients_en ? String(row.ingredients_en) : null,
    category_name_en: row.category_name_en ? String(row.category_name_en) : null,
    subcategory_name_en: row.subcategory_name_en ? String(row.subcategory_name_en) : null,
    en_reviewed: row.en_reviewed === undefined || row.en_reviewed === null ? false : Boolean(row.en_reviewed),
  }))
}

/** Cup sizes are a fixed short list, translated once in menu_size_labels. */
export async function getMenuSizeLabels(): Promise<Record<string, string>> {
  const bundle = await getMenuBundle(getActiveShopId())
  if (bundle && bundle.size_labels.length > 0) {
    const fromBundle: Record<string, string> = {}
    for (const row of bundle.size_labels) fromBundle[String(row.label_ar)] = String(row.label_en)
    return fromBundle
  }
  const { data, error } = await requireClient().from('menu_size_labels').select('label_ar,label_en')
  if (error || !Array.isArray(data)) return {}
  const map: Record<string, string> = {}
  for (const row of data) map[String(row.label_ar)] = String(row.label_en)
  return map
}

export async function updateCatalogPrice(productId: string, size: string, unitPrice: number): Promise<CatalogRow> {
  if (!Number.isFinite(unitPrice) || unitPrice <= 0 || Math.round(unitPrice * 100) !== unitPrice * 100) {
    throw new CatalogError('أدخل سعرًا موجبًا وبحد أقصى منزلتين عشريتين')
  }

  const { data, error } = await requireClient().rpc('update_catalog_price', {
    p_shop_id: getActiveShopId(),
    p_product_id: productId,
    p_size: size,
    p_unit_price: unitPrice,
  })
  if (error || !data || Array.isArray(data)) {
    throw new CatalogError('تعذر تحديث السعر', error?.message)
  }

  return {
    product_id: String(data.product_id),
    product_name: String(data.product_name),
    size: String(data.size),
    unit_price: Number(data.unit_price),
    ingredients: data.ingredients ? String(data.ingredients) : null,
    category_id: String(data.category_id),
    category_name: String(data.category_name),
    subcategory_id: data.subcategory_id ? String(data.subcategory_id) : null,
    subcategory_name: data.subcategory_name ? String(data.subcategory_name) : null,
    product_sort_order: Number(data.product_sort_order),
    size_sort_order: Number(data.size_sort_order),
    is_active: Boolean(data.is_active),
    product_is_active: Boolean(data.product_is_active),
    seasonal_price: Boolean(data.seasonal_price),
  }
}

async function catalogMutation(name: string, args: Record<string, unknown>): Promise<CatalogRow | CatalogRow[]> {
  const { data, error } = await requireClient().rpc(name, { ...args, p_shop_id: getActiveShopId() })
  if (error || !data) throw new CatalogError('تعذر تحديث الكتالوج', error?.message)
  if (Array.isArray(data)) return parseCatalogResponse(data, null)
  return parseCatalogResponse([data], null)[0]
}

/**
 * Put a product at a chosen place among its category's products. 1 is the first
 * place and null is the end. Only that category is renumbered, so nothing else in
 * the catalog moves and every other product keeps its place.
 */
export async function setProductPosition(productId: string, position: number | null): Promise<void> {
  const { error } = await requireClient().rpc('admin_set_product_position', {
    p_product_id: productId,
    p_position: position,
    p_shop_id: getActiveShopId(),
  })
  if (error) throw new CatalogError('تعذر تحديد مكان المنتج', error.message)
}

export async function setProductSeasonalPrice(productId: string, seasonalPrice: boolean): Promise<void> {
  const { error } = await requireClient().rpc('admin_set_product_seasonal_price', { p_product_id: productId, p_seasonal_price: seasonalPrice, p_shop_id: getActiveShopId() })
  if (error) throw new CatalogError('تعذر تحديث حالة السعر الموسمي', error.message)
}

/**
 * Removes a stopped product from the catalog. The database refuses anything that is still
 * active, so a live product cannot disappear by a mis-tap; order history keeps its own
 * snapshot of the line and is not affected.
 */
export async function deleteCatalogProduct(productId: string): Promise<number> {
  const { data, error } = await requireClient().rpc('admin_delete_product', { p_product_id: productId, p_shop_id: getActiveShopId() })
  if (error) throw new CatalogError('تعذر حذف المنتج', error.message)
  return Number(data ?? 0)
}

export async function setProductActive(productId: string, isActive: boolean): Promise<void> {
  const { error } = await requireClient().rpc('admin_set_product_active', { p_product_id: productId, p_is_active: isActive, p_shop_id: getActiveShopId() })
  if (error) throw new CatalogError('تعذر تحديث حالة المنتج', error.message)
}

export async function setSizeActive(productId: string, size: string, isActive: boolean): Promise<CatalogRow> {
  return await catalogMutation('admin_set_size_active', { p_product_id: productId, p_size: size, p_is_active: isActive }) as CatalogRow
}

export async function addCatalogSize(productId: string, size: string, unitPrice: number): Promise<CatalogRow> {
  return await catalogMutation('admin_add_size', { p_product_id: productId, p_size: size, p_unit_price: unitPrice }) as CatalogRow
}

export async function updateCatalogProduct(input: { productId: string; productName: string; categoryId: string; categoryName: string; ingredients?: string; subcategoryId?: string; subcategoryName?: string }): Promise<void> {
  await catalogMutation('admin_update_product', {
    p_product_id: input.productId,
    p_product_name: input.productName,
    p_category_id: input.categoryId,
    p_category_name: input.categoryName,
    p_ingredients: input.ingredients ?? null,
    p_subcategory_id: input.subcategoryId ?? null,
    p_subcategory_name: input.subcategoryName ?? null,
  })
}

export async function getNextProductId(): Promise<string> {
  const { data, error } = await requireClient().rpc('admin_get_next_product_id', { p_shop_id: getActiveShopId() })
  if (error || typeof data !== 'string' || !/^p[0-9]+$/.test(data)) {
    throw new CatalogError('تعذر معرفة معرف المنتج التالي', error?.message)
  }
  return data
}

export async function createCatalogProduct(input: { productName: string; categoryId: string; categoryName: string; sizes: Array<{ size: string; price: number }>; ingredients?: string; subcategoryId?: string; subcategoryName?: string }): Promise<CatalogRow[]> {
  return await catalogMutation('admin_create_product_auto', {
    p_product_name: input.productName,
    p_category_id: input.categoryId,
    p_category_name: input.categoryName,
    p_ingredients: input.ingredients ?? null,
    p_sizes: input.sizes,
    p_subcategory_id: input.subcategoryId ?? null,
    p_subcategory_name: input.subcategoryName ?? null,
  }) as CatalogRow[]
}

export function mergeCatalogPrices(categories: Category[], rows: CatalogRow[]): Category[] {
  const prices = new Map(rows.map((row) => [`${row.product_id}__${row.size}`, row.unit_price]))
  const updateProduct = (product: Product): Product => ({
    ...product,
    sizes: product.sizes.map((size) => ({
      ...size,
      price: prices.get(`${product.id}__${size.label}`) ?? size.price,
    })),
  })

  return categories.map((category) => ({
    ...category,
    products: category.products?.map(updateProduct),
    subcategories: category.subcategories?.map((subcategory) => ({
      ...subcategory,
      products: subcategory.products.map(updateProduct),
    })),
  }))
}

export function buildLiveCategories(rows: CatalogRow[], fallback: Category[], managedCategories: MenuCategory[] = [], sizeLabels: Record<string, string> = {}): Category[] {
  const fallbackProducts = new Map(getAllProducts(fallback).map(({ product }) => [product.id, product]))
  const categories = new Map<string, Category>()
  const liveProducts = new Map<string, Product>()

  for (const row of rows) {
    let category = categories.get(row.category_id)
    if (!category) {
      const managed = managedCategories.find((item) => item.id === row.category_id)
      category = {
        id: row.category_id,
        name: managed?.name ?? row.category_name,
        nameEn: managed?.name_en ?? row.category_name_en ?? undefined,
        imageUrl: managed?.image_url ?? undefined,
        products: [],
      }
      categories.set(row.category_id, category)
    }
    const source = fallbackProducts.get(row.product_id)
    const target = liveProducts.get(row.product_id) ?? (source
      ? { ...source, sizes: [] }
      : { id: row.product_id, name: row.product_name, sizes: [] })
    liveProducts.set(row.product_id, target)
    target.name = row.product_name
    target.nameEn = row.product_name_en ?? undefined
    target.ingredients = row.ingredients ?? undefined
    target.ingredientsEn = row.ingredients_en ?? undefined
    target.seasonalPrice = row.seasonal_price
    const size = { label: row.size, price: row.unit_price, labelEn: sizeLabels[row.size] ?? undefined }
    const existing = target.sizes.find((item) => item.label === row.size)
    if (existing) existing.price = row.unit_price
    else target.sizes.push(size)
    if (row.subcategory_id) {
      category.subcategories ??= []
      category.products = undefined
      let subcategory = category.subcategories.find((item) => item.id === row.subcategory_id)
      if (!subcategory) {
        subcategory = {
          id: row.subcategory_id,
          name: row.subcategory_name ?? row.subcategory_id,
          nameEn: row.subcategory_name_en ?? undefined,
          products: [],
        }
        category.subcategories.push(subcategory)
      }
      if (!subcategory.products.some((item) => item.id === target.id)) subcategory.products.push(target)
    } else if (!category.products?.some((item) => item.id === target.id)) {
      category.products?.push(target)
    }
  }

  for (const managed of managedCategories) if (!categories.has(managed.id)) categories.set(managed.id, { id: managed.id, name: managed.name, imageUrl: managed.image_url ?? undefined, products: [] })
  return Array.from(categories.values()).sort((a, b) => managedCategories.findIndex((item) => item.id === a.id) - managedCategories.findIndex((item) => item.id === b.id))
}

export function groupCatalogProducts(rows: CatalogRow[]): CatalogProduct[] {
  const products = new Map<string, CatalogProduct>()
  for (const row of rows) {
    const product = products.get(row.product_id) ?? {
      product_id: row.product_id,
      product_name: row.product_name,
      product_name_en: row.product_name_en ?? null,
      ingredients_en: row.ingredients_en ?? null,
      category_id: row.category_id,
      category_name: row.category_name,
      subcategory_id: row.subcategory_id,
      subcategory_name: row.subcategory_name,
      sizes: [],
      is_active: false,
      product_is_active: row.product_is_active,
      seasonal_price: row.seasonal_price,
    }
    product.sizes.push(row)
    product.product_name_en ??= row.product_name_en ?? null
    product.ingredients_en ??= row.ingredients_en ?? null
    product.seasonal_price ||= row.seasonal_price
    product.is_active ||= row.is_active && row.product_is_active
    products.set(row.product_id, product)
  }
  return Array.from(products.values())
}

function getAllProducts(categories: Category[]) {
  return categories.flatMap((category) => category.products?.map((product) => ({ product })) ?? category.subcategories?.flatMap((subcategory) => subcategory.products.map((product) => ({ product }))) ?? [])
}
