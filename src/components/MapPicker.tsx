import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import type { PlaceSelection, JobType } from '../lib/types'
import { MAP_CENTER, type Point } from '../lib/utils'

type PinKind = 'pickup' | 'dropoff'

interface MapPickerProps {
  pickup: PlaceSelection | null
  dropoff: PlaceSelection | null
  activePin: PinKind
  focusPoint?: (Point & { key: number }) | null
  onPointChange: (kind: PinKind, point: Point) => void
}

const pickupIcon = L.divIcon({ className: 'map-pin map-pin--pickup', html: '<span>P</span>', iconSize: [36, 42], iconAnchor: [18, 42] })
const dropoffIcon = L.divIcon({ className: 'map-pin map-pin--dropoff', html: '<span>D</span>', iconSize: [36, 42], iconAnchor: [18, 42] })

export function MapPicker({ pickup, dropoff, activePin, focusPoint, onPointChange }: MapPickerProps) {
  const elementRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const pickupRef = useRef<L.Marker | null>(null)
  const dropoffRef = useRef<L.Marker | null>(null)
  const pickupAccuracyRef = useRef<L.Circle | null>(null)
  const dropoffAccuracyRef = useRef<L.Circle | null>(null)
  const callbackRef = useRef(onPointChange)
  const activeRef = useRef(activePin)
  const pickupLat = pickup?.lat
  const pickupLng = pickup?.lng
  const dropoffLat = dropoff?.lat
  const dropoffLng = dropoff?.lng
  const pickupAccuracy = pickup?.accuracy
  const dropoffAccuracy = dropoff?.accuracy

  useEffect(() => { callbackRef.current = onPointChange }, [onPointChange])
  useEffect(() => { activeRef.current = activePin }, [activePin])

  useEffect(() => {
    if (!elementRef.current || mapRef.current) return
    const map = L.map(elementRef.current, { zoomControl: true }).setView([MAP_CENTER.lat, MAP_CENTER.lng], 13)
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors', maxZoom: 19,
    }).addTo(map)
    map.on('click', ({ latlng }) => callbackRef.current(activeRef.current, { lat: latlng.lat, lng: latlng.lng }))
    mapRef.current = map
    setTimeout(() => map.invalidateSize(), 0)
    return () => { map.remove(); mapRef.current = null }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const currentMap = map
    function syncMarker(kind: PinKind, place: Point | null) {
      const ref = kind === 'pickup' ? pickupRef : dropoffRef
      if (!place) {
        if (ref.current) currentMap.removeLayer(ref.current)
        ref.current = null
        return
      }
      if (!ref.current) {
        const marker = L.marker([place.lat, place.lng], { draggable: true, icon: kind === 'pickup' ? pickupIcon : dropoffIcon })
          .addTo(currentMap).bindTooltip(kind === 'pickup' ? 'Pickup' : 'Drop-off')
        marker.on('dragend', () => {
          const point = marker.getLatLng()
          callbackRef.current(kind, { lat: point.lat, lng: point.lng })
        })
        ref.current = marker
      } else ref.current.setLatLng([place.lat, place.lng])
    }
    const pickupPoint = pickupLat === undefined || pickupLng === undefined ? null : { lat: pickupLat, lng: pickupLng }
    const dropoffPoint = dropoffLat === undefined || dropoffLng === undefined ? null : { lat: dropoffLat, lng: dropoffLng }
    syncMarker('pickup', pickupPoint)
    syncMarker('dropoff', dropoffPoint)
    function syncAccuracy(kind: PinKind, place: Point | null, accuracy?: number) {
      const ref = kind === 'pickup' ? pickupAccuracyRef : dropoffAccuracyRef
      if (!place || !accuracy) {
        if (ref.current) currentMap.removeLayer(ref.current)
        ref.current = null
        return
      }
      if (!ref.current) {
        ref.current = L.circle([place.lat, place.lng], {
          radius: Math.max(accuracy, 8), color: kind === 'pickup' ? '#F97316' : '#C2410C',
          weight: 1, fillOpacity: 0.09, interactive: false,
        }).addTo(currentMap)
      } else ref.current.setLatLng([place.lat, place.lng]).setRadius(Math.max(accuracy, 8))
    }
    syncAccuracy('pickup', pickupPoint, pickupAccuracy)
    syncAccuracy('dropoff', dropoffPoint, dropoffAccuracy)
    if (pickupPoint && dropoffPoint) map.fitBounds([[pickupPoint.lat, pickupPoint.lng], [dropoffPoint.lat, dropoffPoint.lng]], { padding: [45, 45], maxZoom: 15 })
    else if (pickupPoint || dropoffPoint) map.setView([(pickupPoint || dropoffPoint)!.lat, (pickupPoint || dropoffPoint)!.lng], 16)
  }, [dropoffAccuracy, dropoffLat, dropoffLng, pickupAccuracy, pickupLat, pickupLng])

  useEffect(() => {
    if (!focusPoint || !mapRef.current) return
    mapRef.current.setView([focusPoint.lat, focusPoint.lng], 17)
  }, [focusPoint])

  return <div ref={elementRef} className="map" role="application" aria-label={`Map for setting ${activePin}. Click the map or drag a pin to update it.`} />
}

interface RoutePreviewMapProps {
  pickup: Point
  dropoff: Point
  jobType?: JobType
}

export function RoutePreviewMap({ pickup, dropoff }: RoutePreviewMapProps) {
  const elementRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!elementRef.current) return
    const map = L.map(elementRef.current, { zoomControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, attributionControl: true })
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '&copy; OpenStreetMap', maxZoom: 19 }).addTo(map)
    L.marker([pickup.lat, pickup.lng], { icon: pickupIcon }).addTo(map)
    L.marker([dropoff.lat, dropoff.lng], { icon: dropoffIcon }).addTo(map)
    L.polyline([[pickup.lat, pickup.lng], [dropoff.lat, dropoff.lng]], { color: '#F97316', weight: 4, dashArray: '8 7' }).addTo(map)
    map.fitBounds([[pickup.lat, pickup.lng], [dropoff.lat, dropoff.lng]], { padding: [34, 34] })
    setTimeout(() => map.invalidateSize(), 0)
    return () => { map.remove() }
  }, [dropoff.lat, dropoff.lng, pickup.lat, pickup.lng])
  return <div ref={elementRef} className="route-preview-map" aria-label="Pickup to drop-off route preview" />
}
