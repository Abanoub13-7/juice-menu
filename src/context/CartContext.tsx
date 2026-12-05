import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import type { CartAddonSnapshot, CartLine } from '../types/cart'
import { canonicalSize, DEFAULT_MENU_ADDONS, getMenuAddonRules, getMenuAddons, type MenuAddon, type AddonRules } from '../lib/addons'
import { getCatalog, getMenuSizeLabels } from '../lib/catalog'
import { isSupabaseConfigured } from '../lib/supabase'
import { scopedGet, scopedSet } from '../lib/scopedStorage'
import { getActiveShopId } from '../lib/shop'

export const MAX_QUANTITY = 50

const STORAGE_KEY = 'city-drink-cart-v1'

interface CartContextValue {
  lines: CartLine[]
  itemCount: number
  subtotal: number
  availableAddons: MenuAddon[]
  /** The add-ons this product still offers at this size: the owner can drop one per product or per size. */
  addonsForProduct: (productId: string, sizeLabel: string) => MenuAddon[]
  /** The live catalog, keyed `${productId}__${size}`: the names to show now, not the ones snapshotted when the line was added. */
  catalogNames: Map<string, { name: string; nameEn: string | null }>
  /** Cup-size labels in English, keyed by the Arabic label the cart stores. */
  sizeLabelsEn: Record<string, string>
  addLine: (input: { productId: string; productName: string; sizeLabel: string; unitPrice: number; quantity: number; notes?: string; addons?: CartAddonSnapshot[] }) => void
  incrementLine: (key: string) => void
  decrementLine: (key: string) => void
  removeLine: (key: string) => void
  clearCart: () => void
}

const CartContext = createContext<CartContextValue | null>(null)

