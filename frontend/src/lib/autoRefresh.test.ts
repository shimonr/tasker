import { act, renderHook } from '@testing-library/react'
import { refreshSeconds, setRefreshSeconds, useAutoRefresh } from './autoRefresh'
import { TOKEN_KEY } from './tokenKey'

type Answer = { status: number; etag?: string | null } | 'offline'

/** Answers each GET with the next reply for its path, or with 200 and the path's current ETag when none is queued. */
let answers: Record<string, Answer[]>
let requests: { url: string; init: RequestInit }[]

const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
  requests.push({ url, init })
  const path = url.replace('/api', '')
  const queued = answers[path]?.shift()
  if (queued === 'offline') throw new TypeError('Failed to fetch')
  const { status, etag = `"${path}-v1"` } = queued ?? { status: 200 }
  const headers = new Headers(etag ? { ETag: etag } : {})
  return new Response(null, { status, headers })
})

const setDocumentHidden = (hidden: boolean) => Object.defineProperty(document, 'hidden', { configurable: true, value: hidden })
const setOnline = (online: boolean) => Object.defineProperty(navigator, 'onLine', { configurable: true, value: online })

/** Moves the fake clock by a number of seconds, letting the poll's requests settle. */
const wait = (seconds: number) => act(async () => vi.advanceTimersByTimeAsync(seconds * 1000))

describe('auto refresh settings', () => {
  beforeEach(() => localStorage.clear())

  it('checks every 2 minutes unless someone chose otherwise on this device', () => {
    expect(refreshSeconds()).toBe(120)
    setRefreshSeconds(300)
    expect(localStorage.getItem('refresh-seconds')).toBe('300')
    expect(refreshSeconds()).toBe(300)
  })

  it('keeps Off (0) as a choice', () => {
    setRefreshSeconds(0)
    expect(refreshSeconds()).toBe(0)
  })

  it('falls back to 2 minutes for a value that is not a choice', () => {
    localStorage.setItem('refresh-seconds', '45')
    expect(refreshSeconds()).toBe(120)
    localStorage.setItem('refresh-seconds', 'soon')
    expect(refreshSeconds()).toBe(120)
  })
})

