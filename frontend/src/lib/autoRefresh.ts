import { useEffect, useRef, useState } from 'react'

const KEY = 'refresh-seconds'
const DEFAULT_SECONDS = 120
/** 0 turns the checks off. */
export const REFRESH_CHOICES: number[] = [30, 60, 120, 300, 0]
const CHANGED_EVENT = 'tasker:refresh-seconds'
/** The token key from App.tsx. Repeated here: App imports the pages, which import this file. */
const TOKEN_KEY = 'tasker_token'

/** How often the app checks for changes, in seconds. 0 means never. Defaults to 2 minutes. */
export function refreshSeconds(): number {
  const stored = Number(localStorage.getItem(KEY) ?? DEFAULT_SECONDS)
  return REFRESH_CHOICES.includes(stored) ? stored : DEFAULT_SECONDS
}

export function setRefreshSeconds(seconds: number): void {
  localStorage.setItem(KEY, String(seconds))
  window.dispatchEvent(new Event(CHANGED_EVENT))
}

/** Asks one path whether it changed. A 200 with a new ETag counts as a change; the first answer only records the ETag. */
async function checkPath(path: string, etags: Map<string, string>, token: string | null): Promise<boolean> {
  const known = etags.get(path)
  const headers: Record<string, string> = {}
  if (token) headers.Authorization = `Bearer ${token}`
  if (known) headers['If-None-Match'] = known
  const response = await fetch(`${import.meta.env.BASE_URL}api${path}`, { cache: 'no-store', headers })
  const etag = response.headers.get('ETag')
  if (response.status !== 200 || !etag) return false
  etags.set(path, etag)
  return known !== undefined && known !== etag
}

/**
 * Quietly checks the given API paths (e.g. "/child/tasks") every refreshSeconds(), and calls onChange once when any of them
 * has changed since the last check. Nothing is requested while the page is hidden or the device is offline, and a check
 * runs as soon as the page becomes visible again.
 * What the server has is recorded right when the page opens, so a change made before the first interval is still noticed.
 */
export function useAutoRefresh(paths: string[], onChange: () => void): void {
  const [seconds, setSeconds] = useState(refreshSeconds)
  const latestOnChange = useRef(onChange)
  latestOnChange.current = onChange
  const etags = useRef(new Map<string, string>())

  useEffect(() => {
    const sync = () => setSeconds(refreshSeconds())
    window.addEventListener(CHANGED_EVENT, sync)
    return () => window.removeEventListener(CHANGED_EVENT, sync)
  }, [])

  // The joined paths are the dependency, so a new array with the same paths does not restart the timer.
  const pathKey = paths.join('\n')
  useEffect(() => {
    if (seconds === 0) return
    const poll = async (record = false) => {
      if (!record && (document.hidden || !navigator.onLine)) return
      const token = localStorage.getItem(TOKEN_KEY)
      const changes = await Promise.all(paths.map((path) => checkPath(path, etags.current, token).catch(() => false)))
      if (changes.includes(true)) latestOnChange.current()
    }
    // The first answer for a path only records its ETag. Do it now, not after the first interval.
    if (paths.some((path) => !etags.current.has(path))) void poll(true)
    const timer = setInterval(() => void poll(), seconds * 1000)
    const onVisible = () => void poll()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [seconds, pathKey])
}
