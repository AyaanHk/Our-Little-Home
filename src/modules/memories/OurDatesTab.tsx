import { useState, type FormEvent } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData, useRealtimeTables } from '../../app/CornerData'
import { ModuleHeaderAction } from '../../app/ModuleRoute'
import { useToast } from '../../app/Toast'
import { ButtonEmoji } from '../../components/ButtonEmoji'
import { EmptyState } from '../../components/EmptyState'
import { LoadError } from '../../components/LoadError'
import { Sheet } from '../../components/Sheet'
import {
  buildAllUpcomingDates,
  type SpecialDateKind,
  type SpecialDateRow,
} from '../../lib/dates'
import { SAVE_PROBLEM } from '../../lib/errors'
import { supabase } from '../../lib/supabase'
import { formatShortDate, todayIn } from '../../lib/time'
import { useLoad } from '../../lib/useLoad'

const KIND_OPTIONS: Array<{ id: SpecialDateKind; emoji: string; label: string }> = [
  { id: 'birthday', emoji: '🎂', label: 'Birthday' },
  { id: 'anniversary', emoji: '💗', label: 'Anniversary' },
  { id: 'visit', emoji: '✈️', label: 'Next visit' },
  { id: 'first', emoji: '✨', label: 'A first' },
  { id: 'holiday', emoji: '🎄', label: 'Holiday' },
  { id: 'other', emoji: '📅', label: 'Special day' },
]

