import { HR_TOOLS } from '../config/nav'
import { useStation } from '../context/StationContext'
import { PeopleIcon } from '../components/Icons'
import { Crumbs, Tile } from '../components/ui'

export function HrPage() {
  const { label } = useStation()
  return (
    <>
      <Crumbs items={[{ label: 'Home', to: '/' }, { label: 'Human Resources' }]} />
      <h2 className="text-[22px] font-extrabold">Human Resources · {label}</h2>
      <p className="mb-5 max-w-3xl text-[var(--br-muted)]">Pick a tool. Shift Swaps opens without a PIN. Attendance Write Ups, HR Flags, and Termination Rationale use the HR PIN.</p>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-5 max-sm:grid-cols-2 max-sm:gap-3">
        {HR_TOOLS.map((tool) => <Tile key={tool.to} to={tool.to} name={tool.name} desc={tool.desc} icon={<PeopleIcon />} />)}
      </div>
    </>
  )
}
