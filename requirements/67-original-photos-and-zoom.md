# Step 67 — Original photos and zoom

**Goal:** the user can choose to keep their own photos as original files, every photo can be viewed over the whole window and zoomed, up to full camera detail for originals, and photos from the web belong to their spot only.
**Depends on:** 34, 38, 43, 47, 56, 59, 60, 62, 63
**Result:** *Account & settings* has *Compress photos*, on by default. Switch it off for one upload, add a 24-megapixel photo to *Japan 2026* and open it in the photobook or in its spot: *Full picture* shows only the photo, and zooming with the wheel, a pinch or a double click gets sharper until single camera pixels are visible. *Download original* gives back exactly the uploaded file. A photo added from Wikimedia Commons shows in its spot but not in the photobook.
**Core:** C-ADMIN-30, C-APP-43, C-AUTH-19, C-IMG-02, C-IMG-03, C-IMG-04, C-IMG-08, C-IMG-09, C-IMG-10, C-IMG-13, C-IMG-16, C-IMG-18, C-IMG-20, C-IMG-21, C-IMG-24, C-IMG-25, C-IMG-27, C-IMG-28, C-IMG-29, C-IMG-31, C-IMG-32, C-IMG-33, C-IMG-34
**Status:** integrated 2026-12-23

## Scope
- In: a *Compress photos* setting and a switch per upload; storing the original and a full-resolution zoom file of photos uploaded uncompressed; default limits that fit camera files; keeping web photos out of the photobook; one full-screen viewer with zoom for the photobook and the spot gallery; downloading one's own original.
- Out: original quality for photos uploaded before this step or compressed (their originals were not kept, they must be uploaded again); compressing stored originals later; photos above 50,331,648 pixels and files above 50 MiB (C-IMG-02, C-IMG-21); RAW files; originals of web photos; downloading all photos of a trip at once (export, later step); smaller renditions for the book (later step); big pictures on the map (step 57).

## Current behavior
Checked on 2026-12-23 by reading the code of `dev` at `084ab46`.

| Topic | Today |
| --- | --- |
| Stored file | `processImage` shrinks every upload to 2048 px WebP quality 80. The original is thrown away, so there is no more detail to zoom into |
| Limits | 10 MiB per file and 200 MiB per user by default. Many camera JPEGs are larger than 10 MiB, and 200 MiB holds few originals |
| Photobook viewer | Full-screen dialog with the controls around the photo. No zoom, and the photo is never enlarged |
| Spot gallery | Its own small lightbox with one photo, without *Previous* / *Next* or zoom |
| Web photos | `GET /trips/:id/photos` returns every image of the trip, so photos from a URL or Commons are in the photobook too |

## Decisions
| Topic | Decision |
| --- | --- |
| Compress or original | Compressing is on by default and does what happens today, so nobody fills their storage by accident. The setting belongs to the user account and applies on every device; the switch at an upload changes only that upload |
| Three files | For an original, the 2048 px WebP stays for every normal view, so pages stay fast. The original is kept untouched. Zooming uses a third file in full resolution: browsers cannot show HEIC everywhere, and the original contains the GPS position |
| Zoom file is a JPEG | WebP needs the whole photo in memory while encoding, and the api container has 384 MB |
| Who gets the original | Only the person who uploaded it, because its metadata can contain a location they chose not to share with *Use photo locations* off. Other members see full detail through the zoom file |
| What is a web photo | Everything added by link, from Commons, or dropped from a web page as a `data:` image. A file or a pasted screenshot is the user's own photo, because its origin cannot be known |
| Zoom inside the app | Zooming is built into the viewer. The browser's own full-screen mode is not used: it is missing on iPhones |

## Requirements

