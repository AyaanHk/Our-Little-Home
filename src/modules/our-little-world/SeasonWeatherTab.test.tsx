import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { ToastProvider } from '../../app/Toast'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { authState, updateProfileMock, refreshAuthMock } = vi.hoisted(() => ({
  authState: {
    profile: {
      id: 'me',
      display_name: 'Sunny',
      nickname: null,
      timezone: 'Asia/Karachi',
      avatar: null,
      role: 'a' as const,
      first_login_at: '2026-12-01T00:00:00Z',
      names_chosen: true,
      weather_window: { enabled: true, city: 'Karachi', lat: 24.86, lng: 67.0 } as Record<string, unknown>,
    },
    other: {
      id: 'other',
      display_name: 'Moonie',
      nickname: null,
      timezone: 'UTC',
      avatar: null,
      role: 'b' as const,
      first_login_at: '2026-12-01T00:00:00Z',
      names_chosen: true,
      weather_window: { enabled: false } as Record<string, unknown>,
    },
  },
  updateProfileMock: vi.fn(),
  refreshAuthMock: vi.fn(async () => undefined),
}))

vi.mock('../../app/AuthProvider', () => ({
  useAuth: () => ({
    status: 'ready',
    profile: authState.profile,
    other: authState.other,
    settings: {
      id: 's1',
      site_name: 'Our Little Corner',
      start_date: '2026-12-01',
      pet_species: 'puppy',
      pet_name: 'Biscuit',
      theme_defaults: {},
    },
    refresh: refreshAuthMock,
    signOut: async () => undefined,
  }),
}))

vi.mock('../../app/CornerData', () => ({
  useCornerData: () => ({
    data: {
      day: '2026-12-14',
      moods: [
        { author_id: 'me', orb_color: 'sky', orb_shape: 'cloud', note: null, weather: 'rainy', battery: 60, battery_note: null },
        { author_id: 'other', orb_color: 'butter', orb_shape: 'round', note: null, weather: 'sunny', battery: 70, battery_note: null },
      ],
    },
    loading: false,
    failed: false,
    refresh: async () => undefined,
  }),
}))

vi.mock('../../lib/supabase', () => ({
  isConfigured: true,
  supabase: {
    from: (table: string) => ({
      update: (patch: Record<string, unknown>) => ({
        eq: (col: string, id: string) => {
          updateProfileMock(table, patch, col, id)
          return Promise.resolve({ error: null })
        },
      }),
    }),
  },
}))

import { SeasonWeatherTab } from './SeasonWeatherTab'

describe('SeasonWeatherTab', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    authState.profile.weather_window = { enabled: true, city: 'Karachi', lat: 24.86, lng: 67.0 }
    authState.other.weather_window = { enabled: false }
    updateProfileMock.mockReset()
    refreshAuthMock.mockClear()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  async function renderTab() {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <ToastProvider>
            <SeasonWeatherTab />
          </ToastProvider>
        </MemoryRouter>,
      )
    })
  }

  it('shows time of day, season, shared weather in the SVG, warm timezone label, and per-person opt-in notice', async () => {
    await renderTab()

    const svg = container.querySelector('svg[data-day-part]')
    expect(svg).toBeTruthy()
    expect(svg?.getAttribute('data-weather')).toBe('rainy')
    expect(svg?.getAttribute('data-season')).toMatch(/winter|spring|summer|autumn/)
    expect(container.textContent).toContain('Karachi sky 🌙')
    expect(container.textContent).toContain('live local weather turns on once Moonie opts in too')
  })

  it('preserves in-progress typing across profile refreshes and saves to profiles.weather_window', async () => {
    await renderTab()

    const cityInput = container.querySelector('input[placeholder="Karachi"]') as HTMLInputElement
    expect(cityInput.value).toBe('Karachi')

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      setter?.call(cityInput, 'Islamabad')
      cityInput.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(cityInput.value).toBe('Islamabad')

    // Simulate background profile refresh with a new object reference
    authState.profile = {
      ...authState.profile,
      weather_window: { enabled: true, city: 'Karachi', lat: 24.86, lng: 67.0 },
    }
    await renderTab()
    expect(cityInput.value).toBe('Islamabad')

    // Submitting saves per-person preference to `profiles`
    const form = container.querySelector('form') as HTMLFormElement
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    expect(updateProfileMock).toHaveBeenCalledWith(
      'profiles',
      { weather_window: { enabled: true, city: 'Islamabad', lat: 24.86, lng: 67 } },
      'id',
      'me',
    )
  })
})
