import { useLocation } from 'react-router-dom'
import { NotFoundPage } from '../../pages/ComingSoonPage'
import { toolForPath } from './catalog'
import { ToolFrame } from './ToolFrame'

export function ToolPage() {
  const { pathname } = useLocation()
  const tool = toolForPath(pathname)
  if (!tool) return <NotFoundPage />
  return <ToolFrame key={`${tool.file}:${tool.hash}`} tool={tool} />
}
