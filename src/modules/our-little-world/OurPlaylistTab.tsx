import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData } from '../../app/CornerData'
import { ModuleHeaderAction } from '../../app/ModuleRoute'
import { useToast } from '../../app/Toast'
import { EmptyState } from '../../components/EmptyState'
import { LoadError } from '../../components/LoadError'
import { Sheet } from '../../components/Sheet'
import { SAVE_PROBLEM } from '../../lib/errors'
import { preferredName } from '../../lib/names'
import { sendPushNotice } from '../../lib/notifications'
import {
  PLAYLIST_VIBES,
  playlistSourceLabel,
  safePlaylistHttpsUrl,
  vibeMetaFor,
  type PlaylistItemRow,
  type PlaylistVibe,
} from '../../lib/playlist'
import { playSoftSound } from '../../lib/sound'
import { supabase } from '../../lib/supabase'
import { formatShortDate } from '../../lib/time'
import { ReactionBar } from '../../components/ReactionBar'
import { fetchReactionsForTargets, type ReactionRow } from '../../lib/reactions'
import { useLoad } from '../../lib/useLoad'
import { softHaptic } from '../../lib/world'

function isMissingTableError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const e = error as { code?: string | null; message?: string | null }
  return e.code === '42P01' || e.code === 'PGRST205' || /relation .* does not exist|could not find the table/i.test(e.message ?? '')
}

/**
 * Shared Playlist Shelf (strict https:// links only, ZERO embeds/iframes).
 * Either partner can add and tidy up songs; creators can edit their own entries.
 */
