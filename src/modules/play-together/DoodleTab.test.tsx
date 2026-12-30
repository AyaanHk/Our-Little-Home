import { act } from 'react'
import { createRoot } from 'react-dom/client'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { sendLiveEventMock, toastShowMock, uploadMock, insertMock, selectOrderLimitMock } = vi.hoisted(() => ({
  sendLiveEventMock: vi.fn(),
  toastShowMock: vi.fn(),
  uploadMock: vi.fn(async () => ({ error: null })),
  insertMock: vi.fn(async () => ({ error: null })),
  selectOrderLimitMock: vi.fn(async () => ({ data: [], error: null })),
}))

vi.mock('../../app/AuthProvider', () => ({
  useAuth: () => ({
    profile: { id: 'me-1', display_name: 'Sunny', nickname: null, timezone: 'UTC', avatar: null, role: 'a' },
  }),
}))

vi.mock('../../app/CornerData', () => ({
  useCornerData: () => ({
    sendLiveEvent: sendLiveEventMock,
    subscribeLiveEvent: () => () => undefined,
  }),
  useRealtimeTables: () => undefined,
}))

vi.mock('../../app/Toast', () => ({
  useToast: () => ({ show: toastShowMock }),
}))

vi.mock('../../components/SignedImage', () => ({
  SignedImage: ({ alt }: { alt: string }) => <img alt={alt} />,
}))

vi.mock('../../lib/supabase', () => ({
  supabase: {
    storage: {
      from: () => ({
        upload: uploadMock,
        remove: vi.fn(async () => ({ error: null })),
      }),
    },
    from: () => ({
      select: () => ({
        order: () => ({
          limit: selectOrderLimitMock,
        }),
      }),
      insert: insertMock,
    }),
  },
}))

import { DoodleTab } from './DoodleTab'
import { listOfflineQueue } from '../../lib/offlineQueue'

const SAMPLE_PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

function dispatchCanvasPointer(canvas: HTMLCanvasElement, type: string, x: number, y: number) {
  const ev = new Event(type, { bubbles: true, cancelable: true }) as Event & {
    clientX: number
    clientY: number
    pointerId: number
  }
  Object.defineProperty(ev, 'clientX', { value: x })
  Object.defineProperty(ev, 'clientY', { value: y })
  Object.defineProperty(ev, 'pointerId', { value: 1 })
  canvas.dispatchEvent(ev)
}

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  setter.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

