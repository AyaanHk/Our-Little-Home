import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRightIcon } from '../../components/CuteIcons'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData } from '../../app/CornerData'
import { useTheme } from '../../app/ThemeProvider'
import { LoadError } from '../../components/LoadError'
import { Pup } from '../../components/Pup'
import { PATHS } from '../../lib/paths'
import { seasonFor } from '../../lib/season'
import { supabase } from '../../lib/supabase'
import { unlockableMetaFor } from '../../lib/surprises'
import { ROOM_ITEMS, dayPartFor, effectivePetStats, roomItemFor } from '../../lib/world'

const ROOM_DECORATIONS = ROOM_ITEMS.filter((i) => i.kind === 'room')
const SEEN_UNLOCKS_KEY = 'olc-seen-room-unlocks'

function windowSkyColor(dayPart: ReturnType<typeof dayPartFor>, isNightTheme: boolean): string {
  if (isNightTheme || dayPart === 'night') return '#2F2544'
  if (dayPart === 'dawn') return '#FFD9C0'
  if (dayPart === 'sunset') return '#F4A6BC'
  return '#CFE8FF'
}

function readSeenUnlocks(): string[] | null {
  try {
    const raw = localStorage.getItem(SEEN_UNLOCKS_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : null
  } catch {
    return null
  }
}

function writeSeenUnlocks(keys: string[]) {
  try {
    localStorage.setItem(SEEN_UNLOCKS_KEY, JSON.stringify(keys))
  } catch {
    // Ignore private browsing storage restrictions.
  }
}

export function TheRoomTab() {
  const { profile } = useAuth()
  const { resolved: themeMode } = useTheme()
  const { data: corner, loading, failed, refresh } = useCornerData()
  const tz = profile?.timezone ?? 'UTC'

  const unlockedKeys = useMemo(
    () => corner?.unlockedItems ?? (corner?.roomUnlocks ?? []).map((u) => u.item_key),
    [corner?.roomUnlocks, corner?.unlockedItems],
  )
  const unlockedSet = useMemo(() => new Set(unlockedKeys), [unlockedKeys])

  const [freshUnlocks, setFreshUnlocks] = useState<string[]>([])
  const [framedVows, setFramedVows] = useState<Array<{ id: string; body: string }>>([])

  useEffect(() => {
    const q = supabase.from('little_vows')
    if (typeof q?.select !== 'function') return
    let alive = true
    void Promise.resolve(q.select('id, body, signed_a, signed_b').eq('signed_a', true).eq('signed_b', true).limit(4))
      .then((res) => {
        if (!alive || res.error || !Array.isArray(res.data)) return
        setFramedVows(res.data as Array<{ id: string; body: string }>)
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    if (!corner || corner.roomUnlocksError) return
    const seen = readSeenUnlocks()
    if (seen === null) {
      // First visit: record current unlocks without spamming old items.
      writeSeenUnlocks(unlockedKeys)
      return
    }
    const seenSet = new Set(seen)
    const newlyEarned = unlockedKeys.filter((k) => roomItemFor(k) && !seenSet.has(k))
    if (newlyEarned.length > 0) {
      setFreshUnlocks((prev) => Array.from(new Set([...prev, ...newlyEarned])))
    }
  }, [corner, unlockedKeys])

  function dismissReveal() {
    writeSeenUnlocks(unlockedKeys)
    setFreshUnlocks([])
  }

  if (corner?.roomUnlocksError || (failed && !corner)) {
    return <LoadError onRetry={() => void refresh()} />
  }
  if (loading && !corner) return <div className="card h-72 animate-pulse bg-card2" />

  const now = new Date()
  const season = seasonFor(now, tz)
  const dayPart = dayPartFor(tz, now)
  const isNightTheme = themeMode === 'night'
  const showNightSky = isNightTheme || dayPart === 'night'
  const pet = corner?.pet ?? null
  const sleepy = pet
    ? effectivePetStats(
        {
          fullness: pet.fullness,
          happiness: pet.happiness,
          sleepiness: pet.sleepiness,
          last_fed_at: pet.last_fed_at,
          last_pet_at: pet.last_pet_at ?? null,
          last_played_at: pet.last_played_at ?? null,
        },
        now,
      ).mood === 'sleepy'
    : false
  const sky = windowSkyColor(dayPart, isNightTheme)
  const freshSet = new Set(freshUnlocks)

  return (
    <div className="flex flex-col gap-4">
      {failed && corner && <LoadError compact onRetry={() => void refresh()} />}

      {freshUnlocks.length > 0 && (
        <section
          role="status"
          aria-label="New room unlock reveal"
          className="unlock-sparkle card flex flex-wrap items-center justify-between gap-3"
        >
          <div className="min-w-0 flex-1">
            <p className="font-heading text-base font-semibold text-ink">
              ✨ New sparkle in your room!
            </p>
            <p className="mt-0.5 text-sm text-ink-soft [overflow-wrap:anywhere]">
              {freshUnlocks
                .map((k) => {
                  const def = unlockableMetaFor(k)
                  return def ? `${def.emoji} ${def.label}` : null
                })
                .filter((x): x is string => Boolean(x))
                .join(' · ')}{' '}
              just appeared!
            </p>
          </div>
          <button type="button" className="btn-primary !px-4 text-sm" onClick={dismissReveal}>
            Yay ✨
          </button>
        </section>
      )}

      <section aria-label="Our cozy room" className="card flex flex-col gap-3">
        <div className="relative w-full overflow-hidden rounded-2xl">
          <svg
            viewBox="0 0 640 360"
            role="img"
            aria-label="Cozy illustrated room"
            data-night-glow={isNightTheme ? 'true' : 'false'}
            className="block h-auto w-full"
          >
            <defs>
              <radialGradient id="moon-lamp-radial" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#FFF1B8" stopOpacity="0.85" />
                <stop offset="55%" stopColor="#FFE599" stopOpacity="0.32" />
                <stop offset="100%" stopColor="#FFF1B8" stopOpacity="0" />
              </radialGradient>
            </defs>

            {/* Wall & floor */}
            <rect x="0" y="0" width="640" height="248" fill="var(--card2)" />
            <rect x="0" y="248" width="640" height="112" fill="var(--peach)" opacity="0.55" />
            <line x1="0" y1="248" x2="640" y2="248" stroke="var(--line)" strokeWidth="4" />

            {/* Cozy window */}
            <g>
              <rect x="235" y="48" width="170" height="132" rx="18" fill={sky} stroke="var(--wood)" strokeWidth="8" />
              {showNightSky ? (
                <g data-window-stars="true">
                  <circle cx="278" cy="86" r="14" fill="#FFF1B8" />
                  <circle cx="284" cy="82" r="11" fill={sky} />
                  <circle cx="352" cy="78" r="3" fill="#FFF8F0" className="window-star-twinkle" />
                  <circle
                    cx="376"
                    cy="102"
                    r="2.5"
                    fill="#FFF1B8"
                    className="window-star-twinkle"
                    style={{ animationDelay: '0.7s' }}
                  />
                  <circle
                    cx="322"
                    cy="70"
                    r="2.2"
                    fill="#FFF8F0"
                    className="window-star-twinkle"
                    style={{ animationDelay: '1.4s' }}
                  />
                  <circle
                    cx="260"
                    cy="144"
                    r="2"
                    fill="#FFF1B8"
                    className="window-star-twinkle"
                    style={{ animationDelay: '1.9s' }}
                  />
                  <circle
                    cx="364"
                    cy="148"
                    r="2.4"
                    fill="#FFF8F0"
                    className="window-star-twinkle"
                    style={{ animationDelay: '0.4s' }}
                  />
                </g>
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
              <g data-room-item="fairy_lights" className={freshSet.has('fairy_lights') ? 'room-item-sparkle' : ''}>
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
              <g data-room-item="cloud_mobile" className={freshSet.has('cloud_mobile') ? 'room-item-sparkle' : ''}>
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
              <g data-room-item="window_plant" className={freshSet.has('window_plant') ? 'room-item-sparkle' : ''}>
                <rect x="250" y="150" width="28" height="26" rx="6" fill="#E8799A" />
                <ellipse cx="264" cy="144" rx="14" ry="10" fill="#9ACFB8" />
                <ellipse cx="254" cy="138" rx="8" ry="12" fill="#D4F1E4" transform="rotate(-24 254 138)" />
                <ellipse cx="274" cy="138" rx="8" ry="12" fill="#D4F1E4" transform="rotate(24 274 138)" />
              </g>
            )}

            {/* 4. Cozy rug */}
            {unlockedSet.has('cozy_rug') && (
              <g data-room-item="cozy_rug" className={freshSet.has('cozy_rug') ? 'room-item-sparkle' : ''}>
                <ellipse cx="320" cy="306" rx="148" ry="34" fill="#FFD6E0" />
                <ellipse cx="320" cy="306" rx="116" ry="24" fill="#FFF8F0" opacity="0.7" />
                <ellipse cx="320" cy="306" rx="84" ry="15" fill="#E4D9FF" opacity="0.75" />
              </g>
            )}

            {/* 5. Star pillow */}
            {unlockedSet.has('star_pillow') && (
              <g
                data-room-item="star_pillow"
                transform="translate(175 266)"
                className={freshSet.has('star_pillow') ? 'room-item-sparkle' : ''}
              >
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
              <g data-room-item="teacup_set" className={freshSet.has('teacup_set') ? 'room-item-sparkle' : ''}>
                <rect x="52" y="256" width="96" height="12" rx="6" fill="var(--wood)" />
                <rect x="66" y="268" width="10" height="44" rx="4" fill="var(--wood)" />
                <rect x="124" y="268" width="10" height="44" rx="4" fill="var(--wood)" />
                <ellipse cx="88" cy="244" rx="14" ry="12" fill="#CFE8FF" />
                <rect x="108" y="244" width="16" height="12" rx="4" fill="#FFD6E0" />
                <rect x="128" y="244" width="16" height="12" rx="4" fill="#E4D9FF" />
              </g>
            )}

            {/* 7. Moon lamp (with enhanced soft radial glow in night mode) */}
            {unlockedSet.has('moon_lamp') && (
              <g data-room-item="moon_lamp" className={freshSet.has('moon_lamp') ? 'room-item-sparkle' : ''}>
                <circle cx="541" cy="202" r="78" fill="url(#moon-lamp-radial)" className="moon-lamp-glow" />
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

      {/* R-12: Framed Little Vows hanging in The Room */}
      <section aria-label="Framed little vows" className="card flex flex-col gap-2 border-2 border-paper-line bg-paper">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-heading text-base font-semibold text-ink">💍 Our framed vows</h2>
          <Link to={PATHS.littleVows} className="group inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
            <span>{framedVows.length > 0 ? 'See all' : 'Write vows'}</span>
            <ArrowRightIcon className="h-3.5 w-3.5 shrink-0 opacity-75 transition-transform group-hover:translate-x-0.5" />
          </Link>
        </div>
        {framedVows.length === 0 ? (
          <p className="text-xs text-ink-soft">Dual-signed vows hang right here on our wall.</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {framedVows.map((v) => (
              <li key={v.id} className="font-hand text-xl text-ink">
                “{v.body}”
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Milestone checklist */}
      <section aria-label="Room milestones" className="card flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold">
            Room decorations ({ROOM_DECORATIONS.filter((i) => unlockedSet.has(i.key)).length} / {ROOM_DECORATIONS.length})
          </h2>
          <Link to="/our-little-world/pet-corner" className="group inline-flex min-h-[44px] items-center gap-1 text-sm text-ink-soft hover:text-primary">
            <span>Pet accessories</span>
            <ArrowRightIcon className="h-4 w-4 shrink-0 opacity-70 transition-transform group-hover:translate-x-0.5" />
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
