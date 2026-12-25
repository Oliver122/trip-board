# Step 57 — Big pictures on the map

**Goal:** a *Big pictures* mode of the photobook shows the trip's photos as large pictures at their places on a map that fills the page, with photos of the same place as one stack, so the whole trip can be seen zoomed out.
**Depends on:** 47, 56, 73, 74
**Result:** open *Japan 2026* → *Photobook* → *Big pictures*: the map fills the page below the toolbar and shows every placed photo as a picture up to 220 px wide, uncropped and without overlaps. Photos close together are one stack with their number on it. Zooming in splits the stack, and a click on it opens its photos full-screen, “1 / 3”.
**Core:** C-APP-25, C-APP-44, C-IMG-28, C-IMG-29, C-IMG-30, C-IMG-35, C-MAP-03, C-MAP-21, C-MAP-23, C-OPS-17
**Status:** integrated 2026-12-25

## Scope
- In: a third view of `/trips/:id/photos` next to the book and the book with map; picture cards and stacks on the shared map; fitting the map to all photos; opening a photo or a stack in the viewer; low-data behavior of the mode.
- Out: any change to the API, the database or the upload pipeline; the round markers of the book's own map (C-MAP-21); moving or placing photos in this mode (the book's map, steps 47 and 56); dropping files on the map (the book, step 56); big pictures on the board or the schedule; a size setting, filtering by day, or an automatic slideshow (later steps); smaller image renditions (later step).

## Current behavior
Checked on 2026-12-25 by reading the code of `dev` at `68c5912`, after steps 56, 60, 61, 62, 67, 73, 74, 77 and 83. The step was planned on 2026-12-16, before step 56 was finished; the goal and the decisions below are unchanged.

| Topic | Today |
| --- | --- |
| Markers | A photo on the map is a 40 px round, cropped thumbnail (`PhotoLayer.tsx`, C-MAP-21). What is in the picture cannot be recognised |
| Photos at one place | Up to 30 close photos lie on top of each other and only the top one can be seen or clicked. From 31 on they become a bubble with a number and no picture (`clusterMinPoints`) |
| Map size | The photobook's map is closed at first. `?view=map` opens it on the right 45 % from 1024 px, on the lower half from 640 px and instead of the book below 640 px |
| Zooming out | The map cannot leave the trip region plus 50 % (C-MAP-03), so a photo taken outside it, e.g. at the home airport, cannot be reached |
| Remembered view | The photobook shares the board's remembered view (URL hash and session storage), so a view zoomed out to all photos would become the board's view |
| Viewer | One viewer for the photobook and the spot gallery (C-IMG-29, C-IMG-33). It goes through any list of photos it is given |
| Page files | The photobook page and the map load on demand, and error boundaries stand around the page and the map (C-APP-44, C-APP-45) |

## Decisions
| Topic | Decision |
| --- | --- |
| Where it lives | `?view=pictures`, beside `?view=map`. A link or a reload opens the mode |
| What is one place | What would overlap on the screen. Photos of one spot are always a stack when zoomed out, and zooming in separates them as soon as there is room. Pictures are never pushed away from their place, so the map stays true |
| Size | The same on the screen at every zoom, which is what makes the photos readable when zoomed out |
| Click on a stack | Opens its photos in the viewer instead of zooming in: this also works for photos at exactly the same point, which no zoom can separate |
| Only for looking | Pictures cannot be dragged. A large picture is easily grabbed by accident while moving the map |

## Requirements

### The mode
| ID | Requirement |
| --- | --- |
| R-57-01 | The photobook toolbar has a button *Big pictures* / *Große Bilder* (`aria-pressed`) for every role and at every width, an icon with an accessible name below 640 px. It sets `?view=pictures` without a new history entry, and a second click returns to the view the mode was opened from (book, or book with map), after a reload to the book. An unknown `?view` value shows the book |
| R-57-02 | In the mode the map fills the whole area below the toolbar. The toolbar stays in one row of at most 56 px, without the day bar. The book stays mounted but is hidden, not reachable with Tab, and keeps its scroll position. The map is the same instance as before (C-MAP-16). *Map* switches to `?view=map`, and below 640 px the floating button says *Book* / *Buch* and leads to the book. *Add photos* works, and new photos with a place appear without a reload |
| R-57-03 | Spot pins, round photo markers and their clusters are not drawn in the mode. They are back when it ends |

