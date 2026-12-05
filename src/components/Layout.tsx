import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { CarFront, Download, Menu, PackageCheck, ShieldCheck, UserRound, X } from 'lucide-react'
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
  const [menuOpen, setMenuOpen] = useState(false)
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const { selectJobType } = useRideMode()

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

  const close = () => setMenuOpen(false)
  return (
    <div className="site-shell">
      <header className="site-header">
        <div className="container header-inner">
          <Logo />
          <button className="menu-button" type="button" onClick={() => setMenuOpen(!menuOpen)} aria-expanded={menuOpen} aria-label="Toggle menu">
            {menuOpen ? <X /> : <Menu />}
          </button>
          <nav className={menuOpen ? 'main-nav main-nav--open' : 'main-nav'} aria-label="Main navigation">
            <a href="#/book?type=RIDE" onClick={() => { selectJobType('RIDE'); close() }}><CarFront size={18} /> Book ride</a>
            <a href="#/book?type=PARCEL" onClick={() => { selectJobType('PARCEL'); close() }}><PackageCheck size={18} /> Send parcel</a>
            <a href="#/driver" onClick={close}><UserRound size={18} /> Drive</a>
            <a className="admin-link" href="#/admin" onClick={close}><ShieldCheck size={16} /> Admin</a>
          </nav>
          <a className="active-trip-button" href="#/track">Check Active Trip</a>
          {installPrompt && <button className="button button--small install-button" type="button" onClick={installApp}><Download size={17} /> Install app</button>}
        </div>
      </header>
      <main>{children}</main>
      <footer className="site-footer">
        <div className="container footer-inner">
          <div><Logo /><p>Local rides and parcel delivery for nearby communities.</p><ComplaintForm /></div>
          <div><strong>Cash only</strong><p>Pay your independent driver directly. EasyRide does not process payments.</p></div>
          <div className="footer-links"><a href="#/track">Track a trip</a><a href="#/driver">Driver portal</a><a href="#/admin">Admin</a></div>
        </div>
      </footer>
    </div>
  )
}

