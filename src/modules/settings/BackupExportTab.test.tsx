import { act } from 'react'
import { createRoot } from 'react-dom/client'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { exportMock, toastShowMock } = vi.hoisted(() => ({
  exportMock: vi.fn(),
  toastShowMock: vi.fn(),
}))

vi.mock('../../app/AuthProvider', () => ({
  useAuth: () => ({
    profile: { id: 'me', display_name: 'Sunny', nickname: null, timezone: 'UTC', avatar: null, role: 'a' },
  }),
}))

vi.mock('../../app/Toast', () => ({
  useToast: () => ({ show: toastShowMock }),
}))

vi.mock('../../lib/exportZip', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/exportZip')>()
  return {
    ...actual,
    runFullExport: exportMock,
  }
})

import { BackupExportTab } from './BackupExportTab'

describe('BackupExportTab', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>
  const origCreateObjUrl = URL.createObjectURL
  const origRevokeObjUrl = URL.revokeObjectURL

  beforeEach(() => {
    localStorage.clear()
    exportMock.mockReset()
    toastShowMock.mockClear()
    URL.createObjectURL = vi.fn(() => 'blob:mock-zip')
    URL.revokeObjectURL = vi.fn()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    URL.createObjectURL = origCreateObjUrl
    URL.revokeObjectURL = origRevokeObjUrl
  })

  it('shows 30-day reminder, privacy notice, runs full export ZIP, and updates last exported date', async () => {
    exportMock.mockResolvedValue({
      blob: new Blob(['zip']),
      filename: 'our-little-home-backup-2026-12-28.zip',
      manifest: {
        appName: 'Our Little Home',
        appVersion: '0.8.0',
        exportedAt: '2026-12-28T02:00:00Z',
        exportedBy: { id: 'me', role: 'a', displayName: 'Sunny' },
        privacyNote: 'Protected by RLS',
        tableCounts: { notes: 12, badges_earned: 3 },
        tableErrors: {},
        mediaCount: 2,
        mediaDownloaded: 1,
        skippedFiles: [{ bucket: 'selfies', path: 'a/old.jpg', reason: 'expired' }],
      },
    })

    await act(async () => {
      root.render(<BackupExportTab />)
    })

    expect(container.textContent).toContain('haven’t downloaded a backup yet')
    expect(container.textContent).toContain('Sealed future letters/capsules and hidden partner')
    expect(container.textContent).toContain('How to restore from a backup')

    const btn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Download full backup'),
    )!
    await act(async () => {
      btn.click()
    })

    expect(exportMock).toHaveBeenCalledTimes(1)
    expect(container.textContent).toContain('Backup ready ✨')
    expect(container.textContent).toContain('15')
    expect(container.textContent).toContain('Skipped 1 unavailable file')
    expect(toastShowMock).toHaveBeenCalled()
  })
})
