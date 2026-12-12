import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { distanceKm, type DeliveryLocation } from '../lib/delivery'
import { useLanguage } from '../lib/language'
import { addSatelliteLayers, GUEST_ICON, MAP_CREDIT, SHOP_ICON } from '../lib/mapTiles'

export interface MapBand {
  /** Outer edge of the band, in kilometres from the shop. */
  km: number
  fee: number
  name: string
}

/** The price a point carries, worked out by the page from the shop's own bands so
 *  the guest sees it before confirming. The order itself is still priced by the
 *  database from the point it is sent with. */
export type PointPrice = (point: DeliveryLocation) => { km: number; fee: number } | null

interface Found {
  label: string
  lat: number
  lng: number
}

interface Remembered {
  lat: number
  lng: number
  label: string
  ts: number
}

const REMEMBERED_MAX = 4
/** One lookup per pause in the typing, never one per keystroke. */
const SEARCH_PAUSE_MS = 700
/** Nominatim asks for at most one request a second from a client. */
const LOOKUP_GAP_MS = 1100

let lastLookupAt = 0

/**
 * A lookup through our own endpoint, which is the only thing that talks to the
 * geocoder (api/geocode.ts). The pause here is a courtesy; the real ceiling lives
 * on the server, where it can be held across every guest at once.
 */
async function nominatim(kind: 'search' | 'reverse', params: Record<string, string>, signal: AbortSignal): Promise<unknown> {
  const wait = LOOKUP_GAP_MS - (Date.now() - lastLookupAt)
  if (wait > 0) await new Promise((resolve) => window.setTimeout(resolve, wait))
  if (signal.aborted) return null
  lastLookupAt = Date.now()
  // Our own endpoint, never the public geocoder: it carries the identifying header,
  // holds the application-wide rate ceiling and caches each answer. See api/geocode.ts.
  const response = await fetch(`/api/geocode?${new URLSearchParams({ kind, ...params }).toString()}`, {
    signal,
    headers: { Accept: 'application/json' },
  })
  if (!response.ok) return null
  return response.json()
}

/** The first two parts of a Nominatim name: a street and its district, not a
 *  paragraph. */
function shortLabel(displayName: unknown): string {
  if (typeof displayName !== 'string') return ''
  return displayName.split(',').slice(0, 2).map((part) => part.trim()).filter(Boolean).join(', ')
}

function streetKey(text: string): string {
  return text.split(',')[0].trim().toLowerCase().replace(/[أإآ]/g, 'ا').replace(/[\u064B-\u065F\u0640]/g, '').replace(/\s+/g, ' ')
}

function reverseLabel(payload: unknown): string {
  const row = payload as { address?: Record<string, string>; display_name?: string } | null
  const address = row?.address ?? {}
  return address.road || address.neighbourhood || address.suburb || address.city_district || shortLabel(row?.display_name)
}

function samePlace(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  return Math.abs(a.lat - b.lat) < 0.0002 && Math.abs(a.lng - b.lng) < 0.0002
}

/** The points this device used before, for this shop. Device only: no account, no
 *  server copy, and clearing them clears them here. */
function readRemembered(key: string): Remembered[] {
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return []
    const rows = JSON.parse(raw)
    if (!Array.isArray(rows)) return []
    return rows
      .filter((row) => typeof row?.lat === 'number' && typeof row?.lng === 'number')
      .slice(0, REMEMBERED_MAX)
      .map((row) => ({ lat: row.lat, lng: row.lng, label: String(row.label ?? ''), ts: Number(row.ts ?? 0) }))
  } catch {
    return []
  }
}

function writeRemembered(key: string, rows: Remembered[]) {
  try {
    window.localStorage.setItem(key, JSON.stringify(rows.slice(0, REMEMBERED_MAX)))
  } catch {
    // A browser with storage switched off simply keeps no points.
  }
}

