import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { ImageLightbox } from './ImageLightbox'

const TTL_MS = 50 * 60 * 1000
const MAX_SIGNED_URL_SECONDS = 3600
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
  allowSave?: boolean
  watermark?: boolean
  /** Optional ISO expiry timestamp (e.g. 24h selfie expiry). Prevents requesting URLs past expiry and caps TTL. */
  expiresAt?: string | null
  onImageLoad?: (dims: ImageDimensions) => void
}

function remainingSecondsFor(expiresAt?: string | null): number | null {
  if (!expiresAt) return null
  const ms = Date.parse(expiresAt) - Date.now()
  if (!Number.isFinite(ms)) return null
  return Math.floor(ms / 1000)
}

/** Loads a private storage file through a short-lived signed URL, cached in memory for ~50 min (capped by expiresAt). */
export function SignedImage({
  path,
  alt,
  bucket = 'memories',
  className = '',
  fit = 'contain',
  expandable = false,
  downloadName = 'our-corner-photo.webp',
  allowSave = true,
  watermark = false,
  expiresAt = null,
  onImageLoad,
}: SignedImageProps) {
  const key = `${bucket}:${path}`
  const initialRemaining = remainingSecondsFor(expiresAt)
  const initialExpired = initialRemaining !== null && initialRemaining <= 0
  const cached = cache.get(key)
  const initialUrl = !initialExpired && cached && cached.exp > Date.now() ? cached.url : null

  const [url, setUrl] = useState<string | null>(initialUrl)
  const [expired, setExpired] = useState(initialExpired)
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
    const remainingSec = remainingSecondsFor(expiresAt)
    if (remainingSec !== null && remainingSec <= 0) {
      cache.delete(key)
      setUrl(null)
      setFailed(false)
      setExpired(true)
      return
    }
    setExpired(false)

    const hit = cache.get(key)
    if (hit && hit.exp > Date.now()) {
      setUrl(hit.url)
      setFailed(false)
      return
    }

    const ttlSec =
      remainingSec !== null ? Math.min(MAX_SIGNED_URL_SECONDS, Math.max(1, remainingSec)) : MAX_SIGNED_URL_SECONDS

    let alive = true
    setUrl(null)
    setFailed(false)
    void (async () => {
      try {
        const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, ttlSec)
        if (!alive) return
        if (error || !data?.signedUrl) {
          setFailed(true)
          return
        }
        const expiresMs = expiresAt ? Date.parse(expiresAt) : Number.NaN
        const cacheExp = Number.isFinite(expiresMs)
          ? Math.min(Date.now() + TTL_MS, expiresMs)
          : Date.now() + TTL_MS
        cache.set(key, { url: data.signedUrl, exp: cacheExp })
        setUrl(data.signedUrl)
      } catch {
        if (alive) setFailed(true)
      }
    })()
    return () => {
      alive = false
    }
  }, [bucket, expiresAt, key, path])

  useEffect(() => {
    if (url && imgRef.current?.complete && imgRef.current.naturalWidth > 0) {
      reportDimensions(imgRef.current)
    }
  }, [url])

  if (expired) {
    return (
      <p className="rounded-2xl bg-bg px-4 py-5 text-center text-sm text-ink-soft">
        This photo has floated away ☁️
      </p>
    )
  }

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
      allowSave={allowSave}
      watermark={watermark}
      onClose={() => setLightboxOpen(false)}
    />
  ) : null

  const protectImg = watermark || !allowSave

  if (fit === 'natural') {
    const rawImg = (
      <img
        ref={imgRef}
        src={url}
        alt={alt}
        loading="eager"
        data-fit="natural"
        data-path={path}
        draggable={protectImg ? false : undefined}
        onContextMenu={protectImg ? (e) => e.preventDefault() : undefined}
        onLoad={(e) => reportDimensions(e.currentTarget)}
        onError={() => setFailed(true)}
        className={`mx-auto block h-auto max-h-[62dvh] w-auto max-w-full rounded-2xl object-contain md:max-h-[68dvh] ${
          protectImg ? 'selfie-protected-img ' : ''
        }${expandable && !watermark ? 'transition-transform duration-200 group-hover:scale-[1.01]' : !watermark ? className : ''}`}
      />
    )

    const img = watermark ? (
      <span
        className={`relative mx-auto inline-block max-w-full overflow-hidden rounded-2xl ${
          expandable ? 'transition-transform duration-200 group-hover:scale-[1.01]' : className
        }`}
      >
        {rawImg}
        <span aria-hidden="true" data-watermark="true" className="selfie-watermark-overlay" />
      </span>
    ) : (
      rawImg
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

  const rawFramedImg = (
    <img
      ref={imgRef}
      src={url}
      alt={alt}
      loading="lazy"
      data-fit="contain"
      data-path={path}
      draggable={protectImg ? false : undefined}
      onContextMenu={protectImg ? (e) => e.preventDefault() : undefined}
      onLoad={(e) => reportDimensions(e.currentTarget)}
      onError={() => setFailed(true)}
      className={`block h-auto max-h-96 w-auto max-w-full rounded-xl object-contain ${
        protectImg ? 'selfie-protected-img ' : ''
      }${expandable && !watermark ? 'transition-transform duration-200 group-hover:scale-[1.01]' : ''}`}
    />
  )

  const framedImg = watermark ? (
    <span
      className={`relative inline-block max-w-full overflow-hidden rounded-xl ${
        expandable ? 'transition-transform duration-200 group-hover:scale-[1.01]' : ''
      }`}
    >
      {rawFramedImg}
      <span aria-hidden="true" data-watermark="true" className="selfie-watermark-overlay" />
    </span>
  ) : (
    rawFramedImg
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
