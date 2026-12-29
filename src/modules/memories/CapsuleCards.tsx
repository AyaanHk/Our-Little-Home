import { useRef, useState } from 'react'
import {
  canModifyCapsule,
  canUnsealCapsule,
  capsuleEditMinutesLeft,
  countdownLabel,
  type CapsuleRecipient,
  type CapsuleRow,
  type UpcomingCapsuleRow,
} from '../../lib/memories'
import { dayOfUsForDate, formatShortDateWithYearIfDifferent } from '../../lib/time'
import { softHaptic } from '../../lib/world'

const DAY_MS = 86_400_000
const HOLD_UNSEAL_MS = 600

interface WaxHeartUnsealButtonProps {
  disabled: boolean
  onUnseal: () => void
}

/** #2: Press-and-hold wax heart button (also activates cleanly on normal click / Enter / Space for accessibility). */
function WaxHeartUnsealButton({ disabled, onUnseal }: WaxHeartUnsealButtonProps) {
  const [holding, setHolding] = useState(false)
  const holdTimerRef = useRef<number | null>(null)
  const holdFiredRef = useRef(false)

  function cancelHold() {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current)
      holdTimerRef.current = null
    }
    setHolding(false)
  }

  function startHold() {
    if (disabled) return
    holdFiredRef.current = false
    setHolding(true)
    softHaptic()
    if (holdTimerRef.current !== null) window.clearTimeout(holdTimerRef.current)
    holdTimerRef.current = window.setTimeout(() => {
      holdTimerRef.current = null
      holdFiredRef.current = true
      setHolding(false)
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate([15, 30, 22])
      }
      onUnseal()
    }, HOLD_UNSEAL_MS)
  }

  return (
    <button
      type="button"
      disabled={disabled}
      onPointerDown={startHold}
      onPointerUp={cancelHold}
      onPointerLeave={cancelHold}
      onPointerCancel={cancelHold}
      onClick={() => {
        if (holdFiredRef.current) {
          holdFiredRef.current = false
          return
        }
        onUnseal()
      }}
      className={`wax-heart-btn btn-primary min-h-[44px] self-start ${holding ? 'wax-heart-holding' : ''}`}
    >
      <span aria-hidden="true" className="wax-heart-icon">
        {holding ? '💓' : '💗'}
      </span>
      <span>{holding ? 'Breaking the seal…' : 'Unseal capsule ✨'}</span>
    </button>
  )
}

interface ReadyCapsulesSectionProps {
  capsules: CapsuleRow[]
  meId: string
  myRole: 'a' | 'b'
  otherName: string
  otherOnline: boolean
  timeZone: string
  busy: boolean
  recipientLabel: (to: CapsuleRecipient) => string
  onUnseal: (cap: CapsuleRow) => void
}

export function ReadyCapsulesSection({
  capsules,
  meId,
  myRole,
  otherName,
  otherOnline,
  timeZone,
  busy,
  recipientLabel,
  onUnseal,
}: ReadyCapsulesSectionProps) {
  if (capsules.length === 0) return null
  return (
    <section aria-label="Ready to open" className="flex flex-col gap-3">
      <h3 className="font-heading text-lg font-semibold text-ink">Ready to open ✨</h3>
      {capsules.map((cap) => {
        const fromMe = cap.author_id === meId
        const canOpen = canUnsealCapsule(cap, meId, myRole)
        const openTogether = cap.to === 'both' && otherOnline && canOpen
        return (
          <article
            key={cap.id}
            className={`capsule-ready card flex flex-col gap-3 ${openTogether ? 'presence-glow' : ''}`}
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-primary">
                  {recipientLabel(cap.to)} · {fromMe ? 'Sealed by you' : `Sealed by ${otherName}`}
                </p>
                <h4 className="font-heading text-xl font-semibold text-ink">
                  {cap.title || 'A time capsule is ready'}
                </h4>
                <p className="text-xs text-ink-soft">
                  Unlocked {formatShortDateWithYearIfDifferent(cap.unlock_at, timeZone)}
                </p>
                {openTogether && (
                  <p className="mt-1 text-xs font-semibold text-primary">
                    You&apos;re both here — open together ✨
                  </p>
                )}
              </div>
              <span aria-hidden="true" className="text-3xl">
                {canOpen ? '✨' : '🎀'}
              </span>
            </div>

            {canOpen ? (
              <WaxHeartUnsealButton disabled={busy} onUnseal={() => onUnseal(cap)} />
            ) : (
              <p className="text-sm font-semibold text-ink-soft">
                Saving your spot until {otherName} opens it ☁️
              </p>
            )}
          </article>
        )
      })}
    </section>
  )
}

