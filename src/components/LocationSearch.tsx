import { useEffect, useRef, useState } from 'react'
import { CheckCircle2, Crosshair, MapPin, Search, Trash2 } from 'lucide-react'
import { api } from '../lib/api'
import type { PlaceSelection } from '../lib/types'
import { cleanLocationLabel, isSouthAfricaPoint, LOCAL_PLACES, MAP_CENTER, plusCodeLocation, type Point } from '../lib/utils'

export interface LocationSelectionOptions {
  reverse?: boolean
  snap?: boolean
}

interface LocationSearchProps {
  kind: 'pickup' | 'dropoff'
  value: PlaceSelection | null
  searchBias?: Point
  onSelect: (place: PlaceSelection, options?: LocationSelectionOptions) => void
  onClear: () => void
  onBiasChange?: (point: Point) => void
}

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] }
  properties?: Record<string, unknown>
}

interface PhotonResponse { features?: PhotonFeature[] }

function localMatches(query: string): PlaceSelection[] {
  const needle = query.trim().toLocaleLowerCase()
  if (!needle) return []
  return LOCAL_PLACES.filter((place) => place.label.toLocaleLowerCase().includes(needle))
}

function photonPlace(feature: PhotonFeature): PlaceSelection | null {
  const coordinates = feature.geometry?.coordinates
  if (!coordinates || coordinates.length < 2) return null
  const [lng, lat] = coordinates
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null

  const properties = feature.properties || {}
  const text = (key: string) => typeof properties[key] === 'string' ? String(properties[key]).trim() : ''
  if (properties.countrycode !== 'ZA') return null
  const street = [text('housenumber'), text('street')].filter(Boolean).join(' ')
  const parts = [text('name') || street, text('locality'), text('city'), text('district'), text('county')].filter(Boolean)
  const label = cleanLocationLabel(parts.join(', '), 'Selected place')
  const place = { lat, lng, label }
  return isSouthAfricaPoint(place) ? place : null
}

function mergePlaces(primary: PlaceSelection[], secondary: PlaceSelection[]): PlaceSelection[] {
  const places = [...primary]
  for (const place of secondary) {
    const duplicate = places.some((item) => Math.abs(item.lat - place.lat) < 0.00001 && Math.abs(item.lng - place.lng) < 0.00001)
    if (!duplicate) places.push(place)
  }
  return places.slice(0, 8)
}

export function LocationSearch({ kind, value, searchBias = MAP_CENTER, onSelect, onClear, onBiasChange }: LocationSearchProps) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<PlaceSelection[]>([])
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState('')
  const requestRef = useRef(0)
  const gpsRequestRef = useRef(0)

  useEffect(() => {
    gpsRequestRef.current += 1
  }, [value?.lat, value?.lng])

  useEffect(() => {
    const trimmed = query.trim()
    const local = localMatches(trimmed)
    if (trimmed.length < 2) return

    const request = ++requestRef.current
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      setLoading(true)
      let remote: PlaceSelection[] = []
      let searchError: unknown
      try {
        const url = new URL('https://photon.komoot.io/api/')
        url.searchParams.set('q', trimmed)
        url.searchParams.set('lat', String(searchBias.lat))
        url.searchParams.set('lon', String(searchBias.lng))
        url.searchParams.set('limit', '6')
        const response = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } })
        if (!response.ok) throw new Error('Photon search failed')
        const data = await response.json() as PhotonResponse
        remote = (data.features || []).map(photonPlace).filter((place): place is PlaceSelection => Boolean(place))
        if (!remote.length) throw new Error('No Photon matches')
      } catch (error) {
        if (controller.signal.aborted) return
        searchError = error
        try {
          const fallback = await api<{ results: PlaceSelection[] }>(`/geocode/search?q=${encodeURIComponent(trimmed)}&countrycodes=za`, { signal: controller.signal })
          remote = fallback.results
            .filter(isSouthAfricaPoint)
            .map((place) => ({ ...place, label: cleanLocationLabel(place.label, 'Selected place') }))
          searchError = undefined
        } catch (fallbackError) {
          if (controller.signal.aborted) return
          searchError = fallbackError
        }
      } finally {
        if (request === requestRef.current && !controller.signal.aborted) {
          const combined = mergePlaces(local, remote)
          setResults(combined)
          setLoading(false)
          if (!combined.length) {
            setMessage(searchError instanceof Error ? searchError.message : 'No matching places found. Try a nearby landmark or pin it on the map.')
          }
        }
      }
    }, 180)

    return () => { window.clearTimeout(timer); controller.abort() }
  }, [query, searchBias.lat, searchBias.lng])

  function changeQuery(next: string) {
    gpsRequestRef.current += 1
    if (value) onClear()
    const local = localMatches(next)
    setResults(local)
    setMessage('')
    if (next.trim().length < 2) setLoading(false)
    setQuery(next)
  }

  function choose(place: PlaceSelection) {
    requestRef.current += 1
    gpsRequestRef.current += 1
    onSelect(place)
    setResults([])
    setQuery('')
    setMessage('')
  }

  function useGps() {
    if (!navigator.geolocation) { setMessage('Location access is not available on this device.'); return }
    const request = ++gpsRequestRef.current
    setLoading(true); setMessage('Getting your exact location…')
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      const point = { lat: coords.latitude, lng: coords.longitude }
      onBiasChange?.(point)
      if (gpsRequestRef.current !== request) return
      onSelect({ ...point, label: 'Current GPS Location', accuracy: coords.accuracy }, { reverse: true, snap: true })
      setMessage('Exact pickup selected. You can fine-tune it on the map.')
      setLoading(false)
    }, () => {
      if (gpsRequestRef.current === request) setMessage('Could not access your location. Search or pin it on the map.')
      setLoading(false)
    }, { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 })
  }

  return <div className="location-search">
    <div className="location-search-heading"><span className={`route-input-icon route-input-icon--${kind}`}><MapPin /></span><div><strong>{kind === 'pickup' ? 'Pickup' : 'Drop-off'}</strong><small>{value ? 'Selected' : 'Search a place or use the map'}</small></div>{value && <button type="button" className="clear-location" onClick={onClear}><Trash2 /> Clear</button>}</div>
    {value && <div className="selected-place"><MapPin /><span>{value.label}</span></div>}
    {value && <div className="location-confirmation" role="status"><CheckCircle2 /><span><strong>Location set ✓</strong><small>{plusCodeLocation(value)}</small></span></div>}
    <div className="place-search-form">
      <Search aria-hidden="true" />
      <input value={query} onChange={(event) => changeQuery(event.target.value)} placeholder={`Search ${kind === 'pickup' ? 'pickup' : 'destination'} place or landmark`} aria-label={`Search ${kind}`} aria-autocomplete="list" aria-expanded={results.length > 0} />
      {loading && <span className="search-spinner" aria-label="Searching" />}
    </div>
    {kind === 'pickup' && <button className="gps-button" type="button" onClick={useGps} disabled={loading}><Crosshair /> Use My Current Location</button>}
    {message && <p className="location-message" role="status">{message}</p>}
    {results.length > 0 && <div className="place-results" role="listbox" aria-label={`${kind} suggestions`}>{results.map((result) => <button type="button" role="option" aria-selected="false" key={`${result.lat}-${result.lng}`} onClick={() => choose(result)}><MapPin /><span>{result.label}</span></button>)}</div>}
  </div>
}
