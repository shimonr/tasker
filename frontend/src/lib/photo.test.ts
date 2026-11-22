import heic2any from 'heic2any'
import { centreSquare, fitPhoto, isPicture, resizePhoto } from './photo'

vi.mock('heic2any', () => ({ default: vi.fn(async () => new Blob(['jpeg'], { type: 'image/jpeg' })) }))

const picture = (name: string, type = '') => new File(['picture'], name, { type })
/** The first bytes of a HEIC file: a box of type ftyp with the brand heic. */
const heicBytes = [0, 0, 0, 0x1c, ...new TextEncoder().encode('ftypheic'), 0, 0, 0, 0]
const heicPicture = (name: string, type = '') => new File([new Uint8Array(heicBytes)], name, { type })

describe('centreSquare', () => {
  it('crops the longer side so the square sits in the middle', () => {
    expect(centreSquare(400, 300)).toEqual({ sx: 50, sy: 0, side: 300 })
    expect(centreSquare(300, 500)).toEqual({ sx: 0, sy: 100, side: 300 })
    expect(centreSquare(200, 200)).toEqual({ sx: 0, sy: 0, side: 200 })
  })
})

describe('fitPhoto', () => {
  it('uses the best quality that fits under the server limit', () => {
    const tried: number[] = []
    const result = fitPhoto((quality) => {
      tried.push(quality)
      return quality > 0.8 ? 'x'.repeat(300_000) : 'x'.repeat(299_999)
    })
    expect(tried).toEqual([0.85, 0.7])
    expect(result).toHaveLength(299_999)
  })

  it('takes the first quality when it already fits', () => {
    const tried: number[] = []
    fitPhoto((quality) => (tried.push(quality), 'small'))
    expect(tried).toEqual([0.85])
  })

  it('falls back to the smallest encoding when even the lowest quality is too big', () => {
    const tried: number[] = []
    const result = fitPhoto((quality) => {
      tried.push(quality)
      return `${quality}`.padEnd(300_000, 'x')
    })
    expect(tried).toEqual([0.85, 0.7, 0.5, 0.3])
    expect(result.startsWith('0.3')).toBe(true)
  })
})

describe('resizePhoto', () => {
  let imageFails = false
  let drawn: unknown[][]
  let sizes: number[]
  let qualities: number[]
  const originalImage = globalThis.Image

  class FakeImage {
    naturalWidth = 400
    naturalHeight = 300
    onload: () => void = () => {}
    onerror: () => void = () => {}
    set src(_url: string) {
      queueMicrotask(() => (imageFails ? this.onerror() : this.onload()))
    }
  }

  beforeEach(() => {
    imageFails = false
    drawn = []
    sizes = []
    qualities = []
    vi.stubGlobal('Image', FakeImage)
    URL.createObjectURL = vi.fn(() => 'blob:picture')
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage: (...args: unknown[]) => drawn.push(args),
    } as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockImplementation(function (this: HTMLCanvasElement, _type?: string, quality?: number) {
      sizes.push(this.width)
      qualities.push(quality ?? 1)
      return quality === 0.85 ? `data:image/jpeg;base64,${'A'.repeat(300_000)}` : 'data:image/jpeg;base64,SMALL'
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    globalThis.Image = originalImage
  })

  it('draws a centred 256 px square and encodes it as JPEG, lowering the quality until it fits', async () => {
    const result = await resizePhoto(picture('me.jpg', 'image/jpeg'))
    expect(result).toBe('data:image/jpeg;base64,SMALL')
    expect(drawn).toEqual([[expect.any(FakeImage), 50, 0, 300, 300, 0, 0, 256, 256]])
    expect(sizes).toEqual([256, 256])
    expect(qualities).toEqual([0.85, 0.7])
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:picture')
  })

  it('reports a picture the browser cannot read', async () => {
    imageFails = true
    await expect(resizePhoto(picture('notes.jpg', 'image/jpeg'))).rejects.toThrow("Couldn't read that picture. Try a different one.")
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:picture')
    expect(drawn).toEqual([])
  })

  it('reports a browser without a 2D canvas', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    await expect(resizePhoto(picture('me.jpg', 'image/jpeg'))).rejects.toThrow("Couldn't read that picture. Try a different one.")
  })
})

describe('isPicture', () => {
  it('accepts images, and HEIC files even when the browser leaves their type empty', () => {
    expect(isPicture(picture('me.png', 'image/png'))).toBe(true)
    expect(isPicture(picture('IMG_0001.HEIC'))).toBe(true)
    expect(isPicture(picture('IMG_0002.heif', 'image/heif'))).toBe(true)
    expect(isPicture(picture('notes.txt', 'text/plain'))).toBe(false)
  })
})

describe('HEIC pictures', () => {
  beforeEach(() => {
    vi.mocked(heic2any).mockClear()
    vi.stubGlobal('Image', class { naturalWidth = 100; naturalHeight = 100; onload = () => {}; onerror = () => {}; set src(_: string) { queueMicrotask(() => this.onload()) } })
    URL.createObjectURL = vi.fn(() => 'blob:converted')
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn() } as unknown as CanvasRenderingContext2D)
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/jpeg;base64,CONVERTED')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('converts a HEIC picture to JPEG before resizing it', async () => {
    const heic = heicPicture('IMG_0001.HEIC')
    expect(await resizePhoto(heic)).toBe('data:image/jpeg;base64,CONVERTED')
    expect(heic2any).toHaveBeenCalledWith({ blob: heic, toType: 'image/jpeg', quality: 0.9 })
    expect(URL.createObjectURL).toHaveBeenCalledWith(expect.objectContaining({ type: 'image/jpeg' }))
  })

  it('takes the first picture when the conversion gives several', async () => {
    vi.mocked(heic2any).mockResolvedValueOnce([new Blob(['first'], { type: 'image/jpeg' }), new Blob(['second'], { type: 'image/jpeg' })])
    await resizePhoto(heicPicture('burst.heic', 'image/heic'))
    expect(URL.createObjectURL).toHaveBeenCalledWith(expect.objectContaining({ size: 5 }))
  })

  it('recognises a HEIC picture saved with a .jpg name by its contents', async () => {
    const mislabeled = heicPicture('IMG_0003.jpg', 'image/jpeg')
    await resizePhoto(mislabeled)
    expect(heic2any).toHaveBeenCalledWith({ blob: mislabeled, toType: 'image/jpeg', quality: 0.9 })
  })

  it('leaves a JPEG alone even when its name says HEIC', async () => {
    const jpeg = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])], 'photo.heic', { type: 'image/heic' })
    await resizePhoto(jpeg)
    expect(heic2any).not.toHaveBeenCalled()
  })

  it('reports a HEIC picture that cannot be converted', async () => {
    vi.mocked(heic2any).mockRejectedValueOnce(new Error('bad heic'))
    await expect(resizePhoto(heicPicture('broken.heic'))).rejects.toThrow("Couldn't read that picture. Try a different one.")
  })
})
