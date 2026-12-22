import { describe, expect, it } from 'vitest'
import { BOOKMARKLET } from './CortexBookmark'

describe('BRDZ Roster bookmarklet', () => {
  it('is a javascript: URL that parses and never presses Save changes', () => {
    expect(BOOKMARKLET.startsWith('javascript:')).toBe(true)
    const src = decodeURIComponent(BOOKMARKLET.slice('javascript:'.length))
    expect(() => new Function(src)).not.toThrow()
    expect(src).not.toMatch(/save changes['"]?\s*\)?\s*\.(click|test)/i)
    expect(src).not.toMatch(/XMLHttpRequest/)
    // Network calls are only read-only GETs of Cortex's own page data (station vans, cross-station van check). Never a write.
    const calls = src.match(/fetch\([^;]*/g) || []
    expect(calls.length).toBeGreaterThan(0)
    for (const c of calls) {
      expect(c).toMatch(/^fetch\('\/dispatch\/api\/page-data\?/)
      expect(c).not.toMatch(/\b(method|POST|PUT|PATCH|DELETE|body)\b/i)
    }
  })
})
