import { PLANNING_TOOLS } from '../config/nav'
import { useStation } from '../context/StationContext'
import { Crumbs, Tile } from '../components/ui'
import { PlanningIcon } from '../components/Icons'

export function PlanningPage() {
  const { label } = useStation()
  return (
    <>
      <Crumbs items={[{ label: 'Home', to: '/' }, { label: 'Planning' }]} />
      <h2 className="text-[22px] font-extrabold">Planning · {label}</h2>
      <p className="mb-5 max-w-3xl text-[var(--br-muted)]">Pick a tool.</p>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-5 max-sm:grid-cols-2 max-sm:gap-3">
        {PLANNING_TOOLS.map((tool) => <Tile key={tool.to} to={tool.to} name={tool.name} desc={tool.desc} icon={<PlanningIcon />} />)}
      </div>
    </>
  )
}
