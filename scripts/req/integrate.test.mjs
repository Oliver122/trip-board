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

// A real git remote with stand-ins for gh, hc, herdr-app and pnpm. Branches: main,
// dev (both at the start commit) and one per pull request.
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
    ...{
      root,
      repo,
      sh,
      git,
      calls: [],
      prs: [],
      terms: [],
      seq: 0,
      failing: null,
    },
    all: {}, // every PR ever, also the merged and closed ones
    nextPr: 100,
    clock: new Date(2026, 11, 23, 12).getTime(),
    checks: {}, // `${sha} ${name}` -> conclusion; default per name below
    checkTime: undefined, // for all other checks
    checkTimes: {}, // `${sha} ${name}` -> completed_at; default: after `clock`
    defaults: { 'ci-passed': 'success', deploy: 'success' },
    // The push run of a dev commit: conclusion, 'in_progress' or undefined
    // (no run yet). `runs[sha]` wins over `devRun`.
    devRun: undefined,
    runs: {},
    status: 'working', // of a newly started agent
    startError: null, // makes `hc run` fail with this message
  }
  sh('git', ['init', '--bare', '-b', 'main', remote], root)
  sh('git', ['clone', remote, repo], root)
  git('checkout', '-b', 'main')
  w.commit = (files, message = 'x') => {
    for (const [file, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true })
      fs.writeFileSync(path.join(repo, file), text)
      git('add', '--', file)
    }
    git('commit', '-m', message)
  }
  w.commit({
    '.gitignore': 'node_modules\n',
    'requirements/INDEX.md': 'base\n',
    'apps/web/src/locales/en/common.json': '{\n  "a": "A"\n}\n',
    'code.txt': 'base\n',
  })
  git('push', 'origin', 'main')
  git('push', 'origin', 'main:dev')
  git('branch', 'dev')
  // A commit pushed straight to a branch, as a merged PR or the user would.
  w.advance = (branch, files, message) => {
    git('checkout', branch)
    w.commit(files, message)
    git('push', 'origin', branch)
    git('checkout', 'main')
  }
  w.pr = (number, branch, files, base = 'main') => {
    git('checkout', '-b', branch, base)
    w.commit(files)
    git('push', 'origin', branch)
    git('checkout', 'main')
    const pr = {
      ...{ number, headRefName: branch, baseRefName: base, title: branch },
      ...{ url: `https://example.test/${number}`, author: { login: 'me' } },
      ...{ isDraft: false, isCrossRepository: false, state: 'OPEN' },
    }
    w.prs.push(pr)
    w.all[number] = pr
    return pr
  }
  // Merges `branch` into `target` the way GitHub does, as the user or gh.
  const mergeInto = (target, pr) => {
    git('fetch', 'origin')
    git('checkout', '-B', target, `origin/${target}`)
    git(
      'merge',
      '--no-ff',
      '-m',
      `Merge pull request #${pr.number} from me/${pr.headRefName}`,
      `origin/${pr.headRefName}`,
    )
    git('push', 'origin', target)
    git('checkout', 'main')
    pr.state = 'MERGED'
    w.prs = w.prs.filter((p) => p !== pr)
  }
  w.close = (number) => {
    w.all[number].state = 'CLOSED'
    w.prs = w.prs.filter((p) => p !== w.all[number])
  }
  w.mergeByUser = (number) => mergeInto('main', w.all[number])
  const ok = (value = '') => ({
    ok: true,
    out: typeof value === 'string' ? value : JSON.stringify(value),
    err: '',
  })
  const time = '2026-01-01T10:00:00Z'
  const after = () =>
    new Date(w.clock + 1000).toISOString().replace(/\.\d+Z$/, 'Z')
  const gh = (args) => {
    if (args[0] === 'repo') return ok({ owner: { login: 'me' } })
    if (args[1] === 'list') return ok(w.prs)
    if (args[0] === 'api') {
      const url = args[1]
      const runs = url.match(/actions\/runs\?.*head_sha=(\w+)/)
      if (runs) {
        const sha = runs[1]
        const conclusion = sha in w.runs ? w.runs[sha] : w.devRun
        if (!conclusion) return ok({ workflow_runs: [] })
        const done = conclusion !== 'in_progress'
        const run = {
          ...{ id: sha, name: 'CI', created_at: time },
          ...{ html_url: `https://example.test/runs/${sha}` },
          ...{ status: done ? 'completed' : conclusion },
        }
        return ok({ workflow_runs: [run, { ...run, name: 'Uptime' }] })
      }
      const jobs = url.match(/actions\/runs\/(\w+)\/jobs/)
      if (jobs) {
        const sha = jobs[1]
        const conclusion = sha in w.runs ? w.runs[sha] : w.devRun
        return ok({
          jobs: [
            { name: 'static', status: 'completed', conclusion: 'failure' },
            ...[{ name: 'ci-passed', status: 'completed', conclusion }],
          ].map((j) => ({ ...j, started_at: time, completed_at: time })),
        })
      }
      const [, sha, name] = url.match(/commits\/(\w+).*check_name=([\w-]+)/)
      const conclusion = w.checks[`${sha} ${name}`] ?? w.defaults[name]
      return ok({
        check_runs: conclusion
          ? [
              {
                ...{ status: 'completed', conclusion, html_url: 'run-url' },
                ...{
                  started_at: time,
                  completed_at:
                    w.checkTimes[`${sha} ${name}`] ?? w.checkTime ?? after(),
                },
              },
            ]
          : [],
      })
    }
    if (args[1] === 'create') {
      const flag = (name) => args[args.indexOf(name) + 1]
      const pr = {
        ...{ number: w.nextPr++, headRefName: flag('--head') },
        ...{ baseRefName: flag('--base'), title: flag('--title') },
        ...{ url: '', author: { login: 'me' }, isDraft: false, state: 'OPEN' },
        body: fs.readFileSync(flag('--body-file'), 'utf8'),
      }
      w.prs.push(pr)
      w.all[pr.number] = pr
      return ok(`https://example.test/pull/${pr.number}\n`)
    }
    const pr = w.all[args[2]]
    if (args[1] === 'view') return ok({ title: pr.title, state: pr.state })
    if (args[1] === 'edit' && args[3] === '--base') pr.baseRefName = args[4]
    if (args[1] === 'edit' && args[3] === '--body-file')
      pr.body = fs.readFileSync(args[4], 'utf8')
    if (args[1] === 'merge') {
      // What the ruleset of dev and --match-head-commit enforce.
      assert.equal(pr.baseRefName, 'dev', `#${pr.number} is not based on dev`)
      const sha = args[args.indexOf('--match-head-commit') + 1]
      git('fetch', 'origin')
      assert.equal(git('rev-parse', `origin/${pr.headRefName}`), sha)
      git('merge-base', '--is-ancestor', 'origin/dev', sha)
      mergeInto('dev', pr)
    }
    return ok()
  }
  const fail = (kind, message) => ({
    ok: false,
    out: '',
    err: JSON.stringify({ error: { kind, message } }),
  })
  // Only what the watchdog uses of hc: run, ls, get and kill.
  const hc = (args) => {
    const flag = (name) => args[args.indexOf(name) + 1]
    const find = (id) => w.terms.find((t) => t.address === id || t.name === id)
    if (args[0] === 'run') {
      if (w.startError) return fail('other', w.startError)
      if (find(flag('--name'))) return fail('name_taken', 'taken')
      const t = {
        ...{ address: `t${++w.seq}`, name: flag('--name'), cwd: flag('--cwd') },
        ...{ agent: 'claude-code', state: 'live', status: w.status },
      }
      w.terms.push(t)
      return ok({ address: t.address })
    }
    if (args[0] === 'ls') {
      const shell = { address: 't0', agent: 'fish', state: 'live' }
      return ok({ terminals: [shell, ...w.terms] })
    }
    if (args[0] === 'get') {
      if (args[1] === 'caller') return ok({ labels: { 'herdr.space': 'w1' } })
      const t = find(args[1])
      if (!t) return fail('not_found', 'no such terminal')
      const status = t.status ? { state: t.status } : null
      return ok({ ...t, status, labels: { 'herdr.space': 'w1' } })
    }
    if (args[0] === 'kill') w.terms = w.terms.filter((t) => t !== find(args[1]))
    return ok({})
  }
  // A new integrator on the same state file, as after a restart.
  w.start = (options = {}) => {
    w.runner = new Integrator({
      ...{ repo, space: 'w1', stateFile: path.join(root, 'state.json') },
      ...{ log: () => {}, now: () => w.clock },
      ...options,
      exec(cmd, args, cwd) {
        w.calls.push([cmd, ...args].join(' '))
        if (cmd === 'gh') return gh(args)
        assert.notEqual(cmd, 'herdr', 'the terminal program is never called')
        if (cmd === 'hc') return hc(args)
        if (cmd === 'herdr-app') return ok({})
        if (cmd === 'pnpm' && args[0] === w.failing)
          return { ok: false, out: 'boom', err: '' }
        if (cmd === 'pnpm' && args[0] === 'req:build')
          fs.writeFileSync(path.join(cwd, 'requirements/INDEX.md'), 'built\n')
        return cmd === 'git' ? sh(cmd, args, cwd) : ok()
      },
    })
    return w.runner
  }
  w.start()
  w.ticks = (n) => {
    for (let i = 0; i < n; i++) w.runner.tick()
  }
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
  w.notices = (title) => w.state().notices.filter((n) => n.title === title)
  w.rev = (ref) => git('rev-parse', ref)
  w.show = (ref, file) => git('show', `${ref}:${file}`)
  w.onDev = (file) => w.show('origin/dev', file)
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
  w.ticks(4)
  assert.deepEqual(
    w.state().merged.map((m) => m.pr),
    [3, 2, 1],
  )
  assert.deepEqual(JSON.parse(w.onDev('apps/web/src/locales/en/common.json')), {
    a: 'A',
    one: '1',
    two: '2',
  })
  assert.equal(w.onDev('requirements/INDEX.md'), 'built')
  assert.equal(w.onDev('c.txt'), 'c')
  assert.equal(w.called('pr edit 3 --base dev'), 1)
  assert.equal(w.called('hc run'), 0)
  assert.equal(w.called('--force'), 0)
  assert.ok(!fs.existsSync(w.dir(1)), 'worktrees are removed')
})

