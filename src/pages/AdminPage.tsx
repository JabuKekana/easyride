import { useCallback, useEffect, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { AlertTriangle, Ban, Banknote, CarFront, Check, Clipboard, CreditCard, Database, Flag, KeyRound, LogOut, MessageSquareWarning, PackageCheck, ReceiptText, RefreshCw, ShieldCheck, Trash2, UserCheck, Users, WalletCards } from 'lucide-react'
import { api, ApiError } from '../lib/api'
import { formatDate } from '../lib/utils'

interface AdminDriver {
  id: string; full_name: string; business_name?: string | null; phone: string; vehicle_make_color: string; plate_number: string
  plate_photo_ref: string; is_verified: number; is_online: number; active_job_id?: string | null; created_at: string
  status: 'ACTIVE' | 'SUSPENDED'; service_fee_owed_cents: number; payout_owed_cents: number; oldest_unpaid_fee_at?: string | null
  terms_accepted_at?: string | null; terms_version?: string | null
}
interface ResetRequest {
  id: string; phone: string; plate_number?: string | null; status: string; expires_at: string; created_at: string
  full_name: string; vehicle_make_color: string; registered_plate: string
}
interface AdminJob {
  id: string; reference: string; job_type: string; status: string; rider_name: string; rider_phone: string
  estimated_fare_zar: number; payment_method: 'CASH' | 'ONLINE'; payment_status: string; processing_fee_cents: number
  platform_commission_cents: number; driver_net_cents: number; pf_payment_id?: string | null
  is_flagged: number; created_at: string; completed_at?: string | null; driver_name?: string | null
}
interface AdminLedger { id: string; driver_id: string; job_id?: string | null; entry_type: string; trip_amount_cents: number; service_fee_cents: number; driver_net_cents: number; reference: string; created_at: string; driver_name: string }
interface AdminData {
  stats: { drivers: number; verified_drivers: number | null; active_jobs: number; completed_jobs: number; open_complaints: number }
  financials: { service_fees_owed_cents: number; payouts_owed_cents: number; completed_base_fare_cents: number; completed_total_charged_cents: number; commission_earned_cents: number; processing_fees_earned_cents: number; platform_revenue_cents: number; driver_net_earned_cents: number; online_collected_cents: number }
  drivers: AdminDriver[]; reset_requests: ResetRequest[]; jobs: AdminJob[]; complaints: AdminComplaint[]; ledger: AdminLedger[]
}
interface AdminComplaint {
  id: string; phone: string; trip_reference?: string | null; description: string; status: 'OPEN' | 'RESOLVED'; created_at: string; resolved_at?: string | null
  job_id?: string | null; job_type?: string | null; job_status?: string | null; driver_name?: string | null; driver_plate?: string | null
}
type AdminTab = 'overview' | 'drivers' | 'financials' | 'resets' | 'jobs' | 'complaints'

const money = (cents = 0) => `R${(cents / 100).toFixed(2)}`

export function AdminPage() {
  const [key, setKey] = useState(() => sessionStorage.getItem('easyride.adminKey'))
  return key ? <AdminDashboard adminKey={key} onSignOut={() => { sessionStorage.removeItem('easyride.adminKey'); setKey(null) }} /> : <AdminSignIn onSignIn={(value) => { sessionStorage.setItem('easyride.adminKey', value); setKey(value) }} />
}

function AdminSignIn({ onSignIn }: { onSignIn: (key: string) => void }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    const value = String(new FormData(event.currentTarget).get('admin_key') || '')
    try {
      await api('/admin/dashboard', { adminKey: value })
      onSignIn(value)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed')
    } finally {
      setBusy(false)
    }
  }
  return <section className="page-section admin-signin-page"><div className="container compact-container"><div className="page-heading"><span className="feature-icon feature-icon--large"><ShieldCheck /></span><span className="eyebrow">Restricted area</span><h1>EasyRide admin</h1><p>Enter the Worker admin key to review drivers, jobs, and PIN resets.</p></div><form className="card auth-card" onSubmit={submit}><label><span>Admin key</span><input name="admin_key" type="password" required autoComplete="current-password" /></label>{error && <p className="form-error" role="alert">{error}</p>}<button className="button button--dark button--full" disabled={busy}><KeyRound /> {busy ? 'Checking…' : 'Open dashboard'}</button><p className="fine-print">The key is sent securely to the API and kept only for this browser tab. It is never bundled into the app.</p></form></div></section>
}

