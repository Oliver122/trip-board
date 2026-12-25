# Backup and restore

Every night the server copies the database and the new photos to a second Backblaze B2 bucket. This guide sets that up, restores from it, and holds the log of the drills.

**What you have after the setup**

- At about 02:30 (server time), `trip-board-backup run` makes a `pg_dump` of the database, encrypts it on the server with your public key and uploads it. Then it copies photos that are new to the same bucket.
- The server cannot read a database backup, because the private key is not on it. It cannot remove a backup either: its B2 key has no right to delete, and only the bucket's own rules remove old files.
- Database backups are kept for 7 days, 4 weeks and 6 months. A photo that is deleted in the app stays in the backup for a little over 6 months.
- A run that fails, or 36 hours without a good backup, sends one message to the admin Discord webhook.

**What it does not cover**

- The backup is in the same Backblaze account as the photos. If you lose that account, you lose both.
- Photos are encrypted by Backblaze on its disks (part 2), not with your key. Whoever can read the bucket can read the photos.
- Changes since the last night are not in the backup.

Do the parts in order, and go on only when the check of a part passes.

## 1. Make the key pair

On your own computer, never on the server. Install `age` (`pacman -S age`, `apt install age`, `brew install age`), then:

```bash
umask 077
age-keygen -o trip-board-backup.key
```

It prints the public key, which starts with `age1`. The file holds the private key.

**Without the private key every database backup is useless, and nobody can make it again.** Keep it in your password manager and in one more place, for example printed or on a USB stick at home. Do not copy it to the server, GitHub or the repository.

**Check:** `age-keygen -y trip-board-backup.key` prints the same `age1…` key from both copies.

## 2. Create the bucket

In Backblaze, under _Buckets_, create a bucket, for example `tripboard-backup-vault`:

- Files in bucket: **private**.
- Default encryption: **enabled**.
- Object Lock: **enabled**. Then open its Object Lock settings and set a default retention policy: mode **Compliance**, **7 days**. For 7 days nobody can delete a new file, not even you.

Then open _Lifecycle Settings_, choose custom rules and add these four:

| File path prefix | Days till hide | Days till delete | Keeps                                    |
| ---------------- | -------------- | ---------------- | ---------------------------------------- |
| `db/daily/`      | 1              | 7                | every night for 7 days                   |
| `db/weekly/`     | 1              | 28               | one backup a week for 4 weeks            |
| `db/monthly/`    | 1              | 184              | one backup a month for 6 months          |
| `trips/`         | _leave empty_  | 190              | a deleted photo for a little over 6 months |

Two things about these rules matter:

- **Database backups are hidden after one day on purpose.** Backblaze counts "days till delete" from the moment a file is hidden, and the server's key can hide files. If they stayed visible, someone on the server could hide a monthly backup and it would be gone a day later. Like this, hiding or overwriting a backup never makes it go earlier than planned. `restore.sh` finds hidden backups.
- **`trips/` must have no "days till hide".** With a number there, Backblaze would remove photos that are still in the app, only because they are old.

**Check:** the bucket shows as private, with Object Lock on, 7 days of retention and the four rules. Note its endpoint, for example `s3.eu-central-003.backblazeb2.com`. The region is the second part.

## 3. Create two keys

