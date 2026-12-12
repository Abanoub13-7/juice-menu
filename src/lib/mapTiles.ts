import L from 'leaflet'

/**
 * The base map: Esri World Imagery with their label tiles over it, so the photo carries
 * the street and area names a person actually navigates by.
 *
 * Both come from Esri's ArcGIS Location Platform on the shop's own key. The key lives in a
 * VITE_ variable because the browser fetches the tiles itself; it is a basemaps-only key,
 * and the credits the licence asks for are exported below and drawn with every map.
 *
 * Order is fixed by zIndex: photo first, labels over it, and the shop's pin and its circles
 * above both (Leaflet draws markers and vectors over every tile layer).
 *
 * The labels are heavy - one tile is about four times an imagery tile - so they are added
 * after the photo has painted and only from LABELS_MIN_ZOOM up. A console overview a few
 * kilometres wide needs no street names, and a guest who never scrolls to the card pays
 * for neither layer.
 *
 * If a labels request fails the photo still shows, so the map degrades to imagery only
 * rather than to nothing.
 */
const API_KEY = (import.meta.env.VITE_ARCGIS_API_KEY as string | undefined)?.trim() ?? ''
const IMAGERY = 'https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
const LABELS = 'https://static-map-tiles-api.arcgis.com/arcgis/rest/services/static-basemap-tiles-service/v1/arcgis/imagery/labels/static/tile/{z}/{y}/{x}'

export {
  MAP_CREDIT,
  MAP_CREDIT_IMAGERY,
  MAP_CREDIT_IMAGERY_FULL,
  MAP_CREDIT_LABELS_FULL,
} from './mapCredits'
import { MAP_CREDIT } from './mapCredits'

/** Below this zoom the labels cost more than they say: at 11 a whole city of names. */
export const LABELS_MIN_ZOOM = 15

/** The label tiles come back 512px for a 256px tile's ground. They are drawn at 256 so the
 *  browser halves them: names at the size the map draws them, and sharp. Drawing them as
 *  512px tiles one zoom out fetches a quarter of the tiles but doubles every name. */
const LABELS_TILE_SIZE = 256

export function addSatelliteLayers(map: L.Map, options: L.TileLayerOptions = {}) {
  const suffix = API_KEY ? `?token=${encodeURIComponent(API_KEY)}` : ''
  const imagery = L.tileLayer(`${IMAGERY}${suffix}`, {
    maxZoom: 18,
    minZoom: 10,
    zIndex: 1,
    attribution: MAP_CREDIT,
    ...options,
  }).addTo(map)

  const labels = L.tileLayer(`${LABELS}${suffix}${API_KEY ? '&' : '?'}language=ar`, {
    maxZoom: 18,
    minZoom: 10,
    zIndex: 2,
    // The imagery layer carries the credit for both layers, so the control keeps one line.
    attribution: '',
    ...options,
    // The template's, not the caller's: a caller that overrides it would break the grid.
    tileSize: LABELS_TILE_SIZE,
  })

  const showLabels = () => {
    if (map.getZoom() >= LABELS_MIN_ZOOM && !map.hasLayer(labels)) labels.addTo(map)
  }
  // The photo first, the names once it has painted: the card is readable before the
  // heavier layer arrives.
  imagery.once('load', showLabels)
  map.on('zoomend', () => {
    if (map.getZoom() >= LABELS_MIN_ZOOM) showLabels()
    else if (map.hasLayer(labels)) map.removeLayer(labels)
  })

  return [imagery, labels] as L.Layer[]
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
