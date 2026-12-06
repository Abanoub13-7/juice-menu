import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import type { DeliveryArea } from '../lib/delivery'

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
      const ring = L.circle([la, ln], {
        radius: km * 1000,
        color: '#2f805e',
        weight: 1.5,
        opacity: 0.55,
        fillColor: RING_TINTS[index % RING_TINTS.length],
        fillOpacity: 0.18,
        interactive: false,
      }).addTo(map)
      drawnRef.current.push(ring)
      // The fee rides on its own ring, on its own bearing, so no two chips collide.
      const bearing = (LABEL_BEARINGS[index % LABEL_BEARINGS.length] * Math.PI) / 180
      const dLat = (km / 111.32) * Math.cos(bearing)
      const dLng = (km / (111.32 * Math.max(0.2, Math.cos((la * Math.PI) / 180)))) * Math.sin(bearing)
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
      const icon = L.divIcon({
        className: '',
        html: '<div style="width:18px;height:18px;border-radius:9999px;background:#2f805e;border:3px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.35)"></div>',
        iconSize: [18, 18],
        iconAnchor: [9, 9],
      })
      const marker = L.marker(latlng, { icon, draggable: true }).addTo(map)
      marker.on('dragend', () => {
        const point = marker.getLatLng()
        onChangeRef.current(Number(point.lat.toFixed(6)), Number(point.lng.toFixed(6)))
      })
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
      map = L.map(node, { zoomControl: true, scrollWheelZoom: false, attributionControl: true })
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 18,
        attribution: '© OpenStreetMap',
      }).addTo(map)
      map.setView([latRef.current ?? CAIRO[0], lngRef.current ?? CAIRO[1]], latRef.current != null ? 13 : 11)
      map.on('click', (event: L.LeafletMouseEvent) => {
        onChangeRef.current(Number(event.latlng.lat.toFixed(6)), Number(event.latlng.lng.toFixed(6)))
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

  return <div ref={holder} className="relative z-0 h-[240px] w-full overflow-hidden rounded-xl bg-[#eef5f1]" />
}
