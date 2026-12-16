import {
  FEELING_BUTTONS,
  PROMISE_PRESETS,
  STATIONERY_THEMES,
  clampToFutureDateTime,
  earliestCustomDelivery,
  feelingMetaFor,
  formatDuration,
  isPastDateTime,
  isPromiseExpired,
  letterDeliveryPresets,
  pickVoiceMimeType,
  stationeryClassFor,
  stationeryLabelFor,
  voiceExtensionFor,
} from './reachOut'

describe('reachOut pure helpers', () => {
  it('defines all 7 feeling buttons and resolves metadata cleanly', () => {
    expect(FEELING_BUTTONS.map((f) => f.type)).toEqual([
      'hug',
      'miss-you',
      'proud-of-you',
      'thinking-of-you',
      'good-luck',
      'kiss',
      'call-me',
    ])
    expect(feelingMetaFor('kiss')?.emoji).toBe('💋')
    expect(feelingMetaFor('unknown')).toBeNull()
    expect(PROMISE_PRESETS).toHaveLength(6)
    expect(PROMISE_PRESETS.map((p) => p.title)).not.toContain('Breakfast surprise')
    expect(PROMISE_PRESETS.map((p) => p.title)).not.toContain('Back rub on demand')
    expect(STATIONERY_THEMES).toHaveLength(7)
    expect(stationeryClassFor('lavender')).toBe('stationery-lavender')
    expect(stationeryClassFor('mint')).toBe('stationery-mint')
    expect(stationeryClassFor('pet')).toBe('stationery-pet')
    expect(stationeryClassFor('invalid')).toBe('stationery-cream')
    const petTheme = STATIONERY_THEMES.find((t) => t.id === 'pet')!
    expect(stationeryLabelFor(petTheme, 'Joonie')).toBe("Joonie's paper")
    expect(stationeryLabelFor(petTheme, null)).toBe('Puppy paper')
  })

  it('evaluates promise expiry correctly', () => {
    const now = new Date('2026-12-16T12:00:00Z')
    expect(isPromiseExpired({ expires_at: null, redeemed_at: null }, now)).toBe(false)
    expect(isPromiseExpired({ expires_at: '2026-12-16T11:59:59Z', redeemed_at: null }, now)).toBe(true)
    expect(isPromiseExpired({ expires_at: '2026-12-16T12:00:01Z', redeemed_at: null }, now)).toBe(false)
    // Already redeemed promises are fulfilled, not expired
    expect(isPromiseExpired({ expires_at: '2026-12-15T00:00:00Z', redeemed_at: '2026-12-14T10:00:00Z' }, now)).toBe(false)
  })

  it('builds future letter delivery presets respecting timezone', () => {
    // 2026-12-16 is a Wednesday; 10:00 UTC is 15:00 in Asia/Karachi (+05:00)
    const now = new Date('2026-12-16T10:00:00Z')
    const presets = letterDeliveryPresets('Asia/Karachi', now)
    expect(presets).toHaveLength(3)
    for (const p of presets) {
      expect(Date.parse(p.iso)).toBeGreaterThan(now.getTime())
    }
    // Later today is +3h
    expect(presets[0].iso).toBe('2026-12-16T13:00:00.000Z')
    // Tomorrow morning 9:00 Asia/Karachi = 04:00 UTC on Dec 17
    expect(presets[1].iso).toBe('2026-12-17T04:00:00.000Z')
    // This weekend Saturday Dec 19 10:00 Asia/Karachi = 05:00 UTC
    expect(presets[2].iso).toBe('2026-12-19T05:00:00.000Z')
  })

  it('computes earliest custom delivery slot and blocks past dates/times (including late-night rollover)', () => {
    const dec16At10pm = new Date('2026-12-16T22:00:00Z')
    expect(earliestCustomDelivery('UTC', dec16At10pm)).toEqual({ date: '2026-12-16', hour: 22, minute: 5 })
    expect(isPastDateTime({ date: '2026-12-16', hour: 21, minute: 0 }, 'UTC', dec16At10pm)).toBe(true)
    expect(isPastDateTime({ date: '2026-12-15', hour: 23, minute: 55 }, 'UTC', dec16At10pm)).toBe(true)
    expect(isPastDateTime({ date: '2026-12-16', hour: 22, minute: 5 }, 'UTC', dec16At10pm)).toBe(false)
    expect(clampToFutureDateTime({ date: '2026-12-16', hour: 9, minute: 0 }, 'UTC', dec16At10pm)).toEqual({
      date: '2026-12-16',
      hour: 22,
      minute: 5,
    })

    // 23:57 rolls over to next day 00:00
    const lateNight = new Date('2026-12-16T23:57:00Z')
    expect(earliestCustomDelivery('UTC', lateNight)).toEqual({ date: '2026-12-17', hour: 0, minute: 0 })
  })

  it('formats durations cleanly and clamps negative/NaN values', () => {
    expect(formatDuration(0)).toBe('0:00')
    expect(formatDuration(7)).toBe('0:07')
    expect(formatDuration(42)).toBe('0:42')
    expect(formatDuration(60)).toBe('1:00')
    expect(formatDuration(-5)).toBe('0:00')
    expect(formatDuration(Number.NaN)).toBe('0:00')
  })

  it('picks opus/webm on Chrome, audio/mp4 on iOS Safari, and falls back gracefully', () => {
    expect(pickVoiceMimeType((m) => m === 'audio/webm;codecs=opus')).toEqual({
      mimeType: 'audio/webm;codecs=opus',
      extension: 'webm',
    })
    expect(pickVoiceMimeType((m) => m === 'audio/mp4')).toEqual({
      mimeType: 'audio/mp4',
      extension: 'm4a',
    })
    expect(pickVoiceMimeType(() => false)).toEqual({ mimeType: '', extension: 'webm' })
    expect(pickVoiceMimeType(undefined)).toEqual({ mimeType: '', extension: 'webm' })
    expect(voiceExtensionFor('audio/mpeg')).toBe('mp3')
    expect(voiceExtensionFor('audio/ogg;codecs=opus')).toBe('ogg')
  })
})
