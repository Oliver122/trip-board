# Move the server to containers and lock the host down

This is the runbook for step 50 ([`requirements/50-containers-and-locked-down-host.md`](../requirements/50-containers-and-locked-down-host.md), R-50-11). A person runs it, once, on the server that step 49 set up. Do the steps in order. After each step, do the check before you go on.

> **Warning: openSUSE Leap 15.6 gets no security updates.** It has had none since 30 April 2026, so the automatic updates that `scripts/host-setup.sh` turns on do nothing there. Move the host to Leap 16 (or another supported system) **first**. `host-setup.sh` also runs on Leap 16 and on Debian 12 / Ubuntu (it uses `apt` there).

**What changes.** Before: the server holds a checkout, runs the API as a systemd unit (`trip-board`), and serves the web app with nginx on the host. After: the server holds three files in `/opt/trip-board` (`compose.yaml`, `.env`, `IMAGE_TAG`; since step 58 also the folder `tls`, see [`HTTPS.md`](HTTPS.md)), runs five containers, and CI sends only `compose.yaml` and `.env`. Postgres and MinIO keep their data: the volumes `trip-board_tripboard-postgres` and `trip-board_tripboard-minio` are reused, because the Compose project is still called `trip-board`.

**Downtime.** Expect 15 to 30 minutes between step 5 (the old site stops) and the end of the first container deploy: after the merge, CI first builds, scans and tests the images, then deploys. Have the pull request green and up to date with `main` before you start, so the merge does not run the full test suite again. Pick a quiet time.

**Do not merge any other pull request** from step 4 on. Step 4 switches root login off, and the old deploy job logs in as `root`, so every `deploy` job fails from then on until the first container deploy in step 5 (the new `deploy` user and key are used only by the new code). Merge this pull request last, in step 5.

**Never** run `docker compose down -v` or `docker volume rm` anywhere in this runbook. They delete the data.

## 1. Before you merge: tokens, keys and settings

1. Create a **read-only GitHub token** for the server. GitHub → Settings → Developer settings → Personal access tokens → _Tokens (classic)_ → generate. Tick only `read:packages`. Set a long expiry and write the date down. Keep it for step 1.4.
2. Create **two SSH keys** on your laptop, one for you and one for CI. Use a passphrase for the first, none for the second:

   ```bash
   ssh-keygen -t ed25519 -f ~/.ssh/trip-board-admin -C admin@trip-board
   ssh-keygen -t ed25519 -N '' -f ~/.ssh/trip-board-deploy -C deploy@trip-board
   ```

3. Collect the host key for CI: `ssh-keyscan -t ed25519 <host>`. Compare its fingerprint (`ssh-keygen -lf -`) with the one the server shows (`ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`) before you trust it.
4. Make two passwords for the containers and one for the API's database login, only with `A-Z a-z 0-9 . _ ~ -` (they go into a URL). Read step 3 first: for the database you may have to reuse the old one.
5. In GitHub → Settings → Environments → **production**, set:

   | Name                     | Value                                                                     |
   | ------------------------ | ------------------------------------------------------------------------- |
   | `DEPLOY_USER`            | `deploy` (was `root`)                                                     |
   | `DEPLOY_SSH_PRIVATE_KEY` | the content of `~/.ssh/trip-board-deploy` (the private key; replace)      |
   | `DEPLOY_KNOWN_HOSTS`     | the `ssh-keyscan` line from step 1.3                                      |
   | `POSTGRES_PASSWORD`      | see step 3                                                                |
   | `API_DB_PASSWORD`        | a third password, for the API's own database login (step 79)              |
   | `MINIO_ROOT_PASSWORD`    | a new password (MinIO takes the new root password when it starts)         |
   | `GHCR_READ_TOKEN`        | the token from step 1.1                                                   |
   | `S3_ACCESS_KEY`          | **the value the server uses today** (see step 3), or leave it unset if it is `tripboard` |

   Keep `DEPLOY_HOST`, `WEB_ORIGIN`, `DISCORD_*` and `AUTH_SECRET` as they are. Do not change `AUTH_SECRET`: it would log everyone out.

