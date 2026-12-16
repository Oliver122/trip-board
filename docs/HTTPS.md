# Switch the site to HTTPS

This is the guide for step 58 ([`requirements/58-https-behind-cloudflare.md`](../requirements/58-https-behind-cloudflare.md)). A person follows it by hand. Do the parts in order. Each part ends with a **Check**. Go on only when it passes.

The menu names of Cloudflare, Discord and GitHub are written from memory. They may have changed; look for the setting with the same name.

## 0. What changes

Before: the site is `http://159.195.124.228`. Everything crosses the network in clear text.

After: the site is `https://trips.olivers-homelab2.cc`. The browser talks HTTPS to Cloudflare, and Cloudflare talks HTTPS to the server. Only Cloudflare gets an answer on port 443.

> **Warning: change `WEB_ORIGIN` last (part 5).** Until then everything still works on `http://159.195.124.228`. If `WEB_ORIGIN` starts with `https://` while Cloudflare is still in *Flexible* mode, the redirect on port 80 loops and the domain does not open.

The release with step 58 must be deployed before you start.

If you run `scripts/host-setup.sh` again later, copy the new version to the server first. The old one fails on the published port 443.

**Check**, on the server (`ssh admin@159.195.124.228`):

```bash
sudo grep '443:8443' /opt/trip-board/compose.yaml
sudo journalctl CONTAINER_NAME=trip-board-web-1 | grep trip-board-tls | tail -1
```

The first command prints the port line. The second says `trip-board-tls: off, plain HTTP only: origin.pem is missing.`

## 1. Create the origin certificate in Cloudflare

The server needs a certificate that Cloudflare trusts. An origin certificate is one; browsers never see it.

In Cloudflare, open the zone `olivers-homelab2.cc`: **SSL/TLS > Origin Server > Create Certificate**.

- Hostname: `trips.olivers-homelab2.cc`
- Key format: **PEM**
- Validity: **15 years**

On your laptop, save the two texts into a new folder that only you can read:

```bash
umask 077
mkdir ~/trip-board-tls && cd ~/trip-board-tls
nano origin.pem   # paste the certificate
nano origin.key   # paste the private key
```

Cloudflare shows the key **only once**. Save it before you close the page.

The key never goes into GitHub, CI, a chat or the server `.env`. Whoever has it can pretend to be your server to Cloudflare.

**Check:**

```bash
head -1 origin.pem origin.key
```

The first line of `origin.pem` names a certificate, the first line of `origin.key` a private key.

## 2. Copy both files to the server

`web` reads the files from `/opt/trip-board/tls`. The folder already exists, because Docker made it at the deploy. Root login is off, so copy as `admin`:

```bash
scp -i ~/.ssh/trip-board-admin origin.pem origin.key admin@159.195.124.228:
ssh -i ~/.ssh/trip-board-admin admin@159.195.124.228
```

nginx in the container runs as user id 101. Only that user gets to read the key. On the server:

```bash
sudo chown root:root /opt/trip-board/tls
sudo chmod 0755 /opt/trip-board/tls
sudo install -o 101 -g 101 -m 0444 origin.pem /opt/trip-board/tls/origin.pem
sudo install -o 101 -g 101 -m 0400 origin.key /opt/trip-board/tls/origin.key
rm origin.pem origin.key
```

New files alone change nothing: nginx reads them when it starts. Restart `web`:

```bash
cd /opt/trip-board && sudo docker compose --env-file .env --env-file IMAGE_TAG restart web
```

Then delete the copies on your laptop:

```bash
rm ~/trip-board-tls/origin.pem ~/trip-board-tls/origin.key
rmdir ~/trip-board-tls
```

**Check**, on the server:

```bash
sudo journalctl CONTAINER_NAME=trip-board-web-1 | grep trip-board-tls | tail -1
```

It says `trip-board-tls: on, port 8443; port 8080 serves the site, WEB_ORIGIN is not https.`

If it says `off, plain HTTP only:`, the reason follows:

| Reason | What to do |
| --- | --- |
| `/etc/nginx/tls does not exist.` | The release with step 58 is not running. Deploy it |
| `/etc/nginx/tls is closed to uid 101.` | `sudo chmod 0755 /opt/trip-board/tls` |
| `origin.pem is missing.` or `origin.key is missing.` | Copy that file. Check the spelling of the name |
| `... is not a file.` | A folder has that name. Remove it and copy the file |
| `... is not readable for uid 101.` | Run the `sudo install` command for that file again |
| `/tmp/trip-board-nginx cannot be written.` | The `tmpfs` of `web` is missing. `compose.yaml` was changed by hand; deploy again |
| `origin.key does not belong to origin.pem.` | The files are from two certificates. Create a new certificate (part 1) |
| `nginx does not accept origin.pem and origin.key.` | A file is not complete PEM. Paste it again, with the BEGIN and END lines. If you no longer have the key, create a new certificate |

Then, from your laptop:

```bash
curl -k https://159.195.124.228/
```

It answers `400` with `No required SSL certificate was sent`. That is right: you are not Cloudflare. `http://159.195.124.228` still works as before.

## 3. Cloudflare settings

Cloudflare has to send visitors to the server, prove that it is Cloudflare, and check the server's certificate.

1. **DNS > Records**: an `A` record, name `trips`, address `159.195.124.228`, **Proxied** (orange cloud).
2. **SSL/TLS > Origin Server > Authenticated Origin Pulls**: on. Use Cloudflare's shared certificate (the plain switch), not a certificate of your own.
3. **SSL/TLS > Overview**: encryption mode **Full (strict)**.

