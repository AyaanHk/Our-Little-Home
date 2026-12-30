import { useState } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData, useRealtimeTables } from '../../app/CornerData'
import { useToast } from '../../app/Toast'
import { LoadError } from '../../components/LoadError'
import { WEATHER, buildHistory, forecastFor, weatherFor, type MoodRow } from '../../lib/moods'
import { SAVE_PROBLEM } from '../../lib/errors'
import { preferredName } from '../../lib/names'
import { sendPushNotice } from '../../lib/notifications'
import { CHECKIN_PUSH_COOLDOWN_MS, shouldSendThrottledPush } from '../../lib/pushThrottle'
import { todayIn } from '../../lib/time'
import { saveMood } from '../../lib/moodApi'
import { supabase } from '../../lib/supabase'
import { useLoad } from '../../lib/useLoad'

const WEEKDAYS = [
  { short: 'M', full: 'Monday' },
  { short: 'T', full: 'Tuesday' },
  { short: 'W', full: 'Wednesday' },
  { short: 'T', full: 'Thursday' },
  { short: 'F', full: 'Friday' },
  { short: 'S', full: 'Saturday' },
  { short: 'S', full: 'Sunday' },
]

function daysAgo(day: string, count: number): string {
  const ms = Date.parse(`${day}T00:00:00Z`)
  return new Date(ms - count * 86_400_000).toISOString().slice(0, 10)
}

