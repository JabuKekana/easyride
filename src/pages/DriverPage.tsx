import { useCallback, useEffect, useState } from 'react'
import type { ChangeEvent, FormEvent } from 'react'
import { AlertCircle, Banknote, Camera, CarFront, Check, Clock3, CreditCard, LogOut, MapPin, Navigation, PackageCheck, Phone, Power, ReceiptText, RefreshCw, ShieldCheck, UserRound, WalletCards } from 'lucide-react'
import { JobChat } from '../components/JobChat'
import { RoutePreviewMap } from '../components/MapPicker'
import { api, ApiError } from '../lib/api'
import { submitPayfast } from '../lib/payfast'
import type { DashboardResponse, Job, PayfastCheckout } from '../lib/types'
import { formatDate } from '../lib/utils'

type AuthMode = 'login' | 'register' | 'forgot' | 'reset'

const money = (cents = 0) => `R${(cents / 100).toFixed(2)}`

async function compressPhoto(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Choose an image file')
  const bitmap = await createImageBitmap(file)
  const maxDimension = 900
  const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Could not process the photo')
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  const result = canvas.toDataURL('image/webp', 0.68)
  if (result.length > 230_000) return canvas.toDataURL('image/jpeg', 0.5)
  return result
}

export function DriverPage() {
  const [token, setToken] = useState(() => localStorage.getItem('easyride.driverToken'))

  function signedIn(value: string) {
    localStorage.setItem('easyride.driverToken', value)
    setToken(value)
  }

  function signedOut() {
    localStorage.removeItem('easyride.driverToken')
    setToken(null)
  }

  return token ? <DriverDashboard token={token} onSignedOut={signedOut} /> : <DriverAuth onSignedIn={signedIn} />
}