### Pictures and stacks
| ID | Requirement |
| --- | --- |
| R-57-04 | Each placed photo is a card centred on its point: the whole photo in its own aspect ratio with a 4 px white border and a shadow. Its longer side without the border is `S` = 220 px when the map is at least 1024 px wide, 170 px from 640 px, else 120 px. The size does not change with the zoom |
| R-57-05 | A pure function `stackPhotos(photos, zoom, size)` decides what is one stack. It takes the photos in book order (R-56-04). A photo joins the nearest stack whose anchor is less than `S + 24` px away both horizontally and vertically at that zoom, otherwise it starts a new one anchored at its own point. So every photo is in exactly one stack, and no two cards or stacks overlap. The zoom is rounded down to half steps, and panning never changes the stacks. In the mode the map cannot be rotated or tilted, because turned pictures would overlap |
| R-57-06 | A stack of two or more shows its first photo in book order on top, the edges of the next one or two behind it, turned by 4° and −4°, and a badge with the number of photos (“7”). With its badge and turned edges it stays inside a square of `S + 24` px. Stacks are formed again when the zoom crosses a half step, without animation with `prefers-reduced-motion` |
| R-57-07 | Cards and stacks are buttons in book order. A card is labelled “Photo <time>, <place>” as in C-MAP-21, a stack “7 photos, <place of the first one>” with plurals in en and de. One with keyboard focus has the focus ring and lies above the others. They cannot be dragged |
| R-57-08 | Only cards and stacks that touch the visible map are in the DOM, and of a stack at most three photos are loaded |

### Seeing everything
| ID | Requirement |
| --- | --- |
| R-57-09 | When the mode opens, the map fits all placed photos so that every card and stack is completely visible, at most at zoom 15, without animation with `prefers-reduced-motion`. A button *Show all photos* / *Alle Fotos zeigen* on the map does the same at any time. Later uploads, live changes, a resize and closing the viewer do not move the map |
| R-57-10 | In the mode panning and zooming out are not limited to the trip region, so photos outside it are shown too. The views of the mode are not remembered: the URL hash and the stored board view stay as they were (C-MAP-15). The limit of C-MAP-03 applies again when the mode ends, also when it ends by switching to the board or the schedule, which open at their usual view |
| R-57-11 | When photos have no place, a line on the map says “3 photos without a place are not shown” / “3 Fotos ohne Ort werden nicht angezeigt” with plurals. With no placed photo at all the map shows the trip region and an empty state “No photos on the map yet” / “Noch keine Fotos auf der Karte” with a button *Back to the book* / *Zurück zum Buch*. While the photos load or cannot be loaded, the map area says so with the texts of the photobook and *Try again* |

### Opening and low data
| ID | Requirement |
| --- | --- |
| R-57-12 | A click, Enter or Space on a card opens the viewer of C-IMG-29 at that photo, going through the whole book. On a stack it opens the viewer at the stack's first photo, going only through the stack's photos in book order (“1 / 7”). Deleting or a live change follows R-56-16 within that list. Closing the viewer returns to the mode with the map unmoved and focus on the card or stack that holds the last viewed photo, or on *Big pictures* when it is not on the map. *Show on map* in the viewer goes to `?view=map` and flies to the photo, as from the book |
| R-57-13 | With low data on, cards and stacks show the placeholder of C-IMG-20 in the photo's aspect ratio, with its size also at the end of their accessible name, and no image file or signed URL is requested. A button *Load all (<size>)* on the map lifts this for all placed photos and then disappears; a file is still requested only when its photo is drawn (R-57-08), and the size is the total of the photos not loaded yet. The question before loading the map (C-MAP-18) comes first |
| R-57-14 | `docs/DESIGN.md` §3.13 gets a wireframe of the mode for desktop and phone, and the photobook paragraph of `docs/PROJECT_SCOPE.md` describes it (no core change) |

### Loading the mode
| ID | Requirement |
| --- | --- |
| R-57-15 | The pictures, the stacks and the controls on the map are a file of their own that is loaded when the mode opens, never with the first page load, and `pnpm check:bundle` fails when it is not. When that file cannot be loaded or the pictures fail to render, the map area says “The big pictures could not be loaded.” / “Die großen Bilder konnten nicht geladen werden.” with *Try again* (C-APP-44), and the toolbar, the map and the book keep working |

## Core changes
The viewer's and the toolbar's behavior in this mode is one new rule, C-IMG-35. C-IMG-29 and C-IMG-30 only point to it where their text would no longer be true. The numbers C-IMG-31 and C-MAP-22 of the first plan were taken by steps 67 and 61.

| Core ID | Change | From |
| --- | --- | --- |
| C-APP-25 | modify | R-57-01, R-57-02 |
| C-APP-44 | modify | R-57-15 |
| C-IMG-28 | modify | R-57-13 |
| C-IMG-29 | modify | R-57-12 |
| C-IMG-30 | modify | R-57-01, R-57-02 |
| C-IMG-35 | add | R-57-01, R-57-02, R-57-11, R-57-12 |
| C-MAP-03 | modify | R-57-09, R-57-10 |
| C-MAP-21 | modify | R-57-03 |
| C-MAP-23 | add | R-57-04, R-57-05, R-57-06, R-57-07, R-57-08, R-57-09 |
| C-OPS-17 | modify | R-57-15 |

