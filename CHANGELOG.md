# Changelog

## 1.1.3 — 2026-11-09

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
