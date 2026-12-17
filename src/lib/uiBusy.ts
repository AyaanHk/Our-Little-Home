import { useSyncExternalStore } from 'react'

type BusyKind = 'sheet' | 'recording'

const counts: Record<BusyKind, number> = {
  sheet: 0,
  recording: 0,
}

const listeners = new Set<() => void>()

function emit() {
  for (const fn of listeners) fn()
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

function getSnapshot(): boolean {
  return counts.sheet > 0 || counts.recording > 0
}

/** Marks the UI as busy (e.g. a Sheet dialog is open or a voice note is recording). Returns a release function. */
export function acquireUiBusy(kind: BusyKind): () => void {
  counts[kind] += 1
  emit()
  let released = false
  return () => {
    if (released) return
    released = true
    counts[kind] = Math.max(0, counts[kind] - 1)
    emit()
  }
}

export function useIsUiBusy(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}
