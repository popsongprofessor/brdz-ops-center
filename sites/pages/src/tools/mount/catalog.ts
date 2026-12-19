export interface MountedTool {
  file: string
  /** Hash the Squarespace block routes on, without the leading #. */
  hash: string
  title: string
  /** The block already has a both-stations view. */
  both?: boolean
}

const TOOLS: Record<string, MountedTool> = {
  '/dispatch/morning-count': { file: 'vto.html', hash: '/dispatch/morning-count', title: 'VTO' },
  '/dispatch/vto': { file: 'vto.html', hash: '/dispatch/vto', title: 'VTO' },
  '/dispatch/dvic': { file: 'dvic.html', hash: '/dispatch/dvic', title: 'DVIC 90-Second Compliance' },
  '/dispatch/late-rts': { file: 'late-rts.html', hash: '/dispatch/late-rts', title: 'Late RTS Risk' },
  '/dispatch/edv-map': { file: 'edv-map.html', hash: '/dispatch/edv-map', title: 'EDV Mileage Map' },
  '/dispatch/van-affinity': { file: 'van-affinity.html', hash: '/dispatch/van-affinity', title: 'Van Affinity' },
  '/dispatch/van-affinity-next': { file: 'van-affinity-next.html', hash: '/dispatch/van-affinity-next', title: 'Van Affinity (review)' },
  '/dispatch/love-letter': { file: 'love-letter.html', hash: '/dispatch/love-letter', title: 'Love Letter Builder' },
  '/dispatch/love-letter-next': { file: 'love-letter-next.html', hash: '/dispatch/love-letter-next', title: 'Love Letter (review)' },
  '/dispatch/reminders': { file: 'reminders.html', hash: '/dispatch/reminders', title: 'Driver Reminders' },
  '/dispatch/night-roster': { file: 'night-roster.html', hash: '/dispatch/night-roster', title: 'Rostering' },
  '/dispatch/night-roster-next': { file: 'night-roster-next.html', hash: '/dispatch/night-roster-next', title: 'Rostering (review)' },
  '/dispatch/pace-check': { file: 'late-rts.html', hash: '/dispatch/late-rts', title: 'Late RTS Risk' },   // Pace Check now lives on the Late RTS map (2026-12-19)
  '/planning/offers': { file: 'offers.html', hash: '/planning/offers', title: 'Offer Forecast' },
  '/planning/drivers': { file: 'drivers.html', hash: '/planning/drivers', title: 'Driver Performance', both: true },
  '/planning/vans': { file: 'vans.html', hash: '/planning/vans', title: 'Van Planning', both: true },
  '/hr/swaps': { file: 'hr.html', hash: '/hr/shift-swaps', title: 'Shift Swaps', both: true },
  '/hr/shift-swaps': { file: 'hr.html', hash: '/hr/shift-swaps', title: 'Shift Swaps', both: true },
  '/hr/writeups': { file: 'hr.html', hash: '/hr/writeups', title: 'Attendance Write Ups' },
  '/hr/write-ups': { file: 'hr.html', hash: '/hr/writeups', title: 'Attendance Write Ups' },
  '/hr/discord-flags': { file: 'hr.html', hash: '/hr/discord-flags', title: 'HR Flags' },
  '/hr/termination': { file: 'hr.html', hash: '/hr/termination', title: 'Termination Rationale' },
  '/onboarding/board': { file: 'onboarding.html', hash: '/onboarding/board', title: 'Pipeline Board' },
  '/onboarding/pipeline': { file: 'onboarding.html', hash: '/onboarding/board', title: 'Pipeline Board' },
  '/onboarding/settings': { file: 'onboarding.html', hash: '/onboarding/settings', title: 'Onboarding settings' },
  '/fleet/vehicle-flags': { file: 'vehicle-flags.html', hash: '/fleet/vehicle-flags', title: 'Vehicle Flags', both: true },
  '/fleet/pave': { file: 'pave.html', hash: '/fleet/pave-damage', title: 'PAVE Damage', both: true },
  '/fleet/pave-damage': { file: 'pave.html', hash: '/fleet/pave-damage', title: 'PAVE Damage', both: true },
}

export function toolForPath(pathname: string): MountedTool | null {
  if (TOOLS[pathname]) return TOOLS[pathname]
  if (pathname.startsWith('/onboarding/person/')) {
    const id = pathname.slice('/onboarding/person/'.length)
    return { file: 'onboarding.html', hash: `/onboarding/person/${id}`, title: 'Candidate' }
  }
  return null
}

/** Squarespace hash inside a tool iframe → React path. Null keeps the iframe in place. */
export function pathFromToolHash(hash: string): string | null {
  const path = (hash.startsWith('#') ? hash.slice(1) : hash).split('?')[0] || '/'
  if (path.startsWith('/onboarding/person/')) return path
  const aliases: Record<string, string> = {
    '/': '/',
    '/dispatch': '/dispatch',
    '/dispatch/morning-count': '/dispatch/morning-count',
    '/dispatch/vto': '/dispatch/vto',
    '/dispatch/dvic': '/dispatch/dvic',
    '/dispatch/late-rts': '/dispatch/late-rts',
    '/dispatch/edv-map': '/dispatch/edv-map',
    '/dispatch/van-affinity': '/dispatch/van-affinity',
    '/dispatch/van-affinity-next': '/dispatch/van-affinity-next',
    '/dispatch/love-letter': '/dispatch/love-letter',
    '/dispatch/love-letter-next': '/dispatch/love-letter-next',
    '/dispatch/reminders': '/dispatch/reminders',
    '/dispatch/night-roster': '/dispatch/night-roster',
    '/dispatch/night-roster-next': '/dispatch/night-roster-next',
    '/dispatch/pace-check': '/dispatch/pace-check',
    '/planning': '/planning',
    '/planning/offers': '/planning/offers',
    '/planning/drivers': '/planning/drivers',
    '/planning/vans': '/planning/vans',
    '/hr': '/hr',
    '/hr/swaps': '/hr/swaps',
    '/hr/shift-swaps': '/hr/swaps',
    '/hr/writeups': '/hr/writeups',
    '/hr/write-ups': '/hr/writeups',
    '/hr/discord-flags': '/hr/discord-flags',
    '/hr/termination': '/hr/termination',
    '/onboarding': '/onboarding',
    '/onboarding/board': '/onboarding/board',
    '/onboarding/pipeline': '/onboarding/pipeline',
    '/onboarding/flags': '/onboarding/board',
    '/onboarding/intake': '/onboarding/board',
    '/onboarding/offboard': '/onboarding/board',
    '/onboarding/settings': '/onboarding/settings',
    '/fleet': '/fleet',
    '/fleet/vehicle-flags': '/fleet/vehicle-flags',
    '/fleet/pave': '/fleet/pave',
    '/fleet/pave-damage': '/fleet/pave',
  }
  return aliases[path] ?? null
}
