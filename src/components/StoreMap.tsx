import { useEffect, useRef, useState } from 'react'
// Use the same-origin CSP worker rather than asking the site to allow blob scripts.
// @ts-expect-error The CSP entry has the same API; MapLibre only types its default entry.
import maplibreBuild from 'maplibre-gl/dist/maplibre-gl-csp.js'
import type maplibreAPI from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-csp-worker.js?url'
import rtlUrl from '@mapbox/mapbox-gl-rtl-text/mapbox-gl-rtl-text.min.js?url'
import 'maplibre-gl/dist/maplibre-gl.css'
import { MAP_CREDIT_IMAGERY } from '../lib/mapCredits'
import { imageryStyle, labelledImageryStyle } from '../lib/storeMapStyle'

const maplibre = maplibreBuild as typeof maplibreAPI
maplibre.setWorkerUrl(workerUrl)

/** Leaflet's 256px world starts one zoom ahead of MapLibre's 512px world. */
const CAIRO: [number, number] = [31.2357, 30.0444]

export default function StoreMap({ lat, lng, label, lang }: {
  lat?: number; lng?: number; label: string; lang: 'en' | 'ar'
}) {
  const holder = useRef<HTMLDivElement>(null)
  const [unavailable, setUnavailable] = useState(false)

  useEffect(() => {
    const element = holder.current
    if (!element) return
    const hasPin = typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng)
    const center: [number, number] = hasPin ? [lng, lat] : CAIRO
    let map: maplibreAPI.Map
    try {
      if (maplibre.getRTLTextPluginStatus() === 'unavailable' || maplibre.getRTLTextPluginStatus() === 'error') {
        void maplibre.setRTLTextPlugin(rtlUrl, true).catch(() => {})
      }
      map = new maplibre.Map({
        container: element, center, zoom: hasPin ? 15 : 11, minZoom: 9, maxZoom: 17,
        style: imageryStyle(), attributionControl: false,
        scrollZoom: false, dragRotate: false, maxPitch: 0,
        boxZoom: false, renderWorldCopies: false,
        // A thumb scrolling the menu must scroll the menu. With cooperative gestures one
        // finger belongs to the page, two fingers move and zoom the map, and the zoom
        // buttons stay for anyone who does not know the two-finger trick.
        cooperativeGestures: true,
        locale: lang === 'ar' ? { 'NavigationControl.ZoomIn': 'تكبير', 'NavigationControl.ZoomOut': 'تصغير' } : undefined,
      })
      setUnavailable(false)
    } catch {
      setUnavailable(true)
      return
    }

    map.touchZoomRotate.disableRotation()
    map.addControl(new maplibre.NavigationControl({ showCompass: false }), 'top-left')
    if (hasPin) {
      const pin = document.createElement('span')
      pin.className = 'store-map-pin'
      pin.setAttribute('aria-hidden', 'true')
      new maplibre.Marker({ element: pin, draggable: false }).setLngLat(center).addTo(map)
    }

    const abort = new AbortController()
    let requested = false
    const loadLabels = () => {
      if (requested || map.getZoom() < 14) return
      requested = true
      // A style failure should never take the photo, pin or controls down with it.
      void labelledImageryStyle(lang, abort.signal)
        .then((style) => { if (!abort.signal.aborted) map.setStyle(style) })
        .catch(() => { requested = false })
    }
    map.once('load', loadLabels)
    map.on('zoomend', loadLabels)
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(() => map.resize()) : null
    observer?.observe(element)
    return () => {
      abort.abort()
      observer?.disconnect()
      map.remove()
    }
  }, [lat, lng, lang])

  return (
    <div className="store-map relative h-full w-full" role="region" aria-label={label}>
      <div ref={holder} className="h-full w-full" />
      {unavailable ? (
        <p className="absolute inset-0 grid place-items-center p-4 text-center text-sm text-muted">
          {lang === 'ar' ? 'الخريطة غير متاحة هنا. افتح العنوان من الرابط بالأسفل.' : 'The map is unavailable here. Open the address using the link below.'}
        </p>
      ) : <span dir="ltr" className="store-map-credit">{MAP_CREDIT_IMAGERY}</span>}
    </div>
  )
}
