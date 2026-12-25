#!/usr/bin/env bash
# Lock down a Trip Board host and prepare it for containers. (R-50-09, R-50-10)
# Run as root on openSUSE Leap (zypper) or Debian/Ubuntu (apt). Safe to run again:
# a file is only written when its content differs, and a service is only reloaded
# when one of its files changed.
#
# Env:
#   ADMIN_SSH_KEY   public key (one line) of the person who maintains the host
#   DEPLOY_SSH_KEY  public key (one line) of CI and of `pnpm push`; must differ
#   HOST_SETUP_NO_SYSTEMD=1  skip package installs, services, firewall, swap and
#                            docker checks; still write and validate every file
#                            (used by scripts/host-setup.test.mjs, T-50-08)
#
# Copy this script, deploy/trip-board-deploy and deploy/trip-board-backup to the host
# (there is no checkout there). The script looks for the two next to itself or in
# ../deploy/.
set -euo pipefail

# useradd, sshd and visudo live in the sbin directories.
export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"

DEPLOY_BIN=/usr/local/bin/trip-board-deploy
BACKUP_BIN=/usr/local/bin/trip-board-backup
SSHD_DROPIN=/etc/ssh/sshd_config.d/00-trip-board.conf
NO_SYSTEMD=${HOST_SETUP_NO_SYSTEMD:-0}

say() { printf '==> %s\n' "$*"; }
die() {
  printf 'host-setup: %s\n' "$*" >&2
  exit 1
}

[[ $(id -u) -eq 0 ]] || die 'run this script as root'

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
find_source() {
  local candidate
  for candidate in "$here/$1" "$here/../deploy/$1"; do
    if [[ -f $candidate ]]; then
      printf '%s' "$candidate"
      return 0
    fi
  done
  die "$1 not found next to this script or in ../deploy/"
}
deploy_src=$(find_source trip-board-deploy)
backup_src=$(find_source trip-board-backup)

# ---------------------------------------------------------------- helpers

# ensure_dir PATH MODE OWNER:GROUP — create or fix, touch nothing that is right.
ensure_dir() {
  local path=$1 mode=$2 owner=$3
  [[ -d $path ]] || mkdir -p "$path"
  [[ $(stat -c '%a' "$path") == "$mode" ]] || chmod "$mode" "$path"
  [[ $(stat -c '%U:%G' "$path") == "$owner" ]] || chown "$owner" "$path"
  return 0
}

# write_file PATH MODE OWNER:GROUP < content
# Never put it behind a pipe: that runs it in a subshell, so CHANGED is lost and die
# only ends the subshell. Feed it with a here-string or heredoc.
# Writes only when the content differs (so a second run keeps every mtime), and
# sets CHANGED=1 when it wrote. VALIDATE, if set, is a command run on the new
# content before it is installed; when it fails nothing is installed.
CHANGED=0
write_file() {
  local path=$1 mode=$2 owner=$3 tmp
  CHANGED=0
  tmp=$(mktemp "$path.XXXXXX")
  cat >"$tmp"
  if [[ -n ${VALIDATE:-} ]]; then
    # shellcheck disable=SC2086 # VALIDATE is a command with arguments
    if ! $VALIDATE "$tmp" >/dev/null; then
      rm -f "$tmp"
      die "$path failed validation ($VALIDATE); nothing installed"
    fi
  fi
  if [[ -f $path && ! -L $path ]] && cmp -s "$tmp" "$path"; then
    rm -f "$tmp"
  else
    chmod "$mode" "$tmp"
    chown "$owner" "$tmp"
    mv -f "$tmp" "$path"
    CHANGED=1
    say "wrote $path"
  fi
  [[ $(stat -c '%a' "$path") == "$mode" ]] || chmod "$mode" "$path"
  [[ $(stat -c '%U:%G' "$path") == "$owner" ]] || chown "$owner" "$path"
  return 0
}

