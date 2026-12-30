import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_MOBILE_SLOTS,
  loadMobileNavSlots,
  saveMobileNavSlots,
  subscribeMobileNavSlots,
} from './mobileNav'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const toastShowMock = vi.fn()

vi.mock('../app/AuthProvider', () => ({
  useAuth: () => ({
    profile: {
      id: 'u-a',
      role: 'a',
      display_name: 'Sunny',
      nickname: null,
      timezone: 'UTC',
      accent_theme: 'blush',
      notification_prefs: {},
    },
    settings: { site_name: 'Our Little Home', start_date: '2026-12-22', pet_name: 'Biscuit' },
    refresh: vi.fn(async () => undefined),
  }),
  markLocalProfileWrite: vi.fn(),
}))

vi.mock('../app/CornerData', () => ({
  useCornerData: () => ({
    data: { pet: null, unlockedItems: [] },
    refresh: vi.fn(async () => undefined),
  }),
}))

vi.mock('../app/ThemeProvider', () => ({
  useTheme: () => ({
    mode: 'light',
    setMode: vi.fn(),
    accent: 'blush',
    resolved: 'light',
    setAccent: vi.fn(),
  }),
}))

vi.mock('../app/Toast', () => ({
  useToast: () => ({ show: toastShowMock }),
}))

vi.mock('./supabase', () => ({
  supabase: {
    from: () => ({
      update: () => ({ eq: async () => ({ error: null }) }),
    }),
  },
}))

import { ThemeTab } from '../modules/settings/SettingsTabs'

describe('mobileNav slots', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    localStorage.clear()
    toastShowMock.mockClear()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it('loads defaults, persists updates, and notifies subscribers', () => {
    expect(loadMobileNavSlots('u-a')).toEqual([...DEFAULT_MOBILE_SLOTS])
    const listener = vi.fn()
    const unsub = subscribeMobileNavSlots(listener)

    saveMobileNavSlots('u-a', ['daily-notes', 'show-up', 'adventures'])
    expect(listener).toHaveBeenCalledTimes(1)
    expect(loadMobileNavSlots('u-a')).toEqual(['daily-notes', 'show-up', 'adventures'])

    unsub()
    saveMobileNavSlots('u-a', ['today', 'play-together', 'surprises'])
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('updates ThemeTab phone bottom bar dropdowns immediately and persists to localStorage', async () => {
    const listener = vi.fn()
    const unsub = subscribeMobileNavSlots(listener)

    await act(async () => {
      root.render(
        <MemoryRouter>
          <ThemeTab />
        </MemoryRouter>,
      )
    })

    const barSection = Array.from(container.querySelectorAll('section')).find((s) =>
      s.textContent?.includes('Phone bottom bar'),
    )!
    const selects = Array.from(barSection.querySelectorAll('select'))
    expect(selects).toHaveLength(3)
    expect(selects.map((s) => s.value)).toEqual(['today', 'reach-out', 'memories'])

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!
      setter.call(selects[1], 'daily-notes')
      selects[1].dispatchEvent(new Event('change', { bubbles: true }))
    })

    expect(selects[1].value).toBe('daily-notes')
    expect(loadMobileNavSlots('u-a')).toEqual(['today', 'daily-notes', 'memories'])
    expect(listener).toHaveBeenCalledTimes(1)
    expect(toastShowMock).toHaveBeenCalledWith({ message: 'Phone bottom bar updated ✨' })

    unsub()
  })
})
