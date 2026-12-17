import { supabase } from './supabase'

export interface UploadWithRollbackOptions<T> {
  bucket: string
  path: string
  file: Blob | File
  contentType?: string
  insertRow: () => Promise<{ data?: T; error: unknown }>
}

/**
 * Uploads a file to Supabase Storage, then runs `insertRow`.
 * If the database insert fails or throws, automatically deletes the uploaded object so
 * failed writes never leave orphaned files in Storage.
 */
export async function uploadWithRollback<T>({
  bucket,
  path,
  file,
  contentType,
  insertRow,
}: UploadWithRollbackOptions<T>): Promise<{ data?: T; error: unknown; stage?: 'upload' | 'insert' }> {
  const { error: uploadError } = await supabase.storage.from(bucket).upload(path, file, {
    contentType,
    upsert: false,
  })
  if (uploadError) {
    return { error: uploadError, stage: 'upload' }
  }

  try {
    const result = await insertRow()
    if (result.error) {
      await supabase.storage.from(bucket).remove([path]).catch(() => undefined)
      return { error: result.error, stage: 'insert' }
    }
    return { data: result.data, error: null }
  } catch (err) {
    await supabase.storage.from(bucket).remove([path]).catch(() => undefined)
    return { error: err, stage: 'insert' }
  }
}