test('T-54-05 merges only a green commit, whatever the deploy says', (t) => {
  const w = world(t)
  w.pr(1, 'step-91-a', { 'a.txt': 'a\n' })
  w.defaults = { 'ci-passed': undefined, deploy: 'failure' }
  w.ticks(2)
  assert.equal(w.phase(1), 'ci')
  assert.equal(w.called('pr merge'), 0)
  w.defaults['ci-passed'] = 'success'
  w.runner.tick()
  assert.equal(w.called('pr merge 1'), 1)
})

test('T-54-06 a conflict gets a fresh worker while the next PR is merged', (t) => {
  const w = world(t)
  w.pr(1, 'step-91-a', { 'code.txt': 'a\n' })
  w.pr(2, 'step-92-b', { 'b.txt': 'b\n' })
  w.advance('dev', { 'code.txt': 'dev\n' })

  w.runner.tick()
  assert.equal(w.phase(1), 'solving')
  // One start in the space of the label, with the label as the tab's name.
  assert.equal(w.called('hc run --bg --json --name solve-1'), 1)
  assert.equal(w.called('--label herdr.space=w1'), 1)
  assert.equal(w.called('tab.rename {"id":'), 1)
  assert.equal(w.called('"name":"#1 step-91-a"'), 1)
  assert.equal(w.called('-- /req-integrate 1'), 1)
  assert.equal(w.terms[0].cwd, w.dir(1))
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
  assert.equal(w.called('hc kill solve-1'), 1)
  assert.deepEqual(w.terms, [])
  assert.equal(w.called('pr merge 1'), 1)
  assert.equal(w.onDev('code.txt'), 'main and a')
  assert.equal(w.onDev('b.txt'), 'b')
})