export function OurDatesTab() {
  const { profile, other, settings } = useAuth()
  const { refresh } = useCornerData()
  const { show } = useToast()
  const tz = profile?.timezone ?? 'UTC'
  const todayStr = todayIn(tz)
  const meId = profile?.id ?? ''

  const [sheetOpen, setSheetOpen] = useState(false)
  const [editing, setEditing] = useState<SpecialDateRow | null>(null)
  const [title, setTitle] = useState('')
  const [day, setDay] = useState(todayStr)
  const [endDay, setEndDay] = useState('')
  const [place, setPlace] = useState('')
  const [kind, setKind] = useState<SpecialDateKind>('birthday')
  const [emoji, setEmoji] = useState('🎂')
  const [repeats, setRepeats] = useState(true)
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)

  const loaded = useLoad<SpecialDateRow[]>(
    async () => {
      if (!meId) return []
      const { data, error } = await supabase
        .from('special_dates')
        .select('*')
        .order('day', { ascending: true })
      if (error) throw error
      return (data ?? []) as SpecialDateRow[]
    },
    `special-dates|${meId}`,
  )

  useRealtimeTables(['special_dates'], () => {
    void loaded.reload()
  })

  if (!profile) return null
  if (loaded.failed && !loaded.data) return <LoadError onRetry={() => void loaded.reload()} />

  const userRows = loaded.data ?? []
  const upcoming = buildAllUpcomingDates(
    userRows,
    settings?.start_date,
    todayStr,
    (settings as { hidden_builtin_dates?: string[] } | null)?.hidden_builtin_dates ?? [],
  )
  const nextOne = upcoming[0] ?? null

  function openNew(presetKind: SpecialDateKind = 'birthday') {
    const meta = KIND_OPTIONS.find((k) => k.id === presetKind) ?? KIND_OPTIONS[0]
    setEditing(null)
    setTitle('')
    setDay(todayStr)
    setEndDay('')
    setPlace('')
    setKind(presetKind)
    setEmoji(meta.emoji)
    setRepeats(presetKind !== 'visit')
    setNote('')
    setSheetOpen(true)
  }

  function openEdit(row: SpecialDateRow) {
    setEditing(row)
    setTitle(row.title)
    setDay(row.day)
    setEndDay(row.end_day ?? '')
    setPlace(row.place ?? '')
    setKind(row.kind)
    setEmoji(row.emoji)
    setRepeats(row.repeats)
    setNote(row.note ?? '')
    setSheetOpen(true)
  }

  async function saveDate(e: FormEvent) {
    e.preventDefault()
    if (saving || !title.trim()) return
    setSaving(true)
    const payload = {
      title: title.trim(),
      day,
      end_day: kind === 'visit' && endDay ? endDay : null,
      place: kind === 'visit' && place.trim() ? place.trim() : null,
      kind,
      about_id: kind === 'birthday' ? other?.id ?? null : null,
      repeats: kind === 'visit' ? false : repeats,
      emoji: emoji.trim() || '💗',
      note: note.trim() || null,
    }
    const res = editing
      ? await supabase.from('special_dates').update(payload).eq('id', editing.id)
      : await supabase.from('special_dates').insert(payload)
    setSaving(false)
    if (res.error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    show({ message: editing ? 'Date updated 💗' : 'Special date saved 💗' })
    setSheetOpen(false)
    await Promise.all([loaded.reload(), refresh()])
  }

  async function deleteDate(id: string) {
    const { error } = await supabase.from('special_dates').delete().eq('id', id)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    show({ message: 'Date removed ☁️' })
    await Promise.all([loaded.reload(), refresh()])
  }

  return (
    <div className="flex flex-col gap-4">
      <ModuleHeaderAction>
        <button type="button" onClick={() => openNew('birthday')} className="btn-primary !min-h-[44px] !px-4 text-sm">
          <ButtonEmoji>📅</ButtonEmoji>
          <span>Add date</span>
        </button>
      </ModuleHeaderAction>

      {nextOne && (
        <section className="paper-card milestone-sparkles flex flex-wrap items-center justify-between gap-4 p-5">
          <div className="flex min-w-0 items-center gap-3">
            <span aria-hidden="true" className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-paper-tint text-3xl">
              {nextOne.emoji}
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-ink-soft">Coming up next</p>
              <h2 className="truncate font-heading text-2xl font-semibold text-ink">{nextOne.title}</h2>
              <p className="text-sm text-ink-soft">
                {formatShortDate(`${nextOne.nextDay}T12:00:00Z`, tz)}
                {nextOne.place ? ` · ${nextOne.place}` : ''}
              </p>
            </div>
          </div>
          <div className="rounded-2xl bg-paper-tint px-4 py-2 text-center">
            <p className="font-heading text-2xl font-bold text-primary">
              {nextOne.sleeps === 0 ? 'Today! 🎉' : `${nextOne.sleeps} ${nextOne.sleeps === 1 ? 'sleep' : 'sleeps'}`}
            </p>
          </div>
        </section>
      )}

      {userRows.length === 0 && (
        <section className="paper-card flex flex-col gap-3 p-5">
          <h3 className="font-heading text-lg font-semibold text-ink">Let&apos;s remember your favorite days 💗</h3>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => openNew('birthday')} className="btn-soft !min-h-[44px] text-sm">
              🎂 Add a birthday
            </button>
            <button type="button" onClick={() => openNew('anniversary')} className="btn-soft !min-h-[44px] text-sm">
              💗 When did we become us?
            </button>
            <button type="button" onClick={() => openNew('visit')} className="btn-soft !min-h-[44px] text-sm">
              ✈️ Next time we meet
            </button>
          </div>
        </section>
      )}

      <section className="paper-card flex flex-col gap-3 p-4 sm:p-5">
        <h3 className="font-heading text-lg font-semibold text-ink">Upcoming days</h3>
        {upcoming.length === 0 ? (
          <EmptyState bare title="No dates coming up yet">
            Add birthdays, anniversaries, or your next visit above.
          </EmptyState>
        ) : (
          <ul className="divide-y divide-line">
            {upcoming.map((item) => (
              <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div className="flex min-w-0 items-center gap-3">
                  <span aria-hidden="true" className="text-2xl">{item.emoji}</span>
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-ink">{item.title}</p>
                    <p className="text-xs text-ink-soft">
                      {formatShortDate(`${item.nextDay}T12:00:00Z`, tz)}
                      {item.sleeps === 0 ? ' · Today!' : ` · ${item.sleeps} ${item.sleeps === 1 ? 'sleep' : 'sleeps'}`}
                      {item.place ? ` · ${item.place}` : ''}
                    </p>
                  </div>
                </div>
                {!item.builtin && item.raw && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEdit(item.raw!)}
                      className="btn-quiet !min-h-[44px] !px-3 text-xs font-semibold"
                    >
                      Edit
                    </button>
                    {item.raw.created_by === meId && (
                      <button
                        type="button"
                        onClick={() => void deleteDate(item.raw!.id)}
                        className="btn-quiet !min-h-[44px] !px-3 text-xs font-semibold text-primary"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <Sheet open={sheetOpen} onClose={() => setSheetOpen(false)} title={editing ? 'Edit special date' : 'Add a special date'}>
        <form onSubmit={(e) => void saveDate(e)} className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {KIND_OPTIONS.map((k) => (
              <button
                key={k.id}
                type="button"
                aria-pressed={kind === k.id}
                onClick={() => {
                  setKind(k.id)
                  setEmoji(k.emoji)
                }}
                className={`filter-chip !min-h-[42px] justify-start !rounded-2xl !px-3 text-left text-xs ${kind === k.id ? 'filter-chip-active' : ''}`}
              >
                <span>{k.emoji}</span>
                <span className="truncate">{k.label}</span>
              </button>
            ))}
          </div>
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Title
            <input className="field" required maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Zuzu's birthday" />
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Date
            <input type="date" className="field cozy-date-field" required value={day} onChange={(e) => setDay(e.target.value)} />
          </label>
          {kind === 'visit' && (
            <>
              <label className="flex flex-col gap-1 text-sm font-semibold">
                End date (optional)
                <input type="date" className="field cozy-date-field" min={day} value={endDay} onChange={(e) => setEndDay(e.target.value)} />
              </label>
              <label className="flex flex-col gap-1 text-sm font-semibold">
                Place (optional)
                <input className="field" maxLength={120} value={place} onChange={(e) => setPlace(e.target.value)} placeholder="Where we meet" />
              </label>
            </>
          )}
          {kind !== 'visit' && (
            <label className="flex min-h-[44px] items-center gap-2 text-sm font-semibold">
              <input type="checkbox" checked={repeats} onChange={(e) => setRepeats(e.target.checked)} className="h-5 w-5 accent-[var(--primary)]" />
              Repeats every year
            </label>
          )}
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Little note (optional)
            <textarea className="field min-h-[72px] py-2" maxLength={280} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <button type="submit" disabled={saving} className="btn-primary self-end">
            {saving ? 'Saving…' : 'Save date 💗'}
          </button>
        </form>
      </Sheet>
    </div>
  )
}
