# Changelog

## [1.4.1] - 2026-12-10

### 🐛 Bug Fixes & Corrections
- **The sectioned dialog is gone.** The single scrolling panel is back — one column, everything visible by
  scrolling, as it was before 1.4.0.

### 🚀 Upgrades & New Features
- **New skin on the old layout:** sticky header with the edition and version plus a close button, the Listening Stats
  palette (near-black panel, mint accent, muted labels), section labels as small uppercase dividers, roomier rows,
  chip and link colours brought in line, and checkboxes drawn as switches.

### 🔌 Addons & Extensions
- Nothing new.

### 🛠️ Maintenance & Refactoring
- Every handler, chip and preset is byte-for-byte the previous behaviour; only classes and the wrapper changed.
- Panel widened from 340 px to 408 px and capped at 82 vh, with the body scrolling under the sticky header.

### 🤝 Credits & Acknowledgments
- **Listening Stats (Xndr2)** — the palette and the switch styling this follows.

## [1.4.0] - 2026-12-10

### 🚀 Upgrades & New Features
- **Settings rebuilt as a sectioned dialog.** A title bar with a close button, a section list on the left
  (Wave, Filters, Genres, Saved waves, Actions) and one page on the right, so no single scroll holds every control.

### 🐛 Bug Fixes & Corrections
- The panel no longer opens taller than the window: it caps at 86 vh and scrolls inside the page area.

### 🔌 Addons & Extensions
- Nothing new.

### 🛠️ Maintenance & Refactoring
- Every existing control was moved, not rewritten: the same handlers, chips and preset block now live in pages.

### 🤝 Credits & Acknowledgments
- **Listening Stats (Xndr2)** — the section-list-plus-page layout is modelled on its Settings dialog.

## [1.3.0] - 2026-12-10

### 🚀 Upgrades & New Features
- **The update dialog now follows the Listening Stats pattern.** Release notes are rendered from the changelog with
  their headings and bullets, the terminal command sits in a copyable block, "Open the release on GitHub" is a link
  at the bottom, and *Later* snoozes the prompt for three days.
- Esc, the ✕ button, and a click outside the dialog all dismiss it.

### 🐛 Bug Fixes & Corrections
- Release-note extraction used a hand-built regular expression that never matched a bracketed heading; it now scans
  the changelog for the heading containing the version.

### 🔌 Addons & Extensions
- Nothing new.

### 🛠️ Maintenance & Refactoring
- The Command/Copy helper uses `Spicetify.Platform.ClipboardAPI` when present, with the clipboard API as fallback.

### 🤝 Credits & Acknowledgments
- **Listening Stats (Xndr2)** — the dialog structure, the command-with-Copy block and the snooze behaviour are taken
  from its updater, which is the pattern this project now follows.

## [1.2.1] - 2026-12-10

### 🐛 Bug Fixes & Corrections
- **The update check no longer runs outside a browser.** It now returns immediately when `document.body` does not
  exist, which is the case in the test harness — the genre test that asserts "no network call when Spotify already
  knows the genre" was failing in CI because of one stray fetch.

### 🚀 Upgrades & New Features
- None in this release.

### 🔌 Addons & Extensions
- Nothing new.

### 🛠️ Maintenance & Refactoring
- Guard added in one place per file, before any scheduling.

### 🤝 Credits & Acknowledgments
- **GitHub Actions** — caught it on the first run after 1.2.0 / 1.4.0 shipped.

## [1.2.0] - 2026-12-10

### 🚀 Upgrades & New Features
- **Update card.** Drift checks its repository for a newer build on start and every six hours. When one exists it
  shows the version, the changelog highlights and three choices: **Update now**, **Later**, or the release page.
- **Two ways to land an update.** The daily updater writes the new file to disk (applied on the next Spotify
  start), and *Update now* hot-swaps the running instance.

### 🐛 Bug Fixes & Corrections
- None in this release.

### 🔌 Addons & Extensions
- Nothing new.

### 🛠️ Maintenance & Refactoring
- The old one-line notification is replaced by the card above.
- Repository is public, so the client can read its own version and changelog without a token.

### 🤝 Credits & Acknowledgments
- **Spicetify** — the extension API and `showNotification` used by the card.
- **KDE / Spotify UI conventions** — the dark card follows the same modal pattern the Listening Stats extension uses.

## [1.1.10] - 2026-11-29

### Changed
- **Panel screenshot refreshed.** It now shows the current sidebar: saved waves (including playlist
  waves), the Your Genres row with Rescan, and the mood/genre chips as they render today.
- No code change.

## [1.1.9] - 2026-11-09

### Fixed
- **A drum & bass wave was playing house.** The relax ladder dropped the tag constraint at tier 5, so
  when the genre pool thinned out the wave fell back to "anything". A chosen genre is now never relaxed
  away: mood may loosen, the genre may not.
