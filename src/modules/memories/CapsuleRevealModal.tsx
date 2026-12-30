import { LinkedText } from '../../components/LinkedText'
import { ReactionBar } from '../../components/ReactionBar'
import { Sheet } from '../../components/Sheet'
import { SignedImage } from '../../components/SignedImage'
import type { CapsuleRow } from '../../lib/memories'
import { dayOfUsForDate, formatShortDateWithYearIfDifferent } from '../../lib/time'

interface CapsuleRevealModalProps {
  capsule: CapsuleRow | null
  justUnsealed: boolean
  meId: string
  otherName: string
  recipientLabel: string
  timeZone: string
  startDate?: string | null
  audioUrl?: string
  audioLoading: boolean
  onLoadAudio: (cap: CapsuleRow, isRetry?: boolean) => void
  onClose: () => void
}

export function CapsuleRevealModal({
  capsule,
  justUnsealed,
  meId,
  otherName,
  recipientLabel,
  timeZone,
  startDate,
  audioUrl,
  audioLoading,
  onLoadAudio,
  onClose,
}: CapsuleRevealModalProps) {
  const sealedDayNum = capsule ? dayOfUsForDate(startDate, capsule.created_at, timeZone) : null

  return (
    <Sheet
      open={Boolean(capsule)}
      onClose={onClose}
      title={capsule?.title || 'Time capsule'}
      autoFocusField={false}
      size={capsule?.photo_path ? 'media' : 'default'}
    >
      {capsule && (
        <div className={`capsule-popup-body flex flex-col gap-4 ${justUnsealed ? 'capsule-reveal' : ''}`}>
          <div className="flex flex-wrap items-center gap-2">
            {justUnsealed && (
              <div className="capsule-unsealed-pill rounded-full px-3.5 py-1 text-xs font-semibold text-ink">
                ✨ Time capsule unsealed!
              </div>
            )}
            {sealedDayNum !== null && (
              <span className="day-of-us-stamp rounded-full px-2.5 py-0.5 text-xs font-semibold text-ink-soft">
                Sealed on Day {sealedDayNum} of us
              </span>
            )}
          </div>

          <p className="text-xs font-semibold text-ink-soft">
            {capsule.author_id === meId ? 'Sealed by you' : `Sealed by ${otherName}`} · {recipientLabel} · Opened{' '}
            {formatShortDateWithYearIfDifferent(capsule.opened_at ?? capsule.unlock_at, timeZone)}
          </p>

          {capsule.body && (
            <div className="capsule-letter-box rounded-2xl p-4">
              <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] font-hand text-2xl leading-relaxed text-ink">
                <LinkedText text={capsule.body} />
              </p>
            </div>
          )}

          {capsule.photo_path && (
            <SignedImage
              bucket="memories"
              path={capsule.photo_path}
              alt={capsule.title || 'Time capsule photo'}
              fit="contain"
              expandable
              downloadName={`capsule-${capsule.id.slice(0, 8)}.webp`}
            />
          )}

          {capsule.voice_path && (
            <div className="rounded-2xl bg-bg p-3">
              {audioUrl ? (
                <audio
                  controls
                  src={audioUrl}
                  aria-label={`Voice message in ${capsule.title || 'capsule'}`}
                  className="w-full"
                  onError={() => onLoadAudio(capsule, true)}
                />
              ) : (
                <button
                  type="button"
                  disabled={audioLoading}
                  onClick={() => onLoadAudio(capsule)}
                  className="btn-soft min-h-[44px] text-sm"
                >
                  {audioLoading ? 'Loading voice clip…' : '🎙️ Play voice clip'}
                </button>
              )}
            </div>
          )}

          <div className="border-t border-line pt-2">
            <ReactionBar targetTable="capsules" targetId={capsule.id} />
          </div>

          <button type="button" onClick={onClose} className="btn-primary min-h-[44px] self-end">
            {justUnsealed ? 'Keep in archive ✨' : 'Close'}
          </button>
        </div>
      )}
    </Sheet>
  )
}
