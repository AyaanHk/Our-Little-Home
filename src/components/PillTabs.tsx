import { NavLink } from 'react-router-dom'
import type { ModuleDef } from '../app/moduleTypes'

export function PillTabs({ module, active }: { module: ModuleDef; active: string }) {
  return (
    <nav aria-label={`${module.name} sections`} className="-mx-4 overflow-x-auto px-4">
      <ul className="flex gap-2 pb-1">
        {module.tabs.map((tab) => (
          <li key={tab.id}>
            <NavLink
              to={`${module.path}/${tab.id}`}
              className="pill-tab bg-card2"
              aria-current={tab.id === active ? 'page' : undefined}
            >
              {tab.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}
