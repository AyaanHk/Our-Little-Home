import {
  MIN_TRIVIA_FACTS,
  buildUsTrivia,
  isQuizAnswerMatch,
  matchThisOrThat,
  normalizeAnswerText,
  scoreQuizPairs,
  type QuizAnswerRow,
  type ThisOrThatChoiceRow,
  type ThisOrThatPairRow,
} from './play'

describe('play helpers', () => {
  it('normalizes quiz answers consistently', () => {
    expect(normalizeAnswerText('  Hot   Chai!!  ')).toBe('hot chai')
  })

  it('prevents tiny single-letter or two-letter false matches in isQuizAnswerMatch', () => {
    expect(isQuizAnswerMatch('Hot chocolate with marshmallows', 'a')).toBe(false)
    expect(isQuizAnswerMatch('Hot chocolate with marshmallows', 'i')).toBe(false)
    expect(isQuizAnswerMatch('Hot chocolate with marshmallows', 'hi')).toBe(false)
    expect(isQuizAnswerMatch('Warm masala chai', 'chai')).toBe(true)
    expect(isQuizAnswerMatch('Chai', 'warm masala chai')).toBe(true)
    expect(isQuizAnswerMatch('A', 'a')).toBe(true)
    expect(isQuizAnswerMatch('Blueberry muffin', 'strawberry muffin')).toBe(true)
    expect(isQuizAnswerMatch('Rainy afternoon walk', 'sunny beach')).toBe(false)
  })

  it('scores only revealed quiz pairs where both real answer and guess exist', () => {
    const rows: QuizAnswerRow[] = [
      { id: '1', created_at: '2026-12-26T00:00:00Z', question_id: 'q1', about_id: 'a', answered_by: 'a', answer: 'Hot chai', guess: null },
      { id: '2', created_at: '2026-12-26T00:01:00Z', question_id: 'q1', about_id: 'a', answered_by: 'b', answer: null, guess: 'chai' },
      { id: '3', created_at: '2026-12-26T00:02:00Z', question_id: 'q2', about_id: 'b', answered_by: 'b', answer: 'Mango', guess: null },
      { id: '4', created_at: '2026-12-26T00:03:00Z', question_id: 'q2', about_id: 'b', answered_by: 'a', answer: null, guess: 'Strawberry' },
      { id: '5', created_at: '2026-12-26T00:04:00Z', question_id: 'q3', about_id: 'a', answered_by: 'a', answer: 'Solo', guess: null },
    ]

    const result = scoreQuizPairs(rows)
    expect(result.totalRevealed).toBe(2)
    expect(result.matched).toBe(1)
    expect(result.pairs.find((p) => p.questionId === 'q1')?.matched).toBe(true)
    expect(result.pairs.find((p) => p.questionId === 'q2')?.matched).toBe(false)
  })

  it('summarizes This or That matches, mismatches, and waiting counts', () => {
    const pairs: ThisOrThatPairRow[] = [
      { id: 'p1', created_at: 't', created_by: null, option_a: 'Chai', option_b: 'Coffee' },
      { id: 'p2', created_at: 't', created_by: null, option_a: 'Cats', option_b: 'Dogs' },
      { id: 'p3', created_at: 't', created_by: null, option_a: 'Day', option_b: 'Night' },
      { id: 'p4', created_at: 't', created_by: null, option_a: 'Rain', option_b: 'Sun' },
    ]
    const choices: ThisOrThatChoiceRow[] = [
      { id: 'c1', created_at: 't', pair_id: 'p1', user_id: 'me', choice: 'a' },
      { id: 'c2', created_at: 't', pair_id: 'p1', user_id: 'other', choice: 'a' },
      { id: 'c3', created_at: 't', pair_id: 'p2', user_id: 'me', choice: 'a' },
      { id: 'c4', created_at: 't', pair_id: 'p2', user_id: 'other', choice: 'b' },
      { id: 'c5', created_at: 't', pair_id: 'p3', user_id: 'other', choice: 'b' },
      { id: 'c6', created_at: 't', pair_id: 'p4', user_id: 'me', choice: 'a' },
    ]

    expect(matchThisOrThat(pairs, choices, 'me')).toEqual({
      totalPairs: 4,
      bothAnswered: 2,
      matches: 1,
      mismatches: 1,
      waitingForMe: 1,
      waitingForOther: 1,
    })
  })

  it('returns [] from buildUsTrivia when fewer than MIN_TRIVIA_FACTS exist and excludes hidden wishlist items', () => {
    expect(MIN_TRIVIA_FACTS).toBe(3)
    expect(
      buildUsTrivia({
        timelineEvents: [{ id: 't1', title: 'First call', event_date: '2026-12-22' }],
        revealedWishlist: [
          { id: 'w1', title: 'Secret watch', revealed: false },
          { id: 'w2', title: 'Secret ring', revealed: false },
        ],
      }),
    ).toEqual([])
  })

  it('builds deterministic 4-option Us Trivia questions from timeline, bucket, revealed wishlist, and quiz answers', () => {
    const sources = {
      timelineEvents: [{ id: 't1', title: 'First call', event_date: '2026-12-22', emoji: '📞' }],
      bucketPlaces: [{ id: 'b1', title: 'Kyoto', status: 'dreaming' }],
      revealedWishlist: [
        { id: 'w1', title: 'Warm scarf', revealed: true, occasion: 'Winter', owner_id: 'a' },
        { id: 'w-hidden', title: 'SUPER SECRET GIFT', revealed: false, owner_id: 'a' },
      ],
      quizQuestions: [{ id: 'qq1', text: 'Best rainy day drink?' }],
      quizAnswers: [
        { id: 'qa1', question_id: 'qq1', about_id: 'a', answered_by: 'a', answer: 'Masala chai' },
        { id: 'qa2', question_id: 'qq1', about_id: 'a', answered_by: 'b', answer: null },
      ],
      names: { a: 'Sunny', b: 'Moonie' },
    }

    const first = buildUsTrivia(sources, { seed: 42 })
    const second = buildUsTrivia(sources, { seed: 42 })
    expect(first).toEqual(second)
    expect(first).toHaveLength(4)

    for (const q of first) {
      expect(q.options).toHaveLength(4)
      expect(new Set(q.options.map((o) => o.toLowerCase())).size).toBe(4)
      expect(q.correctIndex).toBeGreaterThanOrEqual(0)
      expect(q.correctIndex).toBeLessThan(4)
      expect(q.prompt).not.toContain('SUPER SECRET GIFT')
      expect(q.options.join(' ')).not.toContain('SUPER SECRET GIFT')
    }
  })

  it('never uses another real bucket place, visited place, or same-owner revealed wish as a wrong distractor', () => {
    const questions = buildUsTrivia(
      {
        bucketPlaces: [
          { id: 'b1', title: 'Bali', status: 'visited' },
          { id: 'b2', title: 'Paris', status: 'visited' },
          { id: 'b3', title: 'Istanbul', status: 'dreaming' },
          { id: 'b4', title: 'Dubai', status: 'dreaming' },
        ],
        revealedWishlist: [
          { id: 'w1', title: 'Silk scarf', revealed: true, owner_id: 'a' },
          { id: 'w2', title: 'Espresso cup', revealed: true, owner_id: 'a' },
          { id: 'w3', title: 'Vinyl record', revealed: true, owner_id: 'b' },
        ],
        names: { a: 'Sunny', b: 'Moonie' },
      },
      { seed: 7, maxQuestions: 20 },
    )

    const allBucket = new Set(['bali', 'paris', 'istanbul', 'dubai'])
    const allVisited = new Set(['bali', 'paris'])

    for (const q of questions) {
      const distractors = q.options.filter((_, idx) => idx !== q.correctIndex).map((o) => o.toLowerCase())
      if (q.prompt.includes('pinned on our bucket list')) {
        for (const d of distractors) expect(allBucket.has(d), `${d} should not be a distractor`).toBe(false)
      }
      if (q.prompt.includes('stamped as visited')) {
        for (const d of distractors) expect(allVisited.has(d), `${d} should not be a distractor`).toBe(false)
      }
      if (q.prompt.includes('Sunny add')) {
        expect(distractors).not.toContain('silk scarf')
        expect(distractors).not.toContain('espresso cup')
      }
    }
  })
})
