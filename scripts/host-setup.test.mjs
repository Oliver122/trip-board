import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import {
  chmodSync,
  copyFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { setTimeout as sleep } from 'node:timers/promises'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { URL, fileURLToPath } from 'node:url'

// T-50-08 (R-50-09, R-50-10): scripts/host-setup.sh in a throwaway openSUSE Leap
// container, in systemd-less mode. Installing openssh and sudo takes a few minutes.
const script = fileURLToPath(new URL('./host-setup.sh', import.meta.url))
const image =
  'opensuse/leap:15.6@sha256:79be7751205ea84559990fb76b1bec71e38d6fad41c70a4f6c921b803b58f421'

const dockerOk = spawnSync('docker', ['info'], { stdio: 'ignore' }).status === 0
const skip = dockerOk ? false : process.env.CI ? false : 'docker is not usable'

// Every file the script writes, for the "a second run changes nothing" check.
const written = [
  '/etc/ssh/sshd_config.d/00-trip-board.conf',
  '/home/admin/.ssh/authorized_keys',
  '/home/deploy/.ssh/authorized_keys',
  '/etc/sudoers.d/trip-board-admin',
  '/etc/sudoers.d/trip-board-deploy',
  '/usr/local/bin/trip-board-deploy',
  '/usr/local/bin/trip-board-backup',
  '/etc/docker/daemon.json',
  '/etc/systemd/journald.conf.d/trip-board.conf',
  '/etc/systemd/system/trip-board-security-updates.service',
  '/etc/systemd/system/trip-board-security-updates.timer',
  '/etc/systemd/system/trip-board-backup.service',
  '/etc/systemd/system/trip-board-backup.timer',
  '/etc/systemd/system/trip-board-backup-check.service',
  '/etc/systemd/system/trip-board-backup-check.timer',
  '/etc/fail2ban/jail.d/trip-board.local',
]

let tmp
let name
let adminKey
let deployKey
const privateKeys = {}

function docker(args, options = {}) {
  return execFileSync('docker', args, { encoding: 'utf8', ...options })
}

function sh(command) {
  return spawnSync('docker', ['exec', name, 'bash', '-c', command], {
    encoding: 'utf8',
  })
}

function setup(env = {}) {
  const args = ['exec', '-e', 'HOST_SETUP_NO_SYSTEMD=1']
  for (const [k, v] of Object.entries(env)) args.push('-e', `${k}=${v}`)
  args.push(name, 'bash', '/work/host-setup.sh')
  return spawnSync('docker', args, { encoding: 'utf8' })
}

function makeKey(label) {
  const file = join(tmp, label)
  execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', file])
  privateKeys[label] = readFileSync(file, 'utf8')
  return readFileSync(`${file}.pub`, 'utf8').trim()
}

function snapshot() {
  const list = written.map((f) => `'${f}'`).join(' ')
  const r = sh(`sha256sum ${list}; stat -c '%n %Y %a %U:%G' ${list}`)
  assert.equal(r.status, 0, r.stderr)
  return r.stdout
}

before(
  () => {
    if (skip) return
    tmp = mkdtempSync(join(tmpdir(), 'host-setup-'))
    adminKey = makeKey('admin')
    deployKey = makeKey('deploy')
    // Stubs: this test is about host-setup.sh, not about the two scripts it installs.
    for (const file of ['trip-board-deploy', 'trip-board-backup']) {
      writeFileSync(join(tmp, file), '#!/bin/bash\necho stub\n')
      chmodSync(join(tmp, file), 0o755)
    }
    copyFileSync(script, join(tmp, 'host-setup.sh'))
    name = `tb50-host-setup-${process.pid}`
    docker([
      'run',
      '-d',
      '--name',
      name,
      '-v',
      `${tmp}:/work:ro`,
      image,
      'sleep',
      'infinity',
    ])
    // Only the main repository and three tries: the update mirrors time out.
    const r = sh(
      'for i in 1 2 3; do zypper --non-interactive install --repo repo-oss --no-recommends openssh sudo python3 shadow diffutils gawk findutils util-linux >/dev/null && exit 0; sleep 10; done; exit 1',
    )
    assert.equal(r.status, 0, r.stdout + r.stderr)
    // A plain main config that includes the drop-in directory.
    const c = sh(
      "printf 'Include /etc/ssh/sshd_config.d/*.conf\\n' > /etc/ssh/sshd_config && mkdir -p /etc/ssh/sshd_config.d",
    )
    assert.equal(c.status, 0, c.stderr)
  },
  { timeout: 600_000 },
)

after(() => {
  if (name) spawnSync('docker', ['rm', '-f', name], { stdio: 'ignore' })
  if (tmp) rmSync(tmp, { recursive: true, force: true })
})

test(
  'T-50-08 a missing, invalid or repeated key exits 1 before anything is written',
  { skip },
  () => {
    const cases = [
      ['no admin key', { DEPLOY_SSH_KEY: deployKey }, /ADMIN_SSH_KEY is empty/],
      ['no deploy key', { ADMIN_SSH_KEY: adminKey }, /DEPLOY_SSH_KEY is empty/],
      [
        'private key',
        { ADMIN_SSH_KEY: privateKeys.admin, DEPLOY_SSH_KEY: deployKey },
        /PRIVATE key/,
      ],
      [
        'key with options',
        {
          ADMIN_SSH_KEY: `command="id" ${adminKey}`,
          DEPLOY_SSH_KEY: deployKey,
        },
        /plain public key/,
      ],
      [
        'two lines',
        {
          ADMIN_SSH_KEY: `${adminKey}\n${deployKey}`,
          DEPLOY_SSH_KEY: deployKey,
        },
        /one line/,
      ],
      [
        'garbage',
        { ADMIN_SSH_KEY: 'ssh-ed25519 AAAA', DEPLOY_SSH_KEY: deployKey },
        /not a valid public key/,
      ],
      [
        'same key twice',
        { ADMIN_SSH_KEY: adminKey, DEPLOY_SSH_KEY: adminKey },
        /same key/,
      ],
    ]
    for (const [label, env, message] of cases) {
      const r = setup(env)
      assert.equal(r.status, 1, `${label}: ${r.stdout}${r.stderr}`)
      assert.match(r.stderr, message, label)
    }
    const check = sh(
      'id admin 2>&1; id deploy 2>&1; ls /etc/ssh/sshd_config.d /etc/sudoers.d /usr/local/bin 2>&1',
    )
    assert.doesNotMatch(check.stdout, /uid=/, 'no user was created')
    assert.doesNotMatch(check.stdout, /trip-board/, 'no file was written')
  },
)

test(
  'T-50-08 an sshd config that sshd -t rejects exits 1 and leaves no drop-in',
  { skip },
  () => {
    sh("printf 'Bogus yes\\n' >> /etc/ssh/sshd_config")
    try {
      const r = setup({ ADMIN_SSH_KEY: adminKey, DEPLOY_SSH_KEY: deployKey })
      assert.equal(r.status, 1, r.stdout + r.stderr)
      assert.match(r.stderr, /sshd -t rejected/)
      const check = sh('ls /etc/ssh/sshd_config.d')
      assert.doesNotMatch(check.stdout, /00-trip-board/)
    } finally {
      sh("sed -i '/^Bogus yes$/d' /etc/ssh/sshd_config")
    }
  },
)

test(
  'T-50-08 a main config that sets a value before the Include is refused',
  { skip },
  () => {
    sh(
      "printf 'PermitRootLogin yes\\nInclude /etc/ssh/sshd_config.d/*.conf\\n' > /etc/ssh/sshd_config",
    )
    try {
      const r = setup({ ADMIN_SSH_KEY: adminKey, DEPLOY_SSH_KEY: deployKey })
      assert.equal(r.status, 1, r.stdout + r.stderr)
      assert.match(r.stderr, /permitrootlogin/)
      const check = sh('ls /etc/ssh/sshd_config.d')
      assert.doesNotMatch(check.stdout, /00-trip-board/)
    } finally {
      sh(
        "printf 'Include /etc/ssh/sshd_config.d/*.conf\\n' > /etc/ssh/sshd_config",
      )
    }
  },
)

test(
  'T-50-08 the files are right, sshd -t passes and a second run changes no file',
  { skip, timeout: 120_000 },
  async () => {
    // An existing daemon.json keeps its other keys.
    sh(
      'mkdir -p /etc/docker && echo \'{"debug": true}\' > /etc/docker/daemon.json',
    )
    const env = { ADMIN_SSH_KEY: adminKey, DEPLOY_SSH_KEY: deployKey }
    const first = setup(env)
    assert.equal(first.status, 0, first.stdout + first.stderr)
    assert.match(first.stdout, /KEEP THIS SESSION OPEN/)

    const dropin = sh('cat /etc/ssh/sshd_config.d/00-trip-board.conf').stdout
    for (const line of [
      'PermitRootLogin no',
      'PasswordAuthentication no',
      'KbdInteractiveAuthentication no',
      'MaxAuthTries 3',
      'AllowUsers admin deploy',
    ]) {
      assert.ok(dropin.split('\n').includes(line), `drop-in has ${line}`)
    }
    assert.equal(sh('sshd -t').status, 0, 'sshd -t passes')

    const deployKeys = sh('cat /home/deploy/.ssh/authorized_keys').stdout
    assert.equal(
      deployKeys,
      `command="/usr/local/bin/trip-board-deploy",restrict ${deployKey}\n`,
    )
    assert.equal(
      sh('cat /home/admin/.ssh/authorized_keys').stdout,
      `${adminKey}\n`,
    )
    // Root owns deploy's key file and its directories: deploy cannot widen them.
    assert.equal(
      sh(
        "stat -c '%U %a' /home/deploy /home/deploy/.ssh /home/deploy/.ssh/authorized_keys",
      ).stdout,
      'root 755\nroot 755\nroot 644\n',
    )
    assert.equal(
      sh('getent shadow admin deploy | cut -d: -f2 | sort -u').stdout,
      '*\n',
      'accounts are not locked',
    )
    assert.equal(sh('id -nG deploy | grep -qw docker').status, 1)

    assert.equal(
      sh('cat /etc/sudoers.d/trip-board-deploy').stdout,
      'deploy ALL=(root) NOPASSWD: /usr/local/bin/trip-board-deploy\n',
    )
    assert.equal(
      sh('cat /etc/sudoers.d/trip-board-admin').stdout,
      'admin ALL=(ALL) NOPASSWD: ALL\n',
    )
    assert.equal(sh('visudo -c').status, 0)
    assert.equal(
      sh("stat -c '%a %U' /etc/sudoers.d/trip-board-*").stdout,
      '440 root\n440 root\n',
    )
    assert.equal(
      sh(
        "stat -c '%a %U:%G' /usr/local/bin/trip-board-deploy /opt/trip-board /var/lib/trip-board",
      ).stdout,
      '755 root:root\n755 root:root\n755 root:root\n',
    )

    const daemon = JSON.parse(sh('cat /etc/docker/daemon.json').stdout)
    assert.deepEqual(daemon, {
      debug: true,
      'log-driver': 'journald',
      'live-restore': true,
      'no-new-privileges': true,
    })
    // T-68-01 (R-68-01): a nightly timer runs the backup, an hourly one the check.
    const unit = (file) => sh(`cat /etc/systemd/system/${file}`).stdout
    assert.match(
      unit('trip-board-backup.service'),
      /^ExecStart=\/usr\/local\/bin\/trip-board-backup run$/m,
    )
    assert.match(
      unit('trip-board-backup.timer'),
      /^OnCalendar=\*-\*-\* 02:30:00$/m,
    )
    assert.match(
      unit('trip-board-backup-check.service'),
      /^ExecStart=\/usr\/local\/bin\/trip-board-backup check$/m,
    )
    assert.match(unit('trip-board-backup-check.timer'), /^OnCalendar=hourly$/m)
    const jail = sh('cat /etc/fail2ban/jail.d/trip-board.local').stdout
    assert.match(jail, /maxretry = 5/)
    assert.match(jail, /findtime = 10m/)
    assert.match(jail, /bantime = 1h/)

    const before = snapshot()
    await sleep(2000)
    const second = setup(env)
    assert.equal(second.status, 0, second.stdout + second.stderr)
    assert.doesNotMatch(second.stdout, /wrote /, 'a second run writes nothing')
    assert.equal(snapshot(), before, 'checksums and mtimes are unchanged')
  },
)

// ---- Service handling, with stub commands (no systemd in the container).
// The stubs sit in /usr/local/bin, which the script keeps at the front of PATH,
// and log every call to /tmp/calls.log.
const stubs = {
  systemctl: `#!/bin/bash
echo "systemctl $*" >> /tmp/calls.log
case $1 in
  is-active) exit 0 ;;
  restart) if [[ $2 == docker && -f /tmp/lose ]]; then : > /tmp/containers; fi ;;
esac
exit 0
`,
  docker: `#!/bin/bash
echo "docker $*" >> /tmp/calls.log
case $1 in
  ps)
    if [[ " $* " != *" -q "* ]]; then cat /tmp/containers 2>/dev/null
    elif [[ -f /tmp/inspect.json ]]; then echo abc123
    fi
    ;;
  inspect) cat /tmp/inspect.json ;;
esac
exit 0
`,
  swapon: `#!/bin/bash
echo "/swapfile file 2G"
`,
  zypper: `#!/bin/bash
echo "zypper $*" >> /tmp/calls.log
`,
  'firewall-cmd': `#!/bin/bash
echo "firewall-cmd $*" >> /tmp/calls.log
S=/tmp/fw-services; P=/tmp/fw-ports; touch $S $P
for a in "$@"; do
  v=\${a#*=}
  case $a in
    --get-default-zone) echo public; exit 0 ;;
    --query-service=*) grep -qxF "$v" $S; exit $? ;;
    --add-service=*) echo "$v" >> $S; exit 0 ;;
    --remove-service=*) grep -vxF "$v" $S > $S.new; mv $S.new $S; exit 0 ;;
    --list-services) cat $S; exit 0 ;;
    --list-ports) cat $P; exit 0 ;;
    --remove-port=*) grep -vxF "$v" $P > $P.new; mv $P.new $P; exit 0 ;;
  esac
done
exit 0
`,
}

function installStubs() {
  for (const [file, text] of Object.entries(stubs)) {
    writeFileSync(join(tmp, `stub-${file}`), text)
    const r = sh(
      `install -m 755 /work/stub-${file} /usr/local/bin/${file}; rm -f /tmp/calls.log`,
    )
    assert.equal(r.status, 0, r.stderr)
  }
}

function runFull(env = {}) {
  const args = ['exec']
  for (const [k, v] of Object.entries(env)) args.push('-e', `${k}=${v}`)
  args.push(name, 'bash', '/work/host-setup.sh')
  return spawnSync('docker', args, { encoding: 'utf8' })
}

const keys = () => ({ ADMIN_SSH_KEY: adminKey, DEPLOY_SSH_KEY: deployKey })
const calls = () => sh('cat /tmp/calls.log').stdout.trim().split('\n')
const reset = () =>
  sh(
    'rm -f /tmp/calls.log /tmp/lose /tmp/inspect.json; printf "" > /tmp/containers',
  )
const dropLiveRestore = () =>
  sh(
    `python3 -c "import json;p='/etc/docker/daemon.json';d=json.load(open(p));d.pop('live-restore');json.dump(d,open(p,'w'))"`,
  )

test(
  'T-50-08 the firewall allows ssh and http before it removes anything, and sshd is reloaded last',
  { skip, timeout: 120_000 },
  () => {
    installStubs()
    sh('rm -f /etc/ssh/sshd_config.d/00-trip-board.conf')
    sh('printf "dhcpv6-client\\ncockpit\\n" > /tmp/fw-services')
    sh('printf "8080/tcp\\n" > /tmp/fw-ports')
    reset()
    const r = runFull(keys())
    assert.equal(r.status, 0, r.stdout + r.stderr)
    const log = calls()
    const firstRemove = log.findIndex((l) => /--remove-(service|port)/.test(l))
    const addSsh = log.findIndex((l) => l.includes('--add-service=ssh'))
    const addHttp = log.findIndex((l) => l.includes('--add-service=http'))
    assert.ok(addSsh >= 0 && addHttp >= 0, 'ssh and http are added')
    assert.ok(firstRemove > addSsh && firstRemove > addHttp, 'ssh comes first')
    assert.equal(
      sh('cat /tmp/fw-services /tmp/fw-ports').stdout,
      'ssh\nhttp\n',
      'only ssh and http are left; the extra port is gone',
    )
    const systemctl = log.filter((l) => l.startsWith('systemctl'))
    assert.equal(systemctl.at(-1), 'systemctl reload sshd')
    // T-68-01: the nightly backup and its check are switched on.
    assert.ok(
      log.includes(
        'systemctl enable --now trip-board-backup.timer trip-board-backup-check.timer',
      ),
    )
  },
)

test(
  'T-50-08 a second run with nothing to change calls no reload and no restart',
  { skip, timeout: 120_000 },
  () => {
    reset()
    const r = runFull(keys())
    assert.equal(r.status, 0, r.stdout + r.stderr)
    const changes = calls().filter((l) =>
      /^systemctl (reload|restart|daemon-reload|start)/.test(l),
    )
    assert.deepEqual(changes, [])
    assert.deepEqual(
      calls().filter((l) => /--(add|remove)-|--reload/.test(l)),
      [],
      'the firewall is not touched either',
    )
  },
)

test(
  'T-50-08 daemon.json changed alone reloads docker, then restarts it, and nothing else',
  { skip, timeout: 120_000 },
  () => {
    dropLiveRestore()
    reset()
    sh('echo "abc123 trip-board-postgres-1" > /tmp/containers')
    const r = runFull(keys())
    assert.equal(r.status, 0, r.stdout + r.stderr)
    const systemctl = calls().filter((l) =>
      /^systemctl (reload|restart|daemon-reload|start)/.test(l),
    )
    assert.deepEqual(systemctl, [
      'systemctl reload docker',
      'systemctl restart docker',
    ])
    assert.match(
      sh('cat /etc/docker/daemon.json').stdout,
      /"live-restore": true/,
    )
  },
)

test(
  'T-50-08 a container that does not come back after the Docker restart fails the run and is named',
  { skip, timeout: 120_000 },
  () => {
    dropLiveRestore()
    reset()
    sh('echo "abc123 trip-board-postgres-1" > /tmp/containers; touch /tmp/lose')
    const r = runFull(keys())
    assert.equal(r.status, 1, r.stdout + r.stderr)
    assert.match(r.stderr, /trip-board-postgres-1/)
    sh('rm -f /tmp/lose')
  },
)

test(
  'T-50-08 sshd on a port other than 22 stops the run before the firewall changes',
  { skip, timeout: 120_000 },
  () => {
    sh("printf 'Port 2222\\n' >> /etc/ssh/sshd_config")
    reset()
    try {
      const r = runFull(keys())
      assert.equal(r.status, 1, r.stdout + r.stderr)
      assert.match(r.stderr, /2222/)
      assert.deepEqual(
        calls().filter((l) => l.startsWith('firewall-cmd')),
        [],
      )
    } finally {
      sh("sed -i '/^Port 2222$/d' /etc/ssh/sshd_config")
    }
  },
)

// What `docker inspect` says about one container's published ports.
function publish(ports) {
  const container = {
    Name: '/trip-board-web-1',
    NetworkSettings: {
      Ports: Object.fromEntries(
        ports.map(([inside, HostIp, HostPort]) => [
          `${inside}/tcp`,
          [{ HostIp, HostPort }],
        ]),
      ),
    },
  }
  writeFileSync(join(tmp, 'inspect.json'), JSON.stringify([container]))
  const r = sh('cp /work/inspect.json /tmp/inspect.json')
  assert.equal(r.status, 0, r.stderr)
}

const site = [
  [8080, '0.0.0.0', '80'],
  [8443, '0.0.0.0', '443'],
]

test(
  'T-58-01 published ports 80 and 443 pass, also next to loopback ports',
  { skip, timeout: 120_000 },
  () => {
    reset()
    publish([...site, [5432, '127.0.0.1', '5432'], [9000, '::1', '9000']])
    const r = runFull(keys())
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.ok(calls().includes('docker inspect abc123'), 'ports were read')
  },
)

test(
  'T-58-01 any other published port fails the run and is named',
  { skip, timeout: 120_000 },
  () => {
    reset()
    publish([...site, [9001, '0.0.0.0', '8080']])
    const r = runFull(keys())
    assert.equal(r.status, 1, r.stdout + r.stderr)
    assert.match(
      r.stderr,
      /trip-board-web-1 publishes 9001\/tcp on 0\.0\.0\.0:8080/,
    )
    assert.doesNotMatch(r.stderr, /:(80|443)$/m)
    reset()
  },
)