interface LockedCapsulesSectionProps {
  ownLocked: CapsuleRow[]
  otherLocked: UpcomingCapsuleRow[]
  meId: string
  otherName: string
  petName: string
  timeZone: string
  nowDate: Date
  busy: boolean
  confirmDeleteId: string | null
  recipientLabel: (to: CapsuleRecipient) => string
  onEdit: (cap: CapsuleRow) => void
  onAskDelete: (id: string | null) => void
  onConfirmDelete: (cap: CapsuleRow) => void
}

function VaultGuardPup({ unlockIso, petName, nowDate }: { unlockIso: string; petName: string; nowDate: Date }) {
  const diffMs = Date.parse(unlockIso) - nowDate.getTime()
  const almostHere = Number.isFinite(diffMs) && diffMs > 0 && diffMs <= DAY_MS
  return (
    <p className="vault-guard-pup inline-flex items-center gap-1.5 self-start rounded-full px-2.5 py-0.5 text-xs font-medium text-ink-soft">
      <span aria-hidden="true">{almostHere ? '🐶' : '💤'}</span>
      <span>
        {almostHere
          ? `${petName} perked up — almost time! ✨`
          : `Shh… ${petName} is guarding it with a whole nap.`}
      </span>
    </p>
  )
}

export function LockedCapsulesSection({
  ownLocked,
  otherLocked,
  meId,
  otherName,
  petName,
  timeZone,
  nowDate,
  busy,
  confirmDeleteId,
  recipientLabel,
  onEdit,
  onAskDelete,
  onConfirmDelete,
}: LockedCapsulesSectionProps) {
  if (ownLocked.length === 0 && otherLocked.length === 0) return null
  return (
    <section aria-label="Locked countdowns" className="flex flex-col gap-3">
      <h3 className="font-heading text-lg font-semibold text-ink">Locked countdowns 🔒</h3>
      <div className="grid gap-3 md:grid-cols-2">
        {ownLocked.map((cap) => {
          const editable = canModifyCapsule(cap, meId, nowDate)
          const minsLeft = editable ? capsuleEditMinutesLeft(cap.created_at, nowDate) : 0
          return (
            <article key={cap.id} className="card flex flex-col gap-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-ink-soft">
                    {recipientLabel(cap.to)} · Sealed by you
                  </p>
                  <p className="font-heading text-base font-semibold text-ink">
                    {cap.title || 'Sealed time capsule'}
                  </p>
                  <p className="text-sm font-semibold text-primary">
                    {countdownLabel(cap.unlock_at, nowDate)}
                  </p>
                  <p className="text-xs text-ink-soft">
                    Opens {formatShortDateWithYearIfDifferent(cap.unlock_at, timeZone, nowDate)}
                  </p>
                </div>
                <span aria-hidden="true" className="text-2xl">
                  🔒
                </span>
              </div>
              <VaultGuardPup unlockIso={cap.unlock_at} petName={petName} nowDate={nowDate} />
              <div className="flex flex-wrap gap-2 pt-1">
                {cap.photo_path && <span className="chip text-xs">📷 Photo tucked in</span>}
                {cap.voice_path && <span className="chip text-xs">🎙️ Voice clip tucked in</span>}
              </div>
              {editable ? (
                <>
                  <p className="text-xs font-semibold text-ink-soft">
                    Editable for {minsLeft} {minsLeft === 1 ? 'min' : 'mins'}
                  </p>
                  {confirmDeleteId === cap.id ? (
                    <div className="mt-1 flex flex-wrap items-center gap-2 rounded-xl bg-bg p-2.5 text-sm">
                      <span className="text-ink-soft">Delete before unlock?</span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onConfirmDelete(cap)}
                        className="btn-primary !min-h-[44px] !px-3 text-xs"
                      >
                        Yes, delete
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onAskDelete(null)}
                        className="btn-soft !min-h-[44px] !px-3 text-xs"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <div className="mt-1 flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onEdit(cap)}
                        className="btn-soft !min-h-[44px] !px-3.5 text-xs"
                      >
                        Edit capsule
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onAskDelete(cap.id)}
                        className="btn-soft !min-h-[44px] !px-3.5 text-xs"
                      >
                        Delete sealed capsule
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <p className="pt-1 text-xs text-ink-soft">Sealed until unlock 🔒</p>
              )}
            </article>
          )
        })}

        {otherLocked.map((u) => (
          <article key={u.id} className="card flex flex-col gap-2">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-xs font-semibold text-ink-soft">
                  From {u.author_id === meId ? 'you' : otherName}
                </p>
                <p className="font-heading text-base font-semibold text-ink">Mystery capsule</p>
                <p className="text-sm font-semibold text-primary">
                  {countdownLabel(u.unlock_at, nowDate)}
                </p>
                <p className="text-xs text-ink-soft">
                  Opens {formatShortDateWithYearIfDifferent(u.unlock_at, timeZone, nowDate)}
                </p>
              </div>
              <span aria-hidden="true" className="text-2xl">
                🔒
              </span>
            </div>
            <VaultGuardPup unlockIso={u.unlock_at} petName={petName} nowDate={nowDate} />
          </article>
        ))}
      </div>
    </section>
  )
}