/**
 * Where the guest wants the order delivered, picked on a map.
 *
 * The guest taps the map, searches a street, or taps a point they used before; then
 * they confirm the place, and only then does the point count. A thumb scrolling the
 * page used to be able to move the map and change the address under them, so a
 * confirmed point takes no taps and no drags at all: the map stops listening and the
 * page scrolls straight over it. «تغيير» hands the map back.
 *
 * Nothing is drawn over the photo: the map shows the ground, the guest drops a point,
 * and the price follows. The server measures the distance from that point and prices
 * the band, so nothing here decides money.
 */
export default function DeliveryMapPicker({
  shop,
  bands,
  value,
  rememberKey,
  priceFor,
  locked,
  onPick,
  onConfirm,
  onUnlock,
  onReset,
}: {
  shop: DeliveryLocation
  bands: MapBand[]
  value: DeliveryLocation | null
  rememberKey: string
  priceFor: PointPrice
  /** The guest confirmed this place: the map takes no more taps or drags. */
  locked: boolean
  onPick: (point: DeliveryLocation) => void
  onConfirm: () => void
  onUnlock: () => void
  onReset: () => void
}) {
  const { money, lang } = useLanguage()
  const say = (ar: string, en: string) => (lang === 'en' ? en : ar)

  const holder = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<L.Map | null>(null)
  const pinRef = useRef<L.Marker | null>(null)
  // The map is built once, so it reads the latest values through refs.
  const onPickRef = useRef(onPick)
  onPickRef.current = onPick
  const valueRef = useRef(value)
  valueRef.current = value
  const langRef = useRef(lang)
  langRef.current = lang
  const lockedRef = useRef(locked)
  lockedRef.current = locked
  const bandsRef = useRef(bands)
  bandsRef.current = bands

  const priceForRef = useRef(priceFor)
  priceForRef.current = priceFor
  const pointPrice = value ? priceFor(value) : null
  const inRange = pointPrice !== null

  const [query, setQuery] = useState('')
  const [found, setFound] = useState<Found[]>([])
  const [searching, setSearching] = useState(false)
  const [nothingFound, setNothingFound] = useState(false)
  const [remembered, setRemembered] = useState<Remembered[]>([])
  const [confirmClear, setConfirmClear] = useState(false)
  const shownRecents = remembered.filter((row) => priceFor(row) !== null)

  // Points from this device, read once when the map opens.
  useEffect(() => {
    setRemembered(readRemembered(rememberKey))
  }, [rememberKey])

  // The search: one lookup after the typing pauses, and the ground around the shop
  // frames it so a street in Giza does not answer with one in another governorate.
  useEffect(() => {
    const text = query.trim()
    if (text.length < 4) {
      setFound([])
      setSearching(false)
      setNothingFound(false)
      return
    }
    const controller = new AbortController()
    setFound([])
    setNothingFound(false)
    setSearching(true)
    // The box the search is answered from is the ground this shop can actually
    // reach, a little wider: «شارع الملك فيصل» is the street the shop sits on, and it
    // must not answer with a street of the same name in another district.
    const outerKm = Math.max(3, ...bandsRef.current.map((band) => band.km))
    const spanKm = outerKm * 1.35
    const dLat = spanKm / 111.32
    const dLng = spanKm / (111.32 * Math.max(0.2, Math.cos((shop.lat * Math.PI) / 180)))
    const viewbox = [shop.lng - dLng, shop.lat + dLat, shop.lng + dLng, shop.lat - dLat].join(',')
    const wantedStreet = streetKey(text)
    const timer = window.setTimeout(async () => {
      try {
        const payload = await nominatim(
          'search',
          {
            q: text,
            lang,
            viewbox,
          },
          controller.signal,
        )
        if (controller.signal.aborted) return
        const rows = Array.isArray(payload) ? (payload as Array<Record<string, unknown>>) : []
        const places = rows
          .map((row) => ({
            label: shortLabel(row.display_name) || String(row.name ?? ''),
            lat: Number(row.lat),
            lng: Number(row.lon),
          }))
          .filter((row) => row.label && Number.isFinite(row.lat) && Number.isFinite(row.lng)
            && Math.abs(row.lat - shop.lat) <= dLat && Math.abs(row.lng - shop.lng) <= dLng)
          .map((row) => ({ ...row, distance: distanceKm(shop, row), covered: priceForRef.current(row) !== null, exact: streetKey(row.label) === wantedStreet }))
          .sort((a, b) => Number(b.covered) - Number(a.covered) || Number(b.exact) - Number(a.exact) || a.distance - b.distance)
          .slice(0, 5)
        setFound(places)
        setNothingFound(places.length === 0)
      } catch {
        if (!controller.signal.aborted) {
          setFound([])
          setNothingFound(true)
        }
      } finally {
        if (!controller.signal.aborted) setSearching(false)
      }
    }, SEARCH_PAUSE_MS)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [query, lang, shop.lat, shop.lng])

  // A point the guest settles on is kept on this device, named by the street the
  // geocoder knows it by. Nothing is ever named «البيت» unless the map itself says
  // so: the guest never typed a name, so none is invented for them.
  useEffect(() => {
    if (!value || !locked || !inRange) return
    const point = { lat: value.lat, lng: value.lng }
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      const known = readRemembered(rememberKey).find((row) => samePlace(row, point))
      let label = known?.label ?? ''
      if (!label) {
        try {
          const payload = await nominatim(
            'reverse',
            {
              format: 'jsonv2',
              lat: String(point.lat),
              lon: String(point.lng),
              zoom: '18',
              'accept-language': langRef.current === 'en' ? 'en' : 'ar',
              addressdetails: '1',
            },
            controller.signal,
          )
          label = reverseLabel(payload)
        } catch {
          label = ''
        }
      }
      if (controller.signal.aborted || !lockedRef.current || !priceForRef.current(point)) return
      const rows = readRemembered(rememberKey).filter((row) => !samePlace(row, point) && priceForRef.current(row) !== null)
      const next = [
        { ...point, label: label || (langRef.current === 'en' ? 'A point on the map' : 'نقطة على الخريطة'), ts: Date.now() },
        ...rows,
      ].slice(0, REMEMBERED_MAX)
      writeRemembered(rememberKey, next)
      setRemembered(next)
    }, 1800)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [value?.lat, value?.lng, locked, inRange, rememberKey])

  useEffect(() => {
    if (!confirmClear) return
    const timer = window.setTimeout(() => setConfirmClear(false), 4000)
    return () => window.clearTimeout(timer)
  }, [confirmClear])

  // A confirmed place is closed to every gesture. The container stops taking
  // pointer events, so a thumb scrolling the sheet scrolls the sheet and nothing
  // else, and the map's own handlers go too.
  useEffect(() => {
    const node = holder.current
    if (node) node.style.pointerEvents = locked ? 'none' : ''
    const map = mapRef.current
    if (map) {
      for (const handler of [map.dragging, map.touchZoom, map.doubleClickZoom, map.boxZoom, map.keyboard]) {
        if (!handler) continue
        if (locked) handler.disable()
        else handler.enable()
      }
    }
    const pin = pinRef.current
    if (pin?.dragging) {
      if (locked) pin.dragging.disable()
      else pin.dragging.enable()
    }
  }, [locked, value?.lat, value?.lng])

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

      const built = L.map(node, { zoomControl: false, scrollWheelZoom: false, attributionControl: false })
      map = built
      addSatelliteLayers(built)

      // Nothing is drawn over the photo for the guest: they drop a point and the
      // price follows. The view is still framed on the shop's own reach, so the map
      // opens on the ground that can actually be delivered to.
      const sorted = [...bands].sort((a, b) => b.km - a.km)
      L.marker([shop.lat, shop.lng], { icon: SHOP_ICON, interactive: false }).addTo(map)

      built.invalidateSize()

      // Bound before the view is fitted: a tap must work even if the fit fails.
      built.on('click', (event: L.LeafletMouseEvent) => {
        if (lockedRef.current) return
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
        built.fitBounds(
          [[shop.lat - dLat, shop.lng - dLng], [shop.lat + dLat, shop.lng + dLng]],
          { padding: [6, 6] },
        )
      } else {
        built.setView([shop.lat, shop.lng], 14)
      }

      const current = valueRef.current
      if (current) pinRef.current = placePin(built, current)

      mapRef.current = built
    }

    const placePin = (target: L.Map, point: DeliveryLocation) => {
      const marker = L.marker([point.lat, point.lng], {
        icon: GUEST_ICON,
        draggable: !lockedRef.current,
        keyboard: false,
      }).addTo(target)
      // Dragging the pin moves the place, the same way a tap does.
      marker.on('dragend', () => {
        if (lockedRef.current) return
        const at = marker.getLatLng()
        onPickRef.current({ lat: Number(at.lat.toFixed(6)), lng: Number(at.lng.toFixed(6)) })
      })
      return marker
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
      const marker = L.marker(latlng, { icon: GUEST_ICON, draggable: !lockedRef.current, keyboard: false }).addTo(map)
      marker.on('dragend', () => {
        if (lockedRef.current) return
        const at = marker.getLatLng()
        onPickRef.current({ lat: Number(at.lat.toFixed(6)), lng: Number(at.lng.toFixed(6)) })
      })
      pinRef.current = marker
    }
    // A point from the search or a saved shortcut can be anywhere, so bring it into
    // view; a tap on the map never moves the view, so the ground stays put.
    if (!map.getBounds().contains(latlng)) map.setView(latlng, Math.max(map.getZoom(), 15))
  }, [value])

  const choose = (point: Found) => {
    onPickRef.current({ lat: point.lat, lng: point.lng })
    setFound([])
    setNothingFound(false)
    setQuery('')
  }

  return (
    <div className="flex flex-col gap-1">
      <input
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder={say('دوّر على شارع أو مكان', 'Search a street or place')}
        aria-label={say('دوّر على شارع أو مكان', 'Search a street or place')}
        className="h-10 w-full rounded-lg border border-line bg-white px-2 text-[16px] font-bold text-ink outline-none placeholder:font-normal focus:border-brand"
      />
      {(searching || found.length > 0 || nothingFound) && (
        <div className="max-h-[148px] overflow-y-auto rounded-lg border border-line bg-white">
          {searching && found.length === 0 && (
            <p className="px-2 py-1.5 text-[11px] font-bold text-muted-55">{say('بيدوّر...', 'Searching...')}</p>
          )}
          {!searching && nothingFound && (
            <p className="px-2 py-1.5 text-[11px] font-bold text-muted-55">
              {say('مفيش نتايج قريبة، جرّب اسم تاني أو دوس على الخريطة', 'No matches nearby. Try another name or tap the map')}
            </p>
          )}
          {found.map((place) => (
            <button
              key={`${place.lat},${place.lng}`}
              type="button"
              onClick={() => choose(place)}
              className="flex w-full items-start gap-1 border-b border-line/60 px-2 py-1.5 text-start last:border-0"
            >
              <span className="mt-0.5 shrink-0 text-[11px] text-brand-strong">◉</span>
              <span className="min-w-0 text-[11.5px] font-bold leading-4 text-ink">{place.label}</span>
            </button>
          ))}
          <p className="border-t border-line/60 px-2 py-1 text-[9.5px] leading-4 text-muted-55">
            {/* The free plan requires this exact attribution wherever suggestions appear,
                so it stays in English even on the Arabic screens. */}
            <a
              href="https://locationiq.com"
              target="_blank"
              rel="noreferrer noopener"
              className="underline decoration-dotted underline-offset-2"
            >
              Search by LocationIQ.com
            </a>
          </p>
        </div>
      )}
      <div ref={holder} className="relative z-0 h-[190px] w-full overflow-hidden rounded-xl bg-[#eef5f1]" />
      {/* Esri's credit, one small line under the map instead of a band over it. */}
      <span className="text-[10px] leading-4 text-muted-55">{MAP_CREDIT}</span>
      {pointPrice && (
        <p className="rounded-lg bg-brand-94 px-2 py-1.5 text-[11.5px] font-bold text-brand-strong">
          {pointPrice.km.toFixed(1)} {say('كم', 'km')} · {money(pointPrice.fee)}
        </p>
      )}
      {value && !inRange && (
        <p role="status" className="rounded-lg bg-clay-500/15 px-2 py-1.5 text-[11.5px] font-bold text-clay-500">
          {say('النقطة دي بره نطاق التوصيل. حرّك الدبوس أو اختار المنطقة من غير خريطة.', 'This pin is outside the delivery area. Move it or choose an area without the map.')}
        </p>
      )}
      {value && inRange && !locked && (
        <button
          type="button"
          onClick={() => { if (value && priceFor(value)) onConfirm() }}
          className="mt-0.5 w-full rounded-lg bg-brand py-2 text-[12.5px] font-bold text-on-brand active:scale-[0.99]"
        >
          {say('تأكيد المكان', 'Confirm this place')}
        </button>
      )}
      {value && inRange && locked && (
        <div className="mt-0.5 flex items-center justify-between gap-2 rounded-lg border border-brand-strong/25 bg-brand-94 px-2 py-1.5">
          <span className="text-[11.5px] font-bold text-brand-strong">
            {say('المكان متأكد · الخريطة مقفولة', 'Place confirmed · map locked')}
          </span>
          <button
            type="button"
            onClick={onUnlock}
            className="shrink-0 rounded-full border border-brand-strong/30 px-2 py-1 text-[10.5px] font-bold text-brand-strong"
          >
            {say('تغيير', 'Change')}
          </button>
        </div>
      )}
      <button type="button" onClick={() => {
        setQuery('')
        setFound([])
        setNothingFound(false)
        if (value) mapRef.current?.setView([shop.lat, shop.lng], 15)
        onReset()
      }} className="self-start rounded-lg border border-line bg-white px-3 py-1.5 text-[11.5px] font-bold text-brand-strong">
        {say(value ? 'امسح الدبوس واختار المنطقة' : 'اختار المنطقة من غير خريطة', value ? 'Clear the pin and choose an area' : 'Choose an area without the map')}
      </button>
      {shownRecents.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 pt-0.5">
          <span className="w-full text-[10px] font-bold text-muted-55">
            {say('نقاط استخدمتها قبل كده على الجهاز ده', 'Points this device used before')}
          </span>
          {shownRecents.map((row) => {
            const price = priceFor(row)
            if (!price) return null
            return (
              <button
                key={`${row.lat},${row.lng}`}
                type="button"
                onClick={() => onPickRef.current({ lat: row.lat, lng: row.lng })}
                className="flex min-h-9 max-w-[48%] flex-col items-start rounded-lg border border-line bg-white px-2 py-1 text-start"
              >
                <span className="w-full truncate text-[11px] font-bold leading-4 text-ink">
                  {row.label || say('نقطة على الخريطة', 'A point on the map')}
                </span>
                <span className="text-[10px] leading-4 text-brand-strong">
                  {`${price.km.toFixed(1)} ${say('كم', 'km')} · ${money(price.fee)}`}
                </span>
              </button>
            )
          })}
          <button
            type="button"
            onClick={() => {
              if (!confirmClear) return setConfirmClear(true)
              writeRemembered(rememberKey, [])
              setRemembered([])
              setConfirmClear(false)
            }}
            className="min-h-9 shrink-0 rounded-lg border border-line px-2 text-[10.5px] font-bold text-muted"
          >
            {confirmClear ? say('متأكد؟', 'Sure?') : say('مسح', 'Clear')}
          </button>
        </div>
      )}
    </div>
  )
}
