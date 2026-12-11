import type { BookingDraft, JobType, PlaceSelection } from './types'
import { OpenLocationCode } from 'open-location-code'

export interface Point { lat: number; lng: number }

export const MAP_CENTER: Point = { lat: -23.3025, lng: 30.718 }
export const GIYANI_PRIORITY_RADIUS_KM = 25

export const GIYANI_PRIORITY_PLACES: PlaceSelection[] = [
  { label: 'Giyani Town', lat: -23.3032, lng: 30.7171 },
  { label: 'Section A, Giyani', lat: -23.31691, lng: 30.7056 },
  { label: 'Section E, Giyani', lat: -23.2993, lng: 30.6991 },
  { label: 'Section F, Giyani', lat: -23.288673, lng: 30.707801 },
  { label: 'Section D1, Giyani', lat: -23.3081, lng: 30.7041 },
  { label: 'Section D2, Giyani', lat: -23.3056, lng: 30.7192 },
  { label: 'Kremetart, Giyani', lat: -23.322079, lng: 30.680193 },
  { label: 'Risinga View, Giyani', lat: -23.285671, lng: 30.733977 },
  { label: 'Makosha, Giyani', lat: -23.253056, lng: 30.74833 },
  { label: 'Ka Siyandhani, Giyani', lat: -23.3019, lng: 30.6356 },
]

const plusCodeEncoder = new OpenLocationCode()

const LOCATION_CLUTTER = [
  /^ward\b/i,
  /\bward\s+\d+\b/i,
  /\blocal municipality\b/i,
  /\bdistrict municipality\b/i,
  /^limpopo$/i,
  /^south africa$/i,
  /^\d{4,5}$/,
]

export function cleanLocationLabel(label: string, fallback: string): string {
  const parts = label
    .split(',')
    .map((part) => part.replace(/\b\d{4,5}\b/g, '').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .filter((part) => !LOCATION_CLUTTER.some((pattern) => pattern.test(part)))

  const unique = parts.filter((part, index) => parts.findIndex((item) => item.toLocaleLowerCase() === part.toLocaleLowerCase()) === index)
  return unique.slice(0, 3).join(', ') || fallback
}

export function isSouthAfricaPoint(point: Point): boolean {
  return point.lat >= -35 && point.lat <= -22 && point.lng >= 16 && point.lng <= 33
}

export function plusCodeLocation(place: PlaceSelection): string {
  const fullCode = plusCodeEncoder.encode(place.lat, place.lng, 10)
  const shortCode = fullCode.slice(4)
  const parts = cleanLocationLabel(place.label, '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
  const generic = parts.filter((part) => !/^(current gps location|pinned pickup|pinned drop-off|selected place)$/i.test(part)).at(-1)
  return generic ? `${shortCode} ${generic}, South Africa` : `${shortCode} South Africa`
}

export function haversineKm(a: Point, b: Point): number {
  const rad = (degrees: number) => degrees * Math.PI / 180
  const dLat = rad(b.lat - a.lat)
  const dLng = rad(b.lng - a.lng)
  const value = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 6371 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value)) * 1.3
}

export function isNearGiyani(point: Point): boolean {
  return haversineKm(MAP_CENTER, point) / 1.3 <= GIYANI_PRIORITY_RADIUS_KM
}

export function fareEstimate(type: JobType, distance: number): number {
  const base = type === 'RIDE' ? 20 : 30
  const perKm = type === 'RIDE' ? 12 : 15
  return Math.max(base, Math.ceil((base + distance * perKm) / 5) * 5)
}

export function normalizePhone(phone: string): string {
  const digits = phone.replace(/\D/g, '')
  return digits.startsWith('27') ? `0${digits.slice(2)}` : digits
}

export function formatDate(value?: string | null): string {
  if (!value) return '—'
  return new Intl.DateTimeFormat('en-ZA', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(`${value}${value.endsWith('Z') ? '' : 'Z'}`))
}

export function readTripSession() {
  try {
    return JSON.parse(localStorage.getItem('easyride.trip') || 'null')
  } catch {
    return null
  }
}

export function readBookingDraft(): BookingDraft | null {
  try {
    return JSON.parse(localStorage.getItem('easyride.bookingDraft') || 'null')
  } catch {
    return null
  }
}

