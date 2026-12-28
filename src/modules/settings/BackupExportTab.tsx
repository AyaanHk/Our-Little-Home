import { useState } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useToast } from '../../app/Toast'
import {
  getLastExportedAt,
  isExportReminderDue,
  runFullExport,
  setLastExportedAt,
  type ExportManifest,
  type ExportProgress,
} from '../../lib/exportZip'
import { preferredName } from '../../lib/names'
import { supabase } from '../../lib/supabase'
import { formatShortDate } from '../../lib/time'

export function BackupExportTab() {
  const { profile } = useAuth()
  const toast = useToast()
  const meId = profile?.id ?? ''
  const tz = profile?.timezone ?? 'UTC'

  const [lastExported, setLastExported] = useState<string | null>(() => (meId ? getLastExportedAt(meId) : null))
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<ExportProgress | null>(null)
  const [manifest, setManifest] = useState<ExportManifest | null>(null)
  const [errorMsg, setErrorMsg] = useState('')

  if (!profile) return null

  const reminderDue = isExportReminderDue(lastExported)

  async function handleExport() {
    if (!profile || busy) return
    setBusy(true)
    setErrorMsg('')
    setManifest(null)
    setProgress({ phase: 'tables', tablesDone: 0, tablesTotal: 32, mediaDone: 0, mediaTotal: 0 })

    try {
      const result = await runFullExport(
        supabase,
        {
          id: profile.id,
          role: profile.role,
          displayName: preferredName(profile, profile.display_name),
        },
        { onProgress: (p) => setProgress(p) },
      )

      const url = URL.createObjectURL(result.blob)
      const a = document.createElement('a')
      a.href = url
      a.download = result.filename
      document.body.appendChild(a)
      a.click()
      a.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)

      setLastExportedAt(profile.id, result.manifest.exportedAt)
      setLastExported(result.manifest.exportedAt)
      setManifest(result.manifest)
      toast.show({ message: 'Backup ZIP downloaded safely! 💾💗' })
    } catch {
      setErrorMsg("Couldn't create the backup right now. Please try again when you're online.")
    } finally {
      setBusy(false)
    }
  }

  const totalSteps =
    progress && progress.phase === 'media'
      ? Math.max(1, progress.mediaTotal)
      : Math.max(1, progress?.tablesTotal ?? 32)
  const doneSteps =
    progress && progress.phase === 'media'
      ? progress.mediaDone
      : progress?.phase === 'zip' || progress?.phase === 'done'
        ? totalSteps
        : progress?.tablesDone ?? 0
  const pct = Math.max(0, Math.min(100, Math.round((doneSteps / totalSteps) * 100)))

  return (
    <div className="flex flex-col gap-4">
      {reminderDue && (
        <section role="status" className="offline-banner-pill">
          <p className="text-sm font-semibold">
            {lastExported
              ? `It's been over 30 days since your last backup (${formatShortDate(lastExported, tz)}).`
              : 'You haven’t downloaded a backup yet — saving a copy once a month keeps every memory extra safe! 💾'}
          </p>
        </section>
      )}

      <section className="card flex flex-col gap-3">
        <div>
          <h2 className="font-heading text-xl font-semibold">Export everything (.zip)</h2>
          <p className="text-sm text-ink-soft">
            Download a neat ZIP containing JSON copies of your tables, a <code>manifest.json</code> summary, and your
            photos &amp; voice notes.
          </p>
        </div>

        <p className="rounded-2xl bg-card2 px-3.5 py-2.5 text-xs leading-relaxed text-ink-soft">
          <strong className="text-ink">Privacy protected:</strong> Sealed future letters/capsules and hidden partner
          wishes stay private and are excluded until they unlock/reveal.
        </p>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-soft">
          <span>
            Last exported:{' '}
            <strong className="text-ink">
              {lastExported ? formatShortDate(lastExported, tz) : 'Never on this device'}
            </strong>
          </span>
        </div>

        {progress && busy && (
          <div className="flex flex-col gap-1.5" role="status" aria-live="polite">
            <div className="flex items-center justify-between text-xs font-semibold text-ink-soft">
              <span>
                {progress.phase === 'tables'
                  ? `Reading tables (${progress.tablesDone}/${progress.tablesTotal})…`
                  : progress.phase === 'media'
                    ? `Downloading photos & voice notes (${progress.mediaDone}/${progress.mediaTotal})…`
                    : 'Packaging your ZIP file…'}
              </span>
              <span>{pct}%</span>
            </div>
            <div className="pet-meter-track h-2.5 w-full overflow-hidden rounded-full">
              <div className="h-full rounded-full bg-primary transition-all duration-200" style={{ width: `${pct}%` }} />
            </div>
          </div>
        )}

        {errorMsg && (
          <p role="alert" className="text-sm font-semibold text-primary">
            {errorMsg}
          </p>
        )}

        <button
          type="button"
          disabled={busy}
          onClick={() => void handleExport()}
          className="btn-primary self-start !min-h-[48px]"
        >
          {busy ? 'Creating backup…' : 'Download full backup (.zip)'}
        </button>

        {manifest && (
          <div className="flex flex-col gap-2 rounded-2xl bg-done p-3.5 text-xs text-ink">
            <p className="font-heading text-sm font-semibold">Backup ready ✨</p>
            <p>
              Saved <strong>{Object.values(manifest.tableCounts).reduce((a, b) => a + b, 0).toLocaleString()}</strong>{' '}
              records and <strong>{manifest.mediaDownloaded}</strong> / {manifest.mediaCount} media files.
            </p>
            {manifest.skippedFiles.length > 0 && (
              <p className="text-ink-soft">
                Skipped {manifest.skippedFiles.length} unavailable file(s) (for example, expired 24-hour selfies).
              </p>
            )}
          </div>
        )}
      </section>

      <details className="card group">
        <summary className="cursor-pointer font-heading text-base font-semibold text-ink">
          How to restore from a backup
        </summary>
        <ol className="mt-3 flex list-decimal flex-col gap-2 pl-5 text-sm leading-relaxed text-ink-soft">
          <li>Unzip the downloaded <code>our-little-home-backup-YYYY-MM-DD.zip</code> archive on your computer.</li>
          <li>Open <code>manifest.json</code> to verify the version, export date, and record counts per table.</li>
          <li>
            Your readable text keepsakes (notes, timeline milestones, letters, wishes, mood history, surprises, badges)
            are inside <code>data/*.json</code> and can be imported back into Supabase Table Editor or via SQL if you
            ever start a fresh project.
          </li>
          <li>
            Your photos and voice notes live inside <code>media/selfies/</code>, <code>media/memories/</code>, and{' '}
            <code>media/voice/</code>, matching their original Storage paths so you can re-upload them straight back
            into the same private buckets.
          </li>
        </ol>
      </details>
    </div>
  )
}
