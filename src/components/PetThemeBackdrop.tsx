import { useCornerData } from '../app/CornerData'
import { useTheme } from '../app/ThemeProvider'
import { effectivePetStats } from '../lib/world'
import { Pup } from './Pup'

function PawIcon({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" width="28" height="28" className={className} aria-hidden="true">
      <circle cx="11" cy="16" r="4.2" fill="currentColor" />
      <circle cx="19.5" cy="11" r="4.5" fill="currentColor" />
      <circle cx="29" cy="15" r="4.2" fill="currentColor" />
      <circle cx="32" cy="23.5" r="3.6" fill="currentColor" />
      <path d="M13 28c0-5 4.2-8.5 8.5-8.5s8.5 3.5 8.5 8.5c0 4.2-3.2 6.5-8.5 6.5S13 32.2 13 28z" fill="currentColor" />
    </svg>
  )
}

/**
 * Decorative pet-inspired background rendered only when the `pet_paws` theme is active.
 * Always aria-hidden and pointer-events-none so it never blocks taps or screen readers.
 */
export function PetThemeBackdrop() {
  const { effectiveAccent, accent } = useTheme()
  const { data: corner } = useCornerData()

  if ((effectiveAccent ?? accent) !== 'pet_paws') return null

  const pet = corner?.pet ?? null
  const accessories = Array.isArray(pet?.accessories) ? pet.accessories : []
  const sleepy = pet
    ? effectivePetStats({
        fullness: pet.fullness,
        happiness: pet.happiness,
        sleepiness: pet.sleepiness,
        last_fed_at: pet.last_fed_at,
        last_pet_at: pet.last_pet_at ?? null,
        last_played_at: pet.last_played_at ?? null,
      }).mood === 'sleepy'
    : false

  return (
    <div
      aria-hidden="true"
      data-pet-theme-backdrop="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
    >
      <PawIcon className="absolute left-4 top-24 -rotate-12 text-line opacity-25" />
      <span className="absolute right-6 top-28 rotate-12 text-lg opacity-25">🐾</span>
      <span className="absolute left-6 bottom-28 -rotate-6 text-sm opacity-25 md:bottom-12 md:left-8">💗</span>
      <PawIcon className="hidden md:block absolute right-10 top-52 rotate-12 text-line opacity-20" />

      <div className="pet-backdrop-pup absolute bottom-20 left-2 w-16 opacity-20 md:bottom-4 md:left-auto md:right-5 md:w-24 md:opacity-25 xl:opacity-45">
        <Pup size={96} sleepy={sleepy} accessories={accessories} className="h-auto w-full" />
      </div>
    </div>
  )
}
