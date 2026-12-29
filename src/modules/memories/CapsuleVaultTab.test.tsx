import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const {
  authState,
  fromMock,
  rpcMock,
  storageUploadMock,
  storageRemoveMock,
  signedUrlMock,
  toastShowMock,
  refreshMock,
  voiceState,
} = vi.hoisted(() => ({
  authState: {
    profile: { id: 'me', display_name: 'Sunny', nickname: null, timezone: 'UTC', avatar: null, role: 'a' as const, first_login_at: null, names_chosen: true },
    other: { id: 'other', display_name: 'Moonie', nickname: null, timezone: 'UTC', avatar: null, role: 'b' as const, first_login_at: null, names_chosen: true } as Record<string, unknown> | null,
    settings: { id: 's1', site_name: 'Our Little Home', start_date: '2025-01-01', pet_species: 'puppy', pet_name: 'Biscuit' },
  },
  fromMock: vi.fn(),
  rpcMock: vi.fn(),
  storageUploadMock: vi.fn(async () => ({ error: null })),
  storageRemoveMock: vi.fn(async () => ({ error: null })),
  signedUrlMock: vi.fn(async () => ({ data: { signedUrl: 'https://example.test/signed' }, error: null })),
  toastShowMock: vi.fn(),
  refreshMock: vi.fn(async () => undefined),
  voiceState: {
    recording: false,
    requesting: false,
    elapsedSec: 0,
    clip: null as { blob: Blob; url: string; durationSec: number; mimeType: string } | null,
    error: '',
    announcement: '',
    supported: true,
    startRecording: vi.fn(async () => undefined),
    stopRecording: vi.fn(),
    clearClip: vi.fn(),
    setClipFromFile: vi.fn(async () => undefined),
  },
}))

vi.mock('../../app/AuthProvider', () => ({ useAuth: () => authState }))
vi.mock('../../app/CornerData', () => ({
  useCornerData: () => ({ refresh: refreshMock, tableTicks: {} }),
  useRealtimeTables: () => undefined,
}))
vi.mock('../../app/Toast', () => ({ useToast: () => ({ show: toastShowMock }) }))
vi.mock('../../lib/notifications', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/notifications')>()
  return {
    ...actual,
    sendPushNotice: vi.fn(async () => undefined),
    dismissLocalNotification: vi.fn(async () => undefined),
  }
})
vi.mock('../../lib/useVoiceRecorder', () => ({ useVoiceRecorder: () => voiceState }))
vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: fromMock,
    rpc: rpcMock,
    storage: {
      from: () => ({
        upload: storageUploadMock,
        remove: storageRemoveMock,
        createSignedUrl: signedUrlMock,
      }),
    },
  },
}))

import { CapsuleVaultTab } from './CapsuleVaultTab'

