// Lets one of the two people set a temporary password for the other one, for when someone forgets theirs.
// No email is needed. Only a signed-in person who has a profile can use it, and it can only ever
// change the password of the OTHER profile (never a stranger's).
import { createClient } from 'jsr:@supabase/supabase-js@2'

const MIN_PASSWORD = 8
const MAX_PASSWORD = 72 // the most characters the sign-in system keeps

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Please use POST.' }, 405)

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  const { data: userData, error: userError } = await admin.auth.getUser(token)
  if (userError || !userData?.user) return json({ error: 'Please sign in again.' }, 401)

  const body = await req.json().catch(() => null)
  const password = body?.password
  if (typeof password !== 'string' || password.length < MIN_PASSWORD) {
    return json({ error: `Please use at least ${MIN_PASSWORD} characters.` }, 400)
  }
  if (password.length > MAX_PASSWORD) return json({ error: `Please use at most ${MAX_PASSWORD} characters.` }, 400)

  const { data: profiles, error: profilesError } = await admin.from('profiles').select('id')
  if (profilesError) return json({ error: 'Something went wrong. Please try again.' }, 500)
  const ids = (profiles ?? []).map((p: { id: string }) => p.id)
  const callerId = userData.user.id
  const otherId = ids.includes(callerId) ? ids.find((id: string) => id !== callerId) : undefined
  if (!otherId) return json({ error: 'Only the two people in this corner can do this.' }, 403)

  const { error: updateError } = await admin.auth.admin.updateUserById(otherId, { password })
  if (updateError) return json({ error: "That password wasn't accepted. Try a different one." }, 400)
  return json({ ok: true })
})
