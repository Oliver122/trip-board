/** @vitest-environment jsdom */
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/http'
import { onCommentsChanged } from '../comments/bus'
import { onMembersRefresh, reportRefetchFailed } from './bus'
import { useTripEvents } from './use-trip-events'

const getTrip = vi.fn()
const listSpots = vi.fn()
const reloadKinds = vi.fn()
vi.mock('../spots/client', () => ({
  listSpots: (...args: unknown[]) => listSpots(...args),
}))
vi.mock('../plan/client', () => ({ listPlan: () => Promise.resolve([]) }))
vi.mock('../trips/client', () => ({ getTrip: () => getTrip() }))
vi.mock('../kinds/store', () => ({ reloadKinds: () => reloadKinds() }))

class FakeEventSource {
  static all: FakeEventSource[] = []
  static get last() {
    return FakeEventSource.all.at(-1)!
  }
  listeners = new Map<string, (event: MessageEvent) => void>()
  onopen: (() => void) | null = null
  onerror: (() => void) | null = null
  closed = false
  constructor() {
    FakeEventSource.all.push(this)
  }
  addEventListener(type: string, listener: (event: MessageEvent) => void) {
    this.listeners.set(type, listener)
  }
  close() {
    this.closed = true
  }
  emit(type: string, data = '{}') {
    this.listeners.get(type)?.(new MessageEvent(type, { data }))
  }
}

const members = [{ id: 'u1', name: 'Aiko' }]
const refresh = {
  replaceSpots: vi.fn(),
  setEntries: vi.fn(),
  setTrip: vi.fn(),
  bumpImages: vi.fn(),
  onNotices: vi.fn(),
  onLostAccess: vi.fn(),
  onPollError: vi.fn(),
  onRecovered: vi.fn(),
}

function Harness() {
  useTripEvents('trip-1', refresh)
  return null
}

let hidden = false

/** Moves the fake clock and lets the refetches finish. */
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const opens = async () => {
  FakeEventSource.last.onopen?.()
  await pass(0)
}
const fails = async (wait = 250) => {
  FakeEventSource.last.onerror?.()
  await pass(wait)
}
const setHidden = async (value: boolean) => {
  hidden = value
  document.dispatchEvent(new Event('visibilitychange'))
  await pass(0)
}
/** Three failures in a row: the third one starts polling. */
const loseStream = async () => {
  await fails()
  await fails()
  await fails(0)
}
const spotChange = (id: string) =>
  JSON.stringify({
    resource: 'spot',
    id,
    action: 'spot.update',
    actorId: 'u1',
    clientId: 'someone-else',
  })

