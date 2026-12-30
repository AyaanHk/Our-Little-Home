import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData, useRealtimeTables } from '../../app/CornerData'
import { useToast } from '../../app/Toast'
import { CozyDateTimePicker } from '../../components/CozyDateTimePicker'
import { DraftRestoredBanner } from '../../components/DraftRestoredBanner'
import { EmptyState } from '../../components/EmptyState'
import { EnvelopeCard, stationeryExtraStyle } from '../../components/EnvelopeCard'
import { LinkedText } from '../../components/LinkedText'
import { LoadError } from '../../components/LoadError'
import { LoveBurst } from '../../components/LoveBurst'
import { ReactionBar } from '../../components/ReactionBar'
import { Sheet } from '../../components/Sheet'
import { SignedImage } from '../../components/SignedImage'
import { WaxSealHold } from '../../components/WaxSealHold'
import { CheckIcon, CloseIcon, PhotoUploadIcon } from '../../components/CuteIcons'
import { LETTER_STARTERS } from '../../lib/contentPack'
import { SAVE_PROBLEM } from '../../lib/errors'
import { makeUuid } from '../../lib/id'
import { ImageError, compressImage, imageExtensionFor } from '../../lib/image'
import { preferredName } from '../../lib/names'
import { formatPushTitle, parseNotificationPrefs, sendPushNotice } from '../../lib/notifications'
import { PATHS } from '../../lib/paths'
import {
  OPEN_WHEN_OPTIONS,
  PRESSED_FLOWERS,
  STATIONERY_THEMES,
  WAX_COLORS,
  biscuitEmptyCopy,
  earliestCustomDelivery,
  letterDeliveryPresets,
  stationeryClassFor,
  stationeryLabelFor,
  zonedWallClockToDate,
  type HandwritingFont,
  type LetterRow,
  type LocalDateTime,
  type OpenWhenKey,
  type OpenWhenMetaRow,
  type PressedFlower,
  type StationeryTheme,
  type UpcomingLetterRow,
  type WaxColor,
} from '../../lib/reachOut'
import { fetchReactionsForTargets, type ReactionRow } from '../../lib/reactions'
import { playSoftSound } from '../../lib/sound'
import { uploadWithRollback } from '../../lib/storage'
import { supabase } from '../../lib/supabase'
import { daysUntil, formatShortDate, whenLabel, whenPhrase } from '../../lib/time'
import { useDraft } from '../../lib/useDraft'
import { useLoad } from '../../lib/useLoad'
import { softHaptic } from '../../lib/world'
import { ReachOutHeader } from './ReachOutHeader'

const PAGE_SIZE = 20
const LETTER_COLUMNS =
  'id, created_at, from_id, to_id, body, photo_path, stationery, deliver_at, opened_at, open_together, seal_initial, open_when, open_when_label, wax_color, pressed_flower, handwriting_font, lipstick_mark'

interface MailboxData {
  inbox: LetterRow[]
  inboxHasMore: boolean
  sent: LetterRow[]
  sentHasMore: boolean
  upcoming: UpcomingLetterRow[]
  openWhenShelf: OpenWhenMetaRow[]
}

function postmarkAgoLabel(createdAt: string, timeZone: string): string {
  const diff = Math.abs(daysUntil(createdAt, timeZone))
  if (diff === 0) return 'posted today'
  if (diff === 1) return 'posted 1 day ago'
  return `posted ${diff} days ago`
}

function dayNumberStamp(createdAt: string, startDate?: string | null): string {
  if (!startDate) return 'POST'
  const s = Date.parse(`${startDate}T00:00:00Z`)
  const c = Date.parse(createdAt)
  if (!Number.isFinite(s) || !Number.isFinite(c)) return 'POST'
  const day = Math.max(1, Math.floor((c - s) / 86_400_000) + 1)
  return `DAY ${day}`
}

function fontClassFor(font?: HandwritingFont | null): string {
  if (font === 'serif') return 'font-serif'
  if (font === 'sans') return 'font-sans'
  return 'font-hand'
}

