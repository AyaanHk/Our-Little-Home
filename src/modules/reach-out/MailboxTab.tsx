import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData, useRealtimeTables } from '../../app/CornerData'
import { useToast } from '../../app/Toast'
import { CozyDateTimePicker } from '../../components/CozyDateTimePicker'
import { EmptyState } from '../../components/EmptyState'
import { LinkedText } from '../../components/LinkedText'
import { LoadError } from '../../components/LoadError'
import { Sheet } from '../../components/Sheet'
import { SignedImage } from '../../components/SignedImage'
import { WaxSealHold } from '../../components/WaxSealHold'
import { SAVE_PROBLEM } from '../../lib/errors'
import { ImageError, compressImage, imageExtensionFor } from '../../lib/image'
import { makeUuid } from '../../lib/id'
import { preferredName } from '../../lib/names'
import { formatPushTitle, parseNotificationPrefs, sendPushNotice } from '../../lib/notifications'
import { PATHS } from '../../lib/paths'
import {
  STATIONERY_THEMES,
  biscuitEmptyCopy,
  earliestCustomDelivery,
  letterDeliveryPresets,
  stationeryClassFor,
  stationeryLabelFor,
  zonedWallClockToDate,
  type LetterRow,
  type LocalDateTime,
  type StationeryTheme,
  type UpcomingLetterRow,
} from '../../lib/reachOut'
import { playSoftSound } from '../../lib/sound'
import { uploadWithRollback } from '../../lib/storage'
import { supabase } from '../../lib/supabase'
import { daysUntil, formatShortDate, whenLabel, whenPhrase } from '../../lib/time'
import { useLoad } from '../../lib/useLoad'
import { softHaptic } from '../../lib/world'
import { ReachOutHeader } from './ReachOutHeader'

const PAGE_SIZE = 20
const LETTER_COLUMNS =
  'id, created_at, from_id, to_id, body, photo_path, stationery, deliver_at, opened_at, open_together, seal_initial'

interface MailboxData {
  inbox: LetterRow[]
  inboxHasMore: boolean
  sent: LetterRow[]
  sentHasMore: boolean
  upcoming: UpcomingLetterRow[]
}

function postmarkAgoLabel(createdAt: string, timeZone: string): string {
  const diff = Math.abs(daysUntil(createdAt, timeZone))
  if (diff === 0) return 'posted today'
  if (diff === 1) return 'posted 1 day ago'
  return `posted ${diff} days ago`
}

