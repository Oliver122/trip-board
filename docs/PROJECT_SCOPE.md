# Trip Board — Project Structure & Feature Scope

Status: **built and deployed.** This is the scope of the system as built; for how it works end to end, its outside services and known issues, see [`SYSTEM_OVERVIEW.md`](./SYSTEM_OVERVIEW.md). The rules per area are in [`../requirements/core/`](../requirements/core/), the steps in [`../requirements/INDEX.md`](../requirements/INDEX.md).
Wireframes and diagrams: [`DESIGN.md`](./DESIGN.md). Database: [`database/`](./database/DATABASE.md). Requirements: [`../requirements/`](../requirements/README.md). Stitch prompt: [`STITCH_DESIGN_GUIDE.md`](./STITCH_DESIGN_GUIDE.md).

![Original sketch](./sketch.png)

---

## 1. Product in one sentence

A shared, map-first travel planning board: create a trip (e.g. *Japan 2026*), pin spots on an OpenStreetMap-based map, sort them into categories, schedule them into time buckets or single dates, filter/search/export the list, and invite friends with a 7-day Discord-shareable invite code.

---

## 2. Decisions from review

| # | Topic | Decision |
| --- | --- | --- |
| 1 | Top-right toolbar | **Search**, **Filter** (category / scheduled state / member), **Sort** (scheduled first by time, then the rest), **Export** (full list or current view), **Import** (Google Maps lists, planners and owners) |
| 2 | “Planned” category | **Automatic**: a spot becomes *Planned* as soon as it is in at least one plan entry |
| 3 | Spot in multiple plans | **Yes**: many-to-many between spots and plan entries |
| 4 | Home spot | **Option D (hybrid)**: home category + optional stay period + one primary home base (§6) |
| 5 | Roles | **owner** (everything), **admin** (board admin: a planner who also manages the trip's spot kinds), **planner** (add/edit spots & plans), **visitor** (read and comment). Platform admins are separate (§5.10) |
| 6 | Invite codes | **Expire after 7 days**; owner can regenerate/revoke any time |
| 7 | Map scope | One trip, any number of areas: the map scope is a bounding box that **auto-expands to fit all spots** (+ padding) and can be adjusted manually |
| 8 | Times | Specific times are **optional**; every spot and plan entry has a free-text **info** field (“opens at 12”, “closed Mondays”) |
| 9 | Images | Uploads (also from a web address or Wikimedia Commons), stored in blob storage (S3-compatible). Compressed to 2048 px unless the user keeps originals (step 67). **Per-user quota** on image count and total MB |
| 10 | Language | **English + German** via translation files |
| 11 | Design | **Minimal**: neutral surfaces, category color only as accent |
| 12 | Mobile | **Responsive** from day one; below 640 px a phone layout (bottom tab bar, one view per tab, fewer features) from step 38, with a *Low data* mode and an *Open in Google Maps* link on every spot |
| 13 | Hosting | Not part of this plan. The app stays provider-agnostic (env-based config, Docker-friendly) |
| 14 | Invite role | Owner picks the role per invite; **default visitor** |
| 15 | Quotas | 100 images / 2 GB per user, 25 MB per file by default (step 67); the platform admin sets the per-file limit per user and as a platform default (1–50 MB, step 43). No trip-wide cap for now |
| 16 | Owners | **Exactly one owner** per trip, transferable |
| 17 | Export | **CSV, PDF, iCal**. JSON / GPX / KML are not built |
| 18 | Extras | Only what is built is described in this document; ideas that are not built are in §10 |
| 19 | Admin | Platform admins get an admin area: dashboard with graphs, users, trips, activity log (“who does what”), database & storage usage, quota extension and requests, settings (§5.10) |

---

## 3. Tech stack

Only libraries that are in a `package.json` are listed.

| Layer | Choice | Why |
| --- | --- | --- |
| Frontend | React 19 + TypeScript + Vite, `react-router` | SPA, fast dev loop |
| UI | Tailwind CSS with small own components in `components/ui/` (`class-variance-authority`, `clsx`, `tailwind-merge`, `lucide-react` icons) | Minimal, accessible primitives |
| Charts | Own SVG components (`Sparkline`, `InsightChart`) | Admin graphs without a chart library |
| i18n | `i18next` + `react-i18next` + JSON translation files (`en`, `de`) | Simple key-based translations, browser-language detection |
| Map | MapLibre GL JS (`maplibre-gl`, `react-map-gl`) with `supercluster` for clusters | Custom-styled OpenStreetMap vector tiles |
| Map tiles | OpenFreeMap (no key) with a custom minimal style | OSM data with a clean look |
| Geocoding | Nominatim (search + reverse), proxied & cached by the API | Free OSM geocoder, respects rate limits |
| Data fetching | `fetch` and `XMLHttpRequest` only in `apps/web/src/api/` (`request`, `requestJson`, `uploadJson`); replies are parsed with the shared schemas | One way to call the API |
| Photos | `exifr` reads GPS and capture time in the browser | Photobook (§5.7) |
| Backend | Node.js + TypeScript + Fastify (`@fastify/multipart` for uploads) | Fast, schema-validated routes |
| Validation | Zod in `packages/shared` | One schema for forms, endpoints and live events |
| Database | PostgreSQL 16 with `pg`, Drizzle ORM and hand-written SQL migrations | Typed SQL + migrations |
| Auth | Discord OAuth2 (authorization code with PKCE, own code on `fetch`) + HTTP-only session cookie in Postgres | No passwords |
| Images | S3-compatible blob storage (MinIO; `@aws-sdk/client-s3`) + `sharp` for resize/WebP | Small files, quota-friendly |
| Export and import | CSV, PDF (`pdfkit`, server-rendered), `.ics`; the import parses CSV, GeoJSON and KML in the browser | See §8 |
| Dev infra | Docker Compose: Postgres + MinIO (`docker-compose.yml`) | One command local setup |
| Production | Docker Compose on one server (`deploy/compose.yaml`): `web` (nginx), `api`, `migrate`, `postgres`, `minio`; images built by CI; HTTPS behind Cloudflare once [`HTTPS.md`](HTTPS.md) is done | See the README |
| Quality | Vitest, Playwright, ESLint, Prettier, knip, `pnpm req:check` | CI gates |
| Monorepo | pnpm workspaces | `web`, `api`, `shared` |

---

## 4. Repository structure

```
trip-board/
├─ apps/
│  ├─ web/
│  │  ├─ public/                   # manifest, service worker, textures
│  │  └─ src/
│  │     ├─ locales/               # en and de translation files
│  │     ├─ api/                   # the only place that calls fetch or XMLHttpRequest
│  │     ├─ admin/                 # dashboard, users, trips, activity, storage, settings
│  │     ├─ comments/              # spot discussions, News
│  │     ├─ components/            # shell, header, toast, states; phone/ and ui/ (shared parts)
│  │     ├─ images/                # gallery, drop zone, suggestions, upload messages
│  │     ├─ import/                # Google Maps import dialog and parsers
│  │     ├─ kinds/                 # spot kinds, symbols, textures
│  │     ├─ lib/                   # formatters, data saver, media helpers
│  │     ├─ list/                  # spot cards
│  │     ├─ live/                  # live event hook, conflict dialog
│  │     ├─ map/                   # MapLibre views, pins, clusters, plan layer
│  │     ├─ members/               # members dialog
│  │     ├─ pages/                 # one file per screen (login, trips, board, schedule, photobook, ...)
│  │     ├─ photobook/             # book pages, viewer, upload dialog, EXIF reader
│  │     ├─ plan/                  # schedule entries, days, move dialog
│  │     ├─ share/                 # Web Share Target page
│  │     ├─ spots/                 # add/edit panel
│  │     └─ trips/                 # trip list, create trip, settings
│  └─ api/
│     ├─ drizzle/                  # SQL migrations
│     └─ src/
│        ├─ activity/ admin/ auth/ comments/ export/ geocode/ images/
│        ├─ kinds/ live/ members/ ops/ places/ plan/ spots/ trips/
│        │                         # one folder per area: routes.ts plus its store and helpers
│        ├─ db/                    # schema, migrate, seed, checks, test databases
│        ├─ housekeeping/          # timed jobs and their run log
│        ├─ http/                  # errors, id parameters, headers, rate limit
│        └─ app.ts config.ts db.ts server.ts process-guards.ts
├─ packages/shared/src/            # Zod schemas and types: admin, comments, errors, geocode,
│                                  # google-maps, images, kinds, live, members, places,
│                                  # plan-days, plans, regions, spot-query, spots, trips
├─ deploy/                         # compose.yaml, nginx.conf, nginx/ (site, TLS), trip-board-deploy (production)
├─ Dockerfile                      # builds the api and web images
├─ docker-compose.yml              # local postgres + minio
├─ e2e/                            # Playwright specs
├─ scripts/                        # deploy, host setup, requirements tooling, checks
├─ .github/workflows/              # ci.yml, uptime.yml
├─ .env.example
├─ requirements/                   # core rules, steps, INDEX.md
└─ docs/
   ├─ PROJECT_SCOPE.md DESIGN.md SYSTEM_OVERVIEW.md STITCH_DESIGN_GUIDE.md
   ├─ INCIDENT-2026-12-03.md SERVER_MOVE.md UI_REVIEW.md MOBILE_SKETCH.md
   ├─ database/                    # DATABASE.md, schema.sql, checks.sql
   ├─ textures/ ui-review/
   └─ sketch.png
```

---

## 5. Features

### 5.1 Auth
- Discord OAuth2 login; stores Discord id, username, avatar.
- Session cookie (HTTP-only, secure, SameSite=Lax); logout.

### 5.2 Trips
- Create / rename / delete (owner only).
- Shows **creator** and **members** with their role.
- Optional trip date range.
- **Map scope**: stored bounding box. On create, the user searches an area (“Japan”) to get the first box. Adding a spot outside it expands the box to fit. The owner/planner can also redraw it.
- **Home base** (see §6).

### 5.3 Spots
| Field | Notes |
| --- | --- |
| title | required |
| address + lat/lng | geocoder search or click on map (reverse geocode); copy button |
| kinds | one or two of the trip's own spot kinds (preset or custom, each with a colour and symbol), or the system category `home`; `planned` is automatic |
| info | free text: opening hours, tips, “opens at 12” |
| link | optional URL (website, booking) |
| images | 0..n uploads, count against the uploader's quota |
| created_by | shown in the panel |

**Planned is automatic** (decision #2):
- A spot in ≥ 1 plan entry is shown as *Planned*; its own kinds are kept in the background.
- Removing it from its last plan entry shows its kinds again.
- *Planned* can't be picked by hand; it shows as a status badge.

### 5.4 Planning
Two plan entry types; a spot can be in **many** entries (decision #3):

| Type | Example | Time fields |
| --- | --- | --- |
| **Bucket** | *Tokyo · 12–16 Apr · Shibuya Sky, teamLab, Tsukiji* | start date, end date, optional times |
| **Single** | *Mt. Fuji sunrise · 18 Apr 04:30* | date, optional start/end time |

- Each spot inside a bucket can have its own optional date/time and info (e.g. “day 2, after lunch”).
- Plan entries have their own info text.
- The schedule view lists entries chronologically; selecting one zooms the map to its spots.
- While the trip is running (today in the trip's time zone), a *Today* block above the entries lists today's stops, the undated visits of today's entries and the home, and the map opens on today's stops. Every visit's title opens its spot on the board, and a button opens it in Google Maps (step 82).
- Inside an open bucket the visits are grouped by day (plus *Any day* for undated ones). Timed visits come first in time order, then the untimed ones in their hand-made order. A visit's ⋯ → *Move to…* (or a drag onto a day header) moves it to another day or entry and keeps its time and info (step 46).
- On the Schedule tab the map draws the plan: every day has one of 8 colours, its visits are numbered pins joined by a dashed line, and from 1024 px a card per day floats over the map. Clicking a card or day header fits the map to that day and fades the others (step 46). The lines show the order, not travel paths.

### 5.5 List toolbar (top-right buttons)
| Button | Behavior |
| --- | --- |
| **Search** | Text search over title, address, info |
| **Filter** | Category (multi-select), status (scheduled / unscheduled), plan entry, created by, “only visible on map” toggle (follows the *List follows map* account setting, off by default) |
| **Sort** | Default **“Scheduled first”**: scheduled items by date/time, then unscheduled by kind order, then home. Also: A–Z, newest, category, most wanted (votes) |
| **Export** | Opens the export dialog (§8) |

Filters and sort are kept in the URL query (`?q=ramen&cat=<kindId>&sort=scheduled`) so a filtered view can be shared.

### 5.6 Members, roles & invites
| Action | owner | board admin | planner | visitor |
| --- | :-: | :-: | :-: | :-: |
| View board, schedule, export | ✅ | ✅ | ✅ | ✅ |
| Add / edit / delete spots | ✅ | ✅ | ✅ | — |
| Create / edit plan entries | ✅ | ✅ | ✅ | — |
| Upload images | ✅ | ✅ | ✅ | — |
| Edit trip name, dates, map scope, home base | ✅ | ✅ | ✅ | — |
| Create / revoke invite codes | ✅ | — | — | — |
| Create / renew / turn off the read-only link | ✅ | — | — | — |
| Change roles, remove members | ✅ | — | — | — |
| Delete trip, transfer ownership | ✅ | — | — | — |
| Create / edit / delete / reorder spot kinds | ✅ | ✅ | — | — |
| Comment on spots (edit and delete your own; owner deletes any) | ✅ | ✅ | ✅ | ✅ |
| Vote for spots (*I want to go*) | ✅ | ✅ | ✅ | ✅ |

- Invite code format `JPN-7K3Q`, link `/join/JPN-7K3Q`, **expires 7 days** after creation and works for **one person**: the first new member who joins uses it up (an existing member opening it changes nothing).
- Each invite carries the role it grants: the owner picks **planner** or **visitor**, default **visitor**. The owner can later make a member **board admin** (planner rights plus managing spot kinds; no members, invites or ownership). Invites never grant board admin.
- Exactly one owner per trip. Ownership can be transferred; the old owner becomes planner.
- Joining: Discord login → membership created with the invite's role → redirect to board.
- Expired/revoked/used codes show a friendly “ask the owner for a new link” page.
- One **read-only link** per trip (`/shared/<token>`) shows the current schedule to anyone without an account, until the owner renews it or turns it off. It never shows people, comments, photos, unplanned spots or home spots.

### 5.7 Image uploads & quotas
- Images are sent to the API, checked (type, size, at most 50,331,648 pixels), resized to max 2048 px, converted to WebP, then stored in blob storage. Only the object keys + metadata go into Postgres. Every normal view shows this 2048 px file.
- **Compress or original** (step 67): *Compress photos* in *Account & settings* is on by default and keeps only the 2048 px file. It belongs to the account and applies on every device. The photobook's review dialog, the gallery's drop zone and the *Photos* section of add mode have a switch that starts at the setting and changes only that upload; off, the review dialog and add mode show the size of the originals. Photos uploaded uncompressed additionally keep the file byte for byte and, if the longest side is over 2048 px, a zoom file: full resolution, JPEG quality 90, upright, without GPS or other EXIF except an orientation tag. Photos uploaded before step 67 or compressed have no original.
- **Per-user quota**: a platform default (set by admins) that an admin can override per user:
  - images (default **100**)
  - bytes (default **2 GB**, the sum of all stored files of a photo; a photo still counts as one image)
  - largest file (default **25 MB** as uploaded, 1–50 MB; a per-user override and a platform default, step 43). The client checks it before sending and the error names the user's limit.
- Photos from the web: a Wikimedia original or oversized thumbnail link is fetched as its 2048 px rendition (the image is resized to 2048 px anyway), and a Wikipedia / Commons `File:` page link is stored like a Commons suggestion, with credit and license (step 43). Everything added by link, from Commons, or dropped or pasted from a web page as a `data:` image is a web photo (step 67): it is always compressed, has no original, shows in its spot's gallery but not in the photobook, and never exists without a spot. A file or a pasted screenshot is the user's own photo.
- **Viewer** (step 67): the photobook and the spot gallery share one full-screen viewer with *Previous* / *Next*. It zooms with the wheel, a pinch, a double click or tap, buttons and the keys `+`, `-` and `0`, up to 100 % (one photo pixel per CSS pixel of the largest file) or twice the fitted size; a zoomed photo is moved by dragging or with the arrow keys. The zoom file is loaded at the first zoom only; with low data only after *Load full detail*. *Full picture* (button and `F`) shows only the photo, with the controls over it fading after 3 s. The uploader, and nobody else, can *Download original*.
- Usage shown in account settings and in the upload control (“42 / 100 images · 63 / 200 MB”).
- Deleting an image or spot frees quota. Images of a deleted trip are removed by a cleanup job.
- Upload rate limit per user (e.g. 30/min) on top of the quota.
- **Photobook** (steps 47, 56 and 57, `/trips/:id/photos`, tab after *Schedule*, in the phone's *More* sheet): photos that belong to the trip, not only to a spot (`images.spot_id` is nullable). Planners pick files with *Add photos* or drop them anywhere on the book, up to 50 at a time; the browser reads GPS and `DateTimeOriginal` with `exifr` and a review dialog shows them ("4 with location · 1 without") before the upload, which goes on when the dialog is closed. The switch *Use photo locations* (on by default, kept per device) turns GPS off. The server still strips all metadata from the stored file; the point (`lat`, `lng`, `place_source` `exif` or `manual`) and the camera's wall-clock `taken_at` live in the row. A photo within 150 m of a spot is linked to the nearest one and also shows in its gallery. The book has a cover (trip name, dates, counts, one photo), then one page per day and *No date*, each with a place line (spot title or "Near …"), large photos and the captions printed under them; a day bar jumps between the pages. A click on a photo opens the full-screen viewer, which moves through the whole book and where planners edit the caption or delete the photo after a confirmation. Web photos are not part of the book (step 67). The map is closed by default from 640 px and *Map* opens it next to or below the book. Planners see the number of photos without a place under the cover, with *Place on map* and *Pick a spot*. Every placed photo is a round thumbnail marker (clustered, draggable for planners). *Big pictures* (step 57, `?view=pictures`) shows the same map over the whole page with every placed photo as a large uncropped picture; photos of the same place are one stack with their number, which opens in the viewer, and the map starts with all photos in view, also those taken outside the trip region. Low data shows placeholders with *Load photo* and *Load all*. Deleting a spot deletes its photos without a point of their own, and its web photos, and keeps the others.

### 5.8 Internationalisation
- `en` and `de` JSON files, namespaced keys (`board.addNew`, `spot.category`, …).
- Language comes from the browser, can be switched in the header, and is saved to the user profile.
- Dates/times are formatted with `Intl` for the active locale; category labels are translated, user content is not.

### 5.9 Responsive
- **≥ 1024 px:** map + side list (as in sketch); panel overlays the map.
- **640–1023 px:** narrower list; panel as right-side sheet.
- **< 640 px:** bottom tab bar (*Map · List · Schedule · More*), one view per tab, full-screen panel with collapsible sections (step 38). *Low data* mode holds back photos, map and avatars; every spot has *Open in Google Maps*.

### 5.10 Admin area
Platform-level administration, separate from trip roles. A trip owner is **not** an admin.

**Who is admin**
- `users.app_role = 'admin'`. Discord IDs in the env var `ADMIN_DISCORD_IDS` are promoted on login (bootstrap). Admins can promote or demote other users. The last admin can't demote themselves.
- Admin pages live at `/admin` with their own sidebar layout. Every `/admin/*` API route requires the admin role. Every admin write is stored in an audit log with before/after values.

**Pages**
| Page | What you see / do |
| --- | --- |
| **Dashboard** | KPI cards: users (total, new 7d), active users (24h / 7d / 30d), trips, spots, images, database size and blob storage vs. capacity. Graphs: active users per day, activity per day by type, storage growth (DB + images). *Service health* panel: process start time, API starts and 5xx / 429 responses per day, and every housekeeping job with its last run, result, an overdue flag and a *Run now* button. Range picker 7 / 30 / 90 days / all |
| **Users** | Table with search and sorting: avatar, name, Discord id, role, status, trips owned/joined, spots created, images & MB used vs. limit, last active, joined date. Filters: admins, suspended, over 80 % quota, inactive > 90 days |
| **User detail** | Profile, trips with role, storage bar, per-user activity graph (30 days) and recent actions, quota requests. Actions: **extend storage** (set images / MB override, or reset to default), suspend / unsuspend with reason, make / remove admin, log out everywhere |
| **Trips** | Table: name, owner, members, spots, plans, images, MB, last activity, created. Detail: members, counts, storage, activity timeline |
| **Activity** | “Who is doing what”: live-updating feed (polling every 15 s) of all user actions, e.g. “aiko added *Fushimi Inari* to *Japan 2026*”. Filters: user, trip, action type, date range. Export as CSV |
| **Storage** | Database size vs. capacity, size per table (data / indexes / rows), blob storage used vs. capacity, biggest users and trips, growth graph, warning banner above the threshold |
| **Quota requests** | Pending requests from users (“Need 500 MB more — lots of temple photos”). Approve with an editable amount, or reject with a note. The user sees the decision in their account page |
| **Settings** | Default quota for new and existing users without an override, database / storage capacity values, warning threshold, kill switches (uploads on/off, new signups on/off) |
| **Audit log** | Every admin action: who, what, target, before → after, reason |

**“Extend memory” in practice**
- **Per user:** an admin sets a higher image/MB limit for one user (override), or approves their request.
- **For everyone:** an admin raises the default quota in Settings; users without an override get it immediately.
- **Database / storage size:** the app shows usage against the capacity you enter in Settings and warns at 80 %. Actually growing the database or bucket happens at your hosting provider; afterwards you update the capacity value.

**Users side**
- The account page shows quota usage and a **“Request more storage”** form (amount + message). One open request at a time.
- Suspended users see “Your account is suspended” on login, with the reason.

---

## 6. Home spot — option D (decided)

“Home” is a category. Each home spot can have an optional **stay period** (check-in / check-out), and the trip can mark one home spot as its **primary home base**. Every bucket and single entry automatically shows the home whose stay period overlaps it, otherwise the primary home base.

- One Airbnb for the whole trip: one home spot, no dates, marked primary.
- Tokyo → Kyoto → Osaka: three home spots with stay periods; each bucket shows the matching one.

The other options considered were one home per trip, one home per bucket, and home as a plain category.

---

## 7. Data model

Full design, ER diagram and reference SQL: [`database/DATABASE.md`](./database/DATABASE.md), [`database/schema.sql`](./database/schema.sql) and [`database/checks.sql`](./database/checks.sql).

Key points:
- The owner is the one `trip_members` row with role `owner` (enforced by the database); `trips.created_by` keeps the original creator.
- `planned` is never stored. It is computed in `spots_view` from plan links.
- `plan_entry_spots` is many-to-many and allows the same spot several times.
- Quota usage is computed from `images` per uploader.

---

## 8. Export

- **Scope:** full list (default) or the current filtered/sorted view.
- **Formats in v1:**
  | Format | Contents |
  | --- | --- |
  | CSV | one row per visit plus unplanned spots: title, category, address, lat/lng, info, link, plan entry, date, time |
  | PDF | readable itinerary: schedule by day, then unscheduled spots by category |
  | iCal (`.ics`) | every scheduled entry as a calendar event (Google / Apple Calendar) |
- **Later:** JSON backup, GPX / KML.
- Headers and labels follow the user's language.

---

## 9. API routes

Every route the API registers. Paths are written as the API registers them, without the `/api` prefix: the web server proxies `/api/*` to the API and removes the prefix, so `/api/me` reaches `GET /me`.

*Minimum role:* **signed in** (or *session*) is any valid session; **visitor**, **planner**, **board admin** (trip role `admin`) and **owner** are trip roles, each including the roles above it, and someone who is not a member gets `404`; **platform admin** is `users.app_role = admin`, everyone else gets `404` (`401` when signed out). Routes that change data also check that `Origin` equals `WEB_ORIGIN`. *Dev only* routes exist only with `DEV_LOGIN=1`, *test only* routes only with `NODE_ENV=test`.

| Method | Path | Minimum role | Purpose |
| --- | --- | --- | --- |
| GET | `/health` | public | API and database status; 503 when Postgres is down |
| GET | `/auth/discord` | public | Start the Discord login (PKCE); sets the state cookie and redirects |
| GET | `/auth/discord/callback` | public | Finish the login, create the session, redirect to `next` |
| POST | `/auth/logout` | session | Needs a session (401 and a cleared cookie without one); deletes it and closes its live streams (204) |
| GET | `/me` | signed in | The current user; 401 means signed out |
| PATCH | `/me` | signed in | Set the profile language and the Discord notification switches `{locale?, notifyMessages?, notifyMentions?}` |
| GET | `/me/quota` | signed in | Images and bytes used against the limits |
| GET | `/me/quota-requests` | signed in | The user's own storage requests and how many are pending |
| POST | `/me/quota-requests` | signed in | Ask for more storage; one pending request at a time |
| GET | `/trips` | signed in | The user's trips (My trips) |
| POST | `/trips` | signed in | Create a trip; the creator becomes owner |
| GET | `/trips/:id` | visitor | One trip; 404 for non-members |
| PATCH | `/trips/:id` | planner | Change name, dates or region box |
| POST | `/trips/:id/shift` | planner | Move the trip, its entries, dated visits and home stays by `days` |
| DELETE | `/trips/:id` | owner | Delete the trip with its spots, plans and members |
| GET | `/trips/:id/members` | visitor | Members with their roles |
| PATCH | `/trips/:id/members/:userId` | owner | Change a member's role to admin, planner or visitor |
| DELETE | `/trips/:id/members/:userId` | owner | Remove a member |
| POST | `/trips/:id/leave` | visitor | Leave the trip; the owner must transfer first (409) |
| POST | `/trips/:id/transfer` | owner | Hand ownership to a member; the old owner becomes planner |
| GET | `/trips/:id/invites` | owner | Invites that are unused, unrevoked and unexpired |
| POST | `/trips/:id/invites` | owner | Create an invite for planner or visitor |
| DELETE | `/invites/:id` | owner | Revoke an invite |
| GET | `/trips/:id/share-link` | owner | Token of the read-only link, `null` when it is off |
| POST | `/trips/:id/share-link` | owner | Create the read-only link, or renew it; the old one stops working |
| DELETE | `/trips/:id/share-link` | owner | Turn the read-only link off |
| GET | `/shared/:token` | public | Trip name, dates and plan entries with their visits, without home spots |
| GET | `/join/:code` | public | Invite preview as JSON; HTML with Open Graph tags for link-preview bots |
| POST | `/join/:code` | signed in | Join with the code; the code is used up |
| GET | `/trips/:id/kinds` | visitor | The trip's spot kinds with spot counts and the kind limit |
| POST | `/trips/:id/kinds` | board admin | Add a custom kind or a preset kind |
| PUT | `/trips/:id/kinds/order` | board admin | Reorder the kinds |
| PATCH | `/trips/:id/kinds/:kindId` | board admin | Rename a kind or change its colour or symbol |
| DELETE | `/trips/:id/kinds/:kindId` | board admin | Delete a kind, moving its spots to `moveTo` |
| POST | `/trips/:id/kind-limit-requests` | board admin | Ask the platform admin for a higher kind limit |
| GET | `/trips/:id/kind-limit-requests/latest` | board admin | The newest limit request with its decision |
| GET | `/trips/:id/spots` | visitor | The spot list with search, filter and sort; `{spots, total}` |
| POST | `/trips/:id/spots` | planner | Create a spot |
| POST | `/trips/:id/spots/import` | planner | Create up to 500 spots in one transaction |
| GET | `/spots/:id` | visitor | One spot with the plan entries it is in |
| PATCH | `/spots/:id` | planner | Change a spot; may send `expectedUpdatedAt` |
| DELETE | `/spots/:id` | planner | Delete a spot |
| PUT | `/spots/:id/vote` | visitor | Add your vote: you want to go there |
| DELETE | `/spots/:id/vote` | visitor | Take your vote back |
| GET | `/spots/:id/comments` | visitor | Comments of a spot, 50 per page |
| POST | `/spots/:id/comments` | visitor | Add a comment (20 a minute per user) |
| PATCH | `/comments/:id` | visitor (author) | Edit your own comment |
| DELETE | `/comments/:id` | visitor (author), owner | Delete your own comment; the owner deletes any |
| PUT | `/spots/:id/comments/read` | visitor | Mark a spot's thread as read |
| GET | `/trips/:id/news` | visitor | Spots with unread comments |
| POST | `/trips/:id/news/read` | visitor | Mark all of the trip's threads as read |
| GET | `/trips/:id/updates` | visitor | The 20 newest trip updates with their mentions |
| POST | `/trips/:id/updates` | planner | Send a trip update (10 per user, trip and hour) |
| GET | `/trips/:id/events` | visitor | Live changes as a Server-Sent Events stream (`stream`) |
| GET | `/trips/:id/plan` | visitor | Plan entries with their spots and homes |
| POST | `/trips/:id/plan` | planner | Create a bucket or a single |
| PATCH | `/plan/:id` | planner | Change an entry; with `moveVisits` its dated visits move with a new start date |
| DELETE | `/plan/:id` | planner | Delete an entry; its spots stay |
| POST | `/plan/:id/spots` | planner | Add a spot to an entry |
| PATCH | `/plan/:id/spots/:linkId` | planner | Change a visit's date, time or info, or move it to another entry (`planEntryId`) |
| DELETE | `/plan/:id/spots/:linkId` | planner | Remove a visit |
| PUT | `/plan/:id/spots/order` | planner | Set the order of an entry's visits |
| GET | `/trips/:id/export` | visitor | Download CSV, PDF or iCal (`?format=csv`, `pdf` or `ics`, same list parameters as the spot list) |
| GET | `/geocode/search` | signed in | Nominatim search, cached; with `tripId` it is biased to the trip and needs membership (404 otherwise) |
| GET | `/geocode/reverse` | signed in | Nominatim reverse lookup, cached |
| POST | `/trips/:id/places/from-link` | planner | Turn a Google Maps link into a place (20 a minute per user) |
| GET | `/spots/:id/images` | visitor | A spot's images with signed file URLs |
| POST | `/spots/:id/images` | planner | Upload one image (multipart `file`, optional `compress`, `fromWeb`) |
| POST | `/spots/:id/images/from-url` | planner | Fetch an image from a web address and store it |
| POST | `/spots/:id/images/from-commons` | planner | Store a Wikimedia Commons suggestion with credit |
| GET | `/trips/:id/photo-suggestions` | planner | Commons photo suggestions around the `lat` and `lng` in the query |
| GET | `/trips/:id/photos` | visitor | The photobook: every image of the trip except web photos |
| POST | `/trips/:id/photos` | planner | Upload a photobook photo (multipart `file`, optional point, time, spot, caption, `compress`, `fromWeb`) |
| GET | `/images/:id` | visitor | One image with a signed file URL |
| PATCH | `/images/:id` | planner | Place, move, link or caption an image |
| DELETE | `/images/:id` | planner | Delete an image |
| GET | `/images/:id/original` | visitor | Download the kept original; only the uploader gets it |
| GET | `/images/:id/file` | signed URL | The image bytes; the signature in the query replaces the session (`file`) |
| GET | `/admin/streams` | platform admin | Live streams open on this API process |
| GET | `/admin/stats` | platform admin | Dashboard counts |
| GET | `/admin/metrics` | platform admin | Daily metrics for the graphs |
| GET | `/admin/ops` | platform admin | Service health and the housekeeping jobs |
| POST | `/admin/ops/jobs/:job/run` | platform admin | Run one housekeeping job now |
| GET | `/admin/activity` | platform admin | The activity feed with filters |
| GET | `/admin/activity/export` | platform admin | The same feed as CSV |
| GET | `/admin/storage` | platform admin | Database and image storage against capacity |
| GET | `/admin/storage/backend` | platform admin | Which S3 storage the API uses and whether it answers |
| GET | `/admin/users` | platform admin | Users with search, filter and sort |
| GET | `/admin/users/:id` | platform admin | One user with trips, usage and requests |
| PATCH | `/admin/users/:id/quota` | platform admin | Set or clear a user's quota override |
| POST | `/admin/users/:id/suspend` | platform admin | Suspend a user and delete their sessions |
| POST | `/admin/users/:id/unsuspend` | platform admin | Lift a suspension |
| PATCH | `/admin/users/:id/role` | platform admin | Make or remove a platform admin |
| POST | `/admin/users/:id/logout-all` | platform admin | Delete all of a user's sessions |
| GET | `/admin/trips` | platform admin | Trips with counts and storage |
| GET | `/admin/trips/:id` | platform admin | One trip's members, counts and activity |
| GET | `/admin/quota-requests` | platform admin | Storage requests by status |
| POST | `/admin/quota-requests/:id/approve` | platform admin | Approve a storage request |
| POST | `/admin/quota-requests/:id/reject` | platform admin | Reject a storage request |
| PATCH | `/admin/trips/:id/kind-limit` | platform admin | Set or clear a trip's kind limit |
| GET | `/admin/kind-limit-requests` | platform admin | Kind-limit requests by status |
| POST | `/admin/kind-limit-requests/:id/approve` | platform admin | Approve a kind-limit request |
| POST | `/admin/kind-limit-requests/:id/reject` | platform admin | Reject a kind-limit request |
| GET | `/admin/settings` | platform admin | Default quota, capacities, kill switches |
| PATCH | `/admin/settings` | platform admin | Change those settings |
| GET | `/admin/audit` | platform admin | The admin audit log |
| GET | `/auth/dev/users` | dev only | Seeded users for the dev login; only with `DEV_LOGIN=1` |
| POST | `/auth/dev/login` | dev only | Sign in as a seeded user; only with `DEV_LOGIN=1` |
| POST | `/test/login` | test only | Sign in by Discord id; only with `NODE_ENV=test` |
| GET | `/test/ping` | test only | Returns `{ok: true}`; only with `NODE_ENV=test` |
| GET | `/test/boom` | test only | Throws, to test the error shape; only with `NODE_ENV=test` |
| GET | `/test/fixtures/:name` | test only | Fixture image files for the web-photo tests; only with `NODE_ENV=test` |

Every trip-scoped route runs a role guard (`requireTripRole`); every `/admin/*` route runs `requireAppRole('admin')`. Request and reply shapes are the Zod schemas in `packages/shared`.

---

## 10. Not built

Route lines with travel times between visits · budget per person · Discord bot · changes made without a connection · packing checklist · “visited” marks · per-bucket participants · distance from the home base · JSON / GPX / KML export · trip-wide storage cap.

Built since the first scope and no longer on this list: live updates, pasting a Google Maps link, custom categories (spot kinds), votes for spots, the installable app, reading a saved trip without a connection, the photo journal (Photobook) and the public read-only link to the schedule.

---

## 11. Build plan

The build is split into checkable steps with test-based Definitions of Done in [`../requirements/`](../requirements/README.md). Which steps exist and which are integrated is in [`../requirements/INDEX.md`](../requirements/INDEX.md). The visual direction for Stitch is in [`STITCH_DESIGN_GUIDE.md`](./STITCH_DESIGN_GUIDE.md).
