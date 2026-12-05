import type { Product } from '../types/menu'

export type ImageMatch = 'dedicated' | 'shared' | 'approximate'

export interface ProductImageSource {
  url: string
  credit: string
  match: ImageMatch
}

const image = (id: string, credit: string, match: ImageMatch = 'shared'): ProductImageSource => ({
  url: `https://images.unsplash.com/${id}?auto=format&fit=crop&w=720&q=78`,
  credit: `Unsplash photo: ${credit}`,
  match,
})

const directImage = (url: string, credit: string, match: ImageMatch = 'dedicated'): ProductImageSource => ({
  url,
  credit,
  match,
})

const ASSETS = {
  orange: image('photo-1600271886742-f049cd451bba', 'orange juice glass', 'dedicated'),
  mango: image('photo-1546173159-315724a31696', 'mango and citrus smoothie', 'dedicated'),
  strawberry: image('photo-1579954115545-a95591f28bfc', 'strawberry smoothie glass', 'dedicated'),
  lemonMint: image('photo-1497534446932-c925b458314e', 'fresh fruit and mint cooler', 'dedicated'),
  green: image('photo-1610970881699-44a5587cabec', 'green smoothie', 'shared'),
  mixedFruit: image('photo-1553530666-ba11a7da3888', 'mixed berry smoothie', 'shared'),
  milkshake: image('photo-1577805947697-89e18249d767', 'chocolate milkshake', 'dedicated'),
  chocolate: image('photo-1551024506-0bccd828d307', 'chocolate dessert', 'approximate'),
  freshFruit: image('photo-1490474418585-ba9bad8fd0ea', 'fresh fruit', 'shared'),
  sugarcane: directImage(
    'https://upload.wikimedia.org/wikipedia/commons/6/63/Sugarcanejuice.jpg',
    'Wikimedia Commons: sugarcane juice in cups',
  ),
  nuts: image('photo-1490474418585-ba9bad8fd0ea', 'fresh fruit with nut photo unavailable', 'approximate'),
  dessert: image('photo-1551024506-0bccd828d307', 'chocolate dessert', 'dedicated'),
} as const

const FALLBACK = ASSETS.freshFruit

/** One visual asset per top-level menu category. The customer menu shows a category
 * image at the head of each section; individual products carry no photo, which is why
 * this module no longer imports the whole static menu to build a per-product map. */
const CATEGORY_IMAGES: Record<string, ProductImageSource> = {
  qasab: ASSETS.sugarcane,
  'fresh-juice': ASSETS.orange,
  'fresh-fruit': ASSETS.mango,
  roasted: ASSETS.nuts,
  milkshake: ASSETS.milkshake,
  cocktails: ASSETS.mixedFruit,
  'city-crash': ASSETS.lemonMint,
  'diet-zone': ASSETS.green,
  desserts: ASSETS.dessert,
  'fruit-boxes': ASSETS.freshFruit,
  jugs: ASSETS.lemonMint,
}

export function getCategoryImage(categoryId: string): ProductImageSource {
  return CATEGORY_IMAGES[categoryId] ?? FALLBACK
}

/** Kept for callers that only have a product in hand: the section's own image is used. */
export function getFallbackProductImage(): ProductImageSource {
  return FALLBACK
}

export type { Product }
