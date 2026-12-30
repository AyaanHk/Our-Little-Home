import { useMemo, useState, type FormEvent } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData, useRealtimeTables } from '../../app/CornerData'
import { ModuleHeaderAction } from '../../app/ModuleRoute'
import { useToast } from '../../app/Toast'
import { EmptyState } from '../../components/EmptyState'
import { LoadError } from '../../components/LoadError'
import { Sheet } from '../../components/Sheet'
import { GOAL_PLANTS, computeGoalStage, type GoalPlantType, type GoalRow } from '../../lib/adventures'
import { SAVE_PROBLEM } from '../../lib/errors'
import { makeUuid } from '../../lib/id'
import { preferredName } from '../../lib/names'
import { sendPushNotice } from '../../lib/notifications'
import { enqueueOfflineAction, isLikelyOfflineError } from '../../lib/offlineQueue'
import { PATHS } from '../../lib/paths'
import { supabase } from '../../lib/supabase'
import { formatShortDate } from '../../lib/time'
import { useLoad } from '../../lib/useLoad'
import { softHaptic } from '../../lib/world'

const GOAL_COLUMNS =
  'id, created_at, created_by, title, target, progress, plant_type, stage, completed_at, auto_water, target_date, steps, last_watered_a, last_watered_b'

function PlantIllustration({ type, stage }: { type: GoalPlantType | null; stage: number }) {
  const petalColor: Record<GoalPlantType, string> = {
    sprout: 'var(--mint)',
    tulip: 'var(--rose)',
    sunflower: 'var(--butter)',
    sakura: 'var(--blush)',
    lavender: 'var(--lavender)',
    cactus: 'var(--mint)',
  }
  // Subtle flower-tinted pot & rim blends using theme tokens.
  const potColors: Record<GoalPlantType, { body: string; rim: string }> = {
    sprout: {
      body: 'color-mix(in srgb, var(--mint) 26%, var(--peach))',
      rim: 'color-mix(in srgb, var(--mint) 34%, var(--wood))',
    },
    tulip: {
      body: 'color-mix(in srgb, var(--rose) 28%, var(--peach))',
      rim: 'color-mix(in srgb, var(--rose) 52%, var(--peach))',
    },
    sunflower: {
      body: 'color-mix(in srgb, var(--butter) 36%, var(--peach))',
      rim: 'color-mix(in srgb, var(--butter) 42%, var(--wood))',
    },
    sakura: {
      body: 'color-mix(in srgb, var(--blush) 42%, var(--peach))',
      rim: 'color-mix(in srgb, var(--rose) 48%, var(--blush))',
    },
    lavender: {
      body: 'color-mix(in srgb, var(--lavender) 38%, var(--peach))',
      rim: 'color-mix(in srgb, var(--periwinkle) 36%, var(--lavender))',
    },
    cactus: {
      body: 'color-mix(in srgb, var(--sky) 24%, var(--peach))',
      rim: 'color-mix(in srgb, var(--mint) 30%, var(--peach))',
    },
  }
  const key: GoalPlantType = type ?? 'sprout'
  const color = petalColor[key] ?? 'var(--mint)'
  const pot = potColors[key] ?? potColors.sprout
  const s = Math.max(0, Math.min(4, stage))

  return (
    <svg viewBox="0 0 100 100" width="84" height="84" aria-hidden="true" className="mx-auto">
      {/* Pot */}
      <path d="M28 68 H72 L66 92 H34 Z" fill={pot.body} stroke="var(--ink)" strokeWidth="2.5" strokeLinejoin="round" />
      <rect x="24" y="62" width="52" height="9" rx="4" fill={pot.rim} stroke="var(--ink)" strokeWidth="2.5" />

      {/* Stage 0: tiny seed mound */}
      {s === 0 && (
        <ellipse cx="50" cy="61" rx="8" ry="4" fill="var(--ink-soft)" />
      )}

      {/* Stage 1+: stem */}
      {s >= 1 && (
        <path
          d={s === 1 ? 'M50 62 V50' : s === 2 ? 'M50 62 V40' : 'M50 62 V28'}
          stroke="var(--ink)"
          strokeWidth="3.5"
          strokeLinecap="round"
        />
      )}

      {/* Stage 1+: small leaves */}
      {s >= 1 && (
        <>
          <ellipse cx="42" cy="52" rx="7" ry="4" transform="rotate(-24 42 52)" fill="var(--mint)" stroke="var(--ink)" strokeWidth="2" />
          <ellipse cx="58" cy="52" rx="7" ry="4" transform="rotate(24 58 52)" fill="var(--mint)" stroke="var(--ink)" strokeWidth="2" />
        </>
      )}

      {/* Stage 2+: upper leaves */}
      {s >= 2 && (
        <>
          <ellipse cx="40" cy="40" rx="8" ry="4.5" transform="rotate(-20 40 40)" fill="var(--mint)" stroke="var(--ink)" strokeWidth="2" />
          <ellipse cx="60" cy="40" rx="8" ry="4.5" transform="rotate(20 60 40)" fill="var(--mint)" stroke="var(--ink)" strokeWidth="2" />
        </>
      )}

      {/* Stage 3: bud */}
      {s === 3 && (
        <circle cx="50" cy="27" r="8" fill={color} stroke="var(--ink)" strokeWidth="2.2" />
      )}

      {/* Stage 4: full bloom */}
      {s === 4 && (
        <g transform="translate(50 26)">
          {[0, 72, 144, 216, 288].map((deg) => (
            <ellipse
              key={deg}
              cx="0"
              cy="-10"
              rx="6.5"
              ry="9"
              transform={`rotate(${deg})`}
              fill={color}
              stroke="var(--ink)"
              strokeWidth="2"
            />
          ))}
          <circle cx="0" cy="0" r="6" fill="var(--butter)" stroke="var(--ink)" strokeWidth="2" />
        </g>
      )}
    </svg>
  )
}

