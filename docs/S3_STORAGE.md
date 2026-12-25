# Switching the photo storage

The API keeps photos in one S3 bucket. Which one is set by `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY` and `S3_SECRET_KEY`. This guide moves production from the MinIO container on the server to Backblaze B2. Another provider works the same way with its own endpoint, region and keys.

Do the parts in order, and go on only when the check of a part passes.

**The order matters.** Every deploy, including the one a merge to `main` starts, takes the settings of the `production` environment as they are at that moment. Set them only in part 5, after the deploy script is updated and the photos are copied. If they are there earlier, the next deploy can point the site at a bucket that does not hold the photos.

## Which provider

The _Photo traffic_ chart on `/admin/storage` shows "Served in the last 30 days" and that number as a multiple of the stored bytes.

- **Backblaze B2** is cheaper while the monthly traffic stays under about 4 × the stored bytes.
- **Cloudflare R2** has no egress fee, so it is the better choice above that.

The chart only counts from the version that introduced it. Let it run for some weeks before you decide.

## 1. Create a private bucket

In Backblaze, under _Buckets_, create a bucket, for example `tripboard-photos-vault`:

- Files in bucket: **private**. The API reads the photos and sends them to the browser, so nothing needs public access.
- Lifecycle settings: **Keep only the last version of the file**. Without it a deleted photo stays stored and billed.

Note the endpoint shown for the bucket, for example `s3.eu-central-003.backblazeb2.com`. The region is its second part, `eu-central-003`.

**Check:** the bucket list shows the bucket as private, with the endpoint above.

## 2. Create a key for this bucket only

Under _Application Keys_, add a key:

- Allow access to: **only the new bucket**.
- Type of access: **Read and Write**.

Backblaze shows the `applicationKey` once. The `keyID` becomes `S3_ACCESS_KEY` and the `applicationKey` becomes `S3_SECRET_KEY`. Keep them in a password manager, never in the repository.

**Check:** the key list shows the key with this one bucket and read and write access.

## 3. Install the updated deploy script on the server

