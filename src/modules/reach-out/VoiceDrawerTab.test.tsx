import { act } from 'react'
import { createRoot } from 'react-dom/client'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { updateMock, deleteMock, rpcMock, signedUrlMock, removeStorageMock, rowsState, refreshMock, showMock } = vi.hoisted(
  () => ({
    updateMock: vi.fn(),
    deleteMock: vi.fn(),
    rpcMock: vi.fn(async () => ({ data: { listened_at: '2026-12-16T10:00:00Z', play_count: 1 }, error: null })),
    signedUrlMock: vi.fn(async () => ({ data: { signedUrl: 'https://signed.example/clip.webm' }, error: null })),
    removeStorageMock: vi.fn(async () => ({ error: null })),
    rowsState: {
      rows: [
        {
          id: 'v1',
          created_at: '2026-12-16T09:00:00Z',
          from_id: 'other',
          to_id: 'me',
          storage_path: 'other/clip1.webm',
          duration_s: 24,
          caption: 'Morning hello',
          favorited: false,
        },
        {
          id: 'v2',
          created_at: '2026-12-16T08:00:00Z',
          from_id: 'me',
          to_id: 'other',
          storage_path: 'me/clip2.webm',
          duration_s: 12,
          caption: 'Goodnight',
          favorited: true,
        },
      ],
    },
    refreshMock: vi.fn(async () => undefined),
    showMock: vi.fn(),
  }),
)

vi.mock('../../app/AuthProvider', () => ({
  useAuth: () => ({
    profile: { id: 'me', display_name: 'Sunny', nickname: null, timezone: 'UTC', avatar: null, role: 'a', first_login_at: null, names_chosen: true },
    other: { id: 'other', display_name: 'Moonie', nickname: 'Moonbeam', timezone: 'UTC', avatar: null, role: 'b', first_login_at: null, names_chosen: true },
  }),
}))

vi.mock('../../app/CornerData', () => ({
  useRealtimeTables: () => undefined,
  useCornerData: () => ({ data: null, loading: false, failed: false, realtimeConnected: true, realtimeTick: 0, otherOnline: false, refresh: refreshMock }),
}))

vi.mock('../../app/Toast', () => ({
  useToast: () => ({ show: showMock }),
}))

vi.mock('../../lib/notifications', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/notifications')>()
  return {
    ...actual,
    sendPushNotice: vi.fn(async () => undefined),
  }
})

vi.mock('../../lib/supabase', () => ({
  supabase: {
    rpc: rpcMock,
    from: () => ({
      select: () => ({
        order: () => ({
          limit: () => Promise.resolve({ data: rowsState.rows, error: null }),
        }),
      }),
      update: (patch: unknown) => {
        updateMock(patch)
        return { eq: () => Promise.resolve({ error: null }) }
      },
      delete: () => ({
        eq: (_col: string, id: string) => {
          deleteMock(id)
          return Promise.resolve({ error: null })
        },
      }),
    }),
    storage: {
      from: () => ({
        createSignedUrl: signedUrlMock,
        remove: removeStorageMock,
      }),
    },
  },
}))

import { VoiceDrawerTab } from './VoiceDrawerTab'

describe('VoiceDrawerTab', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    updateMock.mockReset()
    deleteMock.mockReset()
    rpcMock.mockClear()
    signedUrlMock.mockClear()
    removeStorageMock.mockClear()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it('falls back cleanly without MediaRecorder, loads signed audio on demand, toggles favourite, and deletes own note + file', async () => {
    await act(async () => {
      root.render(<VoiceDrawerTab />)
    })

    // In jsdom MediaRecorder is undefined, so fallback file input appears gracefully
    expect(container.querySelector('input[type="file"][accept="audio/*"]')).not.toBeNull()
    expect(container.textContent).toContain('Moonbeam')
    expect(container.textContent).toContain('0:24')
    expect(container.textContent).toContain('Morning hello')

    // Signed URL is requested on demand when Play is clicked
    const listenBtns = Array.from(container.querySelectorAll('button')).filter(
      (b) => b.getAttribute('aria-label') === 'Play voice note',
    )
    expect(listenBtns).toHaveLength(2)
    await act(async () => {
      ;(listenBtns[0] as HTMLButtonElement).click()
    })
    expect(signedUrlMock).toHaveBeenCalledWith('other/clip1.webm', 3600)
    expect(container.querySelector('audio[src="https://signed.example/clip.webm"]')).not.toBeNull()

    // Favorite toggle
    const favBtn = container.querySelector('button[aria-label="Save voice note"]') as HTMLButtonElement
    await act(async () => {
      favBtn.click()
    })
    expect(updateMock).toHaveBeenCalledWith({ favorited: true })

    // Delete own voice note removes DB row and storage file
    const delBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Delete') as HTMLButtonElement
    await act(async () => {
      delBtn.click()
    })
    const confirmBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent === 'Yes, delete',
    ) as HTMLButtonElement
    await act(async () => {
      confirmBtn.click()
    })
    expect(deleteMock).toHaveBeenCalledWith('v2')
    expect(removeStorageMock).toHaveBeenCalledWith(['me/clip2.webm'])
  })

  it('shows cassette waveform & New badge, marks played via RPC on audio play, and re-signs once on audio error', async () => {
    await act(async () => {
      root.render(<VoiceDrawerTab />)
    })

    // Unplayed badge for received clip v1 and deterministic waveform bars
    expect(container.querySelector('[data-unplayed="true"]')).not.toBeNull()
    expect(container.querySelectorAll('.waveform-bar').length).toBeGreaterThanOrEqual(24)

    const listenBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.getAttribute('aria-label') === 'Play voice note',
    ) as HTMLButtonElement
    await act(async () => {
      listenBtn.click()
    })

    const audio = container.querySelector('audio') as HTMLAudioElement
    expect(audio).not.toBeNull()

    await act(async () => {
      audio.dispatchEvent(new Event('play'))
    })
    expect(rpcMock).toHaveBeenCalledWith('mark_voice_note_played', { p_note: 'v1' })

    // Expired signed URL triggers one automatic re-sign on audio error
    await act(async () => {
      audio.dispatchEvent(new Event('error'))
    })
    expect(signedUrlMock).toHaveBeenCalledTimes(2)
  })
})
