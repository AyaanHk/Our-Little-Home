import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Sheet } from './Sheet'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('Sheet focus trap', () => {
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

  it('traps Tab / Shift+Tab inside the dialog, closes on Escape, and restores focus to the trigger', async () => {
    function Harness() {
      const [open, setOpen] = useState(false)
      return (
        <div>
          <button type="button" id="open-btn" onClick={() => setOpen(true)}>
            Open sheet
          </button>
          <Sheet open={open} onClose={() => setOpen(false)} title="Test dialog">
            <button type="button" id="first-action">
              First action
            </button>
            <button type="button" id="last-action">
              Last action
            </button>
          </Sheet>
        </div>
      )
    }

    await act(async () => {
      root.render(<Harness />)
    })

    const trigger = container.querySelector<HTMLButtonElement>('#open-btn')!
    trigger.focus()
    expect(document.activeElement).toBe(trigger)

    await act(async () => {
      trigger.click()
    })

    const closeBtn = document.body.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!
    const firstBtn = document.body.querySelector<HTMLButtonElement>('#first-action')!
    const lastBtn = document.body.querySelector<HTMLButtonElement>('#last-action')!

    // Focus moves into the sheet on open (first focusable = Close button)
    expect(document.activeElement).toBe(closeBtn)

    // Tab cycles forward and wraps around
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
    })
    expect(document.activeElement).toBe(firstBtn)

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
    })
    expect(document.activeElement).toBe(lastBtn)

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
    })
    expect(document.activeElement).toBe(closeBtn)

    // Shift+Tab wraps backward to the last focusable
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true }))
    })
    expect(document.activeElement).toBe(lastBtn)

    // Escape closes the sheet and restores focus to the trigger button
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('focuses the first form field instead of the Close button and keeps focus across inline onClose re-renders', async () => {
    function FormHarness() {
      const [val, setVal] = useState('')
      return (
        <Sheet open onClose={() => undefined} title="Name prompt">
          <input
            type="text"
            aria-label="Your name"
            value={val}
            onChange={(e) => setVal(e.target.value)}
          />
          <button type="submit">Save</button>
        </Sheet>
      )
    }

    await act(async () => {
      root.render(<FormHarness />)
    })

    const input = document.body.querySelector<HTMLInputElement>('input[aria-label="Your name"]')!
    expect(document.activeElement).toBe(input)

    // Typing causes parent re-render with a fresh inline onClose; focus must remain on the input
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      setter?.call(input, 'Sunny')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(input.value).toBe('Sunny')
    expect(document.activeElement).toBe(input)
  })

  it('focuses the dialog container instead of a form field when autoFocusField is false', async () => {
    await act(async () => {
      root.render(
        <Sheet open onClose={() => undefined} title="Compose" autoFocusField={false}>
          <textarea aria-label="Message" />
        </Sheet>,
      )
    })
    const dialog = document.body.querySelector('[role="dialog"]')
    const textarea = document.body.querySelector('textarea[aria-label="Message"]')
    expect(document.activeElement).toBe(dialog)
    expect(document.activeElement).not.toBe(textarea)
  })

  it('keeps maxHeight within short landscape visualViewport height when the keyboard shrinks the viewport', async () => {
    const listeners = new Map<string, Set<() => void>>()
    const mockVv = {
      height: 160,
      offsetTop: 12,
      addEventListener: (event: string, fn: () => void) => {
        if (!listeners.has(event)) listeners.set(event, new Set())
        listeners.get(event)!.add(fn)
      },
      removeEventListener: (event: string, fn: () => void) => {
        listeners.get(event)?.delete(fn)
      },
    }
    const prevDescriptor = Object.getOwnPropertyDescriptor(window, 'visualViewport')
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: mockVv })

    try {
      await act(async () => {
        root.render(
          <Sheet open onClose={() => undefined} title="Landscape sheet">
            <p>Short keyboard test</p>
          </Sheet>,
        )
      })
      const dialog = document.body.querySelector<HTMLDivElement>('[role="dialog"]')!
      const backdrop = dialog.parentElement as HTMLDivElement
      expect(backdrop.style.top).toBe('12px')
      expect(backdrop.style.height).toBe('160px')
      const maxH = parseInt(dialog.style.maxHeight, 10)
      expect(maxH).toBeLessThanOrEqual(152)
      expect(maxH).toBeGreaterThanOrEqual(120)
    } finally {
      if (prevDescriptor) {
        Object.defineProperty(window, 'visualViewport', prevDescriptor)
      } else {
        delete (window as unknown as { visualViewport?: unknown }).visualViewport
      }
    }
  })

  it('centers the dialog as a floating rounded card when placement="center"', async () => {
    await act(async () => {
      root.render(
        <Sheet open onClose={() => undefined} title="Centered menu" placement="center" autoFocusField={false}>
          <p>Floating content</p>
        </Sheet>,
      )
    })
    const dialog = document.body.querySelector<HTMLDivElement>('[role="dialog"][data-sheet-placement="center"]')!
    expect(dialog).not.toBeNull()
    expect(dialog.className).toContain('rounded-bubble')
    expect(dialog.className).not.toContain('rounded-t-bubble')
    expect(dialog.parentElement?.className).toContain('items-center')
    expect(dialog.parentElement?.className).not.toContain('items-end')
  })

  it('centers media dialogs cleanly when size="media" and placement="center"', async () => {
    await act(async () => {
      root.render(
        <Sheet open onClose={() => undefined} title="Centered media" size="media" placement="center" autoFocusField={false}>
          <p>Photo note</p>
        </Sheet>,
      )
    })
    const dialog = document.body.querySelector<HTMLDivElement>('[role="dialog"][data-sheet-size="media"][data-sheet-placement="center"]')!
    expect(dialog).not.toBeNull()
    expect(dialog.className).toContain('rounded-bubble')
    expect(dialog.className).toContain('max-h-[82dvh]')
    expect(dialog.parentElement?.className).toContain('items-center')
    expect(dialog.parentElement?.className).not.toContain('items-end')
  })
})