### Storing
| ID | Requirement |
| --- | --- |
| R-67-01 | An upload with compressing off (R-67-21) through `POST /spots/:id/images` or `POST /trips/:id/photos` stores, besides today's 2048 px WebP, the uploaded file byte for byte with its sniffed type. If its longest side is over 2048 px it also stores a zoom file: full resolution, JPEG quality 90, upright when displayed, without GPS or other EXIF except an orientation tag, transparency on white. A smaller photo has no zoom file |
| R-67-02 | A migration adds to `images` the nullable `original_key`, `original_bytes`, `original_mime`, `zoom_key`, `zoom_bytes`, `full_width`, `full_height`, and `from_web boolean NOT NULL DEFAULT false`. A `CHECK` keeps each group (original; zoom with its size) all null or all set, and allows neither for `from_web` rows. Existing rows with a `source_url`, `credit` or `license` become `from_web = true`; all other existing rows keep working without original and zoom file |
| R-67-03 | If any of the files cannot be stored or the database write fails, every file already stored for that upload is deleted and no row stays. Deleting an image, directly or through its spot or trip, queues all its files in `blob_deletions` |
| R-67-04 | The quota check, `user_quota_usage`, the admin storage numbers, `metrics_daily` and `servedRatio` count the bytes of all files of a photo. A photo still counts as one image. `bytes` in image records stays the size of the 2048 px file, which is what low data shows |
| R-67-05 | The defaults become 25 MiB per file and 2 GiB per user, for new databases and by migration where `app_settings` still has the old default (10 MiB, 200 MiB). Values changed by an admin and user overrides stay. The user's limits stay enforced as in C-IMG-03 and C-IMG-21 |
| R-67-06 | Processing a photo of 50 megapixels, also one with a 90° orientation tag, finishes in the api container with its 384 MB limit without a restart, still one image at a time |

### Compress photos
| ID | Requirement |
| --- | --- |
| R-67-20 | `users.compress_photos boolean NOT NULL DEFAULT true` (migration, so it is on for existing users too) is returned by `GET /me` and changed with `PATCH /me {compressPhotos}`, which records `user.compress_photos_update` with `metadata {enabled}` when the value changes. The card *Map and data* of *Account & settings* has the `Switch` row *Compress photos* / *Fotos komprimieren* with the hint “Saves storage. Switch off to keep originals with full zoom.” It saves at once and turns back with an error toast when the save fails |
| R-67-21 | Both upload routes take the optional form field `compress` (`true` or `false`, anything else is 400); without it the uploader's setting decides. Compressed, only the 2048 px WebP is stored, exactly as today. `fromWeb=true` (R-67-07) always compresses |
| R-67-22 | The photobook's review dialog, the gallery's drop zone and the *Photos* section of add mode have a *Compress photos* switch that starts at the user's setting, applies to the files uploaded from there and never changes the setting. It goes back to the setting when the dialog or panel is opened again. While an upload runs it is disabled, and every file of that batch uses the value it had at the start. Off, a line shows the size of the chosen files where files are listed before uploading (“Originals: 84 MB”). The switch does not affect suggestions and links |

### Photos from the web
| ID | Requirement |
| --- | --- |
| R-67-07 | Photos from `from-url` and `from-commons` are scaled down to 2048 px as today and stored with `from_web = true`, without original or zoom file. The gallery sends a dropped or pasted `data:image/…` URI with the form field `fromWeb=true`, which has the same effect; any other value of the field is 400 |
| R-67-08 | `GET /trips/:id/photos` leaves out `from_web` photos, so they are missing from the book, its cover and counts, its map markers and *photos without a place*. They stay in the gallery of their spot. This also holds for web photos added before this step |
| R-67-09 | A web photo never exists without a spot: deleting its spot deletes it even if it has its own point, and `PATCH /images/:id` with `spotId: null` on it is 400 `would_unplace`. The migration deletes no photo: a web photo that has no spot already becomes `from_web = false` and stays in the photobook |

### Reading
| ID | Requirement |
| --- | --- |
| R-67-10 | Image and photo records add `zoom`, null or `{url, bytes, width, height}`, and `original`, null or `{bytes}`; `original` is only set for the uploader. `zoom.url` is signed for 10 minutes like `url`. The signature covers which file is meant, so changing the address of one file to another is 403. Zoom files that are sent count in `image_reads` and `image_bytes_served` |
| R-67-11 | `GET /images/:id/original` (session needed) sends the original as an attachment named `<image id>.<jpg, png, webp or heic>` with its type, `cache-control: private, no-store` and `nosniff`. Only the uploader who is still a member gets it; another member is 403, a non-member, an unknown photo or one without an original is 404. The bytes sent count as in R-67-10 |

