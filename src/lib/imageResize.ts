/**
 * Category images are served as small WebP files.
 *
 * The original upload is kept in storage as it came in; the menu links to a resized copy.
 * A 400 px longest side is enough for the banner at the head of a menu section, which is
 * about a phone-width strip, and it is what keeps a 6.7 MB phone photo from being the
 * heaviest thing on the page.
 */
export const CATEGORY_IMAGE_MAX_SIDE = 400

export interface ResizedImage {
  file: File
  width: number
  height: number
}

export async function resizeToWebp(file: File, maxSide = CATEGORY_IMAGE_MAX_SIDE, quality = 0.82): Promise<ResizedImage> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const width = Math.max(1, Math.round(bitmap.width * scale))
  const height = Math.max(1, Math.round(bitmap.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('canvas-unavailable')
  context.drawImage(bitmap, 0, 0, width, height)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', quality))
  if (!blob) throw new Error('encode-failed')
  // A browser without WebP encoding returns a PNG blob; keep whatever we actually got so
  // the file is never uploaded with a type it is not.
  const type = blob.type || 'image/webp'
  const extension = type === 'image/webp' ? 'webp' : type === 'image/png' ? 'png' : 'jpg'
  const name = `${file.name.replace(/\.[^.]+$/, '') || 'image'}.${extension}`
  return { file: new File([blob], name, { type }), width, height }
}
