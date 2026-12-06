import { useEffect } from 'react'
import { AlertTriangle, X } from 'lucide-react'

interface ConfirmModalProps {
  open: boolean
  title: string
  message: string
  confirmLabel: string
  cancelLabel?: string
  busy?: boolean
  danger?: boolean
  onConfirm: () => void
  onClose: () => void
}

export function ConfirmModal({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel = 'Keep trip',
  busy = false,
  danger = false,
  onConfirm,
  onClose,
}: ConfirmModalProps) {
  useEffect(() => {
    if (!open) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) onClose()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', closeOnEscape)
    }
  }, [busy, onClose, open])

  if (!open) return null

  return <div className="modal-backdrop" role="presentation" onMouseDown={() => { if (!busy) onClose() }}>
    <section className="modal-card confirm-modal" role="alertdialog" aria-modal="true" aria-labelledby="confirm-modal-title" aria-describedby="confirm-modal-message" onMouseDown={(event) => event.stopPropagation()}>
      <button className="modal-close" type="button" onClick={onClose} disabled={busy} aria-label="Close confirmation"><X /></button>
      <span className={danger ? 'feature-icon feature-icon--large confirm-modal-icon confirm-modal-icon--danger' : 'feature-icon feature-icon--large confirm-modal-icon'}><AlertTriangle /></span>
      <span className="eyebrow">Please confirm</span>
      <h2 id="confirm-modal-title">{title}</h2>
      <p id="confirm-modal-message">{message}</p>
      <div className="confirm-modal-actions">
        <button className="button button--secondary" type="button" onClick={onClose} disabled={busy} autoFocus>{cancelLabel}</button>
        <button className={danger ? 'button button--danger' : 'button'} type="button" onClick={onConfirm} disabled={busy}>{busy ? 'Please wait…' : confirmLabel}</button>
      </div>
    </section>
  </div>
}
