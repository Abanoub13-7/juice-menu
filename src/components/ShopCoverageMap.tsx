import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import type { DeliveryArea } from '../lib/delivery'
import { addRing, addSatelliteLayers, MAP_CREDIT, SHOP_ICON } from '../lib/mapTiles'

const RING_TINTS = ['#eef7f1', '#dcefe4', '#c9e7d7', '#b4dcc8', '#9dd0b7']

/** Where the map sits before a shop has ever dropped its pin. */
const CAIRO: [number, number] = [30.0444, 31.2357]

/** One bearing per ring, in degrees clockwise from north, so the fee chips spread
 *  around the circles instead of stacking on one line. */
const LABEL_BEARINGS = [90, 180, 270, 0]

/**
 * The shop's own point on a real map, with its delivery bands drawn over the
 * streets as rings, so the owner sees exactly where deliveries start and what the
 * rings actually cover.
 *
 * The pin is draggable and the map itself can be tapped: either moves the point,
 * the rings follow it, and the form keeps the change until the owner saves it. The
 * point is only ever a shop setting here; no order is priced by this screen.
 */
export default function ShopCoverageMap({
  lat,
  lng,
  areas,
  onChange,
}: {
  lat: number | null
  lng: number | null
  areas: DeliveryArea[]
  onChange: (lat: number, lng: number) => void
}) {
  const holder = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<L.Map | null>(null)
  const pinRef = useRef<L.Marker | null>(null)
  const drawnRef = useRef<L.Layer[]>([])
  // The map is built once and draws from the latest values through refs.
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const latRef = useRef(lat)
  latRef.current = lat
  const lngRef = useRef(lng)
  lngRef.current = lng
  const areasRef = useRef(areas)
  areasRef.current = areas

  /** Rings, their fee labels and the pin, all from the current form values. */
  function draw(map: L.Map) {
    for (const layer of drawnRef.current) layer.remove()
    drawnRef.current = []
    const la = latRef.current
    const ln = lngRef.current

    if (la == null || ln == null) {
      pinRef.current?.remove()
      pinRef.current = null
      return
    }

    const bands = [...areasRef.current]
      .filter((area) => area.active !== false && Number(area.radius_km ?? 0) > 0)
      .sort((a, b) => Number(b.radius_km) - Number(a.radius_km))

    bands.forEach((area, index) => {
      const km = Number(area.radius_km)
      for (const layer of addRing(map, [la, ln], km * 1000, RING_TINTS[index % RING_TINTS.length])) {
        drawnRef.current.push(layer)
      }
      // The fee rides on its own ring, on its own bearing, so no two chips collide.
      const bearing = (LABEL_BEARINGS[index % LABEL_BEARINGS.length] * Math.PI) / 180
      // On a phone the inner rings are only a few pixels wide, so a chip is pushed
      // out to a readable distance rather than sitting on top of the next one.
      const outerKm = Math.max(...bands.map((band) => Number(band.radius_km ?? 0)))
      const labelKm = Math.max(km, outerKm * 0.26)
      const dLat = (labelKm / 111.32) * Math.cos(bearing)
      const dLng = (labelKm / (111.32 * Math.max(0.2, Math.cos((la * Math.PI) / 180)))) * Math.sin(bearing)
      const label = L.marker([la + dLat, ln + dLng], {
        interactive: false,
        icon: L.divIcon({
          className: '',
          html: `<span style="display:inline-block;transform:translate(-50%,-50%);background:#ffffff;border:1px solid #cfe6d8;color:#2f805e;font-weight:800;font-size:10px;padding:1px 5px;border-radius:9999px;white-space:nowrap">${Number(area.fee) || 0} ج.م</span>`,
          iconSize: [0, 0],
        }),
      }).addTo(map)
      drawnRef.current.push(label)
    })

    const latlng: L.LatLngExpression = [la, ln]
    if (!pinRef.current) {
      // The marker is not draggable on purpose. The shop's point is the fixed origin every
      // delivery fee is measured from, and a drag that starts on the pin is how a finger
      // panning the map used to drag the shop a kilometre away by accident. The point is
      // moved by tapping the spot instead, which asks for the tap on purpose.
      const marker = L.marker(latlng, { icon: SHOP_ICON, draggable: false }).addTo(map)
      pinRef.current = marker
    } else {
      pinRef.current.setLatLng(latlng)
    }
  }

  useEffect(() => {
    const node = holder.current
    if (!node) return
    let map: L.Map | null = null
    let frame = 0
    let tries = 0

    const build = () => {
      if (!node.isConnected) return
      if (node.clientWidth === 0 && tries < 90) {
        tries += 1
        frame = window.requestAnimationFrame(build)
        return
      }
      if ((node as unknown as { _leaflet_id?: number })._leaflet_id) return
      map = L.map(node, { zoomControl: true, scrollWheelZoom: false, attributionControl: false })
      addSatelliteLayers(map)
      map.setView([latRef.current ?? CAIRO[0], lngRef.current ?? CAIRO[1]], latRef.current != null ? 13 : 11)
      map.on('click', (event: L.LeafletMouseEvent) => {
        onChangeRef.current(Number(event.latlng.lat.toFixed(6)), Number(event.latlng.lng.toFixed(6)))
      })
      // The shop's marker is a real map layer at its saved coordinates, so it moves with
      // the streets and always sits on the shop. What used to go wrong was the zoom: the
      // map scales around its own middle, so a shop off the middle slid out of frame.
      // Here the zoom is re-pinned instead: the shop keeps the same pixel it had before
      // the zoom, and a pan is left completely alone, so the owner can look anywhere on
      // the rings and come back to a pin that never moved off its building.
      let anchor: L.Point | null = null
      map.on('zoomstart', () => {
        const m = map
        const la = latRef.current
        const ln = lngRef.current
        anchor = m && la != null && ln != null ? m.latLngToContainerPoint([la, ln]) : null
      })
      map.on('zoomend', () => {
        const m = map
        const la = latRef.current
        const ln = lngRef.current
        const from = anchor
        anchor = null
        if (!m || !from || la == null || ln == null) return
        const delta = m.latLngToContainerPoint([la, ln]).subtract(from)
        if (Math.abs(delta.x) < 0.5 && Math.abs(delta.y) < 0.5) return
        m.panBy(delta, { animate: false })
      })
      mapRef.current = map
      draw(map)
      // The whole coverage is framed, so all four rings are in view at once.
      const la = latRef.current
      const ln = lngRef.current
      const outer = areasRef.current
        .filter((area) => area.active !== false && Number(area.radius_km ?? 0) > 0)
        .reduce((top, area) => Math.max(top, Number(area.radius_km)), 0)
      if (la != null && ln != null && outer > 0) {
        const dLat = outer / 111.32
        const dLng = outer / (111.32 * Math.max(0.2, Math.cos((la * Math.PI) / 180)))
        map.fitBounds([[la - dLat, ln - dLng], [la + dLat, ln + dLng]], { padding: [6, 6] })
        // fitBounds lands on a whole zoom step, which can leave the shop off the middle;
        // putting it dead centre is what makes a zoom grow out of the pin, not away from it.
        map.setView([la, ln], map.getZoom(), { animate: false })
      }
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
      drawnRef.current = []
      delete (node as unknown as { _leaflet_id?: number })._leaflet_id
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (mapRef.current) draw(mapRef.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lat, lng, areas])

  return (
    <div className="flex flex-col gap-1">
      <div ref={holder} className="relative z-0 h-[300px] w-full overflow-hidden rounded-xl bg-[#eef5f1]" />
      {/* Esri's credit, one small line under the map instead of a band over it. */}
      <span className="text-[10px] leading-4 text-[#8a9187]">{MAP_CREDIT}</span>
    </div>
  )
}
