import { ChangeEvent, useEffect, useRef, useState } from 'react'
import Modal from './Modal'

/**
 * Desktops with a camera get the live preview. Phones and tablets (touch screens) keep the native camera picker,
 * and so does a computer without a camera API.
 */
export function usesWebcam(): boolean {
  const touchScreen = window.matchMedia?.('(pointer: coarse)').matches
  return !touchScreen && Boolean(navigator.mediaDevices?.getUserMedia)
}

interface WebcamCaptureProps {
  /** The snapshot, as a JPEG file ready for the photo resizer. */
  onSnap: (picture: File) => void
  /** The picker for a photo from disk, offered when the camera is blocked or missing. */
  onUpload: (event: ChangeEvent<HTMLInputElement>) => void
  onCancel: () => void
}

/** A small dialog with the webcam's live picture. Snap takes one frame and hands it over; closing the dialog switches the camera off. */
export default function WebcamCapture({ onSnap, onUpload, onCancel }: WebcamCaptureProps) {
  const preview = useRef<HTMLVideoElement>(null)
  const [status, setStatus] = useState<'starting' | 'live' | 'blocked'>('starting')

  useEffect(() => {
    let stream: MediaStream | undefined
    let cancelled = false
    const start = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } })
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop())
          return
        }
        preview.current!.srcObject = stream
        setStatus('live')
      } catch {
        setStatus('blocked')
      }
    }
    void start()
    return () => {
      cancelled = true
      stream?.getTracks().forEach((track) => track.stop())
    }
  }, [])

  const snap = () => {
    const frame = preview.current!
    const canvas = document.createElement('canvas')
    canvas.width = frame.videoWidth
    canvas.height = frame.videoHeight
    canvas.getContext('2d')!.drawImage(frame, 0, 0, canvas.width, canvas.height)
    canvas.toBlob((blob) => {
      if (blob) onSnap(new File([blob], 'selfie.jpg', { type: 'image/jpeg' }))
    }, 'image/jpeg', 0.92)
  }

  return (
    <Modal title="📸 Take a photo" subtitle="Smile! 😄" onClose={onCancel}>
      {status === 'blocked' ? (
        <div className="space-y-4 text-center">
          <p className="text-grape-700">We couldn't use your camera. Allow camera access in your browser, or upload a photo instead.</p>
          <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
            <label className="btn-sunny cursor-pointer focus-within:ring-4 focus-within:ring-grape-200">
              🖼️ Upload a photo
              <input type="file" accept="image/*" className="sr-only" onChange={onUpload} />
            </label>
            <button type="button" className="btn-ghost" onClick={onCancel}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <video ref={preview} autoPlay playsInline muted aria-label="Camera preview" className="aspect-square w-full rounded-3xl bg-grape-900 object-cover" />
          <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
            <button type="button" className="btn-ghost" onClick={onCancel}>
              Cancel
            </button>
            <button type="button" className="btn-pink" disabled={status !== 'live'} onClick={snap}>
              📸 Snap
            </button>
          </div>
        </div>
      )}
    </Modal>
  )
}
