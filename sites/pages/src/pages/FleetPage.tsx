import { FLEET_TOOLS } from '../config/nav'
import { useStation } from '../context/StationContext'
import { Crumbs, Tile } from '../components/ui'
import { FleetIcon } from '../components/Icons'

export function FleetPage() {
  const { label } = useStation()
  return (
    <>
      <Crumbs items={[{ label: 'Home', to: '/' }, { label: 'Fleet' }]} />
      <h2 className="text-[22px] font-extrabold">Fleet · {label}</h2>
      <p className="mb-5 max-w-3xl text-[var(--br-muted)]">Pick a tool.</p>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-5 max-sm:grid-cols-2 max-sm:gap-3">
        {FLEET_TOOLS.map((tool) => <Tile key={tool.to} to={tool.to} name={tool.name} desc={tool.desc} icon={<FleetIcon />} />)}
      </div>
    </>
  )
}