beforeEach(() => {
  vi.useFakeTimers()
  hidden = false
  FakeEventSource.all = []
  for (const mock of Object.values(refresh)) mock.mockReset()
  getTrip.mockReset().mockResolvedValue({ members })
  listSpots.mockReset().mockResolvedValue({ spots: [], total: 0 })
  reloadKinds.mockReset().mockResolvedValue(true)
  vi.stubGlobal('EventSource', FakeEventSource)
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('T-71-01 the stream comes back', () => {
  it('refetches nothing on a normal first open, once on a late one', async () => {
    const first = render(<Harness />)
    await pass(1500)
    await opens()
    expect(listSpots).not.toHaveBeenCalled()
    first.unmount()

    render(<Harness />)
    await pass(3000)
    await opens()
    expect(listSpots).toHaveBeenCalledTimes(1)
  })

  it('refetches once when it reopens after a failure', async () => {
    render(<Harness />)
    await opens()
    await fails()
    expect(FakeEventSource.all).toHaveLength(2)
    expect(listSpots).not.toHaveBeenCalled()
    await opens()
    expect(listSpots).toHaveBeenCalledTimes(1)
    await pass(60_000)
    expect(listSpots).toHaveBeenCalledTimes(1)
  })

  it('polls after three failures, keeps reopening with growing waits and stops polling once open', async () => {
    render(<Harness />)
    await loseStream()
    expect(listSpots).toHaveBeenCalledTimes(1)
    expect(FakeEventSource.all).toHaveLength(3)
    let streams = 3
    for (const wait of [1000, 2000, 4000, 8000, 16_000, 30_000, 30_000]) {
      await pass(wait - 1)
      expect(FakeEventSource.all).toHaveLength(streams)
      await pass(1)
      streams += 1
      expect(FakeEventSource.all).toHaveLength(streams)
      await fails(0)
    }
    // 91 s of polling every 15 s, and the first poll.
    expect(listSpots).toHaveBeenCalledTimes(7)

    await pass(30_000)
    listSpots.mockClear()
    await opens()
    expect(listSpots).toHaveBeenCalledTimes(1)
    await pass(60_000)
    expect(listSpots).toHaveBeenCalledTimes(1)
    expect(FakeEventSource.last.closed).toBe(false)
  })

  it('reopens at once when the browser is online again', async () => {
    render(<Harness />)
    await loseStream()
    for (const wait of [1000, 2000, 4000]) {
      await pass(wait)
      await fails(0)
    }
    const streams = FakeEventSource.all.length
    window.dispatchEvent(new Event('online'))
    expect(FakeEventSource.all).toHaveLength(streams + 1)
    await opens()
    window.dispatchEvent(new Event('online'))
    expect(FakeEventSource.all).toHaveLength(streams + 1)
  })

  it('schedules nothing in a hidden tab and catches up once on return', async () => {
    render(<Harness />)
    await loseStream()
    await setHidden(true)
    expect(vi.getTimerCount()).toBe(0)
    listSpots.mockClear()
    const streams = FakeEventSource.all.length
    window.dispatchEvent(new Event('online'))
    await pass(120_000)
    expect(listSpots).not.toHaveBeenCalled()
    expect(FakeEventSource.all).toHaveLength(streams)

    await setHidden(false)
    expect(FakeEventSource.all).toHaveLength(streams + 1)
    await opens()
    await pass(60_000)
    expect(listSpots).toHaveBeenCalledTimes(1)
  })

  it('does not reopen a stream that fails while the tab is hidden', async () => {
    render(<Harness />)
    await opens()
    await setHidden(true)
    await fails(60_000)
    expect(FakeEventSource.all).toHaveLength(1)
    await setHidden(false)
    await opens()
    expect(FakeEventSource.all).toHaveLength(2)
    expect(listSpots).toHaveBeenCalledTimes(1)
  })

  it('keeps an open stream over a short absence, replaces it after 5 minutes', async () => {
    render(<Harness />)
    await opens()
    await setHidden(true)
    await pass(60_000)
    await setHidden(false)
    expect(FakeEventSource.all).toHaveLength(1)
    expect(listSpots).not.toHaveBeenCalled()

    await setHidden(true)
    await pass(5 * 60_000 + 1)
    await setHidden(false)
    expect(FakeEventSource.all).toHaveLength(2)
    expect(FakeEventSource.all[0]!.closed).toBe(true)
    await opens()
    expect(listSpots).toHaveBeenCalledTimes(1)
  })
})

describe('T-71-02 a full refetch and its retries', () => {
  it('signals comments, images and members', async () => {
    const comments = vi.fn()
    const header = vi.fn()
    const stops = [onCommentsChanged(comments), onMembersRefresh(header)]
    render(<Harness />)
    await opens()
    FakeEventSource.last.emit('resync')
    await pass(0)
    expect(comments).toHaveBeenCalledExactlyOnceWith(null)
    expect(header).toHaveBeenCalledExactlyOnceWith(members)
    expect(refresh.bumpImages).toHaveBeenCalledTimes(1)
    for (const stop of stops) stop()
  })

  it('repeats a failed refetch with growing waits, then gives the notices', async () => {
    render(<Harness />)
    await opens()
    listSpots.mockRejectedValue(new ApiError(503))
    FakeEventSource.last.emit('change', spotChange('s1'))
    await pass(300)
    expect(listSpots).toHaveBeenCalledTimes(1)
    let calls = 1
    for (const wait of [1000, 2000, 4000, 8000, 16_000, 30_000, 30_000]) {
      await pass(wait - 1)
      expect(listSpots).toHaveBeenCalledTimes(calls)
      await pass(1)
      calls += 1
      expect(listSpots).toHaveBeenCalledTimes(calls)
    }
    expect(refresh.onPollError).not.toHaveBeenCalled()
    expect(refresh.onNotices).not.toHaveBeenCalled()
    listSpots.mockResolvedValue({ spots: [], total: 0 })
    await pass(120_000)
    expect(listSpots).toHaveBeenCalledTimes(calls + 1)
    expect(refresh.onNotices).toHaveBeenCalledTimes(1)
    expect(refresh.onNotices.mock.calls[0]![0]).toMatchObject([{ id: 's1' }])
  })

  it('also repeats it when only the kinds or an open part of the page failed', async () => {
    render(<Harness />)
    await opens()
    reloadKinds.mockResolvedValueOnce(false)
    FakeEventSource.last.emit('resync')
    await pass(1000)
    expect(listSpots).toHaveBeenCalledTimes(2)

    reportRefetchFailed(new ApiError(404))
    await pass(60_000)
    expect(listSpots).toHaveBeenCalledTimes(2)
    reportRefetchFailed(new ApiError(500))
    await pass(2000)
    expect(listSpots).toHaveBeenCalledTimes(3)
  })

  it('stops after leaving the page, on 401 and on 404', async () => {
    const left = render(<Harness />)
    await opens()
    listSpots.mockRejectedValue(new ApiError(503))
    FakeEventSource.last.emit('change', spotChange('s1'))
    await pass(300)
    left.unmount()
    await pass(120_000)
    expect(listSpots).toHaveBeenCalledTimes(1)

    for (const status of [401, 404]) {
      listSpots.mockClear().mockRejectedValue(new ApiError(status))
      const page = render(<Harness />)
      await opens()
      FakeEventSource.last.emit('change', spotChange('s1'))
      await pass(120_000)
      expect(listSpots).toHaveBeenCalledTimes(1)
      expect(refresh.onLostAccess).toHaveBeenCalledTimes(status === 404 ? 1 : 0)
      page.unmount()
    }
  })

  it('reports one error per outage and its end', async () => {
    render(<Harness />)
    listSpots.mockRejectedValue(new ApiError(0))
    await loseStream()
    await pass(60_000)
    expect(refresh.onPollError).toHaveBeenCalledTimes(1)
    expect(refresh.onRecovered).not.toHaveBeenCalled()
    listSpots.mockResolvedValue({ spots: [], total: 0 })
    await pass(15_000)
    expect(refresh.onRecovered).toHaveBeenCalled()
    listSpots.mockRejectedValue(new ApiError(0))
    await pass(45_000)
    expect(refresh.onPollError).toHaveBeenCalledTimes(2)
  })
})
