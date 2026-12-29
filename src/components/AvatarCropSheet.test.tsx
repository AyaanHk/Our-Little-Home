import { act } from 'react'
import { createRoot } from 'react-dom/client'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { cropMock } = vi.hoisted(() => ({
  cropMock: vi.fn(async () => new File([new Uint8Array(1200)], 'avatar.webp', { type: 'image/webp' })),
}))

vi.mock('../lib/image', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/image')>()
  return {
    ...actual,
    cropAndCompressAvatar: cropMock,
  }
})

import { AvatarCropSheet } from './AvatarCropSheet'

describe('AvatarCropSheet', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>
  const origCreateObjUrl = URL.createObjectURL
  const origRevokeObjUrl = URL.revokeObjectURL

  beforeEach(() => {
    cropMock.mockClear()
    URL.createObjectURL = vi.fn(() => 'blob:avatar-preview')
    URL.revokeObjectURL = vi.fn()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    URL.createObjectURL = origCreateObjUrl
    URL.revokeObjectURL = origRevokeObjUrl
  })

  function dispatchPointer(el: Element, type: string, pointerId: number, clientX: number, clientY: number) {
    const ev = new Event(type, { bubbles: true, cancelable: true })
    Object.assign(ev, { pointerId, clientX, clientY })
    el.dispatchEvent(ev)
  }

  it('renders only Center (no arrow buttons), supports 1x–10x slider zoom, and calls cropAndCompressAvatar on save', async () => {
    const file = new File([new Uint8Array(500)], 'wide.jpg', { type: 'image/jpeg' })
    const onSave = vi.fn()
    const onClose = vi.fn()

    await act(async () => {
      root.render(<AvatarCropSheet file={file} onClose={onClose} onSave={onSave} />)
    })

    const dialog = document.body.querySelector('[role="dialog"]')!
    expect(dialog.textContent).toContain('Frame your profile photo')

    for (const label of ['Move photo left', 'Move photo up', 'Move photo down', 'Move photo right']) {
      expect(dialog.querySelector(`button[aria-label="${label}"]`)).toBeNull()
    }
    const centerBtn = Array.from(dialog.querySelectorAll('button')).find((b) =>
      b.textContent?.trim() === 'Center',
    )
    expect(centerBtn).toBeTruthy()

    const slider = dialog.querySelector('input[type="range"]') as HTMLInputElement
    expect(slider.min).toBe('1')
    expect(slider.max).toBe('10')

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      setter.call(slider, '8.5')
      slider.dispatchEvent(new Event('input', { bubbles: true }))
      slider.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(dialog.textContent).toContain('8.5×')

    const saveBtn = Array.from(dialog.querySelectorAll('button')).find((b) =>
      b.textContent?.trim() === 'Save photo',
    )!
    await act(async () => {
      saveBtn.click()
    })

    expect(cropMock).toHaveBeenCalledWith(file, expect.objectContaining({ panX: 0, panY: 0, zoom: 8.5 }))
    expect(onSave).toHaveBeenCalledTimes(1)
  })

  it('supports two-finger pinch-to-zoom, clamps zoom to [1, 10], and resets with Center', async () => {
    const file = new File([new Uint8Array(500)], 'portrait.jpg', { type: 'image/jpeg' })
    const onSave = vi.fn()

    await act(async () => {
      root.render(<AvatarCropSheet file={file} onClose={vi.fn()} onSave={onSave} />)
    })

    const dialog = document.body.querySelector('[role="dialog"]')!
    const stage = dialog.querySelector('.avatar-crop-stage')!

    // Pinch apart: distance 100px -> 250px => 1x -> 2.5x
    await act(async () => {
      dispatchPointer(stage, 'pointerdown', 1, 100, 120)
      dispatchPointer(stage, 'pointerdown', 2, 200, 120)
      dispatchPointer(stage, 'pointermove', 1, 25, 120)
      dispatchPointer(stage, 'pointermove', 2, 275, 120)
      dispatchPointer(stage, 'pointerup', 1, 25, 120)
      dispatchPointer(stage, 'pointerup', 2, 275, 120)
    })
    expect(dialog.textContent).toContain('2.5×')

    // Save should receive the pinched zoom value
    const saveBtn = Array.from(dialog.querySelectorAll('button')).find((b) =>
      b.textContent?.trim() === 'Save photo',
    )!
    await act(async () => {
      saveBtn.click()
    })
    expect(cropMock).toHaveBeenCalledWith(file, expect.objectContaining({ zoom: 2.5 }))

    // Pinch closer past 1x -> clamped at 1.0x
    await act(async () => {
      dispatchPointer(stage, 'pointerdown', 3, 20, 120)
      dispatchPointer(stage, 'pointerdown', 4, 220, 120)
      dispatchPointer(stage, 'pointermove', 3, 110, 120)
      dispatchPointer(stage, 'pointermove', 4, 130, 120)
      dispatchPointer(stage, 'pointerup', 3, 110, 120)
      dispatchPointer(stage, 'pointerup', 4, 130, 120)
    })
    expect(dialog.textContent).toContain('1.0×')

    // Pinch way out -> clamped at 10.0x, then Center resets back to 1.0x
    await act(async () => {
      dispatchPointer(stage, 'pointerdown', 5, 115, 120)
      dispatchPointer(stage, 'pointerdown', 6, 125, 120)
      dispatchPointer(stage, 'pointermove', 5, -50, 120)
      dispatchPointer(stage, 'pointermove', 6, 300, 120)
      dispatchPointer(stage, 'pointerup', 5, -50, 120)
      dispatchPointer(stage, 'pointerup', 6, 300, 120)
    })
    expect(dialog.textContent).toContain('10.0×')

    const centerBtn = Array.from(dialog.querySelectorAll('button')).find((b) =>
      b.textContent?.trim() === 'Center',
    )!
    await act(async () => {
      centerBtn.click()
    })
    expect(dialog.textContent).toContain('1.0×')
  })

  it('M6: supports keyboard arrow-key panning, +/- zoom, and Home reset on the crop stage', async () => {
    const file = new File([new Uint8Array(500)], 'wide.jpg', { type: 'image/jpeg' })
    const onSave = vi.fn()

    await act(async () => {
      root.render(<AvatarCropSheet file={file} onClose={vi.fn()} onSave={onSave} />)
    })

    const dialog = document.body.querySelector('[role="dialog"]')!
    const stage = dialog.querySelector('.avatar-crop-stage') as HTMLElement
    expect(stage.getAttribute('tabindex')).toBe('0')

    await act(async () => {
      stage.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
      stage.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
      stage.dispatchEvent(new KeyboardEvent('keydown', { key: '+', bubbles: true }))
    })
    expect(dialog.textContent).toContain('1.3×')

    const saveBtn = Array.from(dialog.querySelectorAll('button')).find((b) =>
      b.textContent?.trim() === 'Save photo',
    )!
    await act(async () => {
      saveBtn.click()
    })
    expect(cropMock).toHaveBeenCalledWith(file, expect.objectContaining({ panX: 0.15, panY: -0.15, zoom: 1.25 }))

    await act(async () => {
      stage.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
    })
    expect(dialog.textContent).toContain('1.0×')
  })
})
