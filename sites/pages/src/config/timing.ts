/** Confirm delays match the live blocks. Tests can mock this module. */
export const dvicConfirm = { initialMs: 1500, pollMs: 3000, maxMs: 24000 }
export const lateRtsConfirm = { initialMs: 400, pollMs: 1000, maxMs: 24000 }

export const POLL_MS = {
  morningCount: 120_000,
  dvic: 60_000,
  edv: 300_000,
  lateRts: 60_000,
} as const

export const FETCH_TIMEOUT_MS = {
  morningCount: 15_000,
  dvic: 20_000,
  edv: 20_000,
  lateRts: 20_000,
  vanAffinity: 25_000,
} as const