### Viewer
| ID | Requirement |
| --- | --- |
| R-67-12 | The photobook and the spot gallery use the same viewer. In the gallery it replaces the lightbox, moves through that spot's photos in gallery order, and shows the source and credit lines of C-IMG-14 and C-IMG-17. *Delete photo* asks in the confirm dialog there too. Caption editing and *Show on map* stay in the photobook. Closing focuses the thumbnail of the last viewed photo |
| R-67-13 | *Full picture* / *Ganzes Bild* (button and key `F`, `aria-pressed`) lets the photo area fill the window on a black background: header, details and borders are hidden, and *Close*, *Previous*, *Next*, the zoom buttons and *Exit full picture* lie over the photo. They fade after 3 s without input and return on pointer movement, a tap or a key; they never fade while one of them has the focus. Escape leaves full picture first and closes the viewer the second time. The mode stays on when moving to another photo |
| R-67-14 | The photo can be zoomed from *fit* up to 100 % (one photo pixel per CSS pixel of the largest file) or twice the fitted size, whichever is larger: with the mouse wheel and a pinch around the pointer or fingers, with *Zoom in* / *Zoom out* and the keys `+` and `-` in steps of 1.5 around the centre, and with `0` back to fit. A double click or double tap switches between fit and 100 % (or the maximum, if larger than 100 %) at that point. The level is shown (“100 %”). Limits disable the matching button |
| R-67-15 | A zoomed photo is moved by dragging with mouse or finger and with the arrow keys, and never further than its edges. While zoomed, swipes and arrow keys do not change the photo; *Previous* and *Next* do and start at fit again. At fit everything works as in C-IMG-29. While a caption is edited the zoom keys and `F` type text |
| R-67-16 | The zoom file is requested only at the first zoom of a photo, never ahead. The 2048 px file stays visible, with a small progress sign, until the zoom file is decoded, and it then takes over without a jump in size or position. If loading fails, zooming goes on with the 2048 px file and a line says “Full detail could not be loaded” with *Retry*, which asks for a fresh signed URL. An expired URL is renewed once without a message |
| R-67-17 | With low data on, zooming uses the file already shown, and *Load full detail (<size>)* / *Volle Auflösung laden (<size>)* loads the zoom file. A photo that is not loaded cannot be zoomed |
| R-67-18 | The uploader sees *Download original (<size>)* / *Original herunterladen (<size>)* in the details of the viewer; for others and for photos without an original it is missing |
| R-67-19 | `docs/PROJECT_SCOPE.md`, `docs/DESIGN.md` (viewer wireframe with zoom and full picture, upload flow) and `docs/database/DATABASE.md` (“Originals are never kept” is no longer true) describe the new behavior (no core change) |

## Core changes
| Core ID | Change | From |
| --- | --- | --- |
| C-IMG-31 | add | R-67-01, R-67-02, R-67-06 |
| C-IMG-32 | add | R-67-10, R-67-11, R-67-18 |
| C-IMG-33 | add | R-67-13, R-67-14, R-67-15, R-67-16, R-67-17 |
| C-IMG-34 | add | R-67-20, R-67-21, R-67-22 |
| C-IMG-02 | modify | R-67-01, R-67-06, R-67-21 |
| C-IMG-03 | modify | R-67-04, R-67-05 |
| C-IMG-04 | modify | R-67-03 |
| C-IMG-08 | modify | R-67-10 |
| C-IMG-09 | modify | R-67-03, R-67-09 |
| C-IMG-10 | modify | R-67-07, R-67-12, R-67-22 |
| C-IMG-13 | modify | R-67-07 |
| C-IMG-16 | modify | R-67-07 |
| C-IMG-18 | modify | R-67-22 |
| C-IMG-20 | modify | R-67-17 |
| C-IMG-21 | modify | R-67-05 |
| C-IMG-24 | modify | R-67-08, R-67-10 |
| C-IMG-25 | modify | R-67-09 |
| C-IMG-27 | modify | R-67-22 |
| C-IMG-28 | modify | R-67-17 |
| C-IMG-29 | modify | R-67-12, R-67-13, R-67-15 |
| C-AUTH-19 | modify | R-67-20 |
| C-APP-43 | modify | R-67-20 |
| C-ADMIN-30 | modify | R-67-04 |

