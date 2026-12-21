import { ChecklistIcon } from '../../components/Icons'
import { Crumbs, Tile } from '../../components/ui'
import { CHECKLISTS } from './lists'

export function ChecklistsPage() {
  return (
    <>
      <Crumbs items={[{ label: 'Home', to: '/' }, { label: 'Checklists' }]} />
      <h2 className="text-[22px] font-extrabold">Checklists</h2>
      <p className="mb-5 max-w-3xl text-[var(--br-muted)]">Daily task lists for each role. Pick a checklist.</p>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-5 max-sm:grid-cols-2 max-sm:gap-3">
        {CHECKLISTS.map((c) => (
          <Tile key={c.id} to={`/checklists/${c.id}`} name={c.name} desc={c.desc} icon={<ChecklistIcon />} soon={!c.live} badge={c.live ? undefined : 'Soon'} />
        ))}
      </div>
    </>
  )
}
