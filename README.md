# Drift for Spotify

A single-file [Spicetify](https://spicetify.app) extension that builds an endless personal wave.
It learns from what you like and skip, keeps a long no-repeat memory, and can start from a playlist
or an artist.

No account, no license key, no telemetry, and no server of its own — the extension talks only to
Spotify's own endpoints.

## Features

- **Endless wave** — Spotify's queue is kept topped up with tracks chosen for you; when you skip, the
  wave changes direction instead of arguing with you.
- **Taste learning** — likes, skips, dislikes and listening history build a profile: top artists and
  tracks, familiarity, and a taste neighborhood of related artists.
- **Long memory** — 2000 tracks of no-repeat memory, with per-artist spacing so the same voice does
  not come back too often.
- **Filters** — mood, activity, language and genre. Genre and language are hard constraints; mood and
  activity bias the choice. 18 base tags plus mood × genre combinations.
- **Start from anywhere** — right-click a playlist or an artist and start a wave from it.
- **Instant like** — liking the current track queues two similar tracks right after it, without
  interrupting playback.
- **Saved waves** — store the current setup (filters, source, character) and recall it later.
- **Diagnostics** — a report plus a journal of what the engine did, reachable from the profile menu.

## Install

Requirements: Spotify desktop, [Spicetify](https://spicetify.app) installed and applied.

```bash
cp drift.js ~/.config/spicetify/Extensions/drift.js
spicetify config extensions drift.js
spicetify apply
```

On Windows the extensions folder is `%appdata%\spicetify\Extensions\`.

Restart Spotify. A Drift button appears in the playbar next to Shuffle.

## Usage

- **Click the Drift button** to open the settings panel; **Start** begins the wave.
- **Right-click a playlist or artist** → *Start Drift* to use it as the source.
- **Skip** a track and the wave re-routes; **like** one and similar tracks follow immediately.
- Filter chips combine: genre + mood narrows hard, activity and character soften the choice.

## Development

No build step — `drift.js` is the artifact.

```bash
npm test          # all checks: syntax, edition gate, markup, load, panel click, source wave
node --check drift.js
```

The tests run the extension against a mock Spicetify/DOM in Node, so they work without Spotify.

## Architecture

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the module map, storage schema, candidate
pipeline and the extension points.

## Privacy

The extension makes requests only to Spotify's own GraphQL and playlist endpoints, using the session
you are already logged into. There is no analytics, no remote config server, and nothing is sent
anywhere else. All state lives in Spotify's extension local storage.

## License

MIT — see [LICENSE](LICENSE).
