/** The server rejects a photo data URL of 300,000 characters or more. */
export const MAX_PHOTO_LENGTH = 300_000
/** Profile photos are square, this many pixels on each side. */
export const PHOTO_SIZE = 256
/** JPEG quality to try, best first. */
export const PHOTO_QUALITIES = [0.85, 0.7, 0.5, 0.3]

/** The square, centred on the picture, that a photo is cropped to. */
export function centreSquare(width: number, height: number) {
  const side = Math.min(width, height)
  return { sx: (width - side) / 2, sy: (height - side) / 2, side }
}

/** The first encoding, best quality first, that fits under the server's limit. When none fits, the smallest one. */
export function fitPhoto(encode: (quality: number) => string): string {
  let dataUrl = ''
  for (const quality of PHOTO_QUALITIES) {
    dataUrl = encode(quality)
    if (dataUrl.length < MAX_PHOTO_LENGTH) return dataUrl
  }
  return dataUrl
}

const UNREADABLE = "Couldn't read that picture. Try a different one."

function loadImage(file: Blob) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      URL.revokeObjectURL(url)
      resolve(image)
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error(UNREADABLE))
    }
    image.src = url
  })
}

/** Crops a picture to a centred square of PHOTO_SIZE pixels and returns it as a JPEG data URL small enough for the server. */
export async function resizePhoto(file: Blob): Promise<string> {
  const image = await loadImage(file)
  const { sx, sy, side } = centreSquare(image.naturalWidth, image.naturalHeight)
  const canvas = document.createElement('canvas')
  canvas.width = PHOTO_SIZE
  canvas.height = PHOTO_SIZE
  const context = canvas.getContext('2d')
  if (!context) throw new Error(UNREADABLE)
  context.drawImage(image, sx, sy, side, side, 0, 0, PHOTO_SIZE, PHOTO_SIZE)
  return fitPhoto((quality) => canvas.toDataURL('image/jpeg', quality))
}