function DriverAuth({ onSignedIn }: { onSignedIn: (token: string) => void }) {
  const [mode, setMode] = useState<AuthMode>('login')
  const [photo, setPhoto] = useState('')
  const [photoName, setPhotoName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  async function pickPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return
    setError('')
    try {
      setPhoto(await compressPhoto(file))
      setPhotoName(file.name)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not process photo')
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setMessage('')
    const values = Object.fromEntries(new FormData(event.currentTarget).entries())
    try {
      if (mode === 'login') {
        const data = await api<{ token: string }>('/auth/driver/login', { method: 'POST', body: values })
        onSignedIn(data.token)
      } else if (mode === 'register') {
        if (!photo) throw new Error('Add a clear photo of the vehicle number plate')
        const data = await api<{ token: string; message: string }>('/auth/driver/register', { method: 'POST', body: { ...values, terms_accepted: values.terms_accepted === 'on', plate_photo_ref: photo } })
        onSignedIn(data.token)
      } else if (mode === 'forgot') {
        const data = await api<{ message: string }>('/auth/driver/forgot-pin', { method: 'POST', body: values })
        setMessage(data.message)
      } else {
        const data = await api<{ message: string }>('/auth/driver/reset-pin', { method: 'POST', body: values })
        setMessage(data.message)
        setMode('login')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not continue')
    } finally {
      setBusy(false)
    }
  }

  const title = mode === 'login' ? 'Welcome back, driver' : mode === 'register' ? 'Register as a driver' : mode === 'forgot' ? 'Request a PIN reset' : 'Set a new PIN'
  return <section className="page-section driver-auth-page">
    <div className="container driver-auth-layout">
      <div className="auth-aside">
        <span className="feature-icon feature-icon--large"><CarFront /></span>
        <span className="eyebrow">EasyRide driver network</span>
        <h1>Drive independently.<br />Earn locally.</h1>
        <p>Choose when you are online, accept one trip at a time, and earn from local rides and deliveries.</p>
        <ul className="check-list check-list--light"><li><Check /> Cash and online-paid jobs</li><li><Check /> Clear 90/10 trip breakdowns</li><li><Check /> Your own business name is welcome</li></ul>
      </div>
      <div className="card auth-card auth-card--wide">
        <div className="auth-heading"><span className="eyebrow">Driver portal</span><h2>{title}</h2>{mode === 'register' && <p>Registration requires admin approval before you can accept jobs.</p>}</div>
        {message && <div className="alert alert--success"><Check /><span>{message}</span></div>}
        <form onSubmit={submit}>
          {mode === 'register' && <>
            <div className="form-grid form-grid--two">
              <label><span>Full name</span><input name="full_name" required autoComplete="name" maxLength={100} /></label>
              <label><span>Business name <small>Optional</small></span><input name="business_name" maxLength={100} placeholder="e.g. Vukosi Transport" /></label>
            </div>
          </>}
          <div className={mode === 'register' ? 'form-grid form-grid--two' : ''}>
            <label><span>Mobile number</span><input name="phone" required inputMode="tel" autoComplete="tel" placeholder="e.g. 072 123 4567" /></label>
            {mode === 'register' && <label><span>Vehicle make and colour</span><input name="vehicle_make_color" required maxLength={100} placeholder="e.g. Silver Toyota Corolla" /></label>}
          </div>
          {mode === 'register' && <div className="form-grid form-grid--two">
            <label><span>Number plate</span><input name="plate_number" required maxLength={20} autoCapitalize="characters" placeholder="e.g. ABC 123 L" /></label>
            <label className="photo-field"><span>Number-plate photo</span><input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={pickPhoto} required /><span className={photo ? 'photo-picker photo-picker--ready' : 'photo-picker'}><Camera /> {photo ? `Ready: ${photoName}` : 'Take or choose photo'}</span></label>
          </div>}
          {mode === 'forgot' && <label><span>Number plate <small>Optional, helps verification</small></span><input name="plate_number" maxLength={20} autoCapitalize="characters" /></label>}
          {mode === 'reset' && <label><span>One-time reset code</span><input name="code" required autoCapitalize="characters" maxLength={12} placeholder="Code from admin" /></label>}
          {(mode === 'login' || mode === 'register') && <label><span>{mode === 'register' ? 'Choose a PIN' : 'PIN'}</span><input name="pin" required type="password" inputMode="numeric" pattern="[0-9]{4,6}" minLength={4} maxLength={6} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} placeholder="4–6 digits" /></label>}
          {mode === 'register' && <label className="checkbox-label"><input name="terms_accepted" type="checkbox" required /><span>I have read and agree to the EasyRide <a href="#/terms">Terms & Conditions</a>, including the 10% service fee and month-end settlement policy.</span></label>}
          {mode === 'reset' && <label><span>New PIN</span><input name="new_pin" required type="password" inputMode="numeric" pattern="[0-9]{4,6}" minLength={4} maxLength={6} autoComplete="new-password" placeholder="4–6 digits" /></label>}
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="button button--full" type="submit" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : mode === 'register' ? 'Submit registration' : mode === 'forgot' ? 'Send reset request' : 'Update PIN'}</button>
        </form>
        <div className="auth-switches">
          {mode !== 'login' && <button type="button" onClick={() => { setMode('login'); setError(''); setMessage('') }}>Back to sign in</button>}
          {mode === 'login' && <><button type="button" onClick={() => setMode('register')}>Register to drive</button><button type="button" onClick={() => setMode('forgot')}>Forgot PIN?</button><button type="button" onClick={() => setMode('reset')}>I have a reset code</button></>}
        </div>
      </div>
    </div>
  </section>
}