6. These are not used any more. Delete them **after** the move works (step 6): `DEPLOY_PATH`, `DATABASE_URL`, `S3_ENDPOINT`, `S3_SECRET_KEY`, `WEB_PORT`, `API_PORT`.

**Check:** the `production` environment lists the eight values above. `GHCR_READ_TOKEN` is a secret.

## 2. Back up Postgres and MinIO off the host

The move keeps the volumes, but you have no other backup. Do this from the old setup, as root on the server:

```bash
cd /opt/trip-board   # the old checkout
mkdir -p /root/move-backup
docker compose exec -T postgres pg_dump -U tripboard -Fc tripboard > /root/move-backup/tripboard.dump
docker run --rm -v trip-board_tripboard-minio:/data:ro -v /root/move-backup:/out busybox \
  tar -czf /out/minio.tar.gz -C /data .
cp /opt/trip-board/.env /root/move-backup/old.env
ls -l /root/move-backup
```

Copy the folder to your laptop and keep it until step 6 is done:

```bash
scp -r root@<host>:/root/move-backup ./trip-board-move-backup
```

If the volume names differ, list them with `docker volume ls` first. The old `.env` also holds the current database password and S3 keys that you need in step 3.

**Check:** `pg_restore -l tripboard.dump | head` lists tables, and `tar -tzf minio.tar.gz | head` lists files.

## 3. Passwords of the existing volumes

`POSTGRES_PASSWORD` and `MINIO_ROOT_PASSWORD` only matter when a volume is **new**. Postgres keeps the password it was created with; changing the variable does not change it. Decide for the database, and do one of:

- **Reuse the old password.** Read it from the old `DATABASE_URL` (`grep DATABASE_URL /root/move-backup/old.env`, the part between `tripboard:` and `@`). If it only uses `A-Z a-z 0-9 . _ ~ -`, set it as `POSTGRES_PASSWORD`. This is the simplest way. (The old default was `tripboard`, which `write-deploy-env.sh` refuses, so use the second way in that case.)
- **Set a new password in the database.** Do not run the command now: the live API still uses the old password and would break at once. Step 5 has the `ALTER USER` command, at the one moment where it is safe (the old API is stopped). Decide the new `POSTGRES_PASSWORD` now and put it in the `production` environment.

If you forget `ALTER USER`, the first deploy stops at `migrate` with a password error and nothing is changed; step 7 shows how to run it then.

MinIO is easier: the root user and password come from the environment each time it starts. The user must stay the same as the one the stored data uses, so `S3_ACCESS_KEY` must stay the **current** value (`grep S3_ACCESS_KEY /root/move-backup/old.env`; if the line is missing, it is `tripboard`).

**Check:** you know the final values of `POSTGRES_PASSWORD`, `MINIO_ROOT_PASSWORD` and `S3_ACCESS_KEY`, and they are in the `production` environment. You know which way you take: reuse the old password, or `ALTER USER` in step 5.

## 4. Set up the host

On your laptop, from a checkout of this branch, copy the three files to the server (there is no checkout there):

```bash
scp scripts/host-setup.sh deploy/trip-board-deploy deploy/trip-board-backup root@<host>:/root/
```

On the server, as root, with the **public** keys:

```bash
ADMIN_SSH_KEY="$(cat /root/trip-board-admin.pub)" \
DEPLOY_SSH_KEY="$(cat /root/trip-board-deploy.pub)" \
bash /root/host-setup.sh
```

(Copy the two `.pub` files over first, or paste the key lines in quotes.) The script refuses a private key, two keys that are the same, and a key with options. It is safe to run again.

It creates `admin` (full sudo) and `deploy` (one command), installs the deploy script as `/usr/local/bin/trip-board-deploy`, turns on the firewall (`ssh` and `http`), fail2ban and automatic updates, installs Docker with a safe `daemon.json` and the backup timers (they do nothing until [`BACKUP.md`](BACKUP.md) is done), and switches root and password login off **last**.

