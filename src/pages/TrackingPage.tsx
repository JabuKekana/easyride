import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Banknote, CarFront, Check, Clock3, Info, MapPinned, MessageCircle, Navigation, PackageCheck, Phone, Search, UserRound } from 'lucide-react'
import { JobChat } from '../components/JobChat'
import { api } from '../lib/api'
import type { Job, TripSession } from '../lib/types'
import { formatDate, readTripSession, saInternational } from '../lib/utils'

const steps = ['REQUESTED', 'ACCEPTED', 'ARRIVED', 'COMPLETED'] as const

export function TrackingPage() {
  const [trip, setTrip] = useState<TripSession | null>(() => readTripSession())
  const [job, setJob] = useState<Job | null>(null)
  const [loading, setLoading] = useState(Boolean(trip))
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    if (!trip) return
    try {
      const data = await api<{ job: Job }>(`/jobs/${trip.id}`, { jobToken: trip.token })
      setJob(data.job)
      setError('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update this trip')
    } finally {
      setLoading(false)
    }
  }, [trip])

  useEffect(() => {
    if (!trip) return
    const initial = window.setTimeout(() => void load(), 0)
    const timer = window.setInterval(() => void load(), 8000)
    return () => { window.clearTimeout(initial); window.clearInterval(timer) }
  }, [load, trip])

  async function lookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setLoading(true)
    setError('')
    const values = Object.fromEntries(new FormData(event.currentTarget).entries())
    try {
      const data = await api<{ job: Job; access_token: string }>('/jobs/lookup', { method: 'POST', body: values })
      const session: TripSession = { id: data.job.id, token: data.access_token, reference: data.job.reference, phone: String(values.phone) }
      localStorage.setItem('easyride.trip', JSON.stringify(session))
      setTrip(session)
      setJob(data.job)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Trip not found')
    } finally {
      setLoading(false)
    }
  }

  function clearTrip() {
    localStorage.removeItem('easyride.trip')
    setTrip(null)
    setJob(null)
    setError('')
  }

  if (!trip) return <section className="page-section lookup-page">
    <div className="container compact-container">
      <div className="page-heading"><span className="eyebrow">Find your booking</span><h1>Track a trip or parcel</h1><p>Use the same mobile number you booked with and your EasyRide reference.</p></div>
      <form className="card auth-card" onSubmit={lookup}>
        <label><span>Mobile number</span><input name="phone" required inputMode="tel" autoComplete="tel" placeholder="e.g. 072 123 4567" /></label>
        <label><span>Trip reference</span><input name="reference" required autoCapitalize="characters" placeholder="e.g. ER12AB345" /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="button button--full" type="submit" disabled={loading}><Search size={19} /> {loading ? 'Looking…' : 'Find my trip'}</button>
        <p className="fine-print">Your reference was shown after booking. It is also saved on this device unless browser data was cleared.</p>
      </form>
    </div>
  </section>

  if (loading && !job) return <section className="page-section"><div className="container"><div className="loading-card card"><span className="spinner" /> Updating your trip…</div></div></section>

  if (!job) return <section className="page-section"><div className="container compact-container"><div className="alert alert--error"><Info /><span>{error || 'Trip unavailable'}</span></div><button className="button" onClick={clearTrip}>Look up another trip</button></div></section>

  const currentIndex = steps.indexOf(job.status as typeof steps[number])
  const active = !['COMPLETED', 'CANCELLED'].includes(job.status)
  const waPhone = job.driver_phone ? saInternational(job.driver_phone) : ''
  const mapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${job.pickup_lat},${job.pickup_lng}`

  return <section className="page-section tracking-page">
    <div className="container tracking-container">
      <div className="tracking-header">
        <div><span className="eyebrow">{job.job_type === 'RIDE' ? 'Your ride' : 'Your parcel delivery'}</span><h1>{job.status === 'REQUESTED' ? 'Finding a local driver' : job.status === 'ACCEPTED' ? 'Your driver is on the way' : job.status === 'ARRIVED' ? 'Your driver has arrived' : job.status === 'COMPLETED' ? 'Trip complete' : 'Trip cancelled'}</h1><p>Reference <strong>{job.reference}</strong> · Last checked just now</p></div>
        <div className="tracking-actions"><span className={`status-badge status-${job.status.toLowerCase()}`}>{job.status.replace('_', ' ')}</span><button className="text-button" type="button" onClick={clearTrip}>Track another</button></div>
      </div>
      {error && <div className="alert alert--warning"><Info /><span>{error}. We’ll keep trying.</span></div>}

      <div className="tracking-grid">
        <div className="tracking-main">
          <section className="card progress-card">
            <div className="progress-track" aria-label={`Trip status: ${job.status}`}>{steps.map((step, index) => <div className={index <= currentIndex ? 'progress-step progress-step--done' : 'progress-step'} key={step}><span>{index < currentIndex || job.status === 'COMPLETED' ? <Check size={16} /> : index + 1}</span><div><strong>{step === 'REQUESTED' ? 'Requested' : step === 'ACCEPTED' ? 'Driver assigned' : step === 'ARRIVED' ? 'Driver arrived' : 'Completed'}</strong><small>{step === 'REQUESTED' ? formatDate(job.created_at) : step === 'ACCEPTED' && job.accepted_at ? formatDate(job.accepted_at) : step === 'ARRIVED' && job.arrived_at ? formatDate(job.arrived_at) : step === 'COMPLETED' && job.completed_at ? formatDate(job.completed_at) : 'Waiting'}</small></div></div>)}</div>
          </section>

          {job.driver_name ? <section className="card driver-card">
            <div className="driver-profile"><span className="avatar"><UserRound /></span><div><span className="eyebrow">Your independent driver</span><h2>{job.driver_business_name || job.driver_name}</h2>{job.driver_business_name && <p>{job.driver_name}</p>}</div>{job.eta_minutes && <div className="eta"><Clock3 /><span><strong>{job.eta_minutes} min</strong><small>Driver ETA</small></span></div>}</div>
            <div className="vehicle-strip"><CarFront /><span><small>Vehicle</small><strong>{job.vehicle_make_color}</strong></span><span><small>Number plate</small><strong className="plate">{job.plate_number}</strong></span></div>
            <div className="contact-actions">
              <a className="button button--secondary" href={`tel:${job.driver_phone}`}><Phone size={18} /> Call</a>
              <a className="button button--secondary" href={`https://wa.me/${waPhone}?text=${encodeURIComponent(`Hi, this is about EasyRide trip ${job.reference}.`)}`} target="_blank" rel="noreferrer"><MessageCircle size={18} /> WhatsApp</a>
              <a className="button button--secondary" href={mapsUrl} target="_blank" rel="noreferrer"><Navigation size={18} /> Navigate</a>
            </div>
          </section> : <section className="card waiting-card"><span className="pulse-icon"><CarFront /></span><div><h2>Request shared with verified drivers</h2><p>Keep this page open. As soon as a driver accepts, their vehicle details and ETA will appear here.</p></div></section>}

          <JobChat jobId={job.id} jobToken={trip.token} open={active} />
        </div>

        <aside className="trip-summary card">
          <div className="section-heading"><div><span className="eyebrow">Trip summary</span><h2>{job.job_type === 'RIDE' ? <><CarFront size={20} /> Ride</> : <><PackageCheck size={20} /> Parcel</>}</h2></div><span className="status-badge">CASH</span></div>
          <div className="summary-route"><div><i className="pickup-swatch" /><span><small>Pickup</small><strong>{job.pickup_note || `${job.pickup_lat.toFixed(4)}, ${job.pickup_lng.toFixed(4)}`}</strong></span></div><div><i className="dropoff-swatch" /><span><small>Drop-off</small><strong>{job.dropoff_note || `${job.dropoff_lat.toFixed(4)}, ${job.dropoff_lng.toFixed(4)}`}</strong></span></div></div>
          {job.parcel_note && <div className="summary-detail"><PackageCheck /><span><small>Parcel instructions</small><strong>{job.parcel_note}</strong></span></div>}
          <div className="summary-detail"><Banknote /><span><small>Estimated cash fare</small><strong>R{job.estimated_fare_zar}</strong></span></div>
          <a className="button button--secondary button--full" href={mapsUrl} target="_blank" rel="noreferrer"><MapPinned size={18} /> Open pickup map</a>
          <p className="fine-print">The fare is an estimate. Pay your driver directly in cash after the trip.</p>
        </aside>
      </div>
    </div>
  </section>
}
