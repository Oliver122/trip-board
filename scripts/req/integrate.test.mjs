import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { URL, fileURLToPath } from 'node:url'
import { Integrator } from './integrate.mjs'

// Without inherited GIT_* variables, so the fixture never touches this repo.
const env = {
  ...Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')),
  ),
  GIT_AUTHOR_NAME: 't',
  GIT_AUTHOR_EMAIL: 't@example.test',
  GIT_COMMITTER_NAME: 't',
  GIT_COMMITTER_EMAIL: 't@example.test',
}

// A real git remote with stand-ins for gh, herdr and pnpm.
function world(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'req-integrate-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const remote = path.join(root, 'remote.git')
  const repo = path.join(root, 'repo')
  const sh = (cmd, args, cwd = repo) => {
    const r = spawnSync(cmd, args, { cwd, env, encoding: 'utf8' })
    return { ok: r.status === 0, out: r.stdout ?? '', err: r.stderr ?? '' }
  }
  const git = (...args) => {
    const r = sh('git', args)
    assert.ok(r.ok, `git ${args.join(' ')}: ${r.err}`)
    return r.out.trim()
  }
  const w = {
    ...{ root, repo, sh, git, calls: [], prs: [], agents: [], failing: null },
    checks: {}, // `${sha} ${name}` -> conclusion; default per name below
    defaults: { 'ci-passed': 'success', deploy: 'success' },
  }
  sh('git', ['init', '--bare', '-b', 'main', remote], root)
  sh('git', ['clone', remote, repo], root)
  git('checkout', '-b', 'main')
  w.commit = (files) => {
    for (const [file, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true })
      fs.writeFileSync(path.join(repo, file), text)
      git('add', '--', file)
    }
    git('commit', '-m', 'x')
  }
  w.commit({
    '.gitignore': 'node_modules\n',
    'requirements/INDEX.md': 'base\n',
    'apps/web/src/locales/en/common.json': '{\n  "a": "A"\n}\n',
    'code.txt': 'base\n',
  })
  git('push', 'origin', 'main')
  w.pr = (number, branch, files, base = 'main') => {
    git('checkout', '-b', branch, base)
    w.commit(files)
    git('push', 'origin', branch)
    git('checkout', 'main')
    w.prs.push({
      ...{ number, headRefName: branch, baseRefName: base, title: branch },
      ...{ url: `https://example.test/${number}`, author: { login: 'me' } },
      ...{ isDraft: false, isCrossRepository: false },
    })
  }
  const ok = (value = '') => ({
    ok: true,
    out: typeof value === 'string' ? value : JSON.stringify(value),
    err: '',
  })
  const gh = (args) => {
    if (args[0] === 'repo') return ok({ owner: { login: 'me' } })
    if (args[1] === 'list') return ok(w.prs)
    if (args[0] === 'api') {
      const [, sha, name] = args[1].match(/commits\/(\w+).*check_name=([\w-]+)/)
      const conclusion = w.checks[`${sha} ${name}`] ?? w.defaults[name]
      const time = '2026-01-01T10:00:00Z'
      return ok({
        check_runs: conclusion
          ? [
              {
                ...{ status: 'completed', conclusion, html_url: 'run-url' },
                ...{ started_at: time, completed_at: time },
              },
            ]
          : [],
      })
    }
    const pr = w.prs.find((p) => String(p.number) === args[2])
    if (args[1] === 'edit') pr.baseRefName = args[4]
    if (args[1] === 'merge') {
      // What the ruleset of main and --match-head-commit enforce.
      const sha = args[args.indexOf('--match-head-commit') + 1]
      git('fetch', 'origin')
      assert.equal(git('rev-parse', `origin/${pr.headRefName}`), sha)
      git('merge-base', '--is-ancestor', 'origin/main', sha)
      git('merge', '--ff-only', 'origin/main')
      git('merge', '--no-ff', '--no-edit', sha)
      git('push', 'origin', 'main')
      w.prs = w.prs.filter((p) => p !== pr)
    }
    return ok()
  }
  const herdr = (args) => {
    const command = args.slice(0, 2).join(' ')
    if (command === 'agent list') return ok({ result: { agents: w.agents } })
    if (command === 'agent start')
      w.agents.push({ name: args[2], agent_status: 'working' })
    if (command === 'tab create')
      return ok({
        result: { tab: { tab_id: 'tab' }, root_pane: { pane_id: 'pane' } },
      })
    if (command === 'tab close') w.agents = []
    return ok({ result: {} })
  }
  w.runner = new Integrator({
    ...{ repo, workspace: 'w1', stateFile: path.join(root, 'state.json') },
    log: () => {},
    exec(cmd, args, cwd) {
      w.calls.push([cmd, ...args].join(' '))
      if (cmd === 'gh') return gh(args)
      if (cmd === 'herdr') return herdr(args)
      if (cmd === 'pnpm' && args[0] === w.failing)
        return { ok: false, out: 'boom', err: '' }
      if (cmd === 'pnpm' && args[0] === 'req:build')
        fs.writeFileSync(path.join(cwd, 'requirements/INDEX.md'), 'built\n')
      return cmd === 'git' ? sh(cmd, args, cwd) : ok()
    },
  })
  w.dir = (pr) => path.join(root, `repo-pr-${pr}`)
  w.state = () =>
    JSON.parse(fs.readFileSync(path.join(root, 'state.json'), 'utf8'))
  w.phase = (pr) => w.state().jobs.find((j) => j.pr === pr)?.phase
  w.called = (text) => w.calls.filter((c) => c.includes(text)).length
  w.result = (pr, text) =>
    fs.writeFileSync(
      path.join(w.dir(pr), 'node_modules/.integrate/result'),
      `${text}\n`,
    )
  w.onMain = (file) => git('show', `main:${file}`)
  return w
}

