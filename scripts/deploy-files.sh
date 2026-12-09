#!/usr/bin/env bash
# Print one file that deploy.sh installs on the server: unit, journald or logrotate.
# Pure: no side effects, the same input gives byte-identical output. (R-49-05, R-49-07)
# Env: DEPLOY_PATH (required for unit).
set -euo pipefail

case ${1:-} in
  unit)
    : "${DEPLOY_PATH:?Set DEPLOY_PATH}"
    # R-49-05: no MemoryDenyWriteExecute, V8's JIT needs writable+executable memory.
    # The API writes only below /tmp (checks.ts), which PrivateTmp gives it.
    cat << UNIT
[Unit]
Description=Trip Board
After=docker.service network-online.target
Requires=docker.service

[Service]
Type=simple
User=tripboard
Group=tripboard
WorkingDirectory=${DEPLOY_PATH}
Environment=NODE_ENV=production
Environment=PATH=/usr/local/bin:/usr/bin:/bin
ExecStart=/usr/local/bin/node apps/api/dist/server.mjs
Restart=always
RestartSec=3
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
PrivateUsers=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectKernelLogs=yes
ProtectControlGroups=yes
ProtectClock=yes
ProtectHostname=yes
ProtectProc=invisible
ProcSubset=pid
RestrictSUIDSGID=yes
RestrictNamespaces=yes
RestrictRealtime=yes
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
LockPersonality=yes
SystemCallArchitectures=native
SystemCallFilter=@system-service
CapabilityBoundingSet=
AmbientCapabilities=
RemoveIPC=yes
DevicePolicy=closed
UMask=0077

[Install]
WantedBy=multi-user.target
UNIT
    ;;
  journald)
    # R-49-07
    cat << 'JOURNALD'
[Journal]
Storage=persistent
SystemMaxUse=1G
MaxRetentionSec=30day
JOURNALD
    ;;
  logrotate)
    # R-49-07: daily, 30 days, same for openSUSE and Debian.
    cat << 'LOGROTATE'
/var/log/nginx/*.log {
    daily
    rotate 30
    missingok
    notifempty
    compress
    delaycompress
    sharedscripts
    postrotate
        if [ -s /run/nginx.pid ]; then
            kill -USR1 "$(cat /run/nginx.pid)"
        fi
    endscript
}
LOGROTATE
    ;;
  *)
    echo "Usage: deploy-files.sh unit|journald|logrotate" >&2
    exit 2
    ;;
esac