describe('DoodleTab', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>
  let drawRev = 0
  let lastStrokeStyle = ''
  let lastLineWidth = 0
  const origOnLine = navigator.onLine
  const origGetContext = HTMLCanvasElement.prototype.getContext
  const origToDataURL = HTMLCanvasElement.prototype.toDataURL
  const origToBlob = HTMLCanvasElement.prototype.toBlob

  beforeEach(() => {
    localStorage.clear()
    drawRev = 0
    lastStrokeStyle = ''
    lastLineWidth = 0
    sendLiveEventMock.mockClear()
    toastShowMock.mockClear()
    uploadMock.mockClear()
    insertMock.mockClear()
    selectOrderLimitMock.mockClear().mockResolvedValue({ data: [], error: null })
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })

    HTMLCanvasElement.prototype.getContext = vi.fn(() => {
      const ctx = {
        fillStyle: '#FFFDFB',
        strokeStyle: '#000000',
        lineWidth: 1,
        lineCap: 'round',
        font: '',
        textAlign: 'center',
        textBaseline: 'middle',
        fillRect: vi.fn(() => {
          drawRev += 1
        }),
        beginPath: vi.fn(),
        moveTo: vi.fn(),
        lineTo: vi.fn(),
        stroke: vi.fn(function (this: { strokeStyle: string; lineWidth: number }) {
          lastStrokeStyle = this.strokeStyle
          lastLineWidth = this.lineWidth
          drawRev += 1
        }),
        fillText: vi.fn(() => {
          drawRev += 1
        }),
        drawImage: vi.fn(),
      }
      return ctx as unknown as CanvasRenderingContext2D
    }) as unknown as typeof HTMLCanvasElement.prototype.getContext

    HTMLCanvasElement.prototype.toDataURL = vi.fn(() => `data:image/png;base64,${SAMPLE_PNG_BASE64}`)
    HTMLCanvasElement.prototype.toBlob = vi.fn((cb: BlobCallback) => {
      cb(new Blob(['png'], { type: 'image/png' }))
    })

    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: origOnLine })
    HTMLCanvasElement.prototype.getContext = origGetContext
    HTMLCanvasElement.prototype.toDataURL = origToDataURL
    HTMLCanvasElement.prototype.toBlob = origToBlob
  })

  it('renders unified header action pill, supports undo/redo history, and makes Clear undoable', async () => {
    // Give each snapshot a unique suffix so we can verify history transitions
    HTMLCanvasElement.prototype.toDataURL = vi.fn(
      () => `data:image/png;base64,rev${drawRev}`,
    )

    await act(async () => {
      root.render(<DoodleTab />)
    })

    const canvas = container.querySelector('canvas')!
    const undoBtn = container.querySelector('button[aria-label="Undo"]') as HTMLButtonElement
    const redoBtn = container.querySelector('button[aria-label="Redo"]') as HTMLButtonElement
    const clearBtn = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Clear',
    )!

    expect(undoBtn.disabled).toBe(true)
    expect(redoBtn.disabled).toBe(true)
    expect(clearBtn).toBeTruthy()
    expect(clearBtn.closest('.doodle-action-pill')).toBe(undoBtn.closest('.doodle-action-pill'))

    // Draw a stroke
    await act(async () => {
      dispatchCanvasPointer(canvas, 'pointerdown', 10, 10)
      dispatchCanvasPointer(canvas, 'pointermove', 40, 40)
      dispatchCanvasPointer(canvas, 'pointerup', 40, 40)
    })

    expect(undoBtn.disabled).toBe(false)
    expect(redoBtn.disabled).toBe(true)

    // Undo stroke
    await act(async () => {
      undoBtn.click()
    })
    expect(undoBtn.disabled).toBe(true)
    expect(redoBtn.disabled).toBe(false)
    expect(sendLiveEventMock).toHaveBeenCalledWith(
      'doodle_stroke',
      expect.objectContaining({ kind: 'snapshot' }),
    )

    // Redo stroke
    await act(async () => {
      redoBtn.click()
    })
    expect(undoBtn.disabled).toBe(false)
    expect(redoBtn.disabled).toBe(true)

    // Clear pushes onto history so it can be undone
    await act(async () => {
      clearBtn.click()
    })
    expect(undoBtn.disabled).toBe(false)
    expect(redoBtn.disabled).toBe(true)

    await act(async () => {
      undoBtn.click()
    })
    expect(redoBtn.disabled).toBe(false)
  })

  it('opens 18-slot color popover, auto-closes on selection, and closes on Escape / outside click', async () => {
    await act(async () => {
      root.render(<DoodleTab />)
    })

    const moreBtn = container.querySelector('button[aria-label="More colors"]') as HTMLButtonElement
    expect(moreBtn.getAttribute('aria-expanded')).toBe('false')
    expect(container.querySelector('[role="dialog"][aria-label="Color palette"]')).toBeNull()

    // Open popover
    await act(async () => {
      moreBtn.click()
    })
    const popover = container.querySelector('[role="dialog"][aria-label="Color palette"]')!
    expect(popover).not.toBeNull()
    expect(moreBtn.getAttribute('aria-expanded')).toBe('true')
    // 17 curated swatches + 1 custom <input type="color">
    expect(popover.querySelectorAll('button').length).toBe(17)
    expect(popover.querySelector('input[type="color"]')).not.toBeNull()

    // Select a non-pinned color -> auto-closes and marks rainbow button active
    const lavenderBtn = popover.querySelector('button[aria-label="Lavender"]') as HTMLButtonElement
    await act(async () => {
      lavenderBtn.click()
    })
    expect(container.querySelector('[role="dialog"][aria-label="Color palette"]')).toBeNull()
    expect(moreBtn.className).toContain('doodle-rainbow-btn-active')

    // Re-open and close with Escape
    await act(async () => {
      moreBtn.click()
    })
    expect(container.querySelector('[role="dialog"][aria-label="Color palette"]')).not.toBeNull()
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    expect(container.querySelector('[role="dialog"][aria-label="Color palette"]')).toBeNull()

    // Re-open and close with outside pointerdown
    await act(async () => {
      moreBtn.click()
    })
    expect(container.querySelector('[role="dialog"][aria-label="Color palette"]')).not.toBeNull()
    await act(async () => {
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    })
    expect(container.querySelector('[role="dialog"][aria-label="Color palette"]')).toBeNull()
  })

  it('toggles eraser exclusively with colors/stamps, respects brush size, and draws canvas background', async () => {
    await act(async () => {
      root.render(<DoodleTab />)
    })

    const canvas = container.querySelector('canvas')!
    const eraserBtn = container.querySelector('button[aria-label="Eraser"]') as HTMLButtonElement
    const boldBtn = container.querySelector('button[aria-label="Bold"]') as HTMLButtonElement
    const skyBtn = container.querySelector('button[aria-label="Sky"]') as HTMLButtonElement
    const heartStamp = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('💗'),
    )!

    await act(async () => {
      eraserBtn.click()
      boldBtn.click()
    })
    expect(eraserBtn.getAttribute('aria-pressed')).toBe('true')
    expect(skyBtn.getAttribute('aria-pressed')).toBe('false')

    await act(async () => {
      dispatchCanvasPointer(canvas, 'pointerdown', 12, 12)
      dispatchCanvasPointer(canvas, 'pointermove', 24, 24)
      dispatchCanvasPointer(canvas, 'pointerup', 24, 24)
    })
    expect(lastStrokeStyle.toLowerCase()).toBe('#fffdfb')
    expect(lastLineWidth).toBe(14)

    // Stamp deactivates eraser
    await act(async () => {
      heartStamp.click()
    })
    expect(eraserBtn.getAttribute('aria-pressed')).toBe('false')

    // Re-enable eraser, then color swatch deactivates eraser
    await act(async () => {
      eraserBtn.click()
    })
    expect(eraserBtn.getAttribute('aria-pressed')).toBe('true')
    await act(async () => {
      skyBtn.click()
    })
    expect(eraserBtn.getAttribute('aria-pressed')).toBe('false')
    expect(skyBtn.getAttribute('aria-pressed')).toBe('true')
  })

  it('caches doodle draft across unmount/remount and clears it on Start fresh', async () => {
    await act(async () => {
      root.render(<DoodleTab />)
    })

    const canvas = container.querySelector('canvas')!
    const titleInput = container.querySelector('input[type="text"]') as HTMLInputElement

    await act(async () => {
      dispatchCanvasPointer(canvas, 'pointerdown', 15, 15)
      dispatchCanvasPointer(canvas, 'pointermove', 50, 50)
      dispatchCanvasPointer(canvas, 'pointerup', 50, 50)
      setInputValue(titleInput, 'Little heart')
    })

    // Unmount flushes draft synchronously
    await act(async () => {
      root.unmount()
    })
    const cached = localStorage.getItem('olc-draft|me-1|doodle')
    expect(cached).not.toBeNull()
    expect(JSON.parse(cached!).title).toBe('Little heart')

    // Remount restores draft and DraftRestoredBanner
    root = createRoot(container)
    await act(async () => {
      root.render(<DoodleTab />)
    })
    const restoredInput = container.querySelector('input[type="text"]') as HTMLInputElement
    expect(restoredInput.value).toBe('Little heart')
    expect(container.textContent).toContain('We kept your words safe')

    const startFresh = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Start fresh',
    )!
    await act(async () => {
      startFresh.click()
    })
    expect(localStorage.getItem('olc-draft|me-1|doodle')).toBeNull()
    expect(restoredInput.value).toBe('')
  })

  it('queues doodle offline when saving without network and shows Waiting to sync preview', async () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })

    await act(async () => {
      root.render(<DoodleTab />)
    })

    const canvas = container.querySelector('canvas')!
    const titleInput = container.querySelector('input[type="text"]') as HTMLInputElement
    const saveBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Save doodle'),
    )!

    await act(async () => {
      dispatchCanvasPointer(canvas, 'pointerdown', 10, 10)
      dispatchCanvasPointer(canvas, 'pointermove', 60, 60)
      dispatchCanvasPointer(canvas, 'pointerup', 60, 60)
      setInputValue(titleInput, 'Rainy day cat')
    })

    await act(async () => {
      saveBtn.click()
    })

    const queue = listOfflineQueue('me-1')
    expect(queue).toHaveLength(1)
    expect(queue[0].kind).toBe('doodle')
    if (queue[0].kind === 'doodle') {
      expect(queue[0].title).toBe('Rainy day cat')
      expect(queue[0].dataUrl).toContain('data:image/png;base64,')
    }
    expect(localStorage.getItem('olc-draft|me-1|doodle')).toBeNull()
    expect(container.textContent).toContain('Rainy day cat')
    expect(container.textContent).toContain('Waiting to sync')
    expect(toastShowMock).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringContaining('Saved offline') }),
    )
    expect(uploadMock).not.toHaveBeenCalled()
  })
})