export function OurPlaylistTab() {
  const { profile, other } = useAuth()
  const { tableTicks } = useCornerData()
  const { show } = useToast()

  const [vibeFilter, setVibeFilter] = useState<'all' | PlaylistVibe>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [composerOpen, setComposerOpen] = useState(false)
  const [reactionsMap, setReactionsMap] = useState<Map<string, ReactionRow[]>>(new Map())
  const [editing, setEditing] = useState<PlaylistItemRow | null>(null)
  const [title, setTitle] = useState('')
  const [artist, setArtist] = useState('')
  const [url, setUrl] = useState('')
  const [vibe, setVibe] = useState<PlaylistVibe>('romantic')
  const [note, setNote] = useState('')
  const [formErr, setFormErr] = useState('')
  const [saving, setSaving] = useState(false)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [missingMigration, setMissingMigration] = useState(false)

  const meId = profile?.id ?? ''
  const tz = profile?.timezone ?? 'UTC'
  const playlistTick = tableTicks.playlist_items ?? 0

  const loader = useCallback(async () => {
    const { data, error } = await supabase
      .from('playlist_items')
      .select('id, created_at, created_by, title, artist, url, vibe, note')
      .order('created_at', { ascending: false })
      .limit(200)
    if (error) {
      if (isMissingTableError(error)) {
        setMissingMigration(true)
        return [] as PlaylistItemRow[]
      }
      throw error
    }
    setMissingMigration(false)
    return (data ?? []) as PlaylistItemRow[]
  }, [])

  const { data: items, loading, failed, reload } = useLoad(loader, `playlist:${playlistTick}`)

  useEffect(() => {
    const ids = (items ?? []).map((i) => i.id)
    if (ids.length === 0) return
    void fetchReactionsForTargets('playlist_items', ids).then((map) => setReactionsMap(map))
  }, [items])

  const handleReactionChange = (targetId: string, updated: ReactionRow | null, userId: string) => {
    setReactionsMap((prev) => {
      const next = new Map(prev)
      const list = (next.get(targetId) ?? []).filter((r) => r.user_id !== userId)
      if (updated) list.push(updated)
      next.set(targetId, list)
      return next
    })
  }

  useEffect(() => {
    if (!composerOpen) return
    setFormErr('')
  }, [composerOpen])

  function openNew() {
    setEditing(null)
    setTitle('')
    setArtist('')
    setUrl('')
    setVibe('romantic')
    setNote('')
    setFormErr('')
    setComposerOpen(true)
  }

  function openEdit(item: PlaylistItemRow) {
    setEditing(item)
    setTitle(item.title)
    setArtist(item.artist ?? '')
    setUrl(item.url)
    setVibe(item.vibe)
    setNote(item.note ?? '')
    setFormErr('')
    setComposerOpen(true)
  }

  async function submitSong(e: FormEvent) {
    e.preventDefault()
    if (!meId || saving) return
    const cleanTitle = title.trim()
    if (!cleanTitle) {
      setFormErr('Please enter a song title.')
      return
    }
    const safeUrl = safePlaylistHttpsUrl(url)
    if (!safeUrl) {
      setFormErr('Please paste a safe https:// link (no http:// or embeds).')
      return
    }
    setSaving(true)
    setFormErr('')
    const payload = {
      title: cleanTitle,
      artist: artist.trim() || null,
      url: safeUrl,
      vibe,
      note: note.trim() || null,
    }
    const res = editing
      ? await supabase.from('playlist_items').update(payload).eq('id', editing.id)
      : await supabase.from('playlist_items').insert({ ...payload, created_by: meId })
    setSaving(false)
    if (res.error) {
      setFormErr(SAVE_PROBLEM)
      return
    }
    softHaptic()
    playSoftSound('chime')
    show({ message: editing ? 'Song updated 🎵' : 'Added to our playlist 🎵' })
    if (!editing) {
      void sendPushNotice({
        type: 'playlist',
        tag: `playlist-${payload.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'song'}`,
        title: `${preferredName(profile, 'Your love')} added a song for us 🎵`,
        body: payload.title,
        url: '/our-little-world/our-playlist',
      })
    }
    setComposerOpen(false)
    setEditing(null)
    await reload()
  }

  async function removeSong(id: string) {
    if (deletingId) return
    setDeletingId(id)
    const { error: delErr } = await supabase.from('playlist_items').delete().eq('id', id)
    setDeletingId(null)
    setConfirmDeleteId(null)
    if (delErr) {
      show({ message: SAVE_PROBLEM })
      return
    }
    show({ message: 'Removed from our playlist.' })
    await reload()
  }

  function addedByName(userId: string): string {
    if (userId === meId) return preferredName(profile, 'You')
    return preferredName(other, 'Your love')
  }

  const allSongs = items ?? []
  const byVibe = vibeFilter === 'all' ? allSongs : allSongs.filter((s) => s.vibe === vibeFilter)
  const qLower = searchQuery.trim().toLowerCase()
  const filtered = qLower
    ? byVibe.filter(
        (s) =>
          s.title.toLowerCase().includes(qLower) ||
          (s.artist ?? '').toLowerCase().includes(qLower) ||
          (s.note ?? '').toLowerCase().includes(qLower),
      )
    : byVibe

  async function nudgePlaySong(song: PlaylistItemRow) {
    if (!other) return
    const { error } = await supabase.from('feelings').insert({
      to_id: other.id,
      type: 'thinking-of-you',
      note: `Play this for me: ${song.title}`,
    })
    if (!error) {
      softHaptic()
      show({ message: `Asked ${preferredName(other, 'your love')} to play "${song.title}" 🎵` })
      void sendPushNotice({
        type: 'playlist',
        title: `${preferredName(profile, 'Your love')} says play this for me 🎵`,
        body: song.title,
        url: '/our-little-world/our-playlist',
      })
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <ModuleHeaderAction>
        <button
          type="button"
          onClick={openNew}
          disabled={missingMigration}
          className="btn-primary !min-h-[44px] !px-4 text-sm"
        >
          <span aria-hidden="true">+</span> Add a song <span aria-hidden="true">🎵</span>
        </button>
      </ModuleHeaderAction>
      {allSongs.length > 0 && (
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search songs, artists, or notes…"
          aria-label="Search playlist"
          className="field min-h-[40px] max-w-sm text-sm"
        />
      )}

      {missingMigration && (
        <div role="status" className="card bg-card2 text-sm text-ink-soft">
          <p>This part of our home is still being built 🧱</p>
          <details className="mt-2 text-xs">
            <summary className="cursor-pointer font-semibold text-ink">Details</summary>
            <p className="mt-1">
              Ask whoever set up Our Little Home to apply migration <code>0037_v091_cozy_extras.sql</code>.
            </p>
          </details>
        </div>
      )}

      {!missingMigration && (
        <div className="scroll-fade-strip scroll-fade-strip-sm-none flex gap-2 overflow-x-auto pb-1 sm:flex-wrap" role="group" aria-label="Filter songs by vibe">
          <button
            type="button"
            onClick={() => setVibeFilter('all')}
            aria-pressed={vibeFilter === 'all'}
            className={`filter-chip shrink-0 ${vibeFilter === 'all' ? 'filter-chip-active' : ''}`}
          >
            All ({allSongs.length})
          </button>
          {PLAYLIST_VIBES.map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => setVibeFilter(v.id)}
              aria-pressed={vibeFilter === v.id}
              className={`filter-chip shrink-0 ${vibeFilter === v.id ? 'filter-chip-active' : ''}`}
            >
              <span aria-hidden="true">{v.emoji}</span> {v.label}
            </button>
          ))}
        </div>
      )}

      {failed && <LoadError onRetry={() => void reload()} compact={Boolean(items)} />}

      {!failed && loading && !items && (
        <div aria-hidden="true" className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="h-32 animate-pulse rounded-card bg-card" />
          <div className="h-32 animate-pulse rounded-card bg-card" />
        </div>
      )}

      {!failed && !missingMigration && items && filtered.length === 0 && (
        <EmptyState title={vibeFilter === 'all' ? 'Our playlist shelf is waiting 🎵' : 'No songs with this vibe yet'}>
          {vibeFilter === 'all'
            ? 'Drop a safe Spotify, Apple Music, or YouTube https:// link for songs that remind you of each other.'
            : 'Pick another vibe chip or add a new song right here.'}
        </EmptyState>
      )}

      {!failed && filtered.length > 0 && (
        <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {filtered.map((item) => {
            const safeUrl = safePlaylistHttpsUrl(item.url)
            const source = playlistSourceLabel(item.url)
            const vMeta = vibeMetaFor(item.vibe)
            const canEdit = item.created_by === meId
            const confirming = confirmDeleteId === item.id
            return (
              <li key={item.id} className="card flex flex-col justify-between gap-3">
                <div className="flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-ink-soft">
                    <span className="rounded-full bg-card2 px-2.5 py-1 text-ink">
                      <span aria-hidden="true">{source.emoji}</span> {source.label}
                    </span>
                    <span className="rounded-full bg-bg px-2.5 py-1 text-ink-soft">
                      <span aria-hidden="true">{vMeta.emoji}</span> {vMeta.label}
                    </span>
                  </div>
                  <h2 className="font-heading text-lg font-semibold leading-snug text-ink [overflow-wrap:break-word]">
                    {item.title}
                  </h2>
                  {item.artist && (
                    <p className="text-sm font-medium text-ink-soft">{item.artist}</p>
                  )}
                  {item.note && (
                    <p className="rounded-2xl bg-bg px-3 py-2 font-hand text-[22px] leading-snug text-ink">
                      &ldquo;{item.note}&rdquo;
                    </p>
                  )}
                  <p className="text-xs text-ink-soft">
                    Added by {addedByName(item.created_by)} · {formatShortDate(item.created_at, tz)}
                  </p>
                  <ReactionBar
                    targetTable="playlist_items"
                    targetId={item.id}
                    reactions={reactionsMap.get(item.id) ?? []}
                    onChange={handleReactionChange}
                    compact
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {safeUrl && (
                    <a
                      href={safeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-primary !min-h-[44px] !px-4 text-sm"
                    >
                      Open link <span aria-hidden="true">↗</span>
                    </a>
                  )}
                  {other && (
                    <button
                      type="button"
                      onClick={() => void nudgePlaySong(item)}
                      className="btn-soft !min-h-[44px] !px-3 text-xs font-semibold"
                    >
                      Play this for me 🎵
                    </button>
                  )}
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => openEdit(item)}
                      className="btn-quiet !min-h-[44px] !px-4 text-sm"
                    >
                      Edit
                    </button>
                  )}
                  {confirming ? (
                    <>
                      <button
                        type="button"
                        disabled={deletingId === item.id}
                        onClick={() => void removeSong(item.id)}
                        className="btn-soft !min-h-[44px] !px-4 text-sm"
                      >
                        {deletingId === item.id ? 'Removing…' : 'Confirm remove'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="btn-quiet !min-h-[44px] !px-3.5 text-sm"
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(item.id)}
                      className="btn-quiet !min-h-[44px] !px-4 text-sm"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}

      <Sheet
        open={composerOpen}
        onClose={() => setComposerOpen(false)}
        title={editing ? 'Edit song' : 'Add a song to our playlist 🎵'}
      >
        <form onSubmit={(e) => void submitSong(e)} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Song title
            <input
              type="text"
              className="field"
              maxLength={120}
              required
              placeholder="e.g. Golden Hour"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Artist <span className="font-normal text-ink-soft">(optional)</span>
            <input
              type="text"
              className="field"
              maxLength={100}
              placeholder="e.g. JVKE"
              value={artist}
              onChange={(e) => setArtist(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Safe https:// link
            <input
              type="url"
              className="field"
              maxLength={500}
              required
              placeholder="https://open.spotify.com/track/..."
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
          </label>
          <fieldset className="flex flex-col gap-1.5">
            <legend className="text-sm font-semibold">Vibe</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {PLAYLIST_VIBES.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  aria-pressed={vibe === v.id}
                  onClick={() => setVibe(v.id)}
                  className={`filter-chip !min-h-[42px] justify-start !rounded-2xl !px-3 text-left text-xs ${vibe === v.id ? 'filter-chip-active' : ''}`}
                >
                  <span aria-hidden="true">{v.emoji}</span>
                  <span className="truncate">{v.label}</span>
                </button>
              ))}
            </div>
          </fieldset>
          <label className="flex flex-col gap-1 text-sm font-semibold">
            Why it makes you think of us <span className="font-normal text-ink-soft">(optional)</span>
            <textarea
              className="field min-h-[84px]"
              maxLength={240}
              placeholder="Every time this chorus plays, I want to hold your hand…"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <p className="text-xs text-ink-soft">
            Links open safely in a new tab — no embedded players or third-party trackers.
          </p>
          {formErr && (
            <p role="alert" className="text-sm font-semibold text-primary">
              {formErr}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setComposerOpen(false)}
              className="btn-quiet !min-h-[44px] !px-4 text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="btn-primary !min-h-[44px] !px-6 text-sm"
            >
              {saving ? 'Saving…' : editing ? 'Save changes' : 'Add song 🎵'}
            </button>
          </div>
        </form>
      </Sheet>
    </div>
  )
}
