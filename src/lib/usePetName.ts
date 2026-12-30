import { useAuth } from '../app/AuthProvider'
import { useCornerData } from '../app/CornerData'

/** Single canonical default pet name matching `app_settings.pet_name default 'Biscuit'` in 0001_init.sql (K-04). */
export const DEFAULT_PET_NAME = 'Biscuit'

/** Resolves a pet name string safely with the single fallback constant. */
export function resolvePetName(name?: string | null): string {
  const trimmed = name?.trim()
  return trimmed ? trimmed : DEFAULT_PET_NAME
}

/** Shared hook returning the live pet name across all components (K-04). */
export function usePetName(): string {
  const { settings } = useAuth()
  const { data } = useCornerData()
  return resolvePetName(data?.pet?.name ?? settings?.pet_name)
}
