import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { AppRoutes } from '../App'
import { btn, btnPrimary } from '../components/ui'
import { pathFromToolHash, toolForPath } from '../tools/mount/catalog'

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  )
}

describe('app shell', () => {
  it('shows the homepage departments and leaves Onboarding off the landing tiles', () => {
    renderAt('/')
    expect(screen.getByRole('link', { name: /Dispatch/ })).toHaveAttribute('href', '/dispatch')
    for (const name of ['Human Resources', 'Fleet', 'Dispatch', 'Planning']) {
      expect(screen.getByRole('link', { name: new RegExp(name) })).toBeInTheDocument()
    }
    expect(screen.queryByRole('link', { name: /Onboarding/ })).not.toBeInTheDocument()
  })

  it('lists the Dispatch tools', async () => {
    const user = userEvent.setup()
    renderAt('/')
    await user.click(screen.getByRole('link', { name: /Dispatch/ }))
    for (const name of ['DVIC 90-Second Compliance', 'Late RTS Risk', 'EDV Mileage Map', 'Love Letter Builder', 'Driver Reminders', 'Pace Check']) {
      expect(screen.getByRole('link', { name: new RegExp(name) })).toBeInTheDocument()
    }
    expect(screen.getByRole('link', { name: /Daily Dispatch Board/ })).toHaveAttribute('href', '/dispatch/board')
    for (const gone of [/^VTO/, /Van Affinity/, /Rostering/]) expect(screen.queryByRole('link', { name: gone })).not.toBeInTheDocument()
  })

  it('labels Attendance Write Ups on the HR hub and keeps the writeups route', () => {
    renderAt('/hr')
    const tile = screen.getByRole('link', { name: /Attendance Write Ups/ })
    expect(tile).toHaveAttribute('href', '/hr/writeups')
    expect(screen.queryByRole('link', { name: /Write-Ups/ })).not.toBeInTheDocument()
    expect(toolForPath('/hr/writeups')?.title).toBe('Attendance Write Ups')
    expect(toolForPath('/hr/write-ups')?.title).toBe('Attendance Write Ups')
    const flags = screen.getByRole('link', { name: /HR Flags/ })
    expect(flags).toHaveAttribute('href', '/hr/discord-flags')
    expect(screen.queryByRole('link', { name: /Discord Flags/ })).not.toBeInTheDocument()
    expect(toolForPath('/hr/discord-flags')?.title).toBe('HR Flags')
    expect(toolForPath('/hr/discord-flags')?.both).toBeFalsy()
  })

  it('marks Pipeline Board coming soon and keeps it clickable', () => {
    renderAt('/onboarding')
    const tile = screen.getByRole('link', { name: /Pipeline Board/ })
    expect(tile).toHaveAttribute('href', '/onboarding/pipeline')
    expect(tile).toHaveTextContent('Coming soon')
  })

  it('keeps the station toggle on Planning', async () => {
    const user = userEvent.setup()
    renderAt('/planning')
    expect(screen.getByRole('heading', { name: /Planning · DII4/ })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Offer Forecast/ })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'DII5' }))
    expect(screen.getByRole('heading', { name: /Planning · DII5/ })).toBeInTheDocument()
  })
})

