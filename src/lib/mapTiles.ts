import L from 'leaflet'

/**
 * The base map: Esri World Imagery with two of their reference layers over it, so the
 * photo carries the street and area names a person actually navigates by. No key and no
 * account, the same as the tiles it replaces; the credit line the services ask for is
 * kept on the map.
 *
 * Order matters and is fixed by zIndex: photo first, then street names, then the area and
 * place names on top of those, and the shop's pin and its circles above all of them
 * (Leaflet draws markers and vectors over every tile layer).
 *
 * If a labels service is ever unavailable the photo still shows, so the map degrades to
 * imagery only rather than to nothing.
 */
const IMAGERY = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
const STREETS = 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}'
const PLACES = 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}'
export const MAP_CREDIT =
  'Tiles © Esri — Esri, Maxar, Earthstar Geographics · Street names © Esri, HERE, Garmin, © OpenStreetMap contributors · Area names © Esri, HERE, Garmin, FAO, NOAA, USGS, © OpenStreetMap contributors'

/** The one line the picture itself carries: the imagery provider and nothing else, in
 *  small print in a corner. The names on top of it, and the full list every service asks
 *  for, are credited under the card where there is room to read them. */
export const MAP_CREDIT_IMAGERY = '© Esri, Maxar, Earthstar Geographics'

export function addSatelliteLayers(map: L.Map, options: L.TileLayerOptions = {}) {
  L.tileLayer(IMAGERY, { maxZoom: 18, minZoom: 10, zIndex: 1, attribution: MAP_CREDIT, ...options }).addTo(map)
  L.tileLayer(STREETS, { maxZoom: 18, minZoom: 10, zIndex: 2, ...options }).addTo(map)
  L.tileLayer(PLACES, { maxZoom: 18, minZoom: 10, zIndex: 3, ...options }).addTo(map)
}

/** A ring that reads on a photo: a dark halo under a light line. */
export function addRing(map: L.Map, center: L.LatLngExpression, radiusMeters: number, tint: string) {
  const halo = L.circle(center, {
    radius: radiusMeters,
    color: '#0b1a12',
    weight: 6,
    opacity: 0.55,
    fill: false,
    interactive: false,
  }).addTo(map)
  const line = L.circle(center, {
    radius: radiusMeters,
    color: '#f2fff7',
    weight: 2,
    opacity: 0.95,
    fillColor: tint,
    fillOpacity: 0.12,
    interactive: false,
  }).addTo(map)
  return [halo, line] as L.Layer[]
}

/** The shop's point: green on a white ring, with a dark rim so it holds on a photo. */
export const SHOP_ICON = L.divIcon({
  className: '',
  html: '<div style="width:16px;height:16px;border-radius:9999px;background:#2f805e;border:3px solid #fff;box-shadow:0 0 0 2px rgba(0,0,0,.55),0 1px 6px rgba(0,0,0,.5)"></div>',
  iconSize: [16, 16],
  iconAnchor: [8, 8],
})

/** The guest's point: orange, so it never reads as the shop. */
export const GUEST_ICON = L.divIcon({
  className: '',
  html: '<div style="width:18px;height:18px;border-radius:9999px;background:#ff7a1a;border:3px solid #fff;box-shadow:0 0 0 2px rgba(0,0,0,.55),0 1px 6px rgba(0,0,0,.5)"></div>',
  iconSize: [18, 18],
  iconAnchor: [9, 9],
})
