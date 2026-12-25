# Trip Board — Design

Companion to [`PROJECT_SCOPE.md`](./PROJECT_SCOPE.md). Wireframes are low-fidelity ASCII sketches; diagrams use Mermaid (they render on GitHub and in most Markdown viewers).

---

## 1. Visual direction: minimal

- **Surfaces:** white / near-white (`zinc-50`) in light mode, `zinc-950` in dark mode. Thin 1 px borders and soft shadows only on floating panels.
- **Color as signal only:** category color appears as a small dot, a 3 px left border on list items, and the pin color. No colored card backgrounds.
- **Type:** Inter (or the system font), 14 px base, 600 weight for titles.
- **Radius:** 10 px cards, 8 px inputs, full-round pins and chips.
- **Map style:** custom light, low-saturation style (grey land, pale blue water, muted labels) so pins stand out; matching dark style. Water is drawn above parks and woods, because the tiles' park layer includes marine reserves.

| Token | Use | Light | Dark |
| --- | --- | --- | --- |
| `cat-planned` | Planned (automatic) | `#3E63DD` (blue) | `#5B7FFF` |
| `cat-home` | Home spot | `#F5A524` (amber) | `#FFC53D` |
| `accent` | Primary buttons, focus | `zinc-900` | `zinc-50` |

Spot kinds (step 28) have no tokens: each trip stores a `#RRGGBB` color and one of 64 white symbols per kind, and the UI uses that stored color in light and dark mode alike (no dark variant; every kind color has at least 3:1 contrast against white, and `#3E63DD` / `#F5A524` are reserved for *Planned* and *Home*). A new trip starts with the kinds *Must go* `#E5484D` with `!`, *Maybe* `#30A46C` with `?`, *Food* and *Sights*; eight presets exist.

Pins: circle with the kind color + the kind's white symbol (`!` must go, `?` maybe, and 62 more symbols chosen in the kind editor), calendar planned, house home. A spot with two kinds gets a circle split vertically: left half the primary (first in kind order) kind's color, right half the second's, with the primary kind's symbol in the middle. The list strip splits the same way top / bottom, and the badge shows both names, each with its own dot. *Planned* and *Home* pins stay as they are, also for a spot with two kinds. The selected pin grows and gets a ring; hovering a list item does the same.

---

## 2. Screen map

Every route of `apps/web/src/App.tsx` is in the diagram: `/` (Home), `/login`, `/join/:code`, `/shared/:token` (read-only schedule, no login), `/trips`, `/trips/:id` (board), `/trips/:id/schedule`, `/trips/:id/photos`, `/trips/:id/settings`, `/share`, `/account`, the admin routes (`/admin`, `/admin/users`, `/admin/users/:id`, `/admin/trips`, `/admin/trips/:id`, `/admin/activity`, `/admin/storage`, `/admin/requests`, `/admin/settings`, `/admin/audit`) and `*` (Not found).

```mermaid
flowchart LR
    Home["/ Home<br/>API and database status"]
    NotFound["* Not found<br/>link home"]
    Login["Login<br/>Continue with Discord"] --> Trips["My trips"]
    Join["/join/CODE"] -->|not logged in| Login
    Join -->|valid code| Board
    Join -->|expired / revoked| Expired["Invite expired page"]
    Shared["/shared/TOKEN<br/>read-only schedule, no login"]
    Trips --> Create["Create trip dialog"]
    Create --> Board
    Trips --> Board["Trip board<br/>map + list"]
    Board --> SpotNew["Spot panel: add"]
    Board --> SpotEdit["Spot panel: edit / view"]
    Board --> Schedule["Schedule view"]
    Board --> Photos["Photobook<br/>/trips/:id/photos"]
    Share["/share<br/>Web Share Target"] -->|pick a trip| Board
    Board --> Members["Members & invites"]
    Board --> Export["Export dialog"]
    Board --> Settings["Trip settings<br/>name, dates, map scope, spot kinds"]
    Trips --> Account["Account & settings<br/>language, theme, low data,<br/>storage, Google Maps"]
    Trips -->|admins only| Admin["Admin area"]
    Admin --> ADash["Dashboard<br/>KPIs + graphs"]
    Admin --> AUsers["Users"] --> AUser["User detail<br/>extend storage, suspend, role"]
    Admin --> ATrips["Trips"] --> ATrip["Trip detail"]
    Admin --> AAct["Activity feed"]
    Admin --> AStore["Storage<br/>DB + blob usage"]
    Admin --> AReq["Quota requests"]
    Admin --> ASet["Settings"]
    Admin --> AAudit["Audit log"]
```

---

## 3. Wireframes

### 3.1 Trip board (desktop ≥ 1024 px)

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ ◧ Trip Board   Japan 2026 ▾  [Board] [Schedule] [Photobook] 👥 4  EN|DE  (◉) │
├───────────────────────────────────────────────────┬──────────────────────────┤
│                                                   │ Things to do        12   │
│                                   ●               │ [🔍] [⚲ Filter] [⇅] [⇩] │
│                                  ╱                │ ┌──────────────────────┐ │
│                        ●  ●     ●                 │ │▌Shibuya Sky          │ │
│                         ╲      ╱                  │ │▌Tokyo · Apr 13 18:00 │ │
│              MAP (MapLibre, OSM tiles)            │ └──────────────────────┘ │
│                    ●   ⌂                          │ ┌──────────────────────┐ │
│                                                   │ │▌teamLab Planets      │ │
│           ●                                       │ │▌Tokyo · Apr 14       │ │
│                                                   │ └──────────────────────┘ │
│                                                   │ ── Unscheduled ───────── │
│                                                   │ ┌──────────────────────┐ │
│                                                   │ │▌Nara deer park   ! │ │
│                                                   │ └──────────────────────┘ │
│  [ + Add new ]                         [+][-][⌖]  │ ☐ only visible on map    │
└───────────────────────────────────────────────────┴──────────────────────────┘
 ▌ = kind color strip    ⌂ = home spot    toolbar: search · filter · sort · export
