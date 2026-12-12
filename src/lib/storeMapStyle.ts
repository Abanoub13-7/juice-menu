import type { StyleSpecification, SymbolLayerSpecification } from 'maplibre-gl'

const IMAGERY = 'https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
const VECTOR = 'https://basemaps-api.arcgis.com/arcgis/rest/services/World_Basemap_v2/VectorTileServer'
const STYLES = 'https://basemapstyles-api.arcgis.com/arcgis/rest/services/styles/v2/styles/arcgis/imagery'
const token = encodeURIComponent(import.meta.env.VITE_ARCGIS_API_KEY?.trim() ?? '')

export function imageryStyle(): StyleSpecification {
  return {
    version: 8,
    sources: { imagery: { type: 'raster', tiles: [`${IMAGERY}?token=${token}`], tileSize: 256, minzoom: 10, maxzoom: 18 } },
    layers: [{ id: 'imagery', type: 'raster', source: 'imagery', paint: { 'raster-fade-duration': 0 } }],
  }
}

export async function labelledImageryStyle(lang: 'en' | 'ar', signal: AbortSignal): Promise<StyleSpecification> {
  const response = await fetch(`${STYLES}?f=json&language=${lang}&token=${token}`, { signal })
  if (!response.ok) throw new Error('Could not load the map label style')
  const { layers } = await response.json() as StyleSpecification
  // The official hybrid style includes some tinted features and sprite-based route
  // shields. Keep its text styles and placement, but nothing that paints over the photo.
  const labels = layers.flatMap((layer): SymbolLayerSpecification[] => {
    if (layer.type !== 'symbol' || layer.source !== 'esri' || !layer.layout?.['text-field']) return []
    if (layer.layout['icon-image'] && layer.layout['text-field'] === '{_name}') return []
    const layout = { ...layer.layout }
    delete layout['icon-image']
    return [{ ...layer, layout, minzoom: Math.max(14, layer.minzoom ?? 0) }]
  })
  const base = imageryStyle()
  return {
    ...base,
    glyphs: `${VECTOR}/resources/fonts/{fontstack}/{range}.pbf?token=${token}`,
    sources: { ...base.sources, esri: { type: 'vector', tiles: [`${VECTOR}/tile/{z}/{y}/{x}.pbf?token=${token}`], maxzoom: 16 } },
    layers: [...base.layers, ...labels],
  }
}