const index = (text) => ({ 'requirements/INDEX.md': `${text}\n` })
const locale = (o) => ({
  'apps/web/src/locales/en/common.json': `${JSON.stringify(o, null, 2)}\n`,
})

test('T-54-05 merges conflicting and stacked PRs in order without an agent', (t) => {
  const w = world(t)
  w.pr(1, 'step-91-a', { ...index('a'), ...locale({ a: 'A', one: '1' }) })
  w.pr(2, 'step-92-b', { ...index('b'), ...locale({ a: 'A', two: '2' }) })
  w.pr(3, 'step-93-c', { 'c.txt': 'c\n' }, 'step-92-b')
  for (let i = 0; i < 4; i++) w.runner.tick()
  assert.deepEqual(
    w.state().merged.map((m) => m.pr),
    [3, 2, 1],
  )
  assert.deepEqual(
    JSON.parse(w.onMain('apps/web/src/locales/en/common.json')),
    { a: 'A', one: '1', two: '2' },
  )
  assert.equal(w.onMain('requirements/INDEX.md'), 'built')
  assert.equal(w.onMain('c.txt'), 'c')
  assert.equal(w.called('pr edit 3 --base main'), 1)
  assert.equal(w.called('agent start'), 0)
  assert.equal(w.called('--force'), 0)
  assert.ok(!fs.existsSync(w.dir(1)), 'worktrees are removed')
})

test('T-54-05 merges only a green commit after a green deploy', (t) => {
  const w = world(t)
  w.pr(1, 'step-91-a', { 'a.txt': 'a\n' })
  w.defaults['ci-passed'] = undefined
  w.runner.tick()
  assert.equal(w.phase(1), 'ci')
  w.defaults = { 'ci-passed': 'success', deploy: 'failure' }
  w.runner.tick()
  w.runner.tick()
  assert.equal(w.called('pr merge'), 0)
  assert.match(w.state().note, /deploy failed/)
  assert.equal(w.called('notification show Deploy failed'), 1)
  w.defaults.deploy = 'success'
  w.runner.tick()
  assert.equal(w.called('pr merge 1'), 1)
})

