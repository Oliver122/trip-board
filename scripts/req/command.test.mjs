import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'
import { URL, fileURLToPath } from 'node:url'
import { ROLES } from './app.mjs'

const read = (rel) =>
  fs.readFileSync(
    fileURLToPath(new URL(`../../${rel}`, import.meta.url)),
    'utf8',
  )

const skillFolder = '.claude/skills'
const skillNames = [
  'req-implement',
  'req-new',
  'req-integrate',
  'req-test-report',
]
// The role whose model and effort a skill's header must show.
const skillRole = {
  'req-new': 'head',
  'req-implement': 'head',
  'req-integrate': 'solver',
  'req-test-report': 'reporter',
}
// req-implement is SKILL.md for every role plus the file of each role.
const skillText = (name) =>
  ['SKILL.md', ...(name === 'req-implement' ? ['base.md', 'head.md'] : [])]
    .map((f) => read(`${skillFolder}/${name}/${f}`))
    .join('\n')

test('T-35-04 req-implement describes the stack and PR flow', () => {
  const text = skillText('req-implement')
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

const commands = Object.fromEntries(skillNames.map((n) => [n, skillText(n)]))

test('T-88-02 req-new reads the step graph and the steps table, not the whole index', () => {
  const text = skillText('req-new')
  const reads = text.split('\n').filter((l) => /^1\. Read /.test(l))
  assert.equal(reads.length, 1)
  assert.match(
    reads[0],
    /only the parts \*Step graph\* and \*Steps\* of `requirements\/INDEX\.md`/,
  )
  assert.match(reads[0], /core files\*\* .* to learn current behavior/)
  assert.ok(!text.includes('`requirements/INDEX.md` (step graph)'))
  // The command of the skill cuts the index right after these two parts.
  assert.ok(reads[0].includes("sed '/^## Core rules/,$d'"))
  const parts = read('requirements/INDEX.md').match(/^## .*$/gm)
  assert.deepEqual(parts.slice(0, 3), [
    '## Step graph',
    '## Steps',
    '## Core rules',
  ])
})

test('T-65-10 the skill files use origin/dev as the base, never origin/main', () => {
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

test('T-65-10 every skill with push rules names main, dev and rc-…', () => {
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

const header = (text) => text.match(/^---\n([\s\S]*?)\n---\n/)?.[1] ?? ''
const field = (text, key) =>
  header(text).match(new RegExp(`^${key}:\\s*(.*)$`, 'm'))?.[1]
const SKILL_FILES = [
  ...skillNames.flatMap((n) =>
    fs
      .readdirSync(
        fileURLToPath(new URL(`../../${skillFolder}/${n}`, import.meta.url)),
      )
      .map((f) => `${skillFolder}/${n}/${f}`),
  ),
]
// A lowercase `herdr` that is no part of herdr-app, herdr.space or a path.
const HERDR_COMMAND = /(^|[^\w.-])herdr(?![\w.-])/
const MODEL_NAME =
  /claude-(?:opus|sonnet|haiku|fable)-[\w-]+|\b(?:opus|sonnet|haiku|fable)\b\s*\d/i
const scriptFiles = () =>
  fs
    .readdirSync(fileURLToPath(new URL('./', import.meta.url)))
    .filter((f) => f.endsWith('.mjs') && !f.endsWith('.test.mjs'))
    .map((f) => `scripts/req/${f}`)

test('T-66-01 the four skills have their header and the commands folder is gone', () => {
  assert.ok(
    !fs.existsSync(
      fileURLToPath(new URL('../../.claude/commands', import.meta.url)),
    ),
    '.claude/commands exists',
  )
  for (const name of skillNames) {
    const text = read(`${skillFolder}/${name}/SKILL.md`)
    assert.equal(field(text, 'name'), name)
    assert.ok(field(text, 'description'), `${name}: no description`)
    assert.ok(field(text, 'argument-hint'), `${name}: no argument-hint`)
    assert.equal(field(text, 'disable-model-invocation'), 'true', name)
  }
  assert.ok(
    fs.existsSync(
      fileURLToPath(
        new URL('../../.claude/skills/req-new/template.md', import.meta.url),
      ),
    ),
  )
})

test('T-66-01 every repository file a skill names exists', () => {
  const roots = /^(?:\.claude|scripts|docs|requirements)\//
  for (const file of SKILL_FILES) {
    const text = read(file)
    for (const [, token] of text.matchAll(/`([^`\s]+)`/g)) {
      if (!roots.test(token) || /[<>*$]|NN/.test(token)) continue
      assert.ok(
        fs.existsSync(
          fileURLToPath(new URL(`../../${token}`, import.meta.url)),
        ),
        `${file} names ${token}, which does not exist`,
      )
    }
  }
})

test('T-66-01 no skill calls herdr, herdr-app do, ~/.claude/scripts or acceptEdits', () => {
  for (const file of SKILL_FILES) {
    const text = read(file)
    assert.ok(!HERDR_COMMAND.test(text), `${file} calls herdr`)
    for (const needle of ['herdr-app do', '~/.claude/scripts', 'acceptEdits'])
      assert.ok(!text.includes(needle), `${file} has ${needle}`)
  }
})

test('T-66-01 skill headers show the model and effort of their role', () => {
  for (const name of skillNames) {
    const text = read(`${skillFolder}/${name}/SKILL.md`)
    const role = ROLES[skillRole[name]]
    assert.equal(field(text, 'model'), role.model, `${name} model`)
    assert.equal(field(text, 'effort'), role.effort, `${name} effort`)
  }
})

test('T-66-01 no other file names a model: not the skills, not scripts/req', () => {
  for (const file of SKILL_FILES) {
    const text = read(file)
      .split('\n')
      .filter((l) => !/^model:/.test(l))
      .join('\n')
    assert.ok(!MODEL_NAME.test(text), `${file} names a model`)
  }
  for (const file of scriptFiles())
    assert.ok(!MODEL_NAME.test(read(file)), `${file} names a model`)
})

test('T-66-02 req-new names the three reasons not to start the head agent', () => {
  const text = commands['req-new']
  assert.match(text, /`req:check` fails/)
  assert.match(text, /question is still open/)
  assert.match(text, /not integrated on `origin\/dev`/)
  assert.match(text, /pnpm req:agent step-NN --role head/)
  assert.match(text, /pnpm req:start <slug> --title/)
  assert.match(text, /req:start --step NN/)
})

test('T-66-02 req-implement keeps the limits and the first action', () => {
  const text = commands['req-implement']
  assert.match(text, /^\*\*First action:\*\* `pnpm req:doctor`/m)
  for (const needle of [
    'At most 4 workers per part and 3 rounds per worker',
    'Integrate only after every non-manual DoD test passes',
    'unset $(git rev-parse --local-env-vars)',
    'cp .env ../req-replay-<branch>/.env',
    'hc wait --children any',
    'hc kill',
  ])
    assert.ok(text.includes(needle), `missing ${needle}`)
})

test('T-66-13 documents and scripts name no herdr command and no .claude/commands', () => {
  const files = [
    'README.md',
    'requirements/README.md',
    'requirements/core/_FORMAT.md',
    'docs/SYSTEM_OVERVIEW.md',
    ...scriptFiles(),
  ]
  for (const file of files) {
    const text = read(file)
    assert.ok(!HERDR_COMMAND.test(text), `${file} names a herdr command`)
    assert.ok(!text.includes('.claude/commands'), `${file}: .claude/commands`)
  }
})

test('T-66-13 the README has a row for every req: script of package.json', () => {
  const scripts = Object.keys(JSON.parse(read('package.json')).scripts)
  const readme = read('README.md')
  for (const name of scripts.filter((s) => s.startsWith('req:')))
    assert.ok(
      readme.includes(`| \`pnpm ${name}\``),
      `no README row for ${name}`,
    )
})
