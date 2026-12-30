import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { ToastProvider } from '../../app/Toast'
import {
  canDeleteNote,
  canEditNote,
  clearAllPendingNoteHardDeletes,
  flushPendingNoteHardDeletes,
  notePreview,
  type Note,
  type WishStatus,
} from '../../lib/notes'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const ME_ID = 'user-me'
const OTHER_ID = 'user-other'

const {
  store,
  refreshCornerMock,
  rpcMock,
  deleteNoteMock,
  removeStorageMock,
  fetchImageFileMock,
  saveFileToPhoneMock,
} = vi.hoisted(() => ({
  store: { notes: [] as Note[] },
  refreshCornerMock: vi.fn(async () => undefined),
  rpcMock: vi.fn(),
  deleteNoteMock: vi.fn(),
  removeStorageMock: vi.fn(async () => ({ error: null })),
  fetchImageFileMock: vi.fn(),
  saveFileToPhoneMock: vi.fn(),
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
    },
    settings: null,
    refresh: async () => undefined,
    signOut: async () => undefined,
  }),
}))

vi.mock('../../app/CornerData', () => ({
  useRealtimeTables: () => undefined,
  useCornerData: () => ({
    data: null,
    refresh: refreshCornerMock,
  }),
}))

vi.mock('../../lib/saveToPhone', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/saveToPhone')>()
  return {
    ...actual,
    fetchImageFile: fetchImageFileMock,
    saveFileToPhone: saveFileToPhoneMock,
  }
})

vi.mock('../../lib/supabase', () => ({
  isConfigured: true,
  supabase: {
    rpc: rpcMock,
    storage: {
      from: () => ({
        createSignedUrl: (path: string) =>
          Promise.resolve({ data: { signedUrl: `https://example.test/${path}` }, error: null }),
        remove: removeStorageMock,
      }),
    },
    from: (table: string) => {
      if (table !== 'notes') throw new Error(`Unexpected table: ${table}`)
      return {
        select: () => {
          let onlyActive = false
          let ids: string[] | null = null
          const q = {
            is: (col: string, val: unknown) => {
              if (col === 'deleted_at' && val === null) onlyActive = true
              return q
            },
            in: (_col: string, list: string[]) => {
              ids = list
              return q
            },
            lt: () => q,
            order: () => q,
            limit: () => q,
            then: (onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) => {
              const rows = store.notes.filter((n) => {
                if (onlyActive && n.deleted_at !== null) return false
                if (ids && !ids.includes(n.id)) return false
                return true
              })
              return Promise.resolve({ data: rows, error: null }).then(onFulfilled, onRejected)
            },
          }
          return q
        },
        update: (patch: Partial<Note>) => ({
          eq: (_col: string, id: string) => {
            store.notes = store.notes.map((n) => (n.id === id ? { ...n, ...patch } : n))
            return Promise.resolve({ error: null })
          },
        }),
        delete: () => ({
          eq: (_col: string, id: string) => {
            deleteNoteMock(id)
            store.notes = store.notes.filter((n) => n.id !== id)
            return Promise.resolve({ error: null })
          },
        }),
      }
    },
  },
}))

import { NotesTab } from './NotesTab'

function makeNote(over: Partial<Note>): Note {
  return {
    id: 'n-default',
    created_at: '2026-12-14T10:00:00Z',
    author_id: ME_ID,
    kind: 'sweet',
    body: 'Hello',
    tag: null,
    status: null,
    is_draft: false,
    photo_path: null,
    resolved_at: null,
    deleted_at: null,
    ...over,
  }
}

describe('notePreview', () => {
  it('collapses newlines and repeated spaces while keeping unbroken strings intact for CSS truncation', () => {
    expect(notePreview('line one\n\n  line\t two  ')).toBe('line one line two')
    const dots = '.'.repeat(300)
    expect(notePreview(dots)).toBe(dots)
  })
})

