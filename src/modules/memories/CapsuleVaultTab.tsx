import { useEffect, useState } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData, useRealtimeTables } from '../../app/CornerData'
import { useToast } from '../../app/Toast'
import { EmptyState } from '../../components/EmptyState'
import { LoadError } from '../../components/LoadError'
import { SAVE_PROBLEM } from '../../lib/errors'
import {
  isCapsuleOpenedBy,
  type CapsuleRecipient,
  type CapsuleRow,
  type UpcomingCapsuleRow,
} from '../../lib/memories'
import { preferredName } from '../../lib/names'
import { dismissLocalNotification, sendPushNotice } from '../../lib/notifications'
import { PATHS } from '../../lib/paths'
import { playSoftSound } from '../../lib/sound'
import { supabase } from '../../lib/supabase'
import { useLoad } from '../../lib/useLoad'
import { softHaptic } from '../../lib/world'
import { ArchiveCapsulesSection, LockedCapsulesSection, ReadyCapsulesSection } from './CapsuleCards'
import { CapsuleComposer } from './CapsuleComposer'
import { CapsuleRevealModal } from './CapsuleRevealModal'

const CAPSULE_COLUMNS =
  'id, created_at, author_id, to, title, body, photo_path, voice_path, unlock_at, opened_at, opened_a_at, opened_b_at'
const LEGACY_CAPSULE_COLUMNS =
  'id, created_at, author_id, to, title, body, photo_path, voice_path, unlock_at, opened_at'
const ARCHIVE_PAGE_SIZE = 20

interface VaultData {
  capsules: CapsuleRow[]
  upcoming: UpcomingCapsuleRow[]
}

