import { useCallback, useEffect, useRef, useState } from 'react'
import { MAX_VOICE_SECONDS, pickVoiceMimeType } from './reachOut'
import { acquireUiBusy } from './uiBusy'

const PROBE_TIMEOUT_MS = 3000

/**
 * Probes an audio Blob's duration with a 3-second timeout and rejects Infinity/NaN
 * (common with Chrome WebM streams lacking duration headers).
 */
export function probeAudioDuration(blob: Blob, fallbackSeconds?: number): Promise<number> {
  return new Promise((resolve) => {
    if (typeof Audio === 'undefined' || typeof URL.createObjectURL !== 'function') {
      resolve(Math.max(1, Math.min(MAX_VOICE_SECONDS, Math.round(fallbackSeconds ?? 1))))
      return
    }
    const url = URL.createObjectURL(blob)
    const audio = new Audio()
    let settled = false

    const finish = (seconds: number) => {
      if (settled) return
      settled = true
      window.clearTimeout(timeoutId)
      audio.onloadedmetadata = null
      audio.onerror = null
      audio.src = ''
      URL.revokeObjectURL(url)
      resolve(Math.max(1, Math.min(MAX_VOICE_SECONDS, Math.round(seconds))))
    }

    const timeoutId = window.setTimeout(() => {
      finish(fallbackSeconds ?? 1)
    }, PROBE_TIMEOUT_MS)

    audio.preload = 'metadata'
    audio.onloadedmetadata = () => {
      const d = audio.duration
      if (Number.isFinite(d) && d > 0) {
        finish(d)
      } else {
        finish(fallbackSeconds ?? 1)
      }
    }
    audio.onerror = () => {
      finish(fallbackSeconds ?? 1)
    }
    audio.src = url
  })
}

export interface RecordedClip {
  blob: Blob
  url: string
  durationSec: number
  mimeType: string
  peaks?: number[]
}

function downsamplePeaks(raw: number[], targetCount = 24): number[] {
  if (raw.length === 0) return []
  const maxVal = Math.max(0.01, ...raw)
  const out: number[] = []
  for (let i = 0; i < targetCount; i += 1) {
    const start = Math.floor((i * raw.length) / targetCount)
    const end = Math.max(start + 1, Math.floor(((i + 1) * raw.length) / targetCount))
    let peak = 0
    for (let j = start; j < Math.min(end, raw.length); j += 1) {
      if (raw[j] > peak) peak = raw[j]
    }
    out.push(Math.max(8, Math.min(100, Math.round((peak / maxVal) * 100))))
  }
  return out
}

export interface UseVoiceRecorderResult {
  recording: boolean
  requesting: boolean
  elapsedSec: number
  clip: RecordedClip | null
  error: string
  announcement: string
  supported: boolean
  startRecording: () => Promise<void>
  stopRecording: () => void
  clearClip: () => void
  setClipFromFile: (file: File) => Promise<void>
}

/**
 * Reusable in-browser voice recorder with safe unmount cleanup, single-stop guard,
 * in-flight mic permission lock, 3-second metadata probe timeout, and UI busy tracking.
 */
