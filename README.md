# 📦 Drift

> An endless personal wave for Spotify. It learns from what you like and what you skip, keeps a long
> no-repeat memory, and can start from a playlist or an artist.

![Drift panel open in Spotify](docs/screenshots/panel.jpg)

A single-file [Spicetify](https://spicetify.app) extension. No account, no server, no analytics, no
build step.

## 🚀 Key Features

- **Learns your taste.** Liked tracks, replays, skips, quick skips and dislikes feed a profile: top
  artists and tracks, which artists you know, and a taste neighborhood of related artists.
- **Never loops.** A track stays out of the wave for the next 2000 plays; an artist is benched for 250
  plays. Skipping within the first seconds benches a track for a week.
- **Follows your mood.** Genre and language are hard constraints; mood and activity bias the choice
  rather than dictating it.
- **Knows your genres.** Scans the artists you actually play, folds `uk garage` / `ukg` / `garage revival`
  into one name, and offers them as chips — no more guessing the string Spotify's search wants.
- **Starts anywhere.** Right-click a playlist or an artist → *Start Drift*.
- **Reacts to a like.** Liking the current track queues two similar tracks right after it, without
  interrupting playback.
- **Remembers setups.** Save the current mix — filters, character, source — and recall it later.

## 🖼️ Screenshots

| Panel |
| :--- |
| <img src="docs/screenshots/panel.jpg" width="420" alt="Drift panel open in Spotify"> |

The panel is the whole interface: saved waves, the Your Genres row, the mood and genre chips, and the
controls for the current wave.

## 🛠️ Architecture & Tech Stack

| Component | Technology | Purpose |
| :--- | :--- | :--- |
| Extension runtime | Spicetify 2.x on Spotify desktop | loads `drift.js`, adds the playbar button, context-menu entries and shortcuts |
| Wave engine | single-file JavaScript IIFE (`drift.js`) | taste profile, candidate pool, weighted sampling, queue top-up |
| Storage | `Spicetify.LocalStorage` | profile, settings, saved waves, play memory and caches |
| Data sources | Spotify GraphQL, playlist and artist APIs; stats.fm | candidates, artist data, playlist search, genre fallback |
| Diagnostics | in-app panel | build, settings, profile size, tag pools, candidate counts, queue state, event journal |
| Tooling | Node.js ≥ 18 | tests and the publish gate |

## ⚙️ Quick Start & Installation

Requires [Spicetify](https://spicetify.app) 2.x and the Spotify desktop client.

```bash
git clone https://github.com/GeeNuTz/drift.git
cp drift/drift.js ~/.config/spicetify/Extensions/drift.js
spicetify config extensions drift.js
spicetify apply
```

On Windows the extensions folder is `%appdata%\spicetify\Extensions\`.

Restart Spotify; the Drift button appears in the playbar, left of Shuffle.

> Download the file with **Raw** or the download button — copying the text from GitHub's file view
> gives you the HTML page, and Spicetify fails to parse it.

## Using it

| Area | What you do |
|---|---|
| Playbar button | Opens the panel; **Start Drift** begins the wave, the round arrow shakes the direction |
| Right-click playlist / artist | *Start Drift* uses it as the wave's source instead of your profile |
| Like a track | Two similar tracks are queued after it; the plan after that re-centres on the like |
| Skip a track | The wave re-routes on the spot; a skip streak triggers a direction change |
| Thumbs-down (playbar) | Bans the artist for 180 minutes, adjustable in settings |
| Saved waves | *Save current* stores the setup; click a saved chip to restore it |
| Your genres | Chips discovered from your top artists; **Rescan** rebuilds the list |

## How the wave picks

A pool of candidates is rebuilt continuously. Each candidate carries where it came from and a weight;
hard filters decide who is eligible, then a weighted sample picks the next track.

| Source | What it contributes |
|---|---|
| Spotify recommender | tracks similar to your recent plays — the main source of smooth transitions |
| Your history | anchors: your most-played tracks, matched to the language and genre filters |
| Fresh likes | recently liked tracks, weighted higher than older ones |
| Favorite artists | a few tracks from artists you actually listen to |
| Related artists | one and two steps along the artist graph, for breadth |
| Tag pools | editorial playlists searched by genre/mood queries, with related-artist expansion |
| Spotify mixes | Discover Weekly / Release Radar, plus Daily Mix in Favorite mode |
| Spotify radio | radio seeded from favorite artists and from tracks that worked in earlier waves |

## Filters

| Group | Values | Effect |
|---|---|---|
| Activity | Waking up · Working · Workout · On the road · Falling asleep | bias |
| Character | Favorites · Discover · Popular | hard: familiar-only, unfamiliar-only, or hit-weighted |
| Mood | Energetic · Happy · Calm · Sad · Instrumental | bias (Instrumental is a language constraint) |
| Language | Russian · Non-Russian · Instrumental | hard |
| Genre | Rap · Phonk · Rock · Pop · Electronic · Lo-fi · Indie · Metal · custom | hard |
| Your genres | Discovered from your top artists, folded to one spelling per genre | hard (same slot) |

Genre × mood combinations produce their own playlist searches, so "sad rap" and "chill rock" are
distinct pools rather than one filter applied to the other.

## Memory and repeats

- **2000 plays** of track memory — the wave can run for weeks without repeating.
- **250 plays** between two tracks by the same artist, capped at 3000 remembered artists.
- **Quick skips** — a track skipped in the first seconds is out for a week.
- **Dislikes** — artist-level, with a 180-minute ban by default and a long-term penalty after.

## Data, privacy, and what leaves the machine

Everything is stored locally in `Spicetify.LocalStorage`. No account, no analytics, no server of
Drift's own.

| Outbound request | When | Why |
|---|---|---|
| Spotify GraphQL (`api-partner.spotify.com`) | while a wave is running | recommendations, artist data, playlist search |
| Spotify playlist API | when a tag pool or a source playlist loads | track lists |
| Spotify artist API | when genres are scanned (once a day, or on **Rescan**) | artist genres |
| `api.stats.fm` artist search | only when Spotify has no genre for an artist during a scan | public artist genres, looked up by artist name |
| Spotify image CDN (`i.scdn.co`) | when artwork is shown | covers |

Nothing is sent anywhere else. Diagnose → *Drift for Spotify — Diagnostics* shows exactly which calls
were made and which failed.

## Diagnostics

The profile menu has *Drift for Spotify — Diagnostics*: build and edition, current settings, profile
size, tag pools, candidate counts, last picks, queue state, and a journal of the last 400 events. Copy
it when something looks wrong.

## Development

The app is a single `drift.js` IIFE — Spicetify loads it as a plain script, no bundler. Tests run the
real file against a mocked Spicetify/DOM in Node (no Spotify, no browser):

```bash
npm test          # syntax + seven test suites
npm run verify    # the publish gate: everything above, plus version consistency,
                  # secret scan, single-file check and README completeness
```

| Suite | Checks |
|---|---|
| `test/gate.test.js` | edition is open, `proActive()` true, no paywall endpoints |
| `test/markup.test.js` | every selectable tag key produces playlist queries |
| `test/genres.test.js` | loads against a permissive proxy mock and reaches the start section |
| `test/scan.test.js` | genre scan folds spellings and falls back to stats.fm |
| `test/smoke.test.js` | the file loads and initializes without throwing |
| `test/click.test.js` | the button click builds the panel with every section |
| `test/source.test.js` | a source wave loads tracks, taste and name from a playlist |

The file header documents the data flow, the storage keys and the invariants to preserve. Deeper notes
live in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Versioning

The current build is the open English base: `EDITION = "dev"`, no gate, every source and filter
available. `version.json` mirrors `VERSION` in `drift.js`.

## Roadmap

- **Multiple genres per wave** — *not started.* Today `settings.genre` is one string: one tag key, one
  pool family. A wave over jungle + drum & bass + garage needs a multi-select, merged tag queries, and a
  decision about behaviour: stay mixed, or run one genre then move to the next. It touches the filter
  model, the pool merge and the tag cache, so it is a design change rather than a UI patch.

## 🤝 Credits & Acknowledgments

- **[Spicetify](https://spicetify.app)** — the Spicetify project. Extension API, player-bar hooks and
  storage. Used for the entire runtime surface of Drift.
- **Spotify** — Spotify AB. Playback, GraphQL and library data. The source of the tracks, playback
  state and library data Drift works from.
- **[stats.fm](https://stats.fm)** — stats.fm. Public artist search and the genre fallback used when
  Spotify has no genre for an artist during a scan.

Drift is an unofficial extension and is not affiliated with Spotify.

## License

MIT — see [`LICENSE`](LICENSE).

## Changelog

Every release is listed in [`CHANGELOG.md`](CHANGELOG.md).
