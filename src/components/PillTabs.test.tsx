import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import type { ModuleDef } from '../app/moduleTypes'
import { PillTabs } from './PillTabs'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mockModule: ModuleDef = {
  id: 'settings',
  name: 'Settings',
  path: '/settings',
  emoji: '⚙️',
  blurb: 'Settings',
  tabs: [
    { id: 'profile', label: 'Profile', component: () => null },
    { id: 'notifications', label: 'Notifications', component: () => null },
    { id: 'theme', label: 'Theme', component: () => null },
    { id: 'security', label: 'Security', component: () => null },
    { id: 'backup', label: 'Backup & Export', component: () => null },
  ],
}

describe('PillTabs (S5)', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it('scrolls the active tab horizontally without calling scrollIntoView and renders edge fades when overflowing', async () => {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/settings/backup']}>
          <PillTabs module={mockModule} active="backup" />
        </MemoryRouter>,
      )
    })

    const nav = container.querySelector('nav')!
    const activeTab = nav.querySelector('[aria-current="page"]') as HTMLElement
    expect(activeTab.textContent).toBe('Backup & Export')

    // Simulate horizontal overflow and verify nav scrolls left without vertical scrollIntoView
    Object.defineProperty(nav, 'scrollWidth', { configurable: true, value: 600 })
    Object.defineProperty(nav, 'clientWidth', { configurable: true, value: 240 })
    Object.defineProperty(activeTab, 'offsetLeft', { configurable: true, value: 420 })
    Object.defineProperty(activeTab, 'offsetWidth', { configurable: true, value: 140 })

    const scrollIntoViewSpy = vi.fn()
    activeTab.scrollIntoView = scrollIntoViewSpy

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/settings/backup']}>
          <PillTabs module={mockModule} active="theme" />
        </MemoryRouter>,
      )
    })
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/settings/backup']}>
          <PillTabs module={mockModule} active="backup" />
        </MemoryRouter>,
      )
    })

    expect(scrollIntoViewSpy).not.toHaveBeenCalled()
    expect(nav.scrollLeft).toBeGreaterThan(0)
    expect(container.querySelector('.pill-tabs-fade-left')).not.toBeNull()
  })
})
