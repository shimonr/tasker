import { convertHeic, type ApiError } from '../api'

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

const HEIC = /\.(heic|heif)$/i

/** The picture formats the app takes. Desktop browsers often leave a HEIC file's type empty, so its name counts too. */
export function isPicture(file: File) {
  return file.type.startsWith('image/') || HEIC.test(file.name)
}

const HEIC_BRANDS = ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1']

/** A HEIC file is recognised by its contents, because some are saved with a .jpg name and a JPEG with a .heic name is not one. */
function isHeicHeader(head: Uint8Array) {
  const text = (from: number, to: number) => String.fromCharCode(...head.subarray(from, to))
  return text(4, 8) === 'ftyp' && HEIC_BRANDS.includes(text(8, 12))
}

const TOO_BIG = 'That picture is too big. Try a smaller one.'

/** Most browsers cannot show HEIC, the default iPhone format, so the server converts it to JPEG first. */
async function browserPicture(file: File): Promise<Blob> {
  if (!isHeicHeader(new Uint8Array(await file.slice(0, 12).arrayBuffer()))) return file
  try {
    return await convertHeic(file)
  } catch (error) {
    throw new Error((error as ApiError).status === 413 ? TOO_BIG : UNREADABLE)
  }
}

/** Crops a picture to a centred square of PHOTO_SIZE pixels and returns it as a JPEG data URL small enough for the server. */
export async function resizePhoto(file: File): Promise<string> {
  const image = await loadImage(await browserPicture(file))
  const { sx, sy, side } = centreSquare(image.naturalWidth, image.naturalHeight)
  const canvas = document.createElement('canvas')
  canvas.width = PHOTO_SIZE
  canvas.height = PHOTO_SIZE
  const context = canvas.getContext('2d')
  if (!context) throw new Error(UNREADABLE)
  context.drawImage(image, sx, sy, side, side, 0, 0, PHOTO_SIZE, PHOTO_SIZE)
  return fitPhoto((quality) => canvas.toDataURL('image/jpeg', quality))
}
