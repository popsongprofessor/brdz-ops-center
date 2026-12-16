import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { isStationId, isStationScope, scopeLabel, type StationId, type StationScope } from '../config/stations'

const KEY = 'brdzStation'
const SCOPE_KEY = 'brdzStationScope'

function readInitial(): { scope: StationScope; concrete: StationId } {
  let concrete: StationId = 'DII4'
  let scope: StationScope = 'DII4'
  try {
    const stored = localStorage.getItem(KEY)
    const storedScope = localStorage.getItem(SCOPE_KEY)
    if (isStationId(stored)) concrete = stored
    if (isStationScope(storedScope)) scope = storedScope
    else if (isStationId(stored)) scope = stored
    if (!storedScope && !stored) {
      const query = new URLSearchParams(window.location.search).get('station')?.toUpperCase()
      if (isStationScope(query)) scope = query
      if (isStationId(query)) concrete = query
    }
  } catch { /* private mode */ }
  if (scope !== 'BOTH') concrete = scope
  return { scope, concrete }
}

const StationContext = createContext<{
  scope: StationScope
  concrete: StationId
  station: StationId
  label: string
  setScope: (next: StationScope) => void
  setStation: (next: StationId) => void
} | null>(null)

export function StationProvider({ children }: { children: ReactNode }) {
  const initial = readInitial()
  const [scope, setScopeState] = useState<StationScope>(initial.scope)
  const [concrete, setConcrete] = useState<StationId>(initial.concrete)

  function setScope(next: StationScope) {
    setScopeState(next)
    const station = next === 'BOTH' ? concrete : next
    if (next !== 'BOTH') setConcrete(next)
    try {
      localStorage.setItem(SCOPE_KEY, next)
      localStorage.setItem(KEY, station)
    } catch { /* ignore */ }
  }

  useEffect(() => {
    function onStorage(event: StorageEvent) {
      if (event.key === SCOPE_KEY && isStationScope(event.newValue)) setScopeState(event.newValue)
      if (event.key === KEY && isStationId(event.newValue)) setConcrete(event.newValue)
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  const station = scope === 'BOTH' ? concrete : scope
  return (
    <StationContext.Provider value={{ scope, concrete: station, station, label: scopeLabel(scope), setScope, setStation: (next) => setScope(next) }}>
      {children}
    </StationContext.Provider>
  )
}

export function useStation() {
  const ctx = useContext(StationContext)
  if (!ctx) throw new Error('useStation must be used inside StationProvider')
  return ctx
}
