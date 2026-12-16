# Step 56 — Photobook redesign: a real book with the map on demand

**Goal:** the photobook looks and reads like a printed photo book: a cover, designed day pages with large photos and captions, and a full-screen viewer. The controls step back, and the map opens only when it is wanted.
**Depends on:** 47, 53
**Result:** open *Japan 2026* → *Photobook* on a desktop: the book fills the width, with a cover (trip name, dates, “4 photos”) and a page per day with one large photo and the captions printed under the photos. The day bar jumps to “18 Apr”. A click on a photo opens it full-screen, and the arrow keys go to the next one. *Map* brings the map next to the book, and *Add photos* or a drop anywhere on the page starts an upload.
**Core:** C-APP-25, C-IMG-25, C-IMG-26, C-IMG-27, C-IMG-28, C-IMG-29, C-IMG-30, C-MAP-21
**Status:** integrated 2026-12-16

## Scope
- In: the look and layout of `/trips/:id/photos` at all widths: cover, day pages, toolbar with day bar, map on demand, upload entry and review dialog, the *not placed* strip, the photo viewer.
- Out: any change to the API, the database or the upload pipeline (C-IMG-23, C-IMG-24); choosing the cover photo, the large photo or the order by hand (needs stored settings, later step); a printable or PDF book (export, later step); smaller image renditions for the book (later step); page-turn animations; the lightbox of a spot's gallery (C-IMG-10); editing captions directly on the page.

## Current behavior
Checked on 2026-12-16 by reading the code of `main` at `dd8f45b`.

| Topic | Today |
| --- | --- |
| Width | From 1024 px the book is a 420 px column next to the map (`TripLayout.tsx`), between 640 and 1023 px it gets at most half the height. The map cannot be closed |
| Pages | Every place group is the same justified grid with rows of about 160 px. No photo stands out, there is no cover, and captions show only in the lightbox |
| Order on the page | The drop zone and the review list come first, then *Not placed yet* with one row per photo, then the book. With ten unplaced photos the first day starts far below the fold |
| Moving around | The only way to a day is scrolling |
| Lightbox | A 672 px dialog with one photo. To see the next one it must be closed. *Delete photo* deletes at once without asking |
| Map while placing | On the phone the map opens by itself while a photo is being placed, and the book comes back afterwards |

## Decisions
| Topic | Decision |
| --- | --- |
| Kind of book | Pages follow each other in one vertical scroll. No page flipping: it hides photos, works badly with a keyboard and on the phone |
| Style | The minimal style of `docs/DESIGN.md` §1 stays: Inter, the existing color tokens, thin borders. The book gets its character from size, white space and photos, not from paper textures or a new font |
| Photos are never cropped | Aspect ratios are kept on the pages, as today. Only the cover photo and small thumbnails are cropped |
| Large photo | Picked by a fixed rule (R-56-03), so every member sees the same book without anything stored |
| Layout follows the book's width | Not the window's, because the same window shows the book with and without the map |
| Map state | `?view=map` at every width, as on the phone today, closed by default. A link can open the book with its map |
| Captions | Read on the page, edited in the viewer. Editing is a mode of its own, so arrow keys and swipes never lose a draft |

## Requirements