test('T-54-06 a worker question is shown and the answer continues', (t) => {
  const w = world(t)
  w.pr(1, 'step-91-a', { 'code.txt': 'a\n' })
  w.advance('dev', { 'code.txt': 'dev\n' })
  w.runner.tick()
  w.result(1, 'ask: A or B?')
  w.runner.tick()
  w.runner.tick()
  const [job] = w.state().jobs
  assert.deepEqual([job.phase, job.note], ['asking', 'A or B?'])
  assert.equal(w.notices('Integration needs you').length, 1)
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
    assert.equal(w.called('hc run'), round)
    w.result(1, 'solved')
  }
  w.runner.tick()
  assert.equal(w.phase(1), 'asking')
  assert.equal(w.called('hc run'), 3)
  // A push by the user is the answer.
  w.defaults['ci-passed'] = 'success'
  w.advance('step-91-a', { 'a.txt': 'fixed\n' })
  w.runner.tick()
  assert.equal(w.called('pr merge 1'), 1)

  w.pr(2, 'step-92-b', { 'b.txt': 'b\n' })
  w.failing = 'typecheck'
  w.advance('dev', { 'd.txt': 'd\n' })
  w.runner.tick()
  assert.equal(w.phase(2), 'solving')
  assert.match(w.state().jobs[0].note, /typecheck/)
})

test('T-54-06 a rerun ignores the old red result', (t) => {
  const w = world(t)
  w.pr(1, 'step-91-a', { 'a.txt': 'a\n' })
  w.defaults['ci-passed'] = 'failure'
  w.checkTime = '2026-01-01T10:00:00Z'
  w.runner.tick()
  w.result(1, 'rerun')
  w.runner.tick()
  assert.equal(w.phase(1), 'ci')
  assert.equal(w.called('hc run'), 1)
})

