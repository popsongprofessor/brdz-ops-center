import type { ReactNode } from 'react'

export function Icon({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="size-full">
      {children}
    </svg>
  )
}

export function PeopleIcon() {
  return <Icon><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></Icon>
}
export function FleetIcon() {
  return <Icon><path d="M10 17h4V5H2v12h3" /><path d="M14 8h4l4 4v5h-3" /><circle cx="7.5" cy="17.5" r="2.5" /><circle cx="16.5" cy="17.5" r="2.5" /></Icon>
}
export function OnboardingIcon() {
  return <Icon><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><line x1="19" y1="8" x2="19" y2="14" /><line x1="22" y1="11" x2="16" y2="11" /></Icon>
}
export function DispatchIcon() {
  return <Icon><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" /><circle cx="12" cy="10" r="3" /></Icon>
}
export function PlanningIcon() {
  return <Icon><rect x="3" y="4" width="18" height="18" rx="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" /></Icon>
}
export function SoonIcon() {
  return <Icon><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></Icon>
}
export function MorningIcon() {
  return <Icon><path d="M8 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h3" /><path d="M16 4h2a2 2 0 0 1 2 2v4" /><rect x="8" y="2" width="8" height="4" rx="1" /><path d="M8 11l1.5 1.5 3-3" /><path d="M8 15h4" /><path d="M12 20v-5h5l2.5 2.5V20h-1" /><circle cx="14.5" cy="20" r="1" /><circle cx="18.5" cy="20" r="1" /></Icon>
}
export function DvicIcon() {
  return <Icon><path d="M9 11l3 3L22 4" /><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" /></Icon>
}
export function LateIcon() {
  return <Icon><polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6" /><line x1="8" y1="2" x2="8" y2="18" /><line x1="16" y1="6" x2="16" y2="22" /></Icon>
}
export function EdvIcon() {
  return <Icon><path d="M13 2 4 14h7l-1 8 9-12h-7z" /></Icon>
}
export function VanIcon() {
  return <Icon><rect x="1" y="6" width="14" height="10" rx="1" /><path d="M15 9h4l3 3v4h-7z" /><circle cx="5.5" cy="18" r="2" /><circle cx="18.5" cy="18" r="2" /></Icon>
}
export function ChecklistIcon() {
  return <Icon><path d="M9 6h11" /><path d="M9 12h11" /><path d="M9 18h11" /><path d="M3 6l1.5 1.5L7 5" /><path d="M3 12l1.5 1.5L7 11" /><path d="M3 18l1.5 1.5L7 17" /></Icon>
}
