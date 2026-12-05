import { useEffect, useState } from 'react'
import { Banknote, CarFront, Clock3, MapPin, MessageCircle, PackageCheck, Search, ShieldCheck } from 'lucide-react'
import { api } from '../lib/api'
import { useRideMode } from '../lib/RideModeContext'

interface Availability { online: number; available: number; busy: number }

export function HomePage() {
  const [availability, setAvailability] = useState<Availability | null>(null)
  const { jobType, selectJobType } = useRideMode()

  useEffect(() => {
    api<Availability>('/availability').then(setAvailability).catch(() => setAvailability(null))
  }, [])

  return <>
    <section className="hero-section">
      <div className="container hero-grid">
        <div className="hero-copy">
          <div className="location-pill"><MapPin size={16} /> Local rides for nearby communities</div>
          <h1>Your local ride,<br /><span>without the wait.</span></h1>
          <p className="hero-lead">Book a trusted local driver or send a parcel in a few taps. Select both locations to see the fixed cash price and stay connected in the app.</p>
          <div className="segmented home-mode-toggle" aria-label="Choose ride or parcel">
            <button type="button" className={jobType === 'RIDE' ? 'active' : ''} onClick={() => selectJobType('RIDE')}><CarFront size={18} /> Ride</button>
            <button type="button" className={jobType === 'PARCEL' ? 'active' : ''} onClick={() => selectJobType('PARCEL')}><PackageCheck size={18} /> Parcel</button>
          </div>
          <div className="hero-actions">
            <a className="button" href={`#/book?type=${jobType}`} onClick={() => selectJobType(jobType)}>{jobType === 'RIDE' ? <><CarFront size={20} /> Book a ride</> : <><PackageCheck size={20} /> Send a parcel</>}</a>
          </div>
          <a className="active-trip-card" href="#/track"><span className="feature-icon"><Search /></span><span><strong>Check Active Trip</strong><small>Find your ride or parcel by phone number</small></span><b>Track</b></a>
          <div className="availability" aria-live="polite">
            <span className={availability?.online ? 'availability-dot availability-dot--online' : 'availability-dot'} />
            {!availability ? 'Checking driver availability…' : availability.online === 0 ? 'No drivers online right now' : availability.available > 0 ? `${availability.available} driver${availability.available === 1 ? '' : 's'} available now` : `${availability.busy} driver${availability.busy === 1 ? '' : 's'} online, currently on a trip`}
          </div>
        </div>
        <div className="dispatch-card" aria-label="How booking works">
          <div className="dispatch-top"><div><span className="eyebrow">EasyRide dispatch</span><h2>Ready when your community moves</h2></div><span className="status-badge status-badge--green">Local Rides</span></div>
          <div className="route-preview">
            <div className="route-line" />
            <div className="route-stop"><span className="route-dot route-dot--pickup" /><div><small>Pickup</small><strong>Your location</strong></div></div>
            <div className="route-stop"><span className="route-dot route-dot--dropoff" /><div><small>Drop-off</small><strong>Your chosen local destination</strong></div></div>
          </div>
          <div className="dispatch-meta"><div><Clock3 /><span><small>Driver ETA</small><strong>Set by driver</strong></span></div><div><Banknote /><span><small>Payment</small><strong>Cash direct</strong></span></div></div>
          <a href="#/track" className="text-link">Already booked? Track your trip</a>
        </div>
      </div>
    </section>

    <section className="section">
      <div className="container">
        <div className="section-intro"><span className="eyebrow">Simple by design</span><h2>From request to arrival</h2><p>No account wall for riders. No card details. Just the information your driver needs.</p></div>
        <div className="feature-grid">
          <article className="feature-card"><span className="feature-icon"><MapPin /></span><h3>Pin both stops</h3><p>We find your pickup automatically. Drag either map pin and add a landmark or section note.</p></article>
          <article className="feature-card"><span className="feature-icon"><Banknote /></span><h3>See the fixed cash price</h3><p>The exact distance-based price appears after both locations are selected. Pay your driver directly.</p></article>
          <article className="feature-card"><span className="feature-icon"><MessageCircle /></span><h3>Stay in touch</h3><p>See milestones and driver ETA, then use in-app chat or call from one screen.</p></article>
          <article className="feature-card"><span className="feature-icon"><ShieldCheck /></span><h3>Verified vehicles</h3><p>Drivers submit their identity, vehicle, plate details, and photo for admin approval.</p></article>
        </div>
      </div>
    </section>

    <section className="section section--tint">
      <div className="container split-cta">
        <div><span className="eyebrow">Independent local drivers</span><h2>Turn local trips into your business.</h2><p>Register your vehicle, go online when it suits you, and accept one job at a time. You keep the cash you earn.</p></div>
        <a className="button button--dark" href="#/driver">Open driver portal <CarFront size={19} /></a>
      </div>
    </section>
  </>
}
