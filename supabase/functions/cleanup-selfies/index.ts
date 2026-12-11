// Deletes selfie photos that are older than 24 hours.
// - Removes the file from storage.
// - Keeps the database row (day, status, reaction) so streaks, stars and the pet keep working,
//   but clears the photo path. A selfie nobody confirmed in time becomes "retry" (try again).
// It runs every hour from the database scheduler (see supabase/cron.sql).
import { createClient } from 'jsr:@supabase/supabase-js@2'

const BATCH = 200

Deno.serve(async (req) => {
  const secret = Deno.env.get('CLEANUP_SECRET')
  if (!secret || req.headers.get('x-cleanup-secret') !== secret) {
    return new Response('Not allowed', { status: 401 })
  }

  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

  const { data: rows, error } = await supabase
    .from('selfies')
    .select('id, storage_path, status')
    .not('storage_path', 'is', null)
    .lte('image_expires_at', new Date().toISOString())
    .limit(BATCH)
  if (error) return new Response(`Lookup failed: ${error.message}`, { status: 500 })
  if (!rows || rows.length === 0) return Response.json({ deleted: 0 })

  // Files first. If this fails we touch nothing, so the next hourly run simply tries again.
  const { error: removeError } = await supabase.storage.from('selfies').remove(rows.map((r) => r.storage_path as string))
  if (removeError) return new Response(`Could not remove files: ${removeError.message}`, { status: 500 })

  const now = new Date().toISOString()
  const pending = rows.filter((r) => r.status === 'pending').map((r) => r.id)
  const rest = rows.filter((r) => r.status !== 'pending').map((r) => r.id)

  if (pending.length) {
    const { error: e } = await supabase.from('selfies').update({ storage_path: null, image_deleted_at: now, status: 'retry' }).in('id', pending)
    if (e) return new Response(`Update failed: ${e.message}`, { status: 500 })
  }
  if (rest.length) {
    const { error: e } = await supabase.from('selfies').update({ storage_path: null, image_deleted_at: now }).in('id', rest)
    if (e) return new Response(`Update failed: ${e.message}`, { status: 500 })
  }
  return Response.json({ deleted: rows.length })
})
