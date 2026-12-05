import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { CarFront, Download, MapPinned, PackageCheck, ShieldCheck, UserRound } from 'lucide-react'
import { ComplaintForm } from './ComplaintForm'
import { useRideMode } from '../lib/RideModeContext'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

export function Logo() {
  return <a className="brand" href="#/" aria-label="EasyRide home"><span className="brand-mark"><CarFront size={22} /></span><span>Easy<span>Ride</span></span></a>
}

export function Layout({ children }: { children: ReactNode }) {
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const { jobType, selectJobType } = useRideMode()

  useEffect(() => {
    const install = (event: Event) => {
      event.preventDefault()
      setInstallPrompt(event as BeforeInstallPromptEvent)
    }
    window.addEventListener('beforeinstallprompt', install)
    return () => window.removeEventListener('beforeinstallprompt', install)
  }, [])

  async function installApp() {
    if (!installPrompt) return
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
          {installPrompt && <button className="button button--small install-button" type="button" onClick={installApp}><Download size={17} /> Install app</button>}
          <button className="button button--small mobile-install-button" type="button" onClick={installApp} disabled={!installPrompt} title={installPrompt ? 'Install EasyRide' : 'Install from your browser menu if supported'}><Download size={17} /> Install App</button>
        </div>
      </header>
      <main>{children}</main>
      <footer className="site-footer">
        <div className="container footer-inner">
          <div><Logo /><p>Local rides and parcel delivery for nearby communities.</p><ComplaintForm /></div>
          <div><strong>Cash only</strong><p>Pay your independent driver directly. EasyRide does not process payments.</p></div>
          <div className="footer-links"><a href="#/track">Track a trip</a><a href="#/driver">Driver portal</a><a className="footer-admin-link" href="#/admin">Admin</a></div>
        </div>
      </footer>
      <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
        <a className={bookingRoute && jobType === 'RIDE' ? 'active' : ''} href="#/book?type=RIDE" onClick={() => selectJobType('RIDE')}><CarFront /><span>Ride</span></a>
        <a className={bookingRoute && jobType === 'PARCEL' ? 'active' : ''} href="#/book?type=PARCEL" onClick={() => selectJobType('PARCEL')}><PackageCheck /><span>Parcel</span></a>
        <a className={route === '/track' ? 'active' : ''} href="#/track"><MapPinned /><span>Track</span></a>
        <a className={route === '/driver' ? 'active' : ''} href="#/driver"><UserRound /><span>Driver</span></a>
      </nav>
    </div>
  )
}