function AdminDashboard({ adminKey, onSignOut }: { adminKey: string; onSignOut: () => void }) {
  const [data, setData] = useState<AdminData | null>(null)
  const [tab, setTab] = useState<AdminTab>('overview')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [issuedCode, setIssuedCode] = useState<{ name: string; phone: string; code: string } | null>(null)

  const load = useCallback(async () => {
    try {
      const response = await api<AdminData>('/admin/dashboard', { adminKey })
      const drivers = (response.drivers || []).map((driver) => ({
        ...driver,
        status: driver.status || 'ACTIVE' as const,
        service_fee_owed_cents: Number(driver.service_fee_owed_cents || 0),
        payout_owed_cents: Number(driver.payout_owed_cents || 0),
      }))
      const jobs = (response.jobs || []).map((job) => ({
        ...job,
        payment_method: job.payment_method || 'CASH' as const,
        payment_status: job.payment_status || 'NOT_REQUIRED',
        processing_fee_cents: Number(job.processing_fee_cents || 0),
        platform_commission_cents: Number(job.platform_commission_cents ?? Math.round(job.estimated_fare_zar * 10)),
        driver_net_cents: Number(job.driver_net_cents ?? Math.round(job.estimated_fare_zar * 90)),
      }))
      const completed = jobs.filter((job) => job.status === 'COMPLETED')
      const fallbackFinancials: AdminData['financials'] = {
        service_fees_owed_cents: drivers.reduce((sum, driver) => sum + driver.service_fee_owed_cents, 0),
        payouts_owed_cents: drivers.reduce((sum, driver) => sum + driver.payout_owed_cents, 0),
        completed_base_fare_cents: completed.reduce((sum, job) => sum + job.estimated_fare_zar * 100, 0),
        completed_total_charged_cents: completed.reduce((sum, job) => sum + job.estimated_fare_zar * 100 + job.processing_fee_cents, 0),
        commission_earned_cents: completed.reduce((sum, job) => sum + job.platform_commission_cents, 0),
        processing_fees_earned_cents: completed.reduce((sum, job) => sum + (job.payment_method === 'ONLINE' ? job.processing_fee_cents : 0), 0),
        platform_revenue_cents: completed.reduce((sum, job) => sum + job.platform_commission_cents + (job.payment_method === 'ONLINE' ? job.processing_fee_cents : 0), 0),
        driver_net_earned_cents: completed.reduce((sum, job) => sum + job.driver_net_cents, 0),
        online_collected_cents: jobs.reduce((sum, job) => sum + (job.payment_method === 'ONLINE' && job.payment_status === 'PAID' ? job.estimated_fare_zar * 100 + job.processing_fee_cents : 0), 0),
      }
      setData({
        ...response,
        financials: response.financials || fallbackFinancials,
        ledger: response.ledger || [],
        drivers,
        jobs,
      })
      setError('')
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onSignOut()
      else setError(err instanceof Error ? err.message : 'Could not load admin dashboard')
    }
  }, [adminKey, onSignOut])

  useEffect(() => {
    const initial = window.setTimeout(() => void load(), 0)
    return () => window.clearTimeout(initial)
  }, [load])

  async function patch(id: string, path: string, body: unknown) {
    setBusy(id)
    setError('')
    try {
      const result = await api<{ reset_code?: string }>(path, { method: 'PATCH', body, adminKey })
      await load()
      return result
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed')
      return null
    } finally {
      setBusy('')
    }
  }

  async function postAction(id: string, path: string) {
    setBusy(id)
    setError('')
    try { await api(path, { method: 'POST', adminKey }); await load() }
    catch (err) { setError(err instanceof Error ? err.message : 'Action failed') }
    finally { setBusy('') }
  }

  async function approveReset(request: ResetRequest) {
    const result = await patch(request.id, `/admin/pin-resets/${request.id}`, { action: 'approve' })
    if (result?.reset_code) setIssuedCode({ name: request.full_name, phone: request.phone, code: result.reset_code })
  }

  async function complaintAction(item: AdminComplaint, method: 'PATCH' | 'DELETE') {
    setBusy(item.id); setError('')
    try { await api(`/admin/complaints/${item.id}`, { method, adminKey }); await load() }
    catch (err) { setError(err instanceof Error ? err.message : 'Complaint action failed') }
    finally { setBusy('') }
  }

  if (!data) return <section className="page-section"><div className="container"><div className="loading-card card"><span className="spinner" /> Loading admin dashboard…</div>{error && <p className="form-error">{error}</p>}</div></section>
  const pending = data.reset_requests.filter((item) => item.status === 'PENDING')

  return <section className="admin-dashboard">
    <header className="admin-header"><div className="container admin-header-inner"><div><span className="eyebrow">Operations</span><h1>EasyRide Admin</h1></div><div><button className="icon-button icon-button--muted" onClick={() => void load()} aria-label="Refresh"><RefreshCw /></button><button className="button button--small button--secondary" onClick={onSignOut}><LogOut /> Sign out</button></div></div></header>
    <div className="container admin-layout">
      <nav className="admin-nav" aria-label="Admin sections">
        <button className={tab === 'overview' ? 'active' : ''} onClick={() => setTab('overview')}><Database /> Overview</button>
        <button className={tab === 'drivers' ? 'active' : ''} onClick={() => setTab('drivers')}><Users /> Drivers <span>{data.drivers.length}</span></button>
        <button className={tab === 'financials' ? 'active' : ''} onClick={() => setTab('financials')}><ReceiptText /> Financials</button>
        <button className={tab === 'resets' ? 'active' : ''} onClick={() => setTab('resets')}><KeyRound /> PIN resets <span>{pending.length}</span></button>
        <button className={tab === 'jobs' ? 'active' : ''} onClick={() => setTab('jobs')}><CarFront /> Jobs <span>{data.jobs.length}</span></button>
        <button className={tab === 'complaints' ? 'active' : ''} onClick={() => setTab('complaints')}><MessageSquareWarning /> Complaints <span>{data.stats.open_complaints}</span></button>
      </nav>
      <div className="admin-content">
        {error && <div className="alert alert--error"><AlertTriangle /><span>{error}</span></div>}
        {issuedCode && <div className="reset-code-panel alert alert--success"><KeyRound /><span><strong>One-time reset code for {issuedCode.name}</strong><code>{issuedCode.code}</code>Share it only after verifying the driver at {issuedCode.phone}. It expires in 30 minutes.</span><button className="button button--small" onClick={() => navigator.clipboard.writeText(issuedCode.code)}><Clipboard /> Copy</button><button className="text-button" onClick={() => setIssuedCode(null)}>Close</button></div>}

        {tab === 'overview' && <>
          <div className="admin-page-heading"><div><span className="eyebrow">At a glance</span><h2>Dispatch overview</h2></div></div>
          <div className="stat-grid"><Stat icon={<Users />} label="Registered drivers" value={data.stats.drivers} /><Stat icon={<UserCheck />} label="Verified drivers" value={data.stats.verified_drivers || 0} /><Stat icon={<CarFront />} label="Open & active jobs" value={data.stats.active_jobs} /><Stat icon={<Check />} label="Completed jobs" value={data.stats.completed_jobs} /><Stat icon={<MessageSquareWarning />} label="Open complaints" value={data.stats.open_complaints} /></div>
          <div className="admin-overview-grid"><section className="card"><div className="section-heading"><div><span className="eyebrow">Needs attention</span><h2>Pending PIN resets</h2></div><button className="text-button" onClick={() => setTab('resets')}>View all</button></div>{pending.length === 0 ? <p className="empty-copy">No pending reset requests.</p> : pending.slice(0, 4).map((item) => <div className="compact-row" key={item.id}><span className="feature-icon"><KeyRound /></span><div><strong>{item.full_name}</strong><small>{item.phone} · {item.registered_plate}</small></div><button className="button button--small" onClick={() => approveReset(item)}>Review</button></div>)}</section><section className="card"><div className="section-heading"><div><span className="eyebrow">Latest activity</span><h2>Recent jobs</h2></div><button className="text-button" onClick={() => setTab('jobs')}>View all</button></div>{data.jobs.slice(0, 5).map((job) => <div className="compact-row" key={job.id}><span className="feature-icon">{job.job_type === 'RIDE' ? <CarFront /> : <PackageCheck />}</span><div><strong>{job.reference} · {job.rider_name}</strong><small>{job.status} · R{job.estimated_fare_zar}</small></div><span className={`status-badge status-${job.status.toLowerCase()}`}>{job.status}</span></div>)}</section></div>
        </>}

        {tab === 'financials' && <>
          <div className="admin-page-heading"><div><span className="eyebrow">Payments & settlements</span><h2>Financials & Ledger</h2><p>Authoritative trip splits, driver balances, and settlement audit trail.</p></div><button className="button button--small" disabled={busy === 'enforce'} onClick={() => postAction('enforce', '/admin/month-end/enforce')}><Ban /> Run month-end enforcement</button></div>
          <div className="stat-grid finance-stat-grid"><Stat icon={<Banknote />} label="Completed total charged" value={money(data.financials.completed_total_charged_cents)} /><Stat icon={<CarFront />} label="Completed base fares" value={money(data.financials.completed_base_fare_cents)} /><Stat icon={<ReceiptText />} label="Platform revenue" value={money(data.financials.platform_revenue_cents)} /><Stat icon={<CreditCard />} label="Processing fees" value={money(data.financials.processing_fees_earned_cents)} /><Stat icon={<ReceiptText />} label="Commission earned" value={money(data.financials.commission_earned_cents)} /><Stat icon={<WalletCards />} label="Driver net earned" value={money(data.financials.driver_net_earned_cents)} /><Stat icon={<Banknote />} label="Service fees owed" value={money(data.financials.service_fees_owed_cents)} /><Stat icon={<WalletCards />} label="Driver payouts owed" value={money(data.financials.payouts_owed_cents)} /></div>
          <div className="table-wrap card financial-table"><table><thead><tr><th>Trip</th><th>Payment</th><th>Total charged</th><th>Base fare</th><th>Processing</th><th>Commission 10%</th><th>Driver net 90%</th><th>Balance direction</th></tr></thead><tbody>{data.jobs.map((job) => <tr key={job.id}><td><strong>{job.reference}</strong><small>{job.status}</small></td><td>{job.payment_method}<small>{job.payment_status}</small></td><td>{money(job.estimated_fare_zar * 100 + job.processing_fee_cents)}</td><td>R{job.estimated_fare_zar.toFixed(2)}</td><td>{money(job.processing_fee_cents)}</td><td>{money(job.platform_commission_cents)}</td><td>{money(job.driver_net_cents)}</td><td>{job.payment_method === 'CASH' ? 'Driver owes EasyRide' : 'EasyRide owes driver'}</td></tr>)}</tbody></table></div>
          <div className="admin-page-heading"><div><span className="eyebrow">Audit trail</span><h2>Driver ledger</h2></div></div>
          <div className="table-wrap card"><table><thead><tr><th>Date</th><th>Driver</th><th>Reference</th><th>Entry</th><th>Trip</th><th>Service fee</th><th>Driver net</th></tr></thead><tbody>{data.ledger.map((entry) => <tr key={entry.id}><td>{formatDate(entry.created_at)}</td><td>{entry.driver_name}</td><td>{entry.reference}</td><td>{entry.entry_type.replaceAll('_', ' ')}</td><td>{money(entry.trip_amount_cents)}</td><td>{money(entry.service_fee_cents)}</td><td>{money(entry.driver_net_cents)}</td></tr>)}</tbody></table></div>
        </>}

        {tab === 'drivers' && <>
          <div className="admin-page-heading"><div><span className="eyebrow">Verification, balances & availability</span><h2>Drivers</h2><p>Review verification, account standing, service fees, and payout balances.</p></div></div>
          <div className="admin-card-list">{data.drivers.map((driver) => <article className="card admin-driver-card" key={driver.id}>
            <img src={driver.plate_photo_ref} alt={`Number plate submitted by ${driver.full_name}`} />
            <div className="admin-driver-info"><div><span className="eyebrow">Registered {formatDate(driver.created_at)}</span><h3>{driver.business_name || driver.full_name}</h3>{driver.business_name && <p>{driver.full_name}</p>}</div><dl><div><dt>Phone</dt><dd><a href={`tel:${driver.phone}`}>{driver.phone}</a></dd></div><div><dt>Vehicle</dt><dd>{driver.vehicle_make_color}</dd></div><div><dt>Plate</dt><dd><span className="plate">{driver.plate_number}</span></dd></div><div><dt>Current state</dt><dd>{driver.status} · {driver.active_job_id ? 'On trip' : driver.is_online ? 'Online' : 'Offline'}</dd></div><div><dt>Service fee owed</dt><dd>{money(driver.service_fee_owed_cents)}</dd></div><div><dt>Payout owed</dt><dd>{money(driver.payout_owed_cents)}</dd></div><div><dt>Terms accepted</dt><dd>{driver.terms_accepted_at ? `${driver.terms_version} · ${formatDate(driver.terms_accepted_at)}` : 'Legacy account'}</dd></div></dl></div>
            <div className="admin-card-actions"><span className={driver.status === 'SUSPENDED' ? 'status-badge status-badge--amber' : 'status-badge status-badge--green'}>{driver.status}</span><span className={driver.is_verified ? 'status-badge status-badge--green' : 'status-badge status-badge--amber'}>{driver.is_verified ? 'Verified' : 'Pending'}</span><button className={driver.is_verified ? 'button button--small button--danger' : 'button button--small'} disabled={busy === driver.id} onClick={() => patch(driver.id, `/admin/drivers/${driver.id}`, { is_verified: !driver.is_verified })}>{driver.is_verified ? <><Ban /> Remove approval</> : <><UserCheck /> Approve driver</>}</button><button className="button button--small button--secondary" disabled={busy === driver.id || !driver.is_verified || driver.status === 'SUSPENDED'} onClick={() => patch(driver.id, `/admin/drivers/${driver.id}`, { is_online: !driver.is_online })}>{driver.is_online ? 'Set offline' : 'Set online'}</button><button className="button button--small button--secondary" disabled={busy === driver.id} onClick={() => patch(driver.id, `/admin/drivers/${driver.id}`, { status: driver.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE' })}>{driver.status === 'ACTIVE' ? 'Suspend' : 'Reactivate'}</button><button className="button button--small" disabled={busy === driver.id || driver.payout_owed_cents <= 0} onClick={() => postAction(driver.id, `/admin/drivers/${driver.id}/payout-settled`)}><WalletCards /> Mark payout settled</button></div>
          </article>)}</div>
        </>}

        {tab === 'resets' && <><div className="admin-page-heading"><div><span className="eyebrow">Option A · verify offline</span><h2>PIN reset requests</h2><p>Call the registered number and confirm vehicle details before issuing a one-time code.</p></div></div>{data.reset_requests.length === 0 ? <div className="card empty-state"><KeyRound /><h3>No reset requests</h3><p>New requests will appear here.</p></div> : <div className="admin-card-list">{data.reset_requests.map((request) => <article className="card reset-request-card" key={request.id}><span className="feature-icon feature-icon--large"><KeyRound /></span><div><span className="eyebrow">Requested {formatDate(request.created_at)}</span><h3>{request.full_name}</h3><dl><div><dt>Registered phone</dt><dd><a href={`tel:${request.phone}`}>{request.phone}</a></dd></div><div><dt>Registered plate</dt><dd>{request.registered_plate}</dd></div><div><dt>Plate supplied</dt><dd>{request.plate_number || 'Not supplied'}</dd></div><div><dt>Vehicle</dt><dd>{request.vehicle_make_color}</dd></div></dl></div><div className="admin-card-actions"><span className={request.status === 'PENDING' ? 'status-badge status-badge--amber' : 'status-badge status-badge--green'}>{request.status}</span>{request.status === 'PENDING' && <><button className="button button--small" disabled={busy === request.id} onClick={() => approveReset(request)}><Check /> Verified · issue code</button><button className="button button--small button--danger" disabled={busy === request.id} onClick={() => patch(request.id, `/admin/pin-resets/${request.id}`, { action: 'reject' })}><Ban /> Reject</button></>}</div></article>)}</div>}</>}

        {tab === 'jobs' && <><div className="admin-page-heading"><div><span className="eyebrow">Operations & disputes</span><h2>Active and recent jobs</h2><p>Flag a job to keep it and its messages from rolling cleanup.</p></div></div><div className="table-wrap card"><table><thead><tr><th>Reference</th><th>Customer</th><th>Driver</th><th>Status</th><th>Fare</th><th>Created</th><th>Flagged</th></tr></thead><tbody>{data.jobs.map((job) => <tr key={job.id}><td><strong>{job.reference}</strong><small>{job.job_type}</small></td><td><strong>{job.rider_name}</strong><small>{job.rider_phone}</small></td><td>{job.driver_name || 'Unassigned'}</td><td><span className={`status-badge status-${job.status.toLowerCase()}`}>{job.status}</span></td><td>R{job.estimated_fare_zar}</td><td>{formatDate(job.created_at)}</td><td><button className={job.is_flagged ? 'button button--small button--danger' : 'button button--small button--secondary'} disabled={busy === job.id} onClick={() => patch(job.id, `/admin/jobs/${job.id}/flag`, { is_flagged: !job.is_flagged })}><Flag /> {job.is_flagged ? 'Flagged' : 'Flag job'}</button></td></tr>)}</tbody></table></div></>}

        {tab === 'complaints' && <><div className="admin-page-heading"><div><span className="eyebrow">Customer support</span><h2>Issues & complaints</h2><p>Linked trips are automatically flagged to prevent rolling cleanup.</p></div></div>{data.complaints.length === 0 ? <div className="card empty-state"><MessageSquareWarning /><h3>No complaints</h3><p>Submitted issues will appear here.</p></div> : <div className="admin-card-list">{data.complaints.map((item) => <article className="card complaint-admin-card" key={item.id}><span className="feature-icon feature-icon--large"><MessageSquareWarning /></span><div><div className="complaint-card-heading"><span className={item.status === 'OPEN' ? 'status-badge status-badge--amber' : 'status-badge status-badge--green'}>{item.status}</span><small>{formatDate(item.created_at)}</small></div><h3>{item.trip_reference ? `Trip ${item.trip_reference}` : 'General complaint'}</h3><p>{item.description}</p><dl><div><dt>Customer phone</dt><dd><a href={`tel:${item.phone}`}>{item.phone}</a></dd></div><div><dt>Linked trip</dt><dd>{item.job_type ? `${item.job_type} · ${item.job_status}` : 'Not linked'}</dd></div><div><dt>Driver</dt><dd>{item.driver_name ? `${item.driver_name} · ${item.driver_plate}` : 'Unassigned / unavailable'}</dd></div></dl></div><div className="admin-card-actions">{item.status === 'OPEN' ? <button className="button button--small" disabled={busy === item.id} onClick={() => complaintAction(item, 'PATCH')}><Check /> Mark resolved</button> : <button className="button button--small button--danger" disabled={busy === item.id} onClick={() => complaintAction(item, 'DELETE')}><Trash2 /> Delete resolved</button>}</div></article>)}</div>}</>}
      </div>
    </div>
  </section>
}

function Stat({ icon, label, value }: { icon: ReactNode; label: string; value: number | string }) {
  return <article className="card stat-card"><span className="feature-icon">{icon}</span><div><strong>{value}</strong><span>{label}</span></div></article>
}