The **server's key** must not be able to delete. The console's "Read and Write" can, so use the [`b2` command line tool](https://www.backblaze.com/docs/cloud-storage-command-line-tools) on your computer, logged in with your master key:

```bash
b2 account authorize
b2 key create --bucket tripboard-backup-vault trip-board-server \
  listBuckets,listFiles,readFiles,writeFiles
```

It prints the `keyID` and, only this once, the `applicationKey`.

The **reading key** is for restores from your computer. Create it in the console under _Application Keys_: only this bucket, type of access **Read Only**.

Keep both in the password manager.

**Check:** `b2 key list --long` shows `trip-board-server` with exactly the four capabilities above. `deleteFiles`, `bypassGovernance` and `writeBuckets` must not be there.

## 4. Set the webhook

In GitHub under _Settings → Environments → production_, set the secret `ADMIN_DISCORD_WEBHOOK_URL` to the webhook of your admin channel (Discord: channel settings → _Integrations_ → _Webhooks_). Then re-run the deploy job of the latest CI run on `main`, so that the server gets it.

**Check:** on the server, `sudo grep -c ADMIN_DISCORD_WEBHOOK_URL= /opt/trip-board/.env` prints `1`.

## 5. Install it on the server

From a checkout of `main` on your computer. `host-setup.sh` is safe to run again; it needs the two public keys from [`SERVER_MOVE.md`](SERVER_MOVE.md).

```bash
scp -i ~/.ssh/trip-board-admin scripts/host-setup.sh deploy/trip-board-deploy \
  deploy/trip-board-backup ~/.ssh/trip-board-admin.pub ~/.ssh/trip-board-deploy.pub admin@<host>:
ssh -i ~/.ssh/trip-board-admin admin@<host>
```

On the server:

```bash
sudo ADMIN_SSH_KEY="$(cat trip-board-admin.pub)" DEPLOY_SSH_KEY="$(cat trip-board-deploy.pub)" \
  bash host-setup.sh
rm host-setup.sh trip-board-deploy trip-board-backup trip-board-admin.pub trip-board-deploy.pub
```

Then write the settings with `sudo -e /etc/trip-board/backup.env`:

```bash
BACKUP_AGE_RECIPIENT='age1…'          # the public key of part 1
BACKUP_S3_ENDPOINT='https://s3.eu-central-003.backblazeb2.com'
BACKUP_S3_REGION='eu-central-003'
BACKUP_S3_BUCKET='tripboard-backup-vault'
BACKUP_S3_ACCESS_KEY='…'              # keyID of trip-board-server
BACKUP_S3_SECRET_KEY='…'              # applicationKey of trip-board-server
```

and `sudo chmod 600 /etc/trip-board/backup.env`. Without this file the timers run but do nothing. These settings are only on the server: they are not in GitHub, and a deploy does not touch them.

**Check:** `systemctl list-timers 'trip-board-backup*'` shows two timers, the nightly run and the hourly check.

## 6. Run it once

The first run copies every photo, so it can take a while.

```bash
sudo systemctl start trip-board-backup      # returns when the run is over
sudo journalctl -u trip-board-backup -n 20
```

**Check:**

1. The last line of the log says `… and the photos are copied.`
2. In Backblaze the bucket has a file under `db/daily/`, `db/weekly/` and `db/monthly/`, and the photos under `trips/`.
3. The message arrives: change the first letter of `BACKUP_S3_BUCKET` in `backup.env` and start the service again. It fails and one message in Discord names "database upload, photo copy". Put the letter back and start it once more.
4. Do the [drill](#the-drill) now. A backup that was never restored is only a hope.

## 7. Check that the server cannot destroy a backup

Once, on your computer, with the **server's** key. This needs Docker.

```bash
export RCLONE_CONFIG_B_TYPE=s3 RCLONE_CONFIG_B_PROVIDER=Other
export RCLONE_CONFIG_B_ENDPOINT=https://s3.eu-central-003.backblazeb2.com
export RCLONE_CONFIG_B_REGION=eu-central-003
read -r -p 'keyID: ' RCLONE_CONFIG_B_ACCESS_KEY_ID
read -r -s -p 'applicationKey: ' RCLONE_CONFIG_B_SECRET_ACCESS_KEY
export RCLONE_CONFIG_B_ACCESS_KEY_ID RCLONE_CONFIG_B_SECRET_ACCESS_KEY
rclone_b() {
  local names=() name
  for name in ${!RCLONE_CONFIG_B_@}; do names+=(-e "$name"); done
  docker run --rm -i "${names[@]}" rclone/rclone --s3-no-check-bucket "$@"
}
v=b:tripboard-backup-vault/db/daily

echo first | rclone_b rcat $v/test.txt
echo second | rclone_b rcat $v/test.txt     # an upload under the same name
rclone_b lsf --s3-versions $v               # test.txt and test-v<date>.txt
rclone_b cat --s3-versions $v/test-v<date>.txt      # prints "first"
rclone_b deletefile --s3-versions $v/test-v<date>.txt   # must be refused: AccessDenied
```

**Check:** the older version prints `first`, and deleting it is refused. The two test files go away by themselves after about 8 days.

## The restore command

`scripts/restore.sh` runs on your computer and needs Docker and `age`. It reads its settings from the environment. Keep them in a file outside the repository, for example `~/trip-board-restore.env` with mode 0600:

```bash
AGE_KEY_FILE=~/trip-board-backup.key
BACKUP_S3_ENDPOINT='https://s3.eu-central-003.backblazeb2.com'
BACKUP_S3_REGION='eu-central-003'
BACKUP_S3_BUCKET='tripboard-backup-vault'
BACKUP_S3_ACCESS_KEY='…'              # the reading key of part 3
BACKUP_S3_SECRET_KEY='…'
```

```bash
set -a; source ~/trip-board-restore.env; set +a
scripts/restore.sh --list
DATABASE_URL=postgres://… scripts/restore.sh latest
```

Instead of `latest`, give a name from `--list` or a downloaded `.dump.age` file. The time in a name is UTC. A name that ends in `-v<date>` is one that the bucket has hidden; it restores the same way.

The database must exist and be empty. The command refuses one that has tables, and it checks and decrypts the whole backup before it changes anything. Then it prints how many users, trips, spots, plan entries, comments and images there are, and how many images have a file that is missing from the photo copy. That last number should be 0.

## The drill

Restore last night's backup on your computer and look at it. Do this after the setup, then every 3 months, and after every change to the backup.

1. Make an empty database next to your development one, and restore into it:

   ```bash
   docker compose exec postgres createdb -U tripboard tripboard_drill
   export DATABASE_URL=postgres://tripboard:tripboard@localhost:5432/tripboard_drill
   set -a; source ~/trip-board-restore.env; set +a
   scripts/restore.sh latest
   ```

2. Compare the numbers with the live site: `/admin` shows users, trips, spots and images.
3. The dev login only offers the seeded names, so give your own user one of them in this copy:

   ```bash
   docker compose exec postgres psql -U tripboard tripboard_drill \
     -c "UPDATE users SET username = 'sven' WHERE username = '<your Discord name>'"
   ```

4. Start the app on the copy, with the photos straight from the backup bucket. The reading key cannot change anything there:

   ```bash
   export S3_ENDPOINT=$BACKUP_S3_ENDPOINT S3_REGION=$BACKUP_S3_REGION S3_BUCKET=$BACKUP_S3_BUCKET
   export S3_ACCESS_KEY=$BACKUP_S3_ACCESS_KEY S3_SECRET_KEY=$BACKUP_S3_SECRET_KEY
   pnpm db:migrate && pnpm dev:local
   ```

   `DATABASE_URL` is still the one from step 1, so this does not touch your development database.

5. Log in as Sven and open two trips with photos.
6. Write the date and the result into the table below.
7. Delete the copy, it holds other people's data. Close the terminal, because it still has the settings.

   ```bash
   docker compose exec postgres dropdb -U tripboard tripboard_drill
   ```

### Drill log

| Date | Backup | Result |
| ---- | ------ | ------ |
| —    | —      | not done yet |

## Restore onto a new server

1. Set up the host ([`SERVER_MOVE.md`](SERVER_MOVE.md#4-set-up-the-host)), point the `production` environment at it and deploy. The site is up and empty.
2. On the **new** server, stop the app and replace the empty database. This deletes what is in it.

   ```bash
   cd /opt/trip-board
   dc() { sudo docker compose --env-file .env --env-file IMAGE_TAG "$@"; }
   dc stop web api
   dc exec postgres dropdb -U tripboard tripboard
   dc exec postgres createdb -U tripboard tripboard
   sudo docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' trip-board-postgres-1
   ```

3. On your computer, open a tunnel to the address that the last command printed, and restore through it. So the private key stays with you. `<password>` is `POSTGRES_PASSWORD` of the `production` environment.

   ```bash
   ssh -i ~/.ssh/trip-board-admin -N -L 5433:<address>:5432 admin@<host> &
   set -a; source ~/trip-board-restore.env; set +a
   DATABASE_URL='postgres://tripboard:<password>@127.0.0.1:5433/tripboard' scripts/restore.sh latest
   kill %1
   ```

4. **Only if the photo bucket is lost too**, copy the photos from the backup into the app's (new) bucket. `VERSION_AT` takes the photos as they were at that time, in UTC: use one hour after the time in the backup's name. So photos that were deleted since then come back as well.

   ```bash
   export RCLONE_CONFIG_OLD_TYPE=s3 RCLONE_CONFIG_OLD_PROVIDER=Other
   export RCLONE_CONFIG_OLD_ENDPOINT=$BACKUP_S3_ENDPOINT RCLONE_CONFIG_OLD_REGION=$BACKUP_S3_REGION
   export RCLONE_CONFIG_OLD_ACCESS_KEY_ID=$BACKUP_S3_ACCESS_KEY
   export RCLONE_CONFIG_OLD_SECRET_ACCESS_KEY=$BACKUP_S3_SECRET_KEY
   export RCLONE_CONFIG_OLD_VERSION_AT='2026-12-23 03:30:00'
   ```

   Set `RCLONE_CONFIG_NEW_…` for the app's bucket and define `rclone_run` as in [`S3_STORAGE.md`, part 4](S3_STORAGE.md#4-copy-the-photos) (without `sudo` and `--network` when you run it on your computer), then:

   ```bash
   rclone_run copy old:$BACKUP_S3_BUCKET/trips new:<bucket>/trips --s3-no-check-bucket --progress
   ```

5. Re-run the deploy job. It applies newer migrations, gives the API's database login its rights again (a restore does not bring them, and without them the API cannot read anything), and starts the app.
6. Set up the backup on the new server: parts 5 and 6.

**Check:** `/api/health` answers `{"status":"ok","db":"ok"}`, and trips, comments and photos are there.

## When a message arrives

| Message                                             | What to do                                                                                                                              |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `Failed part: reading the settings`                 | `/etc/trip-board/backup.env` lacks a value or is not mode 0600, or `/opt/trip-board` is incomplete                                       |
| `Failed part: database dump`                        | the `postgres` container is down, the disk is full, or `age` is missing                                                                 |
| `Failed part: database upload` or `photo copy`      | the B2 key, bucket or endpoint is wrong, B2 is down, or (photo copy) the app's own photo storage is not reachable                        |
| `Trip Board has no backup from the last 36 hours`   | the server was off at night, the timer is off (`systemctl list-timers 'trip-board-backup*'`), or a run hangs. It is sent once per gap   |

`sudo journalctl -u trip-board-backup` shows the reason. After the fix, start a run by hand: `sudo systemctl start trip-board-backup`. If the server itself is down no message can come from it; the Uptime workflow reports that.
