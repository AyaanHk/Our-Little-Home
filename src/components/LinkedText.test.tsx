import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LinkedText } from './LinkedText'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe('LinkedText', () => {
  let container: HTMLDivElement | null = null
  let root: ReturnType<typeof createRoot> | null = null

  afterEach(() => {
    if (root) act(() => root!.unmount())
    container?.remove()
    container = null
    root = null
  })

  it('renders clickable safe links and stops click propagation to parent handlers', () => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    const parentClick = vi.fn()

    act(() => {
      root!.render(
        <div onClick={parentClick}>
          <LinkedText text="Check out https://example.com/bali, so pretty!" />
        </div>,
      )
    })

    const link = container.querySelector('a')
    expect(link).not.toBeNull()
    expect(link?.getAttribute('href')).toBe('https://example.com/bali')
    expect(link?.getAttribute('target')).toBe('_blank')
    expect(link?.getAttribute('rel')).toBe('noopener noreferrer')
    expect(link?.className).toContain('prose-link')
    expect(link?.textContent).toBe('https://example.com/bali')

    act(() => {
      link!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    })
    expect(parentClick).not.toHaveBeenCalled()
  })
})
