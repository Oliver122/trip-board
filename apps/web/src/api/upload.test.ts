import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from './http'
import { uploadJson } from './upload'

type Reply = { status: number; text: string } | 'network'

let reply: Reply = 'network'
let opened: { method: string; path: string } | null = null
let sent: unknown = null
let credentials = false

class FakeXhr {
  status = 0
  responseText = ''
  set withCredentials(value: boolean) {
    credentials = value
  }
  upload: { onprogress: ((event: unknown) => void) | null } = {
    onprogress: null,
  }
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  open(method: string, path: string) {
    opened = { method, path }
  }
  send(body: unknown) {
    sent = body
    this.upload.onprogress?.({ lengthComputable: true, loaded: 1, total: 4 })
    if (reply === 'network') {
      this.onerror?.()
      return
    }
    this.status = reply.status
    this.responseText = reply.text
    this.onload?.()
  }
}

const schema = {
  parse: (value: unknown) => {
    if (typeof value === 'object' && value !== null && 'id' in value) {
      return value as { id: string }
    }
    throw new Error('bad body')
  },
}

async function failure(): Promise<ApiError> {
  const error = await uploadJson(
    '/api/x',
    new FormData(),
    schema,
    () => {},
  ).then(
    () => null,
    (reason: unknown) => reason,
  )
  expect(error).toBeInstanceOf(ApiError)
  return error as ApiError
}

afterEach(() => vi.unstubAllGlobals())

describe('uploadJson', () => {
  it('T-53-03 reports progress and returns the parsed 201 body', async () => {
    vi.stubGlobal('XMLHttpRequest', FakeXhr)
    reply = { status: 201, text: '{"id":"a"}' }
    const form = new FormData()
    const progress = vi.fn()
    await expect(uploadJson('/api/x', form, schema, progress)).resolves.toEqual(
      {
        id: 'a',
      },
    )
    expect(progress.mock.calls).toEqual([[0], [0.25]])
    expect(opened).toEqual({ method: 'POST', path: '/api/x' })
    expect(sent).toBe(form)
    expect(credentials).toBe(true)
  })

  it('T-53-03 fails with 500 for a 201 with a bad body', async () => {
    vi.stubGlobal('XMLHttpRequest', FakeXhr)
    reply = { status: 201, text: '{"nope":1}' }
    expect((await failure()).status).toBe(500)
    reply = { status: 201, text: 'not json' }
    expect((await failure()).status).toBe(500)
  })

  it('T-53-03 fails with status 0 on a network failure', async () => {
    vi.stubGlobal('XMLHttpRequest', FakeXhr)
    reply = 'network'
    const error = await failure()
    expect(error.status).toBe(0)
    expect(error.code).toBe('network')
  })

  it('T-53-03 keeps code and maxFileBytes of a 413', async () => {
    vi.stubGlobal('XMLHttpRequest', FakeXhr)
    reply = {
      status: 413,
      text: '{"error":"too_large","maxFileBytes":5242880}',
    }
    const error = await failure()
    expect(error.status).toBe(413)
    expect(error.code).toBe('too_large')
    expect(error.body?.maxFileBytes).toBe(5242880)
  })

  it('T-53-03 keeps the status when the error body is not an error body', async () => {
    vi.stubGlobal('XMLHttpRequest', FakeXhr)
    reply = { status: 503, text: '<html>' }
    const error = await failure()
    expect(error.status).toBe(503)
    expect(error.body).toBeNull()
  })
})
