import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { ToastProvider } from '../app/Toast'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { createSignedUrlMock, fetchImageFileMock, saveFileToPhoneMock } = vi.hoisted(() => ({
  createSignedUrlMock: vi.fn(),
  fetchImageFileMock: vi.fn(),
  saveFileToPhoneMock: vi.fn(),
}))

vi.mock('../lib/supabase', () => ({
  isConfigured: true,
  supabase: {
    storage: {
      from: () => ({
        createSignedUrl: createSignedUrlMock,
      }),
    },
  },
}))

vi.mock('../lib/saveToPhone', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/saveToPhone')>()
  return {
    ...actual,
    fetchImageFile: fetchImageFileMock,
    saveFileToPhone: saveFileToPhoneMock,
  }
})

import { SignedImage } from './SignedImage'

describe('SignedImage', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    createSignedUrlMock.mockReset()
    fetchImageFileMock.mockReset()
    saveFileToPhoneMock.mockReset()
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.useRealTimers()
  })

  it('renders a loading placeholder while the signed URL is pending and falls back cleanly on error', async () => {
    let resolveUrl!: (value: { data: { signedUrl: string } | null; error: unknown }) => void
    createSignedUrlMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveUrl = resolve
        }),
    )

    await act(async () => {
      root.render(<SignedImage path="notes/u1/pending.webp" alt="Pending photo" fit="natural" />)
    })

    const skeleton = container.querySelector('div[aria-hidden="true"]')
    expect(skeleton).not.toBeNull()
    expect(skeleton?.className).toContain('animate-pulse')

    await act(async () => {
      resolveUrl({ data: null, error: new Error('storage error') })
    })

    expect(container.textContent).toContain("This photo can't be shown right now.")
  })

  it('renders inside the padded frame with object-contain when fit is omitted (Card view default)', async () => {
    createSignedUrlMock.mockResolvedValueOnce({
      data: { signedUrl: 'https://example.test/contain.webp' },
      error: null,
    })

    await act(async () => {
      root.render(<SignedImage path="notes/u1/contain.webp" alt="Framed photo" />)
    })

    const frame = container.querySelector('.note-photo-frame')
    expect(frame).not.toBeNull()

    const img = frame?.querySelector('img')
    expect(img).not.toBeNull()
    expect(img?.getAttribute('data-fit')).toBe('contain')
    expect(img?.getAttribute('loading')).toBe('lazy')
    expect(img?.classList.contains('object-contain')).toBe(true)
    expect(img?.classList.contains('h-auto')).toBe(true)
    expect(img?.classList.contains('w-auto')).toBe(true)
    expect(img?.classList.contains('max-h-96')).toBe(true)
    expect(img?.classList.contains('max-w-full')).toBe(true)
    expect(img?.classList.contains('object-cover')).toBe(false)
    expect(img?.classList.contains('w-full')).toBe(false)
  })

  it('renders without fixed distorting constraints in natural fit mode and reports natural dimensions on load', async () => {
    createSignedUrlMock.mockResolvedValueOnce({
      data: { signedUrl: 'https://example.test/natural.webp' },
      error: null,
    })
    const onImageLoad = vi.fn()

    await act(async () => {
      root.render(
        <SignedImage
          path="notes/u1/natural.webp"
          alt="Natural photo"
          fit="natural"
          onImageLoad={onImageLoad}
        />,
      )
    })

    const img = container.querySelector('img')
    expect(img).not.toBeNull()
    expect(img?.getAttribute('data-fit')).toBe('natural')
    expect(img?.getAttribute('loading')).toBe('eager')
    expect(img?.classList.contains('object-contain')).toBe(true)
    expect(img?.classList.contains('h-auto')).toBe(true)
    expect(img?.classList.contains('w-auto')).toBe(true)
    expect(img?.classList.contains('max-w-full')).toBe(true)
    expect(img?.classList.contains('max-h-[62dvh]')).toBe(true)
    expect(img?.classList.contains('md:max-h-[68dvh]')).toBe(true)
    expect(img?.classList.contains('object-cover')).toBe(false)
    expect(img?.classList.contains('w-full')).toBe(false)
    expect(img?.classList.contains('max-h-96')).toBe(false)

    Object.defineProperty(img!, 'naturalWidth', { configurable: true, value: 1200 })
    Object.defineProperty(img!, 'naturalHeight', { configurable: true, value: 800 })
    await act(async () => {
      img!.dispatchEvent(new Event('load', { bubbles: true }))
    })

    expect(onImageLoad).toHaveBeenCalledWith({ width: 1200, height: 800 })
  })

  it('opens the full-screen lightbox when expandable, supports Save, ignores clicks on the image, and closes on backdrop or Escape', async () => {
    vi.useFakeTimers()
    const fakeFile = new File([new Uint8Array(4)], 'our-corner-2026-12-14-sunny.webp', { type: 'image/webp' })
    createSignedUrlMock.mockResolvedValueOnce({
      data: { signedUrl: 'https://example.test/expandable.webp' },
      error: null,
    })
    fetchImageFileMock.mockResolvedValue(fakeFile)
    saveFileToPhoneMock.mockResolvedValue('downloaded')

    await act(async () => {
      root.render(
        <ToastProvider>
          <SignedImage
            path="notes/u1/expandable.webp"
            alt="Photo added by You"
            expandable
            downloadName="our-corner-2026-12-14-sunny.webp"
          />
        </ToastProvider>,
      )
    })

    const trigger = container.querySelector<HTMLButtonElement>('button.note-photo-frame')
    expect(trigger).not.toBeNull()

    // Open lightbox
    await act(async () => {
      trigger!.click()
    })

    const lightbox = document.body.querySelector<HTMLDivElement>('[data-lightbox="true"]')
    expect(lightbox).not.toBeNull()
    expect(lightbox?.getAttribute('role')).toBe('dialog')
    expect(lightbox?.getAttribute('data-state')).toBe('open')

    // Clicking the image itself does NOT close the lightbox
    const fullImg = lightbox?.querySelector<HTMLImageElement>('img')
    expect(fullImg).not.toBeNull()
    expect(fullImg?.classList.contains('object-contain')).toBe(true)
    await act(async () => {
      fullImg!.click()
      vi.advanceTimersByTime(250)
    })
    expect(document.body.querySelector('[data-lightbox="true"]')).not.toBeNull()

    // Clicking Save invokes saveToPhone and keeps lightbox open
    const saveBtn = Array.from(lightbox!.querySelectorAll('button')).find((b) => b.textContent === 'Save')
    expect(saveBtn).toBeDefined()
    await act(async () => {
      saveBtn!.click()
    })
    expect(fetchImageFileMock).toHaveBeenCalledWith(
      'https://example.test/expandable.webp',
      'our-corner-2026-12-14-sunny.webp',
    )
    expect(saveFileToPhoneMock).toHaveBeenCalledWith(fakeFile)
    expect(document.body.querySelector('[data-lightbox="true"]')).not.toBeNull()
    expect(container.textContent).toContain('Photo saved')

    // Clicking backdrop starts smooth close and unmounts after animation
    await act(async () => {
      lightbox!.click()
    })
    expect(document.body.querySelector('[data-lightbox="true"]')?.getAttribute('data-state')).toBe('closing')
    await act(async () => {
      vi.advanceTimersByTime(200)
    })
    expect(document.body.querySelector('[data-lightbox="true"]')).toBeNull()

    // Re-open and close with Escape
    await act(async () => {
      trigger!.click()
    })
    expect(document.body.querySelector('[data-lightbox="true"]')).not.toBeNull()
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      vi.advanceTimersByTime(200)
    })
    expect(document.body.querySelector('[data-lightbox="true"]')).toBeNull()
  })

  it('shows a friendly error toast if saving fails', async () => {
    createSignedUrlMock.mockResolvedValueOnce({
      data: { signedUrl: 'https://example.test/fail-save.webp' },
      error: null,
    })
    fetchImageFileMock.mockRejectedValue(new Error('network error'))

    await act(async () => {
      root.render(
        <ToastProvider>
          <SignedImage path="notes/u1/fail-save.webp" alt="Photo added by You" expandable />
        </ToastProvider>,
      )
    })

    const trigger = container.querySelector<HTMLButtonElement>('button.note-photo-frame')
    await act(async () => {
      trigger!.click()
    })

    const lightbox = document.body.querySelector<HTMLDivElement>('[data-lightbox="true"]')
    const saveBtn = Array.from(lightbox!.querySelectorAll('button')).find((b) => b.textContent === 'Save')
    await act(async () => {
      saveBtn!.click()
    })

    expect(container.textContent).toContain("Couldn't save that photo right now.")
  })
})