## Definition of Done
The e2e tests answer `GET /trips/:id/photos` with a fixture of 12 photos: 5 at one point, 3 within 100 m of each other, 3 in other cities and 1 outside the trip region, plus 2 without a place.

| ID | Type | Covers | Test |
| --- | --- | --- | --- |
| T-57-01 | unit | R-57-05 | `stackPhotos` for zoom 0 to 18 in half steps and sizes 120, 170 and 220, with 200 photos from a fixed random seed: every photo is in exactly one stack, anchors are at least `S + 24` px apart on one axis, photos in a stack and stacks are in book order, and the same input gives the same result. Photos at the same point are one stack at every zoom. Two photos 100 m apart are one stack at zoom 5 and two at zoom 18. Zoom 7.4 gives the result of 7.0, 7.5 does not have to. No photos → no stacks |
| T-57-02 | unit | R-57-04, R-57-06, R-57-07, R-57-08 | The picture layer: a 3:2, a 2:3 and a 3:1 photo keep their ratio with the longer side `S` at map widths 1024, 640 and 639 px. A stack of 2 has one photo behind, a stack of 7 two and the badge “7”, with three image elements. Labels in en and de, singular and plural. Cards outside the visible map are not rendered, and no marker is draggable |
| T-57-03 | e2e | R-57-01, R-57-02, R-57-03 | At 1280 px as `tom`: *Big pictures* sets `?view=pictures`, the map canvas fills the area below the toolbar, no spot pin, round marker or day bar is there, and Tab never reaches the book. A reload keeps the mode. Opened from `?view=map`, a second click returns there with pins and round markers. The map is the same instance throughout. At 375 px the toolbar is one row of at most 56 px, the page does not scroll sideways, and the floating *Book* button leads to the book |
| T-57-04 | e2e | R-57-04, R-57-05, R-57-06, R-57-09, R-57-10 | At 1280, 768 and 375 px after opening: the numbers on the stacks plus the single cards add up to 12, the boxes of all cards and stacks lie completely inside the map and none overlap, and the photo outside the region is among them. Zooming in on the 3 close photos splits their stack into cards, the 5 at one point stay a stack. *Show all photos* brings the first view back. After switching to the board, its pan limit and view are as before |
| T-57-05 | e2e | R-57-07, R-57-12 | Enter on the stack of 5 opens the viewer with “1 / 5”, the right arrow ends at “5 / 5”, and Escape returns to the mode with focus on the stack and an unchanged map centre and zoom. A click on a single card opens the viewer with the count of the whole book. *Show on map* leads to `?view=map` |
| T-57-06 | unit | R-57-12 | Viewer on a stack of 3: deleting the middle photo shows the next one and “2 / 2”, deleting the last one left closes the viewer and focuses *Big pictures*. A photo added elsewhere in the book does not change the counter |
| T-57-07 | e2e | R-57-02, R-57-09 | In a trip of its own with two new users, because the upload limit of the seeded ones is shared: in the mode *Add photos* with one GPS fixture adds its picture, or raises a stack's number, without a reload and without moving the map. The same holds for a photo uploaded by the other member in a second context |
| T-57-08 | e2e | R-57-11 | The fixture shows “2 photos without a place are not shown”. With only unplaced photos the empty state is shown and *Back to the book* leads to the book. With every photo placed there is no line |
| T-57-09 | e2e | R-57-13 | With low data on, opening `?view=pictures` first asks about the map. After *Load map* the placeholders are shown with no request for `/images/*/file`. *Load all* requests only the files of the photos that are drawn and the button is gone |
| T-57-10 | a11y | R-57-01, R-57-06, R-57-07, R-57-11 | axe on the mode with cards and stacks, on its empty state and in low data, in light and dark: no serious or critical issues |
| T-57-11 | manual | R-57-04, R-57-06, R-57-09, R-57-14 | Checklist in `requirements/reports/57-report.md` with screenshots of a trip with at least 30 real photos at 1280, 768 and 390 px in light and dark, zoomed out to all photos and zoomed in on a stack: the pictures are recognisable, a stack looks like one, panning and zooming stay smooth, and the wireframes in `docs/DESIGN.md` match |
| T-57-12 | unit | R-57-15 | When the pictures fail to render, the map area shows the message with *Try again*, which shows them once they work. `check:bundle` names the file of the big pictures when it is missing from the build or part of the first load |
