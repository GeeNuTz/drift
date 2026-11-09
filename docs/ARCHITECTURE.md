# Architecture

`drift.js` is a single IIFE, `(function Volna(){ ... })()`, loaded as a Spicetify extension. There is
no build step and no bundler — what runs is what is in the file.

## Boot sequence

```
wait for Spicetify APIs  →  cleanupStorage  →  loadCachedRemote  →  onProChanged
  →  load persisted state (likes, bans, dislikes, stats, presets, affinity, histories)
  →  load AI-artist cache  →  initUI  →  player listeners  →  background timers
```

`initUI` injects the playbar button, registers the context-menu items and shortcuts, and installs the
stylesheet. A 1.5 s interval re-injects the button if Spotify re-renders the playbar.

## Modules

| Area | Key functions | Notes |
|---|---|---|
| Journal | `logEvent`, `safeJson` | Ring buffer of 400 lines, shown in Diagnostics |
| Storage | `lsGet`, `lsSet`, `cleanupStorage`, `storageUsage` | ~5 MB budget; old schemas are evicted |
| Settings | `loadSettings`, `saveSettings`, `gateSettings`, `sanitizeSettings`, `blockerOf` | Mutually exclusive combos are rejected |
| Localization | `L` | Removed in this base — all strings are English |
| Markup | `tagQueries`, `TAG_QUERIES`, `MOOD_WORDS`, `GENRE_WORDS`, `QUERY_TEMPLATES` | Maps a tag key to playlist search queries |
| Tag pools | `loadTagPool`, `makePool`, `expandTag`, `expandTagByTaste` | Playlist tracks + related-artist expansion, cached 3 days |
| GraphQL | `getDef`, `gql`, `trackFromGql` | Persisted queries registered lazily from known hashes |
| Artists | `artistOverviewTracks`, `relatedArtists`, `recommendByTrack` | Cached overviews, related graph, Spotify recommender |
| Profile | `buildProfile`, `ensureTaste`, `applyProfile`, `tasteOf` | Top artists/tracks, familiarity, taste map |
| Genres | `canonicalGenre`, `genreKey`, `scanGenres`, `artistGenres` | Genre tags folded to one vocabulary; scanned from top artists, cached daily |
| Candidates | `addCand`, `hardFilter`, `refreshPoolOnce`, `prunePool` | Weighted pool with source attribution |
| Wave | `startWave`, `stopWave`, `toggleWave`, `shakeWave` | Staged candidate fill, then queue feeding |
| Queue | `enqueue`, `feedQueue`, `spotifyQueueState`, `verifyQueue` | Uses internal `addToQueue` to avoid the toast |
| Source wave | `loadSource`, `startSourceWave` | Playlist or artist as the wave's taste/anchor base |
| Outcomes | `onSongChange`, `recordOutcome`, `applyLike`, `onLikeNow` | Likes, skips, quick skips, dislikes |
| UI | `buildPanel`, `injectButtons`, `openSettings`, `openDiagnostics` | Panel, chips, saved waves, report |
| Edition | `proActive` | `"dev"` open, `"pro"` key-gated, `"free"` public build |

## Data flow

```
Spotify history/likes ─┐
your skips/dislikes ───┼→ taste profile ─┐
related-artist graph ──┘                 ├→ candidate pool → weighted pick → Spotify queue
tag pools (playlists) ───────────────────┤
Spotify recommender ─────────────────────┤
Spotify mixes / radio ───────────────────┘
```

Each candidate carries `sources` (why it is here), `recency`, `taste` and flags. `hardFilter` rejects
banned, disliked, explicit, wrong-language and too-recent tracks; the selector then samples with
weights so the wave drifts instead of repeating a formula.

## Storage keys

All keys are prefixed `volna:` and versioned (`:v1`…`:v6`) so old data can be dropped safely.
The important ones: `settings`, `profile`, `artistLast`, `trackHist`, `playNo`, `tag:v5:<key>`,
`stats`, `presets`, `dislikes`, `lastPool`.

Tag pools are the bulk of the footprint: tracks are stored compactly as
`[id, name, "artistIds", artistName, explicit]`.

## Spotify API access

GraphQL persisted-query hashes are the fragile part of any extension: Spotify changes them and the
query stops resolving. `DEF_HASHES` holds the current values; `getDef` falls back to registering the
operation from a hash if Spotify's own definition is absent. If a query breaks, this table is the
first place to look, and Diagnostics shows which calls failed.

## Edition gate

`proActive()` is the single switch:

```js
if (EDITION === "dev") return true;
if (EDITION !== "pro" || !CONFIG_URL || !BUILD.key) return false;
```

This base ships `EDITION = "dev"` with an empty `CONFIG_URL`, so everything is open and nothing is
fetched. Setting `EDITION = "free"` gives the public build: no Pro rows, no source waves.

## Extension points

- **New filter** — add an entry to `GENRES`/`MOODS`/`ACTIVITIES`, a `TAG_QUERIES` key, and (for combos)
  a `MOOD_WORDS`/`GENRE_WORDS` entry.
- **New candidate source** — write a selector that calls `addCand(track, "source", parent, weight)` and
  push it into `refreshPoolOnce`.
- **New scoring rule** — adjust the weight passed to `addCand`, or extend `hardFilter`.
- **Different UI** — `buildPanel` is self-contained; the stylesheet is injected in `initUI`.

## Tests

`test/` runs in Node against a mock Spicetify/DOM:

| File | Checks |
|---|---|
| `gate.test.js` | edition is `dev`, `proActive()` true, no paywall endpoints |
| `markup.test.js` | every selectable tag key yields search queries |
| `smoke.test.js` | the whole file loads and initializes without throwing |
| `click.test.js` | the Drift button builds the settings panel with every section |
| `source.test.js` | `startSourceWave` loads a playlist's tracks, taste and name |

## Known gaps

- The monthly recap (Wrapped-style story) is not part of this build.
- Language detection is heuristic: Cyrillic in track/artist names plus artist top-track sampling.
