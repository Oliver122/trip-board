# Step 58 — HTTPS behind Cloudflare with an origin certificate

**Goal:** the site runs at `https://trips.olivers-homelab2.cc`, encrypted from the browser to Cloudflare and from Cloudflare to the server, and nobody reaches the app around Cloudflare.
**Depends on:** 50, 55
**Result:** `https://trips.olivers-homelab2.cc` opens the app with Cloudflare set to *Full (strict)*, login works and the session cookie is `Secure`. `http://159.195.124.228` redirects there, and a direct `https://159.195.124.228` gets no page. Without a certificate on the server everything works as before this step.
**Core:** C-OPS-65, C-OPS-67, C-OPS-68, C-OPS-70, C-OPS-74, C-OPS-75
**Status:** integrated 2026-12-16

## Scope
- In: a TLS listener in the `web` container, switched on by certificate files on the server; only Cloudflare may use it; the visitor's real address; the redirect from plain HTTP; HSTS; the published port 443; the guide for the certificate and the switch of the address.
- Out: changing Cloudflare, Discord or GitHub settings and placing the key on the server (done by the user with the guide); changes to `trip-board-deploy` and the keys of the server `.env`; Cloudflare caching rules; a Cloudflare Tunnel.

## Current behavior
| Topic | Today |
| --- | --- |
| Web container | nginx listens on 8080 only, published as port 80. Nothing answers on 443, so Cloudflare in a *Full* mode gives error 522 |
| Address | `WEB_ORIGIN` is `http://159.195.124.228`. Writes from any other origin are refused, and cookies are `Secure` only when it starts with `https://` (`apps/api/src/auth/cookies.ts`) |
| Visitor address | The API trusts one proxy, nginx (C-OPS-74). Behind Cloudflare nginx sees Cloudflare's address, so visitors would share rate limits |
| Server `.env` | The installed `trip-board-deploy` refuses every key it does not know, and only an admin can replace it |
| Published ports | `host-setup.sh` fails when a container publishes a port other than 80. Docker's published ports bypass firewalld, so 443 needs no firewall rule |

## Decisions
| Topic | Decision |
| --- | --- |
| Certificate | A Cloudflare origin certificate, chosen by the user on 2026-12-16 over a tunnel |
| Where the key lives | Only on the server, in `/opt/trip-board/tls`, placed once by the admin. It never goes through GitHub, CI, an image or the server `.env`, so the installed `trip-board-deploy` stays as it is |
| Missing certificate | The deploy must not break while the files are missing: nginx then runs without TLS, exactly as today |
| Only Cloudflare | Cloudflare's *Authenticated Origin Pulls*: nginx asks for Cloudflare's client certificate. No list of address ranges has to be kept current |
| Order of the switch | The certificate and the Cloudflare settings come first, `WEB_ORIGIN` last. The old address keeps working until then |

