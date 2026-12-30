/**
 * Gentle, optional synthesized UI sounds using the Web Audio API (zero audio files).
 * Defaults to OFF and respects `prefers-reduced-motion: reduce`.
 */
export type SoftSoundKind = 'pop' | 'chime' | 'send' | 'open' | 'heartbeat' | 'paper'

const STORAGE_KEY = 'olc-soft-sounds'

export function getSoftSoundsEnabled(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_KEY) === 'on'
  } catch {
    return false
  }
}

export function setSoftSoundsEnabled(enabled: boolean): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, enabled ? 'on' : 'off')
    }
  } catch {
    // Ignore storage quota / privacy mode errors.
  }
}

function prefersReducedMotion(): boolean {
  try {
    return typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  } catch {
    return false
  }
}

let sharedCtx: AudioContext | null = null

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return null
  if (!sharedCtx) {
    try {
      sharedCtx = new Ctor()
    } catch {
      return null
    }
  }
  return sharedCtx
}

export function playSoftSound(kind: SoftSoundKind, force = false): void {
  if (!force && (!getSoftSoundsEnabled() || prefersReducedMotion())) return
  const ctx = getAudioContext()
  if (!ctx) return

  try {
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined)
    }
    const now = ctx.currentTime
    const notes: Record<SoftSoundKind, Array<{ freq: number; delay: number; dur: number; peak: number }>> = {
      pop: [{ freq: 520, delay: 0, dur: 0.08, peak: 0.06 }],
      send: [
        { freq: 440, delay: 0, dur: 0.09, peak: 0.05 },
        { freq: 659.25, delay: 0.06, dur: 0.14, peak: 0.06 },
      ],
      chime: [
        { freq: 523.25, delay: 0, dur: 0.14, peak: 0.055 },
        { freq: 659.25, delay: 0.09, dur: 0.16, peak: 0.055 },
        { freq: 783.99, delay: 0.18, dur: 0.24, peak: 0.05 },
      ],
      open: [
        { freq: 392, delay: 0, dur: 0.12, peak: 0.05 },
        { freq: 587.33, delay: 0.08, dur: 0.22, peak: 0.06 },
      ],
      heartbeat: [
        { freq: 88, delay: 0, dur: 0.11, peak: 0.09 },
        { freq: 72, delay: 0.18, dur: 0.15, peak: 0.065 },
      ],
      paper: [
        { freq: 920, delay: 0, dur: 0.05, peak: 0.018 },
        { freq: 1180, delay: 0.04, dur: 0.06, peak: 0.014 },
        { freq: 780, delay: 0.09, dur: 0.08, peak: 0.012 },
      ],
    }

    for (const n of notes[kind]) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(n.freq, now + n.delay)
      gain.gain.setValueAtTime(0.0001, now + n.delay)
      gain.gain.exponentialRampToValueAtTime(n.peak, now + n.delay + 0.015)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.delay + n.dur)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now + n.delay)
      osc.stop(now + n.delay + n.dur + 0.02)
    }
  } catch {
    // WebAudio playback is purely decorative.
  }
}
