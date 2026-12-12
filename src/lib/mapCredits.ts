/**
 * The credits the basemap licence asks for, in a file with no map library in it.
 *
 * The map itself is fetched with the map (Leaflet is a lazy chunk); these strings are
 * drawn on pages that never open a map, so they live here rather than in mapTiles.ts,
 * where importing them would drag the whole library into the menu's first load.
 */
export const MAP_CREDIT_IMAGERY_FULL =
  'Source: Esri, Vantor, GeoEye, Earthstar Geographics, CNES/Airbus DS, USDA, USGS, AeroGRID, IGN, and the GIS User Community'
export const MAP_CREDIT_LABELS_FULL =
  'Sources: Esri, TomTom, Garmin, FAO, NOAA, USGS, © OpenStreetMap contributors, and the GIS User Community'
/** Both layers in one line, for the places that have a single line to give. */
export const MAP_CREDIT = `${MAP_CREDIT_IMAGERY_FULL} · ${MAP_CREDIT_LABELS_FULL}`
/** The one line the picture itself carries: the imagery provider, in small print in a
 *  corner. The names on top of it, and the full list, are credited under the map. */
export const MAP_CREDIT_IMAGERY = '© Esri, Vantor, Earthstar Geographics'
