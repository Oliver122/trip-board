/** @vitest-environment jsdom */
import { render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useTripEvents } from './use-trip-events'

const listSpots = vi.fn()
vi.mock('../spots/client', () => ({
  listSpots: (...args: unknown[]) => listSpots(...args),
}))
vi.mock('../plan/client', () => ({ listPlan: () => Promise.resolve([]) }))
vi.mock('../trips/client', () => ({ getTrip: () => Promise.resolve({}) }))
vi.mock('../kinds/store', () => ({ reloadKinds: () => Promise.resolve() }))

class FakeEventSource {
  static instances: FakeEventSource[] = []
  listeners = new Map<string, Array<(event: MessageEvent) => void>>()
  onopen: (() => void) | null = null
  onerror: (() => void) | null = null
  closed = false
  constructor(readonly url: string) {
    FakeEventSource.instances.push(this)
  }
  addEventListener(type: string, listener: (event: MessageEvent) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener])
  }
  close() {
    this.closed = true
  }
  emit(type: string, data: string) {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(new MessageEvent(type, { data }))
    }
  }
}

function Harness({
  refresh,
}: {
  refresh: Parameters<typeof useTripEvents>[1]
}) {
  useTripEvents('trip-1', refresh)
  return null
}

const change = (resource: string, id: string) =>
  JSON.stringify({
    resource,
    id,
    action: `${resource}.update`,
    actorId: 'u',
    clientId: 'someone-else',
  })

beforeEach(() => {
  FakeEventSource.instances = []
  listSpots.mockReset()
  listSpots.mockResolvedValue({ spots: [], total: 0 })
  vi.stubGlobal('EventSource', FakeEventSource)
})

afterEach(() => vi.unstubAllGlobals())

describe('live change events', () => {
  it('T-53-01 skips a malformed change and handles the next valid one', async () => {
    const refresh = {
      replaceSpots: vi.fn(),
      setEntries: vi.fn(),
      setTrip: vi.fn(),
      bumpImages: vi.fn(),
      onNotices: vi.fn(),
      onLostAccess: vi.fn(),
      onPollError: vi.fn(),
    }
    const { unmount } = render(<Harness refresh={refresh} />)
    const source = FakeEventSource.instances[0]!
    expect(source.url).toBe('/api/trips/trip-1/events')

    expect(() => {
      source.emit('change', 'not json')
      source.emit('change', '{"resource":"spot"}')
      source.emit(
        'change',
        '{"resource":1,"id":null,"action":"x","actorId":null,"clientId":null}',
      )
      source.emit('change', 'null')
    }).not.toThrow()
    await new Promise((resolve) => setTimeout(resolve, 450))
    expect(listSpots).not.toHaveBeenCalled()
    expect(refresh.onNotices).not.toHaveBeenCalled()
    expect(source.closed).toBe(false)
    expect(FakeEventSource.instances).toHaveLength(1)

    source.emit('change', change('spot', 's1'))
    await waitFor(() => expect(listSpots).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(refresh.onNotices).toHaveBeenCalledTimes(1))
    expect(refresh.onNotices.mock.calls[0]![0]).toEqual([
      {
        resource: 'spot',
        id: 's1',
        action: 'spot.update',
        actorId: 'u',
        clientId: 'someone-else',
      },
    ])
    expect(source.closed).toBe(false)
    unmount()
    expect(source.closed).toBe(true)
  })
})