# check_key NAME VALUE — one public key line, nothing else. Prints "type base64".
check_key() {
  local name=$1 key=$2 tmp
  key=${key%$'\n'}
  key=${key%$'\r'}
  [[ -n $key ]] || die "$name is empty: set it to a public key (one line)"
  [[ $key != *'PRIVATE KEY'* ]] || die "$name looks like a PRIVATE key; give the public key (.pub)"
  [[ $key != *$'\n'* ]] || die "$name must be one line"
  # Options before the key type (command=, from=) would change what the key may do.
  local re='^(ssh-ed25519|ssh-rsa|ecdsa-sha2-nistp(256|384|521)|sk-ssh-ed25519@openssh\.com|sk-ecdsa-sha2-nistp256@openssh\.com) [A-Za-z0-9+/=]+( [^"]*)?$'
  [[ $key =~ $re ]] || die "$name is not a plain public key line (type, base64, optional comment, no options)"
  tmp=$(mktemp)
  printf '%s\n' "$key" >"$tmp"
  if ! ssh-keygen -l -f "$tmp" >/dev/null 2>&1; then
    rm -f "$tmp"
    die "$name is not a valid public key (ssh-keygen -l refused it)"
  fi
  rm -f "$tmp"
  # shellcheck disable=SC2086 # split into type and base64 on purpose
  set -- $key
  printf '%s %s' "$1" "$2"
}

# ----------------------------------------------- 1. inputs, before any write
# ssh-keygen checks the keys. A fresh host may lack it: install openssh first
# (a package install, not a file of ours), so a bad key still stops us before any write.
if ! command -v ssh-keygen >/dev/null && [[ $NO_SYSTEMD != 1 ]]; then
  if command -v zypper >/dev/null; then
    zypper --non-interactive install --no-recommends openssh >/dev/null
  elif command -v apt-get >/dev/null; then
    apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq openssh-client openssh-server >/dev/null
  fi
fi
command -v ssh-keygen >/dev/null || die 'ssh-keygen is missing (install openssh)'
admin_id=$(check_key ADMIN_SSH_KEY "${ADMIN_SSH_KEY:-}")
deploy_id=$(check_key DEPLOY_SSH_KEY "${DEPLOY_SSH_KEY:-}")
[[ $admin_id != "$deploy_id" ]] || die 'ADMIN_SSH_KEY and DEPLOY_SSH_KEY are the same key; use two keys'
admin_key=${ADMIN_SSH_KEY%$'\n'}
deploy_key=${DEPLOY_SSH_KEY%$'\n'}

if command -v zypper >/dev/null; then
  PM=zypper
elif command -v apt-get >/dev/null; then
  PM=apt
else
  die 'neither zypper nor apt-get found; this script supports openSUSE and Debian/Ubuntu'
fi

# ----------------------------------------------------------- 2. packages
install_packages() {
  [[ $NO_SYSTEMD == 1 ]] && return 0
  say "installing packages with $PM"
  if [[ $PM == zypper ]]; then
    zypper --non-interactive install --no-recommends \
      openssh sudo shadow python3 fail2ban firewalld docker docker-compose age
  else
    export DEBIAN_FRONTEND=noninteractive
    apt-get update -qq
    apt-get install -y -qq openssh-server sudo passwd python3 fail2ban ufw \
      unattended-upgrades docker.io age
    # Compose v2 plugin: package name differs between releases.
    if ! docker compose version >/dev/null 2>&1; then
      apt-get install -y -qq docker-compose-v2 ||
        apt-get install -y -qq docker-compose-plugin ||
        die 'no Docker Compose v2 plugin in the apt sources; add Docker'"'"'s apt repository and re-run'
    fi
  fi
}
install_packages

for tool in useradd usermod visudo sshd python3; do
  command -v "$tool" >/dev/null || die "$tool is missing (install it, then re-run)"
done

# --------------------------------------------- 3. users and keys (first!)
# The accounts must not count as "locked" for sshd: a password field starting
# with `!` can refuse key logins when UsePAM is off, `*` cannot. Neither account
# has a password, and password logins are off.
ensure_user() {
  local name=$1 shell=$2
  if ! id "$name" >/dev/null 2>&1; then
    say "creating user $name"
    useradd --create-home --home-dir "/home/$name" --shell "$shell" "$name"
  fi
  local field
  field=$(getent shadow "$name" | cut -d: -f2)
  [[ $field == '*' ]] || usermod --password '*' "$name"
  return 0
}

bash_bin=$(command -v bash)
ensure_user admin "$bash_bin"
# deploy needs a shell only because sshd runs the forced command through it.
ensure_user deploy "$bash_bin"

