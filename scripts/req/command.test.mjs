import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'
import { URL, fileURLToPath } from 'node:url'

const read = (rel) =>
  fs.readFileSync(
    fileURLToPath(new URL(`../../${rel}`, import.meta.url)),
    'utf8',
  )

test('T-35-04 req-implement.md describes the stack and PR flow', () => {
  const text = read('.claude/commands/req-implement.md')
  for (const needle of [
    'pnpm req:stack',
    'gh pr create --base',
    'git rebase -x',
    'git worktree add',
  ])
    assert.ok(text.includes(needle), `missing ${needle}`)
  const hint = text.match(/^argument-hint:\s*(.*)$/m)?.[1] ?? ''
  assert.match(hint, /\[step…\]/)
  assert.match(hint, /\+ task/)
  assert.ok(!text.includes('Do not commit unless the user asks'))
  for (const line of text.split('\n'))
    if (line.includes('git add -A'))
      assert.match(
        line,
        /never/i,
        `git add -A outside a never sentence: ${line}`,
      )
})

test('T-35-04 README flow of a change mentions stacked PRs', () => {
  const text = read('requirements/README.md')
  const flow = text.slice(text.indexOf('**Flow of a change**'))
  assert.match(flow.slice(0, flow.indexOf('Step header')), /stacked PR/i)
})

const commandFiles = [
  'req-implement',
  'req-new',
  'req-integrate',
  'req-test-report',
]
const commands = Object.fromEntries(
  commandFiles.map((n) => [n, read(`.claude/commands/${n}.md`)]),
)

test('T-65-10 the command files use origin/dev as the base, never origin/main', () => {
  for (const [name, text] of Object.entries(commands))
    assert.ok(!text.includes('origin/main'), `${name} uses origin/main`)
  for (const name of ['req-implement', 'req-new', 'req-integrate'])
    assert.ok(commands[name].includes('origin/dev'), `${name} lacks origin/dev`)
  assert.match(commands['req-implement'], /gh pr create --base <base>/)
  assert.match(commands['req-implement'], /PR base is `dev`/)
  assert.match(commands['req-integrate'], /git log -p origin\/dev\.\.\.HEAD/)
  assert.match(commands['req-integrate'], /never changed/)
})

test('T-65-10 req-implement verifies with the local commands of R-65-14', () => {
  const text = commands['req-implement']
  const h4 = text.slice(text.indexOf('### H.4'), text.indexOf('### H.5'))
  for (const needle of [
    'pnpm lint',
    'pnpm typecheck',
    'pnpm deadcode',
    'pnpm req:check',
    'pnpm test:changed',
    'pnpm test:e2e --project=chromium',
  ])
    assert.ok(h4.includes(needle), `H.4 lacks ${needle}`)
  assert.match(h4, /Never the whole suite, other browsers or `test:e2e:docker`/)
  assert.ok(!/pnpm test(?![:\w])/.test(h4), 'H.4 runs pnpm test')
})

test('T-65-10 the replay runs lint and typecheck per commit, without pnpm test', () => {
  const text = commands['req-implement']
  const replay = text.match(/git -C \S+ rebase -x "([^"]*)"/)?.[1] ?? ''
  assert.match(replay, /pnpm lint && pnpm typecheck$/)
  assert.ok(!/pnpm test\b/.test(replay), `replay runs tests: ${replay}`)
})

test('T-65-10 every command file with push rules names main, dev and rc-…', () => {
  for (const [name, text] of Object.entries(commands)) {
    const rule = text.split('\n').find((l) => /never[^.]*push/i.test(l)) ?? ''
    assert.ok(rule, `${name} has no never-push rule`)
    for (const branch of ['`main`', '`dev`', '`rc-…`'])
      assert.ok(
        rule.includes(branch),
        `${name} never-push rule lacks ${branch}`,
      )
  }
})