describe('canEditNote and canDeleteNote time windows', () => {
  const sentAt = '2026-12-14T10:00:00Z'
  const base = makeNote({ created_at: sentAt })

  it('allows editing only within 15 minutes and deleting only within 48 hours of sending', () => {
    const at14m = new Date('2026-12-14T10:14:59Z')
    const at16m = new Date('2026-12-14T10:16:00Z')
    const at47h = new Date('2026-12-16T09:59:59Z')
    const at49h = new Date('2026-12-16T11:00:00Z')

    expect(canEditNote(base, at14m)).toBe(true)
    expect(canDeleteNote(base, at14m)).toBe(true)

    expect(canEditNote(base, at16m)).toBe(false)
    expect(canDeleteNote(base, at16m)).toBe(true)

    expect(canEditNote(base, at47h)).toBe(false)
    expect(canDeleteNote(base, at47h)).toBe(true)

    expect(canEditNote(base, at49h)).toBe(false)
    expect(canDeleteNote(base, at49h)).toBe(false)
  })

  it('keeps private drafts editable and deletable until shared, and blocks deleted notes', () => {
    const at100h = new Date('2026-12-18T14:00:00Z')
    const draft = makeNote({ created_at: sentAt, kind: 'wish', is_draft: true })
    const deleted = makeNote({ created_at: sentAt, deleted_at: '2026-12-14T10:05:00Z' })

    expect(canEditNote(draft, at100h)).toBe(true)
    expect(canDeleteNote(draft, at100h)).toBe(true)
    expect(canEditNote(deleted, new Date('2026-12-14T10:06:00Z'))).toBe(false)
    expect(canDeleteNote(deleted, new Date('2026-12-14T10:06:00Z'))).toBe(false)
  })
})

