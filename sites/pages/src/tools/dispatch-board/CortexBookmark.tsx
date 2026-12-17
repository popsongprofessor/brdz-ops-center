import { useEffect, useRef } from 'react'
import helperSrc from './cortex-helper.js?raw'

/** The "BRDZ Roster" bookmarklet, built from cortex-helper.js. React refuses javascript: hrefs in JSX, so the href is set on the element. */
export const BOOKMARKLET = 'javascript:' + encodeURIComponent(helperSrc.replace(/^\s*\/\*[\s\S]*?\*\/\s*/, ''))

export function CortexBookmark() {
  const ref = useRef<HTMLAnchorElement>(null)
  useEffect(() => { ref.current?.setAttribute('href', BOOKMARKLET) }, [])
  return (
    <details className="mb-2 rounded-[10px] border border-[var(--br-line)] p-2 text-[12.5px]">
      <summary className="cursor-pointer font-bold">Set up the BRDZ Roster bookmark (once per computer)</summary>
      <ol className="ml-5 mt-1 list-decimal space-y-1 text-[var(--br-muted)]">
        <li>Show the bookmarks bar in Chrome (Cmd+Shift+B on a Mac, Ctrl+Shift+B on Windows).</li>
        <li>Drag this button onto the bookmarks bar: <a ref={ref} onClick={(e) => e.preventDefault()} className="ml-1 inline-block rounded-md border-2 border-[#b91c1c] px-2 py-0.5 font-bold text-[#b91c1c] no-underline">BRDZ Roster</a></li>
        <li>Each evening: press <b>Approve &amp; copy for Cortex</b> here, open Cortex &gt; Scheduling &gt; Edit Route Assignments for tomorrow, then click the bookmark. It clicks Edit assignments, fills each driver and van, and colors rows green (done), amber (check the van) or red (skipped). It never saves. Review it, then click <b>Save changes</b>.</li>
      </ol>
    </details>
  )
}