export function GoalsGardenTab() {
  const { profile } = useAuth()
  const { refresh } = useCornerData()
  const { show } = useToast()

  const meId = profile?.id ?? ''
  const myName = preferredName(profile, 'You')

  const [wateringId, setWateringId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [justBloomedId, setJustBloomedId] = useState<string | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [plantType, setPlantType] = useState<GoalPlantType>('tulip')
  const [target, setTarget] = useState('10')
  const [autoWater, setAutoWater] = useState(false)
  const [targetDate, setTargetDate] = useState('')
  const [editingGoal, setEditingGoal] = useState<GoalRow | null>(null)
  const [editTitle, setEditTitle] = useState('')
  const [editTargetDate, setEditTargetDate] = useState('')
  const [editAutoWater, setEditAutoWater] = useState(false)
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)

  const loaded = useLoad<GoalRow[]>(
    async () => {
      if (!meId) return []
      const { data, error } = await supabase
        .from('goals')
        .select(GOAL_COLUMNS)
        .order('created_at', { ascending: false })
      if (error) throw error
      return (data ?? []) as GoalRow[]
    },
    `adventures-goals|${meId}`,
  )

  useRealtimeTables(['goals'], () => {
    void loaded.reload()
  })

  const goals = useMemo(() => loaded.data ?? [], [loaded.data])
  const activeGoals = useMemo(() => goals.filter((g) => !g.completed_at), [goals])
  const bloomedGoals = useMemo(() => goals.filter((g) => Boolean(g.completed_at)), [goals])

  if (!profile) return null
  if (loaded.failed && !loaded.data) return <LoadError onRetry={() => void loaded.reload()} />

  async function waterGoal(goal: GoalRow) {
    if (wateringId) return
    const requestId = makeUuid()
    const queueWater = () => {
      enqueueOfflineAction(meId, { kind: 'goal_water', goalId: goal.id }, { clientId: requestId })
      softHaptic()
      show({ message: `Saved offline — will water "${goal.title}" when you're back 🌱` })
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      queueWater()
      return
    }
    setWateringId(goal.id)
    try {
      const { data, error } = await supabase.rpc('water_goal', {
        p_goal_id: goal.id,
        p_request_id: requestId,
      })
      if (error) throw error
      const updated = data as GoalRow | null
      softHaptic()
      const justBloomed = !goal.completed_at && Boolean(updated?.completed_at)
      if (justBloomed) {
        setJustBloomedId(goal.id)
        window.setTimeout(() => {
          setJustBloomedId((cur) => (cur === goal.id ? null : cur))
        }, 1600)
      }
      show({
        message: justBloomed ? `🌸 "${goal.title}" bloomed into a flower!` : `Watered "${goal.title}" 🌱`,
        actionLabel: 'Undo',
        durationMs: 10_000,
        onAction: () => {
          void supabase
            .rpc('unwater_goal', { p_goal_id: goal.id })
            .then(() => Promise.all([loaded.reload(), refresh()]))
        },
      })
      if (justBloomed) {
        void sendPushNotice({
          type: 'goalsGarden',
          title: `🌸 Goal bloomed: ${goal.title}`,
          body: `${myName} gave the final water drop!`,
          url: PATHS.goalsGarden,
          tag: `goal-${goal.id}`,
        })
      }
      await Promise.all([loaded.reload(), refresh()])
    } catch (err) {
      if (isLikelyOfflineError(err)) {
        queueWater()
        return
      }
      const msg = (err as { message?: string } | null)?.message ?? ''
      show({ message: /hour/i.test(msg) ? 'This plant just had a drink — try again in an hour 🌱' : SAVE_PROBLEM })
    } finally {
      setWateringId(null)
    }
  }

  async function addGoal(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    const trimmed = title.trim()
    const numTarget = Math.floor(Number(target))
    if (!trimmed || trimmed.length > 80) {
      setFormError('Give your goal a short name (1–80 characters).')
      return
    }
    if (!Number.isFinite(numTarget) || numTarget < 1 || numTarget > 100) {
      setFormError('Choose a target between 1 and 100.')
      return
    }
    setBusy(true)
    setFormError('')
    try {
      const { error } = await supabase.from('goals').insert({
        title: trimmed,
        plant_type: plantType,
        target: numTarget,
        progress: 0,
        auto_water: autoWater,
        target_date: targetDate || null,
      })
      if (error) throw error
      setTitle('')
      setTarget('10')
      setAutoWater(false)
      setTargetDate('')
      setSheetOpen(false)
      softHaptic()
      show({ message: 'Planted a new seed! 🌱' })
      await Promise.all([loaded.reload(), refresh()])
    } catch {
      setFormError(SAVE_PROBLEM)
    } finally {
      setBusy(false)
    }
  }

  async function saveEditGoal(e: FormEvent) {
    e.preventDefault()
    if (!editingGoal || busy) return
    setBusy(true)
    const { error } = await supabase
      .from('goals')
      .update({
        title: editTitle.trim().slice(0, 80) || editingGoal.title,
        target_date: editTargetDate || null,
        auto_water: editAutoWater,
      })
      .eq('id', editingGoal.id)
    setBusy(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    setEditingGoal(null)
    show({ message: 'Goal updated 🌱' })
    await loaded.reload()
  }

  async function deleteGoal(goal: GoalRow) {
    if (goal.created_by !== meId || goal.completed_at) return
    setConfirmDeleteId(null)
    try {
      const { data, error } = await supabase.from('goals').delete().eq('id', goal.id).select('id')
      if (error) throw error
      if (data && data.length > 0) {
        show({ message: 'Plant removed.' })
        await Promise.all([loaded.reload(), refresh()])
      }
    } catch (err) {
      const msg = (err as { message?: string } | null)?.message ?? ''
      show({
        message: /bloomed/i.test(msg)
          ? 'Bloomed flowers stay in the garden forever 🌸'
          : SAVE_PROBLEM,
      })
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <ModuleHeaderAction>
        <button
          type="button"
          className="btn-primary !min-h-[44px] !px-4 text-sm"
          onClick={() => {
            setFormError('')
            setSheetOpen(true)
          }}
        >
          + Plant goal
        </button>
      </ModuleHeaderAction>
      <p className="px-1 text-sm text-ink-soft">
        Our garden grows when we show up for each other 🌱 — or tap Water whenever you make progress!
      </p>

      {/* Active plants */}
      {activeGoals.length === 0 ? (
        <EmptyState title="No growing plants right now">
          Plant a shared goal and watch it bloom across 5 gentle stages!
        </EmptyState>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {activeGoals.map((goal) => {
            const stage = computeGoalStage(goal.progress, goal.target)
            const pct = Math.min(100, Math.round((goal.progress / Math.max(1, goal.target)) * 100))
            const plantMeta = GOAL_PLANTS.find((p) => p.id === goal.plant_type)
            return (
              <article key={goal.id} className="goal-pot-card card flex flex-col gap-3 text-center">
                <PlantIllustration type={goal.plant_type} stage={stage} />
                <div>
                  <span className="text-xs font-semibold text-ink-soft">
                    {plantMeta?.emoji ?? '🌱'} Stage {stage}/4
                  </span>
                  <h3 className="mt-0.5 text-lg font-semibold text-ink">{goal.title}</h3>
                </div>
                <div className="flex flex-col gap-1">
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-card2">
                    <div
                      className="h-full rounded-full bg-primary transition-all duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <p className="text-xs font-semibold text-ink-soft">
                    {goal.progress} / {goal.target} steps
                  </p>
                </div>
                <div className="mt-auto flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    disabled={wateringId === goal.id}
                    className="btn-primary !px-4 text-sm"
                    onClick={() => void waterGoal(goal)}
                  >
                    {wateringId === goal.id ? 'Watering…' : 'Water 🌱'}
                  </button>
                  <button
                    type="button"
                    className="btn-soft !min-h-[44px] !px-3 text-xs"
                    onClick={() => {
                      setEditingGoal(goal)
                      setEditTitle(goal.title)
                      setEditTargetDate(goal.target_date ?? '')
                      setEditAutoWater(Boolean(goal.auto_water))
                    }}
                  >
                    Edit
                  </button>
                  {goal.created_by === meId &&
                    (confirmDeleteId === goal.id ? (
                      <div className="flex flex-wrap items-center justify-center gap-1.5" role="group" aria-label={`Confirm delete ${goal.title}`}>
                        <button
                          type="button"
                          className="btn-primary !min-h-[44px] !px-3 text-xs"
                          onClick={() => void deleteGoal(goal)}
                        >
                          Yes, delete
                        </button>
                        <button
                          type="button"
                          className="btn-soft !min-h-[44px] !px-3 text-xs"
                          onClick={() => setConfirmDeleteId(null)}
                        >
                          Keep
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="btn-soft !min-h-[44px] !px-3 text-xs"
                        aria-label={`Delete ${goal.title}`}
                        onClick={() => setConfirmDeleteId(goal.id)}
                      >
                        Delete
                      </button>
                    ))}
                </div>
              </article>
            )
          })}
        </div>
      )}

      {/* Permanent bloomed flower shelf */}
      {bloomedGoals.length > 0 && (
        <section className="goal-bloom-shelf flex flex-col gap-3 rounded-card p-5" aria-label="Bloomed flower shelf">
          <h3 className="font-heading text-lg font-semibold">Bloomed shelf ({bloomedGoals.length})</h3>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {bloomedGoals.map((goal) => {
              const plantMeta = GOAL_PLANTS.find((p) => p.id === goal.plant_type)
              return (
                <article key={goal.id} className="relative flex flex-col items-center gap-2 overflow-hidden rounded-2xl bg-bg p-4 text-center">
                  {justBloomedId === goal.id && (
                    <span aria-hidden="true" className="goal-bloom-petals pointer-events-none">
                      <span>🌸</span>
                      <span>✨</span>
                      <span>🌷</span>
                      <span>🌼</span>
                      <span>✨</span>
                      <span>🌸</span>
                    </span>
                  )}
                  <PlantIllustration type={goal.plant_type} stage={4} />
                  <span className="rounded-full bg-card2 px-2.5 py-0.5 text-xs font-semibold text-ink-soft">
                    {plantMeta?.emoji ?? '🌱'} {plantMeta?.label ?? 'Sprout'}
                  </span>
                  <p className="font-semibold text-ink">{goal.title}</p>
                  {goal.completed_at && (
                    <p className="font-hand text-base text-ink-soft">
                      Bloomed together on {formatShortDate(goal.completed_at, profile.timezone)} 🌸
                    </p>
                  )}
                </article>
              )
            })}
          </div>
        </section>
      )}

      <Sheet open={sheetOpen} onClose={() => setSheetOpen(false)} title="Plant a new goal" autoFocusField={false}>
        <form data-typing-box="true" className="flex flex-col gap-3" onSubmit={(e) => void addGoal(e)}>
          <div className="flex flex-col gap-1">
            <label htmlFor="goal-new-title" className="text-sm font-semibold text-ink">
              Goal name
            </label>
            <input
              id="goal-new-title"
              type="text"
              maxLength={80}
              className="field"
              placeholder="Take 10 sunset walks…"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor="goal-new-target" className="text-sm font-semibold text-ink">
              Target steps (1–100)
            </label>
            <input
              id="goal-new-target"
              type="number"
              min={1}
              max={100}
              className="field"
              placeholder="10"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
            />
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-sm font-semibold text-ink">Choose a plant</span>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {GOAL_PLANTS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={plantType === p.id}
                  className={`flex min-h-[56px] flex-col items-center justify-center gap-0.5 rounded-2xl border-2 px-2 py-2 text-xs font-semibold transition-transform active:scale-95 ${
                    plantType === p.id
                      ? 'border-primary bg-card2 text-ink shadow-soft'
                      : 'border-line bg-bg text-ink'
                  }`}
                  onClick={() => setPlantType(p.id)}
                >
                  <span aria-hidden="true" className="text-xl leading-none">{p.emoji}</span>
                  <span>{p.label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <span className="text-sm font-semibold text-ink">How should it grow?</span>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                aria-pressed={autoWater}
                onClick={() => setAutoWater(true)}
                className={autoWater ? 'btn-primary !px-3 text-xs' : 'btn-soft !px-3 text-xs'}
              >
                Grows when we show up for each other
              </button>
              <button
                type="button"
                aria-pressed={!autoWater}
                onClick={() => setAutoWater(false)}
                className={!autoWater ? 'btn-primary !px-3 text-xs' : 'btn-soft !px-3 text-xs'}
              >
                Grows when we do it
              </button>
            </div>
          </div>

          <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
            Target date (optional)
            <input type="date" className="field cozy-date-field" value={targetDate} onChange={(e) => setTargetDate(e.target.value)} />
          </label>

          {formError && (
            <p role="alert" className="text-sm font-semibold text-primary">
              {formError}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className="btn-soft" onClick={() => setSheetOpen(false)}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className="btn-primary">
              {busy ? 'Planting…' : 'Plant seed 🌱'}
            </button>
          </div>
        </form>
      </Sheet>

      <Sheet open={Boolean(editingGoal)} onClose={() => setEditingGoal(null)} title="Edit goal">
        <form className="flex flex-col gap-3" onSubmit={(e) => void saveEditGoal(e)}>
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
            Goal name
            <input className="field" maxLength={80} required value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink">
            Target date (optional)
            <input type="date" className="field cozy-date-field" value={editTargetDate} onChange={(e) => setEditTargetDate(e.target.value)} />
          </label>
          <label className="flex min-h-[40px] items-center gap-2 text-sm font-semibold text-ink">
            <input type="checkbox" checked={editAutoWater} onChange={(e) => setEditAutoWater(e.target.checked)} className="h-4 w-4 accent-[var(--primary)]" />
            Grows when we both show up
          </label>
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className="btn-primary">Save</button>
            <button type="button" className="btn-soft" onClick={() => setEditingGoal(null)}>Cancel</button>
          </div>
        </form>
      </Sheet>
    </div>
  )
}
