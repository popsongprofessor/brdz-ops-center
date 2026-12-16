import { DEPARTMENTS } from '../config/nav'
import { useStation } from '../context/StationContext'
import { Crumbs, Tile } from '../components/ui'

export function ComingSoonPage({ deptId }: { deptId: string }) {
  const { label } = useStation()
  const dept = DEPARTMENTS.find((d) => d.id === deptId)
  const name = dept?.name ?? 'Department'
  return (
    <>
      <Crumbs items={[{ label: 'Home', to: '/' }, { label: name }]} />
      <h2 className="text-[22px] font-extrabold">{name} · {label}</h2>
      <p className="mb-5 max-w-3xl text-[var(--br-muted)]">Coming soon — migrating from Squarespace. This department will slot in beside Dispatch.</p>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-5 max-sm:grid-cols-2 max-sm:gap-3">
        <Tile name="More tools" desc="Coming soon — migrating from Squarespace" icon={<span className="text-lg font-extrabold">…</span>} soon />
      </div>
    </>
  )
}

export function NotFoundPage() {
  return (
    <>
      <Crumbs items={[{ label: 'Home', to: '/' }, { label: 'Not found' }]} />
      <h2 className="text-[22px] font-extrabold">That page is not in the Operations Center.</h2>
      <p className="mt-2 text-[var(--br-muted)]">Use Home to open a department.</p>
    </>
  )
}
