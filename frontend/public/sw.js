// Shows the notifications the server pushes and opens the app when one is tapped.
// Everything stays inside this worker's scope (the app's base path), so other apps on the same origin are never touched.

self.addEventListener('push', (event) => {
  const payload = event.data ? event.data.json() : {}
  const icon = self.registration.scope + 'icon-192.png'
  event.waitUntil(
    self.registration.showNotification(payload.title || 'Family Task Adventure', {
      body: payload.body || '',
      icon,
      badge: icon,
      data: { url: payload.url || '' },
    }),
  )
})

/** The page to open: the payload url when it lies inside the scope, otherwise the app's start page. */
const targetFor = (url) => {
  const scope = self.registration.scope
  try {
    const target = new URL(url, scope).href
    if (target.startsWith(scope) || target + '/' === scope) return target
  } catch {
    // An unparsable url falls back to the start page.
  }
  return scope
}

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const target = targetFor(event.notification.data?.url || '')
  event.waitUntil(
    (async () => {
      const windows = await clients.matchAll({ type: 'window', includeUncontrolled: true })
      const open = windows.find((client) => client.url.startsWith(self.registration.scope))
      if (open) return open.focus()
      return clients.openWindow(target)
    })(),
  )
})