export function WeatherTab() {
  const { profile, other } = useAuth()
  const { data, refresh } = useCornerData()
  const { show } = useToast()
  const [busy, setBusy] = useState(false)
  const [showAllWeeks, setShowAllWeeks] = useState(false)

  const today = data?.day ?? ''
  const myWeather = data?.moods.find((m) => m.author_id === profile?.id)?.weather ?? null
  const otherWeather = other ? (data?.moods.find((m) => m.author_id === other.id)?.weather ?? null) : null

  const history = useLoad<MoodRow[]>(
    async () => {
      if (!today) return []
      const since = daysAgo(today, 56)
      const { data: rows, error } = await supabase
        .from('moods')
        .select('author_id, day, weather')
        .gte('day', since)
        .not('weather', 'is', null)
      if (error) throw error
      return (rows ?? []) as MoodRow[]
    },
    `weather|${today}|${myWeather ?? ''}|${otherWeather ?? ''}`,
    30_000,
  )

  useRealtimeTables(['moods'], () => {
    void history.reload()
  })

  if (!profile) return null

  const myDef = weatherFor(myWeather)
  const otherDef = weatherFor(otherWeather)
  const otherName = preferredName(other, 'the other person')
  const grid = today && history.data ? buildHistory(history.data, profile.id, today, 8) : []
  const hasOlderHistory = grid.slice(0, -2).some((week) => week.some((cell) => cell.mine || cell.theirs))
  const compactMode = !showAllWeeks && !hasOlderHistory && grid.length > 2
  const visibleGrid = compactMode ? grid.slice(-2) : grid

  async function pick(id: string) {
    if (!profile || !data || busy) return
    setBusy(true)
    const ok = await saveMood(profile.id, data.day, { weather: id })
    setBusy(false)
    if (!ok) {
      show({ message: SAVE_PROBLEM })
      return
    }
    await refresh()
    const picked = weatherFor(id)
    if (shouldSendThrottledPush(`checkin|${profile.id}`, CHECKIN_PUSH_COOLDOWN_MS)) {
      void sendPushNotice({
        type: 'weather',
        title: `${preferredName(profile, 'Your love')} checked in ${picked?.emoji ?? '🌤️'}`,
        body: picked ? `Today feels ${picked.label.toLowerCase()}.` : 'Open Our Weather to check the forecast.',
        url: '/mood-weather/our-weather',
        tag: `mood-${todayIn(profile.timezone ?? 'UTC')}`,
      })
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <section aria-label="Forecast for the two of us" className="card flex flex-col items-center gap-3 text-center">
        <div className="flex items-center gap-4 text-4xl" aria-hidden="true">
          <span>{myDef?.emoji ?? '❔'}</span>
          <span className="text-lg text-ink-soft">+</span>
          <span>{otherDef?.emoji ?? '❔'}</span>
        </div>
        <p role="status" aria-live="polite" className="font-heading text-xl font-semibold text-ink">
          {forecastFor(myWeather, otherWeather)}
        </p>
        <div className="flex flex-col gap-1 text-sm text-ink-soft">
          <p>You: {myDef ? myDef.label : 'not picked yet'}</p>
          {other && (
            <p>
              {otherName}: {otherDef ? otherDef.label : 'not picked yet'}
            </p>
          )}
        </div>
      </section>

      <section aria-label="Pick today's weather" className="card flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Today&apos;s weather for you</h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {WEATHER.map((w) => {
            const selected = myWeather === w.id
            return (
              <button
                key={w.id}
                type="button"
                aria-pressed={selected}
                disabled={!data || busy}
                onClick={() => void pick(w.id)}
                className={`inline-flex min-h-[46px] items-center justify-start gap-2 rounded-2xl border-2 px-3 py-2 text-left text-sm font-semibold transition-transform active:scale-95 disabled:opacity-60 ${
                  selected ? 'border-primary bg-card2 text-ink shadow-soft' : 'border-line bg-bg text-ink'
                }`}
              >
                <span aria-hidden="true" className="text-lg leading-none">{w.emoji}</span>
                <span className="truncate">{w.label}</span>
              </button>
            )
          })}
        </div>
      </section>

      <section aria-label="Weather history" className="card flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold">{compactMode ? 'Past 2 weeks' : 'Past 8 weeks'}</h2>
            <p className="text-xs text-ink-soft">
              {other
                ? `Top is yours, bottom is ${otherName}'s`
                : `Your sky over the last ${compactMode ? '2' : '8'} weeks`}
            </p>
          </div>
          {!hasOlderHistory && grid.length > 2 && (
            <button
              type="button"
              className="btn-soft !min-h-[44px] !px-3 text-xs"
              onClick={() => setShowAllWeeks((v) => !v)}
            >
              {showAllWeeks ? 'Show 2 weeks' : 'Show all 8 weeks'}
            </button>
          )}
        </div>

        {history.failed && !history.data ? (
          <LoadError onRetry={() => void history.reload()} />
        ) : history.loading && !history.data ? (
          <div aria-hidden="true" className="h-56 w-full animate-pulse rounded-2xl bg-card2" />
        ) : (
          <>
            {history.failed && <LoadError compact onRetry={() => void history.reload()} />}
            <div className="overflow-x-auto">
              <table className="w-full table-fixed border-separate border-spacing-1 text-center">
                <thead>
                  <tr>
                    {WEEKDAYS.map((d, idx) => (
                      <th key={idx} scope="col" className="pb-1 text-xs font-semibold text-ink-soft">
                        <span aria-hidden="true">{d.short}</span>
                        <span className="sr-only">{d.full}</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visibleGrid.map((week, wi) => (
                    <tr key={week[0]?.day ?? wi}>
                      {week.map((cell) => {
                        const m = weatherFor(cell.mine)
                        const t = weatherFor(cell.theirs)
                        const isToday = cell.day === today
                        return (
                          <td
                            key={cell.day}
                            className={`rounded-xl px-1 py-1.5 align-middle ${isToday ? 'border-2 border-primary bg-card2' : 'bg-bg'
                              } ${cell.future ? 'opacity-40' : ''}`}
                          >
                            <div aria-hidden="true" className="flex flex-col items-center text-sm leading-tight">
                              <span>{m ? m.emoji : '·'}</span>
                              <span>{t ? t.emoji : '·'}</span>
                            </div>
                            <span className="sr-only">
                              {cell.day}: You {m ? m.label : 'none'}, {otherName} {t ? t.label : 'none'}
                            </span>
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  )
}
