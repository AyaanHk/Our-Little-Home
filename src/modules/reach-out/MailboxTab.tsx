import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useCornerData } from '../../app/CornerData'
import { useToast } from '../../app/Toast'
import { CozyDateTimePicker } from '../../components/CozyDateTimePicker'
import { EmptyState } from '../../components/EmptyState'
import { LoadError } from '../../components/LoadError'
import { Sheet } from '../../components/Sheet'
import { SignedImage } from '../../components/SignedImage'
import { SAVE_PROBLEM } from '../../lib/errors'
import { ImageError, compressImage } from '../../lib/image'
import { preferredName } from '../../lib/names'
import { sendPushNotice } from '../../lib/notifications'
import { PATHS } from '../../lib/paths'
import {
  STATIONERY_THEMES,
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
import { supabase } from '../../lib/supabase'
import { formatShortDate, whenLabel, whenPhrase } from '../../lib/time'
import { useLoad } from '../../lib/useLoad'
import { softHaptic } from '../../lib/world'

interface MailboxData {
  letters: LetterRow[]
  upcoming: UpcomingLetterRow[]
}

export function MailboxTab() {
  const { profile, other } = useAuth()
  const { data: corner, refresh, realtimeTick } = useCornerData()
  const { show } = useToast()

  const meId = profile?.id ?? ''
  const timeZone = profile?.timezone ?? 'UTC'

  const [composeOpen, setComposeOpen] = useState(false)
  const [stationery, setStationery] = useState<StationeryTheme>('cream')
  const [deliveryMode, setDeliveryMode] = useState<string>('later-today')
  const [customDelivery, setCustomDelivery] = useState<LocalDateTime>(() => earliestCustomDelivery(timeZone))
  const [body, setBody] = useState('')
  const [letterFocused, setLetterFocused] = useState(false)
  const letterBoxRef = useRef<HTMLDivElement>(null)
  const [photoFile, setPhotoFile] = useState<File | null>(null)
  const [formError, setFormError] = useState('')
  const [justOpenedId, setJustOpenedId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const loaded = useLoad<MailboxData>(
    async () => {
      if (!meId) return { letters: [], upcoming: [] }
      const [lettersRes, upcomingRes] = await Promise.all([
        supabase
          .from('letters')
          .select('id, created_at, from_id, to_id, body, photo_path, stationery, deliver_at, opened_at')
          .order('deliver_at', { ascending: false })
          .limit(40),
        supabase.rpc('upcoming_letters'),
      ])
      if (lettersRes.error) throw lettersRes.error
      return {
        letters: (lettersRes.data ?? []) as LetterRow[],
        upcoming: ((upcomingRes.data ?? []) as UpcomingLetterRow[]).sort(
          (a, b) => Date.parse(a.deliver_at) - Date.parse(b.deliver_at),
        ),
      }
    },
    `mailbox|${meId}`,
  )

  useEffect(() => {
    if (realtimeTick > 0) void loaded.reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [realtimeTick])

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

  const presets = useMemo(() => letterDeliveryPresets(timeZone), [timeZone])

  if (!profile) return null
  if (loaded.failed && !loaded.data) return <LoadError onRetry={() => void loaded.reload()} />

  const otherName = preferredName(other, 'the other person')
  const myName = preferredName(profile, 'You')
  const letters = loaded.data?.letters ?? []
  const upcoming = loaded.data?.upcoming ?? []

  const inbox = letters.filter((l) => l.to_id === profile.id)
  const sent = letters.filter((l) => l.from_id === profile.id)

  function onPickPhoto(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] ?? null
    setPhotoFile(file)
    setFormError('')
  }

  async function sendLetter(e: FormEvent) {
    e.preventDefault()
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
      const freshPresets = letterDeliveryPresets(timeZone)
      const chosen = freshPresets.find((p) => p.id === deliveryMode) ?? freshPresets[0]
      deliverIso = chosen.iso
    }

    setFormError('')
    setBusy(true)
    let uploadedPath: string | null = null

    try {
      if (photoFile) {
        const compressed = await compressImage(photoFile)
        const id = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(16).slice(2)}`
        const path = `letters/${profile.id}/${id}.webp`
        const { error: uploadErr } = await supabase.storage
          .from('memories')
          .upload(path, compressed, { contentType: 'image/webp', upsert: false })
        if (uploadErr) {
          setFormError(SAVE_PROBLEM)
          setBusy(false)
          return
        }
        uploadedPath = path
      }

      const { error } = await supabase.from('letters').insert({
        to_id: other.id,
        body: cleanedBody,
        stationery,
        photo_path: uploadedPath,
        deliver_at: deliverIso,
      })

      if (error) {
        if (uploadedPath) {
          await supabase.storage.from('memories').remove([uploadedPath])
        }
        setFormError(SAVE_PROBLEM)
        setBusy(false)
        return
      }

      softHaptic()
      setBody('')
      setPhotoFile(null)
      setCustomDelivery(earliestCustomDelivery(timeZone))
      setComposeOpen(false)
      show({ message: `Letter sealed and posted for ${otherName} ✉️` })
      // Spoiler-free notification: never includes letter body or photo path.
      void sendPushNotice({
        type: 'letters',
        title: 'New mail on the way ✉️',
        body: `${myName} popped a sealed letter into the post for you.`,
        url: PATHS.mailbox,
      })
      await Promise.all([loaded.reload(), refresh()])
    } catch (err) {
      if (uploadedPath) {
        await supabase.storage.from('memories').remove([uploadedPath])
      }
      setFormError(err instanceof ImageError ? err.message : SAVE_PROBLEM)
    } finally {
      setBusy(false)
    }
  }

  async function openLetter(l: LetterRow) {
    if (busy) return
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
    setJustOpenedId(l.id)
    await Promise.all([loaded.reload(), refresh()])
  }

  return (
    <div className="flex flex-col gap-5">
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
          <EmptyState title="Mailbox is quiet right now">
            When a letter from {otherName} arrives, it will wait here with its seal intact.
          </EmptyState>
        ) : (
          <ul className="flex flex-col gap-4">
            {inbox.map((l) => {
              if (!l.opened_at) {
                return (
                  <li
                    key={l.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-card bg-card2 p-5 shadow-soft"
                  >
                    <div className="flex items-center gap-3">
                      <span aria-hidden="true" className="text-3xl leading-none">
                        💌
                      </span>
                      <div>
                        <p className="font-heading text-lg font-semibold">A letter from {otherName} has arrived!</p>
                        <p className="text-sm text-ink-soft">
                          Delivered {whenLabel(l.deliver_at, timeZone)}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void openLetter(l)}
                      className="btn-primary"
                    >
                      Open letter 💌
                    </button>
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
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-soft">
                    <span className="font-semibold">From {otherName}</span>
                    <span>Delivered {whenLabel(l.deliver_at, timeZone)}</span>
                  </div>
                  <p className="font-hand whitespace-pre-wrap break-words text-2xl leading-relaxed text-ink">
                    {l.body}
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
                    <p className="truncate font-semibold text-ink">To {otherName}</p>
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
            {deliveryMode === 'custom' && (
              <CozyDateTimePicker
                value={customDelivery}
                timeZone={timeZone}
                onChange={setCustomDelivery}
              />
            )}
          </fieldset>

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
                    className="font-hand pointer-events-none absolute left-4 top-2.5 text-2xl leading-relaxed text-ink-soft"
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

          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy} className="btn-primary">
              {busy ? 'Sealing…' : 'Seal & send ✉️'}
            </button>
            <button type="button" disabled={busy} onClick={() => setComposeOpen(false)} className="btn-soft">
              Cancel
            </button>
          </div>
        </form>
      </Sheet>
    </div>
  )
}