- If the genre pool comes back empty, Drift says so once — `No tracks found for genre “…” — check the
  spelling or pick another` — instead of silently playing unrelated tracks.

### Notes
- Starving a genre means fewer candidates by design. If a wave gets quiet, the message names the cause.

## [1.1.8] - 2026-11-09

### Fixed
- **Genre scan found nothing on this client.** Spotify's artist object and the GraphQL overview both
  returned empty, so the row stayed bare. A third source now fills the gap: stats.fm's public artist
  search, which needs no account.
- Scans run in batches of five instead of forty parallel requests.
- The failure toast now says why: `No genre tags for 40 artists (Spotify 0 err, GraphQL 12 err,
  stats.fm 0 err)`.

### Privacy
- One new outbound destination, used only as a fallback during a scan: `api.stats.fm`, queried with an
  artist name and returning public genre data. Documented in the README privacy table.

## [1.1.7] - 2026-11-09

### Changed
- **One genre input instead of two.** The free-text field under GENRE is gone; `Your genres` is the only
  place to add a genre by hand. The eight presets stay as they are.
- **Selecting a scanned genre pins it** into `volna:myGenres:v1`, so a later rescan cannot drop it.

### Notes
- Multiple genres per wave is on the roadmap, not in the build: it needs a multi-select and a merged
  query model, and a decision on mixed vs sequential playback.

## [1.1.6] - 2026-11-09

### Added
- **Your genres is always on screen.** The row renders even with nothing scanned: chips for discovered
  genres, plus a `＋ Add genre` chip that takes a name and stores it.
- **Manual genres** persist in `volna:myGenres:v1`, survive rescans, and carry a ✕ to remove them.
- Adding a genre is the same slot as the built-in filter — one active genre, searched with the same
  `{g}` templates.

### Changed
- Scan and manual lists merge into one row; duplicates are folded by the same `canonicalGenre` table.
- Empty scan no longer means an empty row — it means "add one by hand".

## [1.1.5] - 2026-11-09

### Fixed
- **Scan my genres did nothing.** `scanGenres` returned immediately when the profile had no top artists
  yet, so a fresh install (or a stale profile) produced silence. It now builds the profile first.
- The scan reports its outcome: a notification with the number of genres found, or a clear message when
  Spotify returns no genre tags, plus `artists / withGenres / apiErr / gqlErr` in Diagnostics.
- `Your genres` used to render "YOUR GENRESScan my genres" glued together; it now has a proper section
  header with the action right-aligned.

### Changed
- Genre fetch tries the platform artist object first and falls back to the GraphQL overview per artist,
  counting failures instead of swallowing them.

## [1.1.4] - 2026-11-09

### Added
- **Your genres** — Drift scans the artists you actually play, reads their Spotify genres, and offers
  the result as chips above the fixed genre row. Clicking one fills the genre filter.
- **Genre folding** — `uk garage`, `ukg`, `garage revival`, `bassline` collapse into one name before
  they reach the UI; the same table maps labels back to the eight built-in filter keys.
- **Rescan** — rebuild the list on demand; otherwise it refreshes at most once a day.
- Discovery is weighted by your taste map, so a genre carried by artists you play constantly outranks
  one that appears once.

### Changed
- Genre scan runs once at startup and on panel open when the profile has artists, never on every
  rebuild (that would flicker the panel).
- Genres are cached in `volna:genres:v1`; no new network destination — Spotify's artist API and
  GraphQL only.

## [1.1.3] - 2026-11-09

First English-only base. Behaviour matches the 1.1.3 build; everything user-facing is English.

### Added
- `loadSource` — waves started from a playlist or an artist. Reads the playlist (500 tracks, 100 as a
  fallback) or an artist's top tracks plus eight related artists, then derives taste and anchors from
  them. This block was a stub returning an empty list in the previous build, so the context-menu
  entries existed but always failed with "couldn't read the tracks".
- `onLikeNow` — instant reaction to a like: two similar tracks are queued after the current one
  without interrupting playback.

### Changed
- Localization collapsed to English; the `L(ru, en)` helper and the `UI_RU` branch are gone.
- Tag markup rebuilt in English: 18 base tags plus mood × genre combinations.
- Russian and Ukrainian label matching dropped from the playbar heuristics (English UI labels only).
- Storage and diagnostics keys renamed to English.

### Fixed
- `presetsBlock` referenced a removed `pro` binding, which threw on every panel open and left the
  settings panel invisible — the playbar button appeared to do nothing.

### Docs
- README rewritten with install, usage, source/filter tables, privacy and development notes.
- `docs/ARCHITECTURE.md` added: module map, data flow, storage schema, extension points.
- Panel screenshot added.

## 1.1.0 and earlier

Pre-English builds. Features: wave engine, taste profile, tag filters, saved waves, diagnostics.
