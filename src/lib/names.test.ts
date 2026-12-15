import { preferredName } from './names'

describe('preferredName', () => {
  it('prefers the trimmed nickname when set, otherwise falls back to display_name or fallback', () => {
    expect(preferredName({ display_name: 'Sara', nickname: '  Moonie  ' })).toBe('Moonie')
    expect(preferredName({ display_name: 'Sara', nickname: '   ' })).toBe('Sara')
    expect(preferredName({ display_name: '  Sunny  ', nickname: null })).toBe('Sunny')
    expect(preferredName({ display_name: '   ', nickname: null }, 'the other person')).toBe('the other person')
    expect(preferredName(null, 'your favourite person')).toBe('your favourite person')
    expect(preferredName(undefined)).toBe('Someone')
  })
})
