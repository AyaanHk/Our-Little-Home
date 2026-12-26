import { parseTextWithLinks } from './linkify'

describe('parseTextWithLinks', () => {
  it('returns plain text segments when no links exist', () => {
    expect(parseTextWithLinks('')).toEqual([])
    expect(parseTextWithLinks('Just a sweet note!')).toEqual([
      { kind: 'text', text: 'Just a sweet note!' },
    ])
  })

  it('parses http, https, and www links safely', () => {
    expect(parseTextWithLinks('Watch https://example.com/song and www.cute-cafe.com/menu today')).toEqual([
      { kind: 'text', text: 'Watch ' },
      { kind: 'link', text: 'https://example.com/song', href: 'https://example.com/song' },
      { kind: 'text', text: ' and ' },
      { kind: 'link', text: 'www.cute-cafe.com/menu', href: 'https://www.cute-cafe.com/menu' },
      { kind: 'text', text: ' today' },
    ])
  })

  it('trims trailing punctuation and unmatched closing brackets while keeping balanced parens', () => {
    expect(parseTextWithLinks('(See https://en.wikipedia.org/wiki/Bali_(island)!).')).toEqual([
      { kind: 'text', text: '(See ' },
      {
        kind: 'link',
        text: 'https://en.wikipedia.org/wiki/Bali_(island)',
        href: 'https://en.wikipedia.org/wiki/Bali_(island)',
      },
      { kind: 'text', text: '!).' },
    ])
  })

  it('ignores unsafe schemes and email-like strings', () => {
    const evil = 'javascript:alert(1) data:text/html,<x> vbscript:msg file:///etc/passwd foo@www.example.com'
    const segments = parseTextWithLinks(evil)
    expect(segments.every((s) => s.kind === 'text')).toBe(true)
  })
})
