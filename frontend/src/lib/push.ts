/** Web Push needs the Notification, Service Worker and Push APIs all at once. */
export const pushSupported = () => 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window

/** iPhone and iPad only allow web push for apps added to the Home Screen. */
export const isIosWithoutHomeScreen = () => /iPhone|iPad|iPod/.test(navigator.userAgent) && !window.matchMedia('(display-mode: standalone)').matches

/** The VAPID public key comes as URL-safe base64 without padding; pushManager.subscribe wants raw bytes. */
export const urlBase64ToUint8Array = (base64: string) => {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4)
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, (char) => char.charCodeAt(0))
}

/** The push subscription this browser holds for the app, if any. */
export const currentSubscription = async () => {
  const registration = await navigator.serviceWorker.getRegistration()
  return registration ? registration.pushManager.getSubscription() : null
}

/** Registers public/sw.js so it can show pushed notifications. Failure is harmless: the app works without it. */
export const registerServiceWorker = () => {
  if (!('serviceWorker' in navigator)) return
  navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => {})
}

/** How long signing out waits for the server to forget this browser's push subscription. */
const PUSH_LOGOUT_WAIT_MS = 2000

/**
 * Stops notifications on this browser when someone signs out: tells the server to forget the subscription (when
 * `removeOnServer` is given) and cancels it in the browser. Best effort and quick: any failure or delay is ignored,
 * so signing out is never blocked.
 */
export const stopPushOnThisBrowser = async (removeOnServer?: (endpoint: string) => Promise<unknown>) => {
  const stop = async () => {
    try {
      const subscription = pushSupported() ? await currentSubscription() : null
      if (!subscription) return
      if (removeOnServer) await removeOnServer(subscription.endpoint).catch(() => {})
      await subscription.unsubscribe()
    } catch {
      // Nothing more to do: the person is signing out anyway.
    }
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  const waited = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, PUSH_LOGOUT_WAIT_MS)
  })
  await Promise.race([stop(), waited])
  clearTimeout(timer)
}
