import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'

const TTL_MS = 50 * 60 * 1000
const cache = new Map<string, { url: string; exp: number }>()

export interface ImageDimensions {
  width: number
  height: number
}

interface SignedImageProps {
  path: string
  alt: string
  bucket?: string
  className?: string
  fit?: 'cover' | 'natural'
  onImageLoad?: (dims: ImageDimensions) => void
}

/** Loads a private storage file through a short-lived signed URL, cached in memory for ~50 min. */
export function SignedImage({
  path,
  alt,
  bucket = 'memories',
  className = '',
  fit = 'cover',
  onImageLoad,
}: SignedImageProps) {
  const key = `${bucket}:${path}`
  const cached = cache.get(key)
  const initialUrl = cached && cached.exp > Date.now() ? cached.url : null

  const [url, setUrl] = useState<string | null>(initialUrl)
  const [failed, setFailed] = useState(false)
  const imgRef = useRef<HTMLImageElement>(null)
  const onImageLoadRef = useRef(onImageLoad)
  onImageLoadRef.current = onImageLoad

  function reportDimensions(img: HTMLImageElement | null) {
    if (!img || !img.naturalWidth || !img.naturalHeight) return
    onImageLoadRef.current?.({ width: img.naturalWidth, height: img.naturalHeight })
  }

  useEffect(() => {
    const hit = cache.get(key)
    if (hit && hit.exp > Date.now()) {
      setUrl(hit.url)
      setFailed(false)
      return
    }
    let alive = true
    setUrl(null)
    setFailed(false)
    void (async () => {
      try {
        const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, 3600)
        if (!alive) return
        if (error || !data?.signedUrl) {
          setFailed(true)
          return
        }
        cache.set(key, { url: data.signedUrl, exp: Date.now() + TTL_MS })
        setUrl(data.signedUrl)
      } catch {
        if (alive) setFailed(true)
      }
    })()
    return () => {
      alive = false
    }
  }, [bucket, key, path])

  useEffect(() => {
    if (url && imgRef.current?.complete && imgRef.current.naturalWidth > 0) {
      reportDimensions(imgRef.current)
    }
  }, [url])

  if (failed) {
    return (
      <p className="rounded-2xl bg-card2 px-4 py-3 text-sm text-ink-soft">
        This photo can&apos;t be shown right now.
      </p>
    )
  }

  if (!url) {
    return <div aria-hidden="true" className={`h-48 w-full animate-pulse rounded-2xl bg-card2 ${className}`} />
  }

  if (fit === 'natural') {
    return (
      <img
        ref={imgRef}
        src={url}
        alt={alt}
        loading="eager"
        data-fit="natural"
        onLoad={(e) => reportDimensions(e.currentTarget)}
        onError={() => setFailed(true)}
        className={`mx-auto block h-auto w-auto max-h-[62dvh] max-w-full rounded-2xl md:max-h-[68dvh] ${className}`}
      />
    )
  }

  return (
    <img
      ref={imgRef}
      src={url}
      alt={alt}
      loading="lazy"
      data-fit="cover"
      onLoad={(e) => reportDimensions(e.currentTarget)}
      onError={() => setFailed(true)}
      className={`max-h-96 w-full rounded-2xl object-cover ${className}`}
    />
  )
}
