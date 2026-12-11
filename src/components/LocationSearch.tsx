import { useEffect, useMemo, useRef, useState } from 'react'
import { CheckCircle2, Crosshair, MapPin, Navigation, Search, Trash2 } from 'lucide-react'
import { api } from '../lib/api'
import type { PlaceSelection } from '../lib/types'
import { cleanLocationLabel, GIYANI_PRIORITY_PLACES, isNearGiyani, isSouthAfricaPoint, plusCodeLocation, type Point } from '../lib/utils'

export interface LocationSelectionOptions {
  reverse?: boolean
  snap?: boolean
}

interface LocationSearchProps {
  kind: 'pickup' | 'dropoff'
  value: PlaceSelection | null
  searchBias?: Point | null
  onSelect: (place: PlaceSelection, options?: LocationSelectionOptions) => void
  onClear: () => void
  onBiasChange?: (point: Point) => void
}

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] }
  properties?: Record<string, unknown>
}

interface PhotonResponse { features?: PhotonFeature[] }

const EMPTY_PLACES: PlaceSelection[] = []
const nearbyRequests = new Map<string, Promise<PlaceSelection[]>>()

function nearbyCacheKey(point: Point): string {
  return `${point.lat.toFixed(2)},${point.lng.toFixed(2)}`
}

function loadNearbyPlaces(point: Point): Promise<PlaceSelection[]> {
  const key = nearbyCacheKey(point)
  try {
    const cached = JSON.parse(sessionStorage.getItem(`easyride.nearby.${key}`) || 'null') as PlaceSelection[] | null
    if (Array.isArray(cached)) return Promise.resolve(cached)
  } catch {
    // Ignore unavailable or malformed browser storage and use the API.
  }
  const pending = nearbyRequests.get(key)
  if (pending) return pending
  const request = api<{ results: PlaceSelection[] }>(`/geocode/nearby?lat=${point.lat}&lng=${point.lng}`)
    .then(({ results }) => results.filter(isSouthAfricaPoint).slice(0, 14))
    .then((results) => {
      if (results.length) {
        try { sessionStorage.setItem(`easyride.nearby.${key}`, JSON.stringify(results)) } catch { /* Storage is optional. */ }
      }
      return results
    })
    .catch((error) => {
      nearbyRequests.delete(key)
      throw error
    })
  nearbyRequests.set(key, request)
  return request
}