export function MailboxTab() {
  const { profile, other, settings } = useAuth()
  const { data: corner, otherOnline, refresh } = useCornerData()
  const petName = corner?.pet?.name?.trim() || settings?.pet_name?.trim() || 'Biscuit'
  const { show } = useToast()

  const meId = profile?.id ?? ''
  const timeZone = profile?.timezone ?? 'UTC'

  const [composeOpen, setComposeOpen] = useState(false)
  const [stationery, setStationery] = useState<StationeryTheme>('cream')
  const [deliveryMode, setDeliveryMode] = useState<string>('later-today')
  const [customDelivery, setCustomDelivery] = useState<LocalDateTime>(() => earliestCustomDelivery(timeZone))
  const [openTogether, setOpenTogether] = useState(false)
  const [body, setBody] = useState('')
  const [letterFocused, setLetterFocused] = useState(false)
  const letterBoxRef = useRef<HTMLDivElement>(null)
  const [photoFile, setPhotoFile] = useState<File | null>(null)
  const [formError, setFormError] = useState('')
  const [justOpenedId, setJustOpenedId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const [olderInbox, setOlderInbox] = useState<LetterRow[]>([])
  const [inboxMoreOlder, setInboxMoreOlder] = useState<boolean | null>(null)
  const [loadingMoreInbox, setLoadingMoreInbox] = useState(false)

  const [olderSent, setOlderSent] = useState<LetterRow[]>([])
  const [sentMoreOlder, setSentMoreOlder] = useState<boolean | null>(null)
  const [loadingMoreSent, setLoadingMoreSent] = useState(false)

  const loaded = useLoad<MailboxData>(
    async () => {
      if (!meId) return { inbox: [], inboxHasMore: false, sent: [], sentHasMore: false, upcoming: [] }
      const [inboxRes, sentRes, upcomingRes] = await Promise.all([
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
      ])
      if (inboxRes.error) throw inboxRes.error
      if (sentRes.error) throw sentRes.error
      const inboxRaw = (inboxRes.data ?? []) as LetterRow[]
      const sentRaw = (sentRes.data ?? []) as LetterRow[]
      return {
        inbox: inboxRaw.slice(0, PAGE_SIZE),
        inboxHasMore: inboxRaw.length > PAGE_SIZE,
        sent: sentRaw.slice(0, PAGE_SIZE),
        sentHasMore: sentRaw.length > PAGE_SIZE,
        upcoming: ((upcomingRes.data ?? []) as UpcomingLetterRow[]).sort(
          (a, b) => Date.parse(a.deliver_at) - Date.parse(b.deliver_at),
        ),
      }
    },
    `mailbox|${meId}`,
  )

  useRealtimeTables(['letters'], () => {
    void loaded.reload()
  })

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

  const inboxLatest = loaded.data?.inbox ?? []
  const inboxIds = new Set(inboxLatest.map((l) => l.id))
  const inbox = [...inboxLatest, ...olderInbox.filter((l) => !inboxIds.has(l.id))]
  const inboxHasMore = inboxMoreOlder ?? Boolean(loaded.data?.inboxHasMore)

  const sentLatest = loaded.data?.sent ?? []
  const sentIds = new Set(sentLatest.map((l) => l.id))
  const sent = [...sentLatest, ...olderSent.filter((l) => !sentIds.has(l.id))]
  const sentHasMore = sentMoreOlder ?? Boolean(loaded.data?.sentHasMore)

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

    let deliverIso: string
    if (deliveryMode === 'custom') {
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
              to_id: other.id,
              body: cleanedBody,
              stationery,
              photo_path: path,
              deliver_at: deliverIso,
              open_together: openTogether,
              seal_initial: myInitial,
            }),
        })
        if (res.error) {
          setFormError(SAVE_PROBLEM)
          setBusy(false)
          return
        }
      } else {
        const { error } = await supabase.from('letters').insert({
          to_id: other.id,
          body: cleanedBody,
          stationery,
          photo_path: null,
          deliver_at: deliverIso,
          open_together: openTogether,
          seal_initial: myInitial,
        })
        if (error) {
          setFormError(SAVE_PROBLEM)
          setBusy(false)
          return
        }
      }

      softHaptic()
      playSoftSound('send')
      setBody('')
      setPhotoFile(null)
      setOpenTogether(false)
      setCustomDelivery(earliestCustomDelivery(timeZone))
      setComposeOpen(false)
      show({ message: `Letter sealed and posted for ${otherName} ✉️` })
      // Spoiler-free notification: never includes letter body or photo path.
      void sendPushNotice({
        type: 'letters',
        title: formatPushTitle('letter', myName),
        body: 'A sealed letter was popped into the post for you.',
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
    setBusy(true)
    const { error } = await supabase
      .from('letters')
      .update({ opened_at: new Date().toISOString() })
      .eq('id', l.id)
    setBusy(false)
    if (error) {
      show({ message: SAVE_PROBLEM })
      return
    }
    softHaptic()
    playSoftSound('open')
    setJustOpenedId(l.id)
    await Promise.all([loaded.reload(), refresh()])
  }

  async function loadMoreInbox() {
    if (loadingMoreInbox || !inboxHasMore) return
    setLoadingMoreInbox(true)
    const offset = inbox.length
    const { data, error } = await supabase
      .from('letters')
      .select(LETTER_COLUMNS)
      .eq('to_id', meId)
      .order('deliver_at', { ascending: false })
      .range(offset, offset + PAGE_SIZE)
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
    const offset = sent.length
    const { data, error } = await supabase
      .from('letters')
      .select(LETTER_COLUMNS)
      .eq('from_id', meId)
      .order('deliver_at', { ascending: false })
      .range(offset, offset + PAGE_SIZE)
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
    <div className="flex flex-col gap-5">
      <ReachOutHeader />

      <div className="card flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">Our little mailbox</h2>
          <p className="text-sm text-ink-soft">
            Write a letter and pick when it arrives. Sealed letters stay locked until delivery time.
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

      {upcoming.length > 0 && (
        <section className="card flex flex-col gap-3">
          <h2 className="text-xl font-semibold">On the way</h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            {upcoming.map((u) => (
              <li key={u.id} className="flex items-center gap-3 rounded-2xl bg-card2 px-4 py-4">
                <span aria-hidden="true" className="text-3xl leading-none">
                  ✉️
                </span>
                <div>
                  <p className="font-heading text-base font-semibold">Sealed letter from {otherName}</p>
                  <p className="text-sm text-ink-soft">
                    Arrives {whenPhrase(u.deliver_at, timeZone)} · {formatShortDate(u.deliver_at, timeZone)}
                  </p>
                </div>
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
            <ul className="flex flex-col gap-4">
              {inbox.map((l) => {
                if (!l.opened_at) {
                  const waitingTogether = Boolean(l.open_together && !otherOnline)
                  return (
                    <li
                      key={l.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-card bg-card2 p-5 shadow-soft"
                    >
                      <div className="flex items-center gap-3">
                        <span aria-hidden="true" className="wax-seal shrink-0">
                          {l.seal_initial ? (
                            <span className="font-hand text-xl font-bold leading-none text-on-primary">
                              {l.seal_initial}
                            </span>
                          ) : (
                            '💌'
                          )}
                        </span>
                        <div>
                          <p className="font-heading text-lg font-semibold">
                            A letter from {otherName} has arrived!
                          </p>
                          <p className="text-sm text-ink-soft">
                            Delivered {whenLabel(l.deliver_at, timeZone)}
                            {l.open_together ? ' · ✨ Open together' : ''}
                          </p>
                          {waitingTogether && (
                            <p className="mt-1 text-xs font-semibold text-ink-soft">
                              Saving your spot until {otherName} gets here so you can break the seal together ☁️
                            </p>
                          )}
                        </div>
                      </div>
                      {waitingTogether ? (
                        <button type="button" disabled className="btn-primary !min-h-[44px]">
                          Saving spot for {otherName}…
                        </button>
                      ) : (
                        <WaxSealHold
                          initial={l.seal_initial}
                          size="sm"
                          disabled={busy}
                          label={l.open_together ? 'Open together 💌' : 'Open letter 💌'}
                          hint={l.seal_initial ? 'hold or tap to break seal' : undefined}
                          onComplete={() => void openLetter(l)}
                        />
                      )}
                    </li>
                  )
                }

                return (
                  <li
                    key={l.id}
                    className={`${stationeryClassFor(l.stationery)} stationery-paper ${
                      justOpenedId === l.id ? 'envelope-open' : ''
                    } flex flex-col gap-3 rounded-card p-5 shadow-soft`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2 text-xs text-ink-soft">
                      <div className="flex flex-col">
                        <span className="font-semibold text-ink">From {otherName}</span>
                        <span>Delivered {whenLabel(l.deliver_at, timeZone)}</span>
                      </div>
                      <span className="letter-postmark" aria-label={`${postmarkAgoLabel(l.created_at, timeZone)}, from the corner`}>
                        <span>{postmarkAgoLabel(l.created_at, timeZone)}</span>
                        <span className="text-xs">🐾 from the corner</span>
                      </span>
                    </div>
                    <p className="font-hand whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-2xl leading-relaxed text-ink">
                      <LinkedText text={l.body} />
                    </p>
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
                      {l.open_together ? ' · ✨ Open together' : ''}
                    </p>
                    <p className="text-xs text-ink-soft">
                      {isDelivered
                        ? `Delivered ${whenLabel(l.deliver_at, timeZone)}`
                        : `Arrives ${whenPhrase(l.deliver_at, timeZone)} (${formatShortDate(l.deliver_at, timeZone)})`}
                    </p>
                  </div>
                  <span className="rounded-full bg-card2 px-3 py-1 text-xs font-semibold text-ink">
                    {l.opened_at
                      ? `✓ Opened ${whenLabel(l.opened_at, timeZone)}`
                      : isDelivered
                        ? 'Waiting to be opened'
                        : 'Sealed in the post'}
                  </span>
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

      <Sheet
        open={composeOpen}
        onClose={() => setComposeOpen(false)}
        title="Write a letter"
        autoFocusField={false}
      >
        <form onSubmit={sendLetter} className="flex flex-col gap-4">
          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm font-semibold">Letter paper</legend>
            <div className="flex flex-wrap gap-2">
              {STATIONERY_THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={stationery === t.id}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setStationery(t.id)}
                  className={`min-h-[44px] rounded-full px-4 text-sm font-semibold transition-transform active:scale-95 ${
                    t.className
                  } ${stationery === t.id ? 'ring-2 ring-primary' : ''}`}
                >
                  {stationeryLabelFor(t, corner?.pet?.name)}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm font-semibold">When should it arrive?</legend>
            <div className="flex flex-wrap gap-2">
              {presets.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={deliveryMode === p.id}
                  onClick={() => setDeliveryMode(p.id)}
                  className={`btn-soft !min-h-[44px] !px-4 text-sm ${
                    deliveryMode === p.id ? '!bg-primary !text-on-primary' : ''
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
                className={`btn-soft !min-h-[44px] !px-4 text-sm ${
                  deliveryMode === 'custom' ? '!bg-primary !text-on-primary' : ''
                }`}
              >
                Pick date &amp; time
              </button>
            </div>
            {deliveryMode !== 'custom' && (
              <p className="text-xs text-ink-soft">
                {presets.find((p) => p.id === deliveryMode)?.hint}
              </p>
            )}
            {deliveryMode === 'custom' && (
              <CozyDateTimePicker
                value={customDelivery}
                timeZone={timeZone}
                onChange={setCustomDelivery}
              />
            )}
          </fieldset>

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

          <div
            ref={letterBoxRef}
            data-typing-box="true"
            className={`${stationeryClassFor(stationery)} stationery-paper scroll-panel rounded-2xl p-4`}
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
                  className="field font-hand min-h-[160px] bg-transparent text-2xl leading-relaxed"
                  maxLength={4000}
                  required
                  placeholder={letterFocused ? `Dear ${otherName}, …` : ''}
                  value={body}
                  onFocus={() => setLetterFocused(true)}
                  onBlur={() => setLetterFocused(false)}
                  onChange={(e) => setBody(e.target.value)}
                />
              </div>
            </label>
            <p className="mt-1 text-right text-xs text-ink-soft">{body.length} / 4000</p>
          </div>

          <label className="flex flex-col gap-1 text-sm font-semibold">
            Tuck in a photo (optional)
            <input
              type="file"
              accept="image/*"
              onChange={onPickPhoto}
              className="field py-2 text-sm"
            />
          </label>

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