**Do not close the root session yet.** Open a second terminal on your laptop and test:

```bash
ssh -i ~/.ssh/trip-board-admin admin@<host> 'sudo -n true && echo admin ok'
ssh -i ~/.ssh/trip-board-admin root@<host>                    # must be refused
ssh -o PubkeyAuthentication=no admin@<host>                   # must be refused
ssh -i ~/.ssh/trip-board-deploy deploy@<host> ls              # must print the deploy script's message, not a listing
```

If `admin ok` does not appear, fix it from the root session. Only close it when `admin` works.

If the script stops with a message about `sshd`, it has left sshd as it was. Read the message: usually the main `/etc/ssh/sshd_config` sets a value before its `Include`.

**Check:** `sudo ss -tlnp` shows `sshd`; the four commands above behave as written. From now on `ssh root@<host>` is refused, so nothing else can deploy until step 5. From your laptop, `nmap -p- <host>` (after step 5) shows only 22, 80 and 443 (443 since step 58, see [`HTTPS.md`](HTTPS.md)).

## 5. Stop the old site and deploy

The host nginx owns port 80, so `web` cannot start while it runs. This is where the downtime starts. As `admin`:

```bash
sudo systemctl disable --now trip-board nginx
sudo ss -tlnp | grep ':80 '                 # nothing must be printed
cd /opt/trip-board
```

The API is stopped now, so nothing uses the database. **Only if you chose a new password in step 3**, set it now, while the old Postgres container still runs:

```bash
sudo docker compose exec -T postgres psql -U tripboard -d tripboard \
  -c "ALTER USER tripboard PASSWORD '<new POSTGRES_PASSWORD>'"
```

Then stop the old stack:

```bash
sudo docker compose down                    # the OLD stack. No -v!
```

This stops the old Postgres and MinIO containers and keeps their volumes. (Skip it if `docker compose ps` shows nothing.)

Now merge the pull request. The `image` job pushes the two images, then the `deploy` job runs. If the merge already happened, re-run the `deploy` job of the latest `main` run. Watch the job log: the deploy script names the step that fails (login, pull, verify, dump, migrate, install, start).

**Check**, on the server:

```bash
cd /opt/trip-board
sudo docker compose --env-file .env --env-file IMAGE_TAG ps
```

`web`, `api`, `postgres` and `minio` are `healthy`, `migrate` is `exited (0)`. Then, from anywhere: `curl -s http://<host>/api/health` (it is `http://` today, there is no TLS yet) answers `{"status":"ok","db":"ok"}`, and the site opens with your trips and photos.

Downtime ends here. Tell people.

## 6. Check everything, then clean up

Run the T-50-09 checklist and write the result in `requirements/reports/50-report.md`:

1. `ssh root@<host>` and `ssh -o PubkeyAuthentication=no admin@<host>` are refused.
2. `ssh deploy@<host> ls` runs the deploy script, not `ls`.
3. `nmap -p- <host>` shows only 22, 80 and 443 (443 since step 58).
4. `docker compose ps` shows five services, `migrate` exited 0, the rest healthy.
5. `sudo docker inspect -f '{{.Name}} user={{.Config.User}} ro={{.HostConfig.ReadonlyRootfs}}' trip-board-api-1 trip-board-web-1` shows a non-root user and `ro=true`.
6. Kill the API process: `sudo kill -9 "$(sudo docker inspect -f '{{.State.Pid}}' trip-board-api-1)"`. Within 20 seconds `curl http://<host>/api/health` answers 200 again. (`docker kill` counts as a stop by hand, so the restart policy may not bring the container back. Use `kill -9`.)
7. Your trips and photos are still there.
8. Re-run an older `deploy` job: `cat /opt/trip-board/IMAGE_TAG` shows that commit and the site works. Then re-run the newest one.
9. `ls /opt/trip-board` shows no `apps` directory.

