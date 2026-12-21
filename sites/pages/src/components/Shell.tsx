import { Link, Outlet, useLocation } from 'react-router-dom'
import type { StationScope } from '../config/stations'
import { useStation } from '../context/StationContext'
import { toolForPath } from '../tools/mount/catalog'

const TOGGLE: { id: StationScope; label: string }[] = [
  { id: 'DII4', label: 'DII4' },
  { id: 'BOTH', label: 'Both' },
  { id: 'DII5', label: 'DII5' },
]

export function Shell() {
  const { scope, concrete, label, setScope } = useStation()
  const pathname = useLocation().pathname
  const tool = toolForPath(pathname)
  // Role checklists (Ops Manager etc.) cover both stations: no station toggle there (Clifford, 2026-12-21).
  const noStation = /^\/checklists\/(?!dispatcher(\/|$))[^/]+/.test(pathname)
  const allowBoth = !tool || !!tool.both
  const options = allowBoth ? TOGGLE : TOGGLE.filter((item) => item.id !== 'BOTH')
  const active = allowBoth ? scope : concrete
  return (
    <div className="min-h-screen bg-[var(--br-bg)] pb-12">
      <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 bg-[var(--br-red)] px-8 py-5 text-white max-sm:px-4 max-sm:py-3.5">
        <div className="min-w-0">
          <Link to="/" className="text-2xl font-extrabold tracking-wide text-white no-underline max-sm:text-xl">BIG RED OPERATIONS CENTER</Link>
          <div className="mt-0.5 text-[13px] text-white/85">Big Red Logistics · BRDZ{noStation ? null : <> · <span>{allowBoth ? label : concrete}</span></>}</div>
        </div>
        {noStation ? null : <div className="inline-flex shrink-0 rounded-full border border-white/35 bg-white/20 p-1" role="group" aria-label="Station">
          {options.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`cursor-pointer rounded-full border-0 px-4 py-2 text-base font-bold tracking-wide max-sm:px-2.5 max-sm:py-1.5 max-sm:text-sm ${active === item.id ? 'bg-white text-[var(--br-red)]' : 'bg-transparent text-white'}`}
              aria-pressed={active === item.id}
              onClick={() => setScope(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>}
      </header>
      <main className="px-8 py-7 max-sm:px-4 max-sm:py-4">
        <Outlet />
      </main>
    </div>
  )
}
