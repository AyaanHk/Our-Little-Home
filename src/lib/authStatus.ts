export type AuthLoadOutcome = 'ready' | 'no-access' | 'connection-error'

export interface AuthErrorLike {
  code?: string | null
  message?: string | null
}

/** True when the database explicitly told us this signed-in account is not one of the two members. */
export function isNotMemberError(err: AuthErrorLike | null | undefined): boolean {
  if (!err) return false
  if (err.code === 'P0001' || err.code === '42501') return true
  if (typeof err.message === 'string' && /not a member/i.test(err.message)) return true
  return false
}

export interface AuthLoadInput {
  claimedError: AuthErrorLike | null | undefined
  profilesError: AuthErrorLike | null | undefined
  hasProfile: boolean
}

/** Distinguishes a real membership denial from a network/offline failure. */
export function classifyAuthLoad({ claimedError, profilesError, hasProfile }: AuthLoadInput): AuthLoadOutcome {
  if (!claimedError && !profilesError) {
    return hasProfile ? 'ready' : 'no-access'
  }
  if (isNotMemberError(claimedError) || isNotMemberError(profilesError)) {
    return 'no-access'
  }
  return 'connection-error'
}