function DriverDashboard({ token, onSignedOut }: { token: string; onSignedOut: () => void }) {
  const [data, setData] = useState<DashboardResponse | null>(null)
  const [error, setError] = useState('')
  const [busyAction, setBusyAction] = useState('')
  const [eta, setEta] = useState(10)

  const load = useCallback(async () => {
    try {
      const response = await api<DashboardResponse>('/driver/dashboard', { driverToken: token })
      setData({
        ...response,
        ledger: response.ledger || [],
        requests: response.requests || [],
        history: (response.history || []).map((item) => ({
          ...item,
          payment_method: item.payment_method || 'CASH',
          processing_fee_cents: Number(item.processing_fee_cents || 0),
          platform_commission_cents: Number(item.platform_commission_cents ?? Math.round(item.estimated_fare_zar * 10)),
          driver_net_cents: Number(item.driver_net_cents ?? Math.round(item.estimated_fare_zar * 90)),
        })),
      })
      if (response.active_job?.eta_minutes) setEta(response.active_job.eta_minutes)
      setError('')
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onSignedOut()
      else setError(err instanceof Error ? err.message : 'Could not update dashboard')
    }
  }, [onSignedOut, token])

  useEffect(() => {
    const initial = window.setTimeout(() => void load(), 0)
    const timer = window.setInterval(() => void load(), 8000)
    return () => { window.clearTimeout(initial); window.clearInterval(timer) }
  }, [load])

  async function action(key: string, path: string, body: unknown) {
    setBusyAction(key)
    setError('')
    try {
      await api(path, { method: key === 'accept' ? 'POST' : 'PATCH', body, driverToken: token })
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed')
    } finally {
      setBusyAction('')
    }
  }

  async function logout() {
    await api('/auth/driver/logout', { method: 'POST', driverToken: token }).catch(() => undefined)
    onSignedOut()
  }

  async function payServiceFee() {
    setBusyAction('service-fee')
    setError('')
    try {
      const checkout = await api<PayfastCheckout>('/api/payments/payfast/service-fee', { method: 'POST', driverToken: token })
      submitPayfast(checkout)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start service-fee payment')
      setBusyAction('')
    }
  }

  if (!data) return <section className="page-section"><div className="container"><div className="loading-card card"><span className="spinner" /> Loading driver workspace…</div>{error && <p className="form-error">{error}</p>}</div></section>

  const { driver, active_job: active, requests } = data
  const locked = Boolean(driver.active_job_id)
  const verified = driver.is_verified === 1
  const suspended = driver.status === 'SUSPENDED'
  return <section className="page-section dashboard-page">
    <div className="container dashboard-container">
      <header className="dashboard-header"><div><span className="eyebrow">Driver workspace</span><h1>Hello, {driver.full_name.split(' ')[0]}</h1><p>{driver.business_name || `${driver.vehicle_make_color} · ${driver.plate_number}`}</p></div><div className="dashboard-header-actions"><button className={driver.is_online ? 'online-toggle online-toggle--on' : 'online-toggle'} type="button" onClick={() => action('online', '/driver/availability', { is_online: !driver.is_online })} disabled={!verified || suspended}><Power size={18} /><span><small>Status</small><strong>{driver.is_online ? 'Online' : 'Offline'}</strong></span></button><button className="icon-button icon-button--muted" type="button" onClick={() => void load()} aria-label="Refresh"><RefreshCw size={19} /></button><button className="icon-button icon-button--muted" type="button" onClick={logout} aria-label="Sign out"><LogOut size={19} /></button></div></header>
      {!verified && <div className="alert alert--warning"><ShieldCheck /><span><strong>Verification pending.</strong> An admin must approve your registration before you can go online or accept jobs.</span></div>}
      {suspended && <div className="alert alert--error"><AlertCircle /><span><strong>Driver account suspended.</strong> Settle the outstanding service fee to reactivate your account and accept jobs.</span></div>}
      {error && <div className="alert alert--error"><AlertCircle /><span>{error}</span></div>}

      <section className="driver-finance-grid">
        <article className="card finance-balance-card"><span className="feature-icon"><ReceiptText /></span><div><small>Service Fee Owed</small><strong>{money(driver.service_fee_owed_cents)}</strong><p>10% commission from completed cash jobs.</p></div><button className="button button--small" type="button" disabled={Number(driver.service_fee_owed_cents || 0) <= 0 || Boolean(busyAction)} onClick={payServiceFee}><CreditCard /> Pay Service Fee Now</button></article>
        <article className="card finance-balance-card"><span className="feature-icon"><WalletCards /></span><div><small>Online Payout Owed to You</small><strong>{money(driver.payout_owed_cents)}</strong><p>90% net earnings from completed online-paid jobs.</p></div></article>
      </section>

      {active && <div className="active-workspace">
        <section className="card active-job-card">
          <div className="section-heading"><div><span className="eyebrow">Active job · {active.reference}</span><h2>{active.job_type === 'RIDE' ? <><UserRound /> Ride for {active.rider_name}</> : <><PackageCheck /> Parcel from {active.rider_name}</>}</h2></div><span className={`status-badge status-${active.status.toLowerCase()}`}>{active.status}</span></div>
          <RoutePreviewMap pickup={{ lat: active.pickup_lat, lng: active.pickup_lng }} dropoff={{ lat: active.dropoff_lat, lng: active.dropoff_lng }} />
          <div className="driver-route"><div><span className="route-input-icon route-input-icon--pickup"><MapPin /></span><span><small>Pickup place</small><strong>{active.pickup_place_name || 'Pinned pickup'}</strong>{active.pickup_note && <em>Instructions / notes: {active.pickup_note}</em>}</span><a href={`https://www.google.com/maps/dir/?api=1&destination=${active.pickup_lat},${active.pickup_lng}`} target="_blank" rel="noreferrer"><Navigation /> Navigate</a></div><div><span className="route-input-icon route-input-icon--dropoff"><MapPin /></span><span><small>Drop-off place</small><strong>{active.dropoff_place_name || 'Pinned drop-off'}</strong>{active.dropoff_note && <em>Instructions / notes: {active.dropoff_note}</em>}</span><a href={`https://www.google.com/maps/dir/?api=1&destination=${active.dropoff_lat},${active.dropoff_lng}`} target="_blank" rel="noreferrer"><Navigation /> Navigate</a></div></div>
          {active.distance_km && <p className="driver-distance"><Navigation /> Route distance: <strong>{active.distance_km} km</strong></p>}
          {active.parcel_note && <div className="cash-notice"><PackageCheck /><span><strong>Parcel</strong> {active.parcel_note}</span></div>}
          <div className="contact-actions"><a className="button button--secondary" href={`tel:${active.rider_phone}`}><Phone size={18} /> Call customer</a></div>
        </section>
        <section className="card milestone-card">
          <span className="eyebrow">Driver controls</span><h2>ETA & milestones</h2>
          <label><span>Minutes to pickup</span><div className="eta-input"><button type="button" onClick={() => setEta(Math.max(1, eta - 5))}>−5</button><input value={eta} onChange={(event) => setEta(Number(event.target.value))} type="number" min="1" max="180" /><button type="button" onClick={() => setEta(Math.min(180, eta + 5))}>+5</button><button type="button" onClick={() => setEta(Math.min(180, eta + 10))}>+10</button></div></label>
          <button className="button button--secondary button--full" type="button" onClick={() => action('eta', `/driver/jobs/${active.id}/eta`, { eta_minutes: eta })} disabled={Boolean(busyAction)}><Clock3 /> Update ETA</button>
          {active.status === 'ACCEPTED' && <button className="button button--full" type="button" onClick={() => action('status', `/driver/jobs/${active.id}/status`, { status: 'ARRIVED' })} disabled={Boolean(busyAction)}><MapPin /> Mark arrived</button>}
          {['ACCEPTED', 'ARRIVED'].includes(active.status) && <button className="button button--dark button--full" type="button" onClick={() => action('status', `/driver/jobs/${active.id}/status`, { status: 'COMPLETED' })} disabled={Boolean(busyAction)}><Check /> Complete job</button>}
          <div className="cash-notice">{active.payment_method === 'CASH' ? <Banknote /> : <CreditCard />}<span>{active.payment_method === 'CASH' ? <><strong>Collect the fixed R{active.estimated_fare_zar} cash price</strong> directly from the customer.</> : <><strong>Paid online ✓</strong> Your {money(active.driver_net_cents)} net earning is added to payout owed after completion.</>}</span></div>
        </section>
        <div className="active-chat"><JobChat jobId={active.id} driverToken={token} open quickReplies={["On my way", "I'm outside", 'At the gate']} /></div>
      </div>}

      <section className="dashboard-section">
        <div className="section-heading"><div><span className="eyebrow">Local ride requests</span><h2>Incoming jobs</h2><p>{locked ? 'You can review requests, but must complete your active job before accepting another.' : driver.is_online ? 'Choose a suitable request below.' : 'Go online when you are ready to accept a job.'}</p></div><span className="count-badge">{requests.length}</span></div>
        {requests.length === 0 ? <div className="card empty-state"><CarFront /><h3>No open requests</h3><p>New ride and parcel requests will appear here automatically.</p></div> : <div className="request-grid">{requests.map((job) => <RequestCard key={job.id} job={job} disabled={!verified || suspended || !driver.is_online || locked || Boolean(busyAction)} reason={!verified ? 'Waiting for verification' : suspended ? 'Settle service fees to accept' : !driver.is_online ? 'Go online to accept' : locked ? 'Complete active job first' : ''} onAccept={() => action('accept', `/driver/jobs/${job.id}/accept`, {})} />)}</div>}
      </section>

      <section className="dashboard-section"><div className="section-heading"><div><span className="eyebrow">Rolling history</span><h2>Last 5 completed jobs</h2></div></div><div className="history-list">{data.history.length === 0 ? <p className="empty-copy">Your completed jobs will appear here.</p> : data.history.map((item) => <article className="history-row finance-history-row" key={item.id}><span className="feature-icon"><Check /></span><div><strong>{item.reference} · {item.job_type} · {item.payment_method}</strong><small>{formatDate(item.completed_at)}</small><small>Trip R{item.estimated_fare_zar.toFixed(2)} · Service fee {money(item.platform_commission_cents)} · Your net {money(item.driver_net_cents)}</small></div><strong>{money(item.driver_net_cents)}</strong>{item.is_flagged === 1 && <span className="status-badge status-badge--amber">Flagged</span>}</article>)}</div></section>
      <section className="dashboard-section"><div className="section-heading"><div><span className="eyebrow">Account ledger</span><h2>Transactions & settlements</h2></div></div><div className="table-wrap card"><table><thead><tr><th>Date</th><th>Reference</th><th>Entry</th><th>Trip fare</th><th>Service fee</th><th>Your net</th></tr></thead><tbody>{(data.ledger || []).map((entry) => <tr key={entry.id}><td>{formatDate(entry.created_at)}</td><td>{entry.reference}</td><td>{entry.entry_type.replaceAll('_', ' ')}</td><td>{money(entry.trip_amount_cents)}</td><td>{money(entry.service_fee_cents)}</td><td>{money(entry.driver_net_cents)}</td></tr>)}</tbody></table>{(data.ledger || []).length === 0 && <p className="empty-copy">Ledger entries appear after completed jobs or settlements.</p>}</div></section>
    </div>
  </section>
}

