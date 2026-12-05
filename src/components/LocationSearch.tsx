import { useState } from 'react'
import type { FormEvent } from 'react'
import { Crosshair, MapPin, Search, Trash2 } from 'lucide-react'
import { api } from '../lib/api'
import type { PlaceSelection } from '../lib/types'

interface LocationSearchProps {
  kind: 'pickup' | 'dropoff'
  value: PlaceSelection | null
  onSelect: (place: PlaceSelection) => void
  onClear: () => void
}

export function LocationSearch({ kind, value, onSelect, onClear }: LocationSearchProps) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<PlaceSelection[]>([])
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState('')

  async function search(event: FormEvent) {
    event.preventDefault()
    if (query.trim().length < 3) { setMessage('Enter at least 3 characters'); return }
    setLoading(true); setMessage(''); setResults([])
    try {
      const data = await api<{ results: PlaceSelection[] }>(`/geocode/search?q=${encodeURIComponent(query.trim())}`)
      setResults(data.results)
      if (!data.results.length) setMessage('No matching places found. Try a nearby landmark or pin it on the map.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Place search is unavailable. Pin the location on the map instead.')
    } finally { setLoading(false) }
  }

  function useGps() {
    if (!navigator.geolocation) { setMessage('Location access is not available on this device.'); return }
    setLoading(true); setMessage('Getting your exact location…')
    navigator.geolocation.getCurrentPosition(async ({ coords }) => {
      const fallback = `Current location (${coords.latitude.toFixed(5)}, ${coords.longitude.toFixed(5)})`
      try {
        const place = await api<PlaceSelection>(`/geocode/reverse?lat=${coords.latitude}&lng=${coords.longitude}`)
        onSelect(place)
        setMessage('Exact pickup selected. You can fine-tune it on the map.')
      } catch {
        onSelect({ lat: coords.latitude, lng: coords.longitude, label: fallback })
        setMessage('Exact GPS coordinates selected. Address lookup was unavailable.')
      } finally { setLoading(false) }
    }, () => { setLoading(false); setMessage('Could not access your location. Search or pin it on the map.') }, { enableHighAccuracy: true, timeout: 12_000, maximumAge: 15_000 })
  }

  return <div className="location-search">
    <div className="location-search-heading"><span className={`route-input-icon route-input-icon--${kind}`}><MapPin /></span><div><strong>{kind === 'pickup' ? 'Pickup' : 'Drop-off'}</strong><small>{value ? 'Selected' : 'Search a place or use the map'}</small></div>{value && <button type="button" className="clear-location" onClick={onClear}><Trash2 /> Clear</button>}</div>
    {value && <div className="selected-place"><MapPin /><span>{value.label}</span></div>}
    <form className="place-search-form" onSubmit={search}>
      <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={`Search ${kind === 'pickup' ? 'pickup' : 'destination'} place or landmark`} aria-label={`Search ${kind}`} />
      <button className="button button--small" disabled={loading} type="submit"><Search /> {loading ? 'Searching…' : 'Search'}</button>
    </form>
    {kind === 'pickup' && <button className="gps-button" type="button" onClick={useGps} disabled={loading}><Crosshair /> Use My Current Location</button>}
    {message && <p className="location-message" role="status">{message}</p>}
    {results.length > 0 && <div className="place-results">{results.map((result) => <button type="button" key={`${result.lat}-${result.lng}`} onClick={() => { onSelect(result); setResults([]); setQuery('') }}><MapPin /><span>{result.label}</span></button>)}</div>}
  </div>
}
