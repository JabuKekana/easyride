import type { BookingDraft, JobType, PlaceSelection } from './types'

export interface Point { lat: number; lng: number }

export const MAP_CENTER: Point = { lat: -23.3025, lng: 30.718 }

export const LOCAL_PLACES: PlaceSelection[] = [
  { label: 'Giyani Mall', lat: -23.3112, lng: 30.7144 },
  { label: 'Masingita Mall', lat: -23.3062, lng: 30.7058 },
  { label: 'Nkhensani Hospital', lat: -23.3089, lng: 30.6928 },
  { label: 'Giyani Stadium', lat: -23.3004, lng: 30.7247 },
  { label: 'Giyani CBD', lat: -23.3032, lng: 30.7171 },
]

const LOCATION_CLUTTER = [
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

export function haversineKm(a: Point, b: Point): number {
  const rad = (degrees: number) => degrees * Math.PI / 180
  const dLat = rad(b.lat - a.lat)
  const dLng = rad(b.lng - a.lng)
  const value = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 6371 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value)) * 1.3
}

export function fareEstimate(type: JobType, distance: number): number {
  const base = type === 'RIDE' ? 25 : 35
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