# Docker's group is root-equivalent: deploy must not be in it.
if id -nG deploy | tr ' ' '\n' | grep -qx docker; then
  gpasswd -d deploy docker >/dev/null
fi

# admin: key in its own home, owned by admin.
admin_group=$(id -gn admin)
ensure_dir /home/admin/.ssh 700 "admin:$admin_group"
write_file /home/admin/.ssh/authorized_keys 600 "admin:$admin_group" <<<"$admin_key"

# deploy: home, .ssh and authorized_keys belong to root, so deploy cannot widen its
# own key. sshd's StrictModes accepts files owned by root.
ensure_dir /home/deploy 755 root:root
ensure_dir /home/deploy/.ssh 755 root:root
write_file /home/deploy/.ssh/authorized_keys 644 root:root \
  <<<"command=\"$DEPLOY_BIN\",restrict $deploy_key"

# ------------------------------------------------------------- 4. sudoers
# admin has no password and password logins are off, so sudo could never ask for
# one: NOPASSWD is what makes sudo usable for admin at all.
ensure_dir /etc/sudoers.d 750 root:root
VALIDATE='visudo -cf' write_file /etc/sudoers.d/trip-board-admin 440 root:root \
  <<<'admin ALL=(ALL) NOPASSWD: ALL'
# Contract 7: the one rule deploy has.
VALIDATE='visudo -cf' write_file /etc/sudoers.d/trip-board-deploy 440 root:root \
  <<<"deploy ALL=(root) NOPASSWD: $DEPLOY_BIN"

# ----------------------------------------------- 5. deploy script, layout
ensure_dir /usr/local/bin 755 root:root
write_file "$DEPLOY_BIN" 755 root:root <"$deploy_src"
ensure_dir /opt/trip-board 755 root:root
ensure_dir /var/lib/trip-board 755 root:root

# ------------------------------------------------------------ 6. journald
# Container logs go to the journal (journald log driver): keep it on disk. (C-OPS-62)
ensure_dir /etc/systemd/journald.conf.d 755 root:root
write_file /etc/systemd/journald.conf.d/trip-board.conf 644 root:root <<'JOURNALD'
[Journal]
Storage=persistent
SystemMaxUse=1G
MaxRetentionSec=30day
JOURNALD
if [[ $CHANGED == 1 && $NO_SYSTEMD != 1 ]]; then
  mkdir -p /var/log/journal
  systemctl restart systemd-journald
fi

# ------------------------------------------------------------- 7. Docker
# R-50-10. Merge into an existing daemon.json and keep the other keys.
ensure_dir /etc/docker 755 root:root
merged=$(python3 - /etc/docker/daemon.json <<'PY'
import json
import os
import sys

path = sys.argv[1]
data = {}
if os.path.exists(path) and os.path.getsize(path) > 0:
    with open(path) as handle:
        data = json.load(handle)
data["no-new-privileges"] = True
data["live-restore"] = True
data["log-driver"] = "journald"
print(json.dumps(data, indent=2, sort_keys=True))
PY
)
# A here-string, not a pipe: write_file must run in this shell to set CHANGED and to stop on die.
write_file /etc/docker/daemon.json 644 root:root <<<"$merged"
docker_changed=$CHANGED

if [[ $NO_SYSTEMD != 1 ]]; then
  systemctl enable docker >/dev/null 2>&1
  if systemctl is-active --quiet docker; then
    if [[ $docker_changed == 1 ]]; then
      # The step 49 host runs without live-restore (and its containers have no restart
      # policy), so a plain restart would stop them. live-restore can be switched on with
      # a reload (SIGHUP); only then restart. Containers created earlier keep their old
      # log driver until they are recreated.
      before=$(docker ps --format '{{.ID}} {{.Names}}' | sort)
      systemctl reload docker || true
      systemctl restart docker
      for _ in $(seq 1 30); do
        docker info >/dev/null 2>&1 && break
        sleep 1
      done
      after=$(docker ps --format '{{.ID}} {{.Names}}' | sort)
      lost=$(comm -23 <(printf '%s\n' "$before") <(printf '%s\n' "$after") | sed '/^$/d')
      if [[ -n $lost ]]; then
        die "these containers were running before the Docker restart and are not running now (start them, then re-run): $(printf '%s' "$lost" | cut -d' ' -f2 | paste -sd' ' -)"
      fi
    fi
  else
    systemctl start docker
  fi