The server checks every setting it receives against a list in `/usr/local/bin/trip-board-deploy` ([set up once by `scripts/host-setup.sh`](SERVER_MOVE.md#4-set-up-the-host)). A deploy does not update that script. A copy from before this version refuses `S3_ENDPOINT` and `S3_SECRET_KEY` with "key 'S3_ENDPOINT' is not allowed in .env", and the deploy stops with the running app unchanged.

On your laptop, from a checkout of `main`:

```bash
scp -i ~/.ssh/trip-board-admin deploy/trip-board-deploy admin@<host>:trip-board-deploy.new
ssh -i ~/.ssh/trip-board-admin admin@<host> \
  'sudo install -o root -g root -m 0755 trip-board-deploy.new /usr/local/bin/trip-board-deploy && rm trip-board-deploy.new'
```

**Check:** on the server, this prints a line with both names:

```bash
grep -n 'S3_ENDPOINT.*S3_SECRET_KEY' /usr/local/bin/trip-board-deploy
```

## 4. Copy the photos

Turn photo uploads off in the admin settings first, so that no photo arrives after the copy.

MinIO has no published port, so run `rclone` on the server, inside the Compose network. Log in as an admin of the server, then:

```bash
export RCLONE_CONFIG_OLD_TYPE=s3 RCLONE_CONFIG_OLD_PROVIDER=Minio
export RCLONE_CONFIG_OLD_ENDPOINT=http://minio:9000
export RCLONE_CONFIG_OLD_ACCESS_KEY_ID="$(sudo docker exec trip-board-minio-1 printenv MINIO_ROOT_USER)"
export RCLONE_CONFIG_OLD_SECRET_ACCESS_KEY="$(sudo docker exec trip-board-minio-1 printenv MINIO_ROOT_PASSWORD)"

export RCLONE_CONFIG_NEW_TYPE=s3 RCLONE_CONFIG_NEW_PROVIDER=Other
export RCLONE_CONFIG_NEW_ENDPOINT=https://s3.eu-central-003.backblazeb2.com
export RCLONE_CONFIG_NEW_REGION=eu-central-003
read -r -p 'keyID: ' RCLONE_CONFIG_NEW_ACCESS_KEY_ID
read -r -s -p 'applicationKey: ' RCLONE_CONFIG_NEW_SECRET_ACCESS_KEY
export RCLONE_CONFIG_NEW_ACCESS_KEY_ID RCLONE_CONFIG_NEW_SECRET_ACCESS_KEY

# Passes the variables above by name, so no key appears in the process list.
rclone_run() {
  local names=() name
  for name in ${!RCLONE_CONFIG_@}; do names+=(-e "$name"); done
  sudo --preserve-env="$(IFS=,; echo "${!RCLONE_CONFIG_*}" | tr ' ' ,)" \
    docker run --rm --network trip-board_default "${names[@]}" rclone/rclone "$@"
}
```

`old:tripboard` is the bucket in MinIO; use your `S3_BUCKET` value if you set one.

```bash
rclone_run sync old:tripboard new:tripboard-photos-vault --s3-no-check-bucket --progress
```

`sync` makes the new bucket equal to the old one, including removing files that the old one does not have. Never run it towards a bucket that holds anything else.

**Check:** this reports `0 differences found`.

```bash
rclone_run check old:tripboard new:tripboard-photos-vault --s3-no-check-bucket
```

## 5. Set the GitHub settings

In the repository under _Settings → Environments → production_:

| Name            | Kind     | Value                                          |
| --------------- | -------- | ---------------------------------------------- |
| `S3_ENDPOINT`   | variable | `https://s3.eu-central-003.backblazeb2.com`    |
| `S3_BUCKET`     | variable | `tripboard-photos-vault`                       |
| `S3_REGION`     | variable | `eu-central-003`                               |
| `S3_ACCESS_KEY` | secret   | the `keyID`                                    |
| `S3_SECRET_KEY` | secret   | the `applicationKey`                           |

`S3_ENDPOINT` needs the `https://`. Before you change anything, write down the values that are there now; you need them to go back. If you deploy with `pnpm push`, set the same five in `deploy.env`.

Leave `MINIO_ROOT_PASSWORD` as it is. The MinIO container keeps running and keeps the old photos. It takes its root user from `S3_ACCESS_KEY`, so while you are on B2 its root user is the B2 `keyID`, with `MINIO_ROOT_PASSWORD` as before.

**Check:** the environment lists the three variables and the two secrets.

## 6. Deploy

Under _Actions_, open the latest CI run on `main` and re-run its deploy job. A re-run reads the settings as they are now.

The API never creates a bucket in production. If the name is wrong, photo requests fail with an error that names the bucket.

**Check:** the deploy job is green and `/api/health` answers `{"status":"ok","db":"ok"}`.

## 7. Check the site

1. Open `/admin/storage`. The _Photo storage_ card shows "Backblaze B2", `s3.eu-central-003.backblazeb2.com`, `tripboard-photos-vault` and "Reachable". "Reachable · no permission to check the bucket" means the key works but may not ask about the bucket; the next two checks decide.
2. View one old photo (uploaded before the switch).
3. Turn photo uploads on again, upload one new photo and view it.

**Check:** all three work. If the card says "Not reachable", the name after it says why: `NoSuchBucket` or `NotFound` is a wrong bucket name, `TimeoutError` a wrong or unreachable endpoint.

Keep the MinIO data until you are sure that you stay.

## Going back to MinIO

1. Turn photo uploads off.
2. Set up `rclone` as in part 4 and copy the photos that are new since the switch back. Use `copy`, not `sync`:

   ```bash
   rclone_run copy new:tripboard-photos-vault old:tripboard --s3-no-check-bucket --progress
   ```

3. In the `production` environment delete `S3_ENDPOINT` and `S3_SECRET_KEY`. Put `S3_ACCESS_KEY` back to the value you wrote down, which is also the MinIO root user again, and do the same for `S3_BUCKET` and `S3_REGION`. Delete those that did not exist before. The updated deploy script can stay.
4. Deploy as in part 6.

**Check:** the card shows "MinIO (local)" and "Reachable", and an old and a new photo open. Then turn uploads on again.
