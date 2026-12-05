import { readFileSync } from 'node:fs'

const base = 'http://127.0.0.1:8787'
const vars = readFileSync(new URL('../worker/.dev.vars', import.meta.url), 'utf8')
const adminKey = vars.match(/^ADMIN_KEY=(.*)$/m)?.[1]?.trim().replace(/^['"]|['"]$/g, '')
if (!adminKey) throw new Error('ADMIN_KEY is missing from worker/.dev.vars')

const suffix = Date.now().toString().slice(-6)
const driverPhone = `0790${suffix}`
const riderPhone = `0780${suffix}`

async function request(path, options = {}) {
  const response = await fetch(base + path, {
    method: options.method || 'GET',
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      ...(options.jobToken ? { 'x-job-token': options.jobToken } : {}),
      ...(options.admin ? { 'x-admin-key': adminKey } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok && !options.allowError) throw new Error(`${path}: ${response.status} ${data.error || 'failed'}`)
  return { status: response.status, data }
}

const registration = await request('/auth/driver/register', {
  method: 'POST',
  body: {
    phone: driverPhone,
    pin: '2468',
    full_name: 'Integration Test Driver',
    business_name: 'Local Test Rides',
    vehicle_make_color: 'White Test Sedan',
    plate_number: `T${suffix}L`,
    plate_photo_ref: 'data:image/jpeg;base64,/9j/2Q==',
  },
})
const driverToken = registration.data.token
const driverId = registration.data.driver.id

await request(`/admin/drivers/${driverId}`, { method: 'PATCH', admin: true, body: { is_verified: true } })
await request('/driver/availability', { method: 'PATCH', token: driverToken, body: { is_online: true } })

const bookingBody = {
  job_type: 'RIDE', rider_name: 'Integration Test Rider', rider_phone: riderPhone,
  pickup_lat: -23.3025, pickup_lng: 30.718, pickup_place_name: 'Local pickup test point', pickup_note: 'Blue gate',
  dropoff_lat: -23.3112, dropoff_lng: 30.7144, dropoff_place_name: 'Local drop-off test point', dropoff_note: 'Main entrance',
}
const booking = await request('/jobs', { method: 'POST', body: bookingBody })
const job = booking.data.job
const firstJobToken = booking.data.access_token
if (!/^\d{8}$/.test(job.reference)) throw new Error('Trip reference is not numeric')
if (!job.distance_km || !job.estimated_fare_zar) throw new Error('Distance or fixed cash price missing')

const duplicate = await request('/jobs', { method: 'POST', body: bookingBody, allowError: true })
if (duplicate.status !== 409) throw new Error('Duplicate active booking was not blocked')

const dashboardBefore = await request('/driver/dashboard', { token: driverToken })
if (!dashboardBefore.data.requests.some((item) => item.id === job.id)) throw new Error('Driver cannot see request')
await request(`/driver/jobs/${job.id}/accept`, { method: 'POST', token: driverToken, body: {} })

const activeLookup = await request('/jobs/active', { method: 'POST', body: { phone: riderPhone } })
if (activeLookup.data.job.id !== job.id) throw new Error('Phone lookup did not restore active trip')
await request(`/jobs/${job.id}/cancel`, { method: 'POST', jobToken: activeLookup.data.access_token })

const dashboardAfter = await request('/driver/dashboard', { token: driverToken })
if (dashboardAfter.data.active_job !== null || dashboardAfter.data.driver.active_job_id !== null) throw new Error('Accepted cancellation did not release driver')

const arrivedRiderPhone = `0770${suffix}`
const arrivedBooking = await request('/jobs', { method: 'POST', body: { ...bookingBody, rider_phone: arrivedRiderPhone } })
await request(`/driver/jobs/${arrivedBooking.data.job.id}/accept`, { method: 'POST', token: driverToken, body: {} })
await request(`/driver/jobs/${arrivedBooking.data.job.id}/status`, { method: 'PATCH', token: driverToken, body: { status: 'ARRIVED' } })
const arrivedLookup = await request('/jobs/active', { method: 'POST', body: { phone: arrivedRiderPhone } })
const lateCancel = await request(`/jobs/${arrivedBooking.data.job.id}/cancel`, { method: 'POST', jobToken: arrivedLookup.data.access_token, allowError: true })
if (lateCancel.status !== 409) throw new Error('Cancellation was not locked after driver arrival')
await request(`/driver/jobs/${arrivedBooking.data.job.id}/status`, { method: 'PATCH', token: driverToken, body: { status: 'COMPLETED' } })

const complaint = await request('/complaints', {
  method: 'POST', body: { phone: riderPhone, trip_reference: job.reference, description: 'Automated complaint workflow verification.' },
})
const admin = await request('/admin/dashboard', { admin: true })
const linkedComplaint = admin.data.complaints.find((item) => item.id === complaint.data.id)
if (!linkedComplaint?.job_id || linkedComplaint.driver_name !== 'Integration Test Driver') throw new Error('Complaint did not link trip and driver')
await request(`/admin/complaints/${complaint.data.id}`, { method: 'PATCH', admin: true })
await request(`/admin/complaints/${complaint.data.id}`, { method: 'DELETE', admin: true })

const geocode = await request('/geocode/search?q=Polokwane%20South%20Africa')
if (!geocode.data.results.length) throw new Error('Place search returned no results for a known place')

console.log(JSON.stringify({
  passed: true,
  driverRegistration: registration.status,
  numericTripCode: job.reference,
  fixedCashPrice: job.estimated_fare_zar,
  distanceKm: job.distance_km,
  duplicateBlocked: duplicate.status === 409,
  activeLookup: activeLookup.status,
  cancellationReleasedDriver: true,
  arrivedCancellationBlocked: true,
  complaintLinkedResolvedDeleted: true,
  geocodeResults: geocode.data.results.length,
  testDriverPhone: driverPhone,
  testRiderPhone: riderPhone,
}))