describe('CapsuleVaultTab', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    authState.other = { id: 'other', display_name: 'Moonie', nickname: null, timezone: 'UTC', avatar: null, role: 'b', first_login_at: null, names_chosen: true }
    voiceState.error = ''
    voiceState.clip = null
    fromMock.mockReset()
    rpcMock.mockReset()
    storageRemoveMock.mockClear()
    toastShowMock.mockClear()
    refreshMock.mockClear()
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it('renders Ready, Locked, and Opened capsules, unseals a ready capsule, edits/removes attachments within 30m, and deletes own sealed capsule', async () => {
    const pastIso = new Date(Date.now() - 3_600_000).toISOString()
    const recentIso = new Date(Date.now() - 5 * 60_000).toISOString()
    const oldSealedIso = new Date(Date.now() - 45 * 60_000).toISOString()
    const futureIso = new Date(Date.now() + 5 * 86_400_000).toISOString()
    const updates: Array<Record<string, unknown>> = []
    const deletes: string[] = []

    const rows = [
      { id: 'c-ready', created_at: pastIso, author_id: 'other', to: 'a', title: 'Open me!', body: 'Hidden treasure', photo_path: null, voice_path: null, unlock_at: pastIso, opened_at: null },
      { id: 'c-own-locked', created_at: recentIso, author_id: 'me', to: 'b', title: 'My sealed note', body: 'Shh', photo_path: 'capsules/me/p.webp', voice_path: 'capsules/me/v.webm', unlock_at: futureIso, opened_at: null },
      { id: 'c-own-old', created_at: oldSealedIso, author_id: 'me', to: 'b', title: 'Locked forever', body: 'Too late', photo_path: null, voice_path: null, unlock_at: futureIso, opened_at: null },
      { id: 'c-opened', created_at: pastIso, author_id: 'other', to: 'both', title: 'Old memory', body: 'Warm words from the past', photo_path: null, voice_path: 'capsules/other/v.webm', unlock_at: pastIso, opened_at: pastIso },
    ]

    rpcMock.mockResolvedValue({
      data: [{ id: 'c-mystery', author_id: 'other', to: 'both', unlock_at: futureIso }],
      error: null,
    })

    fromMock.mockImplementation(() => ({
      select: () => ({
        order: () => ({
          limit: async () => ({ data: rows, error: null }),
        }),
      }),
      update: (patch: Record<string, unknown>) => ({
        eq: async (_col: string, id: string) => {
          updates.push({ id, ...patch })
          return { error: null }
        },
      }),
      delete: () => ({
        eq: (_col: string, id: string) => {
          deletes.push(id)
          const p = Promise.resolve({ error: null })
          return Object.assign(p, {
            select: async () => ({ data: [{ id }], error: null }),
          })
        },
      }),
    }))

    await act(async () => {
      root.render(<CapsuleVaultTab />)
    })

    expect(container.textContent).toContain('Ready to open')
    expect(container.textContent).toContain('Open me!')
    expect(container.textContent).toContain('Locked countdowns')
    expect(container.textContent).toContain('My sealed note')
    expect(container.textContent).toContain('Editable for')
    expect(container.textContent).toContain('Locked forever')
    expect(container.textContent).toContain('Sealed until unlock')
    expect(container.textContent).toContain('Mystery capsule')
    expect(container.textContent).toContain('Opened archive')
    // Archive card stays minimal (content opens in popup, not inline)
    expect(container.textContent).toContain('Old memory')
    expect(container.textContent).toContain('Tap to read')
    expect(container.textContent).not.toContain('Warm words from the past')

    // Only the recent capsule has Edit / Delete buttons (the 45m-old one is locked).
    expect(Array.from(container.querySelectorAll('button')).filter((b) => b.textContent?.includes('Edit capsule'))).toHaveLength(1)
    expect(Array.from(container.querySelectorAll('button')).filter((b) => b.textContent?.includes('Delete sealed capsule'))).toHaveLength(1)

    const unsealBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Unseal capsule'),
    )!
    await act(async () => {
      unsealBtn.click()
    })
    expect(updates.some((u) => u.id === 'c-ready' && typeof u.opened_at === 'string')).toBe(true)

    // Unsealing immediately opens the reveal popup with the capsule's content
    const unsealDialog = document.body.querySelector('[role="dialog"]')!
    expect(unsealDialog).not.toBeNull()
    expect(unsealDialog.textContent).toContain('Time capsule unsealed!')
    expect(unsealDialog.textContent).toContain('Hidden treasure')
    expect(unsealDialog.textContent).toContain('Keep in archive')

    const keepBtn = Array.from(unsealDialog.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Keep in archive'),
    )!
    await act(async () => {
      keepBtn.click()
    })
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()

    // Clicking an archived capsule opens its content popup with voice clip controls
    const archiveBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Old memory'),
    )!
    await act(async () => {
      archiveBtn.click()
    })
    const archiveDialog = document.body.querySelector('[role="dialog"]')!
    expect(archiveDialog).not.toBeNull()
    expect(archiveDialog.textContent).toContain('Warm words from the past')
    expect(archiveDialog.textContent).toContain('Play voice clip')

    const closeArchiveBtn = Array.from(archiveDialog.querySelectorAll('button')).find(
      (b) => b.textContent === 'Close',
    )!
    await act(async () => {
      closeArchiveBtn.click()
    })
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()

    // Edit recent sealed capsule & remove both attachments (DB null + Storage remove)
    const editBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Edit capsule'),
    )!
    await act(async () => {
      editBtn.click()
    })
    const dialog = document.body.querySelector('[role="dialog"]')!
    const removePhotoBtn = Array.from(dialog.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Remove photo'),
    )!
    const removeVoiceBtn = Array.from(dialog.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Remove voice clip'),
    )!
    await act(async () => {
      removePhotoBtn.click()
      removeVoiceBtn.click()
    })
    const saveBtn = Array.from(dialog.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Save changes'),
    )!
    await act(async () => {
      saveBtn.click()
    })
    expect(updates.some((u) => u.id === 'c-own-locked' && u.photo_path === null && u.voice_path === null)).toBe(true)
    expect(storageRemoveMock).toHaveBeenCalledWith(['capsules/me/p.webp'])
    expect(storageRemoveMock).toHaveBeenCalledWith(['capsules/me/v.webm'])
    storageRemoveMock.mockClear()

    // Delete recent sealed capsule
    const delBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Delete sealed capsule'),
    )!
    await act(async () => {
      delBtn.click()
    })
    const confirmBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Yes, delete'),
    )!
    await act(async () => {
      confirmBtn.click()
    })
    expect(deletes).toEqual(['c-own-locked'])
    expect(storageRemoveMock).toHaveBeenCalledWith(['capsules/me/p.webp'])
    expect(storageRemoveMock).toHaveBeenCalledWith(['capsules/me/v.webm'])
  })

  it('prompts with the 30-minute edit/delete notice before sealing a new capsule', async () => {
    const inserts: Array<Record<string, unknown>> = []
    rpcMock.mockResolvedValue({ data: [], error: null })
    fromMock.mockImplementation(() => ({
      select: () => ({ order: () => ({ limit: async () => ({ data: [], error: null }) }) }),
      insert: (payload: Record<string, unknown>) => {
        inserts.push(payload)
        return { select: () => ({ single: async () => ({ data: { id: 'cap-new' }, error: null }) }) }
      },
    }))

    await act(async () => {
      root.render(<CapsuleVaultTab />)
    })

    const openComposerBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Seal a capsule'),
    )!
    await act(async () => {
      openComposerBtn.click()
    })

    const dialog = document.body.querySelector('[role="dialog"]')!
    const textarea = dialog.querySelector<HTMLTextAreaElement>('textarea#capsule-body')!
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
      setter.call(textarea, 'Hello future us!')
      textarea.dispatchEvent(new Event('input', { bubbles: true }))
    })

    const sealBtn = Array.from(dialog.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Seal capsule'),
    )!
    await act(async () => {
      sealBtn.click()
    })

    // Not inserted yet; confirmation panel is shown
    expect(inserts).toHaveLength(0)
    expect(dialog.textContent).toContain('30 minutes after sending to edit or delete')

    // Cancel returns to composer without sending
    const cancelConfirmBtn = dialog.querySelector('[aria-label="Confirm sealing capsule"]')!
      .querySelectorAll('button')[1]
    await act(async () => {
      cancelConfirmBtn.click()
    })
    expect(inserts).toHaveLength(0)

    // Re-open confirm & confirm -> inserts
    await act(async () => {
      const btn = Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent?.includes('Seal capsule'))!
      btn.click()
    })
    const confirmSealBtn = Array.from(dialog.querySelectorAll('button')).find(
      (b) => b.textContent?.includes('Confirm & seal') || b.textContent?.includes('Seal it and say goodnight'),
    )!
    await act(async () => {
      confirmSealBtn.click()
    })
    expect(inserts).toHaveLength(1)
    expect(inserts[0].body).toBe('Hello future us!')
  })

  it('handles other === null by allowing only future-self capsules and surfaces mic permission errors', async () => {
    authState.other = null
    voiceState.error = 'Microphone permission was denied.'
    rpcMock.mockResolvedValue({ data: [], error: null })
    fromMock.mockImplementation(() => ({
      select: () => ({ order: () => ({ limit: async () => ({ data: [], error: null }) }) }),
    }))

    await act(async () => {
      root.render(<CapsuleVaultTab />)
    })

    const openComposerBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Seal a capsule'),
    )!
    await act(async () => {
      openComposerBtn.click()
    })

    const dialog = document.body.querySelector('[role="dialog"]')!
    expect(dialog.textContent).toContain('For future me')
    expect(dialog.textContent).not.toContain('For both of us')
    expect(dialog.textContent).toContain('Microphone permission was denied.')
  })

  it('C2: skips removing storage files when delete returns 0 rows (stale/expired window)', async () => {
    const recentIso = new Date(Date.now() - 5 * 60_000).toISOString()
    const futureIso = new Date(Date.now() + 5 * 86_400_000).toISOString()
    const rows = [
      { id: 'c-stale', created_at: recentIso, author_id: 'me', to: 'b', title: 'Stale', body: 'Body', photo_path: 'capsules/me/p.webp', voice_path: 'capsules/me/v.webm', unlock_at: futureIso, opened_at: null },
    ]
    rpcMock.mockResolvedValue({ data: [], error: null })
    fromMock.mockImplementation(() => ({
      select: () => ({ order: () => ({ limit: async () => ({ data: rows, error: null }) }) }),
      delete: () => ({
        eq: () => ({
          select: async () => ({ data: [], error: null }),
        }),
      }),
    }))

    await act(async () => {
      root.render(<CapsuleVaultTab />)
    })

    const delBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Delete sealed capsule'),
    )!
    await act(async () => {
      delBtn.click()
    })
    const confirmBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Yes, delete'),
    )!
    await act(async () => {
      confirmBtn.click()
    })

    expect(storageRemoveMock).not.toHaveBeenCalled()
    expect(toastShowMock).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringContaining('30-minute edit & delete window has closed') }),
    )
  })

  it("C4: hides unseal button from sender of Moonie's capsule and updates opened_a_at on both capsule", async () => {
    const pastIso = new Date(Date.now() - 3_600_000).toISOString()
    const updates: Array<{ id: string; patch: Record<string, unknown> }> = []
    const rows = [
      { id: 'c-for-b', created_at: pastIso, author_id: 'me', to: 'b', title: 'For Moonie', body: 'Shh', photo_path: null, voice_path: null, unlock_at: pastIso, opened_at: null, opened_a_at: null, opened_b_at: null },
      { id: 'c-both', created_at: pastIso, author_id: 'other', to: 'both', title: 'For Both', body: 'Together!', photo_path: null, voice_path: null, unlock_at: pastIso, opened_at: null, opened_a_at: null, opened_b_at: null },
    ]
    rpcMock.mockResolvedValue({ data: [], error: null })
    fromMock.mockImplementation(() => ({
      select: () => ({ order: () => ({ limit: async () => ({ data: rows, error: null }) }) }),
      update: (patch: Record<string, unknown>) => ({
        eq: async (_col: string, id: string) => {
          updates.push({ id, patch })
          return { error: null }
        },
      }),
    }))

    await act(async () => {
      root.render(<CapsuleVaultTab />)
    })

    expect(container.textContent).toContain('Saving your spot until Moonie opens it ☁️')
    const unsealButtons = Array.from(container.querySelectorAll('button')).filter((b) =>
      b.textContent?.includes('Unseal capsule'),
    )
    expect(unsealButtons).toHaveLength(1)

    await act(async () => {
      unsealButtons[0].click()
    })
    expect(updates.some((u) => u.id === 'c-both' && typeof u.patch.opened_a_at === 'string')).toBe(true)
  })

  it('S9: stops active voice recording when closing the composer sheet', async () => {
    voiceState.recording = true
    voiceState.stopRecording.mockClear()
    rpcMock.mockResolvedValue({ data: [], error: null })
    fromMock.mockImplementation(() => ({
      select: () => ({ order: () => ({ limit: async () => ({ data: [], error: null }) }) }),
    }))

    try {
      await act(async () => {
        root.render(<CapsuleVaultTab />)
      })
      const openBtn = Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Seal a capsule'),
      )!
      await act(async () => {
        openBtn.click()
      })
      const dialog = document.body.querySelector('[role="dialog"]')!
      const cancelBtn = Array.from(dialog.querySelectorAll('button')).find((b) =>
        b.textContent === 'Cancel',
      )!
      await act(async () => {
        cancelBtn.click()
      })
      expect(voiceState.stopRecording).toHaveBeenCalled()
    } finally {
      voiceState.recording = false
    }
  })
})
