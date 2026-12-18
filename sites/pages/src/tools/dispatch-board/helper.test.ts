import { describe, expect, it } from 'vitest'
import { BOOKMARKLET } from './CortexBookmark'

describe('BRDZ Roster bookmarklet', () => {
  it('is a javascript: URL that parses and never presses Save changes', () => {
    expect(BOOKMARKLET.startsWith('javascript:')).toBe(true)
    const src = decodeURIComponent(BOOKMARKLET.slice('javascript:'.length))
    expect(() => new Function(src)).not.toThrow()
    expect(src).not.toMatch(/save changes['"]?\s*\)?\s*\.(click|test)/i)
    expect(src).not.toMatch(/fetch\(|XMLHttpRequest/)
  })
})