export function MailboxTab() {
  const { profile, other, settings } = useAuth()
  const { data: corner, otherOnline, refresh, sendLiveEvent, subscribeLiveEvent } = useCornerData()
  const petName = corner?.pet?.name?.trim() || settings?.pet_name?.trim() || 'Biscuit'
  const { show } = useToast()

  const meId = profile?.id ?? ''
  const timeZone = profile?.timezone ?? 'UTC'

  const [composeOpen, setComposeOpen] = useState(false)
  const [stationery, setStationery] = useState<StationeryTheme>('cream')
  const [waxColor, setWaxColor] = useState<WaxColor>('rose')
  const [pressedFlower, setPressedFlower] = useState<PressedFlower | null>(null)
  const [handwritingFont, setHandwritingFont] = useState<HandwritingFont>('hand')
  const [lipstickMark, setLipstickMark] = useState(false)
  const [openWhen, setOpenWhen] = useState<OpenWhenKey | null>(null)
  const [openWhenCustom, setOpenWhenCustom] = useState('')
  const [deliveryMode, setDeliveryMode] = useState<string>('later-today')
  const [customDelivery, setCustomDelivery] = useState<LocalDateTime>(() => earliestCustomDelivery(timeZone))
  const [openTogether, setOpenTogether] = useState(false)
  const [body, setBody, clearBodyDraft, bodyRestoredAt] = useDraft('mailbox-letter', '')
  const [letterFocused, setLetterFocused] = useState(false)
  const letterBoxRef = useRef<HTMLDivElement>(null)
  const [photoFile, setPhotoFile] = useState<File | null>(null)
  const [formError, setFormError] = useState('')
  const [justOpenedId, setJustOpenedId] = useState<string | null>(null)
  const [revealProgress, setRevealProgress] = useState<Record<string, boolean>>({})
  const [readingSent, setReadingSent] = useState<LetterRow | null>(null)
  const [liveCrackingId, setLiveCrackingId] = useState<string | null>(null)
  const [burstKey, setBurstKey] = useState(0)
  const [reactionsMap, setReactionsMap] = useState<Map<string, ReactionRow[]>>(new Map())
  const [busy, setBusy] = useState(false)

  const [olderInbox, setOlderInbox] = useState<LetterRow[]>([])
  const [inboxMoreOlder, setInboxMoreOlder] = useState<boolean | null>(null)
  const [loadingMoreInbox, setLoadingMoreInbox] = useState(false)

  const [olderSent, setOlderSent] = useState<LetterRow[]>([])
  const [sentMoreOlder, setSentMoreOlder] = useState<boolean | null>(null)
  const [loadingMoreSent, setLoadingMoreSent] = useState(false)

  const loaded = useLoad<MailboxData>(
    async () => {
      if (!meId) {
        return { inbox: [], inboxHasMore: false, sent: [], sentHasMore: false, upcoming: [], openWhenShelf: [] }
      }
      const [inboxRes, sentRes, upcomingRes, openWhenRes] = await Promise.all([
        supabase
          .from('letters')
          .select(LETTER_COLUMNS)
          .eq('to_id', meId)
          .order('deliver_at', { ascending: false })
          .limit(PAGE_SIZE + 1),
        supabase
          .from('letters')
          .select(LETTER_COLUMNS)
          .eq('from_id', meId)
          .order('deliver_at', { ascending: false })
          .limit(PAGE_SIZE + 1),
        supabase.rpc('upcoming_letters'),
        supabase.rpc('open_when_letters_meta'),
      ])
      if (inboxRes.error) throw inboxRes.error
      if (sentRes.error) throw sentRes.error
      const inboxRaw = (inboxRes.data ?? []) as LetterRow[]
      const sentRaw = (sentRes.data ?? []) as LetterRow[]
      const openWhenRaw = !openWhenRes.error && Array.isArray(openWhenRes.data)
        ? (openWhenRes.data as OpenWhenMetaRow[])
        : []
      return {
        inbox: inboxRaw.slice(0, PAGE_SIZE),
        inboxHasMore: inboxRaw.length > PAGE_SIZE,
        sent: sentRaw.slice(0, PAGE_SIZE),
        sentHasMore: sentRaw.length > PAGE_SIZE,
        upcoming: ((upcomingRes.data ?? []) as UpcomingLetterRow[]).sort(
          (a, b) => Date.parse(a.deliver_at) - Date.parse(b.deliver_at),
        ),
        openWhenShelf: openWhenRaw,
      }
    },
    `mailbox|${meId}`,
  )

  useRealtimeTables(['letters', 'reactions'], () => {
    void loaded.reload()
  })

  // S-26: Live "Open together" seal crack synchronization
  useEffect(() => {
    if (typeof subscribeLiveEvent !== 'function') return
    return subscribeLiveEvent('letter_opening', (payload) => {
      const id = typeof payload.letterId === 'string' ? payload.letterId : null
      if (!id) return
      setLiveCrackingId(id)
      window.setTimeout(() => {
        setLiveCrackingId((curr) => (curr === id ? null : curr))
        void loaded.reload()
      }, 2200)
    })
  }, [subscribeLiveEvent, loaded])

  const inboxLatest = loaded.data?.inbox ?? []
  const inboxIdsKey = inboxLatest
    .filter((l) => Boolean(l.opened_at))
    .map((l) => l.id)
    .join(',')

  useEffect(() => {
    const openedIds = inboxIdsKey ? inboxIdsKey.split(',') : []
    if (openedIds.length === 0) return
    void fetchReactionsForTargets('letters', openedIds).then((map) => setReactionsMap(map))
  }, [inboxIdsKey])

  useEffect(() => {
    if (!letterFocused) return
    const scrollLetter = () => {
      letterBoxRef.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' })
    }
    const timer = window.setTimeout(scrollLetter, 120)
    const vv = typeof window !== 'undefined' ? window.visualViewport : null
    vv?.addEventListener('resize', scrollLetter)
    return () => {
      window.clearTimeout(timer)
      vv?.removeEventListener('resize', scrollLetter)
    }
  }, [letterFocused])

  const recipientQuietHours = useMemo(
    () => parseNotificationPrefs(other?.notification_prefs).quietHours,
    [other?.notification_prefs],
  )
  const recipientTz = other?.timezone ?? timeZone
  const presets = useMemo(
    () => letterDeliveryPresets(recipientTz, new Date(), recipientQuietHours),
    [recipientTz, recipientQuietHours],
  )

  if (!profile) return null
  if (loaded.failed && !loaded.data) return <LoadError onRetry={() => void loaded.reload()} />

  const otherName = preferredName(other, 'the other person')
  const myName = preferredName(profile, 'You')
  const myInitial = myName.trim().slice(0, 1).toUpperCase() || null
  const upcoming = loaded.data?.upcoming ?? []
  const openWhenShelf = loaded.data?.openWhenShelf ?? []

  const inboxIds = new Set(inboxLatest.map((l) => l.id))
  const inbox = [...inboxLatest, ...olderInbox.filter((l) => !inboxIds.has(l.id))]
  const inboxHasMore = inboxMoreOlder ?? Boolean(loaded.data?.inboxHasMore)

  const sentLatest = loaded.data?.sent ?? []
  const sentIds = new Set(sentLatest.map((l) => l.id))
  const sent = [...sentLatest, ...olderSent.filter((l) => !sentIds.has(l.id))]
  const sentHasMore = sentMoreOlder ?? Boolean(loaded.data?.sentHasMore)

  const handleReactionChange = (targetId: string, updated: ReactionRow | null, userId: string) => {
    setReactionsMap((prev) => {
      const next = new Map(prev)
      const list = (next.get(targetId) ?? []).filter((r) => r.user_id !== userId)
      if (updated) list.push(updated)
      next.set(targetId, list)
      return next
    })
  }

  function onPickPhoto(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null
    setPhotoFile(file)
    setFormError('')
  }

  async function sendLetter(e?: FormEvent) {
    e?.preventDefault()
    if (!profile || !other || busy) return
    const cleanedBody = body.trim()
    if (!cleanedBody) {
      setFormError('Write a few words before sealing the envelope.')
      return
    }

    let openWhenLabel: string | null = null
    if (openWhen) {
      if (openWhen === 'custom') {
        openWhenLabel = openWhenCustom.trim().slice(0, 60) || 'When you need me'
      } else {
        openWhenLabel = OPEN_WHEN_OPTIONS.find((o) => o.id === openWhen)?.label ?? 'Open when…'
      }
    }

    let deliverIso: string
    if (openWhen) {
      deliverIso = new Date().toISOString()
    } else if (deliveryMode === 'custom') {
      const parsed = zonedWallClockToDate(customDelivery.date, customDelivery.hour, customDelivery.minute, timeZone)
      if (!Number.isFinite(parsed.getTime()) || parsed.getTime() <= Date.now()) {
        setFormError('Delivery time must be in the future.')
        return
      }
      deliverIso = parsed.toISOString()
    } else {
      const freshPresets = letterDeliveryPresets(recipientTz, new Date(), recipientQuietHours)
      const chosen = freshPresets.find((p) => p.id === deliveryMode) ?? freshPresets[0]
      deliverIso = chosen.iso
    }

    setFormError('')
    setBusy(true)

    const basePayload = {
      to_id: other.id,
      body: cleanedBody,
      stationery,
      deliver_at: deliverIso,
      open_together: openWhen ? false : openTogether,
      seal_initial: myInitial,
      open_when: openWhen,
      open_when_label: openWhenLabel,
      wax_color: waxColor,
      pressed_flower: pressedFlower,
      handwriting_font: handwritingFont,
      lipstick_mark: lipstickMark,
    }

    try {
      if (photoFile) {
        const compressed = await compressImage(photoFile)
        const path = `letters/${profile.id}/${makeUuid()}.${imageExtensionFor(compressed)}`
        const res = await uploadWithRollback({
          bucket: 'memories',
          path,
          file: compressed,
          contentType: compressed.type || 'image/webp',
          insertRow: async () =>
            supabase.from('letters').insert({
              ...basePayload,
              photo_path: path,
            }),
        })
        if (res.error) {
          setFormError(SAVE_PROBLEM)
          setBusy(false)
          return
        }
      } else {
        const { error } = await supabase.from('letters').insert({
          ...basePayload,
          photo_path: null,
        })
        if (error) {
          setFormError(SAVE_PROBLEM)
          setBusy(false)
          return
        }
      }

      softHaptic()
      playSoftSound('send')
      clearBodyDraft()
      setPhotoFile(null)
      setOpenTogether(false)
      setOpenWhen(null)
      setOpenWhenCustom('')
      setPressedFlower(null)
      setLipstickMark(false)
      setCustomDelivery(earliestCustomDelivery(timeZone))
      setComposeOpen(false)
      show({
        message: openWhen
          ? `"${openWhenLabel}" envelope tucked onto ${otherName}'s shelf 💌`
          : `Letter sealed and posted for ${otherName} ✉️`,
      })
      void sendPushNotice({
        type: 'letters',
        title: formatPushTitle('letter', myName),
        body: openWhen ? 'A special "Open when…" envelope is waiting for you.' : 'A sealed letter was popped into the post for you.',
        url: PATHS.mailbox,
      })
      await Promise.all([loaded.reload(), refresh()])
    } catch (err) {
      setFormError(err instanceof ImageError ? err.message : SAVE_PROBLEM)
    } finally {
      setBusy(false)
    }
  }

  async function openLetter(l: LetterRow) {
    if (busy) return
    if (l.open_together && !otherOnline) return
    if (l.open_together && typeof sendLiveEvent === 'function') {
      sendLiveEvent('letter_opening', { letterId: l.id })
    }
    setBusy(true)
    const { error } = await supabase.rpc('open_letter', { p_letter_id: l.id })
    setBusy(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    softHaptic()
    playSoftSound('open')
    setJustOpenedId(l.id)
    setBurstKey((k) => k + 1)
    await Promise.all([loaded.reload(), refresh()])
  }

  async function openOpenWhenEnvelope(meta: OpenWhenMetaRow) {
    if (busy) return
    setBusy(true)
    const { error } = await supabase.rpc('open_letter', { p_letter_id: meta.id })
    setBusy(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    softHaptic()
    playSoftSound('open')
    setJustOpenedId(meta.id)
    setBurstKey((k) => k + 1)
    await Promise.all([loaded.reload(), refresh()])
  }

  async function loadMoreInbox() {
    if (loadingMoreInbox || !inboxHasMore) return
    setLoadingMoreInbox(true)
    const last = inbox[inbox.length - 1]
    let q = supabase
      .from('letters')
      .select(LETTER_COLUMNS)
      .eq('to_id', meId)
      .order('deliver_at', { ascending: false })
      .limit(PAGE_SIZE + 1)
    if (last) q = q.lt('deliver_at', last.deliver_at)
    const { data, error } = await q
    setLoadingMoreInbox(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    const batch = (data ?? []) as LetterRow[]
    setOlderInbox((prev) => [...prev, ...batch.slice(0, PAGE_SIZE)])
    setInboxMoreOlder(batch.length > PAGE_SIZE)
  }

  async function loadMoreSent() {
    if (loadingMoreSent || !sentHasMore) return
    setLoadingMoreSent(true)
    const last = sent[sent.length - 1]
    let q = supabase
      .from('letters')
      .select(LETTER_COLUMNS)
      .eq('from_id', meId)
      .order('deliver_at', { ascending: false })
      .limit(PAGE_SIZE + 1)
    if (last) q = q.lt('deliver_at', last.deliver_at)
    const { data, error } = await q
    setLoadingMoreSent(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    const batch = (data ?? []) as LetterRow[]
    setOlderSent((prev) => [...prev, ...batch.slice(0, PAGE_SIZE)])
    setSentMoreOlder(batch.length > PAGE_SIZE)
  }

  return (
    <div className="relative flex flex-col gap-5">
      <LoveBurst active={burstKey > 0} kind="petals" onDone={() => setBurstKey(0)} />
      <ReachOutHeader />

      {liveCrackingId && (
        <div role="status" className="card animate-pulse bg-paper-tint text-center text-sm font-semibold text-primary">
          {otherName} is breaking the seal right now… open it together 💌
        </div>
      )}

      <div className="card flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">Our little mailbox</h2>
          <p className="text-sm text-ink-soft">
            Write a letter, pick paper and wax, or tuck away an &ldquo;Open when…&rdquo; envelope for later.
          </p>
        </div>
        <button
          type="button"
          disabled={!other}
          onClick={() => {
            setFormError('')
            setCustomDelivery(earliestCustomDelivery(timeZone))
            setComposeOpen(true)
          }}
          className="btn-primary"
        >
          Write a letter ✉️
        </button>
      </div>

      {/* N-05 + UI-12: Sealed "Open when…" shelf */}
      {openWhenShelf.length > 0 && (
        <section className="card flex flex-col gap-3">
          <div>
            <h2 className="text-xl font-semibold">Open when… shelf</h2>
            <p className="text-xs text-ink-soft">These stay sealed until the moment feels right.</p>
          </div>
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {openWhenShelf.map((meta) => (
              <li key={meta.id}>
                <EnvelopeCard
                  stationery={meta.stationery}
                  waxColor={meta.wax_color}
                  sealInitial={meta.seal_initial}
                  stampLabel="SEALED"
                  badge="Open when…"
                  title={meta.open_when_label || OPEN_WHEN_OPTIONS.find((o) => o.id === meta.open_when)?.label || 'Open me'}
                  subtitle={`From ${otherName}`}
                  action={
                    <WaxSealHold
                      initial={meta.seal_initial}
                      size="sm"
                      disabled={busy}
                      label="Break seal"
                      onComplete={() => void openOpenWhenEnvelope(meta)}
                    />
                  }
                />
              </li>
            ))}
          </ul>
        </section>
      )}

      {upcoming.length > 0 && (
        <section className="card flex flex-col gap-3">
          <h2 className="text-xl font-semibold">On the way</h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            {upcoming.map((u) => (
              <li key={u.id}>
                <EnvelopeCard
                  stationery="airmail"
                  waxColor="rose"
                  title={`Sealed letter from ${otherName}`}
                  subtitle={`Arrives ${whenPhrase(u.deliver_at, timeZone)} · ${formatShortDate(u.deliver_at, timeZone)}`}
                  stampLabel="IN POST"
                />
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Delivered for you</h2>
        {loaded.loading && !loaded.data ? (
          <div className="h-28 animate-pulse rounded-2xl bg-card2" aria-hidden="true" />
        ) : inbox.length === 0 ? (
          <EmptyState bare title="Mailbox is quiet right now">
            {biscuitEmptyCopy('mailbox', Number((corner?.day ?? '0').slice(-2)) || 0, petName)}
          </EmptyState>
        ) : (
          <>
            <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {inbox.map((l) => {
                if (!l.opened_at) {
                  const waitingTogether = Boolean(l.open_together && !otherOnline)
                  return (
                    <li key={l.id}>
                      <EnvelopeCard
                        stationery={l.stationery}
                        waxColor={l.wax_color}
                        sealInitial={l.seal_initial}
                        stampLabel={dayNumberStamp(l.created_at, settings?.start_date)}
                        badge={l.open_together ? '✨ Open together' : undefined}
                        title={`A letter from ${otherName} has arrived!`}
                        subtitle={
                          waitingTogether
                            ? `Saving your spot until ${otherName} is here too ☁️`
                            : `Delivered ${whenLabel(l.deliver_at, timeZone)}`
                        }
                        action={
                          waitingTogether ? (
                            <button type="button" disabled className="btn-primary !min-h-[44px] text-xs">
                              Waiting for {otherName}…
                            </button>
                          ) : (
                            <WaxSealHold
                              initial={l.seal_initial}
                              size="sm"
                              disabled={busy}
                              label={l.open_together ? 'Open together 💌' : 'Open letter 💌'}
                              onComplete={() => void openLetter(l)}
                            />
                          )
                        }
                      />
                    </li>
                  )
                }

                const flowerEmoji = PRESSED_FLOWERS.find((f) => f.id === l.pressed_flower)?.emoji
                const showSkipHint = justOpenedId === l.id && !revealProgress[l.id]
                const isStarry = l.stationery === 'starry'
                return (
                  <li
                    key={l.id}
                    onClick={() => {
                      if (showSkipHint) setRevealProgress((prev) => ({ ...prev, [l.id]: true }))
                    }}
                    className={`${stationeryClassFor(l.stationery)} stationery-paper ${
                      showSkipHint ? 'envelope-open' : ''
                    } relative flex flex-col gap-3 rounded-card p-5 shadow-soft md:col-span-2`}
                    style={stationeryExtraStyle(l.stationery)}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2 text-xs opacity-80">
                      <div className="flex flex-col">
                        <span className="font-semibold">
                          From {otherName}
                          {l.open_when_label ? ` · ${l.open_when_label}` : ''}
                        </span>
                        <span>Delivered {whenLabel(l.deliver_at, timeZone)}</span>
                      </div>
                      <span className="letter-postmark">
                        <span>{postmarkAgoLabel(l.created_at, timeZone)}</span>
                        <span className="text-xs">🐾 {dayNumberStamp(l.created_at, settings?.start_date)}</span>
                      </span>
                    </div>

                    {flowerEmoji && (
                      <span aria-hidden="true" className="text-2xl leading-none">
                        {flowerEmoji}
                      </span>
                    )}

                    <p
                      className={`${fontClassFor(l.handwriting_font)} whitespace-pre-wrap break-words [overflow-wrap:anywhere] leading-relaxed ${
                        l.handwriting_font === 'hand' || !l.handwriting_font ? 'text-2xl' : 'text-base'
                      } ${isStarry ? 'text-white' : 'text-ink'}`}
                    >
                      <LinkedText text={l.body} />
                    </p>

                    {l.lipstick_mark && (
                      <span aria-label="Lipstick kiss mark" className="self-end text-2xl">
                        💋
                      </span>
                    )}

                    {l.photo_path && (
                      <SignedImage
                        bucket="memories"
                        path={l.photo_path}
                        alt={`Photo tucked inside ${otherName}'s letter`}
                        fit="contain"
                        expandable
                        downloadName={`letter-from-${otherName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.webp`}
                      />
                    )}

                    <ReactionBar
                      targetTable="letters"
                      targetId={l.id}
                      reactions={reactionsMap.get(l.id) ?? []}
                      onChange={handleReactionChange}
                    />
                  </li>
                )
              })}
            </ul>

            {inboxHasMore && (
              <button
                type="button"
                disabled={loadingMoreInbox}
                onClick={() => void loadMoreInbox()}
                className="btn-soft self-center text-sm"
              >
                {loadingMoreInbox ? 'Loading…' : 'Load more delivered'}
              </button>
            )}
          </>
        )}
      </section>

      {sent.length > 0 && (
        <section className="card flex flex-col gap-3">
          <h2 className="text-xl font-semibold">Sent by you</h2>
          <ul className="flex flex-col gap-2">
            {sent.map((l) => {
              const isDelivered = Date.parse(l.deliver_at) <= Date.now()
              return (
                <li
                  key={l.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-bg px-4 py-3"
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-ink">
                      To {otherName}
                      {l.open_when_label ? ` · ${l.open_when_label}` : l.open_together ? ' · ✨ Open together' : ''}
                    </p>
                    <p className="text-xs text-ink-soft">
                      {l.open_when
                        ? l.opened_at
                          ? `Opened ${whenLabel(l.opened_at, timeZone)}`
                          : 'Waiting on their Open when… shelf'
                        : isDelivered
                          ? `Delivered ${whenLabel(l.deliver_at, timeZone)}`
                          : `Arrives ${whenPhrase(l.deliver_at, timeZone)} (${formatShortDate(l.deliver_at, timeZone)})`}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setReadingSent(l)}
                      className="btn-soft min-h-[36px] px-3 py-1 text-xs"
                    >
                      Read what I wrote
                    </button>
                    <span className="rounded-full bg-card2 px-3 py-1 text-xs font-semibold text-ink">
                      {l.opened_at
                        ? '✓ Opened'
                        : isDelivered
                          ? 'Waiting to open'
                          : 'Sealed'}
                    </span>
                  </div>
                </li>
              )
            })}
          </ul>

          {sentHasMore && (
            <button
              type="button"
              disabled={loadingMoreSent}
              onClick={() => void loadMoreSent()}
              className="btn-soft self-center text-sm"
            >
              {loadingMoreSent ? 'Loading…' : 'Load more sent'}
            </button>
          )}
        </section>
      )}

      {/* S-26: Re-read sent letter */}
      <Sheet open={Boolean(readingSent)} onClose={() => setReadingSent(null)} title="What I wrote">
        {readingSent && (
          <div
            className={`${stationeryClassFor(readingSent.stationery)} stationery-paper flex flex-col gap-3 rounded-2xl p-5`}
            style={stationeryExtraStyle(readingSent.stationery)}
          >
            {readingSent.open_when_label && (
              <span className="pill w-fit text-xs font-semibold">{readingSent.open_when_label}</span>
            )}
            <p
              className={`${fontClassFor(readingSent.handwriting_font)} whitespace-pre-wrap break-words text-xl leading-relaxed`}
            >
              <LinkedText text={readingSent.body} />
            </p>
            {readingSent.lipstick_mark && <span className="self-end text-xl">💋</span>}
            {readingSent.photo_path && (
              <SignedImage bucket="memories" path={readingSent.photo_path} alt="Attached photo" fit="contain" expandable />
            )}
          </div>
        )}
      </Sheet>

      <Sheet
        open={composeOpen}
        onClose={() => setComposeOpen(false)}
        title="Write a letter"
        autoFocusField={false}
      >
        <form onSubmit={sendLetter} className="flex flex-col gap-4">
          {/* N-05: Open when… selector */}
          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm font-semibold">Envelope kind</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <button
                type="button"
                aria-pressed={openWhen === null}
                onClick={() => setOpenWhen(null)}
                className={`pill !min-h-[40px] justify-start !px-3 text-left text-xs font-semibold ${openWhen === null ? 'pill-active' : ''}`}
              >
                ✉️ Regular letter
              </button>
              {OPEN_WHEN_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={openWhen === opt.id}
                  onClick={() => setOpenWhen(opt.id)}
                  className={`pill !min-h-[40px] justify-start !px-3 text-left text-xs font-semibold ${openWhen === opt.id ? 'pill-active' : ''}`}
                >
                  {opt.emoji} {opt.label}
                </button>
              ))}
            </div>
            {openWhen === 'custom' && (
              <input
                type="text"
                maxLength={60}
                value={openWhenCustom}
                onChange={(e) => setOpenWhenCustom(e.target.value)}
                placeholder="Open when…"
                className="field text-sm"
              />
            )}
          </fieldset>

          {/* Stationery & seal grouped into one tidy sub-card */}
          <section aria-label="Stationery and seal" className="soft-subcard flex flex-col gap-3 p-3.5">
            <p className="font-heading text-sm font-semibold text-ink">Stationery &amp; seal</p>

            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-xs font-semibold text-ink-soft">Letter paper</legend>
              <div className="flex flex-wrap gap-1.5">
                {STATIONERY_THEMES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    aria-pressed={stationery === t.id}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => setStationery(t.id)}
                    className={`min-h-[36px] rounded-full px-3 text-xs font-semibold transition-transform active:scale-95 ${
                      t.className
                    } ${stationery === t.id ? 'ring-2 ring-primary' : ''}`}
                  >
                    {stationeryLabelFor(t, corner?.pet?.name)}
                  </button>
                ))}
              </div>
            </fieldset>

            {/* R-11: Wax color & pressed flower */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <fieldset className="flex flex-col gap-1.5">
                <legend className="mb-2 text-xs font-semibold text-ink-soft">Wax seal color</legend>
                <div className="flex flex-wrap gap-2">
                  {WAX_COLORS.map((wc) => {
                    const selected = waxColor === wc.id
                    return (
                      <button
                        key={wc.id}
                        type="button"
                        aria-label={`${wc.label} wax`}
                        aria-pressed={selected}
                        onClick={() => setWaxColor(wc.id)}
                        className={`inline-flex h-8 w-8 items-center justify-center rounded-full border-2 shadow-soft transition-transform active:scale-90 ${
                          selected
                            ? 'scale-110 ring-2 ring-primary ring-offset-2 ring-offset-bg border-white'
                            : 'border-white'
                        }`}
                        style={{
                          backgroundColor: wc.hex,
                          boxShadow: 'inset 0 2px 3px rgba(255,255,255,0.35), inset 0 -2px 3px rgba(0,0,0,0.2)',
                        }}
                      >
                        {selected && (
                          <CheckIcon
                            className={`h-3.5 w-3.5 ${wc.id === 'cream' ? 'text-ink' : 'text-white'}`}
                          />
                        )}
                      </button>
                    )
                  })}
                </div>
              </fieldset>

              <fieldset className="flex flex-col gap-1.5">
                <legend className="mb-2 text-xs font-semibold text-ink-soft">Tuck in a pressed flower</legend>
                <div className="flex flex-wrap gap-1.5">
                  {PRESSED_FLOWERS.map((fl) => (
                    <button
                      key={fl.id}
                      type="button"
                      aria-label={fl.label}
                      aria-pressed={pressedFlower === fl.id}
                      onClick={() => setPressedFlower((curr) => (curr === fl.id ? null : fl.id))}
                      className={`inline-flex h-9 w-9 items-center justify-center rounded-full text-lg transition-transform active:scale-95 ${
                        pressedFlower === fl.id ? 'bg-card2 ring-2 ring-primary shadow-soft' : 'bg-paper'
                      }`}
                    >
                      {fl.emoji}
                    </button>
                  ))}
                </div>
              </fieldset>
            </div>

            <div className="flex flex-col gap-2.5 border-t border-line pt-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-col gap-1 sm:flex-1">
                <span className="text-xs font-semibold text-ink-soft">Handwriting style</span>
                <div className="segmented-tray grid grid-cols-3" role="group" aria-label="Handwriting style">
                  {(['hand', 'serif', 'sans'] as HandwritingFont[]).map((f) => (
                    <button
                      key={f}
                      type="button"
                      aria-pressed={handwritingFont === f}
                      onClick={() => setHandwritingFont(f)}
                      className={`segmented-btn !min-h-[36px] !px-2 text-xs ${fontClassFor(f)} ${
                        handwritingFont === f ? 'segmented-btn-active' : ''
                      }`}
                    >
                      {f === 'hand' ? 'Handwritten' : f === 'serif' ? 'Storybook' : 'Clean'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-1 sm:border-l sm:border-line sm:pl-3">
                <span className="text-xs font-semibold text-ink-soft">Extra touch</span>
                <button
                  type="button"
                  aria-pressed={lipstickMark}
                  onClick={() => setLipstickMark((v) => !v)}
                  className={`pill !min-h-[40px] !px-3.5 text-xs font-semibold ${lipstickMark ? 'pill-active' : ''}`}
                >
                  💋 Kiss mark
                </button>
              </div>
            </div>
          </section>

          {/* CP-07: Letter starters */}
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-ink-soft">Quick starters</span>
            <div className="scroll-fade-strip scroll-fade-strip-sm-none flex gap-2 overflow-x-auto pb-1 sm:flex-wrap">
              {LETTER_STARTERS.slice(0, 6).map((starter) => (
                <button
                  key={starter}
                  type="button"
                  onClick={() => setBody((prev) => (prev ? `${prev}\n${starter}` : starter))}
                  className="suggestion-chip shrink-0"
                >
                  {starter}
                </button>
              ))}
            </div>
          </div>

          <DraftRestoredBanner restoredAt={bodyRestoredAt} hasPhotoHint={false} onStartFresh={clearBodyDraft} />
          <div
            ref={letterBoxRef}
            data-typing-box="true"
            className={`${stationeryClassFor(stationery)} stationery-paper scroll-panel rounded-2xl p-4`}
            style={stationeryExtraStyle(stationery)}
          >
            <label className="flex flex-col gap-1 text-sm font-semibold">
              Your letter
              <div className="relative mt-1">
                {!body && !letterFocused && (
                  <span
                    aria-hidden="true"
                    data-testid="letter-caret-cue"
                    className="font-hand placeholder-hint pointer-events-none absolute left-4 top-2.5 text-2xl leading-relaxed"
                  >
                    <span className="fake-caret" />
                    Dear {otherName}, …
                  </span>
                )}
                <textarea
                  className={`field min-h-[160px] bg-transparent leading-relaxed ${fontClassFor(handwritingFont)} ${
                    handwritingFont === 'hand' ? 'text-2xl' : 'text-base'
                  }`}
                  maxLength={4500}
                  required
                  placeholder={letterFocused ? `Dear ${otherName}, …` : ''}
                  value={body}
                  onFocus={() => setLetterFocused(true)}
                  onBlur={() => setLetterFocused(false)}
                  onChange={(e) => setBody(e.target.value)}
                />
              </div>
            </label>
            <p className="mt-1 text-right text-xs opacity-75">{body.length} / 4500</p>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold">Tuck in a photo (optional)</span>
            <div className="flex flex-wrap items-center gap-2">
              <label className="file-drop-pill flex-1 text-sm font-semibold text-ink">
                <PhotoUploadIcon className="h-5 w-5 shrink-0 text-primary" />
                <span className="min-w-0 flex-1 truncate">
                  {photoFile ? photoFile.name : 'Choose a photo to tuck inside'}
                </span>
                <input type="file" accept="image/*" onChange={onPickPhoto} className="sr-only" />
              </label>
              {photoFile && (
                <button
                  type="button"
                  onClick={() => setPhotoFile(null)}
                  className="inline-flex min-h-[40px] items-center gap-1 rounded-full bg-card2 px-3 text-xs font-semibold text-ink-soft hover:text-ink"
                >
                  <CloseIcon className="h-3.5 w-3.5" />
                  <span>Remove</span>
                </button>
              )}
            </div>
          </div>

          {!openWhen && (
            <fieldset className="flex flex-col gap-2">
              <legend className="text-sm font-semibold">When should it arrive?</legend>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {presets.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={deliveryMode === p.id}
                    onClick={() => setDeliveryMode(p.id)}
                    className={`pill !min-h-[40px] !px-3 text-xs font-semibold ${
                      deliveryMode === p.id ? 'pill-active' : ''
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
                <button
                  type="button"
                  aria-pressed={deliveryMode === 'custom'}
                  onClick={() => {
                    setCustomDelivery(earliestCustomDelivery(timeZone))
                    setDeliveryMode('custom')
                  }}
                  className={`pill !min-h-[40px] !px-3 text-xs font-semibold ${
                    deliveryMode === 'custom' ? 'pill-active' : ''
                  }`}
                >
                  Pick date &amp; time
                </button>
              </div>
              {deliveryMode === 'custom' && (
                <CozyDateTimePicker value={customDelivery} timeZone={timeZone} onChange={setCustomDelivery} />
              )}
            </fieldset>
          )}

          {!openWhen && (
            <label className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-2xl bg-card2 px-3 py-2 text-sm font-semibold">
              <input
                type="checkbox"
                checked={openTogether}
                onChange={(e) => setOpenTogether(e.target.checked)}
                className="h-5 w-5 accent-[var(--primary)]"
              />
              <span>
                Open together ✨{' '}
                <span className="block text-xs font-normal text-ink-soft">
                  Seal unlocks only when you&apos;re both online at the same time
                </span>
              </span>
            </label>
          )}

          {formError && (
            <p role="alert" className="text-sm font-semibold text-primary">
              {formError}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <WaxSealHold
              initial={myInitial}
              disabled={busy}
              label={busy ? 'Sealing…' : 'Seal & send ✉️'}
              hint="hold or tap to stamp"
              onComplete={() => void sendLetter()}
            />
            <button type="button" disabled={busy} onClick={() => setComposeOpen(false)} className="btn-soft">
              Cancel
            </button>
          </div>
        </form>
      </Sheet>
    </div>
  )
}
