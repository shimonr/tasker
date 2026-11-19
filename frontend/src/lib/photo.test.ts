import { centreSquare, fitPhoto, resizePhoto } from './photo'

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
    const result = await resizePhoto(new Blob(['picture']))
    expect(result).toBe('data:image/jpeg;base64,SMALL')
    expect(drawn).toEqual([[expect.any(FakeImage), 50, 0, 300, 300, 0, 0, 256, 256]])
    expect(sizes).toEqual([256, 256])
    expect(qualities).toEqual([0.85, 0.7])
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:picture')
  })

  it('reports a picture the browser cannot read', async () => {
    imageFails = true
    await expect(resizePhoto(new Blob(['not a picture']))).rejects.toThrow("Couldn't read that picture. Try a different one.")
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:picture')
    expect(drawn).toEqual([])
  })

  it('reports a browser without a 2D canvas', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    await expect(resizePhoto(new Blob(['picture']))).rejects.toThrow("Couldn't read that picture. Try a different one.")
  })
})