When all is well for a day or two, clean up as `admin`:

```bash
sudo rm -f /etc/systemd/system/trip-board.service
sudo systemctl daemon-reload
sudo zypper --non-interactive remove nginx          # Debian/Ubuntu: sudo apt-get purge -y nginx
sudo rm -rf /etc/nginx /var/log/nginx
sudo userdel tripboard
cd /opt/trip-board
ls -A        # the old checkout, plus compose.yaml, .env and IMAGE_TAG
# Remove every entry EXCEPT those three, one by one, for example:
sudo rm -rf apps packages node_modules scripts docs requirements
sudo rm -f docker-compose.yml package.json pnpm-lock.yaml pnpm-workspace.yaml REVISION
ls -A        # only compose.yaml, .env and IMAGE_TAG are left
```

The names above are examples: remove what the old deploy put there, and never `compose.yaml`, `.env`, `IMAGE_TAG` or `tls` (the HTTPS certificate, since step 58). Then delete the unused settings from step 1.6 and remove `/root/move-backup` on the server (`sudo rm -rf /root/move-backup`) (keep your laptop copy until you are sure).

The old nginx and unit file may have different names on your host; check `systemctl list-unit-files | grep -E 'trip|nginx'`.

## 7. If the first container deploy fails

The deploy script stops at the failing step and names it. Before its `start` step it has changed nothing in `/opt/trip-board` and has not touched the containers, so it is safe to fix the cause and re-run the `deploy` job.

| Step shown | Usual cause | Fix |
| --- | --- | --- |
| `login` or `pull` | wrong or expired `GHCR_READ_TOKEN`, or the image of that commit was not pushed | check the token has `read:packages` and can see the package; wait for the `image` job |
| `verify` | `compose.yaml` does not match the image's label | re-run the `deploy` job of the same commit, not a newer or older file |
| `dump` | the database could not be saved: the disk is full, or Postgres does not start | `df -h /var/lib/trip-board`, `sudo docker logs trip-board-postgres-1`; nothing was migrated |
| `migrate` | wrong database password | run `ALTER USER` (below), or set `POSTGRES_PASSWORD` to the old password and re-run the `deploy` job |
| `start` | port 80 is taken | `sudo ss -tlnp \| grep ':80 '`, stop what holds it |

To reach Postgres for an `ALTER USER` when only the containers of the new stack exist:

```bash
cd /opt/trip-board
sudo docker compose --env-file .env --env-file IMAGE_TAG up -d postgres
sudo docker compose --env-file .env --env-file IMAGE_TAG exec -T postgres \
  psql -U tripboard -d tripboard -c "ALTER USER tripboard PASSWORD '<password>'"
```

**To go back to the old setup** (only if you cannot fix it and the old tree is still there). Root login is off, so log in as `admin` and use `sudo` for everything, including reading `/root/move-backup`. Order matters:

```bash
# 1. Stop the new stack, by project name: this needs no file and no .env. No -v!
cd / && sudo docker compose -p trip-board down
# 2. The first deploy replaced .env. Put the old one back (the old unit needs it).
cd /opt/trip-board
sudo cp /root/move-backup/old.env /opt/trip-board/.env
sudo chown root:tripboard /opt/trip-board/.env
sudo chmod 0640 /opt/trip-board/.env
# 3. Start the old one.
sudo docker compose -f docker-compose.yml up -d     # old Postgres and MinIO, same volumes
sudo systemctl enable --now nginx trip-board
curl -s http://127.0.0.1/api/health
```

Two things can still stop the old API from working:

- **The database password.** If you ran `ALTER USER` in step 5, the old `.env` holds the old password and the API cannot connect. Set the old password again before you start the old API (the old Postgres container must be running):

  ```bash
  OLD=$(sudo grep '^DATABASE_URL=' /root/move-backup/old.env | sed -E 's#.*://tripboard:([^@]*)@.*#\1#')
  sudo docker compose -f docker-compose.yml exec -T postgres psql -U tripboard -d tripboard \
    -c "ALTER USER tripboard PASSWORD '$OLD'"
  ```