test('T-54-07 the worker command keeps its safety rules', () => {
  const read = (file) =>
    fs.readFileSync(
      fileURLToPath(new URL(`../../${file}`, import.meta.url)),
      'utf8',
    )
  const text = read('.claude/skills/req-integrate/SKILL.md')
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
  assert.match(
    read('.claude/skills/req-implement/SKILL.md'),
    /Never merge a PR/,
  )
})

const RC = 'rc-2026-12-23'
const ready = (w) => {
  w.devRun = 'success'
  return w
}
// A merged PR and a green dev run: the watchdog offers the candidate.
const candidate = (t, files = { 'a.txt': 'a\n' }) => {
  const w = ready(world(t))
  w.pr(1, 'step-91-a', files)
  w.ticks(3)
  return w
}

test('T-65-06 steps go to dev in order while a red deploy and a red dev run do not stop them', (t) => {
  const w = world(t)
  w.pr(1, 'step-91-a', { 'a.txt': 'a\n' })
  w.pr(2, 'step-92-b', { 'b.txt': 'b\n' })
  w.pr(3, 'step-93-c', { 'c.txt': 'c\n' }, 'step-92-b')
  w.pr(4, 'rc-2026-12-01', { 'rc.txt': 'rc\n' })
  w.defaults.deploy = 'failure'
  w.devRun = 'failure'
  const main = w.rev('origin/main')
  w.ticks(5)

  assert.deepEqual(
    w.state().merged.map((m) => m.pr),
    [3, 2, 1],
  )
  for (const file of ['a.txt', 'b.txt', 'c.txt']) w.onDev(file)
  // Each was merged on top of the one before.
  assert.deepEqual(
    w
      .git('log', '--first-parent', '--format=%s', 'origin/dev', '-3')
      .split('\n'),
    [3, 2, 1].map(
      (n) => `Merge pull request #${n} from me/${w.all[n].headRefName}`,
    ),
  )
  // Based on main, the PRs were moved to dev before they counted.
  assert.equal(w.called('pr edit 1 --base dev'), 1)
  assert.equal(w.called('pr edit 2 --base dev'), 1)
  assert.equal(w.called('pr edit 3 --base dev'), 1)
  assert.equal(w.rev('origin/main'), main, 'main never moves')
  assert.equal(w.called('pr merge 4'), 0)
  assert.ok(!w.state().jobs.some((j) => j.pr === 4), 'not queued')
  assert.equal(w.called('pr edit 4'), 0)
  assert.equal(w.called('--force'), 0)
})

test('T-65-06 a release candidate pull request is held when asked for by number', (t) => {
  const w = world(t)
  w.pr(4, 'rc-2026-12-01', { 'rc.txt': 'rc\n' })
  w.start({ only: ['#4'] })
  w.ticks(2)
  assert.deepEqual(w.state().held, [
    { pr: 4, branch: 'rc-2026-12-01', reason: 'is a release candidate' },
  ])
  assert.deepEqual(w.state().jobs, [])
  assert.equal(w.called('pr merge'), 0)
  assert.equal(w.called('pr edit 4'), 0)
})

test('T-65-07 no candidate while a PR is in CI or the dev run is pending or red', (t) => {
  const w = world(t)
  w.pr(1, 'step-91-a', { 'a.txt': 'a\n' })
  w.pr(2, 'step-92-b', { 'b.txt': 'b\n' })
  w.pr(3, 'step-93-c', { 'c.txt': 'c\n' }).isDraft = true
  w.defaults['ci-passed'] = undefined
  w.devRun = 'success'
  // #1 is in CI, #2 waits for the lane.
  w.ticks(3)
  assert.equal(w.phase(1), 'ci')
  assert.equal(w.called('pr create'), 0)

  w.defaults['ci-passed'] = 'success'
  w.ticks(3)
  assert.deepEqual(
    w.state().merged.map((m) => m.pr),
    [2, 1],
  )
  assert.equal(w.called('pr create'), 1, 'the held draft #3 does not matter')
})

