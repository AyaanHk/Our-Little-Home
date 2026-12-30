import { useCallback, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRightIcon } from '../../components/CuteIcons'
import { markLocalProfileWrite, useAuth } from '../../app/AuthProvider'
import { useCornerData, useRealtimeTables } from '../../app/CornerData'
import { useTheme } from '../../app/ThemeProvider'
import { useToast } from '../../app/Toast'
import { LoadError } from '../../components/LoadError'
import { Sheet } from '../../components/Sheet'
import { SAVE_PROBLEM } from '../../lib/errors'
import { playSoftSound } from '../../lib/sound'
import { supabase } from '../../lib/supabase'
import {
  ACCENT_THEMES,
  LOVE_NOTE_UNLOCKS,
  formatAccentThemeLabel,
  formatLoveNoteBody,
  type AccentThemeId,
  type LoveNoteUnlockDef,
} from '../../lib/surprises'
import { useLoad } from '../../lib/useLoad'
import { ROOM_ITEMS, softHaptic } from '../../lib/world'

async function fetchUnlocks(): Promise<string[]> {
  try {
    const sync = await supabase.rpc('sync_rewards')
    if (!sync.error && sync.data && typeof sync.data === 'object') {
      const raw = (sync.data as { unlocks?: unknown }).unlocks
      if (Array.isArray(raw)) {
        return raw
          .map((r) => (r && typeof r === 'object' ? String((r as { item_key?: unknown }).item_key ?? '') : ''))
          .filter(Boolean)
      }
    }
  } catch {
    // Fall back to direct SELECT on room_unlocks if sync_rewards is not deployed yet.
  }
  const { data, error } = await supabase.from('room_unlocks').select('item_key')
  if (error) throw error
  return (data ?? []).map((r: { item_key: string }) => r.item_key).filter(Boolean)
}

