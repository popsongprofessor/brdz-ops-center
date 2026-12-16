export function normalizeName(value: unknown): string {
  let text = String(value ?? '').toLowerCase()
  if (text.normalize) text = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  return text.replace(/[^a-z0-9]+/g, ' ').trim()
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0
  if (!a.length) return b.length
  if (!b.length) return a.length
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let i = 1; i <= a.length; i++) {
    const current = [i]
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(previous[j]! + 1, current[j - 1]! + 1, previous[j - 1]! + (a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1))
    }
    previous = current
  }
  return previous[b.length] ?? 0
}

function similarity(a: string, b: string): number {
  const max = Math.max(a.length, b.length)
  return max ? 1 - levenshtein(a, b) / max : 1
}

/** Same driver-name score the HR Termination tool uses (hrTermScore_). */
export function termScore(query: string, name: string): number {
  const q = normalizeName(query)
  const n = normalizeName(name)
  if (!q || !n) return 0
  if (q === n) return 1
  const qt = q.split(' ')
  const nt = n.split(' ')
  const sorted = (parts: string[]) => parts.slice().sort().join(' ')
  let best = Math.max(similarity(q, n), similarity(sorted(qt), sorted(nt)))
  if (n.includes(q)) best = Math.max(best, 0.8 + 0.15 * q.length / n.length)
  let total = 0
  for (const part of qt) {
    let partBest = 0
    for (const other of nt) partBest = Math.max(partBest, other.startsWith(part) ? 0.85 + 0.15 * part.length / other.length : similarity(part, other))
    total += partBest
  }
  return Math.round(Math.min(Math.max(best, 0.97 * total / qt.length), 0.99) * 1000) / 1000
}

export function termMatches(query: string, drivers: { name: string; status?: string; aliases?: string }[]): { name: string; status?: string; score: number }[] {
  return drivers.map((driver) => {
    let score = termScore(query, driver.name)
    for (const alias of String(driver.aliases || '').split(/[;,]/)) {
      if (alias.trim()) score = Math.max(score, termScore(query, alias) - 0.01)
    }
    return { name: driver.name, status: driver.status, score }
  }).filter((match) => match.score >= 0.45).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, 6)
}

export const TERM_REASONS = [
  { k: 'Safety', d: 'Cortex scorecard safety scores, by week' },
  { k: 'Quality', d: 'Cortex scorecard quality scores, by week' },
  { k: 'Pace', d: 'Average pace, plus screenshots of recent routes far behind' },
  { k: 'Reliability', d: 'Shifts scheduled vs. worked, call-outs and how often' },
] as const

export function emailOk(value: string): boolean {
  return /^[^\s@<>(),;:"[\]]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(String(value || ''))
}
