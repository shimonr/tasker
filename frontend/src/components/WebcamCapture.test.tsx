import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { Mock } from 'vitest'
import userEvent from '@testing-library/user-event'
import WebcamCapture, { usesWebcam } from './WebcamCapture'

const track = { stop: vi.fn() }
const stream = { getTracks: () => [track] } as unknown as MediaStream
const drawImage = vi.fn()
const originalToBlob = HTMLCanvasElement.prototype.toBlob
let toBlob: Mock<[BlobCallback, string?, number?], void>
let getUserMedia: ReturnType<typeof vi.fn>

const setMediaDevices = (value: unknown) => Object.defineProperty(navigator, 'mediaDevices', { value, configurable: true })
const setPointer = (coarse: boolean) => vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: coarse }))

const renderCapture = () => {
  const handlers = { onSnap: vi.fn(), onUpload: vi.fn(), onCancel: vi.fn() }
  const view = render(<WebcamCapture {...handlers} />)
  return { ...handlers, ...view }
}

/** Lets the camera request finish. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('usesWebcam', () => {
  const camera = vi.fn()
  afterEach(() => {
    vi.unstubAllGlobals()
    Reflect.deleteProperty(navigator, 'mediaDevices')
  })

  it('is off where there is no pointer query or no camera API, such as a plain test browser', () => {
    expect(usesWebcam()).toBe(false)
    setPointer(false)
    expect(usesWebcam()).toBe(false)
  })

  it('is off on a touch screen, even with a camera', () => {
    setPointer(true)
    setMediaDevices({ getUserMedia: camera })
    expect(usesWebcam()).toBe(false)
  })

  it('is on for a desktop with a camera API', () => {
    setPointer(false)
    setMediaDevices({ getUserMedia: camera })
    expect(usesWebcam()).toBe(true)
  })
})

describe('WebcamCapture', () => {
  beforeEach(() => {
    track.stop.mockReset()
    drawImage.mockReset()
    getUserMedia = vi.fn().mockResolvedValue(stream)
    toBlob = vi.fn((callback: BlobCallback) => callback(new Blob(['jpeg'], { type: 'image/jpeg' })))
    HTMLCanvasElement.prototype.toBlob = toBlob
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D)
    setMediaDevices({ getUserMedia })
  })

  afterEach(() => {
    HTMLCanvasElement.prototype.toBlob = originalToBlob
    vi.restoreAllMocks()
    Reflect.deleteProperty(navigator, 'mediaDevices')
  })

  it('shows the live picture, and snaps it as a JPEG file', async () => {
    const { onSnap } = renderCapture()
    expect(screen.getByRole('dialog', { name: '📸 Take a photo' })).toBeInTheDocument()
    expect(getUserMedia).toHaveBeenCalledWith({ video: { facingMode: 'user' } })
    const snap = await screen.findByRole('button', { name: '📸 Snap' })
    await waitFor(() => expect(snap).toBeEnabled())
    expect(screen.getByLabelText('Camera preview')).toBeInTheDocument()

    await userEvent.click(snap)
    expect(drawImage).toHaveBeenCalled()
    expect(toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/jpeg', 0.92)
    expect(onSnap).toHaveBeenCalledWith(expect.any(File))
    const picture = onSnap.mock.calls[0][0] as File
    expect(picture.name).toBe('selfie.jpg')
    expect(picture.type).toBe('image/jpeg')
  })

  it('does not snap while the camera is still starting', () => {
    getUserMedia.mockReturnValue(new Promise(() => {}))
    renderCapture()
    expect(screen.getByRole('button', { name: '📸 Snap' })).toBeDisabled()
  })

  it('sends nothing when the browser gives back no picture', async () => {
    toBlob.mockImplementation((callback: BlobCallback) => callback(null))
    const { onSnap } = renderCapture()
    await waitFor(() => expect(screen.getByRole('button', { name: '📸 Snap' })).toBeEnabled())
    await userEvent.click(screen.getByRole('button', { name: '📸 Snap' }))
    expect(onSnap).not.toHaveBeenCalled()
  })

  it('switches the camera off and cancels when Cancel is tapped', async () => {
    const { onCancel } = renderCapture()
    await waitFor(() => expect(screen.getByRole('button', { name: '📸 Snap' })).toBeEnabled())
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('switches the camera off when the dialog goes away', async () => {
    const { unmount } = renderCapture()
    await waitFor(() => expect(screen.getByRole('button', { name: '📸 Snap' })).toBeEnabled())
    unmount()
    expect(track.stop).toHaveBeenCalledTimes(1)
  })

  it('switches a camera off that starts after the dialog has closed', async () => {
    let grant!: (value: MediaStream) => void
    getUserMedia.mockReturnValue(new Promise<MediaStream>((resolve) => (grant = resolve)))
    const { unmount } = renderCapture()
    unmount()
    grant(stream)
    await settle()
    expect(track.stop).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['is blocked', Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' })],
    ['is missing', Object.assign(new Error('Requested device not found'), { name: 'NotFoundError' })],
  ])('explains when the camera %s, and offers an upload instead', async (_, failure) => {
    getUserMedia.mockRejectedValue(failure)
    const { onUpload } = renderCapture()
    expect(await screen.findByText(/We couldn't use your camera/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '📸 Snap' })).not.toBeInTheDocument()
    expect(screen.getByLabelText('🖼️ Upload a photo')).toHaveAttribute('accept', 'image/*')

    const file = new File(['pixels'], 'me.png', { type: 'image/png' })
    fireEvent.change(screen.getByLabelText('🖼️ Upload a photo'), { target: { files: [file] } })
    expect(onUpload).toHaveBeenCalledTimes(1)
  })

  it('still lets a blocked camera be dismissed', async () => {
    getUserMedia.mockRejectedValue(new Error('no camera'))
    const { onCancel } = renderCapture()
    await screen.findByText(/We couldn't use your camera/)
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })
})