function loadInitialLines(): CartLine[] {
  try {
    const raw = scopedGet(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const valid = parsed.filter((line): line is CartLine => {
      if (!line || typeof line !== 'object') return false
      const candidate = line as Partial<CartLine>
      // In a build without Supabase there is no live catalog to check a stored line
      // against; that check now runs once after mount (see CartProvider) so the static
      // menu it needs is not part of the visitor's download.
      const trusted = typeof candidate.productId === 'string' && typeof candidate.sizeLabel === 'string'
      const validAddons = candidate.addons === undefined || (
        Array.isArray(candidate.addons) && candidate.addons.every((addon) =>
          addon && typeof addon.id === 'string' && typeof addon.name === 'string' &&
          typeof addon.price === 'number' && Number.isFinite(addon.price) && addon.price >= 0
        )
      )
      return Boolean(
        trusted && validAddons &&
        Number.isInteger(candidate.quantity) &&
        (candidate.quantity as number) >= 1 &&
        (candidate.quantity as number) <= MAX_QUANTITY &&
        (candidate.notes === undefined || typeof candidate.notes === 'string'),
      )
    })
    return valid.map((line) => ({ ...line, addons: line.addons ?? [] }))
  } catch {
    // Corrupt/unavailable storage shouldn't crash the app — just start empty.
    return []
  }
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [lines, setLines] = useState<CartLine[]>(loadInitialLines)
  const [availableAddons, setAvailableAddons] = useState<MenuAddon[]>(DEFAULT_MENU_ADDONS)
  const [addonRules, setAddonRules] = useState<AddonRules>({ blockedSizes: [], productsOff: [], rules: [] })
  const [catalogNames, setCatalogNames] = useState<Map<string, { name: string; nameEn: string | null }>>(new Map())
  const [sizeLabelsEn, setSizeLabelsEn] = useState<Record<string, string>>({})

  // A build without a live catalog keeps the built-in menu as the only price list, so a
  // line saved earlier is dropped if it is no longer in it. The menu module is fetched
  // here, after the page is interactive, and never by a visitor on the live site.
  useEffect(() => {
    if (isSupabaseConfigured) return
    let cancelled = false
    void import('../lib/menuLookup').then(({ lookupProductSize }) => {
      if (cancelled) return
      setLines((current) => current.filter((line) => lookupProductSize(line.productId, line.sizeLabel)))
    })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    let mounted = true
    void getMenuAddons().then((items) => {
      if (mounted) setAvailableAddons(items)
    }).catch(() => {
      if (mounted) setAvailableAddons(DEFAULT_MENU_ADDONS)
    })
    return () => { mounted = false }
  }, [])

  useEffect(() => {
    let mounted = true
    void getMenuAddonRules(getActiveShopId()).then((rules) => {
      if (mounted) setAddonRules(rules)
    }).catch(() => {
      if (mounted) setAddonRules({ blockedSizes: [], productsOff: [], rules: [] })
    })
    return () => { mounted = false }
  }, [])

  useEffect(() => {
    try {
      scopedSet(STORAGE_KEY, JSON.stringify(lines))
    } catch {
      // Ignore write failures (private browsing / storage full) — cart still
      // works for the current session, it just won't survive a refresh.
    }
  }, [lines])

  useEffect(() => {
    if (!isSupabaseConfigured) return
    let mounted = true
    void getCatalog().then((rows) => {
      if (!mounted) return
      const live = new Map(rows.map((row) => [`${row.product_id}__${row.size}`, row]))
      setCatalogNames(new Map(rows.map((row) => [
        `${row.product_id}__${row.size}`,
        { name: row.product_name, nameEn: row.product_name_en ?? null },
      ])))
      setLines((current) => current.flatMap((line) => {
        const row = live.get(`${line.productId}__${line.sizeLabel}`)
        if (!row) return []
        return [{ ...line, productName: row.product_name, sizeLabel: row.size, unitPrice: row.unit_price }]
      }))
    }).catch(() => {
      if (mounted) setLines([])
    })
    return () => { mounted = false }
  }, [])

  // Cup sizes are stored in Arabic ('لتر', 'ص'); the English menu shows the translated label.
  useEffect(() => {
    if (!isSupabaseConfigured) return
    let mounted = true
    void getMenuSizeLabels().then((labels) => {
      if (mounted) setSizeLabelsEn(labels)
    }).catch(() => { /* the Arabic label stays */ })
    return () => { mounted = false }
  }, [])

  // The product switch wins, then the product's own row, then the shop-wide blocked sizes.
  const addonsForProduct = useCallback((productId: string, sizeLabel: string) => {
    if (addonRules.productsOff.includes(productId)) return []
    const rows = addonRules.rules.filter((rule) => rule.productId === productId)
    // A single-price product has no size, so only the product-level rules can stop an add-on.
    const size = canonicalSize(sizeLabel)
    return availableAddons.filter((addon) => {
      const rule = rows.find((item) => item.addonId === addon.id)
      if (!rule) return size === null ? true : !addonRules.blockedSizes.includes(size)
      if (!rule.allowed) return false
      if (!rule.allowedSizes) return true
      if (size === null) return true
      return rule.allowedSizes.includes(size)
    })
  }, [availableAddons, addonRules])

  const addLine = useCallback<CartContextValue['addLine']>((input) => {
    const notes = input.notes?.trim().slice(0, 500) || undefined
    const addons = [...(input.addons ?? [])].sort((a, b) => a.id.localeCompare(b.id))
    const addonKey = addons.map((addon) => addon.id).join(',')
    const key = input.productId + '__' + input.sizeLabel + '__' + encodeURIComponent(notes ?? '') + '__' + addonKey
    setLines((prev) => {
      const existing = prev.find((l) => l.key === key)
      if (existing) {
        return prev.map((l) =>
          l.key === key ? { ...l, quantity: Math.min(MAX_QUANTITY, l.quantity + input.quantity) } : l,
        )
      }
      return [...prev, { ...input, key, addons, notes, quantity: Math.min(MAX_QUANTITY, Math.max(1, input.quantity)) }]
    })
  }, [])

  const incrementLine = useCallback((key: string) => {
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, quantity: Math.min(MAX_QUANTITY, l.quantity + 1) } : l)))
  }, [])

  const decrementLine = useCallback((key: string) => {
    setLines((prev) =>
      prev
        .map((l) => (l.key === key ? { ...l, quantity: l.quantity - 1 } : l))
        .filter((l) => l.quantity > 0),
    )
  }, [])

  const removeLine = useCallback((key: string) => {
    setLines((prev) => prev.filter((l) => l.key !== key))
  }, [])

  const clearCart = useCallback(() => setLines([]), [])

  const { itemCount, subtotal } = useMemo(
    () => ({
      itemCount: lines.reduce((sum, l) => sum + l.quantity, 0),
      subtotal: lines.reduce((sum, line) => sum + line.quantity * (line.unitPrice + line.addons.reduce((addonSum, addon) => addonSum + addon.price, 0)), 0),
    }),
    [lines],
  )

  const value = useMemo(
    () => ({ lines, itemCount, subtotal, availableAddons, addonsForProduct, catalogNames, sizeLabelsEn, addLine, incrementLine, decrementLine, removeLine, clearCart }),
    [lines, itemCount, subtotal, availableAddons, addonsForProduct, catalogNames, sizeLabelsEn, addLine, incrementLine, decrementLine, removeLine, clearCart],
  )

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>
}

export function useCart() {
  const ctx = useContext(CartContext)
  if (!ctx) throw new Error('useCart must be used within a CartProvider')
  return ctx
}
