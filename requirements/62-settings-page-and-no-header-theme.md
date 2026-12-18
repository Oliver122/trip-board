# Step 62 — A tidy settings page, and no theme switch in the header

**Goal:** *Account & settings* reads as one organised page of titled cards with the same row layout everywhere, and the theme is chosen only there, so the header, the avatar menu, the phone's *More* sheet and the admin header lose their Light / Dark / System controls.
**Depends on:** 42, 60
**Result:** at 1280 px the header of `/trips` and of `/admin` shows no Light / Dark / System buttons, and the avatar menu has no *Theme* group at any width; the phone's *More* sheet has no *Theme* row. `/account` shows a profile card (avatar, name, `@username`, *Log out*) and then the cards *Appearance* (language, theme), *Map and data* (low data, list follows map), *Discord notifications*, *Storage* and, from 640 px, *Google Maps*. Each card has a title with an icon and one line saying what it is for, and every setting in it is one row: label and hint on the left, control on the right, a divider between rows. From 1024 px a list of links on the left jumps to each card. Switching to *Dark* on that page still turns the whole app dark at once and after a reload.
**Core:** C-APP-03, C-APP-05, C-APP-06, C-APP-35, C-APP-40, C-APP-43
**Status:** integrated 2026-12-18

## Scope
- In: removing the theme controls from the trip header (from 1024 px), the avatar menu (below 1024 px), the phone *More* sheet and the admin header; the layout of `/account` (profile card, grouped setting cards, one shared row part, the section links); the theme helper the e2e and a11y specs use instead of the header buttons; `docs/DESIGN.md`.
- Out: what each setting does (theme C-APP-06, language C-APP-09, low data C-APP-37, list follows map C-LIST-12, quota requests step 16, Google Maps step 33, Discord notifications step 60), the *Low data* badge and the low data item in the avatar menu (stay, C-APP-37), trip settings (`/trips/:id/settings`, step 32), the admin *Settings* page (step 16), a server-side theme preference.

## Current behavior
| Topic | Today |
| --- | --- |
| Theme controls | Four places besides the account page: the `ThemeSwitch` segmented control in the trip header from 1024 px and in the admin header at every width, a *Theme* group with Light, Dark, System in the avatar menu below 1024 px, and a *Theme* `SettingRow` in the phone *More* sheet (C-APP-03, C-APP-05, C-APP-06, C-APP-35) |
| Account page | `apps/web/src/pages/AccountPage.tsx` is one column: the heading, “Signed in as …”, a *Storage* section, then the low data section (its own `h2` at `text-lg`, a radio pill group), then a *Settings* section with language and theme (`SettingControlRow`) and the *List follows map* switch, then *Google Maps*. Headings differ in size, there are no cards, dividers or hints for language and theme, and nothing groups related settings. Step 60 adds a *Discord notifications* section to the same page |
| Tests | `e2e/a11y.spec.ts`, `e2e/a11y-photos.spec.ts` and `e2e/schedule-days.spec.ts` switch the theme by clicking the header's *Dark* / *Light* button; `e2e/page-header.spec.ts` (T-42-07) checks the avatar menu's *Dark* item and the header switch at 1280 px |

## Decisions
| Topic | Decision |
| --- | --- |
| Where the theme lives | Only on `/account`. The header was crowded at 1024 px and a theme is set once, not every visit. The *Low data* badge and menu item stay, because low data is something people switch on the move |
| Phone *More* sheet | Loses *Theme* too, so there is one place on every screen size; the sheet keeps Settings, Members, News and *Low data*, and the avatar menu's *Account & settings* is one tap away |
| Card order | Profile, *Appearance*, *Map and data*, *Discord notifications*, *Storage*, *Google Maps*: what people change most first, account limits and the desktop-only bookmarklet last |
| Low data control | A segmented control (Auto, On, Off) like theme and language, with the explanation as the row's hint, instead of a separate radio pill section |
| Log out | Also on the profile card, so the page is complete on its own; the avatar menu item stays |
| Section links | A `nav` from 1024 px only; below that the cards stack and the page is short enough to scroll |

