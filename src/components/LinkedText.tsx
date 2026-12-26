import { parseTextWithLinks } from '../lib/linkify'

interface LinkedTextProps {
  text: string
}

/**
 * Renders plain prose with auto-detected safe http(s) / www. URLs as clickable
 * underlined links that stop event propagation inside expandable cards.
 */
export function LinkedText({ text }: LinkedTextProps) {
  const segments = parseTextWithLinks(text)
  return (
    <>
      {segments.map((seg, i) =>
        seg.kind === 'link' ? (
          <a
            key={i}
            href={seg.href}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="prose-link"
          >
            {seg.text}
          </a>
        ) : (
          seg.text
        ),
      )}
    </>
  )
}
