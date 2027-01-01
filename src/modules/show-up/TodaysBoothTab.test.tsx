import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { ToastProvider } from '../../app/Toast'
import type { SelfieRow } from '../../lib/showUp'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const ME_ID = 'user-me'
const OTHER_ID = 'user-other'
const TODAY = '2026-12-14'

const {
  store,
  uploadMock,
  removeMock,
  refreshCornerMock,
  fetchImageFileMock,
  saveFileToPhoneMock,
  isAppleMobileMock,
} = vi.hoisted(() => ({
  store: { selfies: [] as SelfieRow[] },
  uploadMock: vi.fn(),
  removeMock: vi.fn(),
  refreshCornerMock: vi.fn(async () => undefined),
  fetchImageFileMock: vi.fn(),
  saveFileToPhoneMock: vi.fn(),
  isAppleMobileMock: vi.fn(() => false),
}))

vi.mock('../../app/AuthProvider', () => ({
  useAuth: () => ({
    status: 'ready',
    profile: {
      id: ME_ID,
      display_name: 'Sunny',
      nickname: null,
      timezone: 'UTC',
      avatar: null,
      role: 'a' as const,
      first_login_at: '2026-12-01T00:00:00Z',
      names_chosen: true,
      skip_pose_prompt: false,
    },
    other: {
      id: OTHER_ID,
      display_name: 'Moonie',
      nickname: null,
      timezone: 'UTC',
      avatar: null,
      role: 'b' as const,
      first_login_at: '2026-12-01T00:00:00Z',
      names_chosen: true,
      skip_pose_prompt: false,
    },
    settings: null,
    refresh: async () => undefined,
    signOut: async () => undefined,
  }),
}))

vi.mock('../../app/CornerData', () => ({
  useRealtimeTables: vi.fn(),
  useCornerData: () => ({
    data: {
      day: TODAY,
      moods: [],
      selfies: store.selfies.map((s) => ({ author_id: s.author_id, status: s.status })),
      todaySelfies: store.selfies,
      hasQuestionToday: false,
      todayQuestionId: null,
      answers: [],
      pet: {
        id: 'pet-1',
        name: 'Biscuit',
        species: 'puppy',
        fullness: 60,
        happiness: 60,
        sleepiness: 20,
        level: 1,
        xp: 0,
        last_fed_at: null,
        last_pet_at: null,
        last_played_at: null,
        accessories: [],
      },
      totalStars: 0,
      unlockedItems: [],
      roomUnlocks: [],
      surprise: null,
      carePackagesUnseen: 0,
      feelingsUnseen: 0,
      recentFeelings: [],
      lettersWaiting: 0,
      capsulesWaiting: 0,
      recentNotes: 0,
      events: [],
      upcomingLetters: [],
      upcomingCapsules: [],
    },
    loading: false,
    failed: false,
    refresh: refreshCornerMock,
  }),
}))

vi.mock('../../lib/saveToPhone', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/saveToPhone')>()
  return {
    ...actual,
    isAppleMobile: isAppleMobileMock,
    fetchImageFile: fetchImageFileMock,
    saveFileToPhone: saveFileToPhoneMock,
  }
})

vi.mock('../../lib/supabase', () => ({
  isConfigured: true,
  supabase: {
    storage: {
      from: (bucket: string) => ({
        upload: (path: string, file: File, opts: unknown) => {
          uploadMock(bucket, path, file, opts)
          return Promise.resolve({ data: { path }, error: null })
        },
        remove: (paths: string[]) => {
          removeMock(bucket, paths)
          return Promise.resolve({ data: [], error: null })
        },
        createSignedUrl: (path: string) =>
          Promise.resolve({ data: { signedUrl: `https://example.test/${bucket}/${path}` }, error: null }),
      }),
    },
    from: (table: string) => {
      if (table === 'photo_strips') {
        const emptyChain = {
          select: () => emptyChain,
          eq: () => emptyChain,
          maybeSingle: () => Promise.resolve({ data: null, error: null }),
        }
        return emptyChain
      }
      if (table !== 'selfies') throw new Error(`Unexpected table: ${table}`)
      return {
        insert: (row: Partial<SelfieRow>) => {
          const made: SelfieRow = {
            id: `selfie-${store.selfies.length + 1}`,
            created_at: new Date().toISOString(),
            author_id: row.author_id ?? ME_ID,
            day: row.day ?? TODAY,
            storage_path: row.storage_path ?? null,
            pose_prompt: row.pose_prompt ?? null,
            status: 'pending',
            confirmed_by: null,
            confirmed_at: null,
            reaction: null,
            comment: null,
            image_expires_at: new Date(Date.now() + 24 * 3_600_000).toISOString(),
            image_deleted_at: null,
          }
          store.selfies = [...store.selfies, made]
          return Promise.resolve({ error: null })
        },
        update: (patch: Partial<SelfieRow>) => ({
          eq: (_col: string, id: string) => {
            store.selfies = store.selfies.map((s) => (s.id === id ? { ...s, ...patch } : s))
            return Promise.resolve({ error: null })
          },
        }),
      }
    },
  },
}))