## Requirements
| ID | Requirement |
| --- | --- |
| R-62-01 | The trip header and the admin header render no `ThemeSwitch` and no Light / Dark / System control at any width; the avatar menu has no *Theme* group (`menu-theme-*` items) at any width; the phone *More* sheet has no *Theme* row (`theme-row`). The header keeps everything else of C-APP-03 and C-APP-35, and at 1024 px and 1280 px the trip header still fits one row without wrapping |
| R-62-02 | `/account` is the only place the theme is chosen. Choosing Light, Dark or System there applies the `dark` class on `<html>` at once, writes `localStorage.theme`, survives a reload and keeps following `prefers-color-scheme` live for System (C-APP-06 unchanged apart from where it is set). A stored theme from before this step is applied as before |
| R-62-03 | `/account` has, in this order: an `h1` *Account & settings* / *Konto & Einstellungen*; a profile card with the avatar (initials under low data, C-APP-37), the display name, `@username` and a *Log out* button that behaves like the avatar menu's (C-APP-05); and the cards *Appearance* / *Darstellung* (language, theme), *Map and data* / *Karte & Daten* (low data, list follows map), *Discord notifications* (step 60's section, unchanged in content), *Storage* / *Speicher* (meter, quota line, request status and *Request more storage*) and, from 640 px, *Google Maps* (step 33's section). Each card is a `section` labelled by its `h2`, with a 10 px radius, the card background and border, an 18 px lucide icon before the title, and one muted line under the title saying what the card is for, in `en` and `de` |
| R-62-04 | Every setting on the page uses one row part, `SettingsRow` in `components/ui/settings-card.tsx` (with `SettingsCard`): a label, an optional one-line muted hint below it and the control on the right, at least 56 px high, rows separated by a 1 px border line inside the card. Below 640 px the control wraps under the label and is left-aligned, with no sideways scroll at 360 px in `de`. Language, theme and low data are segmented controls (`inline-flex`, `aria-pressed` buttons of at least 44 × 44 px, as C-APP-40); *List follows map* is the `Switch`; low data's hint is the existing explanation, and language and theme get one hint each. `SettingControlRow` and the account page's `DataSaverSetting` are removed; the *Low data* badge still opens the low data row (the `dataSaverAnchor` id moves to it) |
| R-62-05 | From 1024 px a `nav` *Settings sections* / *Einstellungsbereiche* to the left of the cards lists one link per card shown (Profile, Appearance, Map and data, Discord notifications, Storage, Google Maps), each jumping to its card's `id` and moving focus to its heading; it stays visible while the page scrolls (`position: sticky`). Below 1024 px there is no such nav. The page's content column is at most 720 px wide |
| R-62-06 | The page has states for the parts that load: while the quota loads, the *Storage* card shows a skeleton of its meter and line instead of “Loading storage”; when it fails, the card shows the error notice with a *Try again* button that loads it again; the other cards render at once and are never blocked by the quota request |
| R-62-07 | The e2e and a11y specs set the theme through one helper, `setTheme(page, 'light' \| 'dark')` in `e2e/helpers`, which writes `localStorage.theme` and reloads (or uses the account page), never a header button; no spec under `e2e/` clicks a header or menu theme control |
| R-62-08 | `docs/DESIGN.md` describes the account page's cards and their order, says the theme is set only on the account page, drops the theme from the phone *More* sheet line, and lists `SettingsCard` / `SettingsRow` in the Components table in place of `SettingControlRow` |

## Core changes
| Core ID | Change | From |
| --- | --- | --- |
| C-APP-03 | modify | R-62-01 |
| C-APP-05 | modify | R-62-01 |
| C-APP-06 | modify | R-62-01, R-62-02 |
| C-APP-35 | modify | R-62-01 |
| C-APP-40 | modify | R-62-04 |
| C-APP-43 | add | R-62-03, R-62-04, R-62-05, R-62-06, R-62-08 |

R-62-07 is test hygiene (no core change).

## Definition of Done
| ID | Type | Covers | Test |
| --- | --- | --- | --- |
| T-62-01 | e2e | R-62-01 | At 1280 px and 1024 px on `/trips` and on a trip board, and at 1280 px on `/admin`: the banner holds no group *Theme* and no button *Light*, *Dark* or *System*, and the trip header is one row (its height ≤ 56 px). At 390 px and 1024 px the avatar menu has no item *Light*, *Dark* or *System* and no *Theme* label; at 390 px the *More* sheet has no *Theme* row. *Account & settings*, *Low data*, *Admin* and *Log out* are still in the menu. Replaces both T-42-07 theme tests in `e2e/page-header.spec.ts` |
| T-62-02 | e2e | R-62-02 | On `/account` choose *Dark*: `<html>` has class `dark` without a reload and `localStorage.theme` is `dark`; go to a trip board and reload: still dark. Choose *System* with `colorScheme: 'dark'` emulated, then switch the emulation to light: the class goes away without a reload. A page opened with `localStorage.theme = 'dark'` set before load starts dark |
| T-62-03 | unit | R-62-03, R-62-06 | `AccountPage` with a stubbed session and quota: the `h2`s appear in the order Appearance, Map and data, Discord notifications, Storage, Google Maps (no Google Maps under the phone media query); each card is a `section` named by its heading and has its description line; the profile card shows name, `@username` and *Log out*, which calls logout. With the quota request pending the Storage card shows the skeleton and the other cards are already rendered; with it rejected, *Try again* loads it again and then shows the meter |
| T-62-04 | unit | R-62-04 | `SettingsRow` renders label, hint and control; the account page has no `SettingControlRow` or radio-pill low data group; low data, language and theme are groups of `aria-pressed` buttons and pressing *On* sets `dataSaver` to `on`; *List follows map* is a `role="switch"`. A grep check (in the same test file) finds no import of `SettingControlRow` or `DataSaverSetting` under `apps/web/src` |
| T-62-05 | e2e | R-62-04, R-62-05 | At 1280 px: the section nav lists the six cards; clicking *Storage* scrolls its card into view and focuses its heading; after scrolling to the bottom the nav is still in the viewport; every setting row is ≥ 56 px high and every segmented button ≥ 44 × 44 px; the content column is ≤ 720 px wide. Clicking the header's *Low data* badge (low data on) lands on the low data row. At 360 px in `de`: no nav, no horizontal scroll (`scrollWidth ≤ clientWidth`), and each control sits below its label |
| T-62-06 | a11y | R-62-03, R-62-04, R-62-05 | axe on `/account` at 1280 px and 390 px, in light and dark, with the quota loaded and with the quota error: no serious or critical issue; the theme set through the R-62-07 helper |
| T-62-07 | unit | R-62-07, R-62-08 | A script test reads every file under `e2e/` and fails if one clicks or checks a role or test id named *Light*, *Dark*, *System*, `menu-theme-` or `theme-row` outside `e2e/settings-page.spec.ts`; and it checks that `docs/DESIGN.md` names `SettingsCard` and `SettingsRow`, no longer names `SettingControlRow`, and has no “theme” in the *More* sheet line |
| T-62-08 | manual | R-62-03, R-62-04 | Screenshots of `/account` at 1280 px and 390 px in light and dark, `en` and `de`, before and after, attached to the report: cards line up, titles and hints are consistent, no row looks different from the others |
