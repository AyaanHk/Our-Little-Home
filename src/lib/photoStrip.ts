// R-05: Client-side 480px side-by-side Photo Booth strip compositor (<60 KB JPEG).

export interface PhotoStripRow {
  id: string
  created_at: string
  day: string
  photo_path: string | null
  yes_a: boolean
  yes_b: boolean
  created_by: string | null
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Could not load photo for strip.'))
    img.src = url
  })
}

function drawCover(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
) {
  const ir = img.width / Math.max(1, img.height)
  const tr = dw / Math.max(1, dh)
  let sx = 0
  let sy = 0
  let sw = img.width
  let sh = img.height
  if (ir > tr) {
    sw = img.height * tr
    sx = (img.width - sw) / 2
  } else {
    sh = img.width / tr
    sy = (img.height - sh) / 2
  }
  ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh)
}

export async function createPhotoStripBlob(
  urlA: string,
  urlB: string,
  caption: string,
): Promise<Blob> {
  const [imgA, imgB] = await Promise.all([loadImage(urlA), loadImage(urlB)])
  const width = 480
  const pad = 16
  const gap = 12
  const frameW = Math.floor((width - pad * 2 - gap) / 2)
  const frameH = Math.round(frameW * 1.18)
  const footerH = 44
  const height = pad + frameH + footerH

  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas unavailable')

  ctx.fillStyle = '#fff9f2'
  ctx.fillRect(0, 0, width, height)

  ctx.strokeStyle = '#f2d9e0'
  ctx.lineWidth = 2
  ctx.strokeRect(2, 2, width - 4, height - 4)

  drawCover(ctx, imgA, pad, pad, frameW, frameH)
  drawCover(ctx, imgB, pad + frameW + gap, pad, frameW, frameH)

  ctx.fillStyle = '#5a3a4a'
  ctx.font = '600 15px system-ui, -apple-system, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(caption, width / 2, pad + frameH + footerH / 2)

  for (const quality of [0.82, 0.72, 0.62, 0.5]) {
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', quality),
    )
    if (blob && (blob.size <= 60 * 1024 || quality === 0.5)) {
      return blob
    }
  }
  throw new Error('Could not encode photo strip.')
}