fi

# --------------------------------------------------------------- 8. swap
# 2 GB swap file, same as scripts/deploy.sh did at step 49. (1 GB host)
if [[ $NO_SYSTEMD != 1 ]] && ! swapon --show | grep -q /swapfile; then
  say 'creating a 2 GB swap file'
  [[ -f /swapfile ]] || {
    fallocate -l 2G /swapfile
    chmod 600 /swapfile
    mkswap /swapfile >/dev/null
  }
  swapon /swapfile
  grep -q /swapfile /etc/fstab || echo '/swapfile none swap sw 0 0' >>/etc/fstab
fi

# ---------------------------------------------------- 9. automatic updates
if [[ $PM == zypper ]]; then
  ensure_dir /etc/systemd/system 755 root:root
  # Leap has no built-in job for this: a daily timer.
  # Leap 15.6 gets no security updates after 2026-04-30, so this does nothing there.
  write_file /etc/systemd/system/trip-board-security-updates.service 644 root:root <<'UNIT'
[Unit]
Description=Install security patches (Trip Board host)
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
ExecStart=/usr/bin/zypper --non-interactive patch --category security
UNIT
  units_changed=$CHANGED
  write_file /etc/systemd/system/trip-board-security-updates.timer 644 root:root <<'UNIT'
[Unit]
Description=Install security patches daily (Trip Board host)

[Timer]
OnCalendar=daily
RandomizedDelaySec=1h
Persistent=true

[Install]
WantedBy=timers.target
UNIT
  [[ $CHANGED == 1 ]] && units_changed=1
  if [[ $NO_SYSTEMD != 1 ]]; then
    [[ $units_changed == 0 ]] || systemctl daemon-reload
    systemctl enable --now trip-board-security-updates.timer >/dev/null 2>&1
  fi
else
  ensure_dir /etc/apt/apt.conf.d 755 root:root
  write_file /etc/apt/apt.conf.d/20auto-upgrades 644 root:root <<'APT'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT
fi

# ------------------------------------------------- 10. nightly backup (R-68-01)
# The timers are always on. Until an admin has written /etc/trip-board/backup.env
# (docs/BACKUP.md) both commands do nothing.
write_file "$BACKUP_BIN" 755 root:root <"$backup_src"
ensure_dir /etc/trip-board 700 root:root
ensure_dir /etc/systemd/system 755 root:root
units_changed=0
write_file /etc/systemd/system/trip-board-backup.service 644 root:root <<UNIT
[Unit]
Description=Back up the Trip Board database and photos
After=network-online.target docker.service
Wants=network-online.target

[Service]
Type=oneshot
# A run that hangs would keep the timer from starting the next one.
TimeoutStartSec=6h
ExecStart=$BACKUP_BIN run
UNIT
[[ $CHANGED == 0 ]] || units_changed=1
write_file /etc/systemd/system/trip-board-backup.timer 644 root:root <<'UNIT'
[Unit]
Description=Back up the Trip Board database and photos every night

[Timer]
OnCalendar=*-*-* 02:30:00
RandomizedDelaySec=30min
Persistent=true

[Install]
WantedBy=timers.target
UNIT
[[ $CHANGED == 0 ]] || units_changed=1
write_file /etc/systemd/system/trip-board-backup-check.service 644 root:root <<UNIT
[Unit]
Description=Report when Trip Board has no backup from the last 36 hours
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
ExecStart=$BACKUP_BIN check
UNIT
[[ $CHANGED == 0 ]] || units_changed=1
write_file /etc/systemd/system/trip-board-backup-check.timer 644 root:root <<'UNIT'
[Unit]
Description=Check every hour that Trip Board has a recent backup

[Timer]
OnCalendar=hourly
Persistent=true

[Install]
WantedBy=timers.target
UNIT
[[ $CHANGED == 0 ]] || units_changed=1
if [[ $NO_SYSTEMD != 1 ]]; then
  [[ $units_changed == 0 ]] || systemctl daemon-reload
  systemctl enable --now trip-board-backup.timer trip-board-backup-check.timer >/dev/null 2>&1
fi

