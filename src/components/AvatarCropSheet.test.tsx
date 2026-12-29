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

  it('renders circular crop controls, updates zoom/nudge, and calls cropAndCompressAvatar on save', async () => {
    const file = new File([new Uint8Array(500)], 'wide.jpg', { type: 'image/jpeg' })
    const onSave = vi.fn()
    const onClose = vi.fn()

    await act(async () => {
      root.render(<AvatarCropSheet file={file} onClose={onClose} onSave={onSave} />)
    })

    const dialog = document.body.querySelector('[role="dialog"]')!
    expect(dialog.textContent).toContain('Frame your profile photo')

    const slider = dialog.querySelector('input[type="range"]') as HTMLInputElement
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      setter.call(slider, '1.5')
      slider.dispatchEvent(new Event('input', { bubbles: true }))
      slider.dispatchEvent(new Event('change', { bubbles: true }))
    })

    const rightBtn = dialog.querySelector('button[aria-label="Move photo right"]') as HTMLButtonElement
    await act(async () => {
      rightBtn.click()
    })

    const saveBtn = Array.from(dialog.querySelectorAll('button')).find((b) =>
      b.textContent?.trim() === 'Save photo',
    )!
    await act(async () => {
      saveBtn.click()
    })

    expect(cropMock).toHaveBeenCalledWith(file, expect.objectContaining({ panX: -0.16, panY: 0, zoom: 1.5 }))
    expect(onSave).toHaveBeenCalledTimes(1)
  })
})
