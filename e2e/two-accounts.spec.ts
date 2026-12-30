/**
 * T-01: Two-account browser E2E test spec (for local Supabase + Playwright).
 *
 * Run locally once Supabase CLI is running:
 *   npx supabase start
 *   npx playwright test e2e/two-accounts.spec.ts
 *
 * Requires env vars:
 *   E2E_BASE_URL (default http://localhost:4173)
 *   E2E_USER_A_EMAIL, E2E_USER_A_PASSWORD
 *   E2E_USER_B_EMAIL, E2E_USER_B_PASSWORD
 */

export const E2E_FLOWS = [
  'Sign in both accounts in separate browser contexts',
  'User A sends a kiss -> User B sees it arrive in real time',
  'Both users hold hands for 20 seconds without dropping',
  'User A writes and sends a letter -> User B opens via wax seal',
  'Both users answer Question of the Day -> reveal happens only after both submit',
  'Both users post and confirm selfies -> Photo Booth strip prompt appears',
] as const