# ------------------------------------------------------------- 11. fail2ban
ensure_dir /etc/fail2ban/jail.d 755 root:root
if [[ $PM == zypper ]]; then
  banaction='firewallcmd-rich-rules'
else
  banaction='ufw'
fi
write_file /etc/fail2ban/jail.d/trip-board.local 644 root:root <<JAIL
# R-50-10: 5 tries in 10 minutes, ban for 1 hour. The journal is the log source.
[DEFAULT]
backend = systemd
banaction = $banaction

[sshd]
enabled = true
port = ssh
maxretry = 5
findtime = 10m
bantime = 1h
JAIL
if [[ $NO_SYSTEMD != 1 ]]; then
  systemctl enable fail2ban >/dev/null 2>&1
  if [[ $CHANGED == 1 ]] || ! systemctl is-active --quiet fail2ban; then
    systemctl restart fail2ban
  fi
fi

# ------------------------------------------------------------ 12. firewall
# Only ssh and http. Keep ssh before the firewall is switched on.
# HTTPS (step 58) needs no rule here: Docker publishes 80 and 443 through its own
# firewall rules, which go past firewalld and ufw.
if [[ $NO_SYSTEMD != 1 ]]; then
  # The `ssh` firewall service opens port 22 only. If sshd listens elsewhere, the
  # firewall would lock the owner out: stop before changing it.
  mkdir -p /run/sshd
  ssh-keygen -A >/dev/null
  ssh_ports=$(sshd -T | awk '$1 == "port" { print $2 }' | sort -u | paste -sd' ' -)
  [[ $ssh_ports == 22 ]] || die "sshd listens on port(s) '$ssh_ports', not only 22. The firewall would block them. Move sshd to 22 or open your port by hand, then re-run. Nothing was changed in the firewall."
  if [[ $PM == zypper ]]; then
    systemctl enable --now firewalld >/dev/null 2>&1
    zone=$(firewall-cmd --get-default-zone)
    fw_changed=0
    for svc in ssh http; do
      if ! firewall-cmd --permanent --zone="$zone" --query-service="$svc" >/dev/null; then
        firewall-cmd --permanent --zone="$zone" --add-service="$svc" >/dev/null
        fw_changed=1
      fi
    done
    for svc in $(firewall-cmd --permanent --zone="$zone" --list-services); do
      case $svc in
        ssh | http) ;;
        *)
          firewall-cmd --permanent --zone="$zone" --remove-service="$svc" >/dev/null
          fw_changed=1
          ;;
      esac
    done
    # Extra open ports (after ssh is in, so the connection stays).
    for port in $(firewall-cmd --permanent --zone="$zone" --list-ports); do
      firewall-cmd --permanent --zone="$zone" --remove-port="$port" >/dev/null
      fw_changed=1
    done
    # Rich rules and forward ports may be on purpose: warn, do not delete.
    for kind in rich-rules forward-ports; do
      extra=$(firewall-cmd --permanent --zone="$zone" "--list-$kind")
      [[ -z $extra ]] || printf 'host-setup: WARNING: zone %s has %s that stay open to review by hand:\n%s\n' "$zone" "$kind" "$extra" >&2
    done
    [[ $fw_changed == 0 ]] || firewall-cmd --reload >/dev/null
  else
    ufw allow ssh >/dev/null
    ufw allow http >/dev/null
    # Remove every other rule that was added by hand.
    while IFS= read -r rule; do
      case $rule in
        'ufw allow 22/tcp' | 'ufw allow 80/tcp' | 'ufw allow 22' | 'ufw allow 80' | 'ufw allow ssh' | 'ufw allow http' | 'ufw allow OpenSSH') ;;
        'ufw '*)
          read -ra rule_args <<<"${rule#ufw }"
          ufw --force delete "${rule_args[@]}" >/dev/null ||
            printf 'host-setup: WARNING: could not remove ufw rule: %s\n' "$rule" >&2
          ;;
      esac
    done < <(ufw show added | grep '^ufw ' | grep -v -E '^ufw (default|logging) ' || true)
    ufw default deny incoming >/dev/null
    ufw default allow outgoing >/dev/null
    ufw --force enable >/dev/null
  fi
fi

