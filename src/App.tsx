import { useEffect, useState } from 'react'
import { Layout } from './components/Layout'
import { AdminPage } from './pages/AdminPage'
import { BookingPage } from './pages/BookingPage'
import { DriverPage } from './pages/DriverPage'
import { HomePage } from './pages/HomePage'
import { TrackingPage } from './pages/TrackingPage'
import { TermsPage } from './pages/TermsPage'
import { RideModeProvider } from './lib/RideModeContext'
import './App.css'

function routePath() {
  return (window.location.hash.slice(1).split('?')[0] || '/').replace(/\/$/, '') || '/'
}

function App() {
  const [route, setRoute] = useState(routePath)

  useEffect(() => {
    const changeRoute = () => {
      setRoute(routePath())
      window.scrollTo({ top: 0, behavior: 'instant' })
    }
    window.addEventListener('hashchange', changeRoute)
    return () => window.removeEventListener('hashchange', changeRoute)
  }, [])

  let page = <HomePage />
  if (route === '/book') page = <BookingPage />
  else if (route === '/track') page = <TrackingPage />
  else if (route === '/driver') page = <DriverPage />
  else if (route === '/admin') page = <AdminPage />
  else if (route === '/terms') page = <TermsPage />

  return <RideModeProvider><Layout>{page}</Layout></RideModeProvider>
}

export default App
