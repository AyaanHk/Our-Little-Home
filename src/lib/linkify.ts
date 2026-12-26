export type TextSegment =
  | { kind: 'text'; text: string }
  | { kind: 'link'; text: string; href: string }

const URL_CANDIDATE_RE = /https?:\/\/[^\s<>"]+|(?<![@\w/])www\.[^\s<>"]+/gi
const TRAILING_PUNCT_RE = /[.,;:!?'"""”’…]+$/

function countChar(str: string, ch: string): number {
  let n = 0
  for (let i = 0; i < str.length; i += 1) {
    if (str[i] === ch) n += 1
  }
  return n
}

function trimTrailingFromUrl(raw: string): { url: string; trailing: string } {
  let url = raw
  let trailing = ''

  while (url.length > 0) {
    const punctMatch = url.match(TRAILING_PUNCT_RE)
    if (punctMatch) {
      const cut = punctMatch[0]
      url = url.slice(0, -cut.length)
      trailing = cut + trailing
      continue
    }

    const last = url[url.length - 1]
    if (last === ')' && countChar(url, ')') > countChar(url, '(')) {
      url = url.slice(0, -1)
      trailing = ')' + trailing
      continue
    }
    if (last === ']' && countChar(url, ']') > countChar(url, '[')) {
      url = url.slice(0, -1)
      trailing = ']' + trailing
      continue
    }
    if (last === '}' && countChar(url, '}') > countChar(url, '{')) {
      url = url.slice(0, -1)
      trailing = '}' + trailing
      continue
    }
    break
  }

  return { url, trailing }
}

function safeHrefFor(candidate: string): string | null {
  const normalized = /^www\./i.test(candidate) ? `https://${candidate}` : candidate
  if (!/^https?:\/\//i.test(normalized)) return null
  try {
    const parsed = new URL(normalized)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    if (!parsed.hostname || !parsed.hostname.includes('.')) return null
    return parsed.toString()
  } catch {
    return null
  }
}

/**
 * Splits plain text into text and safe clickable http(s) link segments.
 * Never links javascript:, data:, vbscript:, or file: URIs.
 */
export function parseTextWithLinks(text: string): TextSegment[] {
  if (!text) return []
  const segments: TextSegment[] = []
  let lastIndex = 0
  URL_CANDIDATE_RE.lastIndex = 0

  let match: RegExpExecArray | null
  while ((match = URL_CANDIDATE_RE.exec(text)) !== null) {
    const rawMatch = match[0]
    const start = match.index

    if (start > lastIndex) {
      segments.push({ kind: 'text', text: text.slice(lastIndex, start) })
    }

    const { url, trailing } = trimTrailingFromUrl(rawMatch)
    const href = safeHrefFor(url)

    if (href) {
      segments.push({ kind: 'link', text: url, href })
      if (trailing) {
        segments.push({ kind: 'text', text: trailing })
      }
    } else {
      segments.push({ kind: 'text', text: rawMatch })
    }

    lastIndex = start + rawMatch.length
  }

  if (lastIndex < text.length) {
    segments.push({ kind: 'text', text: text.slice(lastIndex) })
  }

  return segments
}
