/* eslint-disable react-refresh/only-export-components -- provider and its typed hook form one public module */
import { createContext, useContext, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import type { JobType } from './types'

function typeFromHash(): JobType | null {
  const query = window.location.hash.split('?')[1] || ''
  const type = new URLSearchParams(query).get('type')
  return type === 'RIDE' || type === 'PARCEL' ? type : null
}

interface RideModeValue {
  jobType: JobType
  selectJobType: (type: JobType, navigate?: boolean) => void
}

const RideModeContext = createContext<RideModeValue | null>(null)

export function RideModeProvider({ children }: { children: ReactNode }) {
  const [jobType, setJobType] = useState<JobType>(() => typeFromHash() || 'RIDE')

  useEffect(() => {
    const sync = () => {
      const next = typeFromHash()
      if (next) setJobType(next)
    }
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [])

  function selectJobType(type: JobType, navigate = false) {
    setJobType(type)
    if (navigate) window.location.hash = `#/book?type=${type}`
  }

  return <RideModeContext.Provider value={{ jobType, selectJobType }}>{children}</RideModeContext.Provider>
}

export function useRideMode() {
  const value = useContext(RideModeContext)
  if (!value) throw new Error('useRideMode must be used inside RideModeProvider')
  return value
}
