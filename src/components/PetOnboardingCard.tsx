import { useState } from 'react'
import { useAuth } from '../app/AuthProvider'
import { useCornerData } from '../app/CornerData'
import { preferredName } from '../lib/names'
import { getSoftSoundsEnabled, playSoftSound, setSoftSoundsEnabled } from '../lib/sound'
import { DEFAULT_PET_NAME } from '../lib/usePetName'
import { Pup } from './Pup'
import { ArrowRightIcon } from './CuteIcons'
import { Sheet } from './Sheet'

function tourDoneKey(userId: string): string {
  return `olc-pet-tour-done|${userId}`
}

function isTourDone(userId: string): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(tourDoneKey(userId)) === '1'
  } catch {
    return false
  }
}

export function markPetTourDone(userId: string): void {
  if (!userId) return
  try {
    localStorage.setItem(tourDoneKey(userId), '1')
  } catch {
    // ignore storage errors
  }
}

interface TourStep {
  emoji: string
  title: string
  body: (pet: string, partner: string) => string
  tip: string
}

const TOUR_STEPS: readonly TourStep[] = [
  {
    emoji: '☁️',
    title: 'Welcome to your cozy corner',
    body: (pet, partner) =>
      `Woof! I'm ${pet}, keeper of your little home! Every morning you and ${partner} can check in on Today's ribbon — moods, a daily selfie, and one sweet question hidden until you both share.`,
    tip: 'Stars grow me automatically — there is no shop and nothing to buy!',
  },
  {
    emoji: '💌',
    title: 'Send warmth anytime',
    body: (_pet, partner) =>
      `Tap More → Quick actions on your phone to send ${partner} a big hug, a flower, a daily note, or a sealed wax-stamped letter that waits until the exact minute you pick.`,
    tip: 'Voice notes, promises, and live Hold Hands live inside Reach Out.',
  },
  {
    emoji: '🔮',
    title: 'Keep every little memory safe',
    body: (pet) =>
      `Your 24-hour selfies fade like magic after a day, while Timeline milestones, Photo Corkboard Polaroids, Time Capsules, and Year in Review stay tucked safely in Memories while I guard them. — ${pet}`,
    tip: 'Visit Settings → Backup & Export anytime to save a private ZIP copy.',
  },
  {
    emoji: '🎨',
    title: 'Make it feel like home',
    body: (_pet, partner) =>
      `As you and ${partner} keep showing up together, you'll unlock cozy Day & Night themes (plus seasonal palettes!), 10 room treasures, and 4 secret pawprint notes from me.`,
    tip: 'You can replay this tour anytime from Settings → About.',
  },
]

