import { useCallback } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../app/AuthProvider'
import { LoadError } from '../../components/LoadError'
import { Pup } from '../../components/Pup'
import { seasonFor } from '../../lib/season'
import { supabase } from '../../lib/supabase'
import { useLoad } from '../../lib/useLoad'
import { ROOM_ITEMS, dayPartFor, effectivePetStats, type PetState, type RoomUnlock } from '../../lib/world'

const ROOM_DECORATIONS = ROOM_ITEMS.filter((i) => i.kind === 'room')

interface RoomData {
  pet: PetState | null
  unlocks: RoomUnlock[]
}

function windowSkyColor(dayPart: ReturnType<typeof dayPartFor>): string {
  if (dayPart === 'dawn') return '#FFD9C0'
  if (dayPart === 'sunset') return '#F4A6BC'
  if (dayPart === 'night') return '#3A2F47'
  return '#CFE8FF'
}

export function TheRoomTab() {
  const { profile } = useAuth()
  const tz = profile?.timezone ?? 'UTC'

  const fetcher = useCallback(async (): Promise<RoomData> => {
    const [petRes, unlockRes] = await Promise.all([
      supabase.from('pet_state').select('*').limit(1),
      supabase.from('room_unlocks').select('*'),
    ])
    if (petRes.error) throw petRes.error
    const rawPet = (petRes.data ?? [])[0] as PetState | undefined
    const pet = rawPet
      ? {
          ...rawPet,
          accessories: Array.isArray(rawPet.accessories)
            ? rawPet.accessories.filter((a): a is string => typeof a === 'string')
            : [],
        }
      : null
    return { pet, unlocks: (unlockRes.data ?? []) as RoomUnlock[] }
  }, [])

  const { data, loading, failed, reload } = useLoad(fetcher, `the-room:${profile?.id ?? ''}`, 30_000)

  if (failed && !data) return <LoadError onRetry={() => void reload()} />
  if (loading && !data) return <div className="card h-72 animate-pulse bg-card2" />

  const now = new Date()
  const season = seasonFor(now, tz)
  const dayPart = dayPartFor(tz, now)
  const unlockedSet = new Set((data?.unlocks ?? []).map((u) => u.item_key))
  const pet = data?.pet ?? null
  const sleepy = pet ? effectivePetStats(pet, now).mood === 'sleepy' : false
  const sky = windowSkyColor(dayPart)

  return (
    <div className="flex flex-col gap-4">
      {failed && data && <LoadError compact onRetry={() => void reload()} />}

      <section aria-label="Our cozy room" className="card flex flex-col gap-3">
        <div className="relative w-full overflow-hidden rounded-2xl">
          <svg viewBox="0 0 640 360" role="img" aria-label="Cozy illustrated room" className="block h-auto w-full">
            {/* Wall & floor */}
            <rect x="0" y="0" width="640" height="248" fill="var(--card2)" />
            <rect x="0" y="248" width="640" height="112" fill="var(--peach)" opacity="0.55" />
            <line x1="0" y1="248" x2="640" y2="248" stroke="var(--line)" strokeWidth="4" />

            {/* Cozy window */}
            <g>
              <rect x="235" y="48" width="170" height="132" rx="18" fill={sky} stroke="var(--wood)" strokeWidth="8" />
              {dayPart === 'night' ? (
                <>
                  <circle cx="278" cy="86" r="14" fill="#FFF1B8" />
                  <circle cx="352" cy="80" r="3" fill="#FFF8F0" />
                  <circle cx="374" cy="104" r="2.5" fill="#FFF8F0" />
                  <circle cx="322" cy="70" r="2" fill="#FFF8F0" />
                </>
              ) : (
                <circle cx="360" cy="86" r="16" fill="#FFF1B8" />
              )}
              {season === 'winter' && (
                <>
                  <circle cx="270" cy="135" r="3.5" fill="#FFFFFF" />
                  <circle cx="320" cy="118" r="3" fill="#FFFFFF" />
                  <circle cx="370" cy="142" r="3.5" fill="#FFFFFF" />
                </>
              )}
              {season === 'spring' && (
                <>
                  <ellipse cx="280" cy="130" rx="5" ry="3" fill="#FFD6E0" />
                  <ellipse cx="348" cy="126" rx="5" ry="3" fill="#FFD6E0" />
                </>
              )}
              <line x1="320" y1="48" x2="320" y2="180" stroke="var(--wood)" strokeWidth="5" />
              <line x1="235" y1="114" x2="405" y2="114" stroke="var(--wood)" strokeWidth="5" />
              <rect x="223" y="176" width="194" height="12" rx="6" fill="var(--wood)" />
            </g>

            {/* 1. Fairy lights */}
            {unlockedSet.has('fairy_lights') && (
              <g data-room-item="fairy_lights">
                <path d="M24 28 Q160 66 320 34 Q480 66 616 28" stroke="var(--plum-soft)" strokeWidth="2.5" fill="none" />
                {[80, 150, 220, 320, 420, 490, 560].map((cx, i) => (
                  <circle
                    key={cx}
                    cx={cx}
                    cy={i === 3 ? 38 : i % 2 === 0 ? 50 : 44}
                    r="6"
                    fill={i % 2 === 0 ? '#FFF1B8' : '#FFD6E0'}
                    className="fairy-bulb"
                  />
                ))}
              </g>
            )}

            {/* 2. Cloud mobile */}
            {unlockedSet.has('cloud_mobile') && (
              <g data-room-item="cloud_mobile">
                <line x1="126" y1="0" x2="126" y2="62" stroke="var(--plum-soft)" strokeWidth="2" />
                <ellipse cx="126" cy="72" rx="28" ry="15" fill="#FFF8F0" />
                <circle cx="110" cy="68" r="12" fill="#FFF8F0" />
                <circle cx="140" cy="68" r="11" fill="#FFF8F0" />
                <line x1="112" y1="86" x2="112" y2="110" stroke="var(--plum-soft)" strokeWidth="1.5" />
                <line x1="126" y1="86" x2="126" y2="118" stroke="var(--plum-soft)" strokeWidth="1.5" />
                <line x1="140" y1="86" x2="140" y2="108" stroke="var(--plum-soft)" strokeWidth="1.5" />
                <circle cx="112" cy="113" r="4.5" fill="#FFF1B8" />
                <circle cx="126" cy="121" r="5" fill="#FFD6E0" />
                <circle cx="140" cy="111" r="4.5" fill="#E4D9FF" />
              </g>
            )}

            {/* 3. Window plant */}
            {unlockedSet.has('window_plant') && (
              <g data-room-item="window_plant">
                <rect x="250" y="150" width="28" height="26" rx="6" fill="#E8799A" />
                <ellipse cx="264" cy="144" rx="14" ry="10" fill="#9ACFB8" />
                <ellipse cx="254" cy="138" rx="8" ry="12" fill="#D4F1E4" transform="rotate(-24 254 138)" />
                <ellipse cx="274" cy="138" rx="8" ry="12" fill="#D4F1E4" transform="rotate(24 274 138)" />
              </g>
            )}

            {/* 4. Cozy rug */}
            {unlockedSet.has('cozy_rug') && (
              <g data-room-item="cozy_rug">
                <ellipse cx="320" cy="306" rx="148" ry="34" fill="#FFD6E0" />
                <ellipse cx="320" cy="306" rx="116" ry="24" fill="#FFF8F0" opacity="0.7" />
                <ellipse cx="320" cy="306" rx="84" ry="15" fill="#E4D9FF" opacity="0.75" />
              </g>
            )}

            {/* 5. Star pillow */}
            {unlockedSet.has('star_pillow') && (
              <g data-room-item="star_pillow" transform="translate(175 266)">
                <polygon
                  points="24,0 31,16 48,18 35,29 39,46 24,37 9,46 13,29 0,18 17,16"
                  fill="#FFF1B8"
                  stroke="#F4A6BC"
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                />
              </g>
            )}

            {/* 6. Teacup set */}
            {unlockedSet.has('teacup_set') && (
              <g data-room-item="teacup_set">
                <rect x="52" y="256" width="96" height="12" rx="6" fill="var(--wood)" />
                <rect x="66" y="268" width="10" height="44" rx="4" fill="var(--wood)" />
                <rect x="124" y="268" width="10" height="44" rx="4" fill="var(--wood)" />
                <ellipse cx="88" cy="244" rx="14" ry="12" fill="#CFE8FF" />
                <rect x="108" y="244" width="16" height="12" rx="4" fill="#FFD6E0" />
                <rect x="128" y="244" width="16" height="12" rx="4" fill="#E4D9FF" />
              </g>
            )}

            {/* 7. Moon lamp */}
            {unlockedSet.has('moon_lamp') && (
              <g data-room-item="moon_lamp">
                <rect x="522" y="294" width="38" height="10" rx="5" fill="var(--wood)" />
                <rect x="537" y="218" width="8" height="78" rx="4" fill="var(--wood)" />
                <circle cx="541" cy="202" r="24" fill="#FFF1B8" opacity="0.45" />
                <path d="M548 182a20 20 0 1 0 0 40 15 15 0 1 1 0-40z" fill="#FFF1B8" />
              </g>
            )}
          </svg>

          {/* Biscuit in the room */}
          <div className="pointer-events-none absolute bottom-[8%] left-1/2 w-[22%] max-w-[124px] -translate-x-1/2">
            <Pup size={120} sleepy={sleepy} accessories={pet?.accessories ?? []} className="h-auto w-full" />
          </div>
        </div>

        <p className="text-center text-sm text-ink-soft">
          Every decoration unlocks automatically through your streaks, stars, and pet milestones — no store, just memories ✨
        </p>
      </section>

      {/* Milestone checklist */}
      <section aria-label="Room milestones" className="card flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold">
            Room decorations ({ROOM_DECORATIONS.filter((i) => unlockedSet.has(i.key)).length} / {ROOM_DECORATIONS.length})
          </h2>
          <Link to="/our-little-world/pet-corner" className="inline-flex min-h-[44px] items-center text-sm text-ink-soft underline">
            Pet accessories →
          </Link>
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          {ROOM_DECORATIONS.map((item) => {
            const unlocked = unlockedSet.has(item.key)
            return (
              <div
                key={item.key}
                className={`flex items-center justify-between gap-3 rounded-2xl px-4 py-3 ${
                  unlocked ? 'cal-done' : 'bg-bg'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <p className="font-heading text-sm font-semibold text-ink">
                    <span aria-hidden="true">{item.emoji} </span>
                    {item.label}
                  </p>
                  <p className="text-xs text-ink-soft [overflow-wrap:anywhere]">{item.milestoneText}</p>
                </div>
                <span className="shrink-0 rounded-full bg-card px-3 py-1 text-xs font-semibold text-ink">
                  {unlocked ? 'Unlocked ✓' : '🔒 Upcoming'}
                </span>
              </div>
            )
          })}
        </div>
      </section>
    </div>
  )
}