Settings 2 and 3 apply to the **whole zone**. If another name of the zone cannot do *Full (strict)*, leave the zone mode and set it with a **Configuration Rule** for `trips.olivers-homelab2.cc` only.

**Check:** `https://trips.olivers-homelab2.cc` opens the app, and `https://trips.olivers-homelab2.cc/api/health` says `"status":"ok"`. Login and saving do **not** work there yet, because `WEB_ORIGIN` is still the old address.

| What you see | Cause |
| --- | --- |
| `400 No required SSL certificate was sent` | Authenticated Origin Pulls is off |
| Error 525 or 526 | The certificate: see the log line of part 2 |
| Error 521 or 522 | Nothing answers on port 443. See the log line; also check a firewall at your hosting provider |
| Another error from 520 to 526 | Cloudflare cannot talk to the server. See the log of `web` |

## 4. Add the Discord redirect

Discord sends people back only to addresses it knows. In the Discord developer portal, open the application: **OAuth2 > Redirects**, add

```
https://trips.olivers-homelab2.cc/api/auth/discord/callback
```

Keep the old redirect until the end, so login keeps working on the old address. Save.

**Check:** the list shows both redirects.

## 5. Change `WEB_ORIGIN` and deploy

`WEB_ORIGIN` is the address of the site. With `https://`, cookies get `Secure`, port 80 redirects and browsers are told to stay on HTTPS.

In GitHub: **Settings > Environments > production**, set these variables:

| Name | Value |
| --- | --- |
| `WEB_ORIGIN` | `https://trips.olivers-homelab2.cc` (no slash at the end) |
| `NOMINATIM_USER_AGENT` | your value, with the new address in place of the old one |

If you use `pnpm push`, set the same two values in your local `deploy.env`.

Then **Actions > CI**, open the latest run on `main`, and re-run its **deploy** job. The job reads the variables when it starts, so a re-run takes the new values. Take the latest run: an older one would deploy an older commit.

**Check.** The deploy job is green. On the server, the log line of part 2 now ends with `port 8080 redirects to https://trips.olivers-homelab2.cc.` Then:

1. Open `https://trips.olivers-homelab2.cc`, log in, change a spot. It is saved.
2. In the browser's developer tools, the cookie `tb_session` is marked **Secure**.
3. Create an invite in **Members** and copy the link with the copy button.
4. The old address redirects and keeps path and query:

   ```bash
   curl -I 'http://159.195.124.228/trips/x?a=1'
   ```

   It says `301` with `Location: https://trips.olivers-homelab2.cc/trips/x?a=1`.
5. `curl -i http://159.195.124.228/REVISION` still says `200`. The container's healthcheck uses it.
6. `curl -k https://159.195.124.228/` gives no page, only the `400` of part 2.
7. `curl -sI https://trips.olivers-homelab2.cc/ | grep -i strict` says `max-age=2592000` (30 days).
8. Open the site from two networks (for example Wi-Fi and mobile data). On the server, each shows its own public address, so they have separate rate limits:

   ```bash
   sudo journalctl CONTAINER_NAME=trip-board-api-1 --since -5min | grep remoteAddress
   ```

9. In GitHub, **Actions > Uptime > Run workflow**. The run is green.

**What people notice.** Everyone has to log in again: the cookie belongs to the old address. Old invite links redirect to the new one. Delete the old Discord redirect when all is well.

**If the deploy check or Uptime gets `403` or a challenge page,** Cloudflare's bot protection blocks GitHub. Add a custom rule under **Security > WAF** with the action **Skip** for the hostname `trips.olivers-homelab2.cc` and these paths: `/api/health`, `/REVISION`, `/@vite/client`, `/src/main.tsx`, `/@id/__x00__`. The last three are dev paths; the deploy check expects `404` for them. If **Bot Fight Mode** is on, a rule cannot skip it: turn it off.

## 6. Going back

Set `WEB_ORIGIN` and `NOMINATIM_USER_AGENT` back to `http://159.195.124.228` (also in `deploy.env`) and re-run the deploy job. Port 80 serves the site again.

Browsers that saw the HSTS header keep using HTTPS for 30 days, for `trips.olivers-homelab2.cc` only. The IP address is not affected.

You can leave the certificate in place. Removing `origin.pem` and restarting `web` turns TLS off, and Cloudflare then shows an error on the domain.

**Check:** `http://159.195.124.228` opens the app, login and saving work.

## 7. Replace the certificate

Do this when the certificate expires, or the key is lost or leaked. If it leaked, **revoke it in Cloudflare first** (**SSL/TLS > Origin Server**).

Then repeat part 1 and part 2. The new files overwrite the old ones, and `web` must be restarted.

Read the log line at once. When the files do not fit, `web` goes back to plain HTTP and the domain shows an error from Cloudflare.

A second certificate is in the repository: Cloudflare's origin-pull CA, `deploy/nginx/cloudflare-origin-pull-ca.pem`. `web` uses it to recognize Cloudflare. It **expires on 2029-11-01**. Replace it in the repository and deploy before that day.

**Check:** the log line says `on`, and `https://trips.olivers-homelab2.cc/api/health` says `"status":"ok"`.

## 8. Known limit

Cloudflare's shared client certificate proves "this came through Cloudflare", not "this came through our zone". Another Cloudflare customer could point a name of theirs at the server's address. The API still refuses writes from another origin.

A client certificate of your own zone (a custom Authenticated Origin Pulls certificate) would close this. It is not set up.