export function useVoiceRecorder(): UseVoiceRecorderResult {
  const [recording, setRecording] = useState(false)
  const [requesting, setRequesting] = useState(false)
  const [elapsedSec, setElapsedSec] = useState(0)
  const [clip, setClip] = useState<RecordedClip | null>(null)
  const [error, setError] = useState('')
  const [announcement, setAnnouncement] = useState('')

  const recorderRef = useRef<MediaRecorder | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const chunksRef = useRef<Blob[]>([])
  const timerRef = useRef<number | null>(null)
  const elapsedRef = useRef(0)
  const clipUrlRef = useRef<string | null>(null)
  const releaseBusyRef = useRef<(() => void) | null>(null)
  const requestingRef = useRef(false)
  const mountedRef = useRef(true)
  const samplesRef = useRef<number[]>([])
  const meterTimerRef = useRef<number | null>(null)
  const audioCtxRef = useRef<AudioContext | null>(null)

  const supported =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== 'undefined'

  const stopTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current)
      timerRef.current = null
    }
    if (meterTimerRef.current !== null) {
      window.clearInterval(meterTimerRef.current)
      meterTimerRef.current = null
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined)
      audioCtxRef.current = null
    }
  }, [])

  const stopStreamTracks = useCallback(() => {
    if (streamRef.current) {
      for (const t of streamRef.current.getTracks()) {
        try {
          t.stop()
        } catch {
          // Ignore track stop errors.
        }
      }
      streamRef.current = null
    }
  }, [])

  const releaseBusy = useCallback(() => {
    if (releaseBusyRef.current) {
      releaseBusyRef.current()
      releaseBusyRef.current = null
    }
  }, [])

  const revokeClipUrl = useCallback(() => {
    if (clipUrlRef.current) {
      URL.revokeObjectURL(clipUrlRef.current)
      clipUrlRef.current = null
    }
  }, [])

  const clearClip = useCallback(() => {
    revokeClipUrl()
    setClip(null)
    setError('')
  }, [revokeClipUrl])

  const stopRecording = useCallback(() => {
    stopTimer()
    const rec = recorderRef.current
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop()
      } catch {
        // Ignore duplicate stop calls.
      }
    }
    setRecording(false)
    setAnnouncement('Recording stopped.')
    releaseBusy()
  }, [releaseBusy, stopTimer])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      stopTimer()
      const rec = recorderRef.current
      if (rec) {
        rec.onstop = null
        rec.ondataavailable = null
        if (rec.state !== 'inactive') {
          try {
            rec.stop()
          } catch {
            // Ignore errors on unmount stop.
          }
        }
        recorderRef.current = null
      }
      stopStreamTracks()
      revokeClipUrl()
      releaseBusy()
    }
  }, [releaseBusy, revokeClipUrl, stopStreamTracks, stopTimer])

  const startRecording = useCallback(async () => {
    if (!supported || recording || requestingRef.current) return
    requestingRef.current = true
    stopStreamTracks()

    const startedAt = Date.now()
    let stage: 'mic' | 'recorder' = 'mic'
    try {
      // Invoke getUserMedia synchronously on the first line of the click gesture before any
      // React state updates or layout reflows so mobile permission prompts stay intact.
      const mediaPromise = navigator.mediaDevices.getUserMedia({ audio: true })
      setRequesting(true)
      const stream = await mediaPromise
      if (!mountedRef.current) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      revokeClipUrl()
      setClip(null)
      setError('')
      streamRef.current = stream

      stage = 'recorder'
      const isTypeSupported =
        typeof MediaRecorder.isTypeSupported === 'function'
          ? (m: string) => MediaRecorder.isTypeSupported(m)
          : undefined
      const picked = pickVoiceMimeType(isTypeSupported)
      const mimeType = picked.mimeType
      let recorder: MediaRecorder
      try {
        recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream)
      } catch {
        recorder = new MediaRecorder(stream)
      }
      recorderRef.current = recorder
      chunksRef.current = []
      samplesRef.current = []
      elapsedRef.current = 0
      setElapsedSec(0)

      // S-27: sample real microphone loudness while recording into 24 waveform bars
      try {
        const AudioCtxCtor =
          typeof window !== 'undefined'
            ? window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
            : undefined
        if (AudioCtxCtor) {
          const ctx = new AudioCtxCtor()
          const source = ctx.createMediaStreamSource(stream)
          const analyser = ctx.createAnalyser()
          analyser.fftSize = 256
          source.connect(analyser)
          const data = new Uint8Array(analyser.frequencyBinCount)
          audioCtxRef.current = ctx
          meterTimerRef.current = window.setInterval(() => {
            analyser.getByteTimeDomainData(data)
            let sum = 0
            for (let i = 0; i < data.length; i += 1) {
              const v = (data[i] - 128) / 128
              sum += v * v
            }
            const rms = Math.sqrt(sum / data.length)
            samplesRef.current.push(rms)
          }, 120)
        }
      } catch {
        // Non-fatal fallback: older browsers keep deterministic waveform.
      }

      recorder.ondataavailable = (ev: BlobEvent) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data)
      }

      recorder.onstop = () => {
        stopTimer()
        stopStreamTracks()
        releaseBusy()
        if (!mountedRef.current) return
        const finalType = recorder.mimeType || mimeType || 'audio/webm'
        const blob = new Blob(chunksRef.current, { type: finalType })
        chunksRef.current = []
        const measuredFallback = Math.max(1, elapsedRef.current)
        const peaks = samplesRef.current.length > 0 ? downsamplePeaks(samplesRef.current, 24) : undefined
        samplesRef.current = []
        void probeAudioDuration(blob, measuredFallback).then((durationSec) => {
          if (!mountedRef.current) return
          revokeClipUrl()
          const url = URL.createObjectURL(blob)
          clipUrlRef.current = url
          setClip({ blob, url, durationSec, mimeType: finalType, peaks })
          setRecording(false)
        })
      }

      releaseBusyRef.current = acquireUiBusy('recording')
      recorder.start()
      setRecording(true)
      setAnnouncement('Recording started.')

      timerRef.current = window.setInterval(() => {
        elapsedRef.current += 1
        if (mountedRef.current) setElapsedSec(elapsedRef.current)
        if (elapsedRef.current >= MAX_VOICE_SECONDS) {
          stopRecording()
        }
      }, 1000)
    } catch (err) {
      stopStreamTracks()
      releaseBusy()
      if (!mountedRef.current) return
      setRecording(false)
      if (stage === 'recorder') {
        setError('Your browser could not start recording audio. You can record with your phone and upload the clip below.')
        return
      }
      const errName = err instanceof Error ? err.name : ''
      const elapsedMs = Date.now() - startedAt
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError' || errName === 'AbortError') {
        let permState: PermissionState | '' = ''
        try {
          if (typeof navigator !== 'undefined' && typeof navigator.permissions?.query === 'function') {
            const status = await navigator.permissions.query({ name: 'microphone' as PermissionName })
            permState = status.state
          }
        } catch {
          // Safari and some mobile browsers do not support querying microphone permissions.
        }
        if (!mountedRef.current) return
        if (permState === 'denied' || (errName !== 'AbortError' && elapsedMs < 400)) {
          setError(
            'Microphone access is blocked on this phone (the browser closed the prompt automatically). Open Site Settings → Microphone → Allow (and check your phone app permissions or turn off floating screen overlays), then try again — or upload an audio clip below.',
          )
        } else {
          setError('Microphone permission was denied. Allow Microphone for this site to record, or upload an audio clip below.')
        }
      } else if (errName === 'NotReadableError' || errName === 'TrackStartError') {
        setError('Your microphone is busy in another app or call. Close it and try again, or upload an audio clip below.')
      } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        setError('No microphone was found on this device. You can still upload an audio clip below.')
      } else if (errName === 'SecurityError') {
        setError('Microphone recording requires a secure (HTTPS) connection. You can still upload an audio clip below.')
      } else {
        setError('Could not access your microphone. You can still upload an audio file below.')
      }
    } finally {
      requestingRef.current = false
      if (mountedRef.current) setRequesting(false)
    }
  }, [recording, releaseBusy, revokeClipUrl, stopRecording, stopStreamTracks, stopTimer, supported])

  const setClipFromFile = useCallback(
    async (file: File) => {
      setError('')
      const durationSec = await probeAudioDuration(file, 5)
      if (!mountedRef.current) return
      revokeClipUrl()
      const url = URL.createObjectURL(file)
      clipUrlRef.current = url
      setClip({
        blob: file,
        url,
        durationSec,
        mimeType: file.type || 'audio/mp4',
      })
    },
    [revokeClipUrl],
  )

  return {
    recording,
    requesting,
    elapsedSec,
    clip,
    error,
    announcement,
    supported,
    startRecording,
    stopRecording,
    clearClip,
    setClipFromFile,
  }
}
