import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData } from '../../app/CornerData'
import { useToast } from '../../app/Toast'
import { LoadError } from '../../components/LoadError'
import { Pup } from '../../components/Pup'
import { Sheet } from '../../components/Sheet'
import { SAVE_PROBLEM } from '../../lib/errors'
import { preferredName } from '../../lib/names'
import { sendPushNotice } from '../../lib/notifications'
import { PATHS } from '../../lib/paths'
import { supabase } from '../../lib/supabase'
import {
  ROOM_ITEMS,
  XP_PER_LEVEL,
  effectivePetStats,
  petMoodBubbleText,
  softHaptic,
  xpProgress,
  type PetState,
} from '../../lib/world'

const ACCESSORIES = ROOM_ITEMS.filter((i) => i.kind === 'accessory')
const GAME_SECONDS = 10
const GAME_SLOTS = 6

function normalizePet(raw: unknown): PetState | null {
  const row = Array.isArray(raw) ? raw[0] : raw
  if (!row || typeof row !== 'object') return null
  const r = row as Record<string, unknown>
  return {
    id: String(r.id ?? ''),
    species: String(r.species ?? 'puppy'),
    name: String(r.name ?? 'Biscuit'),
    fullness: Number(r.fullness ?? 60),
    happiness: Number(r.happiness ?? 60),
    sleepiness: Number(r.sleepiness ?? 20),
    level: Number(r.level ?? 1),
    xp: Number(r.xp ?? 0),
    last_fed_at: typeof r.last_fed_at === 'string' ? r.last_fed_at : null,
    last_pet_at: typeof r.last_pet_at === 'string' ? r.last_pet_at : null,
    last_played_at: typeof r.last_played_at === 'string' ? r.last_played_at : null,
    accessories: Array.isArray(r.accessories) ? r.accessories.filter((a): a is string => typeof a === 'string') : [],
  }
}

