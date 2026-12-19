// @ts-expect-error the app tsconfig has no node types; vitest runs this file in node
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// The live Late RTS page (canonical/dispatch/late-rts.html) carries a copy of the Pace Check rules the Mac mini sender uses.
describe('live Late RTS page pace rules', () => {
  it('matches pc-shared.js exactly', () => {
    const page = readFileSync('canonical/dispatch/late-rts.html', 'utf8') as string
    const shared = readFileSync('../squarespace-blocks/ops-center-build/pace-check/src/pc-shared.js', 'utf8') as string
    const m = /PC-SHARED START[^\n]*\n([\s\S]*?)\n {2}\/\* PC-SHARED END \*\//.exec(page)
    expect(m?.[1]).toBe(shared.trimEnd())
  })
})
