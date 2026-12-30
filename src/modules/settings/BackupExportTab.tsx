import { useEffect, useState } from 'react'
import { useAuth } from '../../app/AuthProvider'
import { useToast } from '../../app/Toast'
import { resolveSiteName } from '../../lib/brand'
import { buildStoryBookHtml, openStoryBookWindow } from '../../lib/storyBook'
import {
  EXPORT_TABLES,
  ExportError,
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
  type ExportSkippedFile,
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
  const [lastExported, setLastExported] = useState<string | null>(() => {
    const profileStamp = (profile as { last_exported_at?: string | null } | null)?.last_exported_at
    return profileStamp ?? (meId ? getLastExportedAt(meId) : null)
  })
  const [storageUsage, setStorageUsage] = useState<{ bytes_used: number; percent: number; file_count: number } | null>(null)
  const [buildingBook, setBuildingBook] = useState(false)
  const [busyMode, setBusyMode] = useState<BusyMode>(null)

  // T-07: fetch live Supabase storage usage summary for "Our home is X% full"
  useEffect(() => {
    if (!meId) return
    let alive = true
    void Promise.resolve(supabase.rpc('storage_usage_summary'))
      .then(({ data, error }) => {
        if (!alive || error || !data || typeof data !== 'object') return
        const row = data as { bytes_used?: number; percent?: number; file_count?: number }
        setStorageUsage({
          bytes_used: Number(row.bytes_used ?? 0),
          percent: Number(row.percent ?? 0),
          file_count: Number(row.file_count ?? 0),
        })
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [meId])

  const [memoriesProgress, setMemoriesProgress] = useState<ExportProgress | null>(null)
  const [memoriesSummary, setMemoriesSummary] = useState<MemoriesExportSummary | null>(null)
  const [memoriesError, setMemoriesError] = useState('')

  const [backupProgress, setBackupProgress] = useState<ExportProgress | null>(null)
  const [manifest, setManifest] = useState<ExportManifest | null>(null)
  const [backupError, setBackupError] = useState('')

  if (!profile) return null

  const reminderDue = isExportReminderDue(lastExported)
  const busy = busyMode !== null

function splitSkipped(skippedFiles: readonly ExportSkippedFile[], failedMediaCount?: number, expectedExpiredCount?: number) {
  const unexpected = failedMediaCount ?? skippedFiles.filter((f) => !f.expected).length
  const expired = expectedExpiredCount ?? skippedFiles.filter((f) => f.expected).length
  return { unexpected, expired }
}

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
        { timeZone: tz, daysOfUs: currentDays, onProgress: (p) => setMemoriesProgress(p) },
      )

      const missingTables = Object.keys(result.summary.tableErrors ?? {})
      const { unexpected } = splitSkipped(
        result.summary.skippedFiles,
        result.summary.failedMediaCount,
        result.summary.expectedExpiredCount,
      )
      const isPartial = missingTables.length > 0 || unexpected > 0

      triggerBlobDownload(result.blob, result.filename)
      setMemoriesSummary(result.summary)
      if (!isPartial) {
        setLastMemoriesExportedAt(profile.id, result.summary.exportedAt)
        setLastMemoriesExported(result.summary.exportedAt)
        toast.show({ message: 'Memories ZIP downloaded safely! 💌💗' })
      } else {
        toast.show({
          message:
            missingTables.length > 0
              ? `Memories ZIP downloaded with ${missingTables.length} missing section(s) — please try again later.`
              : `Memories ZIP downloaded, though ${unexpected} photo/voice file(s) could not be saved.`,
        })
      }
    } catch (err) {
      setMemoriesError(
        err instanceof ExportError
          ? err.message
          : "Couldn't export your memories right now. No ZIP file was downloaded — please try again when you're online.",
      )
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
        { timeZone: tz, onProgress: (p) => setBackupProgress(p) },
      )

      const missingTables = Object.keys(result.manifest.tableErrors ?? {})
      const { unexpected } = splitSkipped(
        result.manifest.skippedFiles,
        result.manifest.failedMediaCount,
        result.manifest.expectedExpiredCount,
      )
      const isPartial = missingTables.length > 0 || unexpected > 0

      triggerBlobDownload(result.blob, result.filename)
      setManifest(result.manifest)
      if (!isPartial) {
        setLastExportedAt(profile.id, result.manifest.exportedAt)
        setLastExported(result.manifest.exportedAt)
        // S-41: persist last_exported_at to profile so 30-day reminder follows across devices
        void supabase
          .from('profiles')
          .update({ last_exported_at: result.manifest.exportedAt })
          .eq('id', profile.id)
          .then(() => undefined)
        toast.show({ message: 'Backup ZIP downloaded safely! 💾💗' })
      } else {
        toast.show({
          message:
            missingTables.length > 0
              ? `Backup downloaded with ${missingTables.length} missing table(s) — "Last backed up" was not updated.`
              : `Backup downloaded, though ${unexpected} photo/voice file(s) could not be saved.`,
        })
      }
    } catch (err) {
      setBackupError(
        err instanceof ExportError
          ? err.message
          : "Couldn't create the backup right now. No backup file was downloaded — please try again when you're online.",
      )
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
              Just our words, photos and voices, ready to read.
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

          {memoriesSummary && (() => {
            const missingTables = Object.keys(memoriesSummary.tableErrors ?? {})
            const { unexpected, expired } = splitSkipped(
              memoriesSummary.skippedFiles,
              memoriesSummary.failedMediaCount,
              memoriesSummary.expectedExpiredCount,
            )
            const isPartial = missingTables.length > 0 || unexpected > 0
            return (
              <div
                role={isPartial ? 'alert' : 'status'}
                className={`flex flex-col gap-2 rounded-2xl p-3.5 text-xs text-ink ${isPartial ? 'bg-card2' : 'bg-done'}`}
              >
                <p className="font-heading text-sm font-semibold">
                  {isPartial ? 'Memories exported with warnings' : 'Memories ready ✨'}
                </p>
                <p>
                  Saved <strong>{memoriesSummary.itemsCount.toLocaleString()}</strong> memories across{' '}
                  <strong>{memoriesSummary.sectionsCount}</strong> keepsake file(s) and{' '}
                  <strong>{memoriesSummary.mediaDownloaded}</strong> / {memoriesSummary.mediaCount} media file(s).
                </p>
                {missingTables.length > 0 && (
                  <p className="font-semibold text-primary">
                    Could not read: {missingTables.join(', ')}. Last exported date was not updated.
                  </p>
                )}
                {unexpected > 0 && (
                  <p className="font-semibold text-primary">
                    {unexpected} photo/voice file(s) could not be downloaded.
                  </p>
                )}
                {expired > 0 && (
                  <p className="text-ink-soft">
                    Skipped {expired} expired 24-hour selfie(s) (expected).
                  </p>
                )}
              </div>
            )
          })()}
        </section>

        <section className="card flex flex-col gap-3">
          <div>
            <h2 className="font-heading text-xl font-semibold">Full app backup (.zip)</h2>
            <p className="text-sm text-ink-soft">
              A complete safety copy of everything in our home.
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

          {manifest && (() => {
            const missingTables = Object.keys(manifest.tableErrors ?? {})
            const { unexpected, expired } = splitSkipped(
              manifest.skippedFiles,
              manifest.failedMediaCount,
              manifest.expectedExpiredCount,
            )
            const isPartial = missingTables.length > 0 || unexpected > 0
            return (
              <div
                role={isPartial ? 'alert' : 'status'}
                className={`flex flex-col gap-2 rounded-2xl p-3.5 text-xs text-ink ${isPartial ? 'bg-card2' : 'bg-done'}`}
              >
                <p className="font-heading text-sm font-semibold">
                  {isPartial ? 'Backup downloaded with warnings' : 'Backup ready ✨'}
                </p>
                <p>
                  Saved <strong>{Object.values(manifest.tableCounts).reduce((a, b) => a + b, 0).toLocaleString()}</strong>{' '}
                  records and <strong>{manifest.mediaDownloaded}</strong> / {manifest.mediaCount} media files.
                </p>
                {missingTables.length > 0 && (
                  <p className="font-semibold text-primary">
                    Missing tables: {missingTables.join(', ')}. Last backed up date was not updated.
                  </p>
                )}
                {unexpected > 0 && (
                  <p className="font-semibold text-primary">
                    {unexpected} photo/voice file(s) could not be downloaded.
                  </p>
                )}
                {expired > 0 && (
                  <p className="text-ink-soft">
                    Skipped {expired} expired 24-hour selfie(s) (expected).
                  </p>
                )}
              </div>
            )
          })()}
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

      {/* T-07: Storage usage meter + keepalive note */}
      <section className="card flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-heading text-base font-semibold text-ink">Our home&apos;s space</h3>
          {storageUsage ? (
            <span className="rounded-full bg-card2 px-3 py-1 text-xs font-semibold text-ink">
              Our home is {storageUsage.percent}% full ({Math.max(0.1, Math.round((storageUsage.bytes_used / (1024 * 1024)) * 10) / 10)} MB · {storageUsage.file_count} files)
            </span>
          ) : (
            <span className="text-xs text-ink-soft">Checking space…</span>
          )}
        </div>
        {storageUsage && (
          <div className="pet-meter-track h-2.5 w-full overflow-hidden rounded-full">
            <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${Math.min(100, storageUsage.percent)}%` }} />
          </div>
        )}
        <p className="text-xs text-ink-soft">
          Free hosting projects stay awake when the scheduled keepalive job is enabled in GitHub Actions. Download a safety copy once a month so our memories always live with you too.
        </p>
      </section>

      {/* N-12: Printable Story Book */}
      <section className="card flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-heading text-base font-semibold text-ink">Our Story Book 📖</h3>
          <p className="text-xs text-ink-soft">
            A printable, PDF-ready keepsake of our notes, opened letters, milestones, and vows. Sealed &amp; private items stay out.
          </p>
        </div>
        <button
          type="button"
          disabled={buildingBook}
          className="btn-soft !px-4 text-sm"
          onClick={() => {
            void (async () => {
              setBuildingBook(true)
              try {
                const [notesRes, letRes, tlRes, vowsRes, feelRes, starRes] = await Promise.all([
                  supabase.from('notes').select('created_at, body, kind').eq('is_draft', false).is('deleted_at', null).order('created_at', { ascending: true }).limit(500),
                  supabase.from('letters').select('created_at, body, open_when_label').not('opened_at', 'is', null).order('created_at', { ascending: true }).limit(200),
                  supabase.from('timeline_events').select('event_date, title, emoji, description').is('deleted_at', null).order('event_date', { ascending: true }).limit(300),
                  supabase.from('little_vows').select('body').order('sort_order', { ascending: true }).limit(20),
                  supabase.from('feelings').select('id', { count: 'exact', head: true }),
                  supabase.from('star_ledger').select('amount').limit(1000),
                ])
                const totalStars = ((starRes.data ?? []) as Array<{ amount?: number }>).reduce((s, r) => s + Number(r.amount ?? 0), 0)
                const html = buildStoryBookHtml({
                  siteName: resolveSiteName(settings?.site_name),
                  namesLine: preferredName(profile, 'You'),
                  startDate: settings?.start_date ?? null,
                  totalDays: currentDays,
                  notes: (notesRes.data ?? []) as Array<{ created_at: string; body: string; kind: string }>,
                  letters: (letRes.data ?? []) as Array<{ created_at: string; body: string; open_when_label?: string | null }>,
                  timeline: (tlRes.data ?? []) as Array<{ event_date: string; title: string; emoji?: string | null; description?: string | null }>,
                  vows: (vowsRes.data ?? []) as Array<{ body: string }>,
                  totalKisses: Number(feelRes.count ?? 0),
                  totalStars,
                })
                openStoryBookWindow(html)
                toast.show({ message: 'Story Book ready! Print or save as PDF 📖' })
              } catch {
                toast.show({ message: "Couldn't build the Story Book right now. Please try again." })
              } finally {
                setBuildingBook(false)
              }
            })()
          }}
        >
          {buildingBook ? 'Preparing…' : 'Open Story Book 📖'}
        </button>
      </section>
    </div>
  )
}
