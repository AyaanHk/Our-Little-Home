import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { ImageLightbox } from './ImageLightbox'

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
  fit?: 'contain' | 'natural'
  expandable?: boolean
  downloadName?: string
  onImageLoad?: (dims: ImageDimensions) => void
}

/** Loads a private storage file through a short-lived signed URL, cached in memory for ~50 min. */
export function SignedImage({
  path,
  alt,
  bucket = 'memories',
  className = '',
  fit = 'contain',
  expandable = false,
  downloadName = 'our-corner-photo.webp',
  onImageLoad,
}: SignedImageProps) {
  const key = `${bucket}:${path}`
  const cached = cache.get(key)
  const initialUrl = cached && cached.exp > Date.now() ? cached.url : null

  const [url, setUrl] = useState<string | null>(initialUrl)
  const [failed, setFailed] = useState(false)
  const [lightboxOpen, setLightboxOpen] = useState(false)
  const imgRef = useRef<HTMLImageElement>(null)
  const onImageLoadRef = useRef(onImageLoad)
  onImageLoadRef.current = onImageLoad

  function reportDimensions(img: HTMLImageElement | null) {
    if (!img || !img.naturalWidth || !img.naturalHeight) return
    onImageLoadRef.current?.({ width: img.naturalWidth, height: img.naturalHeight })
  }

  useEffect(() => {
    setLightboxOpen(false)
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

  const lightbox = expandable ? (
    <ImageLightbox
      open={lightboxOpen}
      src={url}
      alt={alt}
      filename={downloadName}
      onClose={() => setLightboxOpen(false)}
    />
  ) : null

  if (fit === 'natural') {
    const img = (
      <img
        ref={imgRef}
        src={url}
        alt={alt}
        loading="eager"
        data-fit="natural"
        data-path={path}
        onLoad={(e) => reportDimensions(e.currentTarget)}
        onError={() => setFailed(true)}
        className={`mx-auto block h-auto max-h-[62dvh] w-auto max-w-full rounded-2xl object-contain md:max-h-[68dvh] ${
          expandable ? 'transition-transform duration-200 group-hover:scale-[1.01]' : className
        }`}
      />
    )

    if (!expandable) return img

    return (
      <>
        <button
          type="button"
          onClick={() => setLightboxOpen(true)}
          aria-label={`View full photo: ${alt}`}
          className={`group mx-auto block max-w-full cursor-pointer rounded-2xl ${className}`}
        >
          {img}
        </button>
        {lightbox}
      </>
    )
  }

  const framedImg = (
    <img
      ref={imgRef}
      src={url}
      alt={alt}
      loading="lazy"
      data-fit="contain"
      data-path={path}
      onLoad={(e) => reportDimensions(e.currentTarget)}
      onError={() => setFailed(true)}
      className={`block h-auto max-h-96 w-auto max-w-full rounded-xl object-contain ${
        expandable ? 'transition-transform duration-200 group-hover:scale-[1.01]' : ''
      }`}
    />
  )

  const frameClasses = `note-photo-frame flex w-full items-center justify-center overflow-hidden rounded-2xl p-2 sm:p-3 ${className}`

  if (!expandable) {
    return <div className={frameClasses}>{framedImg}</div>
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setLightboxOpen(true)}
        aria-label={`View full photo: ${alt}`}
        className={`${frameClasses} group cursor-pointer transition-colors`}
      >
        {framedImg}
      </button>
      {lightbox}
    </>
  )
}