describe('useAutoRefresh', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    localStorage.clear()
    localStorage.setItem('refresh-seconds', '30')
    localStorage.setItem(TOKEN_KEY, 'secret-token')
    answers = {}
    requests = []
    setDocumentHidden(false)
    setOnline(true)
    vi.stubGlobal('fetch', fetchMock)
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.clearAllMocks()
    Object.defineProperty(document, 'hidden', { configurable: true, value: false })
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
  })

  it('records what the server has as soon as the page opens, without calling onChange', async () => {
    const onChange = vi.fn()
    renderHook(() => useAutoRefresh(['/child/tasks', '/child/stats'], onChange))
    await wait(0)
    expect(requests.map((request) => request.url)).toEqual(['/api/child/tasks', '/api/child/stats'])
    expect(onChange).not.toHaveBeenCalled()
  })

  it('notices a change made before the first interval is over', async () => {
    const onChange = vi.fn()
    answers['/child/tasks'] = [{ status: 200 }, { status: 200, etag: '"changed"' }]
    renderHook(() => useAutoRefresh(['/child/tasks'], onChange))
    await wait(29)
    expect(onChange).not.toHaveBeenCalled()
    await wait(1)
    expect(onChange).toHaveBeenCalledTimes(1)
  })

  it('sends the token, and the ETag it remembered, so the server can answer 304', async () => {
    const onChange = vi.fn()
    renderHook(() => useAutoRefresh(['/child/tasks'], onChange))
    await wait(30)
    await wait(30)
    expect(requests[0].init).toMatchObject({ cache: 'no-store', headers: { Authorization: 'Bearer secret-token' } })
    expect(requests[0].init.headers).not.toHaveProperty('If-None-Match')
    expect(requests[1].init.headers).toMatchObject({ 'If-None-Match': '"/child/tasks-v1"' })
  })

  it('leaves out the token when nobody is signed in', async () => {
    localStorage.removeItem(TOKEN_KEY)
    renderHook(() => useAutoRefresh(['/child/tasks'], vi.fn()))
    await wait(30)
    expect(requests[0].init.headers).not.toHaveProperty('Authorization')
  })

  it('does nothing when the server says 304 Not Modified', async () => {
    const onChange = vi.fn()
    answers['/child/tasks'] = [{ status: 200 }, { status: 304 }, { status: 304 }]
    renderHook(() => useAutoRefresh(['/child/tasks'], onChange))
    await wait(30)
    await wait(30)
    expect(requests).toHaveLength(3)
    expect(onChange).not.toHaveBeenCalled()
  })

  it('calls onChange once when a path answers 200 with a different ETag, however many paths changed', async () => {
    const onChange = vi.fn()
    answers['/child/tasks'] = [{ status: 200 }, { status: 200, etag: '"new-tasks"' }]
    answers['/child/stats'] = [{ status: 200 }, { status: 200, etag: '"new-stats"' }]
    renderHook(() => useAutoRefresh(['/child/tasks', '/child/stats'], onChange))
    await wait(0)
    expect(onChange).not.toHaveBeenCalled()
    await wait(30)
    expect(onChange).toHaveBeenCalledTimes(1)
  })

  it('does not call onChange for a 200 with the same ETag, or one without an ETag', async () => {
    const onChange = vi.fn()
    answers['/child/tasks'] = [{ status: 200 }, { status: 200 }, { status: 200, etag: null }]
    renderHook(() => useAutoRefresh(['/child/tasks'], onChange))
    await wait(30)
    await wait(30)
    expect(requests).toHaveLength(3)
    expect(onChange).not.toHaveBeenCalled()
  })

  it('ignores a path that cannot be reached and keeps checking the others', async () => {
    const onChange = vi.fn()
    answers['/child/tasks'] = [{ status: 200 }, 'offline']
    answers['/child/stats'] = [{ status: 200 }, { status: 200, etag: '"new"' }]
    renderHook(() => useAutoRefresh(['/child/tasks', '/child/stats'], onChange))
    await wait(30)
    expect(onChange).toHaveBeenCalledTimes(1)
  })

  it('does not check while the page is hidden or the device is offline', async () => {
    const onChange = vi.fn()
    renderHook(() => useAutoRefresh(['/child/tasks'], onChange))
    await wait(0)
    expect(requests).toHaveLength(1)
    setDocumentHidden(true)
    await wait(60)
    setDocumentHidden(false)
    setOnline(false)
    await wait(60)
    expect(requests).toHaveLength(1)
    setOnline(true)
    await wait(30)
    expect(requests).toHaveLength(2)
  })

  it('checks as soon as the page becomes visible again, and stays quiet when it is hidden', async () => {
    const onChange = vi.fn()
    answers['/child/tasks'] = [{ status: 200 }, { status: 200, etag: '"changed"' }]
    renderHook(() => useAutoRefresh(['/child/tasks'], onChange))
    await wait(0)
    setDocumentHidden(true)
    await act(async () => document.dispatchEvent(new Event('visibilitychange')))
    expect(requests).toHaveLength(1)
    setDocumentHidden(false)
    await act(async () => document.dispatchEvent(new Event('visibilitychange')))
    expect(requests).toHaveLength(2)
    expect(onChange).toHaveBeenCalledTimes(1)
  })

  it('makes no requests at all when the checks are off', async () => {
    localStorage.setItem('refresh-seconds', '0')
    renderHook(() => useAutoRefresh(['/child/tasks'], vi.fn()))
    await wait(600)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('uses the new interval straight away when it is changed in settings, and stops when it is set to Off', async () => {
    renderHook(() => useAutoRefresh(['/child/tasks'], vi.fn()))
    await wait(0)
    expect(requests).toHaveLength(1)
    act(() => setRefreshSeconds(60))
    await wait(30)
    expect(requests).toHaveLength(1)
    await wait(30)
    expect(requests).toHaveLength(2)
    act(() => setRefreshSeconds(0))
    await wait(600)
    expect(requests).toHaveLength(2)
  })

  it('stops checking when the component unmounts', async () => {
    const { unmount } = renderHook(() => useAutoRefresh(['/child/tasks'], vi.fn()))
    unmount()
    await wait(120)
    expect(requests).toHaveLength(1)
  })

  it('calls the latest onChange, without restarting the timer', async () => {
    const first = vi.fn()
    const second = vi.fn()
    answers['/child/tasks'] = [{ status: 200 }, { status: 200, etag: '"changed"' }]
    const { rerender } = renderHook(({ onChange }) => useAutoRefresh(['/child/tasks'], onChange), { initialProps: { onChange: first } })
    await wait(0)
    rerender({ onChange: second })
    await wait(30)
    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledTimes(1)
    expect(requests).toHaveLength(2)
  })
})
