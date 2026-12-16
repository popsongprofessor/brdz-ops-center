import { DISPATCH_TOOLS } from '../config/nav'
import { useStation } from '../context/StationContext'
import { Crumbs, Tile } from '../components/ui'

export function DispatchPage() {
  const { label } = useStation()
  return (
    <>
      <Crumbs items={[{ label: 'Home', to: '/' }, { label: 'Dispatch' }]} />
      <h2 className="text-[22px] font-extrabold">Dispatch · {label}</h2>
      <p className="mb-5 max-w-3xl text-[var(--br-muted)]">Pick a tool.</p>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-5 max-sm:grid-cols-2 max-sm:gap-3">
        {DISPATCH_TOOLS.map((tool) => (
          <Tile key={tool.id} to={tool.to} name={tool.name} desc={tool.desc} icon={tool.icon} />
        ))}
      </div>
    </>
  )
}
