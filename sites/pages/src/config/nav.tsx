import type { ReactNode } from 'react'
import { DispatchIcon, DvicIcon, EdvIcon, FleetIcon, LateIcon, MorningIcon, OnboardingIcon, PeopleIcon, PlanningIcon, VanIcon } from '../components/Icons'

export interface Dept {
  id: string
  name: string
  desc: string
  to: string
  live: boolean
  icon: ReactNode
}

export const DEPARTMENTS: Dept[] = [
  { id: 'hr', name: 'Human Resources', desc: 'Hiring, attendance, coaching and employee records', to: '/hr', live: true, icon: <PeopleIcon /> },
  { id: 'fleet', name: 'Fleet', desc: 'Vans, inspections, repairs and insurance', to: '/fleet', live: true, icon: <FleetIcon /> },
  { id: 'onboarding', name: 'Onboarding', desc: 'New-hire paperwork, training and ride-alongs', to: '/onboarding', live: true, icon: <OnboardingIcon /> },
  { id: 'dispatch', name: 'Dispatch', desc: 'Daily roster, routes, rescues and call-outs', to: '/dispatch', live: true, icon: <DispatchIcon /> },
  { id: 'planning', name: 'Planning', desc: 'Schedules, forecasts and weekly planning', to: '/planning', live: true, icon: <PlanningIcon /> },
]

export const DISPATCH_TOOLS: Dept[] = [
  { id: 'board', name: 'Daily Dispatch Board', desc: 'The whole day in one place: roster, time off and backups, swaps, stamped route sheets and stand-up times', to: '/dispatch/board', live: true, icon: <DispatchIcon /> },
  { id: 'morning-count', name: 'VTO', desc: 'Route count, VTO spots and #VTO requests', to: '/dispatch/vto', live: true, icon: <MorningIcon /> },
  { id: 'dvic', name: 'DVIC 90-Second Compliance', desc: "Today's pre-trip inspections", to: '/dispatch/dvic', live: true, icon: <DvicIcon /> },
  { id: 'late-rts', name: 'Late RTS Risk', desc: "Possible sweeper areas, and who's at risk on the road", to: '/dispatch/late-rts', live: true, icon: <LateIcon /> },
  { id: 'edv-map', name: 'EDV Mileage Map', desc: "Today's EDV routes by planned miles, van charge and long-route picks", to: '/dispatch/edv-map', live: true, icon: <EdvIcon /> },
  { id: 'van-affinity', name: 'Van Affinity', desc: "Each driver's most-driven van for today's route type", to: '/dispatch/van-affinity', live: true, icon: <VanIcon /> },
  { id: 'love-letter', name: 'Love Letter Builder', desc: 'First and Last love letters, checked and ready to paste in Discord', to: '/dispatch/love-letter', live: true, icon: <MorningIcon /> },
  { id: 'reminders', name: 'Driver Reminders', desc: 'Text drivers about pickups, first-leg/hub and high-risk CDF stops', to: '/dispatch/reminders', live: true, icon: <LateIcon /> },
  { id: 'night-roster', name: 'Rostering', desc: "Build tomorrow's roster: EDV vs Gas by pace and van affinity, ORE, Nursery, Sweepers and BUDs", to: '/dispatch/night-roster', live: true, icon: <MorningIcon /> },
  { id: 'pace-check', name: 'Pace Check', desc: 'Drivers projected 1+ hour past 10 hours, with texts and a Discord post', to: '/dispatch/pace-check', live: true, icon: <LateIcon /> },
]

export const PLANNING_TOOLS = [
  { to: '/planning/offers', name: 'Offer Forecast', desc: 'How many job offers to make each week' },
  { to: '/planning/drivers', name: 'Driver Performance', desc: 'High-urgency drivers by severity, owners and follow-ups' },
  { to: '/planning/vans', name: 'Van Planning', desc: 'Van need, returns, forecast P&L and fleet history' },
]

export const HR_TOOLS = [
  { to: '/hr/swaps', name: 'Shift Swaps', desc: 'Approve or deny matched swaps from #shift-swaps' },
  { to: '/hr/writeups', name: 'Attendance Write Ups', desc: 'Approve call-out writeups before they go out in 9mo' },
  { to: '/hr/discord-flags', name: 'HR Flags', desc: 'Messages flagged from Discord for HR review' },
  { to: '/hr/termination', name: 'Termination Rationale', desc: 'Evidence PDF for a for-cause termination (unemployment claims)' },
]

export const FLEET_TOOLS = [
  { to: '/fleet/vehicle-flags', name: 'Vehicle Flags', desc: 'Vehicle issues flagged from Discord for Fleet review' },
  { to: '/fleet/pave', name: 'PAVE Damage', desc: 'Van condition grades, cheapest repairs to Fair, repair plans' },
]