import { TodaysBoothTab } from './TodaysBoothTab'

function makeRow(over: Partial<SelfieRow> & Pick<SelfieRow, 'id' | 'author_id'>): SelfieRow {
  return {
    created_at: new Date().toISOString(),
    day: TODAY,
    storage_path: `${over.author_id}/${TODAY}/pic.jpg`,
    pose_prompt: 'Peace sign',
    status: 'pending',
    confirmed_by: null,
    confirmed_at: null,
    reaction: null,
    comment: null,
    image_expires_at: new Date(Date.now() + 10 * 3_600_000).toISOString(),
    image_deleted_at: null,
    ...over,
  }
}

describe('TodaysBoothTab', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    store.selfies = []
    uploadMock.mockReset()
    removeMock.mockReset()
    refreshCornerMock.mockClear()
    fetchImageFileMock.mockReset()
    saveFileToPhoneMock.mockReset()
    isAppleMobileMock.mockReturnValue(false)
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  async function renderBooth() {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <ToastProvider>
            <TodaysBoothTab />
          </ToastProvider>
        </MemoryRouter>,
      )
    })
  }

  it('keeps the other person locked before posting, re-encodes selfies to strip metadata (S-16), and deletes replaced file on retake', async () => {
    const origCreateImageBitmap = globalThis.createImageBitmap
    const origGetContext = HTMLCanvasElement.prototype.getContext
    const origToBlob = HTMLCanvasElement.prototype.toBlob
    globalThis.createImageBitmap = vi.fn(async () => ({
      width: 2400,
      height: 1800,
      close: vi.fn(),
    })) as unknown as typeof createImageBitmap
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
      drawImage: vi.fn(),
    })) as unknown as typeof HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.toBlob = function (cb: BlobCallback) {
      cb(new Blob(['stripped'], { type: 'image/jpeg' }))
    }

    try {
      store.selfies = [makeRow({ id: 's-other', author_id: OTHER_ID })]
      await renderBooth()

      expect(container.textContent).toContain("Post your selfie first to reveal Moonie's hello")

      const fileInput = container.querySelector('input[aria-label="Choose a selfie photo"]') as HTMLInputElement
      const originalFile = new File([new Uint8Array(2048)], 'raw-hello.png', { type: 'image/png' })
      Object.defineProperty(fileInput, 'files', { value: [originalFile], configurable: true })

      await act(async () => {
        fileInput.dispatchEvent(new Event('change', { bubbles: true }))
      })

      expect(uploadMock).toHaveBeenCalledTimes(1)
      const [bucket, firstPath, uploadedFile] = uploadMock.mock.calls[0]
      expect(bucket).toBe('selfies')
      expect(firstPath).toMatch(new RegExp(`^${ME_ID}/${TODAY}/.+\\.jpg$`))
      expect((uploadedFile as File).type).toBe('image/jpeg') // metadata-stripped JPEG (S-16 / D-3)
      expect(refreshCornerMock).toHaveBeenCalled()
      expect(container.textContent).toContain('Selfie posted')

      // Re-render with updated store (pending selfie) and retake: both Take a new one & Choose a photo show, old file removed
      await renderBooth()
      expect(container.textContent).toContain('Waiting for a little thumbs-up')
      expect(container.textContent).toContain('Take a new one')
      expect(container.textContent).toContain('Choose a photo')
      const retakeFile = new File([new Uint8Array(1024)], 'retake.png', { type: 'image/png' })
      Object.defineProperty(fileInput, 'files', { value: [retakeFile], configurable: true })

      await act(async () => {
        fileInput.dispatchEvent(new Event('change', { bubbles: true }))
      })
      expect(removeMock).toHaveBeenCalledWith('selfies', [firstPath])
    } finally {
      globalThis.createImageBitmap = origCreateImageBitmap
      HTMLCanvasElement.prototype.getContext = origGetContext
      HTMLCanvasElement.prototype.toBlob = origToBlob
    }
  })

  it('supports confirming with warmer microcopy, reaction sticker + comment, and Polaroid framing', async () => {
    store.selfies = [
      makeRow({ id: 's-me', author_id: ME_ID, status: 'confirmed' }),
      makeRow({ id: 's-other', author_id: OTHER_ID, status: 'pending' }),
    ]
    await renderBooth()

    expect(container.querySelectorAll('.polaroid-card')).toHaveLength(2)

    const sticker = container.querySelector('button[aria-label="React with 💗"]') as HTMLButtonElement
    const noteInput = container.querySelector('input[type="text"]') as HTMLInputElement
    const confirmBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('I see you, gorgeous'),
    ) as HTMLButtonElement
    expect(confirmBtn).toBeTruthy()

    await act(async () => {
      sticker.click()
    })
    expect(sticker.getAttribute('aria-pressed')).toBe('true')

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      setter?.call(noteInput, 'So cute!')
      noteInput.dispatchEvent(new Event('input', { bubbles: true }))
    })

    await act(async () => {
      confirmBtn.click()
    })

    const updated = store.selfies.find((s) => s.id === 's-other')!
    expect(updated.status).toBe('confirmed')
    expect(updated.reaction).toBe('💗')
    expect(updated.comment).toBe('So cute!')
    expect(container.textContent).toContain('Both confirmed — Biscuit got fed!')
  })

  it('gates saving and removes watermark only after confirming, and blocks requesting another selfie once confirmed', async () => {
    const fakeFile = new File(['abc'], 'our-corner-2026-12-14-moonie.jpg', { type: 'image/jpeg' })
    fetchImageFileMock.mockResolvedValue(fakeFile)
    saveFileToPhoneMock.mockResolvedValue('downloaded')

    store.selfies = [
      makeRow({
        id: 's-me',
        author_id: ME_ID,
        status: 'confirmed',
        image_expires_at: new Date(Date.now() - 60_000).toISOString(),
        storage_path: null,
      }),
      makeRow({ id: 's-other', author_id: OTHER_ID, status: 'pending' }),
    ]
    await renderBooth()

    expect(container.textContent).toContain('This photo has floated away')
    expect(fetchImageFileMock).not.toHaveBeenCalled()

    // Pending selfie shows watermark, hides Save to device, and allows asking for one more
    expect(container.querySelectorAll('[data-watermark="true"]')).toHaveLength(1)
    expect(container.textContent).toContain('Confirm to save 🔒')
    expect(
      Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Save to device'),
      ),
    ).toBeUndefined()

    // Opening lightbox while pending also shows watermark and hides Save
    const viewBtn = container.querySelector('button[aria-label="View full photo: Moonie\'s selfie today"]') as HTMLButtonElement
    await act(async () => {
      viewBtn.click()
    })
    const dialog = document.body.querySelector('[role="dialog"][data-lightbox="true"]')!
    expect(dialog.querySelector('[data-watermark="true"]')).not.toBeNull()
    expect(dialog.textContent).toContain('Confirm this selfie first to save it')
    expect(Array.from(dialog.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Save')).toBeUndefined()
    await act(async () => {
      ;(dialog.querySelector('button[aria-label="Close photo"]') as HTMLButtonElement).click()
    })
    expect(fetchImageFileMock).not.toHaveBeenCalled()
    await act(async () => {
      await new Promise((r) => window.setTimeout(r, 220))
    })
    expect(document.body.querySelector('[role="dialog"][data-lightbox="true"]')).toBeNull()

    // Asking for one more sets status to retry; still watermarked and unsavable
    const retryBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('One more, please'),
    ) as HTMLButtonElement
    expect(retryBtn).toBeTruthy()
    await act(async () => {
      retryBtn.click()
    })
    expect(store.selfies.find((s) => s.id === 's-other')?.status).toBe('retry')

    await renderBooth()
    expect(container.querySelectorAll('[data-watermark="true"]')).toHaveLength(1)
    expect(
      Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Save to device'),
      ),
    ).toBeUndefined()

    // Once confirmed: watermark disappears, Save to device appears, and One more please is gone
    store.selfies = store.selfies.map((s) => (s.id === 's-other' ? { ...s, status: 'confirmed' } : s))
    await renderBooth()

    expect(container.querySelectorAll('[data-watermark="true"]')).toHaveLength(0)
    expect(
      Array.from(container.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('One more, please'),
      ),
    ).toBeUndefined()

    const saveBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Save to device'),
    ) as HTMLButtonElement
    expect(saveBtn).toBeTruthy()
    await act(async () => {
      saveBtn.click()
    })
    expect(fetchImageFileMock).toHaveBeenCalledTimes(1)
    expect(saveFileToPhoneMock).toHaveBeenCalledWith(fakeFile)

    // Lightbox once confirmed shows Save and no watermark
    const viewConfirmedBtn = container.querySelector('button[aria-label="View full photo: Moonie\'s selfie today"]') as HTMLButtonElement
    await act(async () => {
      viewConfirmedBtn.click()
    })
    const confirmedDialog = document.body.querySelector('[role="dialog"][data-lightbox="true"]')!
    expect(confirmedDialog.querySelector('[data-watermark="true"]')).toBeNull()
    expect(Array.from(confirmedDialog.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Save')).toBeTruthy()
  })
})
