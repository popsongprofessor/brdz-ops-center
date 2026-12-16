import type { StationId } from '../../config/stations'
import { STATIONS } from '../../config/stations'
import { dayIn } from '../../lib/time'
import type { VaOverride } from './engine'

export function ovKey(station: string, date: string): string {
  return `brdzVanAffinity:${station}:${date}`
}

export function loadOverrides(station: string, date: string): VaOverride[] {
  try {
    const value = JSON.parse(localStorage.getItem(ovKey(station, date)) || '[]') as unknown
    return Array.isArray(value) ? value as VaOverride[] : []
  } catch { return [] }
}

export function saveOverrides(station: string, date: string, list: VaOverride[]) {
  try { localStorage.setItem(ovKey(station, date), JSON.stringify(list)) } catch { /* ignore */ }
}

export function setOverride(station: string, date: string, code: string, vin4: string) {
  const list = loadOverrides(station, date).filter((ov) => ov.code !== code)
  list.push({ code, vin4, at: Date.now() })
  saveOverrides(station, date, list)
}

export function dropOverride(station: string, date: string, code: string) {
  saveOverrides(station, date, loadOverrides(station, date).filter((ov) => ov.code !== code))
}

export function pruneOldOverrides(now = Date.now()) {
  try {
    const keep: Record<string, 1> = {}
    for (const station of Object.keys(STATIONS) as StationId[]) keep[ovKey(station, dayIn(now, STATIONS[station].tz))] = 1
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i)
      if (key && key.startsWith('brdzVanAffinity:') && !keep[key]) localStorage.removeItem(key)
    }
  } catch { /* ignore */ }
}
