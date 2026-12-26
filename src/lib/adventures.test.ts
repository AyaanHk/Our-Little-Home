import {
  CITY_PRESETS,
  averageAdventureRating,
  computeGoalStage,
  computeWheelRotation,
  findCityPresets,
  groupWishlistByOccasion,
  pickWheelWinner,
  projectLatLng,
  safeHttpUrl,
  unprojectSvg,
} from './adventures'

describe('adventures helpers', () => {
  it('projects and unprojects lat/lng coordinates cleanly and clamps out-of-range inputs', () => {
    const w = 1000
    const h = 500
    expect(projectLatLng(0, 0, w, h)).toEqual({ x: 500, y: 250 })
    expect(projectLatLng(90, -180, w, h)).toEqual({ x: 0, y: 0 })
    expect(projectLatLng(-90, 180, w, h)).toEqual({ x: 1000, y: 500 })
    expect(projectLatLng(120, 220, w, h)).toEqual({ x: 1000, y: 0 })

    const kyoto = { lat: 35.0116, lng: 135.7681 }
    const pt = projectLatLng(kyoto.lat, kyoto.lng, w, h)
    const back = unprojectSvg(pt.x, pt.y, w, h)
    expect(back.lat).toBeCloseTo(kyoto.lat, 3)
    expect(back.lng).toBeCloseTo(kyoto.lng, 3)
  })

  it('includes curated city presets and supports case-insensitive search', () => {
    expect(CITY_PRESETS.length).toBeGreaterThanOrEqual(24)
    expect(findCityPresets('kyoto')[0]?.name).toBe('Kyoto')
    expect(findCityPresets('pakistan').length).toBeGreaterThanOrEqual(3)
    expect(findCityPresets('   ', 4)).toHaveLength(4)
  })

  it('picks a wheel winner and computes rotation landing at the top pointer', () => {
    expect(pickWheelWinner([])).toBeNull()
    const ideas = ['Picnic', 'Baking', 'Stargazing', 'Board game']
    const picked = pickWheelWinner(ideas, 0.5)
    expect(picked).toEqual({ index: 2, item: 'Stargazing' })

    // 4 slices -> slice 2 center is at 225 deg -> rotation mod 360 must equal 135 deg
    const rot1 = computeWheelRotation(0, 2, 4, 5)
    expect(rot1).toBe(5 * 360 + 135)

    // Subsequent spin keeps rotating forward and lands on slice 0 center (45 deg -> mod 360 = 315 deg)
    const rot2 = computeWheelRotation(rot1, 0, 4, 5)
    expect(rot2).toBeGreaterThan(rot1 + 5 * 360 - 1)
    expect(((rot2 % 360) + 360) % 360).toBeCloseTo(315, 5)
  })

  it('averages non-null adventure ratings and computes goal stage 0..4 matching SQL', () => {
    expect(averageAdventureRating({ rating_a: null, rating_b: null })).toBeNull()
    expect(averageAdventureRating({ rating_a: 5, rating_b: null })).toBe(5)
    expect(averageAdventureRating({ rating_a: 5, rating_b: 4 })).toBe(4.5)

    expect(computeGoalStage(0, 4)).toBe(0)
    expect(computeGoalStage(1, 4)).toBe(1)
    expect(computeGoalStage(2, 4)).toBe(2)
    expect(computeGoalStage(3, 4)).toBe(3)
    expect(computeGoalStage(4, 4)).toBe(4)
    expect(computeGoalStage(99, 4)).toBe(4)
    expect(computeGoalStage(-2, 4)).toBe(0)
    expect(computeGoalStage(1, 3)).toBe(1)
  })

  it('allows only http/https URLs in safeHttpUrl', () => {
    expect(safeHttpUrl('javascript:alert(1)')).toBeNull()
    expect(safeHttpUrl('data:text/html,<script>alert(1)</script>')).toBeNull()
    expect(safeHttpUrl('ftp://example.com/file')).toBeNull()
    expect(safeHttpUrl('   ')).toBeNull()
    expect(safeHttpUrl('https://example.com/scarf')).toBe('https://example.com/scarf')
    expect(safeHttpUrl('http://example.com/mug')).toBe('http://example.com/mug')
  })

  it('groups wishlist items by occasion case-insensitively with Anytime last', () => {
    const groups = groupWishlistByOccasion([
      { id: '1', occasion: null },
      { id: '2', occasion: 'Winter' },
      { id: '3', occasion: 'winter' },
      { id: '4', occasion: 'Birthday' },
    ])

    expect(groups.map((g) => ({ label: g.label, ids: g.items.map((i) => i.id) }))).toEqual([
      { label: 'Birthday', ids: ['4'] },
      { label: 'Winter', ids: ['2', '3'] },
      { label: 'Anytime', ids: ['1'] },
    ])
  })
})