interface ArchiveCapsulesSectionProps {
  capsules: CapsuleRow[]
  hasMore: boolean
  loadingMore: boolean
  meId: string
  otherName: string
  timeZone: string
  startDate?: string | null
  recipientLabel: (to: CapsuleRecipient) => string
  onOpen: (cap: CapsuleRow) => void
  onLoadMore: () => void
}

export function ArchiveCapsulesSection({
  capsules,
  hasMore,
  loadingMore,
  meId,
  otherName,
  timeZone,
  startDate,
  recipientLabel,
  onOpen,
  onLoadMore,
}: ArchiveCapsulesSectionProps) {
  if (capsules.length === 0) return null
  return (
    <section aria-label="Opened archive" className="flex flex-col gap-3">
      <h3 className="font-heading text-lg font-semibold text-ink">Opened archive 🔮</h3>
      <div className="grid gap-3 sm:grid-cols-2">
        {capsules.map((cap) => {
          const fromMe = cap.author_id === meId
          const dayNum = dayOfUsForDate(startDate, cap.created_at, timeZone)
          return (
            <button
              key={cap.id}
              type="button"
              onClick={() => onOpen(cap)}
              className="capsule-archive-card card flex min-h-[112px] w-full flex-col gap-2 text-left transition-transform active:scale-[0.99]"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="text-xs font-semibold text-ink-soft">
                  {fromMe ? 'Sealed by you' : `Sealed by ${otherName}`} · {recipientLabel(cap.to)}
                </p>
                <span className="chip shrink-0 text-xs">
                  Opened {formatShortDateWithYearIfDifferent(cap.opened_at ?? cap.unlock_at, timeZone)}
                </span>
              </div>

              <h4 className="font-heading text-base font-semibold leading-snug text-ink">
                {cap.title || 'Opened capsule'}
              </h4>

              <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  {dayNum !== null && (
                    <span className="day-of-us-stamp rounded-full px-2 py-0.5 text-[11px] font-semibold text-ink-soft">
                      Day {dayNum}
                    </span>
                  )}
                  {cap.photo_path && (
                    <span className="rounded-full border border-line bg-bg px-2 py-0.5 text-xs font-semibold text-ink-soft">
                      📷 Photo
                    </span>
                  )}
                  {cap.voice_path && (
                    <span className="rounded-full border border-line bg-bg px-2 py-0.5 text-xs font-semibold text-ink-soft">
                      🎙️ Voice
                    </span>
                  )}
                </div>
                <span className="ml-auto text-xs font-semibold text-primary">Tap to read ✨</span>
              </div>
            </button>
          )
        })}
      </div>

      {hasMore && (
        <button
          type="button"
          disabled={loadingMore}
          onClick={onLoadMore}
          className="btn-soft min-h-[44px] self-center text-sm"
        >
          {loadingMore ? 'Loading older capsules…' : 'Load more'}
        </button>
      )}
    </section>
  )
}
