import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Banknote, CarFront, Check, Clock3, CreditCard, Info, MapPinned, Navigation, PackageCheck, Phone, Search, UserRound, XCircle } from 'lucide-react'
import { ComplaintForm } from '../components/ComplaintForm'
import { ConfirmModal } from '../components/ConfirmModal'
import { JobChat } from '../components/JobChat'
import { api } from '../lib/api'
import type { Job, TripSession } from '../lib/types'
import { formatDate, normalizePhone, readTripSession } from '../lib/utils'

const steps = ['REQUESTED', 'ACCEPTED', 'ARRIVED', 'COMPLETED'] as const

export function TrackingPage() {
  const [trip, setTrip] = useState<TripSession | null>(() => readTripSession())
  const [job, setJob] = useState<Job | null>(null)
  const [loading, setLoading] = useState(Boolean(trip))
  const [cancelling, setCancelling] = useState(false)
  const [pendingCancel, setPendingCancel] = useState<{ edit: boolean } | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    if (!trip) return
    try { const data = await api<{ job: Job }>(`/jobs/${trip.id}`, { jobToken: trip.token }); setJob(data.job); setError('') }
    catch (err) { setError(err instanceof Error ? err.message : 'Could not update this trip') }
    finally { setLoading(false) }
  }, [trip])

  useEffect(() => {
    if (!trip) return
    const initial = window.setTimeout(() => void load(), 0)
    const timer = window.setInterval(() => void load(), 8000)
    return () => { window.clearTimeout(initial); window.clearInterval(timer) }
  }, [load, trip])

  async function lookup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setLoading(true); setError('')
    const values = Object.fromEntries(new FormData(event.currentTarget).entries())
    const phone = normalizePhone(String(values.phone || ''))
    const reference = String(values.reference || '').trim()
    try {
      const data = await api<{ job: Job; access_token: string }>(reference ? '/jobs/lookup' : '/jobs/active', { method: 'POST', body: { phone, reference } })
      const session: TripSession = { id: data.job.id, token: data.access_token, reference: data.job.reference, phone }
      localStorage.setItem('easyride.trip', JSON.stringify(session)); setTrip(session); setJob(data.job)
    } catch (err) { setError(err instanceof Error ? err.message : 'Trip not found') }
    finally { setLoading(false) }
  }

  function clearTrip() { localStorage.removeItem('easyride.trip'); setTrip(null); setJob(null); setError('') }

  async function confirmCancellation() {
    if (!trip || !job || !pendingCancel) return
    const { edit } = pendingCancel
    setCancelling(true); setError('')
    try {
      await api(`/jobs/${job.id}/cancel`, { method: 'POST', jobToken: trip.token })
      localStorage.removeItem('easyride.trip')
      setPendingCancel(null)
      if (edit) window.location.hash = `#/book?type=${job.job_type}`
      else { setTrip(null); setJob(null) }
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not cancel this trip') }
    finally { setCancelling(false) }
  }

  if (!trip) return <section className="page-section lookup-page"><div className="container compact-container"><div className="page-heading"><span className="eyebrow">Check active trip</span><h1>Find your ride or parcel</h1><p>Enter your phone number to open any active request. Add the numeric trip code to find a specific recent trip.</p></div><form className="card auth-card" onSubmit={lookup}><label><span>Mobile number</span><input name="phone" required type="tel" inputMode="numeric" autoComplete="tel" placeholder="e.g. 072 123 4567" /></label><label><span>Numeric trip code <small>Optional</small></span><input name="reference" inputMode="numeric" maxLength={20} placeholder="e.g. 12345678" /></label>{error && <p className="form-error" role="alert">{error}</p>}<button className="button button--full" type="submit" disabled={loading}><Search /> {loading ? 'Checking…' : 'Check Active Trip'}</button><p className="fine-print">Your active trip saved on this device is restored automatically.</p></form></div></section>
  if (loading && !job) return <section className="page-section"><div className="container"><div className="loading-card card"><span className="spinner" /> Updating your trip…</div></div></section>
  if (!job) return <section className="page-section"><div className="container compact-container"><div className="alert alert--error"><Info /><span>{error || 'Trip unavailable'}</span></div><button className="button" onClick={clearTrip}>Check another trip</button></div></section>

  const currentIndex = steps.indexOf(job.status as typeof steps[number])
  const active = !['COMPLETED', 'CANCELLED'].includes(job.status)
  const paymentPending = job.payment_method === 'ONLINE' && job.payment_status === 'PENDING_PAYMENT'
  const processingFee = (job.processing_fee_cents || 0) / 100
  const totalCharged = job.estimated_fare_zar + processingFee
  const mapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${job.pickup_lat},${job.pickup_lng}`

  return <section className="page-section tracking-page"><div className="container tracking-container">
    <div className="tracking-header"><div><span className="eyebrow">{job.job_type === 'RIDE' ? 'Your ride' : 'Your parcel delivery'}</span><h1>{paymentPending ? 'Confirming online payment' : job.status === 'REQUESTED' ? 'Finding a local driver' : job.status === 'ACCEPTED' ? 'Your driver is on the way' : job.status === 'ARRIVED' ? 'Your driver has arrived' : job.status === 'COMPLETED' ? 'Trip complete' : 'Trip cancelled'}</h1><p>Trip code <strong>{job.reference}</strong> · {job.payment_method === 'CASH' ? 'Fixed cash price' : 'Online total'} <strong>R{(job.payment_method === 'CASH' ? job.estimated_fare_zar : totalCharged).toFixed(2)}</strong></p></div><div className="tracking-actions"><span className={`status-badge status-${job.status.toLowerCase()}`}>{paymentPending ? 'PAYMENT PENDING' : job.status}</span><button className="text-button" onClick={clearTrip}>Check another</button></div></div>
    {error && <div className="alert alert--warning"><Info /><span>{error}</span></div>}
    <div className="tracking-grid"><div className="tracking-main">
      <section className="card progress-card"><div className="progress-track" aria-label={`Trip status: ${job.status}`}>{steps.map((step, index) => <div className={index <= currentIndex ? 'progress-step progress-step--done' : 'progress-step'} key={step}><span>{index < currentIndex || job.status === 'COMPLETED' ? <Check /> : index + 1}</span><div><strong>{step === 'REQUESTED' ? 'Requested' : step === 'ACCEPTED' ? 'Driver assigned' : step === 'ARRIVED' ? 'Driver arrived' : 'Completed'}</strong><small>{step === 'REQUESTED' ? formatDate(job.created_at) : step === 'ACCEPTED' && job.accepted_at ? formatDate(job.accepted_at) : step === 'ARRIVED' && job.arrived_at ? formatDate(job.arrived_at) : step === 'COMPLETED' && job.completed_at ? formatDate(job.completed_at) : 'Waiting'}</small></div></div>)}</div></section>

      {job.driver_name ? <section className="card driver-card"><div className="driver-profile"><span className="avatar"><UserRound /></span><div><span className="eyebrow">Your independent driver</span><h2>{job.driver_business_name || job.driver_name}</h2>{job.driver_business_name && <p>{job.driver_name}</p>}</div>{job.eta_minutes && <div className="eta"><Clock3 /><span><strong>{job.eta_minutes} min</strong><small>Driver ETA</small></span></div>}</div><div className="vehicle-strip"><CarFront /><span><small>Vehicle</small><strong>{job.vehicle_make_color}</strong></span><span><small>Number plate</small><strong className="plate">{job.plate_number}</strong></span></div><div className="contact-actions"><a className="button button--secondary" href={`tel:${job.driver_phone}`}><Phone /> Call</a><a className="button button--secondary" href={mapsUrl} target="_blank" rel="noreferrer"><Navigation /> Navigate</a></div></section> : <section className="card waiting-card"><span className="pulse-icon">{paymentPending ? <CreditCard /> : <CarFront />}</span><div><h2>{paymentPending ? 'Waiting for Payfast confirmation' : 'Request shared with verified drivers'}</h2><p>{paymentPending ? 'Your request becomes visible to drivers only after secure payment is confirmed.' : 'Keep this page open. Driver details and ETA appear as soon as one accepts.'}</p></div></section>}

      <JobChat jobId={job.id} jobToken={trip.token} open={active} quickReplies={['I am at the pickup point', 'Coming outside', 'Please call me']} />

      {(job.status === 'REQUESTED' || job.status === 'ACCEPTED') && <section className="card cancellation-card"><div><h2>Need to cancel?</h2><p>{job.status === 'ACCEPTED' ? 'Your driver is already on the way. You can still cancel before they arrive.' : 'Cancel the open request, or cancel and restore your booking details to correct an address.'}</p></div><div>{job.status === 'REQUESTED' && <button className="button button--secondary" disabled={cancelling} onClick={() => setPendingCancel({ edit: true })}>Cancel & Edit Trip</button>}<button className="button button--danger" disabled={cancelling} onClick={() => setPendingCancel({ edit: false })}><XCircle /> {job.status === 'ACCEPTED' ? `Cancel ${job.job_type === 'RIDE' ? 'Ride' : 'Delivery'}` : 'Cancel Request'}</button></div></section>}
      <div className="trip-help-row"><ComplaintForm compact defaultPhone={trip.phone} tripReference={job.reference} /></div>
    </div>

    <aside className="trip-summary card"><div className="section-heading"><div><span className="eyebrow">Trip summary</span><h2>{job.job_type === 'RIDE' ? <><CarFront /> Ride</> : <><PackageCheck /> Parcel</>}</h2></div><span className="status-badge">{job.payment_method}</span></div><div className="summary-route"><div><i className="pickup-swatch" /><span><small>Pickup</small><strong>{job.pickup_place_name || 'Pinned pickup'}</strong>{job.pickup_note && <em>{job.pickup_note}</em>}</span></div><div><i className="dropoff-swatch" /><span><small>Drop-off</small><strong>{job.dropoff_place_name || 'Pinned drop-off'}</strong>{job.dropoff_note && <em>{job.dropoff_note}</em>}</span></div></div>{job.distance_km && <div className="summary-detail"><MapPinned /><span><small>Trip distance</small><strong>{job.distance_km} km</strong></span></div>}{job.parcel_note && <div className="summary-detail"><PackageCheck /><span><small>Parcel instructions</small><strong>{job.parcel_note}</strong></span></div>}<div className="summary-detail">{job.payment_method === 'CASH' ? <Banknote /> : <CreditCard />}<span><small>Base fare</small><strong>R{job.estimated_fare_zar.toFixed(2)}</strong></span></div>{job.payment_method === 'ONLINE' && <><div className="summary-detail"><CreditCard /><span><small>Online processing fee</small><strong>R{processingFee.toFixed(2)}</strong></span></div><div className="summary-detail"><Check /><span><small>Total charged</small><strong>R{totalCharged.toFixed(2)} · {job.payment_status}</strong></span></div></>}<a className="button button--secondary button--full" href={mapsUrl} target="_blank" rel="noreferrer"><MapPinned /> Open pickup map</a><p className="fine-print">Pickup, drop-off and base fare are locked after driver acceptance.</p></aside>
    </div>
    <ConfirmModal
      open={Boolean(pendingCancel)}
      title={pendingCancel?.edit ? 'Cancel and edit this request?' : `Cancel this ${job.job_type === 'RIDE' ? 'ride' : 'delivery'}?`}
      message={job.status === 'ACCEPTED' ? 'Your driver is already on the way. Cancelling will release the driver from this trip.' : pendingCancel?.edit ? 'This request will be cancelled and your booking details will be restored so you can make changes.' : 'This open request will be cancelled. You can create a new request at any time.'}
      confirmLabel={pendingCancel?.edit ? 'Cancel & edit' : 'Yes, cancel request'}
      busy={cancelling}
      danger
      onClose={() => setPendingCancel(null)}
      onConfirm={() => void confirmCancellation()}
    />
  </div></section>
}
