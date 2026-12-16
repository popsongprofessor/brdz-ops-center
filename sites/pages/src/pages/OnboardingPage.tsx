import { useStation } from '../context/StationContext'
import { OnboardingIcon } from '../components/Icons'
import { Crumbs, Tile } from '../components/ui'

export function OnboardingPage() {
  const { label } = useStation()
  return (
    <>
      <Crumbs items={[{ label: 'Home', to: '/' }, { label: 'Onboarding' }]} />
      <h2 className="text-[22px] font-extrabold">Onboarding · {label}</h2>
      <p className="mb-5 max-w-3xl text-[var(--br-muted)]">The pipeline. Candidate records use the Onboarding PIN.</p>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-5 max-sm:grid-cols-2 max-sm:gap-3">
        <Tile to="/onboarding/pipeline" name="Pipeline Board" desc="Every candidate by step: Cortex, paperwork, onboarding" icon={<OnboardingIcon />} badge="Coming soon" />
      </div>
    </>
  )
}
