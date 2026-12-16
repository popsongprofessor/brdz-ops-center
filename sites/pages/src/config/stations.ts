export const STATIONS = {
  DII4: { id: 'DII4', tz: 'America/Chicago', zone: 'CT' },
  DII5: { id: 'DII5', tz: 'America/New_York', zone: 'ET' },
} as const

export type StationId = keyof typeof STATIONS

export type StationScope = StationId | 'BOTH'

export const STATION_IDS = Object.keys(STATIONS) as StationId[]

export function isStationId(value: string | null | undefined): value is StationId {
  return value === 'DII4' || value === 'DII5'
}

export function isStationScope(value: string | null | undefined): value is StationScope {
  return value === 'DII4' || value === 'DII5' || value === 'BOTH'
}

export function scopeLabel(scope: StationScope): string {
  return scope === 'BOTH' ? 'Both' : scope
}