- **A migration that already ran.** The volumes are the same, so the data is the same, but the old code may not understand a newer schema. Then restore `/root/move-backup/tripboard.dump` with `pg_restore --clean` (ask first: it overwrites newer data).

Do not delete the old tree until the container setup has run for a few days.

## 8. Go back after a bad migration

Each deploy saves the database just before its migrations, in `/var/lib/trip-board/dumps/<time>-<commit running before>.dump` (UTC time, readable by root only). The last 5 are kept. They lie on the same disk as the database, so they help against a bad release and not against a lost server; the nightly backup in [`BACKUP.md`](BACKUP.md) is for that.

### Update the deploy script once

A deploy does not update `/usr/local/bin/trip-board-deploy`. Until you replace it by hand, **no dump is made**. From a checkout of `main` with step 69:

```bash
scp -i ~/.ssh/trip-board-admin deploy/trip-board-deploy admin@<host>:trip-board-deploy.new
ssh -i ~/.ssh/trip-board-admin admin@<host> \
  'sudo install -o root -g root -m 0755 trip-board-deploy.new /usr/local/bin/trip-board-deploy && rm trip-board-deploy.new'
```

**Check:** after the next deploy, `sudo ls -l /var/lib/trip-board/dumps` shows a new dump, and this lists its tables:

```bash
sudo cat /var/lib/trip-board/dumps/<name>.dump | sudo docker exec -i trip-board-postgres-1 pg_restore --list | head -30
```

### Restore

Use this when a migration succeeded but removed or changed the wrong data. When a migration failed, it was rolled back and there is nothing to restore. When only the code is bad, start the earlier commit without a restore.

**What is lost:** everything written since that deploy: trips, spots, plans, comments, photos, new users and logins. Photos deleted since then come back as entries without their file. Tell people first, and let nobody merge to `main` until you are done.

1. Log in as `admin` and choose the dump the bad deploy made. Its name ends with the commit you go back to.

   ```bash
   cd /opt/trip-board
   sudo ls -l /var/lib/trip-board/dumps
   dump=/var/lib/trip-board/dumps/<name>.dump
   ```

2. Stop the API and restore. The dump goes into a new database, which then takes the place of the changed one. If a command fails, the ones after it do not run and the changed database is still in place.

   <!-- restore:start (scripts/image-restore.sh runs this block in CI) -->

   ```bash
   stack() { sudo docker compose --env-file .env --env-file IMAGE_TAG "$@"; }
   stack stop api &&
     stack exec -T postgres dropdb -U tripboard --if-exists tripboard_restored &&
     stack exec -T postgres createdb -U tripboard -T template0 tripboard_restored &&
     sudo cat "$dump" | stack exec -T postgres pg_restore -U tripboard -d tripboard_restored --exit-on-error &&
     stack exec -T postgres psql -U tripboard -d postgres -v ON_ERROR_STOP=1 -1 \
       -c 'ALTER DATABASE tripboard RENAME TO tripboard_bad' \
       -c 'ALTER DATABASE tripboard_restored RENAME TO tripboard'
   ```

   <!-- restore:end -->

3. Start the earlier commit: re-run the `deploy` job of its run on `main`. If `compose.yaml` did not change since, this does the same on the server:

   ```bash
   sudo trip-board-deploy <commit from the dump's name> </dev/null
   ```

   Do not start the bad commit again: its migration would run again.

4. **Check:** `curl -s http://127.0.0.1/api/health` answers `{"status":"ok","db":"ok"}` (with HTTPS on, use the public address), and the lost data is there.
5. Take the bad migration out of `dev` or correct it before the next release candidate is merged.
6. The changed database is kept as `tripboard_bad`, so you can still copy single rows out of it. Delete it when you are sure; a second restore needs the name to be free:

   ```bash
   sudo docker exec trip-board-postgres-1 dropdb -U tripboard tripboard_bad
   ```
