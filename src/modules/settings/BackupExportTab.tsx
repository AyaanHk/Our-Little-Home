import { useState } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useToast } from '../../app/Toast'
import {
  EXPORT_TABLES,
  MEMORIES_EXPORT_TABLES,
  getLastExportedAt,
  getLastMemoriesExportedAt,
  isExportReminderDue,
  runFullExport,
  runMemoriesExport,
  setLastExportedAt,
  setLastMemoriesExportedAt,
  type ExportManifest,
  type ExportProgress,
  type MemoriesExportSummary,
} from '../../lib/exportZip'
import { preferredName } from '../../lib/names'
import { supabase } from '../../lib/supabase'
import { daysOfUs, formatShortDate } from '../../lib/time'

type BusyMode = null | 'memories' | 'backup'

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function getProgressPercent(progress: ExportProgress | null, fallbackTotal: number): number {
  const totalSteps =
    progress && progress.phase === 'media'
      ? Math.max(1, progress.mediaTotal)
      : Math.max(1, progress?.tablesTotal ?? fallbackTotal)
  const doneSteps =
    progress && progress.phase === 'media'
      ? progress.mediaDone
      : progress?.phase === 'zip' || progress?.phase === 'done'
        ? totalSteps
        : progress?.tablesDone ?? 0
  return Math.max(0, Math.min(100, Math.round((doneSteps / totalSteps) * 100)))
}