describe('mounted tools', () => {
  it('keeps primary and secondary button colors on separate class lists', () => {
    expect(btn).toContain('bg-white')
    expect(btn).not.toContain('bg-[var(--br-red)]')
    expect(btnPrimary).toContain('bg-[var(--br-red)]')
    expect(btnPrimary).toContain('text-white')
    expect(btnPrimary).not.toContain('bg-white')
  })

  it('opens the review tools by direct link and keeps them off the homepage', () => {
    const { unmount } = renderAt('/dispatch/night-roster-next')
    const night = screen.getByTitle('Rostering (review)')
    expect(night.getAttribute('src')).toContain('/tools/night-roster-next.html')
    expect(night.getAttribute('src')).toContain('#/dispatch/night-roster-next')
    unmount()
    const affinityPage = renderAt('/dispatch/van-affinity-next')
    const affinity = affinityPage.getByTitle('Van Affinity (review)')
    expect(affinity.getAttribute('src')).toContain('/tools/van-affinity-next.html')
    expect(affinity.getAttribute('src')).toContain('#/dispatch/van-affinity-next')
    affinityPage.unmount()
    const letterPage = renderAt('/dispatch/love-letter-next')
    const letter = letterPage.getByTitle('Love Letter (review)')
    expect(letter.getAttribute('src')).toContain('/tools/love-letter-next.html')
    expect(letter.getAttribute('src')).toContain('#/dispatch/love-letter-next')
    letterPage.unmount()
    const home = renderAt('/')
    expect(home.queryByRole('link', { name: /Rostering \(review\)/ })).not.toBeInTheDocument()
    expect(home.queryByRole('link', { name: /Van Affinity \(review\)/ })).not.toBeInTheDocument()
    expect(home.queryByRole('link', { name: /Love Letter \(review\)/ })).not.toBeInTheDocument()
  })

  it('opens each live tool in its Squarespace block', () => {
    const cases: [string, string, string][] = [
      ['/dispatch/morning-count', 'vto.html', '#/dispatch/morning-count'],
      ['/dispatch/vto', 'vto.html', '#/dispatch/vto'],
      ['/dispatch/reminders', 'reminders.html', '#/dispatch/reminders'],
      ['/dispatch/night-roster', 'night-roster.html', '#/dispatch/night-roster'],
      ['/dispatch/night-roster-next', 'night-roster-next.html', '#/dispatch/night-roster-next'],
      ['/dispatch/van-affinity-next', 'van-affinity-next.html', '#/dispatch/van-affinity-next'],
      ['/dispatch/pace-check', 'pace-check.html', '#/dispatch/pace-check'],
      ['/planning/drivers', 'drivers.html', '#/planning/drivers'],
      ['/hr/swaps', 'hr.html', '#/hr/shift-swaps'],
      ['/onboarding/board', 'onboarding.html', '#/onboarding/board'],
      ['/fleet/pave', 'pave.html', '#/fleet/pave-damage'],
    ]
    for (const [path, file, hash] of cases) {
      const { unmount } = renderAt(path)
      const frame = screen.getByTitle(/./)
      expect(frame.tagName).toBe('IFRAME')
      expect(frame).toHaveAttribute('src', expect.stringContaining(`/tools/${file}`))
      expect(frame.getAttribute('src')).toContain(hash)
      unmount()
    }
  })

  it('remounts the open tool when the header station changes', async () => {
    localStorage.setItem('brdzStation', 'DII4')
    const user = userEvent.setup()
    renderAt('/dispatch/reminders')
    const first = screen.getByTitle('Driver Reminders')
    expect(first.getAttribute('src')).toContain('station=DII4')
    await user.click(screen.getByRole('button', { name: 'DII5' }))
    const next = screen.getByTitle('Driver Reminders')
    expect(next.getAttribute('src')).toContain('station=DII5')
    expect(next).not.toBe(first)
    expect(localStorage.getItem('brdzStation')).toBe('DII5')
    expect(localStorage.getItem('brdzStationScope')).toBe('DII5')
  })

  it('hides Both on a single-station tool and keeps it on a multi-station tool', async () => {
    localStorage.setItem('brdzStation', 'DII4')
    localStorage.setItem('brdzStationScope', 'BOTH')
    const user = userEvent.setup()
    const { unmount } = renderAt('/dispatch/reminders')
    expect(screen.queryByRole('button', { name: 'Both' })).not.toBeInTheDocument()
    expect(screen.queryByText(/one station at a time/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'DII4' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: 'DII5' }))
    expect(localStorage.getItem('brdzStation')).toBe('DII5')
    expect(localStorage.getItem('brdzStationScope')).toBe('DII5')
    unmount()
    localStorage.setItem('brdzStationScope', 'BOTH')
    const flags = renderAt('/fleet/vehicle-flags')
    expect(screen.getByRole('button', { name: 'Both' })).toHaveAttribute('aria-pressed', 'true')
    flags.unmount()
    renderAt('/')
    expect(screen.getByRole('button', { name: 'Both' })).toBeInTheDocument()
    expect(toolForPath('/hr/shift-swaps')?.both).toBe(true)
    expect(toolForPath('/hr/swaps')?.both).toBe(true)
    expect(toolForPath('/hr/writeups')?.both).toBeFalsy()
    expect(toolForPath('/hr/write-ups')?.both).toBeFalsy()
    expect(toolForPath('/hr/discord-flags')?.both).toBeFalsy()
    expect(toolForPath('/hr/termination')?.both).toBeFalsy()
  })

  it('sends old onboarding links to the pipeline', () => {
    renderAt('/onboarding/flags')
    expect(screen.getByTitle('Pipeline Board')).toBeInTheDocument()
  })

  it('maps tool hashes back to shell routes', () => {
    expect(pathFromToolHash('#/hr/shift-swaps')).toBe('/hr/swaps')
    expect(pathFromToolHash('#/fleet/pave-damage')).toBe('/fleet/pave')
    expect(pathFromToolHash('#/onboarding/flags')).toBe('/onboarding/board')
    expect(pathFromToolHash('#/dispatch/pace-check')).toBe('/dispatch/pace-check')
    expect(pathFromToolHash('#/dispatch/night-roster')).toBe('/dispatch/night-roster')
    expect(pathFromToolHash('#/dispatch/night-roster-next')).toBe('/dispatch/night-roster-next')
    expect(pathFromToolHash('#/dispatch/van-affinity-next')).toBe('/dispatch/van-affinity-next')
    expect(pathFromToolHash('#/dispatch/love-letter-next')).toBe('/dispatch/love-letter-next')
  })
})
