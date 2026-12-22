import { Navigate, BrowserRouter, Route, Routes } from 'react-router-dom'
import { HashRedirect } from './components/HashRedirect'
import { Shell } from './components/Shell'
import { StationProvider } from './context/StationContext'
import { NotFoundPage } from './pages/ComingSoonPage'
import { DispatchPage } from './pages/DispatchPage'
import { FleetPage } from './pages/FleetPage'
import { HomePage } from './pages/HomePage'
import { HrPage } from './pages/HrPage'
import { OnboardingPage } from './pages/OnboardingPage'
import { PlanningPage } from './pages/PlanningPage'
import { ToolPage } from './tools/mount/ToolPage'
import { DispatchBoardPage } from './tools/dispatch-board/DispatchBoardPage'
import { SafetyPage } from './tools/safety/SafetyPage'
import { ChecklistPage } from './tools/checklists/ChecklistPage'
import { ChecklistsPage } from './tools/checklists/ChecklistsPage'

export function AppRoutes() {
  return (
    <StationProvider>
      <HashRedirect />
      <Routes>
        <Route element={<Shell />}>
          <Route index element={<HomePage />} />
          <Route path="dispatch" element={<DispatchPage />} />
          <Route path="dispatch/board" element={<DispatchBoardPage />} />
          <Route path="dispatch/checklists" element={<Navigate to="/checklists" replace />} />
          <Route path="dispatch/:tool" element={<ToolPage />} />
          <Route path="planning" element={<PlanningPage />} />
          <Route path="planning/:tool" element={<ToolPage />} />
          <Route path="hr" element={<HrPage />} />
          <Route path="hr/safety" element={<SafetyPage />} />
          <Route path="hr/:tool" element={<ToolPage />} />
          <Route path="onboarding" element={<OnboardingPage />} />
          <Route path="onboarding/flags" element={<Navigate to="/onboarding/board" replace />} />
          <Route path="onboarding/intake" element={<Navigate to="/onboarding/board" replace />} />
          <Route path="onboarding/offboard" element={<Navigate to="/onboarding/board" replace />} />
          <Route path="onboarding/person/:id" element={<ToolPage />} />
          <Route path="onboarding/:tool" element={<ToolPage />} />
          <Route path="checklists" element={<ChecklistsPage />} />
          <Route path="checklists/:list" element={<ChecklistPage />} />
          <Route path="fleet" element={<FleetPage />} />
          <Route path="fleet/:tool" element={<ToolPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </StationProvider>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  )
}
