import { Link } from 'react-router-dom'
import { useAuth } from '../app/AuthProvider'
import { useCornerData } from '../app/CornerData'
import { useToast } from '../app/Toast'
import { preferredName } from '../lib/names'
import { PATHS } from '../lib/paths'
import { supabase } from '../lib/supabase'
import { daysOfUs } from '../lib/time'
import { usePetName } from '../lib/usePetName'
import { Avatar } from './Avatar'
import { LittleMe } from './town/LittleMe'
import { MoodOrb } from './MoodOrb'
import { HoldHandsPill } from './HoldHandsPill'
import { ArrowRightIcon } from './CuteIcons'

const QUICK_LOVE = [
  { type: 'kiss', emoji: '😘', label: 'Send a kiss' },
  { type: 'hug', emoji: '🫂', label: 'Send a hug' },
  { type: 'thinking-of-you', emoji: '💭', label: 'Thinking of you' },
  { type: 'flower', emoji: '💐', label: 'Send a flower' },
] as const

/**
 * Sticky right-side "Us" panel on desktop >= 1280px (UI-05).
 * Shows both avatars + orbs + online dot + hold hands, day count,
 * quick love buttons with undo, latest note/voice note, and the pup.
 */
export function UsSidePanel({ horizontal = false }: { horizontal?: boolean }) {
  const { profile, other, settings } = useAuth()
  const { data, otherOnline, refresh } = useCornerData()
  const { show } = useToast()
  const petName = usePetName()

  if (!profile) return null
  const myName = preferredName(profile, 'You')
  const otherName = preferredName(other, 'Your love')
  const tz = profile.timezone ?? 'UTC'
  const baseDate = (settings as { together_since?: string | null; start_date?: string } | null)?.together_since || settings?.start_date
  const days = baseDate ? daysOfUs(baseDate, tz) : null

  const myMood = data?.moods.find((m) => m.author_id === profile.id)
  const otherMood = other ? data?.moods.find((m) => m.author_id === other.id) : undefined
  const latestVoice = (data?.recentVoiceNotes ?? [])[0] ?? null
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hour12: false })
      .format(new Date()),
  ) % 24
  const pupSleeping = hour >= 23 || hour < 6

  async function sendQuickLove(type: string, label: string) {
    if (!other) return
    const { data: created, error } = await supabase
      .from('feelings')
      .insert({ to_id: other.id, type })
      .select('id')
      .single()
    if (error) {
      show({ message: "Couldn't send that just now. Try again in a moment." })
      return
    }
    const id = (created as { id?: string } | null)?.id
    show({
      message: `${label} sent to ${otherName} 💗`,
      actionLabel: id ? 'Undo' : undefined,
      onAction: id
        ? async () => {
            await supabase.from('feelings').delete().eq('id', id)
            void refresh()
          }
        : undefined,
      durationMs: 4500,
    })
    void refresh()
  }

  return (
    <aside
      aria-label="Us"
      className={
        horizontal
          ? 'paper-card flex flex-wrap items-center justify-between gap-4 p-4'
          : 'paper-card sticky top-[88px] flex flex-col gap-4 p-4'
      }
    >
      {/* 1. Both avatars facing each other with orbs & online dot */}
      <div className="flex items-center justify-center gap-3">
        <div className="flex flex-col items-center gap-1">
          <div className="relative">
            {(profile as { little_me?: unknown }).little_me ? (
              <LittleMe config={(profile as { little_me?: unknown }).little_me} size={52} label={myName} />
            ) : (
              <Avatar name={myName} role={profile.role} avatar={profile.avatar} size={48} />
            )}
            {myMood?.orb_color && (
              <span className="absolute -bottom-1 -right-1">
                <MoodOrb color={myMood.orb_color} size={20} label={myMood.orb_color} />
              </span>
            )}
          </div>
          <span className="max-w-[78px] truncate text-xs font-semibold text-ink">{myName}</span>
        </div>

        <span aria-hidden="true" className="text-lg">💗</span>

        {other && (
          <div className="flex flex-col items-center gap-1">
            <div className="relative">
              <Avatar name={otherName} role={other.role} avatar={other.avatar} size={48} />
              <span
                aria-label={otherOnline ? `${otherName} is here now` : `${otherName} is away`}
                title={otherOnline ? 'Here now' : undefined}
                className={`absolute -top-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-paper ${
                  otherOnline ? 'bg-mint' : 'bg-line'
                }`}
              />
              {otherMood?.orb_color && (
                <span className="absolute -bottom-1 -left-1">
                  <MoodOrb color={otherMood.orb_color} size={20} label={otherMood.orb_color} />
                </span>
              )}
            </div>
            <span className="max-w-[78px] truncate text-xs font-semibold text-ink">{otherName}</span>
          </div>
        )}
      </div>

      {/* Hold hands when online */}
      {otherOnline && <HoldHandsPill />}

      {/* 2. Day count */}
      {days !== null && days > 0 && (
        <div className="rounded-2xl bg-paper-tint px-3 py-2 text-center">
          <p className="font-heading text-base font-semibold text-ink">Day {days} of us</p>
          <Link to="/memories/our-dates" className="group inline-flex items-center justify-center gap-1 text-xs font-semibold text-primary hover:underline">
            <span>Our special dates</span>
            <ArrowRightIcon className="h-3.5 w-3.5 shrink-0 opacity-70 transition-transform group-hover:translate-x-0.5" />
          </Link>
        </div>
      )}

      {/* 3. Quick love buttons */}
      {other && (
        <div className="flex flex-col gap-1.5">
          <p className="text-xs font-semibold text-ink-soft">Quick love</p>
          <div className="grid grid-cols-4 gap-1.5">
            {QUICK_LOVE.map((btn) => (
              <button
                key={btn.type}
                type="button"
                aria-label={btn.label}
                title={btn.label}
                onClick={() => void sendQuickLove(btn.type, btn.label)}
                className="btn-kiss flex min-h-[44px] items-center justify-center rounded-2xl text-xl transition-transform active:scale-90"
              >
                <span aria-hidden="true">{btn.emoji}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 4. Latest voice note or notes link */}
      {!horizontal && (
        <div className="rounded-2xl bg-paper-tint px-3 py-2.5 text-sm">
          {latestVoice ? (
            <Link to={PATHS.voiceNotes} className="group flex items-center gap-2 text-ink hover:text-primary">
              <span aria-hidden="true">🎙️</span>
              <span className="min-w-0 flex-1 truncate font-semibold">
                {latestVoice.from_id === profile.id ? 'Your voice note' : `${otherName}'s voice note`}
              </span>
              <ArrowRightIcon className="h-4 w-4 shrink-0 opacity-70 transition-transform group-hover:translate-x-0.5" />
            </Link>
          ) : (
            <Link to={PATHS.addNote} className="group flex items-center gap-2 text-ink hover:text-primary">
              <span aria-hidden="true">💌</span>
              <span className="min-w-0 flex-1 truncate font-semibold">Leave a sweet note</span>
              <ArrowRightIcon className="h-4 w-4 shrink-0 opacity-70 transition-transform group-hover:translate-x-0.5" />
            </Link>
          )}
        </div>
      )}

      {/* 5. The pup */}
      <div className="flex items-center gap-2 rounded-2xl bg-paper-tint px-3 py-2 text-xs font-semibold text-ink-soft">
        <span aria-hidden="true" className="text-lg">{pupSleeping ? '😴' : '🐶'}</span>
        <span className="truncate">
          {pupSleeping ? `${petName} is tucked in & dreaming` : `${petName} is keeping watch`}
        </span>
      </div>
    </aside>
  )
}
