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

    const closeBtn = container.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!
    const firstBtn = container.querySelector<HTMLButtonElement>('#first-action')!
    const lastBtn = container.querySelector<HTMLButtonElement>('#last-action')!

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
    expect(container.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })
})
