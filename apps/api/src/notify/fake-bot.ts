import { createServer, type IncomingMessage } from 'node:http'

/** A fake of the two Discord bot routes, for tests (R-60-09). */
export type BotRequest = {
  path: string
  authorization: string
  /** `recipient_id` of the channel this request is about. */
  recipientId: string
  /** The JSON body, or `payload_json` of a multipart one. */
  payload: Record<string, unknown>
  file: { name: string; bytes: Buffer } | null
}

export type BotReply = {
  status: number
  body?: unknown
  /** Never answers, like a hanging Discord. */
  hang?: boolean
}

export type Message = BotRequest & {
  content: string
  embed: {
    title: string
    url: string
    description: string
    color?: number
    image?: { url: string }
  }
}

export type FakeBot = {
  origin: string
  requests: BotRequest[]
  /** The messages posted to channels, in order. */
  messages(): Message[]
  /** Overrides the reply; return undefined for the normal one. */
  respond: ((request: BotRequest) => BotReply | undefined) | undefined
  reset(): void
  close(): Promise<void>
}

async function read(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks)
}

export async function startFakeBot(): Promise<FakeBot> {
  const server = createServer(async (request, response) => {
    const path = request.url ?? '/'
    const type = request.headers['content-type'] ?? ''
    const raw = await read(request)
    let payload: Record<string, unknown>
    let file: BotRequest['file'] = null
    if (type.startsWith('multipart/form-data')) {
      const form = await new Response(new Uint8Array(raw), {
        headers: { 'content-type': type },
      }).formData()
      payload = JSON.parse(String(form.get('payload_json')))
      const part = form.get('files[0]')
      if (part && typeof part !== 'string') {
        file = {
          name: part.name,
          bytes: Buffer.from(await part.arrayBuffer()),
        }
      }
    } else {
      payload = JSON.parse(raw.toString())
    }

    const channel = /^\/api\/v10\/channels\/(\d+)\/messages$/.exec(path)?.[1]
    const entry: BotRequest = {
      path,
      authorization: request.headers.authorization ?? '',
      recipientId: channel
        ? channel.slice(1)
        : String(payload.recipient_id ?? ''),
      payload,
      file,
    }
    bot.requests.push(entry)

    const reply =
      bot.respond?.(entry) ??
      (path === '/api/v10/users/@me/channels'
        ? { status: 200, body: { id: `9${entry.recipientId}` } }
        : channel
          ? { status: 200, body: { id: '1' } }
          : { status: 404 })
    if (reply.hang) return
    response.writeHead(reply.status, { 'content-type': 'application/json' })
    response.end(JSON.stringify(reply.body ?? {}))
  })

  const bot: FakeBot = {
    origin: '',
    requests: [],
    respond: undefined,
    messages: () =>
      bot.requests
        .filter((entry) => entry.path.endsWith('/messages'))
        .map((entry) => ({
          ...entry,
          content: String(entry.payload.content),
          embed: (entry.payload.embeds as Message['embed'][])[0]!,
        })),
    reset() {
      bot.requests.length = 0
      bot.respond = undefined
    },
    close() {
      server.closeAllConnections()
      return new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()))
      })
    },
  }

  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  if (!address || typeof address === 'string') {
    throw new Error('fake Discord bot failed to listen')
  }
  bot.origin = `http://127.0.0.1:${address.port}`
  return bot
}
