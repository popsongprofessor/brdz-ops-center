// Stand-alone preview of the Safety Downgrades draft (sample data): npx vite build --config preview/safety/vite.config.ts
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import './preview.css'
import { Shell } from '../../src/components/Shell'
import { StationProvider } from '../../src/context/StationContext'
import { SafetyDemo } from '../../src/tools/safety/SafetyPage'

try { if (!localStorage.getItem('brdzStationScope')) localStorage.setItem('brdzStationScope', 'BOTH') } catch { /* blocked */ }

createRoot(document.getElementById('root')!).render(
  <MemoryRouter initialEntries={['/hr/safety']}>
    <StationProvider><Routes><Route element={<Shell />}><Route path="*" element={<SafetyDemo />} /></Route></Routes></StationProvider>
  </MemoryRouter>,
)