## Definition of Done
| ID | Type | Covers | Test |
| --- | --- | --- | --- |
| T-67-01 | api | R-67-01, R-67-02 | With `compress=false`, on both upload routes, a 6000 × 4000 JPEG with GPS and orientation 6 gives three files: the original equals the upload byte for byte, the zoom file is a JPEG that displays upright at 4000 × 6000 without GPS, and the WebP is at most 2048 px. A HEIC gives a JPEG zoom file, a transparent PNG a white background, and a 1600 px photo an original but no zoom file |
| T-67-02 | db | R-67-02, R-67-05, R-67-09 | Migrating a database with old rows: photos with source, credit or license become `from_web`, except one without a spot; others do not; no row is lost. Half-set groups and an original on a web photo are rejected. Old default limits become 25 MiB and 2 GiB, a changed default and a user override stay |
| T-67-03 | api | R-67-03 | With storage failing at the second and at the third file, and with a failing insert, no row and no file remains. Deleting a photo, its spot and its trip each queue all three files, and the worker removes them |
| T-67-04 | api | R-67-04, R-67-05 | After one uncompressed upload `usedBytes` is the sum of the three files and `usedImages` is 1; the admin storage sums agree. An upload whose WebP would fit but whose sum does not is 413 `quota_exceeded` and stores nothing. A 20 MiB file is accepted by default, one over 25 MiB is 413 `too_large` |
| T-67-05 | ci | R-67-06 | The built api image with a 384 MB limit takes two uncompressed 8192 × 6144 JPEGs sent at once, one with orientation 6: both answer 201 and the container has not restarted |
| T-67-06 | api | R-67-07, R-67-08 | A URL photo, a Commons photo and an upload with `fromWeb=true` are at most 2048 px, have neither original nor zoom file, are in `GET /spots/:id/images` and missing from `GET /trips/:id/photos`; an own upload to the same spot is in both. `fromWeb=yes` is 400 |
| T-67-07 | api | R-67-09 | Deleting a spot removes its web photo that has a point and keeps an own photo that has one. `PATCH` with `spotId: null` on the web photo is 400 `would_unplace` |
| T-67-08 | api | R-67-10 | `zoom` and `original` are set as described for uploader and other member. The signed URL of the 2048 px file changed to the zoom file, and the other way round, is 403, an expired one too. A sent zoom file adds its bytes to the day's counters |
| T-67-09 | api | R-67-11 | Original: uploader 200 with exact bytes, type, file name and headers; no session 401; malformed id 400; other member, also the owner, 403; non-member, former member, unknown photo and photo without original 404 |
| T-67-10 | unit | R-67-14, R-67-15 | The pure zoom functions: the point under the pointer stays in place, levels stay between fit and maximum (also for a photo smaller than the window), panning stops at the edges, a smaller window corrects the position, and switching from the 2048 px to the zoom file keeps the visible part |
| T-67-11 | e2e | R-67-14, R-67-15, R-67-16 | In the photobook no zoom file is requested before zooming. Wheel, buttons, keys and double click zoom, and the zoom file then replaces the smaller one at the same position. Dragging and arrow keys move the photo; *Next* shows the next one at fit. A failed request shows the message and *Retry* works; an expired URL is renewed silently |
| T-67-12 | e2e | R-67-13 | `F` and the button at 1280 px and 375 px: the photo area covers the window, the controls fade after 3 s, return on movement, and stay while focused. The mode survives *Next*. Escape leaves it, a second Escape closes the viewer |
| T-67-13 | e2e | R-67-08, R-67-12, R-67-18 | In a spot with an own and a Commons photo the viewer moves through both, shows the credit, zooms, and asks before deleting; closing focuses the last thumbnail. The Commons photo is not in the photobook. The uploader downloads the original, another member has no such button |
| T-67-14 | unit | R-67-14, R-67-15, R-67-17 | Viewer component: pinch and double tap zoom, a swipe while zoomed keeps the photo, `F`, `+`, `-` and `0` in the caption field are text. With low data on, zooming requests nothing until *Load full detail* is pressed, and an unloaded photo has disabled zoom buttons |
| T-67-15 | a11y | R-67-12, R-67-13, R-67-14 | axe on the viewer from the gallery, zoomed, and in full picture, in light and dark: no serious or critical issues. All controls have names in `en` and `de`, and the zoom level is announced |
| T-67-16 | manual | R-67-01, R-67-14, R-67-16, R-67-19 | Checklist in `requirements/reports/67-report.md` with real camera photos (JPEG over 20 megapixels and an iPhone HEIC) on a desktop, an iPhone and an Android phone: pinch and pan are smooth, 100 % is sharp, colours match the original, and the docs match the app |
| T-67-17 | api | R-67-20, R-67-21 | New and migrated users have `compressPhotos` true. `PATCH /me` changes it only for the caller and records one event; a non-boolean is 400, no session 401. On both upload routes: setting on and no field → only the WebP; setting off and no field → original kept; the field wins over the setting both ways; `compress=maybe` is 400; `fromWeb=true` with `compress=false` keeps no original |
| T-67-18 | e2e | R-67-20, R-67-22 | The settings switch is on at first, and off survives a reload; a failed save turns it back with a toast. With the setting on, switching it off in the review dialog uploads originals, and the dialog opened again and the settings page still show it on. The same switch works in the gallery and in add mode, and is disabled during an upload |
| T-67-19 | unit | R-67-22 | The switch starts at the setting in all three places, all files of a running batch send the value from its start, and the size line shows only while it is off |
