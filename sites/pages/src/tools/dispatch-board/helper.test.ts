import { describe, expect, it } from 'vitest'
import { BOOKMARKLET } from './CortexBookmark'

describe('BRDZ Roster bookmarklet', () => {
  it('is a javascript: URL that parses and never presses Save changes', () => {
    expect(BOOKMARKLET.startsWith('javascript:')).toBe(true)
    const src = decodeURIComponent(BOOKMARKLET.slice('javascript:'.length))
    expect(() => new Function(src)).not.toThrow()
    expect(src).not.toMatch(/save changes['"]?\s*\)?\s*\.(click|test)/i)
    expect(src).not.toMatch(/XMLHttpRequest/)
    // Only one network call: a read-only GET of Cortex's own page data (this station's vans). Never a write.
    const calls = src.match(/fetch\([^;]*/g) || []
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatch(/^fetch\('\/dispatch\/api\/page-data\?/)
    expect(calls[0]).not.toMatch(/\b(method|POST|PUT|PATCH|DELETE|body)\b/i)
  })
})
