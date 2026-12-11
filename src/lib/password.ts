/** Keep in step with the reset-other-password function: 8 to 72 characters. */
export const MIN_PASSWORD = 8
export const MAX_PASSWORD = 72

/** Returns a friendly problem, or null if the new password is fine. */
export function passwordProblem(password: string, confirm?: string, current?: string): string | null {
  if (password.length < MIN_PASSWORD) return `Please use at least ${MIN_PASSWORD} characters.`
  if (password.length > MAX_PASSWORD) return `Please use at most ${MAX_PASSWORD} characters.`
  if (confirm !== undefined && password !== confirm) return "The two new passwords don't match."
  if (current !== undefined && password === current) return 'Your new password is the same as the old one.'
  return null
}
