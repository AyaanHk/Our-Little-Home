import {
  BIG_HUG_EMOJI,
  FEELING_BUTTONS,
  FEELING_TILES,
  FLOWER_OPTIONS,
  HUG_OPTIONS,
  KISS_OPTIONS,
  PROMISE_PRESETS,
  STATIONERY_THEMES,
  biscuitEmptyCopy,
  clampToFutureDateTime,
  earliestCustomDelivery,
  endOfLocalDayToIso,
  feelingMetaFor,
  flowerOptionFor,
  formatDuration,
  isBigHug,
  isPastDateTime,
  isPromiseExpired,
  letterDeliveryPresets,
  pickVoiceMimeType,
  snapOutOfQuietHours,
  stationeryClassFor,
  stationeryLabelFor,
  voiceExtensionFor,
  waveformBarsFor,
  zonedWallClockToDate,
} from './reachOut'

describe('reachOut pure helpers', () => {
  it('defines grouped feeling tiles, unique emojis, retires save_dance to legacy fallback, and resolves metadata cleanly', () => {
    expect(FEELING_BUTTONS.map((f) => f.type)).toEqual([
      'hug',
      'miss-you',
      'proud-of-you',
      'thinking-of-you',
      'good-luck',
      'kiss',
      'call-me',
      'flower',
      'forehead_kiss',
      'cuddle',
      'i_love_you',
      'good_morning',
      'goodnight_kiss',
      'so_cute',
      'come_here',
      'im_sorry',
      'holding_you',
      'custom',
    ])
    // Retired feeling cannot be sent but still resolves for older history rows
    expect(FEELING_BUTTONS.some((f) => f.type === 'save_dance')).toBe(false)
    expect(FEELING_TILES.some((t) => t.type === 'save_dance')).toBe(false)
    expect(feelingMetaFor('save_dance')?.label).toBe('Save me a dance')

    // 12 symmetrical top-level tiles with option subtitles on grouped tiles
    expect(FEELING_TILES).toHaveLength(12)
    expect(FEELING_TILES.find((t) => t.id === 'hug')?.subtitle).toBe('Pick a hug')
    expect(FEELING_TILES.find((t) => t.id === 'kiss')?.subtitle).toBe('Pick a kiss')
    expect(FEELING_TILES.find((t) => t.id === 'flower')?.subtitle).toBe('Pick a bloom')
    expect(HUG_OPTIONS.map((o) => o.id)).toEqual(['hug', 'big-hug', 'cuddle', 'holding_you', 'come_here'])
    expect(KISS_OPTIONS.map((o) => o.id)).toEqual(['kiss', 'forehead_kiss', 'goodnight_kiss'])

    // Every feeling (+ big-hug + flower options, excluding bouquet sharing flower's 💐) uses a unique emoji
    const feelingEmojis = [...FEELING_BUTTONS.map((f) => f.emoji), BIG_HUG_EMOJI]
    expect(new Set(feelingEmojis).size).toBe(feelingEmojis.length)
    const flowerEmojis = FLOWER_OPTIONS.map((f) => f.emoji)
    expect(new Set(flowerEmojis).size).toBe(flowerEmojis.length)
    const combinedExceptBouquet = [
      ...feelingEmojis,
      ...FLOWER_OPTIONS.filter((f) => f.id !== 'bouquet').map((f) => f.emoji),
    ]
    expect(new Set(combinedExceptBouquet).size).toBe(combinedExceptBouquet.length)

    expect(FLOWER_OPTIONS.map((f) => f.emoji)).toEqual(['💐', '🌸', '💮', '🪷', '🌹', '🌻', '🌼', '🌷'])
    expect(flowerOptionFor('rose')?.emoji).toBe('🌹')
    expect(flowerOptionFor('🌻')?.id).toBe('sunflower')
    expect(flowerOptionFor('unknown')).toBeNull()
    expect(feelingMetaFor('kiss')?.emoji).toBe('😘')
    expect(feelingMetaFor('unknown')).toBeNull()
    expect(PROMISE_PRESETS).toHaveLength(6)
    expect(PROMISE_PRESETS.map((p) => p.title)).not.toContain('Breakfast surprise')
    expect(PROMISE_PRESETS.map((p) => p.title)).not.toContain('Back rub on demand')
    expect(STATIONERY_THEMES).toHaveLength(11)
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

  it('resolves DST transitions accurately with two-pass zonedWallClockToDate and local end-of-day promise expiry', () => {
    // US spring-forward day (2026-03-08): 09:00 EDT is UTC-4 => 13:00Z
    const springMorning = zonedWallClockToDate('2026-03-08', 9, 0, 'America/New_York')
    expect(springMorning.toISOString()).toBe('2026-03-08T13:00:00.000Z')

    // US fall-back day (2026-11-01): 09:00 EST is UTC-5 => 14:00Z
    const fallMorning = zonedWallClockToDate('2026-11-01', 9, 0, 'America/New_York')
    expect(fallMorning.toISOString()).toBe('2026-11-01T14:00:00.000Z')

    // C4: Promise expiry in America/Los_Angeles (UTC-8 in Dec) is next-day 07:59:59Z, not UTC 23:59:59Z
    expect(endOfLocalDayToIso('2026-12-20', 'America/Los_Angeles')).toBe('2026-12-21T07:59:59.000Z')
    // Asia/Karachi (UTC+5): 23:59:59 local is 18:59:59Z same day
    expect(endOfLocalDayToIso('2026-12-20', 'Asia/Karachi')).toBe('2026-12-20T18:59:59.000Z')
  })

  it('snaps Later today letter preset out of quiet hours and generates deterministic waveforms & Biscuit copy', () => {
    const lateEvening = new Date('2026-12-16T21:00:00Z') // +3h = 00:00 inside 22:30..07:30 quiet hours
    const snapped = snapOutOfQuietHours(new Date('2026-12-17T00:00:00Z'), 'UTC', {
      enabled: true,
      start: '22:30',
      end: '07:30',
    })
    expect(snapped.snapped).toBe(true)
    expect(snapped.date.toISOString()).toBe('2026-12-17T07:30:00.000Z')

    const presets = letterDeliveryPresets('UTC', lateEvening, { enabled: true, start: '22:30', end: '07:30' })
    expect(presets[0].iso).toBe('2026-12-17T07:30:00.000Z')
    expect(presets[0].hint).toContain('sleepy hours')

    expect(waveformBarsFor('note-abc', 16)).toEqual(waveformBarsFor('note-abc', 16))
    expect(waveformBarsFor('note-abc', 16)).toHaveLength(16)
    expect(biscuitEmptyCopy('mailbox', 4)).toBeTruthy()
    expect(biscuitEmptyCopy('mailbox', 0, 'Junie')).not.toContain('Biscuit')
    expect(isBigHug({ type: 'hug', item: 'big-hug' })).toBe(true)
    expect(isBigHug({ type: 'hug', item: null })).toBe(false)
  })

  it('S17: prefers audio/mp4 (.m4a) over audio/webm for older iPhone compatibility', () => {
    const both = (m: string) => m === 'audio/mp4' || m === 'audio/webm;codecs=opus' || m === 'audio/webm'
    expect(pickVoiceMimeType(both)).toEqual({ mimeType: 'audio/mp4', extension: 'm4a' })
    const webmOnly = (m: string) => m === 'audio/webm;codecs=opus'
    expect(pickVoiceMimeType(webmOnly)).toEqual({ mimeType: 'audio/webm;codecs=opus', extension: 'webm' })
  })
})