export function PetTourSheet({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) {
  const { profile, other, settings } = useAuth()
  const { data } = useCornerData()
  const [stepIdx, setStepIdx] = useState(0)
  const [soundsOn, setSoundsOn] = useState<boolean>(() => getSoftSoundsEnabled())

  const petName = data?.pet?.name?.trim() || settings?.pet_name?.trim() || DEFAULT_PET_NAME
  const partnerName = preferredName(other, 'your love')
  const step = TOUR_STEPS[stepIdx] ?? TOUR_STEPS[0]
  const isFirst = stepIdx === 0
  const isLast = stepIdx === TOUR_STEPS.length - 1

  function finish() {
    if (profile?.id) markPetTourDone(profile.id)
    setStepIdx(0)
    onClose()
  }

  return (
    <Sheet open={open} onClose={finish} title={`Tour with ${petName} 🐾`}>
      <div className="flex flex-col items-center gap-4 text-center" data-testid="pet-tour-sheet">
        <Pup size={72} accessories={data?.pet?.accessories ?? []} />
        <p className="text-xs font-semibold uppercase tracking-wide text-ink-soft">
          Step {stepIdx + 1} of {TOUR_STEPS.length}
        </p>
        <div className="flex flex-col gap-2">
          <h3 className="font-heading text-xl font-semibold text-ink">
            <span aria-hidden="true">{step.emoji}</span> {step.title}
          </h3>
          <p className="text-sm leading-relaxed text-ink">
            {step.body(petName, partnerName)}
          </p>
          <p className="rounded-2xl bg-card2 px-3.5 py-2.5 text-xs font-medium text-ink-soft">
            {step.tip}
          </p>
        </div>
        <div className="flex justify-center gap-2" aria-hidden="true">
          {TOUR_STEPS.map((_, i) => (
            <span
              key={i}
              className={`h-2.5 w-2.5 rounded-full ${i === stepIdx ? 'bg-primary' : 'bg-line'}`}
            />
          ))}
        </div>
        {isLast && (
          <button
            type="button"
            aria-pressed={soundsOn}
            onClick={() => {
              const next = !soundsOn
              setSoundsOn(next)
              setSoftSoundsEnabled(next)
              if (next) playSoftSound('chime', true)
            }}
            className="btn-soft !min-h-[40px] !px-4 text-xs font-semibold"
          >
            {soundsOn ? 'Soft sounds: On 🔔' : 'Want gentle little sounds? Turn on ✨'}
          </button>
        )}
        <div className="flex w-full flex-wrap items-center justify-center gap-2.5 pt-1">
          {!isFirst && (
            <button
              type="button"
              onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
              className="btn-quiet !min-h-[44px] !px-5 text-sm"
            >
              Back
            </button>
          )}
          {isLast ? (
            <button
              type="button"
              onClick={finish}
              className="btn-primary !min-h-[44px] !px-6 text-sm"
            >
              Let&apos;s explore <span aria-hidden="true">💗</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setStepIdx((i) => Math.min(TOUR_STEPS.length - 1, i + 1))}
              className="btn-primary group !min-h-[44px] !px-6 text-sm"
            >
              <span>Next</span>
              <ArrowRightIcon className="h-4 w-4 shrink-0 opacity-85 transition-transform group-hover:translate-x-0.5" />
            </button>
          )}
        </div>
      </div>
    </Sheet>
  )
}

/**
 * One-time friendly welcome card inside Home's `.home-moment` slot.
 * Never auto-opens a modal dialog on page load — opens PetTourSheet only when tapped.
 */
export function PetOnboardingCard() {
  const { profile, settings } = useAuth()
  const { data } = useCornerData()
  const [open, setOpen] = useState(false)
  const [dismissed, setDismissed] = useState(false)

  if (!profile?.names_chosen) return null
  if (dismissed || isTourDone(profile.id)) return null

  const petName = data?.pet?.name?.trim() || settings?.pet_name?.trim() || 'Junie'

  function skip() {
    if (profile?.id) markPetTourDone(profile.id)
    setDismissed(true)
  }

  return (
    <>
      <section
        aria-label={`Welcome tour with ${petName}`}
        data-testid="pet-onboarding-card"
        className="card flex flex-col gap-3 bg-card2 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <div className="shrink-0">
            <Pup size={52} accessories={data?.pet?.accessories ?? []} />
          </div>
          <div className="min-w-0">
            <p className="font-hand text-2xl leading-snug text-ink">
              Hi! I&apos;m {petName} — want a tiny tour?
            </p>
            <p className="text-sm text-ink-soft">
              Four quick stops around your cozy home together.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="btn-primary !min-h-[44px] !px-5 text-sm"
          >
            Show me around <span aria-hidden="true">🐾</span>
          </button>
          <button
            type="button"
            onClick={skip}
            className="btn-quiet !min-h-[44px] !px-4 text-sm"
            aria-label="Skip pet onboarding tour"
          >
            Skip
          </button>
        </div>
      </section>
      <PetTourSheet
        open={open}
        onClose={() => {
          setOpen(false)
          setDismissed(true)
        }}
      />
    </>
  )
}