function RequestCard({ job, disabled, reason, onAccept }: { job: Job; disabled: boolean; reason: string; onAccept: () => void }) {
  return <article className="card request-card">
    <div className="request-card-top"><span className="feature-icon">{job.job_type === 'RIDE' ? <UserRound /> : <PackageCheck />}</span><div><span className="eyebrow">{job.job_type} · {job.reference}</span><h3>{job.pickup_place_name || 'Pinned pickup'}</h3><small>{job.payment_method === 'ONLINE' ? 'Paid online ✓' : 'Cash payment'}</small></div><strong className="fare-chip">R{job.estimated_fare_zar}</strong></div>
    <div className="mini-route"><div><i className="pickup-swatch" /><span><small>Pickup</small><strong>{job.pickup_place_name || 'View pin in Maps'}</strong>{job.pickup_note && <em>{job.pickup_note}</em>}</span></div><div><i className="dropoff-swatch" /><span><small>Drop-off</small><strong>{job.dropoff_place_name || 'View pin in Maps'}</strong>{job.dropoff_note && <em>{job.dropoff_note}</em>}</span></div></div>
    <p className="request-time"><Clock3 /> Requested {formatDate(job.created_at)}</p>
    <button className="button button--full" type="button" disabled={disabled} onClick={onAccept}>{reason || 'Accept job'}</button>
  </article>
}
