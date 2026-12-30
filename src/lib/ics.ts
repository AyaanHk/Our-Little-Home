// N-03: Standard RFC 5545 .ics calendar file generator (no external library or account needed).

function escapeIcsText(raw: string): string {
  return raw
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n')
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

export function buildDatePlanIcs(plan: {
  id: string
  title: string
  day: string // YYYY-MM-DD
  atTime?: string | null // HH:MM or HH:MM:SS
  whereText?: string | null
  notes?: string | null
}): string {
  const cleanDay = plan.day.replace(/-/g, '')
  const uid = `date-${plan.id}@our-little-home`
  const nowStamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')

  let startLine: string
  let endLine: string
  if (plan.atTime && /^\d{2}:\d{2}/.test(plan.atTime)) {
    const [hh, mm] = plan.atTime.split(':').map(Number)
    const startH = pad2(hh)
    const startM = pad2(mm)
    const endH = pad2((hh + 2) % 24)
    startLine = `DTSTART:${cleanDay}T${startH}${startM}00`
    if (hh + 2 >= 24) {
      const nextDate = new Date(`${plan.day}T00:00:00Z`)
      nextDate.setUTCDate(nextDate.getUTCDate() + 1)
      const nextStr = nextDate.toISOString().slice(0, 10).replace(/-/g, '')
      endLine = `DTEND:${nextStr}T${endH}${startM}00`
    } else {
      endLine = `DTEND:${cleanDay}T${endH}${startM}00`
    }
  } else {
    const nextDate = new Date(`${plan.day}T00:00:00Z`)
    nextDate.setUTCDate(nextDate.getUTCDate() + 1)
    const nextStr = nextDate.toISOString().slice(0, 10).replace(/-/g, '')
    startLine = `DTSTART;VALUE=DATE:${cleanDay}`
    endLine = `DTEND;VALUE=DATE:${nextStr}`
  }

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Our Little Home//Date Planner//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${nowStamp}`,
    startLine,
    endLine,
    `SUMMARY:${escapeIcsText(plan.title)}`,
  ]
  if (plan.whereText?.trim()) lines.push(`LOCATION:${escapeIcsText(plan.whereText.trim())}`)
  if (plan.notes?.trim()) lines.push(`DESCRIPTION:${escapeIcsText(plan.notes.trim())}`)
  lines.push('END:VEVENT', 'END:VCALENDAR')
  return lines.join('\r\n') + '\r\n'
}

export function downloadIcsFile(filename: string, icsContent: string): void {
  const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename.endsWith('.ics') ? filename : `${filename}.ics`
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