## Requirements
| ID | Requirement |
| --- | --- |
| R-58-01 | `deploy/compose.yaml` publishes `443:8443` next to `80:8080` on `web` and mounts `/opt/trip-board/tls` read-only. At its start the container switches TLS on when `origin.pem` and `origin.key` are there, readable and belong together. Otherwise it logs one line with the reason, never key material, and serves plain HTTP on 8080 as before; a missing folder does not stop the deploy. The container stays non-root with a read-only root |
| R-58-02 | With TLS on, nginx listens on 8443 with TLS 1.2 and 1.3 and serves the same site as 8080 today, without a second copy of the locations: app, `/api/`, live events without buffering, join previews, 404 for dev paths and dotfiles, upload limit |
| R-58-03 | The TLS listener answers only requests that present a client certificate signed by Cloudflare's origin-pull CA (public, in the `web` image, with its source and expiry date in a comment). Every other request gets an error from nginx and reaches neither the app nor the API |
| R-58-04 | On the TLS listener the API gets `CF-Connecting-IP` as the only entry of `X-Forwarded-For` and `https` as `X-Forwarded-Proto`, so `request.ip` is the visitor with `TRUST_PROXY_HOPS` still 1. On port 8080 `CF-Connecting-IP` is ignored |
| R-58-05 | When TLS is on and `WEB_ORIGIN` starts with `https://`, port 8080 answers every request with `301` to the same path and query on `WEB_ORIGIN`, except `/REVISION`, which the container healthcheck uses. In every other case it serves the site. `web` gets `WEB_ORIGIN` and no other setting |
| R-58-06 | With an `https://` `WEB_ORIGIN`, every response on the TLS listener has `Strict-Transport-Security: max-age=2592000`, without `includeSubDomains`. Plain HTTP never sends it |
| R-58-07 | `scripts/host-setup.sh` accepts the published ports 80 and 443 and still fails for any other. `scripts/image-smoke.sh` also starts the stack with a throwaway certificate and CA and checks R-58-01 to R-58-06 |
| R-58-08 | `docs/HTTPS.md` is the guide, in order, with a check after each part: create the certificate, copy it to the server (`/opt/trip-board/tls`, key readable only by the container's user), *Authenticated Origin Pulls* and *Full (strict)*, the Discord redirect, `WEB_ORIGIN` and `NOMINATIM_USER_AGENT`, redeploy. It covers going back, replacing the certificate, and that everyone logs in again. `docs/SYSTEM_OVERVIEW.md`, `README.md` and `deploy.env.example` match, and I-36 and I-41 are updated |

## Core changes
| Core ID | Change | From |
| --- | --- | --- |
| C-OPS-75 | add | R-58-01, R-58-02, R-58-03, R-58-05, R-58-06, R-58-08 |
| C-OPS-65 | modify | R-58-02, R-58-03 |
| C-OPS-67 | modify | R-58-07 |
| C-OPS-68 | modify | R-58-01 |
| C-OPS-70 | modify | R-58-07 |
| C-OPS-74 | modify | R-58-04 |

## Definition of Done
| ID | Type | Covers | Test |
| --- | --- | --- | --- |
| T-58-01 | unit | R-58-01, R-58-07 | Compose test: `web` publishes exactly `80:8080` and `443:8443`, mounts the folder read-only, gets `WEB_ORIGIN` only, and stays read-only and without capabilities. The port check of `host-setup.sh` accepts 80 and 443 and rejects another port |
| T-58-02 | ci | R-58-01, R-58-05 | Smoke test of the built image: without files, with only one file, and with a key that does not match, `web` is healthy, serves port 80 and logs the reason without key material |
| T-58-03 | ci | R-58-02, R-58-03 | Smoke test with a throwaway certificate and CA: with the right client certificate the app, `/api/health`, a deep link and the dev-path 404s answer as on port 80; with none or one of another CA no page and no API answer comes back |
| T-58-04 | ci | R-58-04 | In the same setup an echo in place of the API shows `CF-Connecting-IP` as the only forwarded address even when the client sends its own `X-Forwarded-For`, and on port 80 a sent `CF-Connecting-IP` changes nothing |
| T-58-05 | ci | R-58-05, R-58-06 | With TLS and an `https://` origin, port 80 answers `301` with path and query kept and `/REVISION` with 200; HSTS is on every TLS response including `/assets/` and `/api/`, and never on plain HTTP. With an `http://` origin port 80 serves the site |
| T-58-06 | unit | R-58-08 | The guide names the folder, both file names, both Cloudflare settings and the Discord callback path, and the key appears in no workflow, no Compose `environment:` and no `.env` example |
| T-58-07 | manual | R-58-03, R-58-04, R-58-05, R-58-08 | After the guide on the live site: login and saving work, an invite link copies, the IP address redirects on port 80 and gives no page on 443, two networks have separate rate limits, the *Uptime* run and a deploy are green |