### The book
| ID | Requirement |
| --- | --- |
| R-56-01 | The pages are centred with a maximum width of 960 px. The book starts with a cover: the trip name as the page's only `h1`, the trip's dates (else the first and last capture date, else no date line), and “48 photos · 9 days · 14 places” with plurals in en and de, where days count dates and places count the book's place groups without the unplaced one, each counted once. A part that is 0 is left out. The cover photo is the first landscape photo of the book with a caption, else the first landscape one, else the first photo. It is decorative (`alt=""`, not a control). With no photos the cover shows without photo and counts, above the empty state |
| R-56-02 | Each day is one page with the day heading (“Mon 13 Apr”, *No date* last) and its place groups in today's order, each under its place line. A photo's caption is printed under it in at most two lines, cut with an ellipsis; a photo without a caption leaves no gap. The controls for a photo are not on the page: it is one button that opens the viewer |
| R-56-03 | A pure function `layoutPage(photos, width)` splits a place group, in order, into blocks of at most 5 photos and returns the size of every photo. In each block one photo is large: the first landscape one with a caption, else the first landscape one, else the first. A block of one photo shows it alone, at most 70 % of the window high. In a block of 2 to 5 the large photo stands beside a column with the others, both sides equally high including the captions, and the large side alternates between left and right from block to block. If the column would be narrower than 25 % of the page and the large photo is landscape, it stands above one row with all the others instead: both are equally wide and centred, the photo is at most 70 % of the window high, and the row is at least 80 px and at most 60 % of the photo's height. In every other case where the column would be narrower than 25 % or wider than 50 %, the block uses the justified rows of `layoutCollage` with a row height of 240 px. Below 560 px page width the large photo takes the full width and the others follow in justified rows of 140 px. Aspect ratios are kept within 1 px and nothing is wider than the page |
| R-56-04 | The order in the DOM, for the Tab key and in the viewer is the same: day, place group, block, large photo first |

### Toolbar and day bar
| ID | Requirement |
| --- | --- |
| R-56-05 | A toolbar stays at the top while the book scrolls. It holds the day bar, *Add photos* / *Fotos hinzufügen* (planner, board admin, owner) and, from 640 px, *Map* / *Karte*. It is one row of at most 56 px, at 360 px too: there the buttons show icons with an accessible name, and only the day bar scrolls sideways |
| R-56-06 | The day bar shows one entry per day page (“13 Apr”, *No date*) when there are at least two. A click scrolls to the page, below the toolbar, and moves focus to its heading. The entry of the page at the top of the view has `aria-current="true"` and is scrolled into the bar's visible part. All scrolling of the book is instant with `prefers-reduced-motion` |

### Map on demand
| ID | Requirement |
| --- | --- |
| R-56-07 | From 640 px the photobook opens without the map and the book has the full width. *Map* (`aria-pressed`) sets or removes `?view=map` without a new history entry, so a reload keeps it. From 1024 px the map then takes the right 45 %, from 640 to 1023 px the lower half. The map stays mounted while it is hidden (same instance, C-MAP-16), is `aria-hidden` and not reachable with Tab, and fills its area when it opens. The book keeps the day that was at the top when the map opens or closes. Below 640 px the floating *Map* / *Book* button stays as it is |
| R-56-08 | *Place on map* opens the map at every width. After the click on the map, or Escape or *Cancel*, the map goes back to the state it had before. A placed photo is then scrolled to and highlighted in the book |
| R-56-09 | With the map open, markers work as in C-MAP-21: a marker click scrolls to its photo and highlights it, and planners can drag markers. The map flies to a photo when its viewer closes, not while the viewer covers it |

### Adding and placing photos
| ID | Requirement |
| --- | --- |
| R-56-10 | The permanent drop zone is gone. *Add photos* opens the file picker, and files can be dropped anywhere on the book: while files are dragged over it, an overlay says “Drop photos to add them” / “Fotos hier ablegen”. Dragging text or a link shows no overlay. Visitors have neither button nor overlay. While uploads are paused the button is disabled and the text “Uploads are paused” is shown under the toolbar |
| R-56-11 | Chosen or dropped files open a review dialog (full-screen below 640 px) with the summary, the *Use photo locations* switch, the file list, progress and *Upload* of C-IMG-27; limits, skipped files and messages do not change. The dialog can be closed during the upload: the upload goes on, the toolbar button shows “Uploading 3 of 12” and opens the dialog again. When all files are done without an error the dialog closes by itself and a toast says “12 photos added”. Otherwise it stays, or opens again, with the failed files and their reasons |
| R-56-12 | *Not placed yet* is one line under the cover for planners, board admins and owners: “3 photos without a place” and *Show* / *Hide* (`aria-expanded`), closed at first. Open, it is one row of cards that scrolls sideways, each with a thumbnail, *Place on map* and *Pick a spot*. It is gone when every photo has a place. Visitors do not see it: the photos are on their day page anyway, under *Not placed yet* |