# --------------------------------------------------------------- 13. sshd
# Last, on purpose: root and password logins go off only after the keys are in
# place and sshd accepts the new file. If anything fails the old file comes back.
[[ -s /home/admin/.ssh/authorized_keys ]] || die 'admin key file is missing; not touching sshd'
ensure_dir /etc/ssh/sshd_config.d 755 root:root
mkdir -p /run/sshd # sshd -t needs it on Debian
ssh-keygen -A >/dev/null

previous=
had_previous=0
if [[ -f $SSHD_DROPIN ]]; then
  had_previous=1
  previous=$(mktemp)
  cp -p "$SSHD_DROPIN" "$previous"
fi

rollback_sshd() {
  if [[ $had_previous == 1 ]]; then
    cp -p "$previous" "$SSHD_DROPIN"
  else
    rm -f "$SSHD_DROPIN"
  fi
}

write_file "$SSHD_DROPIN" 644 root:root <<'SSHD'
# Written by scripts/host-setup.sh (R-50-09). sshd uses the FIRST value it reads,
# so this file is named 00- and sorts before the others.
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
MaxAuthTries 3
AllowUsers admin deploy
SSHD
sshd_changed=$CHANGED

if ! sshd_err=$(sshd -t 2>&1); then
  rollback_sshd
  die "sshd -t rejected the configuration, drop-in removed, sshd untouched: $sshd_err"
fi

# The effective values must be ours: a main config that does not include
# sshd_config.d, or that sets a key before the Include, wins over the drop-in.
effective=$(sshd -T -C user=admin,host=localhost,addr=127.0.0.1 2>&1) || {
  rollback_sshd
  die "sshd -T failed: $effective"
}
want() {
  local key=$1 value=$2 got
  got=$(printf '%s\n' "$effective" | awk -v k="$key" '$1 == k { $1 = ""; sub(/^ /, ""); print }' | sort | paste -sd' ' -)
  if [[ $got != "$value" ]]; then
    rollback_sshd
    die "sshd would use '$key $got', not '$key $value'. The main sshd_config does not include /etc/ssh/sshd_config.d/*.conf, or sets this key before the Include. Fix /etc/ssh/sshd_config, then re-run. Nothing was changed in sshd."
  fi
}
want permitrootlogin no
want passwordauthentication no
want kbdinteractiveauthentication no
want maxauthtries 3
want allowusers 'admin deploy'
[[ -z $previous ]] || rm -f "$previous"

if [[ $NO_SYSTEMD != 1 ]]; then
  systemctl enable sshd >/dev/null 2>&1 || systemctl enable ssh >/dev/null 2>&1 || true
fi
# The reload is the last change to a service: nothing after it can lock the owner out.
if [[ $sshd_changed == 1 && $NO_SYSTEMD != 1 ]]; then
  systemctl reload sshd 2>/dev/null || systemctl reload ssh
fi

# ------------------------------------------- 14. published ports (Docker)
# Docker publishes ports through its own firewall rules, so the firewall above
# cannot see them. Only ports 80 and 443 may be reachable from outside.
if [[ $NO_SYSTEMD != 1 ]] && command -v docker >/dev/null && docker info >/dev/null 2>&1; then
  ids=$(docker ps -q)
  if [[ -n $ids ]]; then
    # shellcheck disable=SC2086 # one argument per container id
    bad=$(docker inspect $ids | python3 -c '
import json
import sys

bad = []
for c in json.load(sys.stdin):
    for port, binds in (c["NetworkSettings"].get("Ports") or {}).items():
        for b in binds or []:
            if b["HostPort"] not in ("80", "443") and b["HostIp"] not in ("127.0.0.1", "::1"):
                bad.append("%s publishes %s on %s:%s" % (c["Name"].lstrip("/"), port, b["HostIp"] or "0.0.0.0", b["HostPort"]))
print("\n".join(bad))
')
    if [[ -n $bad ]]; then
      printf 'host-setup: containers publish ports other than 80 and 443 to the network:\n%s\n' "$bad" >&2
      exit 1
    fi
  fi
fi

cat <<'DONE'

Done. KEEP THIS SESSION OPEN.
Open a SECOND terminal and test the new login before you close this one:

  ssh admin@<host>        # must work, and `sudo -n true` must work
  ssh root@<host>         # must be refused

If admin cannot log in, fix it from this session (the old sshd keeps running its
current connections).
DONE
