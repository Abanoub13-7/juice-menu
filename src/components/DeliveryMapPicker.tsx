import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import type { DeliveryLocation } from '../lib/delivery'
import { addRing, addSatelliteLayers, GUEST_ICON, MAP_CREDIT, SHOP_ICON } from '../lib/mapTiles'

export interface MapBand {
  /** Outer edge of the band, in kilometres from the shop. */
  km: number
  fee: number
  name: string
}

/**
 * Where the guest wants the order delivered, picked on a map.
 *
 * The guest taps the map (or drags the pin) and the point they set is the one the
 * order carries: the server measures the distance from it and prices the band, so
 * nothing here decides money. The shop's own bands are drawn as rings, so a point
 * reads as a band before the order is sent.
 *
 * Leaflet with OpenStreetMap tiles: no key, no billing, nothing to expire. The
 * credit line the tiles require stays on the map.
 */
export default function DeliveryMapPicker({
  shop,
  bands,
  value,
  onPick,
}: {
  shop: DeliveryLocation
  bands: MapBand[]
  value: DeliveryLocation | null
  onPick: (point: DeliveryLocation) => void
}) {
  const holder = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<L.Map | null>(null)
  const pinRef = useRef<L.Marker | null>(null)
  // The map is built once, so it reads the latest callback and pin through refs.
  const onPickRef = useRef(onPick)
  onPickRef.current = onPick
  const valueRef = useRef(value)
  valueRef.current = value

  useEffect(() => {
    const node = holder.current
    if (!node) return
    let map: L.Map | null = null
    let frame = 0
    let tries = 0

    const build = () => {
      if (!node.isConnected) return
      // The drawer animates in, and Leaflet cannot fit bounds in a box with no size.
      if (node.clientWidth === 0 && tries < 90) {
        tries += 1
        frame = window.requestAnimationFrame(build)
        return
      }
      if ((node as unknown as { _leaflet_id?: number })._leaflet_id) return

      map = L.map(node, { zoomControl: false, scrollWheelZoom: false, attributionControl: false })
      addSatelliteLayers(map)

      const sorted = [...bands].sort((a, b) => b.km - a.km)
      for (const band of sorted) addRing(map, [shop.lat, shop.lng], band.km * 1000, '#2f805e')
      L.marker([shop.lat, shop.lng], { icon: SHOP_ICON, interactive: false }).addTo(map)

      map.invalidateSize()

      // Bound before the view is fitted: a tap must work even if the fit fails.
      map.on('click', (event: L.LeafletMouseEvent) => {
        onPickRef.current({
          lat: Number(event.latlng.lat.toFixed(6)),
          lng: Number(event.latlng.lng.toFixed(6)),
        })
      })

      // The whole coverage is framed by hand: a circle's own bounds are a map
      // projection question, and a plain box needs none of it.
      if (sorted.length > 0) {
        const outerKm = sorted[0].km
        const dLat = outerKm / 111.32
        const dLng = outerKm / (111.32 * Math.max(0.2, Math.cos((shop.lat * Math.PI) / 180)))
        map.fitBounds(
          [[shop.lat - dLat, shop.lng - dLng], [shop.lat + dLat, shop.lng + dLng]],
          { padding: [6, 6] },
        )
      } else {
        map.setView([shop.lat, shop.lng], 14)
      }

      const current = valueRef.current
      if (current) {
        pinRef.current = L.marker([current.lat, current.lng], { icon: GUEST_ICON, interactive: false }).addTo(map)
      }

      mapRef.current = map
    }

    frame = window.requestAnimationFrame(build)

    return () => {
      window.cancelAnimationFrame(frame)
      if (map) {
        map.off()
        map.remove()
      }
      mapRef.current = null
      pinRef.current = null
      // A remount in development can land on the same node; Leaflet must not find
      // an id left behind by the map that was just removed.
      delete (node as unknown as { _leaflet_id?: number })._leaflet_id
    }
    // Built once for this shop; the pin follows the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    if (!value) {
      pinRef.current?.remove()
      pinRef.current = null
      return
    }
    const latlng: L.LatLngExpression = [value.lat, value.lng]
    if (pinRef.current) {
      pinRef.current.setLatLng(latlng)
    } else {
      pinRef.current = L.marker(latlng, { icon: GUEST_ICON, interactive: false }).addTo(map)
    }
    // A point from the device shortcut can be anywhere, so bring it into view;
    // a tap on the map never moves the view, so the rings stay where they were.
    if (!map.getBounds().contains(latlng)) map.setView(latlng, Math.max(map.getZoom(), 15))
  }, [value])

  return (
    <div className="flex flex-col gap-1">
      <div ref={holder} className="relative z-0 h-[190px] w-full overflow-hidden rounded-xl bg-[#eef5f1]" />
      {/* Esri's credit, one small line under the map instead of a band over it. */}
      <span className="text-[10px] leading-4 text-muted-55">{MAP_CREDIT}</span>
    </div>
  )
}