export function CapsuleVaultTab() {
  const { profile, other, settings } = useAuth()
  const { refresh, otherOnline } = useCornerData()
  const { show } = useToast()

  const meId = profile?.id ?? ''
  const myRole: 'a' | 'b' = profile?.role ?? 'a'
  const timeZone = profile?.timezone ?? 'UTC'

  const [composeOpen, setComposeOpen] = useState(false)
  const [editingCapsule, setEditingCapsule] = useState<CapsuleRow | null>(null)
  const [viewingCapsule, setViewingCapsule] = useState<CapsuleRow | null>(null)
  const [viewingJustUnsealed, setViewingJustUnsealed] = useState(false)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [audioUrls, setAudioUrls] = useState<Record<string, string>>({})
  const [audioLoadingId, setAudioLoadingId] = useState<string | null>(null)
  const [audioRetriedIds, setAudioRetriedIds] = useState<Record<string, boolean>>({})
  const [nowTick, setNowTick] = useState(() => Date.now())
  const [busy, setBusy] = useState(false)
  const [archiveLimit, setArchiveLimit] = useState(ARCHIVE_PAGE_SIZE)
  const [loadingMoreArchive, setLoadingMoreArchive] = useState(false)

  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 30_000)
    return () => window.clearInterval(id)
  }, [])

  const loaded = useLoad<VaultData>(
    async () => {
      if (!meId) return { capsules: [], upcoming: [] }
      const firstRes = await supabase
        .from('capsules')
        .select(CAPSULE_COLUMNS)
        .order('unlock_at', { ascending: false })
        .limit(120)
      let capRows: CapsuleRow[] = []
      let capError: unknown = firstRes.error
      if (!firstRes.error) {
        capRows = (firstRes.data ?? []) as CapsuleRow[]
      } else {
        const legacyRes = await supabase
          .from('capsules')
          .select(LEGACY_CAPSULE_COLUMNS)
          .order('unlock_at', { ascending: false })
          .limit(120)
        capError = legacyRes.error
        capRows = (legacyRes.data ?? []) as CapsuleRow[]
      }
      const upRes = await supabase.rpc('upcoming_capsules')
      if (capError) throw capError
      return {
        capsules: capRows,
        upcoming: ((upRes.data ?? []) as UpcomingCapsuleRow[]).sort(
          (a, b) => Date.parse(a.unlock_at) - Date.parse(b.unlock_at),
        ),
      }
    },
    `capsules|${meId}`,
  )

  useRealtimeTables(['capsules'], () => {
    void loaded.reload()
  })

  if (!profile) return null
  if (loaded.failed && !loaded.data) return <LoadError onRetry={() => void loaded.reload()} />

  const nowDate = new Date(nowTick)
  const otherName = preferredName(other, 'the other person')
  const myName = preferredName(profile, 'You')
  const petName = settings?.pet_name?.trim() || 'Biscuit'
  const otherRole: 'a' | 'b' = other?.role ?? (profile.role === 'a' ? 'b' : 'a')

  const capsules = loaded.data?.capsules ?? []
  const upcomingRpc = loaded.data?.upcoming ?? []

  const readyToOpen = capsules
    .filter((c) => Date.parse(c.unlock_at) <= nowTick && !isCapsuleOpenedBy(c, myRole))
    .sort((a, b) => Date.parse(a.unlock_at) - Date.parse(b.unlock_at))

  const ownLocked = capsules.filter((c) => c.author_id === meId && Date.parse(c.unlock_at) > nowTick)
  const ownLockedIds = new Set(ownLocked.map((c) => c.id))
  const otherLocked = upcomingRpc.filter((u) => !ownLockedIds.has(u.id))

  const allOpened = capsules
    .filter((c) => isCapsuleOpenedBy(c, myRole))
    .sort((a, b) => Date.parse(b.opened_at ?? b.unlock_at) - Date.parse(a.opened_at ?? a.unlock_at))
  const openedArchive = allOpened.slice(0, archiveLimit)
  const hasMoreArchive = allOpened.length > archiveLimit

  function recipientLabel(to: CapsuleRecipient): string {
    if (to === 'self') return 'For future you'
    if (to === 'both') return 'For both of us'
    if (to === profile?.role) return 'For you'
    return `For ${otherName}`
  }

  async function unsealCapsule(cap: CapsuleRow) {
    if (busy) return
    setBusy(true)
    const nowIso = new Date().toISOString()
    const patch =
      cap.to === 'both'
        ? myRole === 'a'
          ? { opened_a_at: nowIso }
          : { opened_b_at: nowIso }
        : { opened_at: nowIso }

    let { error } = await supabase.from('capsules').update(patch).eq('id', cap.id)
    // Fallback if 0022 columns are not yet deployed on live Supabase.
    if (error && cap.to === 'both' && /opened_[ab]_at/i.test(error.message ?? '')) {
      const retry = await supabase.from('capsules').update({ opened_at: nowIso }).eq('id', cap.id)
      error = retry.error
    }
    setBusy(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    softHaptic()
    playSoftSound('chime')
    const updated: CapsuleRow = {
      ...cap,
      ...(cap.to === 'both'
        ? myRole === 'a'
          ? { opened_a_at: nowIso }
          : { opened_b_at: nowIso }
        : { opened_at: nowIso }),
    }
    setViewingCapsule(updated)
    setViewingJustUnsealed(true)
    await Promise.all([loaded.reload(), refresh()])
  }

  async function deleteSealedCapsule(cap: CapsuleRow) {
    if (busy) return
    setBusy(true)
    // C2: delete with .select('id') so storage files are removed ONLY if the DB row was actually deleted.
    const delQuery = supabase.from('capsules').delete().eq('id', cap.id)
    const res = typeof delQuery.select === 'function' ? await delQuery.select('id') : await delQuery
    setBusy(false)
    if (res.error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    const deletedRows = 'data' in res && Array.isArray(res.data) ? res.data : null
    if (deletedRows && deletedRows.length === 0) {
      setConfirmDeleteId(null)
      show({ message: 'The 30-minute edit & delete window has closed.' })
      await loaded.reload()
      return
    }
    if (cap.photo_path) {
      await supabase.storage.from('memories').remove([cap.photo_path]).catch(() => undefined)
    }
    if (cap.voice_path) {
      await supabase.storage.from('voice').remove([cap.voice_path]).catch(() => undefined)
    }
    setConfirmDeleteId(null)
    void dismissLocalNotification(`capsule-${cap.id}`)
    if (cap.to !== 'self') {
      void sendPushNotice({
        type: 'capsules',
        tag: `capsule-${cap.id}`,
        title: 'Our Little Home',
        body: 'A sealed time capsule was taken back.',
        url: PATHS.capsules,
        renotify: false,
        replace: true,
        keepDeletedSkip: true,
      })
    }
    show({ message: 'Sealed capsule deleted.' })
    await Promise.all([loaded.reload(), refresh()])
  }

  async function loadVoiceAudio(cap: CapsuleRow, isRetry = false) {
    if (!cap.voice_path) return
    if (isRetry) {
      if (audioRetriedIds[cap.id]) return
      setAudioRetriedIds((prev) => ({ ...prev, [cap.id]: true }))
    }
    setAudioLoadingId(cap.id)
    try {
      const { data, error } = await supabase.storage.from('voice').createSignedUrl(cap.voice_path, 3600)
      if (error || !data?.signedUrl) {
        show({ message: "Couldn't load that voice clip right now." })
        return
      }
      setAudioUrls((prev) => ({ ...prev, [cap.id]: data.signedUrl }))
    } finally {
      setAudioLoadingId(null)
    }
  }

  function handleLoadMoreArchive() {
    setLoadingMoreArchive(true)
    setArchiveLimit((n) => n + ARCHIVE_PAGE_SIZE)
    setLoadingMoreArchive(false)
  }

  const nothingYet =
    readyToOpen.length === 0 && ownLocked.length === 0 && otherLocked.length === 0 && allOpened.length === 0

  return (
    <div className="flex flex-col gap-5">
      <div className="card flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-heading text-xl font-semibold text-ink">🔮 Capsule Vault</h2>
          <p className="text-sm text-ink-soft">
            Seal notes, photos, and voice clips until a future day. Locked by the database itself.
          </p>
        </div>
        <button
          type="button"
          className="btn-primary min-h-[44px]"
          onClick={() => {
            setEditingCapsule(null)
            setComposeOpen(true)
          }}
        >
          Seal a capsule
        </button>
      </div>

      {nothingYet && !loaded.loading && (
        <EmptyState title="Nothing tucked away yet">
          What should future us smile at? Seal a note, photo, or voice message and {petName} will guard it until unlock day.
        </EmptyState>
      )}

      <ReadyCapsulesSection
        capsules={readyToOpen}
        meId={meId}
        myRole={myRole}
        otherName={otherName}
        otherOnline={otherOnline}
        timeZone={timeZone}
        busy={busy}
        recipientLabel={recipientLabel}
        onUnseal={(cap) => void unsealCapsule(cap)}
      />

      <LockedCapsulesSection
        ownLocked={ownLocked}
        otherLocked={otherLocked}
        meId={meId}
        otherName={otherName}
        petName={petName}
        timeZone={timeZone}
        nowDate={nowDate}
        busy={busy}
        confirmDeleteId={confirmDeleteId}
        recipientLabel={recipientLabel}
        onEdit={(cap) => {
          setEditingCapsule(cap)
          setComposeOpen(true)
        }}
        onAskDelete={setConfirmDeleteId}
        onConfirmDelete={(cap) => void deleteSealedCapsule(cap)}
      />

      <ArchiveCapsulesSection
        capsules={openedArchive}
        hasMore={hasMoreArchive}
        loadingMore={loadingMoreArchive}
        meId={meId}
        otherName={otherName}
        timeZone={timeZone}
        startDate={settings?.start_date}
        recipientLabel={recipientLabel}
        onOpen={(cap) => {
          setViewingCapsule(cap)
          setViewingJustUnsealed(false)
        }}
        onLoadMore={handleLoadMoreArchive}
      />

      <CapsuleRevealModal
        capsule={viewingCapsule}
        justUnsealed={viewingJustUnsealed}
        meId={meId}
        otherName={otherName}
        recipientLabel={viewingCapsule ? recipientLabel(viewingCapsule.to) : ''}
        timeZone={timeZone}
        startDate={settings?.start_date}
        audioUrl={viewingCapsule ? audioUrls[viewingCapsule.id] : undefined}
        audioLoading={Boolean(viewingCapsule && audioLoadingId === viewingCapsule.id)}
        onLoadAudio={(cap, isRetry) => void loadVoiceAudio(cap, isRetry)}
        onClose={() => {
          setViewingCapsule(null)
          setViewingJustUnsealed(false)
        }}
      />

      <CapsuleComposer
        open={composeOpen}
        editingCapsule={editingCapsule}
        meId={meId}
        myName={myName}
        otherName={otherName}
        otherRole={otherRole}
        hasOther={Boolean(other)}
        timeZone={timeZone}
        onClose={() => {
          setComposeOpen(false)
          setEditingCapsule(null)
        }}
        onSaved={async (msg) => {
          setComposeOpen(false)
          setEditingCapsule(null)
          show({ message: msg })
          await Promise.all([loaded.reload(), refresh()])
        }}
      />
    </div>
  )
}