test('T-65-07 a pending or red dev run makes no candidate, a green one does', (t) => {
  const w = world(t)
  w.pr(1, 'step-91-a', { 'a.txt': 'a\n' })
  w.ticks(2)
  for (const run of [undefined, 'in_progress', 'failure']) {
    w.devRun = run
    w.ticks(2)
    assert.equal(w.called('pr create'), 0, String(run))
  }
  assert.equal(w.notices('Full run on dev is red').length, 1)
  assert.match(w.state().note, /full run of dev is red: .*runs\//)
  w.devRun = 'success'
  w.ticks(2)
  assert.equal(w.called('pr create'), 1)
  assert.equal(w.state().note, '')
})

test('T-65-07 a candidate has the tree of dev and lists what main lacks', (t) => {
  const w = ready(world(t))
  w.pr(1, 'step-91-a', { 'apps/api/drizzle/0001_x.sql': 'a\n' }).title = 'Add a'
  w.pr(2, 'step-92-b', { 'b.txt': 'b\n' }).title = 'Add b'
  w.ticks(5)
  w.advance('dev', { 'direct.txt': 'd\n' }, 'Fix straight on dev')
  w.ticks(2)

  const dev = w.rev('origin/dev')
  const [pr] = w.prs.filter((p) => p.headRefName.startsWith('rc-'))
  assert.equal(pr.headRefName, RC)
  assert.equal(pr.baseRefName, 'main')
  assert.equal(pr.title, 'Release candidate 2026-12-23')
  assert.equal(w.rev(`origin/${RC}^{tree}`), w.rev(`${dev}^{tree}`))
  // Main is contained in dev, still the tip is a commit of its own.
  assert.notEqual(w.rev(`origin/${RC}`), dev)
  assert.ok(
    w.sh('git', ['merge-base', '--is-ancestor', dev, `origin/${RC}`]).ok,
  )
  const { body } = pr
  const at = (text) => {
    assert.ok(body.includes(text), `${text}\n${body}`)
    return body.indexOf(text)
  }
  assert.ok(at('- #1 Add a') < at('- #2 Add b'), 'in merge order')
  at('- Fix straight on dev')
  at('- `apps/api/drizzle/0001_x.sql`')
  at(`https://example.test/runs/${dev}`)
  at('deploys to production')
  assert.equal(w.called('pr create'), 1)
})

test('T-65-07 a second candidate on the same day gets -2, none when the trees are equal', (t) => {
  const w = candidate(t)
  const [first] = w.prs.filter((p) => p.headRefName === RC)
  w.mergeByUser(first.number)
  // The merge commit on main is not on dev, the trees are equal.
  w.ticks(3)
  assert.equal(w.called('pr create'), 1)

  w.pr(2, 'step-92-b', { 'b.txt': 'b\n' })
  w.ticks(3)
  assert.equal(w.called('pr create'), 2)
  const second = w.prs.find((p) => p.headRefName.startsWith('rc-'))
  assert.equal(second.headRefName, `${RC}-2`)
  assert.equal(second.title, 'Release candidate 2026-12-23')
  assert.equal(
    w.rev(`origin/${RC}-2^{tree}`),
    w.rev('origin/dev^{tree}'),
    'main was merged into it without changing the tree',
  )
  assert.notEqual(w.rev(`origin/${RC}-2`), w.rev('origin/dev'))
  assert.ok(
    w.sh('git', [
      'merge-base',
      '--is-ancestor',
      'origin/main',
      `origin/${RC}-2`,
    ]).ok,
  )
})

test('T-65-07 a change that exists only on main causes one notification and no push', (t) => {
  for (const file of ['main.txt', 'code.txt']) {
    // `code.txt` also changes on dev: a conflict, not just a different tree.
    const w = ready(world(t))
    w.advance('main', { [file]: 'main\n' })
    w.advance('dev', { 'code.txt': 'dev\n' })
    w.ticks(4)
    assert.equal(w.notices('No release candidate').length, 1, file)
    assert.equal(w.called('pr create'), 0)
    assert.equal(w.git('ls-remote', '--heads', 'origin', 'rc-*'), '')
    assert.equal(w.called('push origin'), 0)
  }
})

test('T-65-08 a newer green dev updates the open candidate without a force-push', (t) => {
  const w = candidate(t)
  const before = w.rev(`origin/${RC}`)
  const [pr] = w.prs.filter((p) => p.headRefName === RC)
  w.pr(2, 'step-92-b', { 'b.txt': 'b\n' }).title = 'Add b'
  w.ticks(3)

  assert.equal(w.called('pr create'), 1, 'no second pull request')
  assert.equal(w.rev(`origin/${RC}^{tree}`), w.rev('origin/dev^{tree}'))
  assert.notEqual(w.rev(`origin/${RC}`), w.rev('origin/dev'))
  assert.ok(
    w.sh('git', ['merge-base', '--is-ancestor', before, `origin/${RC}`]).ok,
  )
  assert.equal(w.called(`pr edit ${pr.number} --body-file`), 1)
  assert.match(pr.body, /- #2 Add b/)
  assert.equal(w.state().candidate.dev, w.rev('origin/dev'))
  assert.ok(!w.calls.some((c) => /push.*( -f|--force|\+)/.test(c)))
})

test('T-65-08 a draft candidate is left alone', (t) => {
  const w = candidate(t)
  const before = w.rev(`origin/${RC}`)
  w.prs.find((p) => p.headRefName === RC).isDraft = true
  w.pr(2, 'step-92-b', { 'b.txt': 'b\n' })
  w.ticks(4)
  assert.equal(w.rev(`origin/${RC}`), before)
  assert.equal(w.called('--body-file'), 1, 'only the first body')
  assert.equal(w.called('pr create'), 1)
})

test('T-65-08 a closed candidate stays closed for that commit, also after a restart', (t) => {
  const w = candidate(t)
  const [pr] = w.prs.filter((p) => p.headRefName === RC)
  w.close(pr.number)
  w.ticks(3)
  assert.equal(w.called('pr create'), 1)
  assert.equal(w.state().candidate, null)
  w.start()
  w.ticks(3)
  assert.equal(w.called('pr create'), 1, 'not opened again after a restart')

  w.pr(2, 'step-92-b', { 'b.txt': 'b\n' })
  w.ticks(3)
  assert.equal(w.called('pr create'), 2, 'a newer commit makes a new one')
  assert.equal(w.state().candidate.branch, `${RC}-2`)
})

test('T-65-08 the candidate state goes testing, ready, red; the watchdog never merges it', (t) => {
  const w = ready(world(t))
  w.pr(1, 'step-91-a', { 'a.txt': 'a\n' })
  w.ticks(2)
  w.defaults['ci-passed'] = undefined
  // Main is contained in dev, still the tip is a commit of its own.
  const parents = w
    .git('rev-list', '--parents', '-1', `origin/${RC}`)
    .split(' ')
    .slice(1)
  assert.deepEqual(
    parents.sort(),
    [w.rev('origin/dev'), w.rev('origin/main')].sort(),
  )
  const sees = (state) => {
    w.ticks(2)
    const { candidate: c } = w.state()
    assert.equal(c.state, state)
    assert.deepEqual([c.branch, c.dev], [RC, w.rev('origin/dev')])
    assert.equal(typeof c.pr, 'number')
    return c
  }
  sees('testing')
  // The green push run of dev reports on the dev sha, not on the candidate's.
  w.checks[`${w.rev('origin/dev')} ci-passed`] = 'success'
  sees('testing')
  // A run that ended before the candidate was pushed does not count either.
  const tip = `${w.rev(`origin/${RC}`)} ci-passed`
  w.checks[tip] = 'success'
  w.checkTimes[tip] = '2026-12-20T00:00:00Z'
  sees('testing')
  assert.equal(w.called('Release candidate ready to merge'), 0)
  delete w.checkTimes[tip]
  delete w.checks[tip]
  w.defaults['ci-passed'] = 'success'
  const { pr } = sees('ready')
  w.checks[`${w.rev(`origin/${RC}`)} ci-passed`] = 'failure'
  sees('red')
  assert.equal(w.called(`pr merge ${pr}`), 0)
  assert.equal(w.called('pr merge'), 1, 'only #1')
})

test('T-65-08 each notification comes once, also after a restart', (t) => {
  const w = candidate(t)
  const shown = (title) => w.notices(title).length
  const again = () => {
    w.ticks(3)
    w.start()
    w.ticks(3)
  }
  again()
  assert.equal(shown('Release candidate ready to merge'), 1)

  const rc = w.rev(`origin/${RC}`)
  w.checks[`${rc} ci-passed`] = 'failure'
  again()
  assert.equal(shown('Release candidate is red'), 1)

  w.devRun = 'failure'
  w.checks[`${rc} ci-passed`] = 'success'
  w.pr(2, 'step-92-b', { 'b.txt': 'b\n' })
  again()
  assert.equal(shown('Full run on dev is red'), 1)
  assert.match(
    w.notices('Full run on dev is red')[0].body,
    /runs\//,
    'with the link',
  )

  w.defaults.deploy = 'failure'
  again()
  assert.equal(shown('Deploy failed'), 1)
  assert.match(w.state().note, /deploy of main failed/)
})

test('T-65-06 without origin/dev nothing is touched, the watchdog says so once and keeps polling', (t) => {
  const w = world(t)
  const logs = []
  w.start({ log: (line) => logs.push(line) })
  w.pr(1, 'step-91-a', { 'a.txt': 'a\n' })
  w.git('push', 'origin', '--delete', 'dev')
  const hint =
    'origin/dev not found: create dev (README, Switch-over) and git fetch'

  w.ticks(3)
  // The message, then its notice.
  assert.deepEqual(logs, [hint, `Integration waits: ${hint}`])
  assert.deepEqual(
    w.notices('Integration waits').map((n) => n.body),
    [hint],
  )
  for (const text of ['pr edit', 'pr merge', 'pr create', 'push origin'])
    assert.equal(w.called(text), 0, text)
  assert.equal(w.called('pr list'), 0)

  // `pnpm req:queue` prints the same and exits 1.
  const queue = fileURLToPath(new URL('./queue.mjs', import.meta.url))
  const r = spawnSync('node', [queue], { cwd: w.repo, env, encoding: 'utf8' })
  assert.equal(r.status, 1)
  assert.equal(r.stderr.trim(), hint)
  assert.equal(r.stdout, '')

  w.git('push', 'origin', 'main:dev')
  w.ticks(2)
  assert.equal(w.called('pr merge 1'), 1)
})

// A started worker, with its question and the terminals it leaves behind.
const stuck = (t) => {
  const w = world(t)
  w.pr(1, 'step-91-a', { 'code.txt': 'a\n' })
  w.advance('dev', { 'code.txt': 'dev\n' })
  return w
}

test('T-66-04 a worker starts in the space of the caller and solved ends its terminal', (t) => {
  const w = stuck(t)
  w.runner.tick()
  assert.equal(w.phase(1), 'solving')
  assert.equal(w.called('--label herdr.space=w1'), 1)
  assert.equal(w.called('--name solve-1'), 1)
  assert.equal(w.terms.length, 1)
  fs.writeFileSync(path.join(w.dir(1), 'code.txt'), 'both\n')
  w.sh('git', ['add', 'code.txt'], w.dir(1))
  w.sh('git', ['commit', '--no-edit'], w.dir(1))
  w.result(1, 'solved')
  w.runner.tick()
  assert.deepEqual(w.terms, [])
  assert.ok(
    w.calls.every((c) => !/^herdr /.test(c)),
    'herdr is never called',
  )
})

test('T-66-04 a blocked worker becomes a question and keeps its terminal', (t) => {
  const w = stuck(t)
  w.runner.tick()
  w.terms[0].status = 'blocked'
  w.runner.tick()
  const [job] = w.state().jobs
  assert.deepEqual([job.phase, job.worker], ['asking', 'solve-1'])
  assert.equal(w.terms.length, 1)
  assert.equal(w.notices('Integration needs you').length, 1)
  // Still blocked: still a question, no second notice.
  w.runner.tick()
  assert.equal(w.phase(1), 'asking')
  assert.equal(w.notices('Integration needs you').length, 1)
  // Working again after an answer: the job continues.
  w.terms[0].status = 'working'
  w.runner.tick()
  assert.equal(w.phase(1), 'solving')
})

test('T-66-04 a worker that starts blocked is a question with its worker', (t) => {
  const w = stuck(t)
  w.status = 'blocked'
  w.runner.tick()
  const [job] = w.state().jobs
  assert.deepEqual([job.phase, job.worker], ['asking', 'solve-1'])
  assert.match(job.note, /solve-1 \(t\d+\) is blocked/)
  assert.equal(w.terms.length, 1, 'the terminal stays')
  assert.equal(w.state().notices[0].worker, 'solve-1')
  w.runner.tick()
  assert.equal(w.phase(1), 'asking', 'a blocked worker does not continue')
})

test('T-66-04 a worker that did not start at all is a question without a worker', (t) => {
  const w = stuck(t)
  w.startError = 'no pty'
  w.runner.tick()
  const [job] = w.state().jobs
  assert.deepEqual([job.phase, job.worker], ['asking', null])
  assert.match(job.note, /the worker did not start: hc run failed: no pty/)
  assert.deepEqual(w.terms, [])
  assert.equal(w.state().notices[0].worker, undefined)
})

test('T-66-04 a worker whose Claude quit is gone, and a name that is taken is no worker', (t) => {
  const w = stuck(t)
  w.runner.tick()
  // hc drops the status when Claude quits and the shell is left.
  Object.assign(w.terms[0], { agent: 'fish', status: undefined })
  w.runner.tick()
  const [job] = w.state().jobs
  assert.deepEqual([job.phase, job.worker], ['asking', null])
  assert.match(job.note, /ended without a result/)
  assert.deepEqual(w.terms, [], 'the left shell is closed')

  // Somebody else's terminal has the name: it is never taken over or killed.
  const other = stuck(t)
  other.terms.push({ address: 't9', name: 'solve-1', state: 'live' })
  other.runner.tick()
  const [asked] = other.state().jobs
  assert.deepEqual([asked.phase, asked.worker], ['asking', null])
  assert.equal(other.called('hc kill'), 0)
})

test('T-66-04 without HC_TERMINAL_ID it exits 1 with one sentence', (t) => {
  const script = fileURLToPath(new URL('./integrate.mjs', import.meta.url))
  const clean = { ...env }
  delete clean.HC_TERMINAL_ID
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'req-integrate-main-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const r = spawnSync('node', [script], {
    ...{ cwd: dir, encoding: 'utf8' },
    env: { ...clean, XDG_STATE_HOME: dir },
  })
  assert.equal(r.status, 1)
  assert.match(
    r.stderr.trim(),
    /^run this in a terminal of the Herdr desktop app/,
  )
  assert.equal(r.stderr.trim().split('\n').length, 1)
  assert.equal(r.stdout, '')
})

