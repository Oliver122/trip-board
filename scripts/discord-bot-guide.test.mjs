// T-60-15: the bot guide and the documents that describe step 60 (R-60-12).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { URL, fileURLToPath } from 'node:url'

const read = (path) =>
  readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), 'utf8')

test('T-60-15 the guide names the secret, scope, script step, opt-in and server', () => {
  const guide = read('docs/DISCORD_BOT.md')
  assert.match(guide, /`DISCORD_BOT_TOKEN`/)
  assert.match(guide, /scope `bot`/)
  assert.match(guide, /Replace the installed `trip-board-deploy`/)
  assert.match(guide, /opt-in/)
  assert.match(guide, /share a server/)
  assert.match(guide, /no privileged|Privileged Gateway Intents\*\* off/i)
  // Every part ends with a check.
  const parts = guide.split(/^## /m).filter((part) => /^\d\./.test(part))
  assert.equal(parts.length, 6)
  for (const part of parts) assert.match(part, /\*\*Check:\*\*/)
  assert.match(guide, /^## Turn it all off$/m)
})

test('T-60-15 DATABASE.md lists the tables, columns, actions and counters', () => {
  const doc = read('docs/database/DATABASE.md')
  for (const name of [
    'Discord notifications',
    'notify_messages',
    'notify_mentions',
    'trip_updates',
    'notification_sends',
    'notifications_update',
    'update.create',
    'discord_dm_sent',
    'discord_dm_refused',
    'discord_dm_failed',
  ]) {
    assert.ok(doc.includes(name), name)
  }
})

test('T-60-15 PROJECT_SCOPE.md §9 lists the update routes and PATCH /me', () => {
  const api = read('docs/PROJECT_SCOPE.md').split(/^## 9\. /m)[1]
  assert.match(api, /\| GET \| `\/trips\/:id\/updates` \|/)
  assert.match(api, /\| POST \| `\/trips\/:id\/updates` \|/)
  assert.match(api, /\| PATCH \| `\/me` \|.*notifyMentions/)
})

test('T-60-15 README and SYSTEM_OVERVIEW point at the bot', () => {
  for (const path of ['README.md', 'docs/SYSTEM_OVERVIEW.md']) {
    const doc = read(path)
    assert.match(doc, /DISCORD_BOT_TOKEN/, path)
    assert.match(doc, /DISCORD_BOT\.md/, path)
  }
})
