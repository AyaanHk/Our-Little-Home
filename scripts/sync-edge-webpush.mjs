/* global process, console */
/**
 * K-05: Syncs notification default maps (DEFAULT_ITEM_BY_TYPE, DEFAULT_PUSH_BY_TYPE)
 * from supabase/functions/_shared/webpush.ts into send-push/index.ts so dashboard-pasted
 * single-file Edge Functions always stay in exact parity with the shared source.
 *
 * Usage: node scripts/sync-edge-webpush.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = process.cwd()
const sharedPath = resolve(root, 'supabase/functions/_shared/webpush.ts')
const sendPushPath = resolve(root, 'supabase/functions/send-push/index.ts')

const shared = readFileSync(sharedPath, 'utf8')
let sendPush = readFileSync(sendPushPath, 'utf8')

function extractConstBlock(src, name) {
  const re = new RegExp(`(?:export\\s+)?const\\s+${name}[^=]*=\\s*\\{[\\s\\S]*?\\n\\}`)
  const m = src.match(re)
  if (!m) throw new Error(`Could not find ${name}`)
  return m[0].replace(/^export\s+/, '')
}

for (const name of ['DEFAULT_ITEM_BY_TYPE', 'DEFAULT_PUSH_BY_TYPE']) {
  const canonical = extractConstBlock(shared, name)
  const re = new RegExp(`const\\s+${name}[^=]*=\\s*\\{[\\s\\S]*?\\n\\}`)
  if (!re.test(sendPush)) throw new Error(`Could not find ${name} in send-push/index.ts`)
  sendPush = sendPush.replace(re, canonical)
}

writeFileSync(sendPushPath, sendPush, 'utf8')
console.log('Synced DEFAULT_ITEM_BY_TYPE and DEFAULT_PUSH_BY_TYPE from _shared/webpush.ts -> send-push/index.ts')