describe('NotesTab table preview and detail modal', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>
  const longDots = '.'.repeat(300)

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    refreshCornerMock.mockClear()
    rpcMock.mockReset()
    deleteNoteMock.mockReset()
    removeStorageMock.mockClear()
    fetchImageFileMock.mockReset()
    saveFileToPhoneMock.mockReset()
    fetchImageFileMock.mockImplementation(async (_url: string, filename: string) =>
      new File([new Uint8Array(4)], filename, { type: 'image/webp' }),
    )
    saveFileToPhoneMock.mockResolvedValue('downloaded')
    rpcMock.mockImplementation(
      (fn: string, args: { p_note: string; p_status?: WishStatus; p_approve?: boolean }) => {
        if (fn === 'set_wish_status' && args.p_status) {
          store.notes = store.notes.map((n) =>
            n.id === args.p_note
              ? {
                  ...n,
                  status: args.p_status!,
                  resolved_at: args.p_status === 'resolved' ? '2026-12-14T12:00:00Z' : null,
                  resolve_requested_by: args.p_status === 'resolved' ? null : n.resolve_requested_by,
                  resolve_requested_at: args.p_status === 'resolved' ? null : n.resolve_requested_at,
                }
              : n,
          )
        } else if (fn === 'request_wish_resolve') {
          store.notes = store.notes.map((n) =>
            n.id === args.p_note
              ? { ...n, resolve_requested_by: ME_ID, resolve_requested_at: '2026-12-14T12:00:00Z' }
              : n,
          )
        } else if (fn === 'respond_wish_resolve') {
          store.notes = store.notes.map((n) =>
            n.id === args.p_note
              ? args.p_approve
                ? {
                    ...n,
                    status: 'resolved',
                    resolved_at: '2026-12-14T12:00:00Z',
                    resolve_requested_by: null,
                    resolve_requested_at: null,
                  }
                : { ...n, resolve_requested_by: null, resolve_requested_at: null }
              : n,
          )
        }
        return Promise.resolve({ error: null })
      },
    )
    const nowMs = Date.now()
    store.notes = [
      makeNote({
        id: 'n-long',
        created_at: new Date(nowMs - 2 * 60_000).toISOString(),
        kind: 'sweet',
        body: longDots,
        photo_path: `notes/${ME_ID}/pic.webp`,
      }),
      makeNote({
        id: 'n-wish',
        created_at: new Date(nowMs - 5 * 60_000).toISOString(),
        kind: 'wish',
        body: 'More evening walks\ntogether please',
        tag: 'tiny',
        status: 'open',
      }),
    ]
  })

  afterEach(() => {
    clearAllPendingNoteHardDeletes()
    act(() => root.unmount())
    container.remove()
    vi.useRealTimers()
  })

  async function renderInTableView() {
    await act(async () => {
      root.render(
        <ToastProvider>
          <NotesTab />
        </ToastProvider>,
      )
    })
    const tableBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Table')
    expect(tableBtn).toBeDefined()
    await act(async () => {
      tableBtn!.click()
    })
  }

  it('renders fixed-layout truncated single-line previews and attachment badge only for notes with photos', async () => {
    await renderInTableView()

    const table = container.querySelector('table')
    expect(table?.className).toContain('md:table-fixed')

    const rows = Array.from(container.querySelectorAll<HTMLTableRowElement>('tbody tr'))
    expect(rows).toHaveLength(2)

    // Row 0: unbroken 300-dot note with photo attachment
    const firstPreview = rows[0].querySelector('td.note-preview-cell span.truncate')
    expect(firstPreview?.textContent).toBe(longDots)
    expect(rows[0].querySelector('[aria-label="Has photo attachment"]')).not.toBeNull()

    // Row 1: multi-line wish collapsed to single line, no photo attachment
    const secondPreview = rows[1].querySelector('td.note-preview-cell span.truncate')
    expect(secondPreview?.textContent).toBe('More evening walks together please')
    expect(rows[1].querySelector('[aria-label="Has photo attachment"]')).toBeNull()
  })

  it('opens the full NoteCard inside Sheet on row click with photo and actions, and closes on Escape or Close button', async () => {
    await renderInTableView()

    const rows = Array.from(container.querySelectorAll<HTMLTableRowElement>('tbody tr'))
    await act(async () => {
      rows[0].click()
    })

    const dialog = document.body.querySelector('[role="dialog"]')
    expect(dialog).not.toBeNull()
    expect(dialog?.textContent).toContain(longDots)
    const bodyP = dialog?.querySelector('article p')
    expect(bodyP?.className).toContain('[overflow-wrap:anywhere]')

    const img = dialog?.querySelector('img[data-path]')
    expect(img?.getAttribute('data-path')).toBe(`notes/${ME_ID}/pic.webp`)
    expect(dialog?.textContent).toContain('Edit')
    expect(dialog?.textContent).toContain('Delete')

    // Close via Escape key
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()

    // Re-open and close via Close button
    await act(async () => {
      rows[0].click()
    })
    const closeBtn = document.body.querySelector('[role="dialog"] button[aria-label="Close"]') as HTMLButtonElement | null
    expect(closeBtn).not.toBeNull()
    await act(async () => {
      closeBtn!.click()
    })
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
  })

  it('opens via keyboard Enter and Space, updates wish status in sync across modal and table', async () => {
    await renderInTableView()

    const wishRow = container.querySelectorAll('tbody tr')[1]
    await act(async () => {
      wishRow.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    expect(document.body.querySelector('[role="dialog"]')?.textContent).toContain('More evening walks')

    // Close and re-open with Space
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()

    await act(async () => {
      wishRow.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }))
    })
    const dialog = document.body.querySelector('[role="dialog"]')
    expect(dialog).not.toBeNull()

    const resolvedBtn = Array.from(dialog!.querySelectorAll('button')).find((b) => b.textContent === 'resolved')
    expect(resolvedBtn).toBeDefined()
    await act(async () => {
      resolvedBtn!.click()
    })

    // Author must confirm before wish is marked resolved
    expect(rpcMock).not.toHaveBeenCalled()
    const confirmDialog = document.body.querySelector<HTMLDivElement>('[data-wish-confirm="author-resolve"]')
    expect(confirmDialog).not.toBeNull()
    const confirmBtn = Array.from(confirmDialog!.querySelectorAll('button')).find(
      (b) => b.textContent === 'Yes, mark resolved',
    )
    expect(confirmBtn).toBeDefined()
    await act(async () => {
      confirmBtn!.click()
    })

    expect(rpcMock).toHaveBeenCalledWith('set_wish_status', { p_note: 'n-wish', p_status: 'resolved' })
    // Both opened NoteCard and underlying table row update to resolved, and open/talked about are now locked
    const updatedDialog = document.body.querySelector('[role="dialog"]')
    expect(updatedDialog?.textContent).toContain('resolved ✓')
    const openBtn = Array.from(updatedDialog!.querySelectorAll('button')).find((b) => b.textContent === 'open')
    const talkedBtn = Array.from(updatedDialog!.querySelectorAll('button')).find((b) => b.textContent === 'talked about')
    expect(openBtn?.disabled).toBe(true)
    expect(talkedBtn?.disabled).toBe(true)
    expect(container.querySelectorAll('tbody tr')[1].textContent).toContain('resolved')
  })

  it('closes the Sheet on delete, keeps Undo restoring without hard-delete, and permanently deletes from DB + storage after Undo expires', async () => {
    vi.useFakeTimers()
    await renderInTableView()

    const rows = Array.from(container.querySelectorAll<HTMLTableRowElement>('tbody tr'))
    await act(async () => {
      rows[0].click()
    })

    const dialog = document.body.querySelector('[role="dialog"]')
    const deleteBtn = Array.from(dialog!.querySelectorAll('button')).find((b) => b.textContent === 'Delete')
    expect(deleteBtn).toBeDefined()

    await act(async () => {
      deleteBtn!.click()
    })

    // Sheet closes cleanly and table now shows only the remaining wish
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
    expect(container.querySelectorAll('tbody tr')).toHaveLength(1)

    // Undo toast is present and restores the deleted note, cancelling the scheduled hard delete
    const undoBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Undo')
    expect(undoBtn).toBeDefined()
    await act(async () => {
      undoBtn!.click()
    })
    expect(container.querySelectorAll('tbody tr')).toHaveLength(2)

    await act(async () => {
      vi.advanceTimersByTime(12_000)
    })
    expect(deleteNoteMock).not.toHaveBeenCalled()
    expect(removeStorageMock).not.toHaveBeenCalled()

    // Deleting again without clicking Undo permanently deletes the DB row and photo after 10.5s
    const rowsAgain = Array.from(container.querySelectorAll<HTMLTableRowElement>('tbody tr'))
    await act(async () => {
      rowsAgain[0].click()
    })
    const deleteBtnAgain = Array.from(document.body.querySelector('[role="dialog"]')!.querySelectorAll('button')).find(
      (b) => b.textContent === 'Delete',
    )
    await act(async () => {
      deleteBtnAgain!.click()
    })
    await act(async () => {
      vi.advanceTimersByTime(11_000)
    })
    expect(deleteNoteMock).toHaveBeenCalledWith('n-long')
    expect(removeStorageMock).toHaveBeenCalledWith([`notes/${ME_ID}/pic.webp`])

    // Persisted expired deletes in localStorage are flushed immediately after a simulated reload
    window.localStorage.setItem(
      'olc:pending-note-deletes',
      JSON.stringify([{ id: 'n-reloaded', photoPath: `notes/${ME_ID}/old.webp`, purgeAt: Date.now() - 1000 }]),
    )
    const flushed: Array<[string, string | null]> = []
    await flushPendingNoteHardDeletes(async (id, photoPath) => {
      flushed.push([id, photoPath])
    })
    expect(flushed).toEqual([['n-reloaded', `notes/${ME_ID}/old.webp`]])
    expect(window.localStorage.getItem('olc:pending-note-deletes')).toBeNull()
  })

  it('uses default fixed Sheet sizing for text-only notes and image-aware sizing for notes with photos', async () => {
    await renderInTableView()

    const rows = Array.from(container.querySelectorAll<HTMLTableRowElement>('tbody tr'))

    // Row 1: note WITHOUT a photo -> exact default Sheet sizing
    await act(async () => {
      rows[1].click()
    })
    const textDialog = document.body.querySelector<HTMLDivElement>('[role="dialog"]')
    expect(textDialog).not.toBeNull()
    expect(textDialog?.getAttribute('data-sheet-size')).toBe('default')
    expect(textDialog?.getAttribute('data-sheet-placement')).toBe('center')
    expect(textDialog?.className).toContain('max-w-lg')
    expect(textDialog?.className).toContain('max-h-[74dvh]')
    expect(textDialog?.className).toContain('rounded-bubble')
    expect(textDialog?.className).not.toContain('sheet-media')
    expect(textDialog?.style.getPropertyValue('--sheet-media-width')).toBe('')

    // Close text-only Sheet
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()

    // Row 0: note WITH a photo -> image-aware media Sheet sizing + natural image fit
    await act(async () => {
      rows[0].click()
    })
    const mediaDialog = document.body.querySelector<HTMLDivElement>('[role="dialog"]')
    expect(mediaDialog).not.toBeNull()
    expect(mediaDialog?.getAttribute('data-sheet-size')).toBe('media')
    expect(mediaDialog?.getAttribute('data-sheet-placement')).toBe('center')
    expect(mediaDialog?.className).toContain('sheet-media')
    expect(mediaDialog?.className).toContain('max-h-[82dvh]')
    expect(mediaDialog?.className).toContain('rounded-bubble')
    expect(mediaDialog?.className).not.toContain('max-w-lg')

    const img = mediaDialog?.querySelector<HTMLImageElement>('img[data-path]')
    expect(img).not.toBeNull()
    expect(img?.getAttribute('data-fit')).toBe('natural')

    // Landscape image load updates --sheet-media-width using landscape aspect ratio
    Object.defineProperty(img!, 'naturalWidth', { configurable: true, value: 1600 })
    Object.defineProperty(img!, 'naturalHeight', { configurable: true, value: 900 })
    await act(async () => {
      img!.dispatchEvent(new Event('load', { bubbles: true }))
    })
    const landscapeWidth = mediaDialog?.style.getPropertyValue('--sheet-media-width') ?? ''
    expect(landscapeWidth).toContain('1600px')
    expect(landscapeWidth).toContain('1.7778')

    // Portrait image load updates --sheet-media-width using portrait aspect ratio
    Object.defineProperty(img!, 'naturalWidth', { configurable: true, value: 900 })
    Object.defineProperty(img!, 'naturalHeight', { configurable: true, value: 1600 })
    await act(async () => {
      img!.dispatchEvent(new Event('load', { bubbles: true }))
    })
    const portraitWidth = mediaDialog?.style.getPropertyValue('--sheet-media-width') ?? ''
    expect(portraitWidth).toContain('900px')
    expect(portraitWidth).toContain('0.5625')
    expect(portraitWidth).not.toBe(landscapeWidth)

    // Switching back to a text-only note restores default sizing with no --sheet-media-width
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    await act(async () => {
      rows[1].click()
    })
    const reopenedTextDialog = document.body.querySelector<HTMLDivElement>('[role="dialog"]')
    expect(reopenedTextDialog?.getAttribute('data-sheet-size')).toBe('default')
    expect(reopenedTextDialog?.className).toContain('max-w-lg')
    expect(reopenedTextDialog?.style.getPropertyValue('--sheet-media-width')).toBe('')
  })

  it('uses a distinct composer button and opens floating centered popups for long or photo cards', async () => {
    vi.useFakeTimers()
    await act(async () => {
      root.render(
        <ToastProvider>
          <NotesTab />
        </ToastProvider>,
      )
    })

    // Composer button uses distinct wording + warm style (not berry btn-primary)
    const addBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('+ Add note or wish'),
    )
    expect(addBtn).toBeDefined()
    expect(addBtn?.className).toContain('btn-note-add')
    expect(addBtn?.className).not.toContain('btn-primary')

    // Segmented Cards/Table toggle renders cleanly
    const viewGroup = container.querySelector('[role="group"][aria-label="View mode"]')
    expect(viewGroup?.className).toContain('notes-view-toggle')

    const cards = Array.from(container.querySelectorAll('article.card'))
    expect(cards).toHaveLength(2)

    // First card (long note with photo) starts clamped with Photo attached badge + Read full note button
    const firstCard = cards[0]
    const bodyP = firstCard.querySelector('p')
    expect(bodyP?.className).toContain('note-body-clamped')
    expect(firstCard.querySelector('button.note-photo-frame')).toBeNull()
    expect(firstCard.querySelector('[aria-label="Photo attached"]')).not.toBeNull()
    const readFullBtn = Array.from(firstCard.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Read full note'),
    )
    expect(readFullBtn).toBeDefined()

    // Second card (short text-only wish) stays fully inline with no popup trigger,
    // and displays React, Reply, and Keep directly on the card
    expect(cards[1].textContent).not.toContain('Read full note')
    expect(cards[1].querySelector('[aria-label="Photo attached"]')).toBeNull()
    expect(cards[1].textContent).toContain('React')
    expect(cards[1].textContent).toContain('Reply')
    expect(cards[1].textContent).toContain('Keep')

    // Opening the long/photo card opens a floating centered popup with full text and photo
    await act(async () => {
      readFullBtn!.click()
    })
    const popup = document.body.querySelector<HTMLDivElement>('[role="dialog"][data-sheet-placement="center"]')
    expect(popup).not.toBeNull()
    expect(popup?.getAttribute('data-sheet-size')).toBe('media')
    expect(popup?.querySelector('p')?.className).toBe(
      'whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-ink',
    )
    expect(popup?.querySelector('[aria-label="Photo attached"]')).toBeNull()

    const cardImg = popup!.querySelector<HTMLImageElement>('img[data-fit="natural"]')
    expect(cardImg).not.toBeNull()
    const photoFrame = cardImg?.closest('button') ?? null
    expect(photoFrame).not.toBeNull()

    // Clicking the framed image opens the full-screen lightbox above the popup
    await act(async () => {
      photoFrame!.click()
    })
    const lightbox = document.body.querySelector<HTMLDivElement>('[data-lightbox="true"]')
    expect(lightbox).not.toBeNull()

    // Clicking the image inside the lightbox keeps it open
    await act(async () => {
      lightbox!.querySelector('img')!.click()
      vi.advanceTimersByTime(250)
    })
    expect(document.body.querySelector('[data-lightbox="true"]')).not.toBeNull()

    // Clicking Save triggers saveToPhone with tidy filename
    const saveBtn = Array.from(lightbox!.querySelectorAll('button')).find((b) => b.textContent === 'Save')
    expect(saveBtn).toBeDefined()
    await act(async () => {
      saveBtn!.click()
    })
    expect(saveFileToPhoneMock).toHaveBeenCalledTimes(1)

    // Escape closes the lightbox first while keeping the popup open
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      vi.advanceTimersByTime(220)
    })
    expect(document.body.querySelector('[data-lightbox="true"]')).toBeNull()
    expect(document.body.querySelector('[role="dialog"][data-sheet-placement="center"]')).not.toBeNull()

    // Second Escape closes the floating popup
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
  })

  it('shows Read full note without an attachment badge on long text-only notes and opens a centered popup', async () => {
    store.notes = [
      makeNote({
        id: 'n-long-text',
        created_at: new Date().toISOString(),
        kind: 'sweet',
        body: 'a '.repeat(150).trim(),
        photo_path: null,
      }),
    ]

    await act(async () => {
      root.render(
        <ToastProvider>
          <NotesTab />
        </ToastProvider>,
      )
    })

    const card = container.querySelector('article.card')!
    expect(card.querySelector('p')?.className).toContain('note-body-clamped')
    expect(card.querySelector('[aria-label="Photo attached"]')).toBeNull()
    const readFullBtn = Array.from(card.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Read full note'),
    )!
    expect(readFullBtn).toBeDefined()

    await act(async () => {
      readFullBtn.click()
    })
    const popup = document.body.querySelector<HTMLDivElement>('[role="dialog"][data-sheet-placement="center"]')
    expect(popup).not.toBeNull()
    expect(popup?.getAttribute('data-sheet-size')).toBe('default')
    expect(popup?.querySelector('p')?.className).not.toContain('note-body-clamped')
  })

  it('opens the lightbox above the Table-view Sheet and closes only the lightbox on Escape', async () => {
    vi.useFakeTimers()
    await renderInTableView()

    const rows = Array.from(container.querySelectorAll<HTMLTableRowElement>('tbody tr'))
    await act(async () => {
      rows[0].click()
    })
    expect(document.body.querySelector('[data-sheet-size="media"]')).not.toBeNull()

    const sheetImgBtn = document.body.querySelector<HTMLButtonElement>('[data-sheet-size="media"] img[data-fit="natural"]')?.closest('button')
    expect(sheetImgBtn).not.toBeNull()
    await act(async () => {
      sheetImgBtn!.click()
    })
    expect(document.body.querySelector('[data-lightbox="true"]')).not.toBeNull()

    // Pressing Escape closes ONLY the lightbox and keeps the Table-view Sheet open
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      vi.advanceTimersByTime(220)
    })
    expect(document.body.querySelector('[data-lightbox="true"]')).toBeNull()
    expect(document.body.querySelector('[data-sheet-size="media"]')).not.toBeNull()
  })

  it('hides Edit after 15 minutes and hides Delete after 48 hours while keeping wish status and draft actions available', async () => {
    const nowMs = Date.now()
    store.notes = [
      makeNote({
        id: 'n-20m',
        created_at: new Date(nowMs - 20 * 60_000).toISOString(),
        kind: 'sweet',
        body: 'Sent twenty minutes ago',
      }),
      makeNote({
        id: 'n-49h',
        created_at: new Date(nowMs - 49 * 60 * 60_000).toISOString(),
        kind: 'wish',
        body: 'Sent two days ago',
        tag: 'tiny',
        status: 'open',
      }),
      makeNote({
        id: 'n-old-draft',
        created_at: new Date(nowMs - 72 * 60 * 60_000).toISOString(),
        kind: 'wish',
        body: 'Unshared private draft',
        tag: 'tiny',
        status: 'open',
        is_draft: true,
      }),
    ]

    await act(async () => {
      root.render(
        <ToastProvider>
          <NotesTab />
        </ToastProvider>,
      )
    })

    const cards = Array.from(container.querySelectorAll('article.card'))
    expect(cards).toHaveLength(3)

    // 20m old note: Edit hidden, Delete still shown
    expect(cards[0].textContent).not.toContain('Edit')
    expect(cards[0].textContent).toContain('Delete')

    // 49h old wish: both Edit and Delete hidden (no footer), wish status buttons still shown
    expect(cards[1].querySelector('footer')).toBeNull()
    expect(cards[1].textContent).not.toContain('Edit')
    expect(cards[1].textContent).not.toContain('Delete')
    expect(cards[1].textContent).toContain('resolved')

    // 72h old private draft: Share it, Edit, and Delete all still shown; React/Reply/Keep hidden
    expect(cards[2].textContent).toContain('Share it')
    expect(cards[2].textContent).toContain('Edit')
    expect(cards[2].textContent).toContain('Delete')
    expect(cards[2].textContent).not.toContain('React')
    expect(cards[2].textContent).not.toContain('Reply')
    expect(cards[2].textContent).not.toContain('Keep')
  })

  it('prompts non-author to send a resolve request (keeping wish unresolved) and lets them cancel it', async () => {
    store.notes = [
      makeNote({
        id: 'n-other-wish',
        created_at: new Date().toISOString(),
        author_id: OTHER_ID,
        kind: 'wish',
        body: 'More stargazing nights',
        tag: 'medium',
        status: 'open',
      }),
    ]

    await act(async () => {
      root.render(
        <ToastProvider>
          <NotesTab />
        </ToastProvider>,
      )
    })

    // Non-author can still move wish to talked about directly
    const talkedBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'talked about')
    await act(async () => {
      talkedBtn!.click()
    })
    expect(rpcMock).toHaveBeenCalledWith('set_wish_status', { p_note: 'n-other-wish', p_status: 'talked_about' })
    rpcMock.mockClear()

    // Clicking resolved opens the approval-request prompt instead of resolving directly
    const resolvedBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'resolved')
    await act(async () => {
      resolvedBtn!.click()
    })
    const prompt = document.body.querySelector<HTMLDivElement>('[data-wish-confirm="other-request"]')
    expect(prompt).not.toBeNull()
    expect(prompt?.textContent).toContain('Moonie')
    expect(rpcMock).not.toHaveBeenCalled()

    // Confirm sending for approval
    const sendBtn = Array.from(prompt!.querySelectorAll('button')).find((b) => b.textContent === 'Send for approval')
    await act(async () => {
      sendBtn!.click()
    })
    expect(rpcMock).toHaveBeenCalledWith('request_wish_resolve', { p_note: 'n-other-wish' })
    // Wish remains in talked_about (not resolved) with a waiting banner + Cancel request button
    expect(store.notes[0].status).toBe('talked_about')
    expect(container.textContent).not.toContain('resolved ✓')
    expect(container.textContent).toContain('Saving your spot until Moonie approves')

    // Non-author can cancel their pending request
    const cancelReqBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Cancel request')
    expect(cancelReqBtn).toBeDefined()
    await act(async () => {
      cancelReqBtn!.click()
    })
    expect(rpcMock).toHaveBeenCalledWith('respond_wish_resolve', { p_note: 'n-other-wish', p_approve: false })
    expect(store.notes[0].resolve_requested_by).toBeNull()
  })

  it('lets the wish author decline or confirm-approve a pending resolve request', async () => {
    store.notes = [
      makeNote({
        id: 'n-my-wish',
        created_at: new Date().toISOString(),
        author_id: ME_ID,
        kind: 'wish',
        body: 'Cozy Sunday pancakes',
        tag: 'tiny',
        status: 'talked_about',
        resolve_requested_by: OTHER_ID,
        resolve_requested_at: new Date().toISOString(),
      }),
    ]

    await act(async () => {
      root.render(
        <ToastProvider>
          <NotesTab />
        </ToastProvider>,
      )
    })

    expect(container.textContent).toContain('Moonie asked to mark this wish resolved')

    // Click Approve & resolve -> shows confirmation prompt first
    const approveBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent === 'Approve & resolve',
    )
    expect(approveBtn).toBeDefined()
    await act(async () => {
      approveBtn!.click()
    })
    const confirmDialog = document.body.querySelector<HTMLDivElement>('[data-wish-confirm="author-approve"]')
    expect(confirmDialog).not.toBeNull()
    expect(rpcMock).not.toHaveBeenCalled()

    const yesBtn = Array.from(confirmDialog!.querySelectorAll('button')).find(
      (b) => b.textContent === 'Yes, mark resolved',
    )
    await act(async () => {
      yesBtn!.click()
    })
    expect(rpcMock).toHaveBeenCalledWith('respond_wish_resolve', { p_note: 'n-my-wish', p_approve: true })
    expect(store.notes[0].status).toBe('resolved')
    expect(container.textContent).toContain('resolved ✓')
  })

  it('renders links inside NoteCard body as safe clickable anchors without opening the full-note popup', async () => {
    store.notes = [
      makeNote({
        id: 'n-url',
        created_at: new Date().toISOString(),
        kind: 'sweet',
        body: `Our song: https://example.com/love-song ${'sweet '.repeat(60)}`,
      }),
    ]

    await act(async () => {
      root.render(
        <ToastProvider>
          <NotesTab />
        </ToastProvider>,
      )
    })

    const link = container.querySelector('a[href="https://example.com/love-song"]') as HTMLAnchorElement | null
    expect(link).not.toBeNull()
    expect(link?.getAttribute('target')).toBe('_blank')
    expect(link?.getAttribute('rel')).toBe('noopener noreferrer')

    await act(async () => {
      link!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    })
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
  })
})