export function PetCornerTab() {
  const { profile, other, settings, refresh: refreshAuth } = useAuth()
  const { data: corner, loading, failed, refresh: refreshCorner } = useCornerData()
  const { show: showToast } = useToast()

  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [heartKey, setHeartKey] = useState(0)
  const [renaming, setRenaming] = useState(false)
  const [petNameDraft, setPetNameDraft] = useState('')
  const [localPet, setLocalPet] = useState<PetState | null>(null)

  // Play mini-game state
  const [gameOpen, setGameOpen] = useState(false)
  const [gameTimeLeft, setGameTimeLeft] = useState(GAME_SECONDS)
  const [treatSlot, setTreatSlot] = useState(0)
  const [caughtCount, setCaughtCount] = useState(0)
  const caughtCountRef = useRef(0)
  const finishingGameRef = useRef(false)

  useEffect(() => {
    if (corner?.pet) {
      setLocalPet(normalizePet(corner.pet))
    }
  }, [corner?.pet])

  const pet = localPet ?? (corner?.pet ? normalizePet(corner.pet) : null)

  const runPetAction = useCallback(
    async (action: 'feed_snack' | 'pet' | 'play' | 'tuck_in', toastText: string) => {
      setActionError(null)
      setBusy(true)
      try {
        const { data: updated, error } = await supabase.rpc('interact_pet', { p_action: action })
        if (error) throw error
        const next = normalizePet(updated)
        if (next) setLocalPet(next)
        if (action === 'pet') {
          softHaptic()
          setHeartKey((k) => k + 1)
        }
        await refreshCorner()
        showToast({ message: toastText })
        if (profile && (action === 'feed_snack' || action === 'play')) {
          const petLabel = next?.name ?? pet?.name ?? 'Biscuit'
          void sendPushNotice({
            type: 'pet',
            title: `${preferredName(profile, 'Someone')} spent time with ${petLabel} 🐾`,
            body: action === 'feed_snack' ? `${petLabel} got a yummy snack!` : `${petLabel} loved playing!`,
            url: PATHS.feedPet,
          })
        }
      } catch {
        setActionError(SAVE_PROBLEM)
      } finally {
        setBusy(false)
      }
    },
    [pet?.name, profile, refreshCorner, showToast],
  )

  const finishMiniGame = useCallback(
    async (score: number) => {
      if (finishingGameRef.current) return
      finishingGameRef.current = true
      setGameOpen(false)
      const label =
        score > 0
          ? `Caught ${score} ${score === 1 ? 'treat' : 'treats'} — ${pet?.name ?? 'Biscuit'} loved playing! 🎾`
          : `${pet?.name ?? 'Biscuit'} loved playing with you! 🎾`
      if (score > 0) {
        void Promise.resolve(supabase.rpc('record_pet_treat_score', { p_score: score })).catch(() => undefined)
      }
      await runPetAction('play', label)
      finishingGameRef.current = false
    },
    [pet?.name, runPetAction],
  )

  // Plain 1-second interval that never resets on rapid taps.
  useEffect(() => {
    if (!gameOpen) return
    const id = window.setInterval(() => {
      setGameTimeLeft((t) => (t <= 1 ? 0 : t - 1))
    }, 1000)
    return () => window.clearInterval(id)
  }, [gameOpen])

  useEffect(() => {
    if (gameOpen && gameTimeLeft <= 0) {
      void finishMiniGame(caughtCountRef.current)
    }
  }, [finishMiniGame, gameOpen, gameTimeLeft])

  function startMiniGame() {
    finishingGameRef.current = false
    caughtCountRef.current = 0
    setCaughtCount(0)
    setGameTimeLeft(GAME_SECONDS)
    setTreatSlot(Math.floor(Math.random() * GAME_SLOTS))
    setGameOpen(true)
  }

  function catchTreat() {
    caughtCountRef.current += 1
    setCaughtCount(caughtCountRef.current)
    setTreatSlot((prev) => (prev + 1 + Math.floor(Math.random() * (GAME_SLOTS - 1))) % GAME_SLOTS)
  }

  async function handleToggleAccessory(key: string) {
    if (busy) return
    setActionError(null)
    setBusy(true)
    try {
      const { data: updated, error } = await supabase.rpc('toggle_pet_accessory', { p_accessory: key })
      if (error) throw error
      const next = normalizePet(updated)
      if (next) setLocalPet(next)
      await refreshCorner()
    } catch {
      setActionError(SAVE_PROBLEM)
    } finally {
      setBusy(false)
    }
  }

  async function handleRename(e: FormEvent) {
    e.preventDefault()
    const cleaned = petNameDraft.trim()
    if (!cleaned || !settings?.id || busy) return
    setActionError(null)
    setBusy(true)
    try {
      const { error } = await supabase.from('app_settings').update({ pet_name: cleaned }).eq('id', settings.id)
      if (error) throw error
      setRenaming(false)
      await Promise.all([refreshAuth(), refreshCorner()])
      showToast({ message: `Renamed to ${cleaned} ✨` })
    } catch {
      setActionError(SAVE_PROBLEM)
    } finally {
      setBusy(false)
    }
  }

  if (failed && !corner) return <LoadError onRetry={() => void refreshCorner()} />
  if ((loading && !corner) || !pet) return <div className="card h-72 animate-pulse bg-card2" />

  const stats = effectivePetStats(pet)
  const prog = xpProgress(pet.xp)
  const unlockedSet = new Set(corner?.unlockedItems ?? (corner?.roomUnlocks ?? []).map((u) => u.item_key))
  const totalStars = corner?.totalStars ?? 0
  const moodBubble = profile
    ? petMoodBubbleText(
        pet.name,
        corner?.moods ?? [],
        { id: profile.id, name: preferredName(profile) },
        other ? { id: other.id, name: preferredName(other) } : null,
      )
    : null

  const meters = [
    { label: 'Fullness', emoji: '🍓', value: stats.fullness, fill: 'bg-peach' },
    { label: 'Happiness', emoji: '💗', value: stats.happiness, fill: 'bg-blush' },
    { label: 'Sleepiness', emoji: '🌙', value: stats.sleepiness, fill: 'bg-lavender' },
  ]

  return (
    <div className="flex flex-col gap-4">
      {failed && corner && <LoadError compact onRetry={() => void refreshCorner()} />}

      {/* Hero pet stage */}
      <section aria-label={`${pet.name}'s corner`} className="card flex flex-col items-center gap-3 text-center">
        <div className="flex flex-wrap items-center justify-center gap-2">
          <span className="pet-star-pill rounded-full px-3 py-1 text-xs font-semibold">
            ⭐ {totalStars} {totalStars === 1 ? 'star' : 'stars'}
          </span>
          <span className="rounded-full bg-card2 px-3 py-1 text-xs font-semibold text-ink">
            Level {prog.level}
          </span>
          <span className="rounded-full bg-done px-3 py-1 text-xs font-semibold text-ink">
            {stats.moodLabel}
          </span>
        </div>

        {moodBubble && (
          <div className="flex flex-col items-center">
            <p
              role="status"
              data-pet-mood-bubble="true"
              className="max-w-sm rounded-bubble bg-bg px-4 py-2 text-xs font-semibold text-ink shadow-soft [overflow-wrap:anywhere]"
            >
              {moodBubble}
            </p>
            <span aria-hidden="true" className="mt-1 flex flex-col items-center gap-0.5">
              <span className="h-2 w-2 rounded-full bg-bg shadow-soft" />
              <span className="h-1.5 w-1.5 rounded-full bg-bg" />
            </span>
          </div>
        )}

        <div className="relative flex items-center justify-center pt-1">
          <button
            type="button"
            disabled={busy}
            aria-label={`Pet ${pet.name}`}
            onClick={() => void runPetAction('pet', `${pet.name} wags happily! 💗`)}
            className="rounded-full p-2 transition-transform active:scale-95"
          >
            <Pup size={150} sleepy={stats.mood === 'sleepy'} accessories={pet.accessories} />
          </button>
          {heartKey > 0 && (
            <span
              key={heartKey}
              aria-hidden="true"
              className="pet-heart absolute left-1/2 top-2 text-2xl"
            >
              💗
            </span>
          )}
        </div>

        {!renaming ? (
          <div className="flex flex-wrap items-center justify-center gap-2">
            <h2 className="text-2xl font-semibold text-ink">{pet.name}</h2>
            {settings?.id && (
              <button
                type="button"
                className="btn-soft !min-h-[44px] !px-3 text-xs"
                onClick={() => {
                  setPetNameDraft(pet.name)
                  setRenaming(true)
                }}
              >
                Rename
              </button>
            )}
          </div>
        ) : (
          <form onSubmit={(e) => void handleRename(e)} className="flex w-full max-w-xs flex-wrap items-center justify-center gap-2">
            <label className="sr-only" htmlFor="pet-name-input">
              Pet name
            </label>
            <input
              id="pet-name-input"
              className="field flex-1"
              maxLength={24}
              required
              value={petNameDraft}
              onChange={(e) => setPetNameDraft(e.target.value)}
            />
            <button type="submit" className="btn-primary !px-4 text-sm" disabled={busy}>
              Save
            </button>
            <button type="button" className="btn-soft !px-4 text-sm" onClick={() => setRenaming(false)}>
              Cancel
            </button>
          </form>
        )}

        <p className="w-full min-w-0 text-sm text-ink-soft [overflow-wrap:anywhere]">{stats.moodNote}</p>

        {/* XP progress */}
        <div className="w-full max-w-sm">
          <div className="mb-1 flex justify-between text-xs font-semibold text-ink-soft">
            <span>Level {prog.level} progress</span>
            <span>
              {prog.currentInLevel} / {XP_PER_LEVEL} XP
            </span>
          </div>
          <div
            role="progressbar"
            aria-label="Pet level progress"
            aria-valuenow={prog.currentInLevel}
            aria-valuemin={0}
            aria-valuemax={XP_PER_LEVEL}
            className="pet-meter-track h-3 w-full overflow-hidden rounded-full"
          >
            <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${prog.pct}%` }} />
          </div>
        </div>
      </section>

      {/* Stats meters */}
      <section aria-label="Pet stats" className="card grid gap-3 sm:grid-cols-3">
        {meters.map((m) => (
          <div key={m.label} className="flex flex-col gap-1.5 rounded-2xl bg-bg p-3">
            <div className="flex items-center justify-between text-sm font-semibold text-ink">
              <span>
                <span aria-hidden="true">{m.emoji} </span>
                {m.label}
              </span>
              <span>{m.value}%</span>
            </div>
            <div className="pet-meter-track h-2.5 w-full overflow-hidden rounded-full" aria-hidden="true">
              <div className={`h-full rounded-full ${m.fill}`} style={{ width: `${m.value}%` }} />
            </div>
          </div>
        ))}
      </section>

      {/* Care actions */}
      <section aria-label="Care actions" className="card flex flex-col gap-3">
        <h3 className="text-base font-semibold">Hang out with {pet.name}</h3>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <button
            type="button"
            className="btn-soft w-full !px-3 text-sm"
            disabled={busy}
            onClick={() => void runPetAction('feed_snack', `${pet.name} munched a cozy snack! 🍓`)}
          >
            Feed a snack 🍓
          </button>
          <button
            type="button"
            className="btn-soft w-full !px-3 text-sm"
            disabled={busy}
            onClick={() => void runPetAction('pet', `${pet.name} wags happily! 💗`)}
          >
            Pet / Cuddle 💗
          </button>
          <button
            type="button"
            className="btn-soft w-full !px-3 text-sm"
            disabled={busy}
            onClick={startMiniGame}
          >
            Play a mini-game 🎾
          </button>
          <button
            type="button"
            className="btn-soft w-full !px-3 text-sm"
            disabled={busy}
            onClick={() => void runPetAction('tuck_in', `Tucked ${pet.name} into a cozy blanket 🌙`)}
          >
            Tuck in 🌙
          </button>
        </div>

        {actionError && (
          <p role="alert" className="text-sm font-semibold text-ink">
            {actionError}
          </p>
        )}
      </section>

      {/* Unlocked accessories shelf (no shop!) */}
      <section aria-label="Pet accessories" className="card flex flex-col gap-3">
        <div>
          <h3 className="text-base font-semibold">Accessories</h3>
          <p className="text-xs text-ink-soft">
            Accessories unlock automatically as your streak and pet level grow.
          </p>
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          {ACCESSORIES.map((item) => {
            const unlocked = unlockedSet.has(item.key)
            const equipped = pet.accessories.includes(item.key)
            return (
              <div key={item.key} className="flex flex-col justify-between gap-2 rounded-2xl bg-bg p-3">
                <div>
                  <p className="font-heading text-sm font-semibold text-ink">
                    <span aria-hidden="true">{item.emoji} </span>
                    {item.label}
                  </p>
                  <p className="mt-0.5 text-xs text-ink-soft [overflow-wrap:anywhere]">{item.milestoneText}</p>
                </div>
                {unlocked ? (
                  <button
                    type="button"
                    aria-pressed={equipped}
                    disabled={busy}
                    onClick={() => void handleToggleAccessory(item.key)}
                    className={equipped ? 'btn-primary !min-h-[44px] !px-4 text-xs' : 'btn-soft !min-h-[44px] !px-4 text-xs'}
                  >
                    {equipped ? 'Wearing ✓' : 'Put on'}
                  </button>
                ) : (
                  <span className="inline-flex min-h-[36px] items-center justify-center rounded-full bg-card2 px-3 text-xs font-semibold text-ink-soft">
                    🔒 Unlocks automatically
                  </span>
                )}
              </div>
            )
          })}
        </div>
      </section>

      {/* Play mini-game Sheet */}
      <section className="card flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-heading text-base font-semibold text-ink">A friend for {pet.name}? 🐾</h2>
          <p className="text-xs text-ink-soft">Pick a tiny companion to visit our cozy home.</p>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:inline-grid sm:grid-cols-4" role="group" aria-label="Second pet companion">
          {(
            [
              { id: 'none', label: 'Solo' },
              { id: 'puppy', label: '🐶 Pup' },
              { id: 'cat', label: '🐱 Kitten' },
              { id: 'bunny', label: '🐰 Bunny' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              className="btn-soft !min-h-[40px] !rounded-2xl !px-3.5 text-xs font-semibold"
              onClick={() => {
                void Promise.resolve(supabase.rpc('set_pet_second_species', { p_species: opt.id === 'none' ? null : opt.id }))
                  .then(() => {
                    showToast({ message: opt.id === 'none' ? `${pet.name} has the spotlight!` : `${opt.label} stopped by to visit! 💗` })
                    void refreshCorner()
                  })
                  .catch(() => undefined)
              }}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </section>

      <Sheet open={gameOpen} onClose={() => setGameOpen(false)} title={`Catch the treats with ${pet.name} 🎾`}>
        <div className="flex flex-col items-center gap-4 text-center">
          <div className="flex w-full items-center justify-between rounded-2xl bg-card px-4 py-2 text-sm font-semibold">
            <span>⏱ {gameTimeLeft}s left</span>
            <span>🍓 {caughtCount} caught</span>
          </div>

          <div className="grid w-full grid-cols-3 gap-3">
            {Array.from({ length: GAME_SLOTS }, (_, idx) => {
              const active = idx === treatSlot
              return (
                <button
                  key={idx}
                  type="button"
                  aria-label={active ? 'Catch treat' : 'Empty spot'}
                  onClick={() => active && catchTreat()}
                  className={`flex min-h-[68px] items-center justify-center rounded-2xl text-2xl transition-transform active:scale-95 ${
                    active ? 'bg-butter shadow-soft' : 'bg-card2'
                  }`}
                >
                  {active ? '🍓' : '·'}
                </button>
              )
            })}
          </div>

          <button
            type="button"
            className="btn-primary"
            disabled={busy}
            onClick={() => void finishMiniGame(caughtCountRef.current)}
          >
            Finish &amp; cheer 🎾
          </button>
        </div>
      </Sheet>
    </div>
  )
}
