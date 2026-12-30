import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ThemeProvider, useTheme } from './ThemeProvider'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function Probe() {
  const { accent, effectiveAccent, previewAccent, previewSecondsLeft, startPreviewAccent, stopPreviewAccent } = useTheme()
  return (
    <div>
      <span data-testid="accent">{accent}</span>
      <span data-testid="effective">{effectiveAccent}</span>
      <span data-testid="preview">{previewAccent ?? 'none'}</span>
      <span data-testid="seconds">{previewSecondsLeft}</span>
      <button type="button" onClick={() => startPreviewAccent('spring_blossom', 10_000)}>
        preview-matcha
      </button>
      <button type="button" onClick={() => stopPreviewAccent()}>
        stop
      </button>
    </div>
  )
}

describe('ThemeProvider previewAccent', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    vi.useFakeTimers()
    localStorage.clear()
    delete document.documentElement.dataset.accent
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation(() => ({
        matches: false,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      })),
    })
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.useRealTimers()
  })

  it('applies preview accent immediately to documentElement without persisting and reverts after 10s', () => {
    act(() => {
      root.render(
        <ThemeProvider>
          <Probe />
        </ThemeProvider>,
      )
    })

    expect(document.documentElement.dataset.accent).toBeUndefined()

    const previewBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('preview-matcha'),
    )!
    act(() => {
      previewBtn.click()
    })

    expect(document.documentElement.dataset.accent).toBe('spring_blossom')
    expect(container.querySelector('[data-testid="accent"]')?.textContent).toBe('blush')
    expect(container.querySelector('[data-testid="effective"]')?.textContent).toBe('spring_blossom')
    expect(container.querySelector('[data-testid="seconds"]')?.textContent).toBe('10')
    expect(localStorage.getItem('olc-accent')).toBeNull()

    act(() => {
      vi.advanceTimersByTime(10_000)
    })

    expect(document.documentElement.dataset.accent).toBeUndefined()
    expect(container.querySelector('[data-testid="preview"]')?.textContent).toBe('none')
    expect(container.querySelector('[data-testid="seconds"]')?.textContent).toBe('0')
  })
})
