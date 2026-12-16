import { DEPARTMENTS } from '../config/nav'
import { Tile } from '../components/ui'

const homeDepartments = DEPARTMENTS.filter((dept) => dept.id !== 'onboarding')

export function HomePage() {
  return (
    <nav className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-5 max-sm:grid-cols-2 max-sm:gap-3" aria-label="Departments">
      {homeDepartments.map((dept) => (
        <Tile key={dept.id} to={dept.to} name={dept.name} desc={dept.desc} icon={dept.icon} />
      ))}
    </nav>
  )
}
