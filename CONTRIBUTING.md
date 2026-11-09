# Contributing

## Setup

```bash
git clone <repo>
cd <repo>
npm test
```

There is no build step: `drift.js` is loaded as-is by Spicetify.

## Trying changes in Spotify

```bash
cp drift.js ~/.config/spicetify/Extensions/drift.js
spicetify apply
```

Then restart Spotify. Diagnostics (profile menu → *Drift for Spotify — Diagnostics*) tells you what the
engine did; the journal at the bottom of that report is usually enough to see why a wave did not start.

## Before opening a PR

- `npm run verify` passes — it runs the tests and the publish gate (version consistency, secret scan,
  single-file check, README sections, screenshot presence). Nothing is published while it is red.
- No new network destinations: the extension may only talk to Spotify endpoints.
- No credentials, tokens or personal data in logs or storage.
- Keep the file self-contained — no imports, no bundler.
- If you add a Spotify GraphQL operation, add its hash to `DEF_HASHES` and note it in the PR.

## Style

- Two spaces, double quotes, semicolons.
- Comments in English, one line where possible.
- Pure helpers above the code that uses them; no dead code.