### Viewer
| ID | Requirement |
| --- | --- |
| R-56-13 | A click on a photo opens a full-screen viewer (a dialog with focus trap). The photo uses all the space that the controls leave and is never cropped or enlarged beyond its own size. *Previous* and *Next* buttons, the left and right arrow keys and a horizontal swipe of at least 50 px move through the whole book in the order of R-56-04. At the first and last photo the button is disabled and nothing wraps around. “4 / 48” is shown and announced to screen readers with the photo's caption or label. Escape and *Close* return to the book with the last viewed photo scrolled into view, highlighted and focused. The next and previous files are loaded ahead, except with low data |
| R-56-14 | The viewer shows caption, place, time and uploader as today, below the photo, from 1024 px beside it. *Show on map*, for a photo with a point, closes the viewer, opens the map and flies to the highlighted marker |
| R-56-15 | Planners get *Edit caption* (*Add caption* when there is none), which shows the text field with *Save* and *Cancel*. While editing, arrow keys, swipes and *Previous* / *Next* do not change the photo, and Escape ends editing before it closes the viewer. A failed save keeps the field and the text |
| R-56-16 | *Delete photo* asks in the app's confirm dialog. After deleting, the viewer shows the next photo, at the end the previous one, and closes when none is left. The same happens when another member deletes the open photo. Other live changes (C-LIVE-14) keep the open photo, and its counter follows |

### Low data and docs
| ID | Requirement |
| --- | --- |
| R-56-17 | With low data on, no image file or signed URL is requested until asked for, now also for the cover, the *Not placed yet* row and the viewer. The cover shows no photo until that photo is loaded. Moving to a photo that is not loaded shows its placeholder with *Load photo*. *Load all (<size>)* stays on every day page |
| R-56-18 | `docs/DESIGN.md` gets a wireframe of the photobook for desktop and phone and one for the viewer, and the photobook paragraph of `docs/PROJECT_SCOPE.md` describes the new behavior (no core change) |

## Core changes
| Core ID | Change | From |
| --- | --- | --- |
| C-APP-25 | modify | R-56-07 |
| C-IMG-25 | modify | R-56-08, R-56-12 |
| C-IMG-26 | modify | R-56-01, R-56-02, R-56-03, R-56-04, R-56-16 |
| C-IMG-27 | modify | R-56-10, R-56-11 |
| C-IMG-28 | modify | R-56-17 |
| C-IMG-29 | add | R-56-13, R-56-14, R-56-15, R-56-16 |
| C-IMG-30 | add | R-56-05, R-56-06 |
| C-MAP-21 | modify | R-56-07, R-56-08, R-56-09 |

