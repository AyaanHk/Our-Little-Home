import { passwordProblem } from './password'

describe('passwordProblem', () => {
  it('accepts a good password', () => expect(passwordProblem('sunny-day-42', 'sunny-day-42', 'old-one-123')).toBeNull())
  it('rejects short and very long passwords', () => {
    expect(passwordProblem('short')).toMatch(/at least 8/)
    expect(passwordProblem('x'.repeat(73))).toMatch(/at most 72/)
  })
  it('rejects a mismatched confirmation', () => expect(passwordProblem('sunny-day-42', 'sunny-day-43')).toMatch(/don't match/))
  it('rejects reusing the current password', () => expect(passwordProblem('same-pass-1', 'same-pass-1', 'same-pass-1')).toMatch(/same/))
})