test('T-54-06 a conflict gets a fresh worker while the next PR is merged', (t) => {
  const w = world(t)
  w.pr(1, 'step-91-a', { 'code.txt': 'a\n' })
  w.pr(2, 'step-92-b', { 'b.txt': 'b\n' })
  w.commit({ 'code.txt': 'main\n' })
  w.git('push', 'origin', 'main')

  w.runner.tick()
  assert.equal(w.phase(1), 'solving')
  assert.equal(w.called('--label #1 step-91-a'), 1)
  assert.equal(w.called('agent prompt solve-1 /req-integrate 1'), 1)
  const job = w.state().jobs.find((j) => j.pr === 1)
  assert.deepEqual([job.branch, job.worker], ['step-91-a', 'solve-1'])
  const brief = path.join(w.dir(1), 'node_modules/.integrate/brief.md')
  assert.match(fs.readFileSync(brief, 'utf8'), /- code\.txt/)

  w.runner.tick()
  assert.equal(w.called('pr merge 2'), 1)
  assert.equal(w.phase(1), 'solving')

  fs.writeFileSync(path.join(w.dir(1), 'code.txt'), 'main and a\n')
  w.sh('git', ['add', 'code.txt'], w.dir(1))
  w.sh('git', ['commit', '--no-edit'], w.dir(1))
  w.result(1, 'solved')
  w.runner.tick()
  assert.equal(w.called('tab close tab'), 1)
  assert.equal(w.called('pr merge 1'), 1)
  assert.equal(w.onMain('code.txt'), 'main and a')
  assert.equal(w.onMain('b.txt'), 'b')
})

test('T-54-06 a worker question is shown and the answer continues', (t) => {
  const w = world(t)
  w.pr(1, 'step-91-a', { 'code.txt': 'a\n' })
  w.commit({ 'code.txt': 'main\n' })
  w.git('push', 'origin', 'main')
  w.runner.tick()
  w.result(1, 'ask: A or B?')
  w.runner.tick()
  w.runner.tick()
  const [job] = w.state().jobs
  assert.deepEqual([job.phase, job.note], ['asking', 'A or B?'])
  assert.equal(w.called('notification show Integration needs you'), 1)
  // "solved" with an open merge is not believed.
  w.result(1, 'solved')
  w.runner.tick()
  assert.equal(w.phase(1), 'asking')
  assert.equal(w.called('pr merge'), 0)
})

test('T-54-06 red checks and red CI go to a worker, at most three times', (t) => {
  const w = world(t)
  w.pr(1, 'step-91-a', { 'a.txt': 'a\n' })
  w.defaults['ci-passed'] = 'failure'
  for (let round = 1; round <= 3; round++) {
    w.runner.tick()
    assert.equal(w.phase(1), 'solving')
    assert.equal(w.called('agent start'), round)
    w.result(1, 'solved')
  }
  w.runner.tick()
  assert.equal(w.phase(1), 'asking')
  assert.equal(w.called('agent start'), 3)
  // A push by the user is the answer.
  w.defaults['ci-passed'] = 'success'
  w.git('checkout', 'step-91-a')
  w.commit({ 'a.txt': 'fixed\n' })
  w.git('push', 'origin', 'step-91-a')
  w.git('checkout', 'main')
  w.runner.tick()
  assert.equal(w.called('pr merge 1'), 1)

  w.pr(2, 'step-92-b', { 'b.txt': 'b\n' })
  w.failing = 'typecheck'
  w.git('checkout', 'main')
  w.commit({ 'd.txt': 'd\n' })
  w.git('push', 'origin', 'main')
  w.runner.tick()
  assert.equal(w.phase(2), 'solving')
  assert.match(w.state().jobs[0].note, /typecheck/)
})

test('T-54-06 a rerun ignores the old red result', (t) => {
  const w = world(t)
  w.pr(1, 'step-91-a', { 'a.txt': 'a\n' })
  w.defaults['ci-passed'] = 'failure'
  w.runner.tick()
  w.result(1, 'rerun')
  w.runner.tick()
  assert.equal(w.phase(1), 'ci')
  assert.equal(w.called('agent start'), 1)
})

test('T-54-07 the worker command keeps its safety rules', () => {
  const read = (file) =>
    fs.readFileSync(
      fileURLToPath(new URL(`../../${file}`, import.meta.url)),
      'utf8',
    )
  const text = read('.claude/commands/req-integrate.md')
  for (const needle of [
    'Never push, never merge the pull request',
    'node_modules/.integrate/brief.md',
    '`solved`',
    '`rerun`',
    '`ask: ',
  ])
    assert.ok(text.includes(needle), `missing ${needle}`)
  for (const line of text.split('\n'))
    if (/--admin|git add -A/.test(line)) assert.match(line, /never/i, line)
  assert.match(read('.claude/commands/req-implement.md'), /Never merge a PR/)
})