test('T-66-05 a question, a red deploy and a ready candidate each add one notice', (t) => {
  const w = ready(world(t))
  w.pr(1, 'step-91-a', { 'code.txt': 'a\n' })
  w.advance('dev', { 'code.txt': 'dev\n' })
  w.runner.tick()
  w.result(1, 'ask: A or B?')
  w.defaults.deploy = 'failure'
  w.ticks(2)
  w.defaults.deploy = 'success'
  const keys = () => w.state().notices.map((n) => n.key)
  const titles = () => w.state().notices.map((n) => n.title)
  // The waiting question leaves the lane idle, so a candidate is offered.
  assert.deepEqual(titles(), [
    ...['Release candidate ready to merge', 'Deploy failed'],
    'Integration needs you',
  ])
  const [offer, deploy, question] = w.state().notices
  assert.deepEqual(Object.keys(question).sort(), [
    ...['at', 'body', 'key', 'pr', 'title', 'worker'],
  ])
  assert.deepEqual(
    [question.pr, question.worker, question.body],
    [1, 'solve-1', '#1 A or B?'],
  )
  assert.match(question.at, /^2026-12-23T\d\d:00:00\.000Z$/)
  assert.deepEqual(Object.keys(deploy).sort(), ['at', 'body', 'key', 'title'])

  // The same events again, in the next rounds and after a restart.
  w.ticks(2)
  w.start()
  w.ticks(2)
  assert.equal(keys().length, 3)
  assert.equal(offer.pr, w.state().candidate.pr)
  assert.deepEqual(Object.keys(offer).sort(), [
    'at',
    'body',
    'key',
    'pr',
    'title',
  ])
})