export function UnlockablesTab() {
  const { profile, settings, refresh } = useAuth()
  const { data: corner } = useCornerData()
  const {
    accent,
    resolved,
    setAccent,
    previewAccent,
    previewSecondsLeft,
    startPreviewAccent,
    stopPreviewAccent,
  } = useTheme()
  const toast = useToast()
  const [openNote, setOpenNote] = useState<LoveNoteUnlockDef | null>(null)
  const [savingTheme, setSavingTheme] = useState<AccentThemeId | null>(null)

  const petName = corner?.pet?.name?.trim() || settings?.pet_name?.trim() || 'Biscuit'

  const load = useLoad(
    useCallback(() => fetchUnlocks(), []),
    `unlockables|${profile?.id ?? ''}`,
  )
  useRealtimeTables(['room_unlocks', 'profiles'], load.reload)

  const unlockedSet = new Set(load.data ?? [])
  const currentAccent = accent

  async function applyTheme(themeId: AccentThemeId) {
    if (!profile) return
    const prevAccent = accent
    setSavingTheme(themeId)
    setAccent(themeId)
    markLocalProfileWrite()
    const { error } = await supabase
      .from('profiles')
      .update({ accent_theme: themeId })
      .eq('id', profile.id)
    setSavingTheme(null)
    if (error) {
      setAccent(prevAccent)
      toast.show({ message: SAVE_PROBLEM })
      return
    }
    playSoftSound('chime')
    softHaptic()
    await refresh()
    if (themeId === 'pet_paws') {
      toast.show({ message: `Woof! ${petName} curled up in your background! 🐾💗` })
    } else {
      const found = ACCENT_THEMES.find((t) => t.id === themeId)
      const label = found ? formatAccentThemeLabel(found, petName) : themeId
      toast.show({ message: `Theme switched to ${label}` })
    }
  }

  if (load.loading && !load.data) {
    return (
      <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading unlockables">
        <div className="skeleton-pulse h-36 rounded-card bg-card" />
        <div className="skeleton-pulse h-44 rounded-card bg-card" />
      </div>
    )
  }

  if (load.failed && !load.data) {
    return <LoadError onRetry={() => void load.reload()} />
  }

  const roomUnlockedCount = ROOM_ITEMS.filter((i) => unlockedSet.has(i.key)).length
  const noteUnlockedCount = LOVE_NOTE_UNLOCKS.filter((n) => unlockedSet.has(n.key)).length

  return (
    <div className="flex flex-col gap-5">
      <section className="card flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-heading text-xl font-semibold">Hidden Notes from {petName}</h2>
            <p className="text-sm text-ink-soft">
              Secret little envelopes {petName} tucked away for you two as you reach milestones.
            </p>
          </div>
          <span className="rounded-full bg-card2 px-3 py-1 text-xs font-bold text-ink">
            {noteUnlockedCount} / {LOVE_NOTE_UNLOCKS.length}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {LOVE_NOTE_UNLOCKS.map((note) => {
            const unlocked = unlockedSet.has(note.key)
            return (
              <button
                key={note.key}
                type="button"
                disabled={!unlocked}
                onClick={() => {
                  if (!unlocked) return
                  playSoftSound('open')
                  softHaptic()
                  setOpenNote(note)
                }}
                className={`love-note-envelope flex min-h-[112px] flex-col items-start justify-between gap-2 text-left ${
                  unlocked ? 'cursor-pointer' : 'love-note-sealed cursor-not-allowed'
                }`}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="love-note-seal" aria-hidden="true">
                    {unlocked ? note.emoji : '🔒'}
                  </span>
                  <span className="text-xs font-bold text-ink-soft">
                    {unlocked ? 'Tap to read ↗' : 'Still ours to find ✨'}
                  </span>
                </div>
                <div>
                  <p className="font-heading text-base font-semibold text-ink">{note.title}</p>
                  <p className="text-xs text-ink-soft">
                    {unlocked ? `Written by ${petName} for both of you` : note.milestoneText}
                  </p>
                </div>
              </button>
            )
          })}
        </div>
      </section>

      <section className="card flex flex-col gap-3">
        <div>
          <h2 className="font-heading text-xl font-semibold">Custom Themes</h2>
          <p className="text-sm text-ink-soft">
            Full color themes that transform the whole app in both Day and Night mode — no shopping needed.
          </p>
        </div>

        {previewAccent && (() => {
          const prevDef = ACCENT_THEMES.find((t) => t.id === previewAccent)
          const prevLabel = prevDef ? formatAccentThemeLabel(prevDef, petName) : previewAccent
          return (
            <div
              role="status"
              aria-live="polite"
              className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-primary bg-paper-tint px-3.5 py-2.5 text-sm font-semibold text-ink"
            >
              <span>Previewing {prevLabel} · {previewSecondsLeft}s left ✨</span>
              <button
                type="button"
                onClick={() => stopPreviewAccent()}
                className="btn-soft !min-h-[36px] !px-3 text-xs"
              >
                End preview
              </button>
            </div>
          )
        })()}

        <div className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 md:grid-cols-3">
          {ACCENT_THEMES.map((theme) => {
            const unlocked = theme.unlockKey === null || unlockedSet.has(theme.unlockKey)
            const active = currentAccent === theme.id
            const bgPreview = resolved === 'night' ? theme.darkBg : theme.lightBg
            const displayLabel = formatAccentThemeLabel(theme, petName)
            return (
              <div
                key={theme.id}
                className={`flex h-full flex-col justify-between gap-3 rounded-2xl p-3 sm:p-3.5 ${
                  active ? 'bg-card2 ring-2 ring-primary' : unlocked ? 'bg-bg' : 'bg-card2'
                }`}
              >
                <div className="flex items-center gap-2 sm:gap-2.5">
                  <span
                    className={`accent-swatch-dot shrink-0 ${unlocked ? '' : 'opacity-65'}`}
                    style={{
                      background: `linear-gradient(135deg, ${theme.swatch} 55%, ${bgPreview} 55%)`,
                    }}
                    aria-hidden="true"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-heading text-sm font-semibold leading-tight text-ink [overflow-wrap:break-word] sm:text-sm">
                      {displayLabel}
                    </p>
                    <p className="mt-0.5 text-xs text-ink-soft">
                      {unlocked
                        ? theme.hasPetBackdrop
                          ? 'Unlocked · Pet peeks in'
                          : theme.unlockKey === null
                            ? 'Unlocked by default'
                            : 'Unlocked'
                        : theme.milestoneText}
                    </p>
                  </div>
                </div>
                {unlocked ? (
                  <button
                    type="button"
                    aria-pressed={active}
                    disabled={savingTheme === theme.id || active}
                    onClick={() => void applyTheme(theme.id)}
                    className={`${active ? 'btn-primary' : 'btn-soft'} w-full !min-h-[44px] !px-3 text-sm`}
                  >
                    {active ? 'Wearing it now 💗' : savingTheme === theme.id ? 'Applying…' : 'Apply'}
                  </button>
                ) : previewAccent === theme.id ? (
                  <button
                    type="button"
                    aria-pressed="true"
                    onClick={() => stopPreviewAccent()}
                    className="btn-primary w-full !min-h-[44px] !px-3 text-xs font-semibold"
                  >
                    Previewing ({previewSecondsLeft}s) · Stop
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      startPreviewAccent(theme.id, 10_000)
                      toast.show({ message: `Trying ${displayLabel} for 10 seconds ✨`, durationMs: 3000 })
                    }}
                    className="btn-soft w-full !min-h-[44px] !px-3 text-xs font-semibold"
                  >
                    Try for 10s ✨
                  </button>
                )}
              </div>
            )
          })}
        </div>
      </section>

      <section className="card flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-heading text-xl font-semibold">Room &amp; Puppy Treasures</h2>
            <p className="text-sm text-ink-soft">Decorations and accessories decorating our cozy room automatically.</p>
          </div>
          <Link to="/our-little-world/the-room" className="btn-soft group !min-h-[44px] !px-4 text-sm">
            <span>Visit The Room</span>
            <ArrowRightIcon className="h-4 w-4 shrink-0 opacity-75 transition-transform group-hover:translate-x-0.5" />
          </Link>
        </div>
        <p className="text-xs font-semibold text-ink-soft">
          {roomUnlockedCount} / {ROOM_ITEMS.length} treasures unlocked
        </p>
        <ul className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-5">
          {ROOM_ITEMS.map((item) => {
            const unlocked = unlockedSet.has(item.key)
            return (
              <li
                key={item.key}
                className={`flex flex-col items-center gap-1 rounded-2xl p-3 text-center ${
                  unlocked ? 'bg-done' : 'bg-card2'
                }`}
              >
                <span aria-hidden="true" className={`text-2xl ${unlocked ? '' : 'opacity-70'}`}>{unlocked ? item.emoji : '🔒'}</span>
                <p className="font-heading text-xs font-semibold text-ink">{item.label}</p>
                <p className="text-xs text-ink-soft">
                  {unlocked ? (item.kind === 'accessory' ? 'Puppy accessory' : 'In the room') : item.milestoneText}
                </p>
              </li>
            )
          })}
        </ul>
      </section>

      <Sheet
        open={openNote !== null}
        onClose={() => setOpenNote(null)}
        title={openNote ? `${openNote.emoji} ${openNote.title}` : ''}
        placement="center"
        autoFocusField={false}
      >
        {openNote && (
          <div className="flex flex-col gap-4">
            <div className="love-note-paper rounded-2xl p-5">
              <p className="font-hand text-2xl leading-relaxed text-ink">
                {formatLoveNoteBody(openNote, petName)}
              </p>
              <p className="mt-3 flex items-center justify-end gap-1.5 font-hand text-xl text-primary">
                <span aria-hidden="true">🐾</span>
                <span>— {petName}</span>
              </p>
            </div>
            <p className="text-xs text-ink-soft">
              Unlocked by: {openNote.milestoneText}
            </p>
            <button type="button" onClick={() => setOpenNote(null)} className="btn-primary self-end">
              Keep close 💗
            </button>
          </div>
        )}
      </Sheet>
    </div>
  )
}