function localMatches(query: string, nearbyPlaces: PlaceSelection[]): PlaceSelection[] {
  const needle = query.trim().toLocaleLowerCase()
  if (!needle) return nearbyPlaces
  return nearbyPlaces.filter((place) => place.label.toLocaleLowerCase().includes(needle))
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

function placeLabelKey(label: string): string {
  return label.split(',')[0].toLocaleLowerCase().replace(/\btown\b/g, '').replace(/[^a-z0-9]/g, '')
}

function mergePlaces(primary: PlaceSelection[], secondary: PlaceSelection[], limit = 10): PlaceSelection[] {
  const places = [...primary]
  for (const place of secondary) {
    const duplicate = places.some((item) =>
      placeLabelKey(item.label) === placeLabelKey(place.label)
      || (Math.abs(item.lat - place.lat) < 0.00001 && Math.abs(item.lng - place.lng) < 0.00001))
    if (!duplicate) places.push(place)
  }
  return places.slice(0, limit)
}

export function LocationSearch({ kind, value, searchBias, onSelect, onClear, onBiasChange }: LocationSearchProps) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<PlaceSelection[]>([])
  const [nearbyResult, setNearbyResult] = useState<{ key: string; places: PlaceSelection[] } | null>(null)
  const [nearbyOpen, setNearbyOpen] = useState(false)
  const [findingBias, setFindingBias] = useState(false)
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState('')
  const requestRef = useRef(0)
  const gpsRequestRef = useRef(0)
  const biasRequestRef = useRef(false)
  const biasLat = searchBias?.lat
  const biasLng = searchBias?.lng
  const biasPoint = biasLat === undefined || biasLng === undefined ? null : { lat: biasLat, lng: biasLng }
  const biasKey = biasPoint && isSouthAfricaPoint(biasPoint) ? nearbyCacheKey(biasPoint) : ''
  const nearby = biasKey && nearbyResult?.key === biasKey ? nearbyResult.places : EMPTY_PLACES
  const nearbyLoading = Boolean(biasKey && nearbyResult?.key !== biasKey)
  const prioritisingGiyani = Boolean(biasPoint && isNearGiyani(biasPoint))
  const suggestedPlaces = useMemo(
    () => prioritisingGiyani ? mergePlaces(GIYANI_PRIORITY_PLACES, nearby, 18) : nearby,
    [nearby, prioritisingGiyani],
  )

  useEffect(() => {
    gpsRequestRef.current += 1
  }, [value?.lat, value?.lng])

  useEffect(() => {
    if (!biasKey || biasLat === undefined || biasLng === undefined) return
    let active = true
    loadNearbyPlaces({ lat: biasLat, lng: biasLng }).then((places) => {
      if (!active) return
      setNearbyResult({ key: biasKey, places })
    }).catch(() => {
      if (active) setNearbyResult({ key: biasKey, places: [] })
    })
    return () => { active = false }
  }, [biasKey, biasLat, biasLng])

  useEffect(() => {
    const trimmed = query.trim()
    const local = localMatches(trimmed, suggestedPlaces)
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
        if (biasLat !== undefined && biasLng !== undefined) {
          url.searchParams.set('lat', String(biasLat))
          url.searchParams.set('lon', String(biasLng))
        }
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
  }, [biasLat, biasLng, query, suggestedPlaces])

  function changeQuery(next: string) {
    gpsRequestRef.current += 1
    if (value) onClear()
    setNearbyOpen(true)
    const local = localMatches(next, suggestedPlaces)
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
    setNearbyOpen(false)
    setQuery('')
    setMessage('')
  }

  function useGps() {
    if (!navigator.geolocation) { setMessage('Location access is not available on this device.'); return }
    const request = ++gpsRequestRef.current
    setNearbyOpen(false)
    setLoading(true); setMessage('Getting your exact location…')
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      const point = { lat: coords.latitude, lng: coords.longitude }
      onBiasChange?.(point)
      if (gpsRequestRef.current !== request) return
      onSelect({ ...point, label: 'Current GPS Location', accuracy: coords.accuracy }, { reverse: true, snap: true })
      setNearbyOpen(false)
      setMessage('Exact pickup selected. You can fine-tune it on the map.')
      setLoading(false)
    }, () => {
      if (gpsRequestRef.current === request) setMessage('Could not access your location. Search or pin it on the map.')
      setLoading(false)
    }, { enableHighAccuracy: true, timeout: 15_000, maximumAge: 0 })
  }

  function openSuggestions() {
    setNearbyOpen(true)
    setResults(localMatches(query, suggestedPlaces))
    if (!searchBias && navigator.geolocation && onBiasChange && !biasRequestRef.current) {
      biasRequestRef.current = true
      setFindingBias(true)
      setMessage('Finding named places and landmarks near you…')
      navigator.geolocation.getCurrentPosition(({ coords }) => {
        biasRequestRef.current = false
        setFindingBias(false)
        onBiasChange({ lat: coords.latitude, lng: coords.longitude })
      }, () => {
        biasRequestRef.current = false
        setFindingBias(false)
        setMessage('Location access was unavailable. Search by name or pin the exact location on the map.')
      }, { enableHighAccuracy: true, timeout: 15_000, maximumAge: 300_000 })
    } else if (!searchBias) setMessage('Allow location access to see nearby places, or search by name.')
    else if (nearbyLoading) setMessage('Finding named places and landmarks near you…')
    else if (suggestedPlaces.length) setMessage(prioritisingGiyani ? 'Giyani launch areas are shown first, followed by places near you.' : 'Nearby suggestions are based on your current area.')
    else setMessage('Search by name or pin the exact location on the map.')
  }

  const showingNearby = nearbyOpen && query.trim().length < 2
  const visibleResults = showingNearby ? localMatches(query, suggestedPlaces) : results
  const visibleMessage = showingNearby
    ? findingBias || nearbyLoading
      ? 'Finding named places and landmarks near you…'
      : suggestedPlaces.length
        ? prioritisingGiyani ? 'Nearby suggestions are based on your current area.' : 'Nearby suggestions are based on your current area.'
        : searchBias
          ? 'Search by name or pin the exact location on the map.'
          : 'Allow location access to see nearby places, or search by name.'
    : message

  return <div className="location-search">
    <div className="location-search-heading"><span className={`route-input-icon route-input-icon--${kind}`}><MapPin /></span><div><strong>{kind === 'pickup' ? 'Pickup' : 'Drop-off'}</strong><small>{value ? 'Selected' : 'Search a place or use the map'}</small></div>{value && <button type="button" className="clear-location" onClick={onClear}><Trash2 /> Clear</button>}</div>
    {value && <div className="selected-place"><MapPin /><span>{value.label}</span></div>}
    {value && <div className="location-confirmation" role="status"><CheckCircle2 /><span><strong>Location set ✓</strong><small>{plusCodeLocation(value)}</small></span></div>}
    <div className="place-search-form">
      <Search aria-hidden="true" />
      <input value={query} onFocus={openSuggestions} onChange={(event) => changeQuery(event.target.value)} placeholder={`Search ${kind === 'pickup' ? 'pickup' : 'destination'} place or landmark`} aria-label={`Search ${kind}`} aria-autocomplete="list" aria-expanded={visibleResults.length > 0} />
      {(loading || (nearbyOpen && (nearbyLoading || findingBias))) && <span className="search-spinner" aria-label="Searching" />}
    </div>
    {kind === 'pickup' && <button className="gps-button" type="button" onClick={useGps} disabled={loading}><Crosshair /> Use My Current Location</button>}
    {visibleMessage && <p className="location-message" role="status">{visibleMessage}</p>}
    {visibleResults.length > 0 && <div className="place-results" role="listbox" aria-label={`${kind} suggestions`}>{!query.trim() && <p className="nearby-results-label"><Navigation /> {prioritisingGiyani ? 'Nearby areas' : 'Near your current location'}</p>}{visibleResults.map((result) => <button type="button" role="option" aria-selected="false" key={`${result.lat}-${result.lng}`} onClick={() => choose(result)}><MapPin /><span>{result.label}</span></button>)}</div>}
  </div>
}