export function BackupExportTab() {
  const { profile, settings } = useAuth()
  const toast = useToast()
  const meId = profile?.id ?? ''
  const tz = profile?.timezone ?? 'UTC'
  const currentDays = settings?.start_date && profile ? daysOfUs(settings.start_date, tz) : null

  const [lastMemoriesExported, setLastMemoriesExported] = useState<string | null>(() =>
    meId ? getLastMemoriesExportedAt(meId) : null,
  )
  const [lastExported, setLastExported] = useState<string | null>(() => (meId ? getLastExportedAt(meId) : null))
  const [busyMode, setBusyMode] = useState<BusyMode>(null)

  const [memoriesProgress, setMemoriesProgress] = useState<ExportProgress | null>(null)
  const [memoriesSummary, setMemoriesSummary] = useState<MemoriesExportSummary | null>(null)
  const [memoriesError, setMemoriesError] = useState('')

  const [backupProgress, setBackupProgress] = useState<ExportProgress | null>(null)
  const [manifest, setManifest] = useState<ExportManifest | null>(null)
  const [backupError, setBackupError] = useState('')

  if (!profile) return null

  const reminderDue = isExportReminderDue(lastExported)
  const busy = busyMode !== null

  async function handleMemoriesExport() {
    if (!profile || busyMode !== null) return
    setBusyMode('memories')
    setMemoriesError('')
    setMemoriesSummary(null)
    setMemoriesProgress({
      phase: 'tables',
      tablesDone: 0,
      tablesTotal: MEMORIES_EXPORT_TABLES.length + 1,
      mediaDone: 0,
      mediaTotal: 0,
    })

    try {
      const result = await runMemoriesExport(
        supabase,
        {
          id: profile.id,
          role: profile.role,
          displayName: preferredName(profile, profile.display_name),
        },
        { daysOfUs: currentDays, onProgress: (p) => setMemoriesProgress(p) },
      )

      triggerBlobDownload(result.blob, result.filename)
      setLastMemoriesExportedAt(profile.id, result.summary.exportedAt)
      setLastMemoriesExported(result.summary.exportedAt)
      setMemoriesSummary(result.summary)
      toast.show({ message: 'Memories ZIP downloaded safely! 💌💗' })
    } catch {
      setMemoriesError("Couldn't export your memories right now. Please try again when you're online.")
    } finally {
      setBusyMode(null)
    }
  }

  async function handleFullBackup() {
    if (!profile || busyMode !== null) return
    setBusyMode('backup')
    setBackupError('')
    setManifest(null)
    setBackupProgress({
      phase: 'tables',
      tablesDone: 0,
      tablesTotal: EXPORT_TABLES.length,
      mediaDone: 0,
      mediaTotal: 0,
    })

    try {
      const result = await runFullExport(
        supabase,
        {
          id: profile.id,
          role: profile.role,
          displayName: preferredName(profile, profile.display_name),
        },
        { onProgress: (p) => setBackupProgress(p) },
      )

      triggerBlobDownload(result.blob, result.filename)
      setLastExportedAt(profile.id, result.manifest.exportedAt)
      setLastExported(result.manifest.exportedAt)
      setManifest(result.manifest)
      toast.show({ message: 'Backup ZIP downloaded safely! 💾💗' })
    } catch {
      setBackupError("Couldn't create the backup right now. Please try again when you're online.")
    } finally {
      setBusyMode(null)
    }
  }

  const memoriesPct = getProgressPercent(memoriesProgress, MEMORIES_EXPORT_TABLES.length + 1)
  const backupPct = getProgressPercent(backupProgress, EXPORT_TABLES.length)

  return (
    <div className="flex flex-col gap-4">
      {reminderDue && (
        <section role="status" className="offline-banner-pill">
          <p className="text-sm font-semibold">
            {lastExported
              ? `Time for our monthly keepsake snapshot 💌 — tuck this month's notes, photos & voice hugs safely onto your device (last backup: ${formatShortDate(lastExported, tz)}).`
              : "Time for our monthly keepsake snapshot 💌 — tuck this month's notes, photos & voice hugs safely onto your device."}
          </p>
        </section>
      )}

      <p className="rounded-2xl bg-card2 px-4 py-3 text-xs leading-relaxed text-ink-soft">
        <strong className="text-ink">Privacy protected:</strong> Both downloads run with your own signed-in permissions —
        sealed future letters/capsules, private drafts, and hidden partner wishes stay private and are excluded until
        they unlock or reveal.
      </p>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:items-stretch">
        <section className="card flex flex-col gap-3">
          <div>
            <h2 className="font-heading text-xl font-semibold">Export our memories &amp; media (.zip)</h2>
            <p className="text-sm text-ink-soft">
              Download your notes, letters, capsules, voice notes, photos, and memories as readable keepsake files —
              without any website settings or database JSON.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-soft">
            <span>
              Last exported:{' '}
              <strong className="text-ink">
                {lastMemoriesExported ? formatShortDate(lastMemoriesExported, tz) : 'Never on this device'}
              </strong>
            </span>
          </div>

          {memoriesProgress && busyMode === 'memories' && (
            <div className="flex flex-col gap-1.5" role="status" aria-live="polite">
              <div className="flex items-center justify-between text-xs font-semibold text-ink-soft">
                <span>
                  {memoriesProgress.phase === 'tables'
                    ? `Gathering memories (${memoriesProgress.tablesDone}/${memoriesProgress.tablesTotal})…`
                    : memoriesProgress.phase === 'media'
                      ? `Downloading photos & voice notes (${memoriesProgress.mediaDone}/${memoriesProgress.mediaTotal})…`
                      : 'Organizing your keepsake ZIP…'}
                </span>
                <span>{memoriesPct}%</span>
              </div>
              <div className="pet-meter-track h-2.5 w-full overflow-hidden rounded-full">
                <div
                  className="h-full rounded-full bg-primary transition-all duration-200"
                  style={{ width: `${memoriesPct}%` }}
                />
              </div>
            </div>
          )}

          {memoriesError && (
            <p role="alert" className="text-sm font-semibold text-primary">
              {memoriesError}
            </p>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleMemoriesExport()}
            className="btn-primary mt-auto self-start !min-h-[48px]"
          >
            {busyMode === 'memories' ? 'Gathering memories…' : 'Download our memories (.zip)'}
          </button>

          {memoriesSummary && (
            <div className="flex flex-col gap-2 rounded-2xl bg-done p-3.5 text-xs text-ink">
              <p className="font-heading text-sm font-semibold">Memories ready ✨</p>
              <p>
                Saved <strong>{memoriesSummary.itemsCount.toLocaleString()}</strong> memories across{' '}
                <strong>{memoriesSummary.sectionsCount}</strong> keepsake file(s) and{' '}
                <strong>{memoriesSummary.mediaDownloaded}</strong> / {memoriesSummary.mediaCount} media file(s).
              </p>
              {memoriesSummary.skippedFiles.length > 0 && (
                <p className="text-ink-soft">
                  Skipped {memoriesSummary.skippedFiles.length} unavailable file(s) (for example, expired 24-hour
                  selfies).
                </p>
              )}
            </div>
          )}
        </section>

        <section className="card flex flex-col gap-3">
          <div>
            <h2 className="font-heading text-xl font-semibold">Full app backup (.zip)</h2>
            <p className="text-sm text-ink-soft">
              Download a neat ZIP containing JSON copies of your tables, a <code>manifest.json</code> summary, and your
              photos &amp; voice notes.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-soft">
            <span>
              Last backed up:{' '}
              <strong className="text-ink">
                {lastExported ? formatShortDate(lastExported, tz) : 'Never on this device'}
              </strong>
            </span>
          </div>

          {backupProgress && busyMode === 'backup' && (
            <div className="flex flex-col gap-1.5" role="status" aria-live="polite">
              <div className="flex items-center justify-between text-xs font-semibold text-ink-soft">
                <span>
                  {backupProgress.phase === 'tables'
                    ? `Reading tables (${backupProgress.tablesDone}/${backupProgress.tablesTotal})…`
                    : backupProgress.phase === 'media'
                      ? `Downloading photos & voice notes (${backupProgress.mediaDone}/${backupProgress.mediaTotal})…`
                      : 'Packaging your ZIP file…'}
                </span>
                <span>{backupPct}%</span>
              </div>
              <div className="pet-meter-track h-2.5 w-full overflow-hidden rounded-full">
                <div
                  className="h-full rounded-full bg-primary transition-all duration-200"
                  style={{ width: `${backupPct}%` }}
                />
              </div>
            </div>
          )}

          {backupError && (
            <p role="alert" className="text-sm font-semibold text-primary">
              {backupError}
            </p>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleFullBackup()}
            className="btn-primary mt-auto self-start !min-h-[48px]"
          >
            {busyMode === 'backup' ? 'Creating backup…' : 'Download full backup (.zip)'}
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
      </div>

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
