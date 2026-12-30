/**
 * N-12: Generates a warm, printable HTML Story Book from safe, already-visible
 * memories (notes, opened letters, timeline events, answered questions, vows).
 * Strictly excludes sealed letters, locked capsules, private drafts, and unrevealed wishes.
 */

export interface StoryBookInput {
  siteName: string
  namesLine: string
  startDate: string | null
  totalDays: number | null
  notes: Array<{ created_at: string; body: string; kind: string }>
  letters: Array<{ created_at: string; body: string; open_when_label?: string | null }>
  timeline: Array<{ event_date: string; title: string; emoji?: string | null; description?: string | null }>
  vows: Array<{ body: string }>
  totalKisses: number
  totalStars: number
}

function esc(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function monthHeading(isoOrDate: string): string {
  const ms = Date.parse(isoOrDate.length === 10 ? `${isoOrDate}T00:00:00Z` : isoOrDate)
  if (!Number.isFinite(ms)) return 'Our Memories'
  return new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(ms))
}

export function buildStoryBookHtml(input: StoryBookInput): string {
  const chapters = new Map<string, Array<{ date: string; kind: string; title: string; body: string }>>()
  const pushItem = (date: string, kind: string, title: string, body: string) => {
    const key = monthHeading(date)
    const list = chapters.get(key) ?? []
    list.push({ date, kind, title, body })
    chapters.set(key, list)
  }

  for (const t of input.timeline) {
    pushItem(t.event_date, 'Milestone', `${t.emoji ?? '✨'} ${t.title}`, t.description ?? '')
  }
  for (const n of input.notes) {
    pushItem(n.created_at, n.kind === 'wish' ? 'Little wish' : 'Sweet note', n.kind === 'wish' ? '🌱 Wish' : '💗 Note', n.body)
  }
  for (const l of input.letters) {
    pushItem(l.created_at, 'Love letter', l.open_when_label ? `💌 Open when: ${l.open_when_label}` : '💌 Love letter', l.body)
  }

  const chapterHtml = Array.from(chapters.entries())
    .map(([month, items]) => {
      items.sort((a, b) => a.date.localeCompare(b.date))
      const cards = items
        .map(
          (item) => `
        <article class="entry">
          <div class="meta">${esc(item.date.slice(0, 10))} · ${esc(item.title)}</div>
          ${item.body ? `<p>${esc(item.body).replaceAll('\n', '<br />')}</p>` : ''}
        </article>`,
        )
        .join('\n')
      return `<section class="chapter"><h2>${esc(month)}</h2>${cards}</section>`
    })
    .join('\n')

  const vowsHtml =
    input.vows.length > 0
      ? `<section class="chapter vows"><h2>Our Little Vows</h2><ol>${input.vows
          .map((v) => `<li>${esc(v.body)}</li>`)
          .join('')}</ol></section>`
      : ''

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${esc(input.siteName)} — Our Story Book</title>
  <style>
    body { font-family: Georgia, serif; background: #fff8f0; color: #5b4466; margin: 0; padding: 32px; line-height: 1.65; }
    .book { max-width: 720px; margin: 0 auto; }
    .cover { text-align: center; padding: 64px 24px; border: 2px solid #f4a6bc; border-radius: 28px; background: #fffdfb; page-break-after: always; }
    .cover h1 { font-size: 2.4rem; margin: 0 0 12px; color: #b34065; }
    .stats { display: flex; flex-wrap: wrap; justify-content: center; gap: 16px; margin-top: 24px; font-size: 0.95rem; }
    .chapter { margin: 40px 0; }
    .chapter h2 { border-bottom: 1.5px solid #f4a6bc; padding-bottom: 6px; color: #b34065; }
    .entry { background: #fffdfb; border: 1px solid #f6d3dc; border-radius: 16px; padding: 14px 18px; margin: 14px 0; break-inside: avoid; }
    .meta { font-size: 0.82rem; font-weight: bold; color: #8a7394; margin-bottom: 6px; }
    .vows li { margin: 8px 0; font-style: italic; }
    @media print { body { background: #fff; padding: 0; } .no-print { display: none; } }
  </style>
</head>
<body>
  <div class="book">
    <p class="no-print" style="text-align:right">
      <button onclick="window.print()" style="padding:10px 18px;border-radius:999px;border:none;background:#b34065;color:#fff;font-weight:bold;cursor:pointer;">Print / Save as PDF</button>
    </p>
    <header class="cover">
      <p style="font-size:2rem;margin:0 0 8px">💗</p>
      <h1>${esc(input.siteName)}</h1>
      <p style="font-size:1.2rem;margin:0 0 6px">${esc(input.namesLine)}</p>
      ${input.startDate ? `<p style="color:#8a7394">Since ${esc(input.startDate)}</p>` : ''}
      <div class="stats">
        ${input.totalDays ? `<span><strong>${input.totalDays}</strong> days of us</span>` : ''}
        <span><strong>${input.notes.length + input.letters.length + input.timeline.length}</strong> saved moments</span>
        <span><strong>${input.totalKisses}</strong> feelings sent</span>
        <span><strong>${input.totalStars}</strong> shared stars</span>
      </div>
    </header>
    ${vowsHtml}
    ${chapterHtml || '<p>Our story is just getting started ✨</p>'}
  </div>
</body>
</html>`
}

export function openStoryBookWindow(html: string): boolean {
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const win = window.open(url, '_blank', 'noopener,noreferrer')
  if (!win) {
    const a = document.createElement('a')
    a.href = url
    a.download = 'our-story-book.html'
    a.click()
  }
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
  return true
}
