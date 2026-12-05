import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { AlertTriangle, Banknote, Check, Crosshair, Info, PackageCheck, UserRound } from 'lucide-react'
import { LocationSearch } from '../components/LocationSearch'
import { MapPicker } from '../components/MapPicker'
import { api, ApiError } from '../lib/api'
import { useRideMode } from '../lib/RideModeContext'
import type { BookingDraft, Job, PlaceSelection, TripSession } from '../lib/types'
import { cleanLocationLabel, fareEstimate, haversineKm, MAP_CENTER, normalizePhone, readBookingDraft, readTripSession, type Point } from '../lib/utils'

const EMPTY_DRAFT: Omit<BookingDraft, 'jobType'> = {
  riderName: '', riderPhone: '', pickup: null, pickupNote: '', dropoff: null, dropoffNote: '',
  receiverName: '', receiverPhone: '', parcelNote: '',
}

export function BookingPage() {
  const { jobType, selectJobType } = useRideMode()
  const restored = useMemo(() => readBookingDraft(), [])
  const [details, setDetails] = useState(() => restored ? { ...EMPTY_DRAFT, ...restored } : EMPTY_DRAFT)
  const [activePin, setActivePin] = useState<'pickup' | 'dropoff'>('pickup')
  const [searchBias, setSearchBias] = useState<Point>(MAP_CENTER)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const reverseRequestRef = useRef({ pickup: 0, dropoff: 0 })
  const distance = details.pickup && details.dropoff ? haversineKm(details.pickup, details.dropoff) : null
  const cashPrice = distance === null ? null : fareEstimate(jobType, distance)

  useEffect(() => {
    localStorage.setItem('easyride.bookingDraft', JSON.stringify({ ...details, jobType }))
  }, [details, jobType])

  useEffect(() => {
    const saved = readTripSession()
    if (!saved) return
    api<{ job: Job }>(`/jobs/${saved.id}`, { jobToken: saved.token }).then(({ job }) => {
      if (['REQUESTED', 'ACCEPTED', 'ARRIVED'].includes(job.status)) window.location.hash = '#/track'
    }).catch(() => undefined)
  }, [])

  useEffect(() => {
    if (!navigator.geolocation) return
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => setSearchBias({ lat: coords.latitude, lng: coords.longitude }),
      () => undefined,
      { enableHighAccuracy: false, timeout: 6_000, maximumAge: 300_000 },
    )
  }, [])

  function update<K extends keyof typeof details>(key: K, value: (typeof details)[K]) {
    setDetails((current) => ({ ...current, [key]: value }))
  }

  function selectPlace(kind: 'pickup' | 'dropoff', place: PlaceSelection) {
    reverseRequestRef.current[kind] += 1
    update(kind, place)
    setActivePin(kind === 'pickup' ? 'dropoff' : 'pickup')
  }

  function clearPlace(kind: 'pickup' | 'dropoff') {
    reverseRequestRef.current[kind] += 1
    update(kind, null)
    setActivePin(kind)
  }

  function updatePin(kind: 'pickup' | 'dropoff', point: Point) {
    const request = ++reverseRequestRef.current[kind]
    const fallback = kind === 'pickup' ? 'Pinned pickup' : 'Pinned drop-off'
    update(kind, { ...point, label: fallback })
    setActivePin(kind === 'pickup' ? 'dropoff' : 'pickup')
    api<PlaceSelection>(`/geocode/reverse?lat=${point.lat}&lng=${point.lng}`).then((place) => {
      if (reverseRequestRef.current[kind] !== request) return
      update(kind, { ...point, label: cleanLocationLabel(place.label, fallback) })
    }).catch(() => undefined)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!details.pickup || !details.dropoff || cashPrice === null) { setError('Select both pickup and drop-off before booking'); return }
    setSubmitting(true); setError('')
    const normalized = normalizePhone(details.riderPhone)
    try {
      try {
        const active = await api<{ job: Job; access_token: string }>('/jobs/active', { method: 'POST', body: { phone: normalized } })
        const existing: TripSession = { id: active.job.id, token: active.access_token, reference: active.job.reference, phone: normalized }
        localStorage.setItem('easyride.trip', JSON.stringify(existing))
        window.location.hash = '#/track'
        return
      } catch (lookupError) {
        if (!(lookupError instanceof ApiError) || lookupError.status !== 404) throw lookupError
      }
      const result = await api<{ job: Job; access_token: string }>('/jobs', {
        method: 'POST', body: {
          job_type: jobType,
          rider_name: details.riderName,
          rider_phone: normalized,
          pickup_lat: details.pickup.lat,
          pickup_lng: details.pickup.lng,
          pickup_place_name: details.pickup.label,
          pickup_note: details.pickupNote,
          dropoff_lat: details.dropoff.lat,
          dropoff_lng: details.dropoff.lng,
          dropoff_place_name: details.dropoff.label,
          dropoff_note: details.dropoffNote,
          parcel_receiver_name: details.receiverName,
          parcel_receiver_phone: details.receiverPhone,
          parcel_note: details.parcelNote,
        },
      })
      const trip: TripSession = { id: result.job.id, token: result.access_token, reference: result.job.reference, phone: normalized }
      localStorage.setItem('easyride.trip', JSON.stringify(trip))
      window.location.hash = '#/track'
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not request your trip')
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } finally { setSubmitting(false) }
  }

  return <section className="page-section booking-page">
    <div className="container narrow-container">
      <div className="page-heading"><span className="eyebrow">Local rides</span><h1>{jobType === 'RIDE' ? 'Where are you going?' : 'Where should we deliver?'}</h1><p>Search a place, use exact GPS, or pin the map. Your fixed cash price appears after both points are selected.</p></div>
      {error && <div className="alert alert--error" role="alert"><Info /><span>{error}</span></div>}
      <form onSubmit={submit} className="booking-layout">
        <div className="booking-main">
          <section className="card form-card">
            <div className="segmented" aria-label="Job type"><button type="button" className={jobType === 'RIDE' ? 'active' : ''} onClick={() => selectJobType('RIDE')}><UserRound /> Ride</button><button type="button" className={jobType === 'PARCEL' ? 'active' : ''} onClick={() => selectJobType('PARCEL')}><PackageCheck /> Parcel</button></div>
            {jobType === 'PARCEL' && <div className="parcel-disclaimer"><AlertTriangle /><span><strong>Small & medium items only</strong> — parcels must fit comfortably in a standard car boot or back seat (e.g., groceries, bags, documents, small boxes). No beds, appliances, furniture, or oversized loads.</span></div>}
            <div className="form-grid form-grid--two"><label><span>{jobType === 'RIDE' ? 'Your name' : 'Sender name'}</span><input required maxLength={100} autoComplete="name" value={details.riderName} onChange={(event) => update('riderName', event.target.value)} /></label><label><span>Your mobile number</span><input required type="tel" inputMode="numeric" autoComplete="tel" value={details.riderPhone} onChange={(event) => update('riderPhone', event.target.value)} placeholder="e.g. 072 123 4567" /></label></div>
          </section>

          <section className="card map-card">
            <div className="section-heading"><div><span className="eyebrow">Your route</span><h2>Set both map pins</h2></div><span className="map-legend"><i className="pickup-swatch" /> Pickup <i className="dropoff-swatch" /> Drop-off</span></div>
            <div className="segmented pin-target" aria-label="Choose the pin changed by a map tap"><button type="button" className={activePin === 'pickup' ? 'active' : ''} onClick={() => setActivePin('pickup')}>Set pickup</button><button type="button" className={activePin === 'dropoff' ? 'active' : ''} onClick={() => setActivePin('dropoff')}>Set drop-off</button></div>
            <MapPicker pickup={details.pickup} dropoff={details.dropoff} activePin={activePin} onPointChange={updatePin} />
            <p className="map-help"><Crosshair /> Tap the map to set the selected point, or drag either pin to fine-tune it.</p>
          </section>

          <section className="card form-card route-fields">
            <LocationSearch kind="pickup" value={details.pickup} searchBias={searchBias} onBiasChange={setSearchBias} onSelect={(place) => selectPlace('pickup', place)} onClear={() => clearPlace('pickup')} />
            <label><span>Pickup landmark, gate or section note <small>Optional</small></span><input value={details.pickupNote} onChange={(event) => update('pickupNote', event.target.value)} maxLength={240} placeholder="Gate colour, house number, nearby shop…" /></label>
            <LocationSearch kind="dropoff" value={details.dropoff} searchBias={searchBias} onSelect={(place) => selectPlace('dropoff', place)} onClear={() => clearPlace('dropoff')} />
            <label><span>Drop-off landmark, gate or section note <small>Optional</small></span><input value={details.dropoffNote} onChange={(event) => update('dropoffNote', event.target.value)} maxLength={240} placeholder="Building entrance, gate, or local directions…" /></label>
          </section>

          {jobType === 'PARCEL' && <section className="card form-card"><div className="section-heading"><div><span className="eyebrow">Parcel details</span><h2>Who is receiving it?</h2></div><PackageCheck /></div><div className="form-grid form-grid--two"><label><span>Receiver name</span><input required maxLength={100} value={details.receiverName} onChange={(event) => update('receiverName', event.target.value)} /></label><label><span>Receiver phone</span><input required type="tel" inputMode="numeric" value={details.receiverPhone} onChange={(event) => update('receiverPhone', event.target.value)} /></label></div><label><span>Contents, size and instructions</span><textarea required maxLength={300} rows={3} value={details.parcelNote} onChange={(event) => update('parcelNote', event.target.value)} placeholder="e.g. Small grocery bag. Please keep upright." /></label></section>}
        </div>

        <aside className="fare-card card">
          <span className="eyebrow">{jobType === 'RIDE' ? 'Trip Price' : 'Delivery Price'}</span>
          {cashPrice === null ? <div className="price-placeholder"><Banknote /><strong>Select pickup and drop-off to view cash price</strong><p>The price is calculated only from locations you explicitly choose.</p></div> : <><div className="fare-amount"><small>R</small>{cashPrice}</div><p>Fixed cash price for {distance!.toFixed(1)} km. This price locks when a driver accepts.</p></>}
          <ul className="check-list"><li><Check /> Exact cash price due on completion</li><li><Check /> No booking or card fees</li><li><Check /> Driver confirms ETA after accepting</li></ul>
          <div className="cash-notice"><Banknote /><span><strong>Cash only</strong> Pay this fixed amount directly to your independent driver.</span></div>
          <button className="button button--full" type="submit" disabled={submitting || cashPrice === null}>{submitting ? 'Checking active trips…' : cashPrice === null ? 'Select both locations' : jobType === 'RIDE' ? `Request ride · R${cashPrice}` : `Request delivery · R${cashPrice}`}</button>
        </aside>
      </form>
    </div>
  </section>
}
