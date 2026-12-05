import { useState } from 'react'
import type { FormEvent } from 'react'
import { AlertTriangle, Check, X } from 'lucide-react'
import { api } from '../lib/api'

export function ComplaintForm({ defaultPhone = '', tripReference = '', compact = false }: { defaultPhone?: string; tripReference?: string; compact?: boolean }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('')
    try {
      await api('/complaints', { method: 'POST', body: Object.fromEntries(new FormData(event.currentTarget).entries()) })
      setSent(true)
    } catch (err) { setError(err instanceof Error ? err.message : 'Could not submit the issue') }
    finally { setBusy(false) }
  }

  return <>
    <button className={compact ? 'text-button complaint-trigger' : 'footer-issue-button'} type="button" onClick={() => { setOpen(true); setSent(false) }}><AlertTriangle /> Report an Issue / Complaint</button>
    {open && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.currentTarget === event.target) setOpen(false) }}>
      <section className="complaint-modal card" role="dialog" aria-modal="true" aria-labelledby="complaint-title">
        <button className="modal-close" type="button" onClick={() => setOpen(false)} aria-label="Close"><X /></button>
        {sent ? <div className="complaint-success"><span className="feature-icon feature-icon--large"><Check /></span><h2 id="complaint-title">Issue submitted</h2><p>An EasyRide admin will review your complaint and linked trip details.</p><button className="button" onClick={() => setOpen(false)}>Done</button></div> : <>
          <span className="eyebrow">Help & safety</span><h2 id="complaint-title">Report an issue</h2><p>Share a short description. If you have a trip code, include it so the admin can review the driver and trip.</p>
          <form onSubmit={submit}>
            <label><span>Phone number</span><input name="phone" type="tel" inputMode="numeric" defaultValue={defaultPhone} required autoComplete="tel" /></label>
            <label><span>Numeric trip code <small>Optional</small></span><input name="trip_reference" inputMode="numeric" defaultValue={tripReference} maxLength={20} /></label>
            <label><span>What happened?</span><textarea name="description" required maxLength={500} rows={5} placeholder="Describe the issue in 500 characters or fewer." /></label>
            {error && <p className="form-error">{error}</p>}
            <button className="button button--full" disabled={busy}>{busy ? 'Submitting…' : 'Submit complaint'}</button>
          </form>
        </>}
      </section>
    </div>}
  </>
}
