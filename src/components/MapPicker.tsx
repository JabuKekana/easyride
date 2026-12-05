import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import type { Point } from '../lib/utils'

interface MapPickerProps {
  pickup: Point
  dropoff: Point
  onPickupChange: (point: Point) => void
  onDropoffChange: (point: Point) => void
}

const pickupIcon = L.divIcon({ className: 'map-pin map-pin--pickup', html: '<span>P</span>', iconSize: [36, 42], iconAnchor: [18, 42] })
const dropoffIcon = L.divIcon({ className: 'map-pin map-pin--dropoff', html: '<span>D</span>', iconSize: [36, 42], iconAnchor: [18, 42] })

export function MapPicker({ pickup, dropoff, onPickupChange, onDropoffChange }: MapPickerProps) {
  const elementRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const pickupRef = useRef<L.Marker | null>(null)
  const dropoffRef = useRef<L.Marker | null>(null)
  const callbacksRef = useRef({ onPickupChange, onDropoffChange })
  const initialPointsRef = useRef({ pickup, dropoff })

  useEffect(() => {
    callbacksRef.current = { onPickupChange, onDropoffChange }
  }, [onDropoffChange, onPickupChange])

  useEffect(() => {
    if (!elementRef.current || mapRef.current) return
    const initial = initialPointsRef.current
    const map = L.map(elementRef.current, { zoomControl: true }).setView([initial.pickup.lat, initial.pickup.lng], 14)
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map)
    const pickupMarker = L.marker([initial.pickup.lat, initial.pickup.lng], { draggable: true, icon: pickupIcon }).addTo(map).bindTooltip('Pickup')
    const dropoffMarker = L.marker([initial.dropoff.lat, initial.dropoff.lng], { draggable: true, icon: dropoffIcon }).addTo(map).bindTooltip('Drop-off')
    pickupMarker.on('dragend', () => {
      const point = pickupMarker.getLatLng()
      callbacksRef.current.onPickupChange({ lat: point.lat, lng: point.lng })
    })
    dropoffMarker.on('dragend', () => {
      const point = dropoffMarker.getLatLng()
      callbacksRef.current.onDropoffChange({ lat: point.lat, lng: point.lng })
    })
    mapRef.current = map
    pickupRef.current = pickupMarker
    dropoffRef.current = dropoffMarker
    setTimeout(() => map.invalidateSize(), 0)
    return () => {
      map.remove()
      mapRef.current = null
    }
  }, [])

  useEffect(() => {
    pickupRef.current?.setLatLng([pickup.lat, pickup.lng])
    dropoffRef.current?.setLatLng([dropoff.lat, dropoff.lng])
    const map = mapRef.current
    if (map) map.fitBounds(L.latLngBounds([pickup.lat, pickup.lng], [dropoff.lat, dropoff.lng]).pad(0.35), { maxZoom: 15 })
  }, [pickup, dropoff])

  return <div ref={elementRef} className="map" role="application" aria-label="Pickup and drop-off map. Drag P and D pins to adjust locations." />
}

