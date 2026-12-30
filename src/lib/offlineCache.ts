/**
 * S-01: Read-only IndexedDB offline cache for Our Little Home.
 *
 * PRIVACY CONTRACT:
 *  - NEVER caches sealed letters, locked capsules, private drafts, unrevealed wishes,
 *    or Supabase signed URLs.
 *  - Caps cached photos at 30 blobs (LRU eviction by savedAt).
 *  - Fully wiped on sign-out via clearOfflineCache().
 */

const DB_NAME = 'olc-offline-read-v1'
const DB_VERSION = 1
const DATA_STORE = 'snapshots'
const PHOTO_STORE = 'photos'
const MAX_PHOTOS = 30

interface CachedEntry<T = unknown> {
  key: string
  savedAt: number
  value: T
}

interface CachedPhoto {
  path: string
  savedAt: number
  blob: Blob
}

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined'
}

function openCacheDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(DATA_STORE)) {
        db.createObjectStore(DATA_STORE, { keyPath: 'key' })
      }
      if (!db.objectStoreNames.contains(PHOTO_STORE)) {
        db.createObjectStore(PHOTO_STORE, { keyPath: 'path' })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export async function writeOfflineSnapshot<T>(key: string, value: T): Promise<void> {
  if (!hasIndexedDb() || !key) return
  try {
    const db = await openCacheDb()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(DATA_STORE, 'readwrite')
      tx.objectStore(DATA_STORE).put({ key, savedAt: Date.now(), value } satisfies CachedEntry<T>)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()
  } catch {
    // Best-effort offline cache
  }
}

export async function readOfflineSnapshot<T>(key: string): Promise<{ value: T; savedAt: number } | null> {
  if (!hasIndexedDb() || !key) return null
  try {
    const db = await openCacheDb()
    const row = await new Promise<CachedEntry<T> | undefined>((resolve, reject) => {
      const tx = db.transaction(DATA_STORE, 'readonly')
      const req = tx.objectStore(DATA_STORE).get(key)
      req.onsuccess = () => resolve(req.result as CachedEntry<T> | undefined)
      req.onerror = () => reject(req.error)
    })
    db.close()
    if (!row) return null
    return { value: row.value, savedAt: row.savedAt }
  } catch {
    return null
  }
}

export async function writeOfflinePhoto(path: string, blob: Blob): Promise<void> {
  if (!hasIndexedDb() || !path || /^https?:/i.test(path)) return
  try {
    const db = await openCacheDb()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(PHOTO_STORE, 'readwrite')
      const store = tx.objectStore(PHOTO_STORE)
      store.put({ path, savedAt: Date.now(), blob } satisfies CachedPhoto)
      const allReq = store.getAll()
      allReq.onsuccess = () => {
        const rows = (allReq.result ?? []) as CachedPhoto[]
        if (rows.length > MAX_PHOTOS) {
          rows.sort((a, b) => a.savedAt - b.savedAt)
          for (const extra of rows.slice(0, rows.length - MAX_PHOTOS)) {
            store.delete(extra.path)
          }
        }
      }
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()
  } catch {
    // Best-effort photo cache
  }
}

export async function readOfflinePhoto(path: string): Promise<Blob | null> {
  if (!hasIndexedDb() || !path || /^https?:/i.test(path)) return null
  try {
    const db = await openCacheDb()
    const row = await new Promise<CachedPhoto | undefined>((resolve, reject) => {
      const tx = db.transaction(PHOTO_STORE, 'readonly')
      const req = tx.objectStore(PHOTO_STORE).get(path)
      req.onsuccess = () => resolve(req.result as CachedPhoto | undefined)
      req.onerror = () => reject(req.error)
    })
    db.close()
    return row?.blob ?? null
  } catch {
    return null
  }
}

export async function clearOfflineCache(): Promise<void> {
  if (!hasIndexedDb()) return
  try {
    const db = await openCacheDb()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([DATA_STORE, PHOTO_STORE], 'readwrite')
      tx.objectStore(DATA_STORE).clear()
      tx.objectStore(PHOTO_STORE).clear()
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()
  } catch {
    // ignore
  }
}
