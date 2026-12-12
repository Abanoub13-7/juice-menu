import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { addSatelliteLayers, MAP_CREDIT_IMAGERY, SHOP_ICON } from '../lib/mapTiles'

/** Where the map sits before a shop has ever dropped its pin. */
const CAIRO: [number, number] = [30.0444, 31.2357]

/**
 * The shop on the map, as a photo of the place rather than a drawing of the streets.
 *
 * It uses the same imagery and the same labels the console already draws - Esri World
 * Imagery with the street and area names over it - so a guest sees the building, the
 * corner and the names they navigate by, and the pin sits on the shop.
 *
 * A guest scrolls this page with a thumb: the wheel does not zoom the map under the
 * cursor, but dragging, pinching and double tapping still do, which is how the embed
 * that was here before behaved.
 */
export default function StoreMap({ lat, lng, label }: { lat?: number; lng?: number; label: string }) {
  const holder = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const element = holder.current
    if (!element) return
    const hasPin = typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng)
    const center: [number, number] = hasPin ? [lat as number, lng as number] : CAIRO
    const map = L.map(element, {
      center,
      zoom: hasPin ? 16 : 12,
      zoomControl: true,
      attributionControl: true,
      scrollWheelZoom: false,
      doubleClickZoom: true,
      touchZoom: true,
      dragging: true,
    })
    // A phone on a weak connection: the tiles wait for the finger to stop, and one screen
    // of tiles beyond the edge is kept so a small drag does not refetch.
    addSatelliteLayers(map, { updateWhenIdle: true, keepBuffer: 1, attribution: MAP_CREDIT_IMAGERY })
    // No "Leaflet" prefix: the credit belongs to the data, and one line is enough.
    map.attributionControl.setPrefix(false)
    if (hasPin) L.marker(center, { icon: SHOP_ICON, title: label, interactive: false }).addTo(map)
    // The card is a fixed box that changes with the phone's width and rotation; without
    // this the map keeps drawing at the size it was born with.
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(() => map.invalidateSize()) : null
    observer?.observe(element)
    return () => {
      observer?.disconnect()
      map.remove()
    }
  }, [lat, lng, label])

  return <div ref={holder} className="store-map h-full w-full" role="img" aria-label={label} />
}
