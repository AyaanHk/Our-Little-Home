import { act } from 'react'
import { createRoot } from 'react-dom/client'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { createSignedUrlMock } = vi.hoisted(() => ({
  createSignedUrlMock: vi.fn(),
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

import { SignedImage } from './SignedImage'

describe('SignedImage', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    createSignedUrlMock.mockReset()
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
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

  it('keeps default cover styling when fit is omitted', async () => {
    createSignedUrlMock.mockResolvedValueOnce({
      data: { signedUrl: 'https://example.test/cover.webp' },
      error: null,
    })

    await act(async () => {
      root.render(<SignedImage path="notes/u1/cover.webp" alt="Cover photo" />)
    })

    const img = container.querySelector('img')
    expect(img).not.toBeNull()
    expect(img?.getAttribute('data-fit')).toBe('cover')
    expect(img?.getAttribute('loading')).toBe('lazy')
    expect(img?.className).toContain('max-h-96')
    expect(img?.className).toContain('w-full')
    expect(img?.className).toContain('object-cover')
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
})
