import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { CarFront, CheckCircle2, Download, MapPinned, PackageCheck, Share2, ShieldCheck, UserRound, X } from 'lucide-react'
import { ComplaintForm } from './ComplaintForm'
import { useRideMode } from '../lib/RideModeContext'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || Boolean((navigator as Navigator & { standalone?: boolean }).standalone)
}

export function Logo() {
  return <a className="brand" href="#/" aria-label="EasyRide home"><span className="brand-mark"><CarFront size={22} /></span><span>Easy<span>Ride</span></span></a>
}

export function Layout({ children }: { children: ReactNode }) {
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [installHelp, setInstallHelp] = useState(false)
  const [installed, setInstalled] = useState(isStandalone)
  const { jobType, selectJobType } = useRideMode()

  useEffect(() => {
    const install = (event: Event) => {
      event.preventDefault()
      setInstallPrompt(event as BeforeInstallPromptEvent)
    }
    const appInstalled = () => { setInstalled(isStandalone()); setInstallPrompt(null); setInstallHelp(false) }
    window.addEventListener('beforeinstallprompt', install)
    window.addEventListener('appinstalled', appInstalled)
    return () => { window.removeEventListener('beforeinstallprompt', install); window.removeEventListener('appinstalled', appInstalled) }
  }, [])

  async function installApp() {
    if (installed) return
    if (!installPrompt) { setInstallHelp(true); return }
    await installPrompt.prompt()
    await installPrompt.userChoice
    setInstallPrompt(null)
  }

  const route = (window.location.hash.slice(1).split('?')[0] || '/').replace(/\/$/, '') || '/'
  const bookingRoute = route === '/' || route === '/book'
  return (
    <div className="site-shell">
      <header className="site-header">
        <div className="container header-inner">
          <Logo />
          <nav className="main-nav" aria-label="Main navigation">
            <a href="#/book?type=RIDE" onClick={() => selectJobType('RIDE')}><CarFront size={18} /> Book ride</a>
            <a href="#/book?type=PARCEL" onClick={() => selectJobType('PARCEL')}><PackageCheck size={18} /> Send parcel</a>
            <a href="#/driver"><UserRound size={18} /> Drive</a>
            <a className="admin-link" href="#/admin"><ShieldCheck size={16} /> Admin</a>
          </nav>
          <a className="active-trip-button" href="#/track">Check Active Trip</a>
          <button className="button button--small install-button" type="button" onClick={installApp} disabled={installed}>{installed ? <CheckCircle2 size={17} /> : <Download size={17} />} {installed ? 'Installed ✓' : 'Install App'}</button>
          <button className="button button--small mobile-install-button" type="button" onClick={installApp} disabled={installed}>{installed ? <CheckCircle2 size={17} /> : <Download size={17} />} {installed ? 'Installed ✓' : 'Install App'}</button>
        </div>
      </header>
      <main>{children}</main>
      <footer className="site-footer">
        <div className="container footer-inner">
          <div><Logo /><p>Local rides and parcel delivery for nearby communities.</p><ComplaintForm /></div>
          <div><strong>Cash or secure online payment</strong><p>Choose direct cash payment or Payfast online checkout when you book.</p></div>
          <div className="footer-links"><a href="#/track">Track a trip</a><a href="#/driver">Driver portal</a><a href="#/terms">Terms & Conditions</a><a className="footer-admin-link" href="#/admin">Admin</a></div>
        </div>
      </footer>
      <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
        <a className={bookingRoute && jobType === 'RIDE' ? 'active' : ''} href="#/book?type=RIDE" onClick={() => selectJobType('RIDE')}><CarFront /><span>Ride</span></a>
        <a className={bookingRoute && jobType === 'PARCEL' ? 'active' : ''} href="#/book?type=PARCEL" onClick={() => selectJobType('PARCEL')}><PackageCheck /><span>Parcel</span></a>
        <a className={route === '/track' ? 'active' : ''} href="#/track"><MapPinned /><span>Track</span></a>
        <a className={route === '/driver' ? 'active' : ''} href="#/driver"><UserRound /><span>Driver</span></a>
      </nav>
      {installHelp && <div className="modal-backdrop" role="presentation" onMouseDown={() => setInstallHelp(false)}><section className="modal-card install-help" role="dialog" aria-modal="true" aria-labelledby="install-title" onMouseDown={(event) => event.stopPropagation()}><button className="modal-close" type="button" onClick={() => setInstallHelp(false)} aria-label="Close install instructions"><X /></button><span className="feature-icon feature-icon--large"><Download /></span><span className="eyebrow">Install EasyRide</span><h2 id="install-title">Add EasyRide to your Home Screen</h2><ol><li><Share2 /> <span>Tap <strong>Share</strong> in Safari.</span></li><li><Download /> <span>Tap <strong>Add to Home Screen</strong>.</span></li><li><CheckCircle2 /> <span>Tap <strong>Add</strong>.</span></li></ol><p>On Android or another browser, open the browser menu and choose Install app or Add to Home screen.</p><button className="button button--full" type="button" onClick={() => setInstallHelp(false)}>Got it</button></section></div>}
    </div>
  )
}

