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
})