```

- The list shows every spot that matches search and filters. The toggle at the bottom (the account setting *List follows map*, off by default) limits it to the map viewport.
- Default sort is **scheduled first**: scheduled items by date/time, a divider, then the rest by kind order.
- Hovering a card highlights its pin; clicking a pin scrolls to and highlights its card.

### 3.2 Toolbar popovers

```
 Search ────────────────────     Filter ──────────────────────    Sort ─────────────────
┌──────────────────────────┐    ┌──────────────────────────────┐ ┌───────────────────────┐
│ 🔍 ramen_                 │    │ Category                     │ │ ◉ Scheduled first     │
│ searches title, address, │    │ [● Must go] [● Food] […]   │ │ ○ Date / time         │
│ info                     │    │ [● Planned] [● Home]         │ │ ○ Category            │
└──────────────────────────┘    │ Status                       │ │ ○ A – Z               │
                                │ ○ All ○ Scheduled ○ Not yet  │ │ ○ Newest              │
                                │ Plan entry   [ Any        ▾] │ └───────────────────────┘
                                │ Added by     [ Anyone     ▾] │
                                │ ☑ Only visible on map        │
                                │            [Reset] [Apply]   │
                                └──────────────────────────────┘
```

The category chips are the trip's own spot kinds (any number can be on), followed by *Planned* and *Home*. Active filters show as removable chips under the toolbar: `Must go ✕` `“ramen” ✕`.

### 3.3 Spot panel (add / edit)

```
┌──────────────────────────────────────────── ✕ ┐
│ Title                                          │
│ [ Fushimi Inari Taisha                       ] │
│ Address                                        │
│ [ 68 Fukakusa Yabunouchicho, Kyoto    ] [⧉]    │
│   or click on the map to place the pin         │
│ Category                     Status            │
│ [● Must go] [● Food] [⌂ Home]   📅 Planned (2) │
│ Info                                           │
│ [ Opens 24h. Go before 7:00 to avoid crowds. ] │
│ [                                            ] │
│ Link                                           │
│ [ https://inari.jp                           ] │
│ Photos                         12/100 · 18 MB  │
│ [ Drop, paste or pick photos                 ] │
│ Compress photos                          [ ●] │
│ Saves storage. Switch off to keep originals…   │
│ ┌─────┐ ┌─────┐ ┌ ─ ─ ┐                        │
│ │ img │ │ img │   +                            │
│ └─────┘ └─────┘ └ ─ ─ ┘                        │
│ In plans                                       │
│  • Kyoto (Apr 17–19) · Apr 18 06:30   [✕]      │
│  • Day trip Nara (Apr 20)              [✕]     │
│  [ + Add to plan ]                             │
│ Added by @sven · 2 days ago                    │
├────────────────────────────────────────────────┤
│ [Delete]                         [Cancel] [Save]│
└────────────────────────────────────────────────┘
```

- In **add** mode the footer shows **Add**; “In plans” and “Delete” are hidden until the spot exists.
- Visitors see the same panel read-only (no inputs, no footer buttons).
- The category field is a chip group (step 29): one chip per trip kind in kind order (pick one or two; with two picked the rest are disabled with the hint “At most 2 kinds”), then a separate Home chip, which clears the kinds. *Planned* is only a status badge.
- *Compress photos* (step 67) starts at the account setting each time the panel is opened and applies only to files uploaded from it. In add mode the line “Originals: 84 MB” under it shows the size of the queued files while it is off.
- For home spots (option D), the panel adds **Stay from / to** and a **“Primary home base”** checkbox.

### 3.4 Schedule view

```
┌───────────────────────────────────────┬────────────────────────────┐
│ Schedule              [+ Bucket] [+ Single]                        │
├───────────────────────────────────────┤                            │
│ ▼ Tokyo · Apr 12 – 16      ⌂ Hotel Gracery                         │
│     Apr 13 18:00  Shibuya Sky          │     MAP zoomed to the      │
│     Apr 14        teamLab Planets      │     selected entry         │
│     —             Tsukiji Outer Market │                            │
│     info: get a Suica card at airport  │                            │
│ ● Mt. Fuji sunrise · Apr 16 04:30      │                            │
│ ▶ Kyoto · Apr 17 – 19      ⌂ Ryokan    │                            │
│ ● Day trip Nara · Apr 20               │                            │
└───────────────────────────────────────┴────────────────────────────┘
 ▼/▶ bucket (expand/collapse)   ● single entry
```

- While the trip is running, a *Today* block (`--card` background) sits above the entries: heading “Today · Tue 14 Apr”, the home, the numbered stops with time and info, then *Any day*. Today's day header carries the word *Today* in an outlined pill (step 82).
- Each visit row ends with a 44 × 44 px *Open in Google Maps* button, before the ⋯ menu (step 82).

### 3.5 Members & invite dialog

```
┌──────────────────────────────────────── ✕ ┐
│ Members                                   │
│ (◉) sven        Owner                     │
│ (◉) aiko        Planner   [ Planner ▾ ][✕]│
│ (◉) tom         Visitor   [ Visitor ▾ ][✕]│
│ Invite                                    │
│ Role [ Visitor ▾ ]          [ Create ]    │
│ ┌───────────────────────────────────────┐ │
│ │ JPN-7K3Q     expires in 6 days   [⧉]  │ │
│ │ https://…/join/JPN-7K3Q  Visitor  [🗑] │ │
│ └───────────────────────────────────────┘ │
│ Read-only link                            │
│ https://…/shared/x7Gk…                    │
│ [⧉ Copy] [ Renew ] [ Turn off ]           │
└───────────────────────────────────────────┘
```

Only the owner sees role dropdowns, remove buttons, the invite section and the read-only link. Without a link that section has one button, *Create read-only link*; *Renew* and *Turn off* ask first. The role dropdown offers Board admin, Planner and Visitor; an invite can grant Planner or Visitor.

### 3.6 Export dialog

```
┌──────────────────────────────── ✕ ┐
│ Export “Japan 2026”               │
│ Scope   ◉ Full list               │
│         ○ Current view (3 filters)│
│ Format  ◉ CSV                     │
│         ○ PDF                     │
│         ○ Calendar (.ics)         │
│                     [ Download ]  │
└───────────────────────────────────┘
```

### 3.7 Tablet and phone

```
 Tablet 640–1023 px                     Phone < 640 px: Map and List tabs
┌──────────────────────────────┐       ┌──────────────────┐ ┌──────────────────┐
│ Japan 2026 ▾        👥  (◉)  │       │ ‹ Japan 2026 (◉) │ │ ‹ Japan 2026 (◉) │
├───────────────────┬──────────┤       ├──────────────────┤ ├──────────────────┤
│                   │ [🔍][⚲]  │       │                  │ │ [🔍][⚲][⇅]       │
│       MAP         │ [⇅][⇩]   │       │       MAP        │ │ ▌Card        ⚲   │
│                   │ ▌Card    │       │                  │ │ ▌Card        ⚲   │
│                   │ ▌Card    │       │            [+]   │ │ ▌Card        ⚲   │
│  [+ Add new]      │ ▌Card    │       ├──────────────────┤ ├──────────────────┤
└───────────────────┴──────────┘       │ Map List Plan ⋯  │ │ Map List Plan ⋯  │
  panel = right side sheet             └──────────────────┘ └──────────────────┘
                                         bottom bar, ≥ 48 px, above the safe area
```

Phone panel (full screen), sections collapsed except *Details*:

```
┌──────────────────┐
│ Kinkaku-ji     ✕ │
│ ● Sights         │
│ ▾ Details        │
│   address  [⧉]   │
│   ↗ Open in Google Maps
│ ▸ Photos (3)     │
│ ▸ In plans (1)   │
│ ▸ Comments (2)   │
└──────────────────┘
```

- The phone bar has *Map*, *List*, *Schedule* and *More* (Settings, Members, News, *Low data*). Map and List are one route (`?view=list`).
- *Low data* holds back photos, the map and avatars until asked for; the header shows a *Low data* badge.
- Every saved spot has *Open in Google Maps* next to its address, and each phone list card has a map-pin link.
- Hidden on the phone (still reachable by URL, and back at ≥ 640 px): import, export, spot kinds, schedule drag-and-drop, the bookmarklet, the admin area.
- Known UI problems, found from screenshots at 1280, 768 and 390 px, are listed in [UI_REVIEW.md](UI_REVIEW.md), each traced to the review note of its screenshot in [ui-review/notes/](ui-review/notes/).
- The target design for the phone steps is [MOBILE_SKETCH.md](MOBILE_SKETCH.md): one wireframe per phone screen and the sets of findings each next step takes. It is a proposal; the rules above change only when a step says so.

### 3.8 Admin — layout and dashboard

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ ◧ Trip Board  · Admin                                   ← Back to app   (◉) │
├──────────────┬───────────────────────────────────────────────────────────────┤
│ ▣ Dashboard  │ Dashboard                               [ 7d | 30d | 90d | All ] │
│ ☺ Users      │ ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐ ┌──────────┐ │
│ ✈ Trips      │ │Users     │ │Active 7d │ │Trips     │ │Database  │ │Images    │ │
│ ≋ Activity   │ │ 128      │ │ 41       │ │ 37       │ │ 312 MB   │ │ 6.4 GB   │ │
│ ◔ Storage    │ │ +9 / 7d  │ │ 32 %     │ │ +3 / 7d  │ │ ▓▓▓░ 31% │ │ ▓▓▓▓░ 64%│ │
│ ⇪ Requests 2 │ └──────────┘ └──────────┘ └──────────┘ └──────────┘ └──────────┘ │
│ ⚙ Settings   │ ┌───────────────────────────────┐ ┌───────────────────────────┐ │
│ ☰ Audit log  │ │ Active users / day            │ │ Activity / day by type    │ │
│              │ │      ╱╲    ╱╲_╱‾╲             │ │ ▆ ▅ ▇ ▃ ▆ █ ▅  stacked:   │ │
│              │ │ ╱‾‾╲╱  ╲__╱      ╲__          │ │ spots·plans·images·other  │ │
│              │ └───────────────────────────────┘ └───────────────────────────┘ │
│              │ ┌───────────────────────────────┐ ┌───────────────────────────┐ │
│              │ │ Storage growth (DB + images)  │ │ Top users by storage      │ │
│              │ │ area chart, capacity line ┄┄┄ │ │ aiko   ▇▇▇▇▇▇▇ 180 MB     │ │
│              │ │                               │ │ sven   ▇▇▇▇ 96 MB         │ │
│              │ └───────────────────────────────┘ └───────────────────────────┘ │
└──────────────┴───────────────────────────────────────────────────────────────┘
```

### 3.9 Admin — users table and user detail

```
 Users                                  [🔍 search name / Discord id ] [Filters ▾]
┌────┬──────────┬────────┬────────┬───────┬───────┬──────────────────┬──────────┐
│    │ Name     │ Role   │ Status │ Trips │ Spots │ Storage          │ Active   │
├────┼──────────┼────────┼────────┼───────┼───────┼──────────────────┼──────────┤
│(◉) │ aiko     │ User   │ ● ok   │ 3 / 1 │ 84    │ ▓▓▓▓▓▓▓▓░ 180/200│ 5 min    │
│(◉) │ sven     │ Admin  │ ● ok   │ 2 / 2 │ 51    │ ▓▓▓▓░░░░░  96/200│ 1 h      │
│(◉) │ spammer  │ User   │ ● susp │ 0 / 0 │ 0     │ ░░░░░░░░░   0/200│ 12 d     │
└────┴──────────┴────────┴────────┴───────┴───────┴──────────────────┴──────────┘
  Trips = joined / owned · Storage in MB · rows open the user detail

 User detail: aiko
┌────────────────────────────────────┬────────────────────────────────────────┐
│ (◉) aiko · Discord 1000…0002       │ Storage                                │
│ User · joined 12 Mar · active 5 min│ Images  ▓▓▓▓▓▓░░  62 / 100             │
│ [Make admin] [Suspend] [Log out all]│ Bytes   ▓▓▓▓▓▓▓▓░ 180 / 200 MB  ⚠ 90 % │
├────────────────────────────────────┤ Limit   default (100 · 200 MB)         │
│ Trips                              │ [ Extend storage ]                     │
│  Japan 2026      Planner           ├────────────────────────────────────────┤
│  Korea 2027      Owner             │ Activity (30 days)  ▂▃▅▂▁▇▆▃▂▅          │
│  Ski trip        Visitor           │ 5 min  added photo to Fushimi Inari    │
├────────────────────────────────────┤ 1 h    created spot Nara Park          │
│ Quota requests                     │ 2 d    joined Korea 2027 (invite)      │
│  +500 MB · pending  [Approve][Reject]│ [ View all in Activity → ]            │
└────────────────────────────────────┴────────────────────────────────────────┘

 Extend storage dialog
┌──────────────────────────────── ✕ ┐
│ Images   [ 100 ] → [ 300   ]      │
│ Storage  [ 200 MB ] → [ 1 GB ▾ ]  │
│ ☐ Reset to default                │
│ Reason   [ Big Japan photo trip ] │
│                [Cancel] [Save]    │
└───────────────────────────────────┘
```

### 3.10 Admin — activity feed

```
 Activity                     [User ▾] [Trip ▾] [Action ▾] [Last 7 days ▾] [⇩ CSV]
 ● live (updates every 15 s)
 ─────────────────────────────────────────────────────────────────────────────
 19:42  (◉) aiko   image.upload      Fushimi Inari · Japan 2026 · 1.2 MB
 19:40  (◉) aiko   spot.create       Fushimi Inari · Japan 2026
 19:31  (◉) tom    member.join       Japan 2026 · via JPN-7K3Q · Visitor
 19:02  (◉) sven   plan.spot_add     Shibuya Sky → Tokyo (Apr 13 18:00)
 18:55  (◉) sven   export.download   Japan 2026 · CSV
                                                          [ Load more ]
```

### 3.11 Admin — storage

```
 Storage
┌────────────────────────────────────┐ ┌────────────────────────────────────┐
│ Database    312 MB of 1 GB         │ │ Images      6.4 GB of 10 GB        │
│ ▓▓▓▓▓▓░░░░░░░░░░░░░░  31 %         │ │ ▓▓▓▓▓▓▓▓▓▓▓▓▓░░░░░░░  64 %         │
│ +18 MB / 30 days · full in ~3 yrs  │ │ +0.9 GB / 30 days · full in ~4 mo  │
└────────────────────────────────────┘ └────────────────────────────────────┘
 Tables                                     Biggest trips
┌──────────────────┬───────┬───────┬──────┐ ┌──────────────┬────────┐
│ Table            │ Data  │ Index │ Rows │ │ Japan 2026   │ 1.8 GB │
│ activity_events  │ 120MB │ 64MB  │ 1.2M │ │ Korea 2027   │ 0.9 GB │
│ geocode_cache    │ 40MB  │ 2MB   │ 31k  │ └──────────────┴────────┘
│ spots            │ 6MB   │ 9MB   │ 22k  │
└──────────────────┴───────┴───────┴──────┘
 ⚠ Banner when usage passes the warning threshold (Settings → 80 %)
```

### 3.12 Account & settings

```
 Desktop ≥ 1024 px                          (content column ≤ 720 px)
┌────────────────┬──────────────────────────────────────────────────┐
│                │ Account & settings                               │
│  Profile       │ ┌──────────────────────────────────────────────┐ │
│  Appearance    │ │ (◉) Sven  @sven                    [Log out] │ │
│  Map and data  │ └──────────────────────────────────────────────┘ │
│  Discord       │ ┌──────────────────────────────────────────────┐ │
│    notifications │ ☼ Appearance                                 │ │
│  Storage       │ │ How Trip Board looks and which language …    │ │
│  Google Maps   │ ├──────────────────────────────────────────────┤ │
│                │ │ Language                           [EN | DE] │ │
│  (sticky)      │ │ Menus, buttons and messages.                 │ │
│                │ ├──────────────────────────────────────────────┤ │
│                │ │ Theme                [Light | Dark | System] │ │
│                │ │ System follows your device.                  │ │
│                │ └──────────────────────────────────────────────┘ │
│                │ Map and data · Discord notifications · Storage · │
│                │ Google Maps                                      │
└────────────────┴──────────────────────────────────────────────────┘
```

- The page has the heading *Account & settings*, a profile card (avatar, name, `@username`, *Log out*) and then one card per group, in this order:

| Card | Rows |
| --- | --- |
| *Appearance* | Language, theme |
| *Map and data* | Low data (Automatic, On, Off), *List follows map*, *Compress photos* (saves at once; turns back with an error message when the save fails) |
| *Discord notifications* | The Discord message settings (step 60) |
| *Storage* | Meter, quota line, request status, *Request more storage* |
| *Google Maps* (from 640 px) | The bookmarklet that sends places to a trip board |

- Each card has a title with an icon and one line saying what it is for. Every setting is one row (`SettingsRow`): label and hint on the left, control on the right, at least 56 px high, with a divider between rows. Below 640 px the control wraps under the label.
- From 1024 px a sticky list of links, *Settings sections*, jumps to each card and moves the focus to its heading. Below 1024 px the cards stack without it.
- The theme is set only on this page. The header, the avatar menu, the phone's *More* sheet and the admin header have no theme control.
- While the quota loads, the *Storage* card shows a skeleton; if it fails, an error with *Try again*. The other cards do not wait for it.

The quota request on the *Storage* card:

```
 ┌────────────────────────────── ✕ ┐
 │ How much more?                   │
 │ Images [ +100 ]  Storage [ +500 MB ▾ ] │
 │ Why? [ Lots of temple photos   ] │
 │                [Cancel] [Send]   │
 └──────────────────────────────────┘
 After sending: “Request pending — sent 2 h ago” · after decision: “Approved: +500 MB”
```

### 3.13 Photobook

```
 Desktop ≥ 1024 px, map closed (default)
┌──────────────────────────────────────────────────────────────────────────────┐
│ 13 Apr │ 18 Apr │ No date           [+ Add photos]  [Big pictures]  [Map]   │ toolbar, stays
├──────────────────────────────────────────────────────────────────────────────┤
│              ┌──────────────────────────────────────────┐                    │
│              │               cover photo                │  pages ≤ 960 px    │
│              └──────────────────────────────────────────┘                    │
│                               Japan 2026                                     │
│                          13 Apr – 18 Apr 2026                                │
│                      4 photos · 2 days · 2 places                            │
│                  1 photo without a place   [ Show ]                          │
│                                                                              │
│              Mon 13 Apr                                                      │
│              ──────────────────────────────────────────                      │
│              Shibuya Sky                                                     │
│              ┌────────────────────────────┐ ┌───────────┐                    │
│              │                            │ │           │                    │
│              │        large photo         │ └───────────┘                    │
│              │                            │ Caption                          │
│              │                            │ ┌───────────┐                    │
│              └────────────────────────────┘ │           │                    │
│              Crossing from above            └───────────┘                    │
└──────────────────────────────────────────────────────────────────────────────┘
  the next block beside a column has its large photo on the right
  a column that would be too narrow becomes one row under a landscape large photo, equally wide

 Desktop with the map (?view=map)                 Phone < 640 px
┌──────────────────────────────┬─────────────┐   ┌──────────────────┐
│ 13 Apr │ 18 Apr  [+ Add][Map]│             │   │ 13 Apr │ 18  [+] │
├──────────────────────────────┤             │   ├──────────────────┤
│ Mon 13 Apr                   │     MAP     │   │ Mon 13 Apr       │
│ Shibuya Sky                  │     45 %    │   │ Shibuya Sky      │
│ ┌──────────────────┐ ┌─────┐ │    (◍) (◍)  │   │ ┌──────────────┐ │
│ │   large photo    │ └─────┘ │             │   │ │ large photo  │ │
│ │                  │ ┌─────┐ │             │   │ └──────────────┘ │
│ └──────────────────┘ └─────┘ │             │   │ Caption          │
└──────────────────────────────┴─────────────┘   │ ┌──────┐ ┌─────┐ │
  640–1023 px: the map is the lower half         │ └──────┘ └─────┘ │
                                                 │            [Map] │
                                                 ├──────────────────┤
                                                 │ Map List Plan ⋯  │
                                                 └──────────────────┘
```

Big pictures (`?view=pictures`, step 57): the map fills the page below the toolbar, and every placed photo is a large picture at its place.

```
 Desktop ≥ 1024 px                                                Phone < 640 px
┌────────────────────────────────────────────────────────────┐   ┌──────────────────┐
│                  [+ Add photos]  [Big pictures]  [Map]     │   │        [+] [▣]   │
├────────────────────────────────────────────────────────────┤   ├──────────────────┤
│ (3 photos without a place are not shown)  [Show all photos]│   │ (3 photos …) [⛶] │
│   ┌───────┐                                                │   │ ┌────┐           │
│   │ photo │                              ┌──────────⑦      │   │ │    │   ┌────⑦  │
│   │       │                             /│  photo   │\     │   │ └────┘  /│    │\ │
│   │       │                             \│          │/     │   │         \└────┘/ │
│   └───────┘          ┌──────────────┐    └──────────┘      │   │                  │
│                      │   panorama   │                  [+] │   │              [+] │
│                      └──────────────┘                  [−] │   │   [Book]     [−] │
│ OpenFreeMap · OpenStreetMap                            [◎] │   │              [◎] │
└────────────────────────────────────────────────────────────┘   ├──────────────────┤
  longer side 220 px, from 640 px 170 px                         │ Map List Plan ⋯  │
                                                                 └──────────────────┘
                                                                   longer side 120 px
```

- A picture is the whole photo with a 4 px white border and a shadow, centred on its place, and as big on the screen at every zoom. Photos that would overlap are one stack: the first photo on top, the edges of the next two behind it (turned by 4° and −4°) and a badge with the number.
- A click on a card opens the viewer in the whole book, on a stack only its photos. Pictures cannot be dragged, and dragging one moves the map.
- The map opens with everything visible and may leave the trip region; *Show all photos* goes back to that view. Spot pins and round markers are not drawn.
- With low data, pictures are grey boxes with their size, and *Load all (size)* stands next to *Show all photos*. Without any placed photo a card says “No photos on the map yet” with *Back to the book*.

Review dialog of an upload (step 67):

```
┌──────────────────────────────── ✕ ┐
│ Add photos                         │
│ 2 with location · 1 without        │
│ Use photo locations          [ ●]  │
│ Compress photos              [● ]  │
│ Saves storage. Switch off to …     │
│ Originals: 84 MB    (only if off)  │
│ IMG_0412.JPG · 28 MB        ready  │
│                [Cancel]  [Upload]  │
└────────────────────────────────────┘
```

Viewer (full screen at every width; the same for the photobook and the spot gallery):

```
 Desktop ≥ 1024 px                                              Phone
┌─────────────────────────────────────────────────────────┐    ┌──────────────────┐
│ Photo                                  4 / 48         ✕ │    │ Photo   4 / 48 ✕ │
├──────────────────────────────────────┬──────────────────┤    ├──────────────────┤
│                                      │ Caption          │    │ ‹    photo     › │
│  ‹         photo, never           ›  │ Taken            │    │ pinch · swipe    │
│            cropped                   │ Place            │    ├──────────────────┤
│                                      │ Added by         │    │ [−] 34 % [+] [⛶] │
│                                      │ [Download        │    ├──────────────────┤
│                                      │  original (8 MB)]│    │ Caption, place,  │
│        [−]  34 %  [+]  [⛶]           │ [Show on map]    │    │ time, uploader,  │
│                                      │ [Edit caption]   │    │ actions          │
│                                      │ [Delete photo]   │    │                  │
└──────────────────────────────────────┴──────────────────┘    └──────────────────┘

 Full picture (⛶ or F): black background, only the photo; the controls lie over it
┌──────────────────────────────────────────────────────────────────────────────┐
│                                                                           ✕  │
│  ‹                                  photo                                 ›  │
│                             [−]  100 %  [+]  [⛶ exit]                        │
└──────────────────────────────────────────────────────────────────────────────┘
```

- **Zoom** goes from *fit* to 100 % (one photo pixel per CSS pixel of the largest file) or twice the fitted size, whichever is larger: wheel and pinch around the pointer or fingers, *Zoom in* / *Zoom out* and `+` / `-` in steps of 1.5 around the centre, `0` back to fit, double click or double tap between fit and 100 %. Buttons at a limit are disabled and the level is shown and announced.
- A zoomed photo is moved by dragging or with the arrow keys, never past its edges; swipes and arrow keys then keep the photo, *Previous* and *Next* change it and start at fit again.
- The zoom file is requested at the first zoom only. The 2048 px file stays, with a small progress sign, until it is decoded; on failure “Full detail could not be loaded” with *Retry*. With low data, zooming uses the shown file and *Load full detail (size)* loads the zoom file; a photo that is not loaded cannot be zoomed.
- **Full picture** (button and `F`): the controls fade after 3 s without input, return on movement, tap or key, and never fade while focused. Escape leaves full picture first and closes the viewer the second time. The mode stays on when moving to another photo.
- *Download original* is shown to the uploader only. *Delete photo* asks first. Caption editing and *Show on map* exist in the photobook only; the spot gallery shows the source and credit lines instead. Closing focuses the thumbnail of the last viewed photo.

---

## 4. Key flows

### 4.1 Discord login + invite join

```mermaid
sequenceDiagram
    actor U as Friend
    participant W as Web app
    participant A as API
    participant D as Discord
    participant DB as Postgres

    U->>W: opens /join/JPN-7K3Q (link from Discord)
    W->>A: GET /join/JPN-7K3Q
    A->>DB: find invite (not revoked, expires_at > now)
    A-->>W: trip name, owner, role · or 410 expired
    alt not logged in
        W->>A: GET /auth/discord?next=/join/JPN-7K3Q
        A-->>U: redirect to Discord authorize
        U->>D: approve
        D-->>A: callback with code
        A->>D: exchange code, fetch profile
        A->>DB: upsert user, create session
        A-->>W: set cookie, redirect to /join/JPN-7K3Q
    end
    W->>A: POST /join/JPN-7K3Q
    A->>DB: insert trip_members (role from invite), uses += 1
    A-->>W: tripId
    W-->>U: open trip board
```

### 4.2 Kinds and “Planned” status

A spot has one or two of its trip's kinds, or is a home spot. *Planned* is computed, never chosen.

```mermaid
stateDiagram-v2
    [*] --> Kinds: created with 1 or 2 kinds
    [*] --> Home: created as Home
    Kinds --> Kinds: user changes the kinds
    Kinds --> Home: user picks Home (kinds cleared)
    Home --> Kinds: user picks a kind (Home cleared)
    Kinds --> Planned: added to first plan entry
    Planned --> Kinds: removed from last entry (own kinds shown again)
    Home --> Home: can be in plans, stays Home
```

A planned spot keeps its kinds; only the badge and pin show *Planned*. Home spots keep their house icon even when they appear in a plan entry.

### 4.3 Image upload with quota

The request field `compress` (`true` / `false`) comes from the switch of the upload place; without it the account setting decides. Links, Commons suggestions and dropped `data:` images (`fromWeb`) are always compressed (step 67).

```mermaid
flowchart TD
    A[User adds an image: spot panel or photobook<br/>with the Compress photos switch] --> B{Role is planner, board admin or owner?}
    B -- no --> X1[403 Forbidden]
    B -- yes --> C{Type is jpg / png / webp / heic<br/>and size ≤ 25 MB?}
    C -- no --> X2[Error: unsupported or too large]
    C -- yes --> D[Resize to max 2048 px, convert to WebP]
    D --> O{compress off<br/>and not from the web?}
    O -- yes --> Z[Keep the original; if over 2048 px<br/>also make a full-size JPEG zoom file]
    O -- no --> E
    Z --> E{images + 1 ≤ max_images<br/>and bytes of all files ≤ max_bytes left?}
    E -- no --> X3[Error: quota reached, shows usage]
    E -- yes --> F[Upload all files to blob storage<br/>on any failure delete them again]
    F --> G[Insert images row with keys and bytes]
    G --> H[Return URL, update quota display]
```

### 4.4 List pipeline (search, filter, sort)

```mermaid
flowchart LR
    S[All trip spots] --> V{Only visible<br/>on map?}
    V -- yes --> BB[Keep spots in viewport bbox]
    V -- no --> Q
    BB --> Q[Text search<br/>title, address, info]
    Q --> F[Filters<br/>category, status,<br/>plan entry, added by]
    F --> O{Sort}
    O -- Scheduled first --> O1[Scheduled by date/time<br/>then rest by category]
    O -- other --> O2[Date / category / A–Z / newest / votes]
    O1 --> L[List + pins]
    O2 --> L
```

The same filter parameters are sent to `/export` when “Current view” is selected.

### 4.5 Map scope auto-expand

```mermaid
flowchart TD
    A[Spot saved] --> B{Inside trip bbox?}
    B -- yes --> Z[Done]
    B -- no --> C[Expand bbox to include spot + 10% padding]
    C --> D[Save trip bbox]
    D --> E[Map max bounds updated for all members]
```

### 4.6 Admin access

```mermaid
flowchart TD
    A[Discord login callback] --> B{discord_id in<br/>ADMIN_DISCORD_IDS?}
    B -- yes --> C[Set app_role = admin]
    B -- no --> D[Keep current app_role]
    C --> E{suspended_at set?}
    D --> E
    E -- yes --> X[Login refused:<br/>Account suspended + reason]
    E -- no --> F[Session created]
    F --> G{Request to /admin/*}
    G --> H{app_role = admin?}
    H -- no --> X2[404, admin area not revealed]
    H -- yes --> I[Handle request]
    I --> J{Write?}
    J -- yes --> K[Change + admin_audit_log row<br/>in one transaction]
    J -- no --> L[Return data]
```

### 4.7 Extending a user's storage

```mermaid
sequenceDiagram
    actor U as User
    actor A as Admin
    participant API
    participant DB as Postgres

    U->>API: POST /me/quota-requests {+500 MB, "temple photos"}
    API->>DB: insert quota_requests (pending) + activity quota.request
    A->>API: GET /admin/quota-requests?status=pending
    API-->>A: list with current usage
    alt approve
        A->>API: POST /admin/quota-requests/:id/approve {bytes: 700 MB}
        API->>DB: BEGIN
        API->>DB: users.max_bytes = 700 MB (override)
        API->>DB: request → approved, decided_by, decided_at
        API->>DB: admin_audit_log (before 200 MB → after 700 MB)
        API->>DB: COMMIT
    else reject
        A->>API: POST /admin/quota-requests/:id/reject {note}
        API->>DB: request → rejected + audit row
    end
    U->>API: GET /me/quota
    API-->>U: new limit and request status
```

Admins can also extend storage directly from the user detail page without a request (same transaction, same audit row).

### 4.8 Metrics for the graphs

```mermaid
flowchart LR
    W[API writes] -->|same transaction| AE[(activity_events)]
    J[Nightly job 00:05 UTC] -->|snapshot_daily_metrics| MD[(metrics_daily)]
    AE --> MD
    MD --> G1[Dashboard graphs<br/>growth, active users, storage]
    AE --> G2[Activity feed + per-user graph<br/>live queries, last 180 days]
    PG[(pg_database_size,<br/>table sizes)] --> S[Storage page]
```

---

## 5. Data model

See [`database/DATABASE.md`](./database/DATABASE.md) for the full ER diagram, tables, constraints and queries.

---

## 6. Architecture

Production runs on one server with Docker Compose (`deploy/compose.yaml`, images built from the `Dockerfile` by CI). Only `web` publishes a port.

```mermaid
flowchart LR
    subgraph Browser
        Web["React SPA<br/>MapLibre · i18next<br/>calls only through src/api/"]
    end
    subgraph Server["One server (Docker Compose)"]
        Nginx["web: nginx<br/>static app + /api proxy<br/>ports 80 to 8080, 443 to 8443"]
        API["api: Fastify<br/>auth · role guard · quota · export · live events<br/>housekeeping jobs"]
        Migrate["migrate (one-shot)<br/>node dist/cli.mjs migrate"]
        PG[(postgres 16)]
        Blob[(minio<br/>S3-compatible)]
    end
    Web -- "HTTP: app, /api/*, SSE" --> Nginx
    Nginx -- "/api/ without the prefix" --> API
    Migrate --> PG
    API --> PG
    API --> Blob
    Web -- "vector tiles" --> Tiles[(OpenFreeMap tiles)]
    API -- "cached, rate-limited" --> Nom[Nominatim geocoder]
    API -- "photo suggestions" --> Commons[Wikimedia Commons]
    API -- OAuth2 --> Discord[Discord]
    API -- "capacity warnings, requests" --> Hook[Discord webhook]
```

The admin area (`/admin`) is the same SPA with its own layout; its API routes need the platform admin role. The housekeeping jobs run inside the API process on timers.

---

## Components

Shared UI pieces live in `apps/web/src/components/`. **Rule: reuse a shared component before adding a variant.** If none fits, extend the shared one (a prop, not a copy) and update this table. `apps/web/src/structure-lint.test.ts` fails CI on `window.confirm`, `fixed inset-0` outside the modal, a raw `<select` outside the shared select, a checkbox list for a trip's kinds, `navigator.clipboard` or `execCommand` outside `lib/copy-text.ts`, and, outside `apps/web/src/api/`, on `fetch(`, `new XMLHttpRequest` and `.json()`, each reported with the file name. There is no allow-list: every call goes through `request`, `requestJson` or `uploadJson` in `api/`, and the reply is parsed with a schema from `packages/shared`.

| Component | File | Use when | Props summary |
| --- | --- | --- | --- |
| Button | [`components/ui/button.tsx`](../apps/web/src/components/ui/button.tsx) | Any clickable action; `buttonVariants()` for links styled as buttons; hover classes in `ui/hover.ts` | `variant` (primary, secondary, ghost, dangerSolid, …), `size`, native button props |
| Modal | [`components/ui/modal.tsx`](../apps/web/src/components/ui/modal.tsx) | Every dialog: forms, export/import, members, conflict. Centered above 640 px, full-screen below; `variant="side"` for the spot panel (`spots/Dialog.tsx` wraps it) | `title`, `onClose`, `size` (sm/md/lg/full; full is full-screen at every width), `headerExtra` (between title and close button), `onEscape` (Escape does this instead of `onClose`), `variant` (center/side), `layer` (panel 20 / modal 40 / top 50), `footer`, `closeOnBackdrop`, `initialFocus`, `testId` |
| Menu | [`components/ui/menu.tsx`](../apps/web/src/components/ui/menu.tsx) | A trigger that opens a short list of actions or links (avatar menu) | `Menu`: `label`, `trigger`, `align`; children `MenuItem` (`onSelect`, `danger`) and `MenuLink` (`to`) |
| Confirm | [`components/ui/confirm.tsx`](../apps/web/src/components/ui/confirm.tsx) | Any "are you sure?" question; never `window.confirm`. Use `danger` for destructive actions | `useConfirm()` returns `(opts: { title, message?, confirmLabel?, cancelLabel?, danger? }) => Promise<boolean>`; `ConfirmProvider` is mounted once in `App.tsx` |
| Select | [`components/ui/select.tsx`](../apps/web/src/components/ui/select.tsx) | Choosing one of a few options; keeps the native picker | native select props plus `label`, `hideLabel`, `wrapperClassName` |
| Chip group | [`components/ui/chip-group.tsx`](../apps/web/src/components/ui/chip-group.tsx) | Choosing any number of options from a few or many (filter categories, a spot's kinds, the import kind): toggle chips with `aria-pressed`, color dot or symbol, label and count. Never a checkbox list for a trip's kinds (guarded in `structure-lint.ts`) | `options` (`value`, `label`, `mark`, `count`, `disabled`), `value`, `onChange`, `label`, `max` + `maxHint` (unpressed chips disabled at the max), `searchLabel` (search field appears above 8 options); Tab enters the group, arrows move, Space/Enter toggle |
| Empty state | [`components/ui/empty-state.tsx`](../apps/web/src/components/ui/empty-state.tsx) | A whole-page empty or error block (`EmptyState` of `states.tsx` is the small in-page one): not found, an invalid invite, the phone admin notice. One heading, one line, one primary button of at least 44 px | `title`, `body`, `action`, `testId` |
| Switch | [`components/ui/switch.tsx`](../apps/web/src/components/ui/switch.tsx) | An on/off setting: a `role="switch"` button in a label row of at least 44 px; the whole row toggles it | `checked`, `onChange`, `children` (the label), `disabled`, `testId` |
| Setting row | [`components/ui/setting-row.tsx`](../apps/web/src/components/ui/setting-row.tsx) | A choice setting in the phone's *More* sheet (low data) as a row that opens its options as a radio list | `label`, `hint`, `value`, `options`, `onChange` |
| Settings card and row | `SettingsCard`, `SettingsRow` in [`components/ui/settings-card.tsx`](../apps/web/src/components/ui/settings-card.tsx) | The account page: a titled card per group of settings, and every setting in it as one row with label, hint and control | `SettingsCard`: `id`, `icon`, `title`, `description`, `testId`; `SettingsRow`: `label`, `hint`, `id`, `testId`, the control as children |
| Hover classes | [`components/ui/hover.ts`](../apps/web/src/components/ui/hover.ts) | The one set of hover classes (`hoverClass.item`, `.secondary`, …); a lint fails a clickable element without one | not a component: class names |
| Notice | [`components/notice.tsx`](../apps/web/src/components/notice.tsx) | Inline form feedback: `FieldError` under a field, `ErrorNotice` for a failed action | `message`, optional `id` / retry handler |
| Copy | [`components/copy.tsx`](../apps/web/src/components/copy.tsx) | Every button that copies text: `useCopy` for the state, `CopiedStatus` for screen readers, `CopyFailed` with the selected text when copying is impossible. Never `navigator.clipboard` directly (guarded; missing without HTTPS) | `useCopy(text)`, `text`, `message` |
| Toast | [`components/Toast.tsx`](../apps/web/src/components/Toast.tsx) | Short, non-blocking result messages (saved, deleted by someone else) | `ToastMessage` (`text`, `tone`) |
| States | [`components/states.tsx`](../apps/web/src/components/states.tsx) | Anything that fetches: `LoadingState`, `EmptyState`, `ErrorState`, and `PanelSkeleton` (the one skeleton, `aria-busy`) for panels | `label` / `title` / `retry` |
| Error boundary | [`components/ErrorBoundary.tsx`](../apps/web/src/components/ErrorBoundary.tsx) | Catches a file that fails to load or a rendering error: `AppBoundary` around the app, `PageBoundary` around the routed page, `PartBoundary` around a part loaded on demand inside a page (map, import dialog); it asks before a reload discards a draft marked with `useUnsaved` | `path` / `fallback(retry)` |
| Avatar group | `MemberAvatars` in [`trips/TripCard.tsx`](../apps/web/src/trips/TripCard.tsx) | Showing who is on a trip: overlapping faces with a "+N" overflow and a spoken group label | `members`, `max` |
| Category badge | [`components/category.tsx`](../apps/web/src/components/category.tsx) | Showing a spot category: `CategoryBadge` (label), `CategoryDot`, `CategoryStrip` (list-item border) | `category`, `kinds` |

---

## 7. Translation files

`apps/web/src/locales/en/common.json` and `de/common.json` hold every user-visible string under namespaced keys (`board`, `trips`, `members`, `invite`, `category`, `kinds`, `admin`, `photobook`, and others). Both files have the same keys; a test fails when they differ. An excerpt:

`en/common.json`

```json
{
  "board": {
    "thingsToDo": "Things to do",
    "addNew": "Add new",
    "onlyVisible": "Only visible on map"
  },
  "category": {
    "must-go": "Must go",
    "maybe": "Maybe",
    "planned": "Planned",
    "home": "Home"
  },
  "invite": {
    "expiresIn_one": "expires in {{count}} day",
    "expiresIn_other": "expires in {{count}} days",
    "expired": "This invite has expired. Ask the trip owner for a new link."
  },
  "trips": {
    "roles": {
      "owner": "Owner",
      "admin": "Board admin",
      "planner": "Planner",
      "visitor": "Visitor"
    }
  }
}
```

`de/common.json`

```json
{
  "board": {
    "thingsToDo": "Aktivitäten",
    "addNew": "Neu hinzufügen",
    "onlyVisible": "Nur auf der Karte sichtbar"
  },
  "category": {
    "must-go": "Muss hin",
    "maybe": "Vielleicht",
    "planned": "Geplant",
    "home": "Unterkunft"
  },
  "invite": {
    "expiresIn_one": "läuft in {{count}} Tag ab",
    "expiresIn_other": "läuft in {{count}} Tagen ab",
    "expired": "Diese Einladung ist abgelaufen. Bitte den Reise-Owner um einen neuen Link."
  },
  "trips": {
    "roles": {
      "owner": "Besitzer",
      "admin": "Board-Admin",
      "planner": "Planer",
      "visitor": "Besucher"
    }
  }
}
```
