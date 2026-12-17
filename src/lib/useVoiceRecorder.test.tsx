import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { useVoiceRecorder, type UseVoiceRecorderResult } from './useVoiceRecorder'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function makeStream() {
  const stop = vi.fn()
  return {
    stop,
    stream: { getTracks: () => [{ stop }] } as unknown as MediaStream,
  }
}

describe('useVoiceRecorder', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>
  let latest: UseVoiceRecorderResult
  const origMediaDevices = navigator.mediaDevices
  const origMediaRecorder = globalThis.MediaRecorder
  const origPermissions = navigator.permissions

  function Harness() {
    latest = useVoiceRecorder()
    return null
  }

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    Object.defineProperty(navigator, 'mediaDevices', { value: origMediaDevices, configurable: true })
    Object.defineProperty(navigator, 'permissions', { value: origPermissions, configurable: true })
    Object.defineProperty(globalThis, 'MediaRecorder', { value: origMediaRecorder, configurable: true })
  })

  it('prevents overlapping getUserMedia calls while a permission prompt is pending', async () => {
    let resolveMedia!: (s: MediaStream) => void
    const getUserMedia = vi.fn(
      () =>
        new Promise<MediaStream>((resolve) => {
          resolveMedia = resolve
        }),
    )
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true })

    class FakeMediaRecorder {
      static isTypeSupported = () => false
      state = 'inactive'
      mimeType = 'audio/webm'
      ondataavailable: ((ev: BlobEvent) => void) | null = null
      onstop: (() => void) | null = null
      start = vi.fn(() => {
        this.state = 'recording'
      })
      stop = vi.fn(() => {
        this.state = 'inactive'
      })
    }
    Object.defineProperty(globalThis, 'MediaRecorder', { value: FakeMediaRecorder, configurable: true })

    await act(async () => {
      root.render(<Harness />)
    })

    // Fire two rapid taps before getUserMedia settles
    await act(async () => {
      void latest.startRecording()
      void latest.startRecording()
    })
    expect(getUserMedia).toHaveBeenCalledTimes(1)
    expect(latest.requesting).toBe(true)

    const { stream } = makeStream()
    await act(async () => {
      resolveMedia(stream)
      await Promise.resolve()
    })
    expect(latest.requesting).toBe(false)
    expect(latest.recording).toBe(true)
  })

  it('surfaces actionable errors for auto-dismissed NotAllowedError and NotReadableError', async () => {
    const notAllowed = Object.assign(new Error('Permission dismissed'), { name: 'NotAllowedError' })
    const notReadable = Object.assign(new Error('Device in use'), { name: 'NotReadableError' })
    const getUserMedia = vi.fn().mockRejectedValueOnce(notAllowed).mockRejectedValueOnce(notReadable)
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true })
    Object.defineProperty(navigator, 'permissions', {
      value: { query: vi.fn(async () => ({ state: 'denied' })) },
      configurable: true,
    })

    class FakeMediaRecorder {
      static isTypeSupported = () => false
      state = 'inactive'
      start = vi.fn()
      stop = vi.fn()
    }
    Object.defineProperty(globalThis, 'MediaRecorder', { value: FakeMediaRecorder, configurable: true })

    await act(async () => {
      root.render(<Harness />)
    })

    await act(async () => {
      await latest.startRecording()
    })
    expect(latest.error).toContain('Site Settings')
    expect(latest.requesting).toBe(false)

    await act(async () => {
      await latest.startRecording()
    })
    expect(latest.error).toContain('busy in another app')
    expect(latest.requesting).toBe(false)
  })

  it('falls back to default MediaRecorder options when constructing with an explicit mimeType throws', async () => {
    const { stream } = makeStream()
    const getUserMedia = vi.fn(async () => stream)
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true })

    const ctorCalls: Array<MediaRecorderOptions | undefined> = []
    class PickyMediaRecorder {
      static isTypeSupported = () => true
      state = 'inactive'
      mimeType = 'audio/mp4'
      ondataavailable: ((ev: BlobEvent) => void) | null = null
      onstop: (() => void) | null = null
      constructor(_s: MediaStream, opts?: MediaRecorderOptions) {
        ctorCalls.push(opts)
        if (opts?.mimeType) {
          throw new Error('NotSupportedError')
        }
      }
      start = vi.fn(() => {
        this.state = 'recording'
      })
      stop = vi.fn(() => {
        this.state = 'inactive'
      })
    }
    Object.defineProperty(globalThis, 'MediaRecorder', { value: PickyMediaRecorder, configurable: true })

    await act(async () => {
      root.render(<Harness />)
    })

    await act(async () => {
      await latest.startRecording()
    })

    expect(ctorCalls).toHaveLength(2)
    expect(ctorCalls[0]?.mimeType).toBeTruthy()
    expect(ctorCalls[1]).toBeUndefined()
    expect(latest.recording).toBe(true)
    expect(latest.error).toBe('')
  })
})
