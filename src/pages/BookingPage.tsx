import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Banknote, Check, Crosshair, Info, MapPin, Navigation, PackageCheck, UserRound } from 'lucide-react'
import { MapPicker } from '../components/MapPicker'
import { api } from '../lib/api'
import type { Job, JobType, TripSession } from '../lib/types'
import { fareEstimate, GIYANI_CENTER, haversineKm, LANDMARKS, type Point } from '../lib/utils'

function selectedType(): JobType {
  const query = window.location.hash.split('?')[1] || ''
  return new URLSearchParams(query).get('type') === 'PARCEL' ? 'PARCEL' : 'RIDE'
}

export function BookingPage() {
  const [jobType, setJobType] = useState<JobType>(selectedType)
  const [pickup, setPickup] = useState<Point>(GIYANI_CENTER)
  const [dropoff, setDropoff] = useState<Point>({ lat: -23.3112, lng: 30.7144 })
  const [pickupNote, setPickupNote] = useState('')
  const [dropoffNote, setDropoffNote] = useState('')
  const [locationState, setLocationState] = useState(() => navigator.geolocation ? 'Finding your location…' : 'Location is unavailable. Drag the pickup pin instead.')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const distance = useMemo(() => haversineKm(pickup, dropoff), [pickup, dropoff])
  const fare = fareEstimate(jobType, distance)

  useEffect(() => {
    if (!navigator.geolocation) return
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setPickup({ lat: coords.latitude, lng: coords.longitude })
        setLocationState('Pickup pinned from your device. Drag P to adjust.')
      },
      () => setLocationState('We could not access your location. Drag the pickup pin or choose a landmark.'),
      { enableHighAccuracy: true, timeout: 9000, maximumAge: 60_000 },
    )
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmitting(true)
    setError('')
    const values = Object.fromEntries(new FormData(event.currentTarget).entries())
    try {
      const result = await api<{ job: Job; access_token: string }>('/jobs', {
        method: 'POST',
        body: {
          ...values,
          job_type: jobType,
          pickup_lat: pickup.lat,
          pickup_lng: pickup.lng,
          pickup_note: pickupNote,
          dropoff_lat: dropoff.lat,
          dropoff_lng: dropoff.lng,
          dropoff_note: dropoffNote,
        },
      })
      const trip: TripSession = { id: result.job.id, token: result.access_token, reference: result.job.reference, phone: String(values.rider_phone) }
      localStorage.setItem('easyride.trip', JSON.stringify(trip))
      window.location.hash = '#/track'
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not request your trip')
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } finally {
      setSubmitting(false)
    }
  }

  function selectLandmark(kind: 'pickup' | 'dropoff', landmark: typeof LANDMARKS[number]) {
    if (kind === 'pickup') {
      setPickup({ lat: landmark.lat, lng: landmark.lng })
      setPickupNote(landmark.name)
    } else {
      setDropoff({ lat: landmark.lat, lng: landmark.lng })
      setDropoffNote(landmark.name)
    }
  }

  return <section className="page-section booking-page">
    <div className="container narrow-container">
      <div className="page-heading">
        <span className="eyebrow">Book in a few taps</span>
        <h1>{jobType === 'RIDE' ? 'Where are you going?' : 'Where should we deliver?'}</h1>
        <p>Set both pins, add helpful landmarks, and see your estimated cash fare before requesting.</p>
      </div>
      {error && <div className="alert alert--error" role="alert"><Info /> <span>{error}</span></div>}
      <form onSubmit={submit} className="booking-layout">
        <div className="booking-main">
          <section className="card form-card">
            <div className="segmented" aria-label="Job type">
              <button type="button" className={jobType === 'RIDE' ? 'active' : ''} onClick={() => setJobType('RIDE')}><UserRound size={18} /> Ride</button>
              <button type="button" className={jobType === 'PARCEL' ? 'active' : ''} onClick={() => setJobType('PARCEL')}><PackageCheck size={18} /> Parcel</button>
            </div>
            <div className="form-grid form-grid--two">
              <label><span>{jobType === 'RIDE' ? 'Your name' : 'Sender name'}</span><input name="rider_name" required maxLength={100} autoComplete="name" placeholder="e.g. Khensani" /></label>
              <label><span>Your mobile number</span><input name="rider_phone" required inputMode="tel" autoComplete="tel" placeholder="e.g. 072 123 4567" /></label>
            </div>
          </section>

          <section className="card map-card">
            <div className="section-heading"><div><span className="eyebrow">Your route</span><h2>Adjust the map pins</h2></div><span className="map-legend"><i className="pickup-swatch" /> Pickup <i className="dropoff-swatch" /> Drop-off</span></div>
            <MapPicker pickup={pickup} dropoff={dropoff} onPickupChange={setPickup} onDropoffChange={setDropoff} />
            <p className="map-help"><Crosshair size={16} /> {locationState}</p>
          </section>

          <section className="card form-card route-fields">
            <div className="route-input-group">
              <span className="route-input-icon route-input-icon--pickup"><MapPin /></span>
              <label><span>Pickup landmark or section</span><input value={pickupNote} onChange={(event) => setPickupNote(event.target.value)} maxLength={240} placeholder="House number, section, nearby shop…" /></label>
            </div>
            <div className="preset-row" aria-label="Quick pickup landmarks">{LANDMARKS.map((landmark) => <button type="button" key={`p-${landmark.name}`} onClick={() => selectLandmark('pickup', landmark)}>{landmark.name}</button>)}</div>
            <div className="route-input-group">
              <span className="route-input-icon route-input-icon--dropoff"><Navigation /></span>
              <label><span>Drop-off landmark or section</span><input value={dropoffNote} onChange={(event) => setDropoffNote(event.target.value)} maxLength={240} placeholder="Destination details…" /></label>
            </div>
            <div className="preset-row" aria-label="Quick drop-off landmarks">{LANDMARKS.map((landmark) => <button type="button" key={`d-${landmark.name}`} onClick={() => selectLandmark('dropoff', landmark)}>{landmark.name}</button>)}</div>
          </section>

          {jobType === 'PARCEL' && <section className="card form-card">
            <div className="section-heading"><div><span className="eyebrow">Parcel details</span><h2>Who is receiving it?</h2></div><PackageCheck /></div>
            <div className="form-grid form-grid--two">
              <label><span>Receiver name</span><input name="parcel_receiver_name" required maxLength={100} placeholder="Full name" /></label>
              <label><span>Receiver phone</span><input name="parcel_receiver_phone" required inputMode="tel" placeholder="e.g. 082 123 4567" /></label>
            </div>
            <label><span>Contents, size and instructions</span><textarea name="parcel_note" required maxLength={300} rows={3} placeholder="e.g. Small grocery bag. Please keep upright." /></label>
          </section>}
        </div>

        <aside className="fare-card card">
          <span className="eyebrow">Upfront estimate</span>
          <div className="fare-amount"><small>R</small>{fare}</div>
          <p>Estimated for {distance.toFixed(1)} km including a local road-distance allowance.</p>
          <ul className="check-list"><li><Check /> Cash paid directly to driver</li><li><Check /> No booking or card fees</li><li><Check /> Driver confirms ETA after accepting</li></ul>
          <div className="cash-notice"><Banknote /><span><strong>Cash only</strong> Have the estimated amount ready. Confirm any change with your driver.</span></div>
          <button className="button button--full" type="submit" disabled={submitting}>{submitting ? 'Requesting…' : jobType === 'RIDE' ? `Request ride · R${fare}` : `Request delivery · R${fare}`}</button>
          <p className="fine-print">By requesting, you agree to share these trip details with an independent EasyRide driver.</p>
        </aside>
      </form>
    </div>
  </section>
}