## Definition of Done
| ID | Type | Covers | Test |
| --- | --- | --- | --- |
| T-56-01 | unit | R-56-03, R-56-04 | `layoutPage` for 1 to 12 photos with mixed ratios (3:2, 2:3, 1:1, 3:1 panorama, 1:3), with and without captions, at 320, 559, 560 and 960 px: every photo appears once, ratios hold within 1 px, no row is wider than the page, both sides of a two-sided block are equally high, the large photo is the one of the rule and comes first, sides alternate, and a column outside 25–50 % puts a landscape photo above one row of the others or falls back to rows. No photos or width 0 → no blocks |
| T-56-02 | unit | R-56-01, R-56-02 | Cover: trip dates win over capture dates, no dates → no date line, singular and plural counts in en and de, a part that is 0 is left out, and each of the three cover photo rules. A caption is printed under its photo, and a photo without one has no caption element |
| T-56-03 | e2e | R-56-01, R-56-02, R-56-07 | At 1280 px the seeded photobook has one `h1` “Japan 2026”, day pages 13 Apr, 18 Apr and *No date*, the caption “Crossing from above” on the page, and the pages are more than 900 px wide. *Map* shows the map at 45 % of the width with the canvas filling it, a reload keeps it open, and a second click closes it. The map is the same instance before and after. At 768 px the map takes the lower half. Closed, Tab never reaches a map control. At 375 px the floating button still switches between book and map |
| T-56-04 | e2e | R-56-05, R-56-06 | A click on “18 Apr” brings that heading into view below the toolbar with focus on it, and the entry has `aria-current`. Scrolling back to the top moves `aria-current` to “13 Apr”. At 360 px the toolbar is one row of at most 56 px and the page does not scroll sideways. With reduced motion the jump is instant |
| T-56-05 | e2e | R-56-08, R-56-09, R-56-12 | As `aiko` with the map closed: “1 photo without a place” → *Show* → *Place on map* opens the map, Escape closes it again and the photo is still unplaced. The second time a map click places it, the map closes, the photo is highlighted in the book and the line is gone. With the map open, a marker click highlights its photo and closing the viewer moves the map centre to the photo. As `tom` there is no line, no *Add photos* and no drop overlay |
| T-56-06 | e2e | R-56-10, R-56-11 | Dragging files over the book shows the overlay, dragging text does not. Dropping three fixtures opens the review dialog with “2 with location · 1 without”. With delayed replies the dialog is closed during the upload, the button says “Uploading … of 3” and reopens it. At the end the toast says “3 photos added” and the photos are in the book. With one upload answered `500` the dialog is open at the end and lists that file as failed. With uploads paused the button is disabled and the text is shown |
| T-56-07 | e2e | R-56-04, R-56-13, R-56-14 | Open the first photo, go to the last with the right arrow: the counter runs from “1 / n” to “n / n” in page order, *Next* is disabled and another key press changes nothing. Escape focuses and highlights the last viewed photo in the book. A touch swipe at 375 px goes to the next photo, a swipe of 30 px does not. *Show on map* closes the viewer and opens the map at the marker |
| T-56-08 | unit | R-56-13, R-56-15, R-56-16 | Viewer component: while editing, arrow keys and swipes keep the photo, and Escape ends editing first. A failed save keeps the text. Deleting asks first; cancelling deletes nothing; after deleting a middle photo the next one shows, after the last the previous one, and after the only one the viewer closes. A list without the open photo (live delete) behaves the same, and one with a new photo before it changes only the counter. Neighbours are preloaded, with low data they are not |
| T-56-09 | e2e | R-56-17 | With low data on, opening the book, expanding *Not placed yet* and moving through the viewer after loading one photo request only that photo's file. The cover photo appears after *Load all* on its day page |
| T-56-10 | a11y | R-56-02, R-56-05, R-56-11, R-56-12, R-56-13 | axe on the book with the map closed and open, the open *Not placed yet* row, the review dialog, the viewer and the viewer while editing, in light and dark: no serious or critical issues |
| T-56-11 | e2e | R-56-02, R-56-09, R-56-10, R-56-13, R-56-15 | The photobook specs of step 47 (T-47-05, T-47-06, T-47-08 to T-47-12) pass, changed only where this step changes the way to a control (map opened first, *Edit caption*, review dialog). What they prove stays |
| T-56-12 | manual | R-56-01, R-56-02, R-56-03, R-56-18 | Checklist in `requirements/reports/56-report.md` with screenshots of a trip with at least 30 real photos of mixed formats over 4 days, at 1280, 768 and 390 px in light and dark: cover, a day page with and without the map, and the viewer. No block looks broken, captions belong visibly to their photo, and the wireframes in `docs/DESIGN.md` match |