test('T-66-05 the same question after an answer is a new event, the 21st drops the oldest for good', (t) => {
  const w = stuck(t)
  w.runner.tick()
  w.result(1, 'ask: A or B?')
  w.runner.tick()
  assert.equal(w.notices('Integration needs you').length, 1)
  // The worker answers and continues, then asks again: a new event.
  w.terms[0].status = 'working'
  w.result(1, '')
  w.runner.tick()
  assert.equal(w.phase(1), 'solving')
  w.result(1, 'ask: C or D?')
  w.runner.tick()
  assert.equal(w.notices('Integration needs you').length, 2)
  assert.deepEqual(
    w.state().notices.map((n) => n.body),
    ['#1 C or D?', '#1 A or B?'],
  )

  // Twenty more events: the first two fall off and stay gone.
  const first = w.state().notices.at(-1).key
  for (let i = 0; i < 20; i++) w.runner.notify(`event ${i}`, 'Event', `${i}`)
  w.runner.save()
  const { notices } = w.state()
  assert.equal(notices.length, 20)
  assert.equal(notices[0].key, 'event 19', 'newest first')
  assert.ok(!notices.some((n) => n.key === first))
  w.start()
  w.runner.notify(first, 'Back', 'again')
  w.runner.notify('event 0', 'Back', 'again')
  w.runner.save()
  assert.equal(w.state().notices.length, 20)
  assert.ok(w.state().notices.every((n) => n.title !== 'Back'))
  const keys = w.state().notices.map((n) => n.key)
  assert.equal(new Set(keys).size, keys.length, 'each key once')
})

test('T-66-05 after a restart another question on the same commit is a new notice', (t) => {
  const w = stuck(t)
  w.runner.tick()
  w.result(1, 'ask: A or B?')
  w.runner.tick()
  for (const question of ['A or B?', 'C or D?']) {
    w.terms = []
    w.start()
    // The unfinished merge is still there, so a fresh worker starts.
    w.runner.tick()
    w.result(1, `ask: ${question}`)
    w.runner.tick()
  }
  assert.deepEqual(
    w.notices('Integration needs you').map((n) => n.body),
    ['#1 C or D?', '#1 A or B?'],
  )
})
