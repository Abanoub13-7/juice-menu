---
name: maps
description: Juice Menu map engines, Esri tiles, Arabic labels, attribution and touch behavior. Use when editing either console maps or the public shop card.
---

# Maps

- **Console and delivery picker:** `ShopCoverageMap.tsx` and `DeliveryMapPicker.tsx` use Leaflet. `src/lib/mapTiles.ts` loads Esri World Imagery first and Arabic raster labels at zoom 15+, after imagery paints. Keep the label tile grid at 256 CSS pixels and pins and coverage rings above the tiles.
- **Public shop card:** `src/components/StoreMap.tsx` uses MapLibre. It starts with `imageryStyle()` from `src/lib/storeMapStyle.ts`; at zoom 14+ it adds text-only symbols from Esri's vector style, using the menu's `ar` or `en` language. Keep the RTL text plugin and the same-origin CSP worker. If labels fail, retain the imagery, pin and controls. If the map cannot start, retain the address link.
- Esri raster and vector tile templates here use `{z}/{y}/{x}`, not `{z}/{x}/{y}`. Coordinate tuples are a separate issue: Leaflet takes `[lat, lng]`, MapLibre takes `[lng, lat]`. Do not copy zoom numbers between the engines without checking the resulting scale.
- The browser uses `VITE_ARCGIS_API_KEY`, a restricted basemaps key. Do not substitute a private server key or fall back to an unlicensed endpoint. Credits live in `src/lib/mapCredits.ts`; keep the on-map imagery credit and full provider credits. When adding a host, check `vercel.json` for the applicable `img-src`, `connect-src` and `worker-src` directives rather than relaxing CSP.
- Keep `cooperativeGestures: true` on the shop card: one finger scrolls the menu, two fingers move or zoom the map, and the zoom buttons remain available. Keep wheel zoom off and preserve resize handling for rotation.
- On a phone-sized viewport, verify one-thumb scrolling over the map, two-finger controls, readable Arabic labels at close zoom, credits, and imagery when labels fail. Check a shop with saved coordinates and one without.
