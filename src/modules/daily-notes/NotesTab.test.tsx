import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { ToastProvider } from '../../app/Toast'
import { notePreview, type Note, type WishStatus } from '../../lib/notes'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const ME_ID = 'user-me'
const OTHER_ID = 'user-other'

const { store, refreshCornerMock, rpcMock } = vi.hoisted(() => ({
  store: { notes: [] as Note[] },
  refreshCornerMock: vi.fn(async () => undefined),
  rpcMock: vi.fn(),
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
  useCornerData: () => ({
    data: null,
    refresh: refreshCornerMock,
  }),
}))

vi.mock('../../components/SignedImage', () => ({
  SignedImage: ({
    path,
    alt,
    fit,
    onImageLoad,
  }: {
    path: string
    alt: string
    fit?: 'cover' | 'natural'
    onImageLoad?: (dims: { width: number; height: number }) => void
  }) => (
    <img
      data-testid="signed-image"
      data-path={path}
      data-fit={fit ?? 'cover'}
      alt={alt}
      onLoad={(e) => {
        const img = e.currentTarget
        if (img.naturalWidth > 0 && img.naturalHeight > 0) {
          onImageLoad?.({ width: img.naturalWidth, height: img.naturalHeight })
        }
      }}
    />
  ),
}))

vi.mock('../../lib/supabase', () => ({
  isConfigured: true,
  supabase: {
    rpc: rpcMock,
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
    rpcMock.mockImplementation((fn: string, args: { p_note: string; p_status: WishStatus }) => {
      if (fn === 'set_wish_status') {
        store.notes = store.notes.map((n) =>
          n.id === args.p_note
            ? { ...n, status: args.p_status, resolved_at: args.p_status === 'resolved' ? '2026-12-14T12:00:00Z' : null }
            : n,
        )
      }
      return Promise.resolve({ error: null })
    })
    store.notes = [
      makeNote({
        id: 'n-long',
        created_at: '2026-12-14T11:00:00Z',
        kind: 'sweet',
        body: longDots,
        photo_path: `notes/${ME_ID}/pic.webp`,
      }),
      makeNote({
        id: 'n-wish',
        created_at: '2026-12-14T10:00:00Z',
        kind: 'wish',
        body: 'More evening walks\ntogether please',
        tag: 'tiny',
        status: 'open',
      }),
    ]
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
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

    const dialog = container.querySelector('[role="dialog"]')
    expect(dialog).not.toBeNull()
    expect(dialog?.textContent).toContain(longDots)
    const bodyP = dialog?.querySelector('article p')
    expect(bodyP?.className).toContain('[overflow-wrap:anywhere]')

    const img = dialog?.querySelector('[data-testid="signed-image"]')
    expect(img?.getAttribute('data-path')).toBe(`notes/${ME_ID}/pic.webp`)
    expect(dialog?.textContent).toContain('Edit')
    expect(dialog?.textContent).toContain('Delete')

    // Close via Escape key
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    expect(container.querySelector('[role="dialog"]')).toBeNull()

    // Re-open and close via Close button
    await act(async () => {
      rows[0].click()
    })
    const closeBtn = container.querySelector('[role="dialog"] button[aria-label="Close"]') as HTMLButtonElement | null
    expect(closeBtn).not.toBeNull()
    await act(async () => {
      closeBtn!.click()
    })
    expect(container.querySelector('[role="dialog"]')).toBeNull()
  })

  it('opens via keyboard Enter and Space, updates wish status in sync across modal and table', async () => {
    await renderInTableView()

    const wishRow = container.querySelectorAll('tbody tr')[1]
    await act(async () => {
      wishRow.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain('More evening walks')

    // Close and re-open with Space
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    expect(container.querySelector('[role="dialog"]')).toBeNull()

    await act(async () => {
      wishRow.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }))
    })
    const dialog = container.querySelector('[role="dialog"]')
    expect(dialog).not.toBeNull()

    const resolvedBtn = Array.from(dialog!.querySelectorAll('button')).find((b) => b.textContent === 'resolved')
    expect(resolvedBtn).toBeDefined()
    await act(async () => {
      resolvedBtn!.click()
    })

    expect(rpcMock).toHaveBeenCalledWith('set_wish_status', { p_note: 'n-wish', p_status: 'resolved' })
    // Both opened NoteCard and underlying table row update to resolved
    expect(container.querySelector('[role="dialog"]')?.textContent).toContain('resolved ✓')
    expect(container.querySelectorAll('tbody tr')[1].textContent).toContain('resolved')
  })

  it('closes the Sheet on delete and keeps Undo toast restoring the note into the table', async () => {
    await renderInTableView()

    const rows = Array.from(container.querySelectorAll<HTMLTableRowElement>('tbody tr'))
    await act(async () => {
      rows[0].click()
    })

    const dialog = container.querySelector('[role="dialog"]')
    const deleteBtn = Array.from(dialog!.querySelectorAll('button')).find((b) => b.textContent === 'Delete')
    expect(deleteBtn).toBeDefined()

    await act(async () => {
      deleteBtn!.click()
    })

    // Sheet closes cleanly and table now shows only the remaining wish
    expect(container.querySelector('[role="dialog"]')).toBeNull()
    expect(container.querySelectorAll('tbody tr')).toHaveLength(1)

    // Undo toast is present and restores the deleted note
    const undoBtn = Array.from(container.querySelectorAll('button')).find((b) => b.textContent === 'Undo')
    expect(undoBtn).toBeDefined()
    await act(async () => {
      undoBtn!.click()
    })

    expect(container.querySelectorAll('tbody tr')).toHaveLength(2)
  })

  it('uses default fixed Sheet sizing for text-only notes and image-aware sizing for notes with photos', async () => {
    await renderInTableView()

    const rows = Array.from(container.querySelectorAll<HTMLTableRowElement>('tbody tr'))

    // Row 1: note WITHOUT a photo -> exact default Sheet sizing
    await act(async () => {
      rows[1].click()
    })
    const textDialog = container.querySelector<HTMLDivElement>('[role="dialog"]')
    expect(textDialog).not.toBeNull()
    expect(textDialog?.getAttribute('data-sheet-size')).toBe('default')
    expect(textDialog?.className).toContain('max-w-lg')
    expect(textDialog?.className).toContain('max-h-[85dvh]')
    expect(textDialog?.className).not.toContain('sheet-media')
    expect(textDialog?.style.getPropertyValue('--sheet-media-width')).toBe('')

    // Close text-only Sheet
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    expect(container.querySelector('[role="dialog"]')).toBeNull()

    // Row 0: note WITH a photo -> image-aware media Sheet sizing + natural image fit
    await act(async () => {
      rows[0].click()
    })
    const mediaDialog = container.querySelector<HTMLDivElement>('[role="dialog"]')
    expect(mediaDialog).not.toBeNull()
    expect(mediaDialog?.getAttribute('data-sheet-size')).toBe('media')
    expect(mediaDialog?.className).toContain('sheet-media')
    expect(mediaDialog?.className).toContain('max-h-[90dvh]')
    expect(mediaDialog?.className).not.toContain('max-w-lg')

    const img = mediaDialog?.querySelector<HTMLImageElement>('[data-testid="signed-image"]')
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
    const reopenedTextDialog = container.querySelector<HTMLDivElement>('[role="dialog"]')
    expect(reopenedTextDialog?.getAttribute('data-sheet-size')).toBe('default')
    expect(reopenedTextDialog?.className).toContain('max-w-lg')
    expect(reopenedTextDialog?.style.getPropertyValue('--sheet-media-width')).toBe('')
  })

  it('keeps default cover image fit in normal Card view', async () => {
    await act(async () => {
      root.render(
        <ToastProvider>
          <NotesTab />
        </ToastProvider>,
      )
    })

    const cardImg = container.querySelector('[data-testid="signed-image"]')
    expect(cardImg).not.toBeNull()
    expect(cardImg?.getAttribute('data-fit')).toBe('cover')
  })
})
