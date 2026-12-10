// Drift — a personal endless wave for Spotify (Spicetify extension).
//
// Learns from what you like and skip, avoids repeats, and can run as a wave from a
// playlist or from an artist. Single-file extension: no build step required.
//
// VERSION: 1.2.0
// NAME: Drift for Spotify
// DESCRIPTION: An endless personal wave that learns from your likes and skips and almost never repeats.

/* eslint-disable no-console */
(function Volna() {
  "use strict";

  const VERSION = "1.4.0";
  const TAG = "[Drift]";

  const BUILD = { key: "", buyer: "" };
  const CONFIG_URL = "";
  const EDITION = "dev";
  const UPGRADE_URL = "";
  const TRIAL_URL = "";
  const TRIAL_DAYS = 7;
  const UPDATE_URL = "";
  const REPO_URL = "";
  const BOT_KEY_URL = "";

  // ==================================================================
  // ==================================================================
  const journal = [];
  // Compact stringify used by the journal; never throws.
  function safeJson(v) { try { return typeof v === "string" ? v : JSON.stringify(v); } catch { return String(v); } }
  // Journal: visible in Diagnostics without opening DevTools.
  function logEvent(msg, data) {
    const line = `${new Date().toLocaleTimeString()}  ${msg}` + (data !== undefined ? `  ${safeJson(data)}` : "");
    journal.push(line);
    if (journal.length > 400) journal.shift();
    console.log(TAG, msg, data ?? "");
  }

  // ==================================================================
  // ==================================================================
  if (!(window.Spicetify && Spicetify.Platform && Spicetify.Platform.PlayerAPI && Spicetify.Player &&
        Spicetify.Menu && Spicetify.PopupModal && Spicetify.showNotification && Spicetify.LocalStorage &&
        Spicetify.GraphQL && Spicetify.GraphQL.Definitions)) {
    Volna.tries = (Volna.tries || 0) + 1;
    if (Volna.tries > 300) { console.error(TAG, "Spicetify did not initialize"); return; }
    setTimeout(Volna, 200);
    return;
  }

  // ==================================================================
  // ==================================================================
  const K = {
    settings: "volna:settings:v3",
    oldSettings: "volna:settings:v2",
    profile: "volna:profile:v6",
    banned: "volna:bannedTracks:v2",
    affinity: "volna:affinity:v2",
    aiList: "volna:aiArtists:v1",
    aiTs: "volna:aiArtistsTs:v1",
    tagPrefix: "volna:tag:v5:",
    artistHist: "volna:artistHist:v1",
    artistLast: "volna:artistLast:v1",
    trackHist: "volna:trackHist:v1",
    playNo: "volna:playNo:v1",
    artists: "volna:artists:v1",
    lyrics: "volna:lyrics:v1",
    lastPool: "volna:lastPool:v1",
    remoteCfg: "volna:remoteCfg:v1",
    waveLikes: "volna:waveLikes:v1",
    skipHist: "volna:skipHist:v1",
    quickSkips: "volna:quickSkips:v1",
    dislikes: "volna:dislikes:v1",
    dislikeNear: "volna:dislikeNear:v1",
    installId: "volna:installId:v1",
    stats: "volna:stats:v1",
    genres: "volna:genres:v1",
    myGenres: "volna:myGenres:v1",
    discovered: "volna:discovered:v1",
    presets: "volna:presets:v1",
    proWas: "volna:proWas:v1",
    trialRemind: "volna:trialRemind:v1",
    recapSeen: "volna:recapSeen:v1",
    recapHide: "volna:recapHide:v1",
    updateSeen: "volna:updateSeen:v1",
    updateAt: "volna:updateAt:v1",
  };
  // Storage helpers. Spotify gives extensions ~5 MB total, so old keys are evicted.
  function lsGet(k) { try { return Spicetify.LocalStorage.get(k); } catch { return null; } }
  function lsSet(k, v) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try { Spicetify.LocalStorage.set(k, v); return true; }
      catch (e) {
        if (attempt < 2 && /quota/i.test(String(e))) { freeStorage(attempt + 1, k); continue; }
        logEvent("Failed to save " + k, String(e)); return false;
      }
    }
    return false;
  }
  const TAG_CACHE_BUDGET = 900000;
  function volnaKeys() { try { return Object.keys(localStorage).filter((k) => k.startsWith("volna:")); } catch { return []; } }
  // Drops storage keys from older versions, keeping the current schema.
  function cleanupStorage() {
    const keep = new Set(Object.values(K));
    let freed = 0;
    for (const k of volnaKeys()) {
      if (keep.has(k) || k.startsWith(K.tagPrefix)) continue;
      try { freed += (localStorage.getItem(k) || "").length; localStorage.removeItem(k); } catch {}
    }
    trimTagCaches(TAG_CACHE_BUDGET);
    if (freed) logEvent("Storage: old data removed", { kb: Math.round(freed / 1024) });
  }
  function trimTagCaches(budget, protect) {
    const rows = volnaKeys().filter((k) => k.startsWith(K.tagPrefix)).map((k) => {
      const v = localStorage.getItem(k) || "";
      const m = /"ts":(\d+)/.exec(v.slice(0, 40));
      return { k, n: v.length, ts: m ? +m[1] : 0 };
    }).sort((a, b) => a.ts - b.ts);
    let total = rows.reduce((x, r) => x + r.n, 0);
    for (const r of rows) {
      if (total <= budget) break;
      if (protect && protect.has(r.k)) continue;
      try { localStorage.removeItem(r.k); total -= r.n; } catch {}
    }
  }
  function freeStorage(level, forKey) {
    try {
      cleanupStorage();
      const active = new Set(activeTags().map((k) => K.tagPrefix + k));
      trimTagCaches(level >= 2 ? 0 : TAG_CACHE_BUDGET / 3, level >= 2 ? null : active);
      if (level >= 2) for (const k of [K.lastPool, K.lyrics, K.artists]) if (k !== forKey) { try { localStorage.removeItem(k); } catch {} }
      logEvent("Storage: space freed", { step: level, for: forKey });
    } catch {}
  }
  // Approximate storage footprint, used by Diagnostics.
  function storageUsage() {
    let all = 0, volna = 0;
    try { for (const k of Object.keys(localStorage)) { const n = k.length + (localStorage.getItem(k) || "").length; all += n; if (k.startsWith("volna:")) volna += n; } } catch {}
    return { totalKb: Math.round(all / 1024), waveKb: Math.round(volna / 1024), limitKb: 5120 };
  }
  const pendingSaves = new Map(); let saveTimer = 0;
  function saveLater(key, fn) {
    pendingSaves.set(key, fn);
    if (!saveTimer) saveTimer = setTimeout(flushSaves, 5000);
  }
  function flushSaves() {
    saveTimer = 0;
    for (const fn of pendingSaves.values()) { try { fn(); } catch {} }
    pendingSaves.clear();
  }

  // ==================================================================
  // ==================================================================
  const UI_RU = false;

  const CHARACTERS = [["favorite", "Favorites"], ["unfamiliar", "Discover"], ["popular", "Popular"]];
  const MOODS = [["energetic", "Energetic"], ["happy", "Happy"], ["calm", "Calm"], ["sad", "Sad"]];
  const LANGS = [["ru", "Russian"], ["foreign", "Non-Russian"], ["instrumental", "Instrumental"]];
  const ACTIVITIES = [["wakeup", "Waking up"], ["work", "Working"], ["workout", "Workout"],
    ["road", "On the road"], ["sleep", "Falling asleep"]];
  const GENRES = [["rap", "Rap"], ["phonk", "Phonk"], ["rock", "Rock"], ["pop", "Pop"],
    ["electronic", "Electronic"], ["lofi", "Lo-fi"], ["indie", "Indie"], ["metal", "Metal"]];

  // ---- Discovered genres -------------------------------------------------
  // Spotify tags artists with a long tail of near-duplicates ("uk garage", "ukg",
  // "garage revival", "bassline"). Everything is folded into one spelling before it
  // reaches the panel, otherwise the row is forty chips of noise.
  const GENRE_ALIASES = [
    [/uk ?garage|^ukg|garage revival|speed garage|bassline|2-?step/i, "UK Garage"],
    [/drum ?(?:and|&) ?bass|^dnb$|^d&b$|jungle|liquid funk|neurofunk/i, "Drum & Bass"],
    [/phonk|memphis rap/i, "Phonk"],
    [/lo-?fi|chillhop/i, "Lo-fi"],
    [/hip ?hop|hip-hop|^rap$|^trap$|drill|grime/i, "Rap"],
    [/metalcore|deathcore|nu metal|^metal$/i, "Metal"],
    [/shoegaze|dream pop|^indie/i, "Indie"],
    [/dubstep|techno|trance|house|edm|electronic|electro/i, "Electronic"],
    [/grunge|alternative rock|^rock$|hard rock|punk/i, "Rock"],
    [/^pop$|dance pop|synth ?pop|k-pop/i, "Pop"],
  ];
  function canonicalGenre(name) {
    const g = String(name || "").trim();
    if (!g) return "";
    for (const [re, canon] of GENRE_ALIASES) if (re.test(g)) return canon;
    return g.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
  }
  function genreKey(label) {
    const want = String(label || "").toLowerCase();
    const hit = GENRES.find(([k, l]) => k === want || l.toLowerCase() === want);
    return hit ? hit[0] : "";
  }
  const artistGenreCache = new Map();
  let genreSrc = { artists: 0, api: 0, gql: 0, stats: 0, apiErr: 0, gqlErr: 0, statsErr: 0 };
  // stats.fm's public artist search needs no account and carries genres where Spotify's client hides them.
  async function statsFmGenres(name, artistUri) {
    if (!name) return [];
    try {
      const r = await fetch("https://api.stats.fm/api/v1/search/elastic?type=artist&limit=1&query=" + encodeURIComponent(name));
      if (!r.ok) { genreSrc.statsErr++; return []; }
      const d = await r.json();
      const a = d && d.items && d.items.artists && d.items.artists[0];
      if (!a) return [];
      const ids = (a.externalIds && a.externalIds.spotify) || [];
      if (artistUri && ids.length && !ids.includes(idOf(artistUri))) return []; // different artist with the same name
      return (a.genres || []).filter(Boolean);
    } catch (e) { genreSrc.statsErr++; return []; }
  }
  async function artistGenres(uri, name) {
    if (artistGenreCache.has(uri)) return artistGenreCache.get(uri);
    let out = [];
    // 1) platform artist object — cheapest, but not every client exposes genres here
    try {
      const a = await Spicetify.Platform.ArtistAPI.getArtist(uri);
      const g = a && (a.genres || (a.profile && a.profile.genres));
      if (Array.isArray(g)) out = out.concat(g.map((x) => (typeof x === "string" ? x : x && x.name)).filter(Boolean));
    } catch (e) { genreSrc.apiErr++; }
    // 2) GraphQL artist overview
    if (!out.length) {
      try {
        const d = await gql("queryArtistOverview", { uri, locale: "", includePrerelease: false });
        const items = d?.artistUnion?.profile?.genres?.items || d?.artistUnion?.genres?.items || [];
        out = out.concat(items.map((x) => x && x.name).filter(Boolean));
      } catch (e) { genreSrc.gqlErr++; }
    }
    // 3) stats.fm public search
    if (!out.length) out = out.concat(await statsFmGenres(name, uri));
    const clean = [...new Set(out.filter(Boolean))];
    if (clean.length) genreSrc.withGenres = (genreSrc.withGenres || 0) + 1;
    artistGenreCache.set(uri, clean);
    return clean;
  }
  let genreScan = { at: 0, list: [] };
  function loadGenreScan() {
    try {
      const r = JSON.parse(lsGet(K.genres) || "null");
      if (r && Array.isArray(r.list)) genreScan = { at: r.at || 0, list: r.list };
    } catch {}
  }
  function saveGenreScan() { lsSet(K.genres, JSON.stringify(genreScan)); }
  // Genres the user added by hand — kept separately from the scan so a rescan never drops them.
  let myGenres = [];
  function loadMyGenres() {
    try {
      const r = JSON.parse(lsGet(K.myGenres) || "[]");
      myGenres = Array.isArray(r) ? r.filter((x) => typeof x === "string" && x.trim()) : [];
    } catch { myGenres = []; }
  }
  function saveMyGenres() { lsSet(K.myGenres, JSON.stringify(myGenres)); }
  function genreNames() {
    const mine = myGenres.map((x) => canonicalGenre(x) || x);
    return [...new Set([...genreScan.list.map((g) => g.name), ...mine])];
  }
  // Scan = your top artists, weighted by how much they are actually yours.
  async function scanGenres(force) {
    if (!force && genreScan.at && Date.now() - genreScan.at < 24 * 3600000) return genreScan.list;
    // A fresh install has no profile yet — build one instead of scanning nothing.
    if (!(P.topArtists || []).length) {
      try { await buildProfile(false); } catch (e) { logEvent("genres: profile failed", String(e)); }
    }
    const artists = (P.topArtists || []).slice(0, 40);
    if (!artists.length) { logEvent("genres: no artists yet — start a wave first"); return genreScan.list; }
    genreSrc = { artists: artists.length, withGenres: 0, api: 0, gql: 0, stats: 0, apiErr: 0, gqlErr: 0, statsErr: 0 };
    const score = new Map();
    // Small batches: stats.fm is a public service, no reason to hammer it with 40 parallel calls.
    for (let i = 0; i < artists.length; i += 5) {
      await Promise.all(artists.slice(i, i + 5).map(async (a) => {
        const list = await artistGenres(a.uri, a.name).catch(() => []);
        const w = 1 + (P.taste.get(a.uri) || 0);
        for (const raw of list) {
          const g = canonicalGenre(raw);
          if (g) score.set(g, (score.get(g) || 0) + w);
        }
      }));
    }
    genreScan = {
      at: Date.now(),
      list: [...score.entries()].sort((x, y) => y[1] - x[1]).slice(0, 12)
        .map(([name, weight]) => ({ name, weight: Math.round(weight * 10) / 10 })),
    };
    saveGenreScan();
    logEvent("Genres scanned", {
      artists: genreSrc.artists, withGenres: genreSrc.withGenres, genres: genreScan.list.length,
      apiErr: genreSrc.apiErr, gqlErr: genreSrc.gqlErr, statsErr: genreSrc.statsErr,
    });
    if (!genreScan.list.length) logEvent("genres: no source returned tags for these artists");
    return genreScan.list;
  }
  const DEFAULTS = {
    character: "",
    mood: "",        // '' | energetic | happy | calm | sad
    language: "",    // '' | ru | foreign | instrumental
    activity: "",    // '' | wakeup | work | workout | road | sleep
    genre: "",
    blockAI: true,
    explicitFilter: false,
    dislikeBanMin: 180,
  };
  // Settings. Pro-only keys are stashed rather than destroyed when the gate is off.
  function loadSettings() {
    try { const r = lsGet(K.settings); if (r) return { ...DEFAULTS, ...JSON.parse(r) }; } catch {}
    const s = { ...DEFAULTS };
    try {
      const o = JSON.parse(lsGet(K.oldSettings) || "null");
      if (o) {
        s.character = { familiar: "favorite", discover: "unfamiliar" }[o.character] || "";
        s.language = { ru: "ru", en: "foreign", nonru: "foreign" }[o.language] || "";
        s.blockAI = o.blockAI !== false;
        s.explicitFilter = !!o.explicitFilter;
      }
    } catch {}
    return s;
  }
  const PRO_KEYS = ["mood", "language", "activity", "genre"];
  let proStash = null;
  function saveSettings() { lsSet(K.settings, JSON.stringify(proStash ? { ...settings, ...proStash } : settings)); }
  function gateSettings() {
    if (proActive()) {
      if (proStash) { for (const k of PRO_KEYS) if (!settings[k] && proStash[k]) settings[k] = proStash[k]; proStash = null; sanitizeSettings(); }
      return;
    }
    for (const k of PRO_KEYS) if (settings[k]) { (proStash = proStash || {})[k] = settings[k]; settings[k] = ""; }
  }
  const CONFLICTS = [
    [["language", "instrumental"], ["genre", "rap"]],
    [["language", "instrumental"], ["genre", "pop"]],
    [["mood", "energetic"], ["activity", "sleep"]],
    [["mood", "calm"], ["activity", "workout"]],
  ];
  // Mutually exclusive options (e.g. instrumental + rap).
  function blockerOf(key, val) {
    for (const [a, b] of CONFLICTS) {
      if (a[0] === key && a[1] === val && settings[b[0]] === b[1]) return b;
      if (b[0] === key && b[1] === val && settings[a[0]] === a[1]) return a;
    }
    return null;
  }
  function sanitizeSettings() {
    for (const [a, b] of CONFLICTS) if (settings[a[0]] === a[1] && settings[b[0]] === b[1]) settings[a[0]] = "";
    if (!UI_RU && (settings.language === "ru" || settings.language === "foreign")) settings.language = "";
  }
  let settings = loadSettings();
  sanitizeSettings();

  const TAG_QUERIES = {
    "genre:rap": ["rap", "rap hits", "hip hop", "trap"],
    "genre:phonk": ["phonk", "drift phonk", "phonk music", "memphis rap"],
    "genre:rock": ["rock", "rock classics", "alternative rock", "hard rock"],
    "genre:pop": ["pop", "pop hits", "top pop", "dance pop"],
    "genre:electronic": ["electronic", "edm", "house", "techno"],
    "genre:lofi": ["lofi", "lo-fi", "lofi beats", "chill lofi"],
    "genre:indie": ["indie", "indie rock", "indie pop", "alternative"],
    "genre:metal": ["metal", "heavy metal", "metalcore", "nu metal"],
    "mood:energetic": ["energetic", "energy", "upbeat", "power"],
    "mood:happy": ["happy", "feel good", "happy hits", "sunny"],
    "mood:calm": ["calm", "chill", "relax", "ambient"],
    "mood:sad": ["sad", "sad songs", "melancholy", "heartbreak"],
    "act:wakeup": ["morning", "good morning", "wake up", "sunrise"],
    "act:work": ["focus", "work music", "concentration", "deep focus"],
    "act:workout": ["workout", "gym", "running", "training"],
    "act:road": ["road trip", "driving", "travel", "highway"],
    "act:sleep": ["sleep", "deep sleep", "bedtime", "night"],
    "lang:instrumental": ["instrumental", "instrumental music", "no vocals", "cinematic"],
  };
  const MOOD_WORDS = {
    "mood:energetic": [["energetic", "en"], ["upbeat", "en"]],
    "mood:happy": [["happy", "en"], ["feel good", "en"]],
    "mood:calm": [["calm", "en"], ["chill", "en"]],
    "mood:sad": [["sad", "en"], ["melancholy", "en"]],
    "act:wakeup": [["morning", "en"], ["wake up", "en"]],
    "act:work": [["focus", "en"], ["work", "en"]],
    "act:workout": [["workout", "en"], ["gym", "en"]],
    "act:road": [["road trip", "en"], ["driving", "en"]],
    "act:sleep": [["sleep", "en"], ["bedtime", "en"]],
  };
  const GENRE_WORDS = {
    rap: [["rap", "en"]],
    phonk: [["phonk", "en"]],
    rock: [["rock", "en"]],
    pop: [["pop", "en"]],
    electronic: [["electronic", "en"]],
    lofi: [["lofi", "en"]],
    indie: [["indie", "en"]],
    metal: [["metal", "en"]],
    instrumental: [["instrumental", "en"]],
  };
  const QUERY_TEMPLATES = {
    genre: ["{g}", "{g} hits", "{g} playlist", "{g} mix"],
    comboEn: ["{m} {g}", "{m} {g} playlist", "{m} {g} hits"],
  };
  const fillTemplates = (list, vars) => (list || []).map((t) => t.replace(/\{(\w)\}/g, (_, k) => vars[k] || ""));
  // Tag markup: editorial playlist searches used to classify tracks by genre/mood.
  function tagQueries(key) {
    if (TAG_QUERIES[key]) return TAG_QUERIES[key];
    if (key.startsWith("combo:")) { // combo:<mood|act key>|<genre>
      const [moodKey, genre] = key.slice(6).split("|");
      const g = GENRE_WORDS[genre] || [[genre, "en"], [genre, "ru"]];
      const out = [];
      for (const [m, ml] of MOOD_WORDS[moodKey] || []) for (const [gw, gl] of g) {
        if (ml !== gl) continue;
        out.push(...fillTemplates(ml === "en" ? QUERY_TEMPLATES.comboEn : QUERY_TEMPLATES.comboRu, { m, g: gw }));
      }
      return out;
    }
    if (key.startsWith("genre:")) return fillTemplates(QUERY_TEMPLATES.genre, { g: key.slice(6) });
    return [];
  }
  const isMoodKey = (key) => key.startsWith("mood:") || key.startsWith("act:") || key.startsWith("combo:");
  // Filter precedence: language and genre are hard constraints, mood/activity only bias.
  function tagKinds() {
    const hard = [], moodish = [];
    if (settings.genre) hard.push("genre:" + settings.genre);
    if (settings.language === "instrumental") hard.push("lang:instrumental");
    if (settings.mood) moodish.push("mood:" + settings.mood);
    if (settings.activity) moodish.push("act:" + settings.activity);
    const combo = [];
    if (settings.genre) combo.push(...moodish.map((m) => "combo:" + m + "|" + settings.genre));
    if (settings.language === "instrumental") combo.push(...moodish.map((m) => "combo:" + m + "|instrumental"));
    if (!hard.length) return { hard: moodish, soft: [], combo };
    if (!settings.genre) return { hard: [...hard, ...moodish], soft: [], combo };
    return { hard, soft: moodish, combo };
  }
  function activeTags() { const k = tagKinds(); return [...k.hard, ...k.soft, ...k.combo]; }
  function labelOf(list, v) { const f = list.find((x) => x[0] === v); return f ? f[1] : v; }
  function waveLabel(noSource) {
    const parts = [];
    if (settings.activity) parts.push(labelOf(ACTIVITIES, settings.activity));
    if (settings.character) parts.push(labelOf(CHARACTERS, settings.character));
    if (settings.mood) parts.push(labelOf(MOODS, settings.mood));
    if (settings.language) parts.push(labelOf(LANGS, settings.language));
    if (settings.genre) parts.push(labelOf(GENRES, settings.genre));
    const src = waveSource && !noSource ? ` from “${waveSource.name || "…"}”` : "";
    return "Drift for Spotify" + src + (parts.length ? " · " + parts.join(" · ") : "");
  }
  let waveSource = null;

  // ==================================================================
  // ==================================================================
  const idOf = (uri) => (uri || "").split(":").pop();
  const isCyrillic = (s) => /[\u0400-\u04FF]/.test(s || "");
  const artistLang = new Map(); // artistUri -> { cyr, total }
  function noteArtistLang(t) {
    if (!t || !t.artistUri) return;
    const o = artistLang.get(t.artistUri) || { cyr: 0, total: 0 };
    o.total++;
    if (isCyrillic(t.name) || isCyrillic(t.artistName)) o.cyr++;
    artistLang.set(t.artistUri, o);
  }
  const langChecked = new Set();
  function isRuTrack(t) {
    if (isCyrillic(t.name) || isCyrillic(t.artistName)) return true;
    const list = t.artistUris && t.artistUris.length ? t.artistUris : (t.artistUri ? [t.artistUri] : []);
    return list.some((u) => (artistLang.get(u)?.cyr || 0) > 0);
  }
  function sampleArr(arr, n) {
    if (!arr || !arr.length || n <= 0) return [];
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; }
    return a.slice(0, n);
  }
  function weightedSample(items, n, weightOf) {
    const pool = items.map((x) => ({ x, w: Math.max(0.05, weightOf(x)) }));
    const out = [];
    while (out.length < n && pool.length) {
      const total = pool.reduce((s, p) => s + p.w, 0);
      let r = Math.random() * total, i = 0;
      for (; i < pool.length - 1; i++) { r -= pool[i].w; if (r <= 0) break; }
      out.push(pool[i].x); pool.splice(i, 1);
    }
    return out;
  }
  function collectUris(obj, type, acc) {
    acc = acc || new Set();
    if (!obj) return acc;
    if (typeof obj === "string") { if (obj.startsWith(`spotify:${type}:`)) acc.add(obj); return acc; }
    if (Array.isArray(obj)) { for (const v of obj) collectUris(v, type, acc); return acc; }
    if (typeof obj === "object") for (const k in obj) collectUris(obj[k], type, acc);
    return acc;
  }

  // ==================================================================
  // ==================================================================
  const DEF_HASHES = {
    queryArtistRelated: "3d031d6cb22a2aa7c8d203d49b49df731f58b1e2799cc38d9876d58771aa66f3",
    internalLinkRecommenderTrack: "c77098ee9d6ee8ad3eb844938722db60570d040b49f41f5ec6e7be9160a7c86b",
    searchTracks: "b02683192a98dde7966b5e6655a79eeb62713eab703eda9902c932818dd52751",
    searchPlaylists: "d520014e748f9ea44f7707d8df1819867ac1205e8b7f3e28f22fe5fc858921b1",
    queryArtistOverview: "9f8134ef565e78621f1e1793555bd6633c5ac144ae0f89604ed3ae3f80b3c8e6",
    userTopContent: "61b7353d3625780022dbc63d459eb64cd609e7e5e2a820f9160d65030efe2e15",
  };
  const remote = { ok: false, at: 0, reason: "", until: 0, trial: false, triedAt: 0, top: null };
  const ownDefs = new Set();
  // Optional settings server payload (query hashes, markup). Empty URL = fully offline.
  function applyRemoteConfig(cfg) {
    if (!cfg || typeof cfg !== "object") return;
    if (cfg.hashes) for (const [k, v] of Object.entries(cfg.hashes)) if (typeof v === "string" && /^[0-9a-f]{64}$/.test(v)) {
      if (DEF_HASHES[k] !== v) { DEF_HASHES[k] = v; if (ownDefs.has(k)) { delete Spicetify.GraphQL.Definitions[k]; ownDefs.delete(k); } }
    }
    if (cfg.tagQueries) for (const [k, v] of Object.entries(cfg.tagQueries)) if (Array.isArray(v) && v.length) TAG_QUERIES[k] = v.map(String);
    if (cfg.latest && typeof cfg.latest.version === "string") noteLatest(cfg.latest.version, cfg.latest.note);
    const pairs = (v) => Array.isArray(v) && v.length && v.every((p) => Array.isArray(p) && p.length === 2);
    for (const [field, target] of [["moodWords", MOOD_WORDS], ["genreWords", GENRE_WORDS]]) {
      if (cfg[field]) for (const [k, v] of Object.entries(cfg[field])) if (pairs(v)) target[k] = v.map(([w, l]) => [String(w), String(l)]);
    }
    if (cfg.queryTemplates && typeof cfg.queryTemplates === "object")
      for (const [k, v] of Object.entries(cfg.queryTemplates)) if (Array.isArray(v) && v.length) QUERY_TEMPLATES[k] = v.map(String);
  }
  const PRO_GRACE_MS = 3 * 86400000;
  // Edition gate: 'dev' is open, 'pro' needs a live key, 'free' is the public build.
  function proActive() {
    if (EDITION === "dev") return true;
    if (EDITION !== "pro" || !CONFIG_URL || !BUILD.key) return false;
    return remote.until > 0 && Date.now() < remote.until + (remote.trial ? 0 : PRO_GRACE_MS);
  }
  function loadCachedRemote() {
    try {
      const c = JSON.parse(lsGet(K.remoteCfg) || "null");
      if (c && c.cfg) { applyRemoteConfig(c.cfg); remote.at = c.at || 0; remote.ok = true; remote.until = Date.parse(c.until || "") || 0; remote.trial = !!c.trial; remote.top = c.top || null; }
    } catch {}
  }
  let acctHash = "";
  async function accountHash() {
    if (acctHash) return acctHash;
    try {
      const u = await Spicetify.Platform.UserAPI.getUser();
      if (!u || !u.username) return "";
      const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("spotify-drift:" + u.username));
      acctHash = [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
    } catch {}
    return acctHash;
  }
  function installId() {
    let id = lsGet(K.installId);
    if (!id) { id = Math.random().toString(36).slice(2, 10) + Date.now().toString(36); lsSet(K.installId, id); }
    return id;
  }
  function dropServerMarkup() {
    for (const o of [TAG_QUERIES, MOOD_WORDS, GENRE_WORDS, QUERY_TEMPLATES]) for (const k of Object.keys(o)) delete o[k];
    try {
      const c = JSON.parse(lsGet(K.remoteCfg) || "null");
      if (c && c.cfg && (c.cfg.tagQueries || c.cfg.moodWords || c.cfg.genreWords || c.cfg.queryTemplates)) {
        delete c.cfg.tagQueries; delete c.cfg.moodWords; delete c.cfg.genreWords; delete c.cfg.queryTemplates;
        lsSet(K.remoteCfg, JSON.stringify(c));
      }
    } catch {}
    for (const k of volnaKeys()) if (k.startsWith(K.tagPrefix)) { try { localStorage.removeItem(k); } catch {} }
    try { tagPools.clear(); } catch {}
  }
  let remoteChecked = false, endModalPending = false;
  async function refreshRemoteConfig(force) {
    try { await refreshRemoteOnce(force); }
    finally {
      remoteChecked = true;
      if (endModalPending) { endModalPending = false; if (!proActive()) showProEndedModal(); }
    }
  }
  // Polls the settings server: often while active, less often when disabled.
  async function refreshRemoteOnce(force) {
    if (!CONFIG_URL) return;
    if (!force && (proActive() ? Date.now() - remote.at < 20 * 3600000 : Date.now() - remote.triedAt < 15 * 60000)) return;
    remote.triedAt = Date.now();
    try {
      const res = await fetch(CONFIG_URL + "?v=" + encodeURIComponent(VERSION), {
        method: "GET", headers: { "X-Drift-Key": BUILD.key || "", "X-Drift-Install": installId(), "X-Drift-Acct": await accountHash(), "X-Drift-Stats": statsForBot() },
      });
      const data = await res.json().catch(() => null);
      if (data && data.ok && data.cfg) {
        applyRemoteConfig(data.cfg);
        remote.ok = true; remote.at = Date.now(); remote.reason = "";
        remote.until = Date.parse(data.expiresAt || "") || 0;
        remote.trial = !!data.trial;
        remote.top = data.top && typeof data.top === "object" ? data.top : null;
        lsSet(K.remoteCfg, JSON.stringify({ at: remote.at, cfg: data.cfg, until: data.expiresAt || null, trial: remote.trial, top: remote.top }));
        logEvent("Remote settings received", { until: data.expiresAt || "—" });
      } else {
        remote.reason = (data && data.reason) || "HTTP " + res.status;
        if (data && typeof data.trial === "boolean") remote.trial = data.trial;
        if (["revoked", "unknown-key", "trial-used", "trial-device"].includes(remote.reason)) {
          remote.until = 0;
          try { const c = JSON.parse(lsGet(K.remoteCfg) || "null"); if (c) { c.until = null; lsSet(K.remoteCfg, JSON.stringify(c)); } } catch {}
        }
        logEvent("Settings server refused", remote.reason);
      }
    } catch (e) {
      remote.reason = String(e); logEvent("Settings server unreachable — using saved config", String(e));
      if (!remote.ok) setTimeout(() => refreshRemoteConfig(true).catch(() => {}), 5 * 60000);
    }
    onProChanged();
  }
  // GraphQL persisted queries: Spotify's own definition if present, otherwise registered from a hash.
  function getDef(name) {
    const D = Spicetify.GraphQL.Definitions;
    if (D[name]) return D[name];
    const hash = DEF_HASHES[name];
    if (!hash) return null;
    const sample = Object.values(D).find((v) => v && typeof v === "object" && v.constructor && v.constructor !== Object);
    try {
      if (sample) { const def = new sample.constructor(name, "query", hash, null); D[name] = def; ownDefs.add(name); return def; }
    } catch (e) { logEvent("getDef: constructor failed for " + name, String(e)); }
    const flat = { name, operationName: name, operation: "query", sha256Hash: hash, value: null };
    D[name] = flat; ownDefs.add(name);
    return flat;
  }
  const NET_MAX = 8;
  const netQ = [[], []];
  let netActive = 0;
  function netPrio() { try { return S.starting || S.urgentPick ? 0 : 1; } catch { return 0; } }
  function net(fn, prio) {
    return new Promise((resolve, reject) => {
      netQ[prio == null ? netPrio() : prio].push({ fn, resolve, reject });
      netPump();
    });
  }
  function netPump() {
    while (netActive < NET_MAX) {
      const job = netQ[0].shift() || netQ[1].shift();
      if (!job) return;
      netActive++;
      Promise.resolve().then(job.fn).then(job.resolve, job.reject)
        .finally(() => { netActive--; netPump(); });
    }
  }
  const gqlStats = {};
  // GraphQL call with priority queueing and error logging.
  async function gql(name, variables, prio) {
    const def = getDef(name);
    if (!def) throw new Error("no GraphQL operation " + name);
    const st = gqlStats[name] || (gqlStats[name] = { ok: 0, err: 0 });
    try {
      const res = await net(() => Spicetify.GraphQL.Request(def, variables), prio);
      if (res && res.errors && res.errors.length) {
        st.err++;
        if (st.err <= 2) logEvent(name + ": GraphQL errors", res.errors.slice(0, 2));
      } else st.ok++;
      return res && res.data !== undefined ? res.data : res;
    } catch (e) { st.err++; throw e; }
  }

  const knownPlaycount = new Map();
  function trackFromGql(d) {
    if (!d || (d.__typename && d.__typename !== "Track") || typeof d.uri !== "string" || !d.uri.startsWith("spotify:track:")) return null;
    const a = d.artists?.items?.[0];
    const pc = parseInt(d.playcount || "0", 10) || 0;
    if (pc) knownPlaycount.set(d.uri, pc);
    return {
      uri: d.uri, name: d.name, artistUri: a?.uri, artistName: a?.profile?.name,
      artistUris: (d.artists?.items || []).map((x) => x?.uri).filter(Boolean),
      explicit: d.contentRating?.label === "EXPLICIT", playcount: parseInt(d.playcount || "0", 10) || 0,
    };
  }

  // ==================================================================
  // ==================================================================
  const recCache = new Map();
  // Spotify's track recommender — the main source of smooth transitions.
  function recommendByTrack(uri, prio) {
    if (recCache.has(uri)) return recCache.get(uri);
    const p = (async () => {
      try {
        const data = await gql("internalLinkRecommenderTrack", { uri, limit: 20 }, prio);
        return (data?.seoRecommendedTrack?.items || []).map((it) => trackFromGql(it?.data)).filter(Boolean);
      } catch (e) { logEvent("recommender: error", String(e)); return []; }
    })();
    recCache.set(uri, p);
    return p;
  }

  const relCache = new Map();
  // Cached related-artist graph used by genre and taste expansion.
  function relatedArtists(artistUri) {
    if (relCache.has(artistUri)) return relCache.get(artistUri);
    const disk = artistDisk[idOf(artistUri)];
    if (disk && disk.r && Date.now() - disk.rt < REL_TTL) {
      const p = Promise.resolve(disk.r.map(AU));
      relCache.set(artistUri, p);
      return p;
    }
    const p = (async () => {
      try {
        const data = await gql("queryArtistRelated", { uri: artistUri });
        const items = data?.artistUnion?.relatedContent?.relatedArtists?.items || [];
        let uris = items.map((a) => a?.uri).filter((u) => typeof u === "string" && u.startsWith("spotify:artist:"));
        if (!uris.length) uris = [...collectUris(data, "artist")];
        uris = uris.filter((u) => u !== artistUri);
        if (uris.length) {
          const d = artistDisk[idOf(artistUri)] || (artistDisk[idOf(artistUri)] = {});
          d.r = uris.map(idOf); d.rt = Date.now();
          saveLater("artists", saveArtistDisk);
        }
        return uris;
      } catch (e) { logEvent("related artists: error", String(e)); return []; }
    })();
    relCache.set(artistUri, p);
    return p;
  }

  const artistFame = new Map(); // artistUri -> monthlyListeners
  const ovCache = new Map();

  const ARTIST_CACHE_MAX = 700, OV_TTL = 5 * 86400000, REL_TTL = 14 * 86400000;
  let artistDisk = {};
  const AU = (id) => "spotify:artist:" + id, TU = (id) => "spotify:track:" + id;
  function loadArtistDisk() {
    try { artistDisk = JSON.parse(lsGet(K.artists) || "{}") || {}; } catch { artistDisk = {}; }
    const now = Date.now();
    for (const [id, e] of Object.entries(artistDisk)) {
      if (!e || typeof e !== "object") { delete artistDisk[id]; continue; }
      if (e.t && now - e.t > OV_TTL) { delete e.t; delete e.tr; delete e.l; delete e.n; }
      if (e.rt && now - e.rt > REL_TTL) { delete e.r; delete e.rt; }
      if (!e.t && !e.rt) { delete artistDisk[id]; continue; }
      if (e.t) applyOverview(AU(id), e);
    }
  }
  function saveArtistDisk() {
    let rows = Object.entries(artistDisk);
    const fresh = (e) => Math.max(e.t || 0, e.rt || 0);
    if (rows.length > ARTIST_CACHE_MAX) {
      rows = rows.sort((a, b) => fresh(b[1]) - fresh(a[1])).slice(0, ARTIST_CACHE_MAX);
      artistDisk = Object.fromEntries(rows);
    }
    if (!lsSet(K.artists, JSON.stringify(artistDisk))) {
      rows = rows.sort((a, b) => fresh(b[1]) - fresh(a[1])).slice(0, rows.length >> 1);
      artistDisk = Object.fromEntries(rows);
      lsSet(K.artists, JSON.stringify(artistDisk));
    }
  }
  function applyOverview(artistUri, e) {
    if (e.l) artistFame.set(artistUri, e.l);
    const out = [];
    for (const [id, name, pc, ex, feats, an] of e.tr || []) {
      const uris = feats ? feats.split(",").map(AU) : [artistUri];
      const t = { uri: TU(id), name, artistUri: uris[0], artistName: an || e.n, artistUris: uris,
        explicit: !!ex, playcount: pc || 0, listeners: e.l || 0 };
      if (pc) knownPlaycount.set(t.uri, pc);
      noteArtistLang({ ...t, artistUri, artistName: e.n });
      out.push(t);
    }
    if (isCyrillic(e.n)) noteArtistLang({ uri: "", name: e.n, artistUri, artistName: e.n });
    langChecked.add(artistUri);
    return out;
  }
  // Artist top tracks plus listener counts; cached for a few days.
  function artistOverviewTracks(artistUri) {
    if (ovCache.has(artistUri)) return ovCache.get(artistUri);
    const disk = artistDisk[idOf(artistUri)];
    if (disk && disk.tr && Date.now() - disk.t < OV_TTL) {
      const p = Promise.resolve(applyOverview(artistUri, disk));
      ovCache.set(artistUri, p);
      return p;
    }
    const p = (async () => {
      try {
        const data = await gql("queryArtistOverview", { uri: artistUri, locale: "", includePrerelease: false });
        const au = data?.artistUnion;
        if (!au) return [];
        const aname = au.profile?.name || "";
        const e = { t: Date.now(), n: aname, l: parseInt(au.stats?.monthlyListeners || "0", 10) || 0, tr: [] };
        for (const it of au.discography?.topTracks?.items || []) {
          const t = trackFromGql(it?.track || it?.data);
          if (!t) continue;
          e.tr.push([idOf(t.uri), t.name || "", t.playcount || 0, t.explicit ? 1 : 0,
            (t.artistUris || []).map(idOf).join(","), t.artistName && t.artistName !== aname ? t.artistName : 0]);
        }
        if (!e.tr.length && !e.l) return [];
        const d = artistDisk[idOf(artistUri)] || (artistDisk[idOf(artistUri)] = {});
        Object.assign(d, e);
        saveLater("artists", saveArtistDisk);
        return applyOverview(artistUri, d);
      } catch (e) { logEvent("artist tracks: error", String(e)); return []; }
    })();
    ovCache.set(artistUri, p);
    return p;
  }

  async function fetchTop(artistRange, artistSort, trackRange, trackSort, limit) {
    const build = (lim) => ({
      includeTopArtists: true,
      topArtistsInput: { offset: 0, limit: lim, sortBy: artistSort, timeRange: artistRange },
      includeTopTracks: true,
      topTracksInput: { offset: 0, limit: lim, sortBy: trackSort, timeRange: trackRange },
    });
    for (const lim of [limit || 50, 20]) {
      try {
        const data = await gql("userTopContent", build(lim));
        const prof = data?.me?.profile;
        if (!prof) continue;
        const artists = (prof.topArtists?.items || []).map((i) => i?.data)
          .filter((a) => a && typeof a.uri === "string").map((a) => ({ uri: a.uri, name: a.profile?.name || "" }));
        const tracks = (prof.topTracks?.items || []).map((i) => trackFromGql(i?.data)).filter(Boolean);
        return { artists, tracks, ok: true };
      } catch (e) { logEvent("Spotify history: error", String(e)); }
    }
    return { artists: [], tracks: [], ok: false };
  }

  async function fetchLikedTracks() {
    const out = [];
    const lib = Spicetify.Platform.LibraryAPI;
    if (lib && typeof lib.getTracks === "function") {
      try {
        let offset = 0; const limit = 200;
        while (out.length < 2000) {
          const res = await lib.getTracks({ limit, offset, sort: { field: "ADDED_AT", order: "DESC" } });
          const items = (res && (res.items || res.tracks)) || [];
          if (!items.length) break;
          for (const it of items) {
            const uri = it.uri || it.link;
            const a = it.artists && it.artists[0];
            if (uri) out.push({ uri, name: it.name, artistUri: a?.uri, artistName: a?.name,
              artistUris: (it.artists || []).map((x) => x?.uri).filter(Boolean), at: Date.parse(it.addedAt || "") || 0 });
          }
          offset += items.length;
          if (items.length < limit) break;
        }
      } catch (e) { logEvent("Liked: LibraryAPI error", String(e)); }
    }
    return out;
  }

  let likesSyncAt = 0;
  async function syncRecentLikes(force) {
    if (!profile || (!force && Date.now() - likesSyncAt < 10 * 60000)) return;
    likesSyncAt = Date.now();
    try {
      const res = await Spicetify.Platform.LibraryAPI.getTracks({ limit: 50, offset: 0, sort: { field: "ADDED_AT", order: "DESC" } });
      const fresh = [];
      for (const it of ((res && (res.items || res.tracks)) || []).slice(0, 50)) {
        const uri = it.uri || it.link;
        if (!uri || P.likedTracks.has(uri)) continue;
        const a = it.artists && it.artists[0];
        const t = { uri, name: it.name, artistUri: a?.uri, artistName: a?.name, artistUris: (it.artists || []).map((x) => x?.uri).filter(Boolean),
          at: Date.parse(it.addedAt || "") || Date.now() };
        P.likedTracks.add(uri); P.heard.add(uri); P.likeAt.set(uri, t.at);
        if (t.artistUri) P.familiarIds.add(idOf(t.artistUri));
        if (t.artistName) P.familiarNames.add(t.artistName.toLowerCase());
        noteArtistLang(t);
        (isRuTrack(t) ? P.byLang.ru : P.byLang.foreign).unshift(uri);
        fresh.push(t);
      }
      if (!fresh.length) return;
      P.likedItems = [...fresh, ...P.likedItems].slice(0, 2000);
      Object.assign(profile, { likedTracks: [...P.likedTracks], likedItems: P.likedItems, heard: [...P.heard],
        familiarIds: [...P.familiarIds], familiarNames: [...P.familiarNames], byLang: P.byLang });
      saveLater("profile", () => lsSet(K.profile, JSON.stringify(profile)));
      for (const t of fresh.slice(0, 10)) if (t.artistUri) learnTasteFromLike(t.artistUri).catch(() => {});
      logEvent("New likes from the library", fresh.length);
    } catch (e) { logEvent("fresh likes: error", String(e)); }
  }

  const lyricsKnown = new Map();
  const lyricsReq = new Map();
  const LYRICS_MAX = 6000;
  let lyricsDisk = {};
  function loadLyricsDisk() {
    try { lyricsDisk = JSON.parse(lsGet(K.lyrics) || "{}") || {}; } catch { lyricsDisk = {}; }
    for (const [id, v] of Object.entries(lyricsDisk)) lyricsKnown.set(TU(id), !!v);
  }
  function saveLyricsDisk() {
    const keys = Object.keys(lyricsDisk);
    if (keys.length > LYRICS_MAX) for (const k of keys.slice(0, keys.length - LYRICS_MAX)) delete lyricsDisk[k];
    lsSet(K.lyrics, JSON.stringify(lyricsDisk));
  }
  let lyricsPauseUntil = 0, lyricsPauseMin = 10;
  function checkLyrics(uri, prio) {
    if (lyricsKnown.has(uri)) return Promise.resolve(lyricsKnown.get(uri));
    if (Date.now() < lyricsPauseUntil) return Promise.resolve(null);
    if (lyricsReq.has(uri)) return lyricsReq.get(uri);
    const p = (async () => {
      let v = null;
      try {
        const res = await net(() => Spicetify.CosmosAsync.get(
          `https://spclient.wg.spotify.com/color-lyrics/v2/track/${idOf(uri)}?format=json&vocalRemoval=false&market=from_token`), prio);
        if (res && res.code === 429) {
          lyricsPauseUntil = Date.now() + lyricsPauseMin * 60000;
          logEvent("Lyrics: Spotify asks for a pause (429)", { minutes: lyricsPauseMin });
          lyricsPauseMin = Math.min(60, lyricsPauseMin * 2);
          lyricsReq.delete(uri);
          return null;
        }
        if (res && res.code === 404) v = false;
        const lines = res?.lyrics?.lines;
        if (Array.isArray(lines)) { v = lines.length > 0; lyricsPauseMin = 10; }
      } catch (e) {
        if (/404|not found/i.test(String(e && (e.status || e.message || e)))) v = false;
      }
      if (v !== null) {
        lyricsKnown.set(uri, v);
        lyricsDisk[idOf(uri)] = v ? 1 : 0;
        saveLater("lyrics", saveLyricsDisk);
      }
      return v;
    })();
    lyricsReq.set(uri, p);
    return p;
  }

  let heartApi = false;
  function probeHeart() {
    try { const h = Spicetify.Player.getHeart?.(); if (typeof h === "boolean") { heartApi = true; return h; } } catch {}
    return null;
  }
  async function isLiked(uri) {
    try {
      const r = await Spicetify.Platform.LibraryAPI.contains(uri);
      return Array.isArray(r) ? !!r[0] : !!r;
    } catch { return false; }
  }

  async function searchPlaylistUris(q) {
    try {
      const data = await gql("searchPlaylists", {
        searchTerm: q, offset: 0, limit: 10, numberOfTopResults: 5,
        includeAudiobooks: false, includePreReleases: false, includeAlbumPreReleases: false,
        includeAuthors: false, includeEpisodeContentRatingsV2: false,
      });
      let uris = (data?.searchV2?.playlists?.items || []).map((it) => (it?.data || it)?.uri)
        .filter((u) => typeof u === "string" && u.startsWith("spotify:playlist:"));
      if (!uris.length) uris = [...collectUris(data, "playlist")];
      return uris;
    } catch (e) { logEvent("playlist search: error", String(e)); return []; }
  }
  async function playlistTracks(uri, limit) {
    try {
      const res = await net(() => Spicetify.Platform.PlaylistAPI.getContents(uri, { limit: limit || 100 }));
      return (res?.items || []).filter(Boolean).map((it) => {
        if (typeof it.uri !== "string" || !it.uri.startsWith("spotify:track:")) return null;
        const a = it.artists && it.artists[0];
        return { uri: it.uri, name: it.name, artistUri: a?.uri, artistName: a?.name, explicit: !!(it.isExplicit || it.explicit),
          artistUris: (it.artists || []).map((x) => x?.uri).filter(Boolean) };
      }).filter(Boolean);
    } catch (e) { logEvent("playlist failed to load", String(e)); return []; }
  }

  // ==================================================================
  // ==================================================================
  const tagPools = new Map();
  function makePool(key, tracks, playlists, extra, own) {
    const uris = new Set(), ids = new Set(), names = new Set(), artists = new Map();
    for (const t of tracks) {
      noteArtistLang(t);
      uris.add(t.uri);
      for (const u of artistsOf(t)) { ids.add(idOf(u)); if (!artists.has(u)) artists.set(u, u === t.artistUri ? t.artistName : ""); }
      if (t.artistName) names.add(t.artistName.toLowerCase());
    }
    const coreIds = new Set(ids);
    for (const u of extra || []) { ids.add(idOf(u)); if (!artists.has(u)) artists.set(u, ""); }
    for (const u of own || []) { ids.add(idOf(u)); coreIds.add(idOf(u)); if (!artists.has(u)) artists.set(u, ""); }
    return { key, tracks, uris, ids, coreIds, names, playlists, extraCount: (extra || []).length, ownCount: (own || []).length,
      artists: [...artists.entries()].map(([uri, name]) => ({ uri, name, core: coreIds.has(idOf(uri)) })) };
  }
  function genreLevel(pool, c) {
    if (pool.uris.has(c.uri)) return 2;
    if (artistsOf(c).some((u) => pool.coreIds && pool.coreIds.has(idOf(u)))) return 1;
    if (c.artistName && pool.names.has(c.artistName.toLowerCase())) return 1;
    if (c.genreChain && c.genreChain.has(pool.key)) return 1;
    return 0;
  }
  function inPool(pool, c) {
    if (pool.uris.has(c.uri)) return true;
    if (artistsOf(c).some((u) => pool.ids.has(idOf(u)))) return true;
    return !!(c.artistName && pool.names.has(c.artistName.toLowerCase()));
  }
  // Extends a genre pool one step along the related-artist graph.
  async function expandTag(key, tracks) {
    if (!key.startsWith("genre:")) return [];
    const freq = new Map();
    for (const t of tracks) if (t.artistUri) freq.set(t.artistUri, (freq.get(t.artistUri) || 0) + 1);
    const ranked = [...freq.entries()].sort((a, b) => b[1] - a[1]).map(([u]) => u);
    const ru = ranked.filter((u) => (artistLang.get(u)?.cyr || 0) > 0).slice(0, 25);
    const other = ranked.filter((u) => !((artistLang.get(u)?.cyr || 0) > 0)).slice(0, 25);
    const rels = await Promise.all([...ru, ...other].map(relatedArtists));
    const cnt = new Map();
    rels.forEach((list) => list.forEach((u) => cnt.set(u, (cnt.get(u) || 0) + 1)));
    const minHits = key.startsWith("genre:") ? 1 : 2;
    return [...cnt.entries()].filter(([u, n]) => n >= minHits && !freq.has(u)).map(([u]) => u);
  }
  // Adds the user's own scene for a genre: artists close to the taste neighborhood.
  async function expandTagByTaste(pool) {
    if (!pool.key.startsWith("genre:")) return [];
    const taste = waveSource ? waveSource.taste : P.taste;
    const near = [...taste.entries()].sort((a, b) => b[1] - a[1]).slice(0, 300).map(([u]) => u);
    const cand = [...new Set([...topArtistsNow().slice(0, 40).map((a) => a.uri), ...near])].filter((u) => u && !pool.coreIds.has(idOf(u)));
    const own = [];
    await Promise.all(cand.map(async (u) => {
      const rel = await relatedArtists(u);
      const hits = rel.filter((r) => pool.ids.has(idOf(r))).length, core = rel.filter((r) => pool.coreIds.has(idOf(r))).length;
      if (hits >= 4 && hits >= rel.length * 0.4 && core >= 1) own.push(u);
    }));
    return own;
  }
  // Builds a tag pool: searches playlists, prefers editorial ones, caches tracks for 3 days.
  async function loadTagPool(key) {
    if (tagPools.has(key)) return tagPools.get(key);
    try {
      const c = JSON.parse(lsGet(K.tagPrefix + key) || "null");
      if (c && Date.now() - c.ts < 3 * 86400000 && c.tracks && c.tracks.length &&
        (!key.startsWith("genre:") || Array.isArray(c.own))) {
        const tracks = c.tracks.map(([id, name, arts, an, ex]) => {
          const uris = arts ? arts.split(",").map(AU) : [];
          return { uri: TU(id), name, artistUri: uris[0], artistName: an, artistUris: uris, explicit: !!ex };
        });
        const pool = makePool(key, tracks, c.playlists, (c.extra || []).map(AU), (c.own || []).map(AU));
        tagPools.set(key, pool);
        return pool;
      }
    } catch {}
    const moodish = key.startsWith("mood:") || key.startsWith("act:") || key.startsWith("combo:");
    const perQuery = moodish ? 3 : 2, maxPlaylists = moodish ? 14 : 10, cap = moodish ? 1200 : 800;
    const found = await Promise.all(tagQueries(key).map(searchPlaylistUris));
    const chosen = [];
    for (const list of found) {
      const editorial = list.filter((u) => idOf(u).startsWith("37i9dQZF1"));
      for (const u of (editorial.length ? editorial : list).slice(0, perQuery)) if (!chosen.includes(u)) chosen.push(u);
    }
    const lists = await Promise.all(chosen.slice(0, maxPlaylists).map(playlistTracks));
    const seen = new Set(); const tracks = [];
    for (const l of lists) for (const t of l) if (!seen.has(t.uri)) { seen.add(t.uri); tracks.push(t); }
    const compact = tracks.slice(0, cap);
    compact.forEach(noteArtistLang);
    let extraNow = [], ownNow = [];
    const save = () => {
      if (!compact.length) return;
      lsSet(K.tagPrefix + key, JSON.stringify({ ts: Date.now(), playlists: chosen.length, extra: extraNow.map(idOf), own: ownNow.map(idOf),
        tracks: compact.map((t) => [idOf(t.uri), t.name || "", artistsOf(t).map(idOf).join(","), t.artistName || "", t.explicit ? 1 : 0]) }));
      trimTagCaches(TAG_CACHE_BUDGET, new Set([K.tagPrefix + key]));
    };
    save();
    const pool = makePool(key, compact, chosen.length, []);
    tagPools.set(key, pool);
    let current = pool;
    const rebuild = () => { if (tagPools.get(key) !== current) return false; current = makePool(key, compact, chosen.length, extraNow, ownNow); tagPools.set(key, current); save(); return true; };
    logEvent("Tags «" + key + "»", { playlists: chosen.length, tracks: compact.length, artists: pool.artists.length });
    if (compact.length && key.startsWith("genre:")) expandTag(key, compact).then(async (extra) => {
      if (extra.length) { extraNow = extra; if (rebuild()) logEvent("Tags «" + key + "» expanded with similar artists", extra.length); }
      const own = await expandTagByTaste(current);
      if (!own.length) return;
      ownNow = own;
      if (rebuild()) logEvent("Tags «" + key + "»: your scene in this genre", own.length);
    }).catch(() => {});
    return pool;
  }
  function activePools() { return activeTags().map((k) => tagPools.get(k)).filter((p) => p && p.tracks.length); }
  function hardPools() { return tagKinds().hard.map((k) => tagPools.get(k)).filter((p) => p && p.tracks.length); }
  function softPools() { return tagKinds().soft.map((k) => tagPools.get(k)).filter((p) => p && p.tracks.length); }
  function comboPools() { return tagKinds().combo.map((k) => tagPools.get(k)).filter((p) => p && p.tracks.length); }

  const MOOD_OPPOSITES = {
    "mood:calm": ["mood:energetic", "act:workout"], "mood:energetic": ["mood:calm", "act:sleep"],
    "mood:happy": ["mood:sad"], "mood:sad": ["mood:happy"],
    "act:sleep": ["mood:energetic", "act:workout"], "act:workout": ["mood:calm", "act:sleep"],
    "act:work": ["act:workout"], "act:wakeup": ["act:sleep"], "act:road": [],
  };
  function moodKeysSel() {
    const k = [];
    if (settings.mood) k.push("mood:" + settings.mood);
    if (settings.activity) k.push("act:" + settings.activity);
    return k;
  }
  function oppositeKeys() {
    const sel = moodKeysSel(); const out = new Set();
    for (const k of sel) for (const o of MOOD_OPPOSITES[k] || []) if (!sel.includes(o)) out.add(o);
    return [...out];
  }
  const moodIsHard = () => tagKinds().hard.some((k) => k.startsWith("mood:") || k.startsWith("act:"));
  function moodComboExact(uri, k) {
    for (const cp of comboPools()) if (cp.key.startsWith("combo:" + k + "|") && cp.uris.has(uri)) return true;
    return false;
  }
  function moodExact(uri, k) {
    const p = tagPools.get(k);
    return !!(p && p.uris.has(uri)) || moodComboExact(uri, k);
  }
  function moodLevel(c, k) {
    const p = tagPools.get(k);
    if (!p || !p.tracks.length) return 2;
    if (moodExact(c.uri, k)) return 2;
    return c.moodChain && c.moodChain.has(k) ? 1 : 0;
  }
  function moodLevelAll(c) { const ks = moodKeysSel(); return ks.length ? Math.min(...ks.map((k) => moodLevel(c, k))) : 2; }
  function moodArtistAny(c) { return moodKeysSel().some((k) => { const p = tagPools.get(k); return p && inPool(p, c); }); }
  function isOppositeTrack(c) {
    if (moodKeysSel().some((k) => moodExact(c.uri, k))) return false;
    return oppositeKeys().some((k) => { const p = tagPools.get(k); return p && p.uris.has(c.uri); });
  }
  function oppositeArtistOnly(c) {
    if (moodArtistAny(c)) return false;
    return oppositeKeys().some((k) => { const p = tagPools.get(k); return p && inPool(p, c); });
  }
  function markMoodChain(c, seedUri) {
    for (const k of moodKeysSel()) if (moodExact(seedUri, k)) (c.moodChain || (c.moodChain = new Set())).add(k);
    for (const p of hardPools()) if (p.key.startsWith("genre:") && p.uris.has(seedUri)) (c.genreChain || (c.genreChain = new Set())).add(p.key);
  }

  // ==================================================================
  // ==================================================================
  let profile = null;
  const P = {
    likedTracks: new Set(), likedItems: [], likeAt: new Map(), familiarIds: new Set(), familiarNames: new Set(),
    heard: new Set(), byLang: { ru: [], foreign: [] }, topArtists: [],
    topTracks: [],
    taste: new Map(),
  };
  function applyProfile(p) {
    profile = p;
    P.likedTracks = new Set(p.likedTracks || []);
    P.likedItems = p.likedItems || [];
    P.likeAt = new Map(P.likedItems.filter((t) => t.at).map((t) => [t.uri, t.at]));
    for (const l of waveLikes) if (l[4] && !P.likeAt.has(TU(l[0]))) P.likeAt.set(TU(l[0]), l[4]);
    P.familiarIds = new Set(p.familiarIds || []);
    P.familiarNames = new Set(p.familiarNames || []);
    P.heard = new Set(p.heard || []);
    P.topArtists = p.topArtists || [];
    P.topTracks = p.topTracks || [];
    P.taste = new Map(p.taste || []);
    for (const [id, aid] of waveLikes) { P.likedTracks.add(TU(id)); P.heard.add(TU(id)); if (aid) P.familiarIds.add(aid); }
    for (const t of P.topTracks) noteArtistLang(t);
    for (const t of P.likedItems) noteArtistLang(t);
    P.byLang = { ru: [], foreign: [] };
    for (const t of P.likedItems) (isRuTrack(t) ? P.byLang.ru : P.byLang.foreign).push(t.uri);
  }
  function isFamiliar(c) {
    if (c.artistUri && P.familiarIds.has(idOf(c.artistUri))) return true;
    return !!(c.artistName && P.familiarNames.has(c.artistName.toLowerCase()));
  }

  let profileBg = null;
  // Taste profile from history and likes: top artists/tracks, familiarity, taste map.
  async function buildProfile(force, quiet) {
    const fresh = (p) => p && Date.now() - p.builtAt < 12 * 3600000 && !(p.likedItems && p.likedItems.length && !p.likedItems[0].at);
    if (!force) {
      if (!profile) { try { const c = JSON.parse(lsGet(K.profile) || "null"); if (c) applyProfile(c); } catch {} }
      if (fresh(profile)) return profile;
      if (profile) {
        if (!profileBg) profileBg = buildProfile(true, true).then(() => ensureTaste())
          .catch((e) => logEvent("background profile: error", String(e))).finally(() => { profileBg = null; });
        return profile;
      }
    }
    const liked = await fetchLikedTracks();
    const tops = await Promise.all([
      fetchTop("LONG_TERM", "PLAY_COUNT", "LONG_TERM", "PLAY_COUNT"),
      fetchTop("MID_TERM", "PLAY_COUNT", "MID_TERM", "PLAY_COUNT"),
      fetchTop("SHORT_TERM", "PLAY_COUNT", "SHORT_TERM", "PLAY_COUNT"),
    ]);

    const names = new Map(); const weight = new Map();
    const familiar = new Set(); const fnames = new Set();
    for (const t of liked) {
      if (t.artistName) fnames.add(t.artistName.toLowerCase());
      if (!t.artistUri) continue;
      familiar.add(idOf(t.artistUri));
      if (t.artistName) names.set(t.artistUri, t.artistName);
      weight.set(t.artistUri, (weight.get(t.artistUri) || 0) + likeWeight(t.at));
    }
    const TERM_W = [0.8, 1, 1.2];
    tops.forEach((r, k) => r.artists.forEach((a, i) => {
      familiar.add(idOf(a.uri));
      if (a.name) { fnames.add(a.name.toLowerCase()); names.set(a.uri, a.name); }
      weight.set(a.uri, (weight.get(a.uri) || 0) + Math.max(1, (50 - i) / 8) * TERM_W[k]);
    }));
    const topArtists = [...weight.entries()].sort((x, y) => y[1] - x[1]).slice(0, 80)
      .map(([uri, w]) => ({ uri, name: names.get(uri) || "", weight: w }));
    const heard = new Set(liked.map((t) => t.uri));
    tops.forEach((r) => r.tracks.forEach((t) => heard.add(t.uri)));
    const byLang = { ru: [], foreign: [] };
    for (const t of liked) (isCyrillic(t.name) || isCyrillic(t.artistName) ? byLang.ru : byLang.foreign).push(t.uri);
    const seenTop = new Set(); const topTracks = [];
    for (const r of [tops[2], tops[1], tops[0]]) for (const t of r.tracks) if (!seenTop.has(t.uri)) { seenTop.add(t.uri); topTracks.push(t); }

    const p = {
      builtAt: Date.now(),
      likedTracks: liked.map((t) => t.uri),
      likedItems: liked.slice(0, 2000),
      familiarIds: [...familiar], familiarNames: [...fnames],
      heard: [...heard], byLang, topArtists, topTracks: topTracks.slice(0, 150),
      taste: profile && Array.isArray(profile.taste) ? profile.taste : [], tasteAt: 0,
      historyOk: tops.some((r) => r.ok),
    };
    applyProfile(p);
    lsSet(K.profile, JSON.stringify(p));
    for (const a of topArtists) affinity[a.uri] = Math.max(affinity[a.uri] || 0, Math.min(a.weight / 3, 6));
    saveAffinity();
    logEvent("Profile built", {
      likes: liked.length, familiarArtists: familiar.size, heardTracks: heard.size,
      spotifyHistory: p.historyOk,
    });
    return profile;
  }
  // Expands the taste neighborhood around known artists.
  async function ensureTaste() {
    if (!P.topArtists.length) return;
    if (P.taste.size && profile?.tasteV === 5 && (profile?.tasteAt || 0) >= (profile?.builtAt || 0)) return;
    const top = P.topArtists.slice(0, 30);
    const maxW = Math.max(...top.map((a) => a.weight), 1);
    const rels = await Promise.all(top.map((a) => relatedArtists(a.uri)));
    const taste = new Map();
    rels.forEach((list, i) => {
      const w = 0.5 + top[i].weight / maxW;
      list.forEach((u) => taste.set(u, (taste.get(u) || 0) + w));
    });
    for (const a of top) taste.set(a.uri, (taste.get(a.uri) || 0) + 1);
    const likes = recentLikes(100).filter((t) => t.artistUri);
    const artW = new Map();
    for (const t of likes) artW.set(t.artistUri, Math.max(artW.get(t.artistUri) || 0, likeWeightOf(t)));
    const likeArts = [...artW.keys()];
    const likeRels = await Promise.all(likeArts.map((u) => relatedArtists(u)));
    likeArts.forEach((u, i) => {
      const w = artW.get(u);
      taste.set(u, (taste.get(u) || 0) + 1.5 * w);
      likeRels[i].forEach((r) => taste.set(r, (taste.get(r) || 0) + 0.7 * w));
    });
    P.taste = taste;
    saveTaste(true);
    logEvent("Taste neighborhood", { artists: taste.size });
  }
  function saveTaste(rebuilt) {
    if (!profile) return;
    if (rebuilt) { profile.tasteAt = Date.now(); profile.tasteV = 5; }
    profile.taste = [...P.taste.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2000);
    lsSet(K.profile, JSON.stringify(profile));
  }
  function tasteOf(c) {
    let t = 0;
    const taste = waveSource ? waveSource.taste : P.taste;
    for (const a of artistsOf(c)) t = Math.max(t, taste.get(a) || 0);
    return Math.min(t, 4);
  }
  async function learnTasteFromLike(artistUri) {
    if (!artistUri) return;
    P.taste.set(artistUri, (P.taste.get(artistUri) || 0) + 1.5);
    const rel = await relatedArtists(artistUri);
    rel.forEach((u) => P.taste.set(u, (P.taste.get(u) || 0) + 0.7));
    saveTaste();
  }
  function topTracksForLang() {
    const lang = settings.language, base = waveSource ? waveSource.tracks : P.topTracks;
    const list = base.filter((t) => lang === "ru" ? isRuTrack(t) : lang === "foreign" ? !isRuTrack(t) : true);
    return list.length >= 3 ? list : base;
  }

  function langSeedBase() {
    if (settings.language === "ru" && P.byLang.ru.length) return P.byLang.ru;
    if (settings.language === "foreign" && P.byLang.foreign.length) return P.byLang.foreign;
    return [...P.likedTracks];
  }

  // ==================================================================
  // ==================================================================
  let affinity = {};
  function loadAffinity() { try { affinity = JSON.parse(lsGet(K.affinity) || "{}") || {}; } catch { affinity = {}; } }
  function saveAffinity() { lsSet(K.affinity, JSON.stringify(affinity)); }
  function bumpAffinity(artistUri, d) {
    if (!artistUri) return;
    affinity[artistUri] = Math.max(-12, Math.min(20, (affinity[artistUri] || 0) + d));
  }

  let bannedTracks = new Set();
  function loadBannedTracks() { try { bannedTracks = new Set(JSON.parse(lsGet(K.banned) || "[]")); } catch { bannedTracks = new Set(); } }
  function saveBannedTracks() { lsSet(K.banned, JSON.stringify([...bannedTracks])); }
  const bannedTrackCount = () => [...bannedTracks].filter((x) => x.startsWith("spotify:")).length;

  const DAY_MS = 86400000;
  let dislikes = {}, dislikeNear = {};
  function loadDislikes() {
    try { dislikes = JSON.parse(lsGet(K.dislikes) || "{}") || {}; } catch { dislikes = {}; }
    try { dislikeNear = JSON.parse(lsGet(K.dislikeNear) || "{}") || {}; } catch { dislikeNear = {}; }
    const now = Date.now();
    for (const [id, a] of Object.entries(dislikes)) {
      const keep = Array.isArray(a) ? a.filter((t) => now - t < 180 * DAY_MS).slice(-5) : [];
      if (keep.length) dislikes[id] = keep; else delete dislikes[id];
    }
    for (const [id, v] of Object.entries(dislikeNear)) if (!Array.isArray(v) || v[0] * Math.exp(-(now - v[1]) / (60 * DAY_MS)) < 0.05) delete dislikeNear[id];
  }
  function saveDislikes() { lsSet(K.dislikes, JSON.stringify(dislikes)); lsSet(K.dislikeNear, JSON.stringify(dislikeNear)); }
  function noteDislike(c) {
    if (!c || !c.artistUri) return;
    const id = idOf(c.artistUri), now = Date.now();
    dislikes[id] = [...(dislikes[id] || []), now].slice(-5);
    saveLater("dislikes", saveDislikes);
    relatedArtists(c.artistUri).then((rel) => {
      for (const u of (rel || []).slice(0, 20)) {
        const r = idOf(u); if (r === id) continue;
        const v = dislikeNear[r], w0 = v ? v[0] * Math.exp(-(now - v[1]) / (60 * DAY_MS)) : 0;
        dislikeNear[r] = [Math.min(w0 + 1, 3), now];
      }
      const rows = Object.entries(dislikeNear);
      if (rows.length > 1500) dislikeNear = Object.fromEntries(rows.sort((a, b) => b[1][1] - a[1][1]).slice(0, 1500));
      saveLater("dislikes", saveDislikes);
    }).catch(() => {});
  }
  function forgiveDislikes(artistUri) {
    const id = idOf(artistUri || "");
    if (dislikes[id]) { delete dislikes[id]; saveLater("dislikes", saveDislikes); }
  }
  function dislikePenalty(artistUri) {
    if (!artistUri || !proActive()) return 0;
    const id = idOf(artistUri), now = Date.now();
    let p = 0;
    for (const ts of dislikes[id] || []) { const age = now - ts; p += 2.5 * Math.exp(-age / (7 * DAY_MS)) + 0.8 * Math.exp(-age / (60 * DAY_MS)); }
    const v = dislikeNear[id];
    if (v) p += 0.4 * v[0] * Math.exp(-(now - v[1]) / (60 * DAY_MS));
    return Math.min(p, 6);
  }
  let stats = { out: [], months: {} }, discovered = {};
  const monthKey = (ts) => { const d = new Date(ts || Date.now()); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"); };
  function loadStats() {
    try { const v = JSON.parse(lsGet(K.stats) || "null"); if (v && Array.isArray(v.out) && v.months) stats = v; } catch {}
    try { discovered = JSON.parse(lsGet(K.discovered) || "{}") || {}; } catch { discovered = {}; }
    const keep = Object.keys(stats.months).sort().slice(-13);
    stats.months = Object.fromEntries(keep.map((k) => [k, stats.months[k]]));
    const ids = Object.keys(discovered);
    if (ids.length > 4000) discovered = Object.fromEntries(ids.sort((a, b) => discovered[b] - discovered[a]).slice(0, 4000).map((k) => [k, discovered[k]]));
  }
  function saveStats() { lsSet(K.stats, JSON.stringify(stats)); lsSet(K.discovered, JSON.stringify(discovered)); }
  const prevMonthKey = () => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return monthKey(d.getTime()); };
  function monthStats(k) {
    const m = stats.months[k] || (stats.months[k] = { plays: 0, good: 0, likes: 0, skips: 0, dislikes: 0, newA: {}, names: {} });
    if (m.ms == null) Object.assign(m, { ms: 0, hours: Array(24).fill(0), days: {}, arts: {}, chars: {} });
    return m;
  }
  function noteDiscovery(c) {
    if (!c || !c.artistUri) return;
    const id = idOf(c.artistUri);
    if (discovered[id] || P.familiarIds.has(id)) return;
    discovered[id] = Date.now();
    const m = monthStats(monthKey());
    m.newA[id] = m.newA[id] || 0;
    if (c.artistName) m.names[id] = c.artistName;
    saveLater("stats", saveStats);
  }
  const OUT_CODE = { finished: 1, like: 1, partial: 0.5, skip: 0, dislike: 0 };
  function noteStats(c, outcome, listenedMs) {
    const code = OUT_CODE[outcome];
    if (code == null) return;
    stats.out.push([Date.now(), code]);
    if (stats.out.length > 400) stats.out.splice(0, stats.out.length - 400);
    const m = monthStats(monthKey());
    m.plays++; if (code === 1) m.good++;
    if (outcome === "like") m.likes++; else if (outcome === "skip") m.skips++; else if (outcome === "dislike") m.dislikes++;
    const id = c.artistUri && idOf(c.artistUri);
    if (id && id in m.newA) m.newA[id] += outcome === "like" ? 3 : code === 1 ? 1 : 0;
    const now = new Date();
    m.ms += Math.max(0, Math.min(listenedMs || 0, 20 * 60000));
    m.hours[now.getHours()]++;
    const day = m.days[now.getDate()] || (m.days[now.getDate()] = [0, 0, 0]);
    day[0]++; if (code === 1) day[1]++; if (outcome === "skip" || outcome === "dislike") day[2]++;
    const ch = settings.character || "-"; m.chars[ch] = (m.chars[ch] || 0) + 1;
    if (id) {
      const ar = m.arts[id] || (m.arts[id] = [0, 0, 0]);
      ar[0]++; if (code === 1) ar[1]++; if (outcome === "like") ar[2]++;
      if (c.artistName && !m.names[id]) m.names[id] = c.artistName;
      const ids = Object.keys(m.arts);
      if (ids.length > 400) for (const x of ids.sort((p, q) => m.arts[p][0] - m.arts[q][0]).slice(0, ids.length - 400)) if (!(x in m.newA)) { delete m.arts[x]; delete m.names[x]; }
    }
    saveLater("stats", saveStats);
  }
  function waveAccuracy() {
    const avg = (a) => a.reduce((x, o) => x + o[1], 0) / a.length * 100;
    const last = stats.out.slice(-50), now = Date.now(), wk = 7 * 86400000;
    const cur = stats.out.filter((o) => now - o[0] < wk), prev = stats.out.filter((o) => now - o[0] >= wk && now - o[0] < 2 * wk);
    return {
      acc: last.length >= 15 ? Math.round(avg(last)) : null, need: Math.max(0, 15 - last.length),
      delta: cur.length >= 10 && prev.length >= 10 ? Math.round(avg(cur) - avg(prev)) : null,
    };
  }
  function spotifyVersion() {
    const v = (Spicetify.Platform && Spicetify.Platform.version) || (/Spotify\/([\d.]+)/.exec(navigator.userAgent) || [])[1] || "";
    return String(v).slice(0, 24);
  }
  function statsForBot() {
    try {
      const { acc, delta } = waveAccuracy(), wk = Date.now() - 7 * 86400000;
      return JSON.stringify({
        a: Object.keys(artistLast).length, d: Object.keys(dislikes).length, l: waveLikes.length,
        acc, dw: delta, nw: Object.values(discovered).filter((t) => t > wk).length, p7: stats.out.filter((o) => o[0] > wk).length,
        mk: monthKey(), mn: Object.keys(stats.months[monthKey()]?.newA || {}).length,
        pk: prevMonthKey(), pn: Object.keys(stats.months[prevMonthKey()]?.newA || {}).length,
        sv: spotifyVersion(), xv: String((Spicetify.Config && Spicetify.Config.version) || "").slice(0, 16),
      });
    } catch { return "{}"; }
  }
  const fmtN = (n) => Number(n || 0).toLocaleString(UI_RU ? "ru-RU" : "en-US");

  let presets = [];
  const PRESET_KEYS = ["character", "mood", "language", "activity", "genre"];
  function loadPresets() { try { presets = (JSON.parse(lsGet(K.presets) || "[]") || []).filter((x) => x && x.name && x.s); } catch { presets = []; } }
  function savePresets() { lsSet(K.presets, JSON.stringify(presets.slice(0, 6))); }

  function artistDislikedOut(artistUri) {
    if (!artistUri || !proActive()) return false;
    const a = (dislikes[idOf(artistUri)] || []).slice().sort((x, y) => x - y), n = a.length;
    return n >= 2 && a[n - 1] - a[n - 2] <= 30 * DAY_MS && Date.now() - a[n - 1] < 14 * DAY_MS;
  }
  const bannedArtists = new Map();
  function isArtistBanned(uri) {
    const until = bannedArtists.get(uri);
    if (!until) return false;
    if (Date.now() > until) { bannedArtists.delete(uri); return false; }
    return true;
  }

  const AI_URL = "https://raw.githubusercontent.com/xoundbyte/soul-over-ai/main/dist/artists.json";
  let aiArtists = new Set();
  function loadAICache() { try { aiArtists = new Set(JSON.parse(lsGet(K.aiList) || "[]")); } catch { aiArtists = new Set(); } }
  async function refreshAIList(force) {
    try {
      const ts = parseInt(lsGet(K.aiTs) || "0", 10);
      if (!force && aiArtists.size && Date.now() - ts < 7 * 86400000) return;
      const arr = await (await fetch(AI_URL)).json();
      const ids = [];
      for (const a of Array.isArray(arr) ? arr : []) if (a && typeof a.spotify === "string" && /^[0-9A-Za-z]{22}$/.test(a.spotify) && !a.removed) ids.push(a.spotify);
      if (!ids.length) throw new Error("empty or corrupt list");
      aiArtists = new Set(ids);
      lsSet(K.aiList, JSON.stringify(ids));
      lsSet(K.aiTs, String(Date.now()));
      logEvent("AI artist list updated", aiArtists.size);
    } catch (e) { logEvent("AI artist list failed to load", String(e)); }
  }
  const isAIArtist = (uri) => !!uri && aiArtists.has(idOf(uri));

  const ARTIST_GAP = 250, ARTIST_MEM = 3000;
  let artistLast = {};
  function loadArtistHist() {
    try { artistLast = JSON.parse(lsGet(K.artistLast) || "null"); } catch { artistLast = null; }
    if (!artistLast || typeof artistLast !== "object") {
      artistLast = {};
      try {
        const old = JSON.parse(lsGet(K.artistHist) || "{}") || {};
        for (const [u, ts] of Object.entries(old)) if (Array.isArray(ts) && ts.length) {
          artistLast[idOf(u)] = [Math.max(0, playNo - Math.round((Date.now() - Math.max(...ts)) / 180000)), ts.length];
        }
        saveArtistHist();
        localStorage.removeItem(K.artistHist);
      } catch {}
    }
    let rows = Object.entries(artistLast).filter(([, v]) => Array.isArray(v) && playNo - v[0] <= ARTIST_MEM);
    if (rows.length > 4000) rows = rows.sort((a, b) => b[1][0] - a[1][0]).slice(0, 4000);
    artistLast = Object.fromEntries(rows);
  }
  function saveArtistHist() { lsSet(K.artistLast, JSON.stringify(artistLast)); }
  function noteArtistPlayed(uri, no, count) {
    if (!uri) return;
    const id = idOf(uri), v = artistLast[id];
    artistLast[id] = [Math.max(no, v ? v[0] : 0), (v ? v[1] : 0) + (count ? 1 : 0)];
  }
  function artistSince(uri) { const v = artistLast[idOf(uri || "")]; return v ? Math.max(0, playNo - v[0]) : Infinity; }
  function isSourceArtist(uri) {
    if (!waveSource) return false;
    if (!waveSource.artistSet) waveSource.artistSet = new Set(waveSource.topArtists.map((a) => a.uri));
    return waveSource.artistSet.has(uri);
  }
  const KNOWN_PLAYS = 3;
  function knownArtist(uri) { const v = artistLast[idOf(uri || "")]; return !!v && v[1] >= KNOWN_PLAYS && !isSourceArtist(uri); }
  const notForDiscover = (uri) => P.familiarIds.has(idOf(uri)) || knownArtist(uri);

  let trackHist = {};
  let playNo = 0;
  const TRACK_HIST_MAX = 9000;
  const repeatGap = () => (proActive() ? 2000 : 200);
  function loadTrackHist() {
    try { trackHist = JSON.parse(lsGet(K.trackHist) || "{}") || {}; } catch { trackHist = {}; }
    playNo = parseFloat(lsGet(K.playNo) || "0") || 0;
    const cut = Date.now() - 120 * 86400000;
    let rows = Object.entries(trackHist).filter(([, v]) => Array.isArray(v) && v[0] > cut);
    rows = rows.map(([k, v]) => [k.startsWith("spotify:track:") ? "t:" + idOf(k) : k, v]);
    if (!playNo) playNo = rows.length;
    for (const r of rows) if (r[1][2] == null) r[1][2] = Math.max(0, playNo - Math.round((Date.now() - r[1][0]) / 180000));
    if (rows.length > TRACK_HIST_MAX) rows = rows.sort((a, b) => b[1][0] - a[1][0]).slice(0, TRACK_HIST_MAX);
    trackHist = Object.fromEntries(rows);
  }
  function saveTrackHist() { lsSet(K.trackHist, JSON.stringify(trackHist)); lsSet(K.playNo, String(playNo)); }
  function songKey(c) {
    const name = String(c.name || "").toLowerCase().replace(/\([^)]*\)|\[[^\]]*\]/g, " ").split(" - ")[0]
      .replace(/\b(sped up|speed up|slowed|reverb|remaster(ed)?|radio edit|extended)\b/g, "").replace(/[^a-z0-9]/gi, "");
    return name && c.artistUri ? "k:" + idOf(c.artistUri) + "|" + name : "";
  }
  const histKey = (c) => songKey(c) || "t:" + idOf(c.uri);
  function noteTrackPlayed(c, ts, no) {
    const k = histKey(c), h = trackHist[k];
    if (no == null) no = ++playNo;
    trackHist[k] = [ts || Date.now(), (h ? h[1] : 0) + 1, no];
    if (trackHist["t:" + idOf(c.uri)] && k !== "t:" + idOf(c.uri)) delete trackHist["t:" + idOf(c.uri)];
    saveLater("trackHist", saveTrackHist);
  }
  function histOf(c) {
    const a = songKey(c) ? trackHist[songKey(c)] : null, b = trackHist["t:" + idOf(c.uri)];
    if (!a) return b || null;
    if (!b) return a;
    return a[0] >= b[0] ? a : b;
  }
  function playsSince(c) { const h = histOf(c); return h ? playNo - (h[2] ?? playNo) : Infinity; }
  let waveLikes = [];
  function loadWaveLikes() { try { waveLikes = JSON.parse(lsGet(K.waveLikes) || "[]") || []; } catch { waveLikes = []; } }
  function rememberLike(c) {
    waveLikes = [[idOf(c.uri), idOf(c.artistUri || ""), c.name || "", c.artistName || "", Date.now()],
      ...waveLikes.filter((l) => l[0] !== idOf(c.uri))].slice(0, 300);
    saveLater("waveLikes", () => lsSet(K.waveLikes, JSON.stringify(waveLikes)));
  }
  async function syncWaveLikes() {
    if (!waveLikes.length) return;
    try {
      const flags = await Spicetify.Platform.LibraryAPI.contains(...waveLikes.map((l) => TU(l[0])));
      if (!Array.isArray(flags)) return;
      const keep = waveLikes.filter((_, i) => flags[i]);
      if (keep.length === waveLikes.length) return;
      const gone = waveLikes.filter((_, i) => !flags[i]).map((l) => TU(l[0]));
      waveLikes = keep;
      lsSet(K.waveLikes, JSON.stringify(waveLikes));
      for (const u of gone) P.likedTracks.delete(u);
      if (profile) { profile.tasteAt = 0; }
      logEvent("Unliked tracks removed from the wave", gone.length);
    } catch (e) { logEvent("like check: error", String(e)); }
  }
  let playHistAt = 0;
  async function markRecentlyPlayed(force) {
    if (!force && Date.now() - playHistAt < 10 * 60000) return;
    playHistAt = Date.now();
    try {
      const api = Spicetify.Platform.PlayHistoryAPI;
      let items = [];
      if (api && api.getContents) {
        const r = await api.getContents({ limit: 500, offset: 0 });
        items = (r && (r.items || r.contents)) || [];
      }
      const now = Date.now();
      const fresh = [];
      items.forEach((x, i) => {
        if (!x || typeof x.uri !== "string" || !x.uri.startsWith("spotify:track:")) return;
        const a = x.artists && x.artists[0];
        const t = { uri: x.uri, name: x.name, artistUri: a?.uri, artistName: a?.name };
        if (!histOf(t) && !fresh.some((f) => histKey(f.t) === histKey(t))) fresh.push({ t, i });
      });
      playNo += fresh.length;
      fresh.forEach(({ t, i }, rank) => { trackHist[histKey(t)] = [now - i * 3 * 60000, 1, playNo - rank]; });
      const freshSet = new Set(fresh.map((f) => f.i));
      items.forEach((x, i) => { for (const a of (x && x.artists) || []) if (a && a.uri) noteArtistPlayed(a.uri, playNo - i, freshSet.has(i)); });
      saveLater("artistLast", saveArtistHist);
      const added = fresh.length;
      if (added) { saveLater("trackHist", saveTrackHist); logEvent("Marked as played from Spotify history", added); }
    } catch (e) { logEvent("Spotify history: error", String(e)); }
  }
  const LIKE_HALF_DAYS = 120, LIKE_FLOOR = 0.15;
  function likeWeight(at) {
    if (!at) return 0.4;
    const days = Math.max(0, (Date.now() - at) / 86400000);
    return LIKE_FLOOR + (1 - LIKE_FLOOR) * Math.pow(0.5, days / LIKE_HALF_DAYS);
  }
  const likeWeightOf = (t) => likeWeight((t && t.at) || P.likeAt.get(typeof t === "string" ? t : t && t.uri) || 0);
  function sampleLikesPreferring(list, n, ok) {
    const good = weightedSample(list.filter(ok), n, likeWeightOf);
    if (good.length >= n) return good;
    return good.concat(weightedSample(list.filter((x) => !ok(x)), n - good.length, likeWeightOf));
  }
  function recentLikes(n) {
    const out = [], seen = new Set();
    const push = (t) => { if (t.uri && !seen.has(t.uri)) { seen.add(t.uri); out.push(t); } };
    waveLikes.forEach(([id, aid, name, an, ts]) => push({ uri: TU(id), artistUri: aid ? AU(aid) : undefined, artistName: an, name,
      artistUris: aid ? [AU(aid)] : [], at: ts || 0 }));
    P.likedItems.slice(0, n).forEach(push);
    return out.slice(0, n);
  }

  let skipHist = {}; // artistId -> [ts, ...]
  const SKIP_TAU_D = 1.3;
  function loadSkipHist() {
    try { skipHist = JSON.parse(lsGet(K.skipHist) || "{}") || {}; } catch { skipHist = {}; }
    const cut = Date.now() - 5 * 86400000;
    for (const k of Object.keys(skipHist)) {
      const a = (skipHist[k] || []).filter((t) => t > cut).slice(-6);
      if (a.length) skipHist[k] = a; else delete skipHist[k];
    }
  }
  function saveSkipHist() { lsSet(K.skipHist, JSON.stringify(skipHist)); }
  function noteSkip(artistUri) {
    if (!artistUri) return;
    const id = idOf(artistUri);
    (skipHist[id] = skipHist[id] || []).push(Date.now());
    skipHist[id] = skipHist[id].slice(-6);
    saveLater("skipHist", saveSkipHist);
  }
  function forgiveSkips(artistUri, all) {
    const id = idOf(artistUri || ""), a = skipHist[id];
    if (!a || !a.length) return;
    if (all) delete skipHist[id]; else { a.shift(); if (!a.length) delete skipHist[id]; }
    saveLater("skipHist", saveSkipHist);
  }
  function skipLoad(artistUri) {
    const a = skipHist[idOf(artistUri || "")];
    if (!a || !proActive()) return 0;
    const now = Date.now();
    let m = 0;
    for (const ts of a) m += Math.exp(-(now - ts) / (SKIP_TAU_D * 86400000));
    return m;
  }
  function artistSkippedOut(artistUri) {
    const a = skipHist[idOf(artistUri || "")];
    if (!a || a.length < 3 || !proActive()) return false;
    const cut = Date.now() - 3 * 86400000;
    return a.filter((t) => t > cut).length >= 3 && skipLoad(artistUri) >= 1.5;
  }
  let quickSkips = {};
  function loadQuickSkips() {
    try { quickSkips = JSON.parse(lsGet(K.quickSkips) || "{}") || {}; } catch { quickSkips = {}; }
    const cut = Date.now() - 7 * 86400000;
    for (const k of Object.keys(quickSkips)) if (quickSkips[k] < cut) delete quickSkips[k];
  }
  function noteQuickSkip(c) {
    const now = Date.now();
    quickSkips[idOf(c.uri)] = now;
    const k = songKey(c); if (k) quickSkips[k] = now;
    saveLater("quickSkips", () => lsSet(K.quickSkips, JSON.stringify(quickSkips)));
  }
  function quickSkipped(c) {
    if (!proActive()) return false;
    const cut = Date.now() - 7 * 86400000, k = songKey(c);
    return (quickSkips[idOf(c.uri)] || 0) > cut || (!!k && (quickSkips[k] || 0) > cut);
  }
  const trackAgeH = (c) => { const h = histOf(c); return h ? (Date.now() - h[0]) / 3600000 : Infinity; };
  function replayPenalty(c) {
    const h = histOf(c);
    if (!h) return 0;
    const since = playsSince(c);
    const gap = repeatGap();
    return (3 + Math.min(h[1] - 1, 4) * 0.5) * Math.exp(-Math.max(0, since - gap) / (gap * 1.5));
  }

  // ==================================================================
  // ==================================================================
  const RECENCY = [1, 0.8, 0.65, 0.5, 0.4];
  const graphScore = new Map();
  const S = {
    active: false, starting: false, restartPending: false,
    ctx: [], head: -1, navBack: false, rebuildUntil: 0,
    history: [], played: new Set(), recentArtists: [], recentSet: new Set(), picksFamiliar: [],
    pool: new Map(), coldSeeds: [],
    skipArtist: new Map(), seedPenalty: new Map(),
    progress: new Map(), duration: new Map(),
    poolBusy: false, poolDirty: false,
    lastOutcome: "", lastRefresh: {}, lastPicks: [],
    artistPlays: new Map(), sessionStart: Date.now(), recentHits: [],
    hearted: new Set(), heartTicks: new Map(), sinceRefresh: 0, playedKeys: new Set(), queued: new Map(), headGen: 0,
    inSpotifyQueue: new Set(), tierUse: {}, feedMode: true, queueMiss: 0, skipNear: new Map(), skipStreak: 0, courseAt: 0, soundAvoid: new Map(),
  };
  function resetSession() {
    S.active = false; S.ctx = []; S.head = -1; S.navBack = false;
    S.artistPlays = new Map(); S.genreFavs = null; S.sessionStart = Date.now(); S.recentHits = []; S.hearted = new Set(); S.heartTicks = new Map(); S.sinceRefresh = 0; S.likeSeed = null; S.playedKeys = new Set(); S.queued = new Map(); S.inSpotifyQueue = new Set(); S.tierUse = {};
    S.history = []; S.played = new Set(); S.recentArtists = []; S.recentSet = new Set(); S.picksFamiliar = [];
    S.pool = new Map(); S.coldSeeds = [];
    S.skipArtist = new Map(); S.seedPenalty = new Map(); S.skipNear = new Map(); S.skipStreak = 0; S.courseAt = 0; S.soundAvoid = new Map(); S.feedMode = true; S.queueMiss = 0;
    S.lastOutcome = ""; S.lastRefresh = {}; S.lastPicks = []; S.relaxNotified = {};
  }

  function artistsOf(c) {
    const list = c.artistUris && c.artistUris.length ? c.artistUris : (c.artistUri ? [c.artistUri] : []);
    return list;
  }
  function noteRecent(uris) {
    if (!uris || !uris.length) return;
    S.recentArtists.push(uris);
    while (S.recentArtists.length > 25) S.recentArtists.shift();
    S.recentSet = new Set(S.recentArtists.flat());
  }
  const isRecentArtist = (c) => artistsOf(c).some((u) => S.recentSet.has(u));
  function fatigue(uri) {
    let f = (S.artistPlays.get(uri) || 0) * 2.5;
    const v = artistLast[idOf(uri)];
    if (v && !S.artistPlays.has(uri) && !isSourceArtist(uri)) {
      const since = Math.max(0, playNo - v[0]);
      f += 1.5 * Math.exp(-since / 250) + 0.25 * Math.min(Math.max(v[1] - 1, 0), 4) * Math.exp(-since / 800);
    }
    return f;
  }

  function sessionSeeds() {
    const listened = [];
    for (let i = S.history.length - 1; i >= 0 && listened.length < 5; i--) {
      const h = S.history[i];
      if (S.courseAt && (h.at || 0) < S.courseAt) break;
      if (h.outcome !== "skip" && h.outcome !== "dislike") listened.push(h);
    }
    listened.sort((x, y) => (y.outcome === "like") - (x.outcome === "like"));
    const seeds = listened.map((h) => h.uri);
    if (S.likeSeed && !seeds.includes(S.likeSeed)) seeds.unshift(S.likeSeed);
    seeds.length = Math.min(seeds.length, 5);
    for (const u of S.coldSeeds) { if (seeds.length >= 5) break; if (!seeds.includes(u)) seeds.push(u); }
    return seeds;
  }

  // Adds a track to the candidate pool with a source and weight.
  function addCand(t, source, seed, recency) {
    if (!t || !t.uri) return false;
    noteArtistLang(t);
    if (S.played.has(t.uri)) return false;
    let c = S.pool.get(t.uri);
    const isNew = !c;
    if (!c) { c = { ...t, sources: new Set(), recency: 0, seed: null, addedAt: Date.now() }; S.pool.set(t.uri, c); }
    c.sources.add(source);
    if (recency > c.recency) { c.recency = recency; c.seed = seed; }
    if (seed) markMoodChain(c, seed);
    if (!c.playcount) c.playcount = t.playcount || knownPlaycount.get(t.uri) || 0;
    if (!c.listeners && t.listeners) c.listeners = t.listeners;
    if (!c.artistUri && t.artistUri) { c.artistUri = t.artistUri; c.artistName = t.artistName; }
    if ((!c.artistUris || !c.artistUris.length) && t.artistUris && t.artistUris.length) c.artistUris = t.artistUris;
    return isNew;
  }
  function prunePool() {
    for (const u of [...S.pool.keys()]) if (S.played.has(u)) S.pool.delete(u);
    const seeds = new Set(sessionSeeds());
    for (const c of S.pool.values()) if (c.seed && !seeds.has(c.seed)) c.recency *= 0.6;
    const byArtist = new Map();
    for (const c of S.pool.values()) {
      const a = c.artistUri || c.uri;
      (byArtist.get(a) || byArtist.set(a, []).get(a)).push(c);
    }
    for (const list of byArtist.values()) {
      if (list.length <= 3) continue;
      list.sort((x, y) => (y.recency + y.sources.size * 0.3) - (x.recency + x.sources.size * 0.3));
      for (const c of list.slice(3)) S.pool.delete(c.uri);
    }
    if (S.pool.size > 900) {
      const old = [...S.pool.values()].sort((a, b) => a.addedAt - b.addedAt).slice(0, S.pool.size - 900);
      for (const c of old) S.pool.delete(c.uri);
    }
  }

  function artistIsRu(uri, name) {
    if (isCyrillic(name)) return true;
    const o = uri && artistLang.get(uri);
    return !!(o && o.cyr > 0);
  }
  function artistFitsLangTags(uri, name) {
    if (settings.language === "ru" && !artistIsRu(uri, name)) return false;
    if (settings.language === "foreign" && artistIsRu(uri, name)) return false;
    for (const p of hardPools()) if (!p.ids.has(idOf(uri)) && !(name && p.names.has(name.toLowerCase()))) return false;
    return true;
  }
  function artistPasses(uri, name) {
    if (!uri || isArtistBanned(uri) || (settings.blockAI && isAIArtist(uri))) return false;
    const fam = P.familiarIds.has(idOf(uri)) || (!!name && P.familiarNames.has(name.toLowerCase()));
    if (settings.character === "favorite" && !fam) return false;
    if (settings.character === "unfamiliar" && fam) return false;
    return artistFitsLangTags(uri, name);
  }
  function samplePreferring(list, n, ok) {
    const good = sampleArr(list.filter(ok), n);
    if (good.length >= n) return good;
    return good.concat(sampleArr(list.filter((x) => !ok(x)), n - good.length));
  }
  const narrow = () => !!(settings.language || settings.character || activeTags().length);

  function pickFavArtists(n) {
    const base = topArtistsNow().filter((a) => !isArtistBanned(a.uri) && !S.recentSet.has(a.uri));
    const w = (a) => a.weight + Math.max(0, affinity[a.uri] || 0);
    const out = weightedSample(base.filter((a) => artistPasses(a.uri, a.name)), n, w);
    if (out.length < n) out.push(...weightedSample(base.filter((a) => !out.includes(a)), n - out.length, w));
    return out;
  }
  const REL_BASE = 5, REL_PICK = 10;
  async function relatedSelector(stats) {
    const base = [];
    for (let i = S.history.length - 1; i >= 0 && base.length < REL_BASE; i--) {
      const h = S.history[i];
      if (h.outcome !== "skip" && h.outcome !== "dislike" && h.artistUri && !base.includes(h.artistUri)) base.push(h.artistUri);
    }
    if (base.length < REL_BASE) {
      const tops = topArtistsNow().slice(0, 20).filter((x) => !base.includes(x.uri));
      const ok = tops.filter((x) => artistFitsLangTags(x.uri, x.name));
      for (const a of weightedSample(ok.length >= 2 ? ok : tops, REL_BASE - base.length, (x) => x.weight)) base.push(a.uri);
    }
    const rels = await Promise.all(base.slice(0, REL_BASE).map(relatedArtists));
    const counts = new Map();
    rels.forEach((list) => list.forEach((u) => counts.set(u, (counts.get(u) || 0) + 1)));
    for (const [u, n] of counts) graphScore.set(u, Math.max(graphScore.get(u) || 0, n));
    let pick = [...counts.keys()].filter((u) => !S.recentSet.has(u) && !isArtistBanned(u));
    if (settings.character === "unfamiliar") pick = pick.filter((u) => !notForDiscover(u));
    const fresh = (u) => artistSince(u) >= ARTIST_GAP * 2 && dislikePenalty(u) < 1 && artistPasses(u, "") &&
      (settings.character === "popular" || (artistFame.get(u) || 0) < 3e6);
    const freshNear = (u) => fresh(u) && (P.taste.get(u) || 0) > 0;
    const chosen = samplePreferring(pick, REL_PICK, (u) => freshNear(u) || (!P.taste.size && fresh(u)));
    if (chosen.length) {
      const hop = await relatedArtists(chosen[(Math.random() * chosen.length) | 0]);
      let hop2 = hop.filter((u) => !counts.has(u) && !S.recentSet.has(u) && !isArtistBanned(u));
      if (settings.character === "unfamiliar") hop2 = hop2.filter((u) => !notForDiscover(u));
      if (settings.character === "unfamiliar" && !activeTags().length && !settings.language) {
        const far = sampleArr(hop2.filter(fresh), 3);
        far.forEach((u) => graphScore.set(u, Math.max(graphScore.get(u) || 0, 1)));
        chosen.push(...far);
      } else {
        if (P.taste.size) hop2 = hop2.filter((u) => (P.taste.get(u) || 0) > 0);
        chosen.push(...sampleArr(hop2.filter(fresh), 3));
      }
    }
    const lists = await Promise.all(chosen.map((u) => artistTracksSample(u, 2)));
    lists.forEach((list) => list.forEach((t) => { if (addCand(t, "rel", null, 0)) stats.rel++; }));
  }
  async function genreFavorites(pool) {
    const memo = S.genreFavs || (S.genreFavs = new Map());
    if (memo.has(pool.key)) return memo.get(pool.key);
    const favs = topArtistsNow().slice(0, 30).filter((a) => a.uri && !isArtistBanned(a.uri) &&
      !(settings.language === "ru" && !artistIsRu(a.uri, a.name)) && !(settings.language === "foreign" && artistIsRu(a.uri, a.name)));
    const rels = await Promise.all(favs.map((a) => relatedArtists(a.uri)));
    const out = favs.filter((a, i) => pool.ids.has(idOf(a.uri)) || rels[i].filter((r) => pool.ids.has(idOf(r))).length >= 1);
    memo.set(pool.key, out);
    return out;
  }
  async function tasteWalkSelector(stats, deep) {
    if (waveSource) return;
    const pool = hardPools().find((p) => p.key.startsWith("genre:"));
    const discover = settings.character === "unfamiliar";
    if (!pool && !discover) return;
    const langFit = (a) => !(settings.language === "ru" && !artistIsRu(a.uri, a.name)) && !(settings.language === "foreign" && artistIsRu(a.uri, a.name));
    const favs = pool ? await genreFavorites(pool) : topArtistsNow().slice(0, 30).filter((a) => a.uri && !isArtistBanned(a.uri) && langFit(a));
    if (!favs.length) return;
    const okArtist = (u) => u && !isArtistBanned(u) && !S.recentSet.has(u) && !(settings.blockAI && isAIArtist(u)) &&
      !(settings.language === "foreign" && artistIsRu(u, "")) && !(discover && notForDiscover(u));
    const narrowDiscover = discover && (activeTags().length || settings.language);
    const hops = discover ? (deep || narrowDiscover ? 5 : 4) : 2;
    const seen = new Set(favs.map((a) => a.uri));
    const levels = [];
    const liked = [];
    for (let i = S.history.length - 1; i >= 0 && liked.length < 3; i--) {
      const h = S.history[i];
      if ((h.outcome === "finished" || h.outcome === "like") && h.artistUri && !liked.includes(h.artistUri) && !isArtistBanned(h.artistUri)) liked.push(h.artistUri);
    }
    for (const l of recentLikes(30)) if (liked.length < 4 && l.artistUri && !liked.includes(l.artistUri) && !isArtistBanned(l.artistUri)) liked.push(l.artistUri);
    const fromWave = sampleArr(liked, 2);
    let front = [...fromWave, ...weightedSample(favs.filter((a) => !fromWave.includes(a.uri)), 4 - fromWave.length, (a) => a.weight || 1).map((a) => a.uri)];
    front.forEach((u) => seen.add(u));
    for (let h = 0; h < hops && front.length; h++) {
      const rels = await Promise.all(front.map(relatedArtists));
      const next = [...new Set(rels.flatMap((rel) => sampleArr(rel.filter((u) => okArtist(u) && !seen.has(u)), h ? 3 : 5)))];
      next.forEach((u) => seen.add(u));
      levels.push(next);
      front = sampleArr(next, 3);
    }
    const arts = [];
    levels.forEach((lv, h) => arts.push(...sampleArr(lv, discover ? 2 + h : (h ? 4 : 8)).map((u) => [u, h])));
    const lists = await Promise.all(arts.slice(0, 12).map(([u]) => artistTracksSample(u, 2)));
    lists.forEach((list, i) => list.forEach((t) => {
      if (settings.language === "ru" && !isRuTrack(t) && !artistIsRu(t.artistUri, t.artistName)) return;
      const isNew = addCand(t, "walk", null, 0.3);
      const c = S.pool.get(t.uri);
      if (c && pool && arts[i][1] < 2) (c.genreChain || (c.genreChain = new Set())).add(pool.key);
      if (isNew) stats.walk = (stats.walk || 0) + 1;
    }));
  }
  const radioCache = new Map();
  function radioTracks(seedUri) {
    const hit = radioCache.get(seedUri);
    if (hit && Date.now() - hit.at < MIX_TTL) return hit.p;
    const p = (async () => {
      try {
        const r = await net(() => Spicetify.CosmosAsync.get(`https://spclient.wg.spotify.com/inspiredby-mix/v2/seed_to_playlist/${seedUri}?response-format=json`), 1);
        const pl = r?.mediaItems?.[0]?.uri;
        return pl && pl.startsWith("spotify:playlist:") ? await playlistTracks(pl, 60) : [];
      } catch (e) { logEvent("Spotify radio: error", String(e)); return []; }
    })();
    radioCache.set(seedUri, { at: Date.now(), p });
    return p;
  }
  async function radioSelector(stats) {
    if (waveSource) return;
    const pool = hardPools().find((p) => p.key.startsWith("genre:"));
    const langFit = (a) => !(settings.language === "ru" && !artistIsRu(a.uri, a.name)) && !(settings.language === "foreign" && artistIsRu(a.uri, a.name));
    const favs = pool ? await genreFavorites(pool) : topArtistsNow().slice(0, 30).filter((a) => a.uri && !isArtistBanned(a.uri) && langFit(a));
    const fromWave = [];
    for (let i = S.history.length - 1; i >= 0 && fromWave.length < 3; i--) {
      const h = S.history[i];
      if ((h.outcome === "finished" || h.outcome === "like") && h.artistUri && !fromWave.includes(h.artistUri) && !isArtistBanned(h.artistUri)) fromWave.push(h.artistUri);
    }
    const seeds = [...sampleArr(fromWave, 1), ...weightedSample(favs, 2, (a) => a.weight || 1).map((a) => a.uri)].slice(0, 2);
    const lists = await Promise.all(seeds.map(radioTracks));
    lists.forEach((list) => sampleArr(list, 12).forEach((t) => {
      const isNew = addCand(t, "radio", null, 0.3);
      const c = S.pool.get(t.uri);
      if (c && pool) (c.genreChain || (c.genreChain = new Set())).add(pool.key);
      if (isNew) stats.radio = (stats.radio || 0) + 1;
    }));
  }
  function likeRadio(c) {
    if (!c || !c.uri || waveSource) return;
    radioTracks(c.uri).then((list) => {
      let n = 0;
      sampleArr(list, 15).forEach((t) => { if (t.uri !== c.uri && addCand(t, "likeRadio", c.uri, 0.6)) n++; });
      if (n) { logEvent("Radio of the liked track", { tracks: n }); refreshPool(); }
    }).catch(() => {});
  }
  const MIX_TTL = 12 * 3600000;
  let mixCache = { at: 0, fresh: [], daily: [] };
  async function loadSpotifyMixes() {
    if (Date.now() - mixCache.at < MIX_TTL) return mixCache;
    mixCache.at = Date.now();
    const own = async (q, prefix, n) => (await searchPlaylistUris(q)).filter((u) => idOf(u).startsWith(prefix)).slice(0, n);
    const [dw, rr, daily] = await Promise.all([own("Discover Weekly", "37i9dQZEVX", 1), own("Release Radar", "37i9dQZEVX", 1), own("Daily Mix", "37i9dQZF1E", 3)]);
    const tracks = async (uris) => (await Promise.all(uris.map((u) => playlistTracks(u, 60)))).flat();
    const [fresh, mixes] = await Promise.all([tracks([...new Set([...dw, ...rr])]), tracks(daily)]);
    mixCache = { at: mixCache.at, fresh, daily: mixes };
    logEvent("Spotify mixes", { fresh: fresh.length, dailyMix: mixes.length });
    return mixCache;
  }
  async function mixSelector(stats) {
    let m;
    try { m = await loadSpotifyMixes(); } catch (e) { logEvent("Spotify mixes: error", String(e)); return; }
    if (settings.character !== "favorite") sampleArr(m.fresh, 15).forEach((t) => { if (addCand(t, "mix", null, 0.3)) stats.mix++; });
    if (!settings.character || settings.character === "favorite") sampleArr(m.daily, 10).forEach((t) => { if (addCand(t, "mix", null, 0.2)) stats.mix++; });
  }
  function artistTracksSample(uri, n) { return artistOverviewTracks(uri).then((list) => sampleArr(list, n)); }

  // Source wave: a playlist's or artist's tracks become the wave's taste and anchors.
  async function loadSource(type, uri) {
    const src = { type, uri, name: "", tracks: [], topArtists: [], taste: new Map() };
    try {
      if (type === "playlist") {
        try {
          const meta = await net(() => Spicetify.Platform.PlaylistAPI.getMetadata(uri));
          src.name = (meta && (meta.name || (meta.playlist && meta.playlist.name))) || "";
        } catch (e) { logEvent("source: playlist metadata", String(e)); }
        src.tracks = await playlistTracks(uri, 500);
        if (!src.tracks.length) src.tracks = await playlistTracks(uri, 100);
      } else if (type === "artist") {
        const base = await artistOverviewTracks(uri);
        src.tracks = base.slice(0, 100);
        src.name = (base[0] && base[0].artistName) || "";
        if (!src.name) {
          try {
            const a = await net(() => Spicetify.Platform.ArtistAPI.getArtist(uri));
            src.name = (a && (a.name || (a.profile && a.profile.name))) || "";
          } catch (e) { logEvent("source: artist metadata", String(e)); }
        }
        const rel = await relatedArtists(uri).catch(() => []);
        const near = await Promise.all(sampleArr(rel, 8).map((u) => artistOverviewTracks(u).catch(() => [])));
        near.forEach((list) => sampleArr(list, 8).forEach((t) => src.tracks.push(t)));
      }
      const seen = new Set();
      src.tracks = src.tracks.filter((t) => t && t.uri && !seen.has(t.uri) && (seen.add(t.uri), true));
      const counts = new Map(), names = new Map();
      for (const t of src.tracks) {
        for (const a of artistsOf(t)) {
          counts.set(a, (counts.get(a) || 0) + 1);
          if (!names.get(a)) names.set(a, a === t.artistUri ? (t.artistName || "") : "");
        }
      }
      src.taste = counts;
      src.topArtists = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 80).map(([u]) => ({ uri: u, name: names.get(u) || "" }));
      logEvent("Source parsed", { type, name: src.name, tracks: src.tracks.length, artists: src.topArtists.length });
    } catch (e) { logEvent("source: error", String(e)); }
    return src;
  }
  const topArtistsNow = () => (waveSource ? waveSource.topArtists : P.topArtists);

  // One candidate refresh: seeds, anchors, favorites, related, radio, mixes, tags.
  async function refreshPoolOnce(opts) {
    const quick = !!(opts && opts.quick);
    const stats = { sim: 0, anchor: 0, fav: 0, rel: 0, tag: 0, liked: 0, mood: 0, mix: 0 };
    await Promise.all(oppositeKeys().map(loadTagPool));
    const seeds = sessionSeeds();
    const pools = await Promise.all(activeTags().map(loadTagPool));
    if (settings.genre && !pools.some((p) => p.key.startsWith("genre:") && p.tracks.length) && !genreWarned) {
      genreWarned = true;
      Spicetify.showNotification(`No tracks found for genre “${settings.genre}” — check the spelling or pick another`, true);
    }
    const jobs = [];
    seeds.forEach((u, i) => jobs.push(recommendByTrack(u).then((list) =>
      list.forEach((t) => { if (addCand(t, "sim", u, RECENCY[i] || 0.3)) stats.sim++; }))));
    const fits = (t) => hardFilter(t, { cooldown: true });
    for (const k of moodKeysSel()) {
      const p = tagPools.get(k);
      if (!p || !p.tracks.length) continue;
      const exact = [...p.tracks, ...comboPools().filter((cp) => cp.key.startsWith("combo:" + k + "|")).flatMap((cp) => cp.tracks)];
      samplePreferring(exact, 3, (t) => fits(t) && (t.playcount || 0) < 3e8).forEach((t) =>
        jobs.push(recommendByTrack(t.uri).then((list) =>
          list.forEach((x) => { if (addCand(x, "mood", t.uri, 0.4)) stats.mood++; }))));
    }
    if (quick) {
      pools.forEach((pool) => samplePreferring(pool.tracks, 40, fits).forEach((t) => { if (addCand(t, "tag", null, 0)) stats.tag++; }));
      if (settings.character === "favorite") sampleLikesPreferring(P.likedItems, 30, fits).forEach((t) => addCand(t, "liked", null, 0));
      await Promise.all(jobs);
      if (settings.language === "instrumental") {
        const toCheck = [...S.pool.values()].filter((c) => !lyricsKnown.has(c.uri) && hardFilter(c, { cooldown: true, lang: true }))
          .sort((a, b) => b.recency - a.recency).slice(0, 5).map((c) => c.uri);
        await Promise.all(toCheck.map((u) => checkLyrics(u)));
      }
      S.lastRefresh = { ...stats, quick: true, pool: S.pool.size };
      return;
    }
    const anchorBase = (waveSource || P.topTracks.length) ? topTracksForLang() : (P.likedItems.length ? P.likedItems : langSeedBase().map((uri) => ({ uri })));
    const anchorOk = (t) => !t.artistUri || artistFitsLangTags(t.artistUri, t.artistName);
    samplePreferring(anchorBase, 2, anchorOk).forEach((t) =>
      jobs.push(recommendByTrack(t.uri).then((list) =>
        list.forEach((x) => { if (addCand(x, "anchor", t.uri, 0.25)) stats.anchor++; }))));
    const likes = waveSource ? [] : recentLikes(100);
    const likeOk = likes.filter(anchorOk);
    weightedSample(likeOk.length ? likeOk : likes, 1, likeWeightOf).forEach((t) =>
      jobs.push(recommendByTrack(t.uri).then((list) =>
        list.forEach((x) => { if (addCand(x, "like", t.uri, 0.35)) stats.anchor++; }))));
    if (settings.character !== "unfamiliar") {
      pickFavArtists(narrow() ? 3 : 2).forEach((a) => jobs.push(artistTracksSample(a.uri, 2).then((list) =>
        list.forEach((t) => { if (addCand(t, "fav", null, 0)) stats.fav++; }))));
    }
    jobs.push(relatedSelector(stats));
    jobs.push(tasteWalkSelector(stats).catch((e) => logEvent("genre from favorites: error", String(e))));
    jobs.push(radioSelector(stats).catch((e) => logEvent("Spotify radio: error", String(e))));
    if (!waveSource) jobs.push(mixSelector(stats));
    pools.forEach((pool) => {
      const seenArt = new Set();
      let fitting = pool.tracks.filter(fits);
      const nearTaste = fitting.filter((t) => tasteOf(t) >= 0.5);
      if (pool.key.startsWith("genre:") && nearTaste.length >= 15) fitting = nearTaste;
      for (const t of weightedSample(fitting.length ? fitting : pool.tracks, 120, (x) => 0.3 + tasteOf(x))) {
        const a = t.artistUri || t.uri;
        if (seenArt.has(a)) continue;
        seenArt.add(a);
        if (addCand(t, "tag", null, 0)) stats.tag++;
        if (seenArt.size >= 15) break;
      }
      const arts = pool.artists.filter((a) => !S.recentSet.has(a.uri) && artistPasses(a.uri, a.name));
      const tasteA = (a) => (waveSource ? waveSource.taste : P.taste).get(a.uri) || 0;
      const freshA = arts.filter((a) => artistSince(a.uri) >= ARTIST_GAP * 2 && (a.core || !pool.key.startsWith("genre:")));
      weightedSample(freshA.length >= 5 ? freshA : arts, 5, (a) => 0.3 + Math.min(tasteA(a), 4)).forEach((a) =>
        jobs.push(artistTracksSample(a.uri, 2).then((list) =>
          list.forEach((t) => { if (addCand(t, "tag", null, 0)) stats.tag++; }))));
      if (pool.key.startsWith("genre:") && settings.character !== "unfamiliar") {
        const mine = arts.filter((a) => tasteA(a) > 0).sort((x, y) => tasteA(y) - tasteA(x)).slice(0, 12);
        sampleArr(mine, 5).forEach((a) => jobs.push(artistTracksSample(a.uri, 2).then((list) =>
          list.forEach((t) => { if (addCand(t, "tag", null, 0.2)) stats.tag++; }))));
      }
    });
    if (settings.character === "favorite") {
      sampleLikesPreferring(P.likedItems, 30, fits).forEach((t) => { if (addCand(t, "liked", null, 0)) stats.liked++; });
    }
    await Promise.all(jobs);
    if (settings.language === "ru" || settings.language === "foreign") {
      const unknown = [...new Set([...S.pool.values()]
        .filter((c) => c.artistUri && !isRuTrack(c) && !langChecked.has(c.artistUri))
        .sort((a, b) => (b.recency + b.sources.size * 0.3) - (a.recency + a.sources.size * 0.3))
        .map((c) => c.artistUri))].slice(0, 30);
      await Promise.all(unknown.map((a) => artistOverviewTracks(a)));
    }
    if (settings.language === "instrumental") {
      const pool = tagPools.get("lang:instrumental");
      const rank = (c) => (pool && pool.uris.has(c.uri) ? 3 : 0) +
        (pool && artistsOf(c).some((u) => pool.ids.has(idOf(u))) ? 1.5 : 0) + c.recency;
      const toCheck = [...S.pool.values()].filter((c) => !lyricsKnown.has(c.uri) && hardFilter(c, { cooldown: true, lang: true }))
        .sort((a, b) => rank(b) - rank(a)).slice(0, quick ? 5 : 12).map((c) => c.uri);
      await Promise.all(toCheck.map((u) => checkLyrics(u)));
    }
    if (settings.character !== "popular") {
      const unknownPc = [...S.pool.values()].filter((c) => !c.playcount && c.artistUri && !ovCache.has(c.artistUri));
      const arts = [...new Set(unknownPc.sort((a, b) => (b.sources.has("tag") ? 1 : 0) - (a.sources.has("tag") ? 1 : 0))
        .map((c) => c.artistUri))].slice(0, 25);
      await Promise.all(arts.map((a) => artistOverviewTracks(a)));
      for (const c of S.pool.values()) {
        if (!c.playcount) c.playcount = knownPlaycount.get(c.uri) || 0;
        if (!c.listeners && c.artistUri) c.listeners = artistFame.get(c.artistUri) || 0;
      }
    }
    const passing = [...S.pool.values()].filter((c) => hardFilter(c, { cooldown: true }));
    if (passing.length < 12) {
      let added = 0;
      const jobs2 = [];
      sampleArr(passing.map((c) => c.uri), 4).forEach((u) => jobs2.push(recommendByTrack(u).then((list) =>
        list.forEach((t) => { if (addCand(t, "walk", u, 0.5)) added++; }))));
      sampleArr([...new Set(passing.map((c) => c.artistUri).filter(Boolean))], 3).forEach((a) => jobs2.push(
        relatedArtists(a).then((rel) => {
          const ok = rel.filter((r) => settings.character !== "unfamiliar" || !notForDiscover(r));
          return Promise.all(sampleArr(ok, 2).map((u) => artistTracksSample(u, 2)));
        }).then((lists) => lists.flat().forEach((t) => { if (addCand(t, "walk", null, 0.3)) added++; }))));
      activePools().forEach((p) => sampleArr(p.tracks, 150).forEach((t) => { if (addCand(t, "tag", null, 0)) added++; }));
      if (settings.character === "unfamiliar") jobs2.push(tasteWalkSelector(stats, true).catch(() => {}));
      await Promise.all(jobs2);
      stats.expansion = added;
      logEvent("Few fitting (" + passing.length + ") — expanded", added);
    }
    prunePool();
    S.lastRefresh = { ...stats, pool: S.pool.size, seeds: seeds.length };
    logEvent("Candidates", S.lastRefresh);
  }
  async function emergencyFill() {
    const jobs = [];
    if (settings.character === "unfamiliar") jobs.push(tasteWalkSelector({}, true).catch(() => {}));
    samplePreferring(topArtistsNow(), 6, (a) => artistPasses(a.uri, a.name)).forEach((a) =>
      jobs.push(artistOverviewTracks(a.uri).then((l) => l.forEach((t) => addCand(t, "fav", null, 0)))));
    sampleArr(P.likedItems, 6).forEach((t) =>
      jobs.push(recommendByTrack(t.uri).then((l) => l.forEach((x) => addCand(x, "anchor", t.uri, 0.2)))));
    activePools().forEach((p) => p.tracks.forEach((t) => addCand(t, "tag", null, 0)));
    sampleArr(P.likedItems, 40).forEach((t) => addCand(t, "liked", null, 0));
    await Promise.all(jobs);
    logEvent("Emergency fill", { pool: S.pool.size });
  }

  function saveLastPool() {
    const usable = (c) => { try { return !S.played.has(c.uri) && hardFilter(c, { cooldown: true, artistGap: true }); } catch { return false; } };
    const all = [...S.pool.values()].sort((a, b) => (b.recency + b.sources.size * 0.3) - (a.recency + a.sources.size * 0.3));
    const items = [...all.filter(usable), ...all.filter((c) => !usable(c))]
      .slice(0, 200).map((c) => [idOf(c.uri), c.name || "", (artistsOf(c)).map(idOf).join(","), c.artistName || "",
        c.explicit ? 1 : 0, c.playcount || 0, c.listeners || 0]);
    lsSet(K.lastPool, JSON.stringify({ t: Date.now(), items }));
  }
  function loadLastPool() {
    try {
      const d = JSON.parse(lsGet(K.lastPool) || "null");
      if (!d || Date.now() - d.t > 2 * 86400000) return [];
      return d.items.map(([id, name, arts, an, ex, pc, li]) => {
        const uris = arts ? arts.split(",").map(AU) : [];
        return { uri: TU(id), name, artistUri: uris[0], artistName: an, artistUris: uris, explicit: !!ex, playcount: pc, listeners: li };
      });
    } catch { return []; }
  }
  async function refreshPool() {
    if (S.poolBusy) { S.poolDirty = true; return; }
    S.poolBusy = true;
    try {
      do { S.poolDirty = false; await refreshPoolOnce(); } while (S.poolDirty);
      saveLater("lastPool", saveLastPool);
    } catch (e) { logEvent("candidates: error", String(e && e.stack || e)); }
    finally { S.poolBusy = false; }
  }

  // Hard constraints: cooldown, language, explicit filter, bans, dislikes.
  function hardFilter(c, relax) {
    if (!c.uri || S.played.has(c.uri)) return false;
    { const k = songKey(c); if (k && (S.playedKeys.has(k) || bannedTracks.has(k))) return false; }
    if (bannedTracks.has(c.uri)) return false;
    if (c.artistUri && isArtistBanned(c.artistUri)) return false;
    if (settings.blockAI && isAIArtist(c.artistUri)) return false;
    if (settings.explicitFilter && c.explicit) return false;
    const fam = isFamiliar(c);
    if (settings.character === "favorite") {
      if (!relax.character && !fam && !P.likedTracks.has(c.uri)) return false;
    } else if (!relax.liked && P.likedTracks.has(c.uri)) return false;
    if (settings.character === "unfamiliar" && !relax.liked && (fam || P.heard.has(c.uri) || histOf(c) || artistsOf(c).some(notForDiscover))) return false;
    if (!relax.cooldown && isRecentArtist(c)) return false;
    if (!relax.cooldown && !relax.artistGap && artistsOf(c).some((a) => artistSince(a) < ARTIST_GAP && !isSourceArtist(a))) return false;
    if (!relax.character && artistSkippedOut(c.artistUri)) return false;
    if (!relax.replay && artistDislikedOut(c.artistUri)) return false;
    if (!relax.replay && (settings.character === "favorite" ? trackAgeH(c) < 4 : playsSince(c) < repeatGap())) return false;
    if (!relax.replay && quickSkipped(c)) return false;
    if (!relax.lang) {
      const ru = isRuTrack(c);
      if (settings.language === "ru" && !ru) return false;
      if (settings.language === "foreign") {
        if (ru) return false;
        if (!c.artistUri || !langChecked.has(c.artistUri)) return false;
      }
    }
    if (settings.language === "instrumental" && !instrumentalOk(c, !!relax.lang)) return false;
    // A chosen genre is never relaxed away. Mood may loosen when the wave starves; the genre may not,
    // otherwise a "drum & bass" wave quietly starts playing house once the pool thins out.
    const genrePoolsHard = hardPools().filter((p) => p.key.startsWith("genre:"));
    if (genrePoolsHard.length) {
      if (relax.tags === true || relax.tags === "any") {
        if (!genrePoolsHard.some((p) => inPool(p, c))) return false;
      } else if (!genrePoolsHard.every((p) => genreLevel(p, c) >= 1)) return false;
    }
    if (relax.tags !== true && moodIsHard()) {
      if (!relax.tags && moodLevelAll(c) < 1) return false;
      if (relax.tags === "any" && moodLevelAll(c) < 1 && !moodArtistAny(c)) return false;
    }
    if (!relax.liked && isOppositeTrack(c)) return false;
    return true;
  }

  function instrPools() { return [...tagPools.values()].filter((p) => p.key === "lang:instrumental" || p.key.endsWith("|instrumental")); }
  const inInstrMarkup = (uri) => instrPools().some((p) => p.uris.has(uri));
  function instrumentalOk(c, loose) {
    const known = lyricsKnown.get(c.uri);
    if (known === true) return false;
    if (inInstrMarkup(c.uri)) return true;
    if (known !== false) return false;
    if (loose) return true;
    return instrPools().some((p) => artistsOf(c).some((u) => p.ids.has(idOf(u))) || (c.seed && p.uris.has(c.seed)));
  }

  function popularityScore(c) {
    const pc = c.playcount || 0, li = c.listeners || 0;
    const base = pc > 0 ? pc : (li > 0 ? li * 20 : 0);
    if (base <= 0) return 0.45;
    return Math.max(0, Math.min(1, Math.log10(base) / 7));
  }
  function nicheScore(c) {
    let s = 0;
    const pc = c.playcount || 0;
    if (pc) {
      if (pc < 15000) s -= 1.5;
      else if (pc < 100000) s -= 0.3;
      else if (pc < 5e6) s += 0.5;
      else if (pc < 3e7) s -= 0.2;
      else if (pc < 1e8) s -= 0.5;
      else if (pc < 3e8) s -= 0.6;
      else s -= 0.9;
      if (settings.character === "unfamiliar" && pc > 1.5e8) s -= 0.5;
    }
    const li = c.listeners || artistFame.get(c.artistUri) || 0;
    if (pc) { if (li > 1e7) s -= 0.4; }
    else if (li > 3e7) s -= 1.0;
    else if (li > 1e7) s -= 0.6;
    return s;
  }
  function score(c) {
    let s = c.recency * 2;
    s += Math.max(0, c.sources.size - 1) * 0.6;
    s += Math.max(-6, Math.min(affinity[c.artistUri] || 0, 8)) * 0.2;
    s -= (S.skipArtist.get(c.artistUri) || 0) * 1.5;
    s -= S.skipNear.get(c.artistUri) || 0;
    s -= S.soundAvoid.get(c.uri) || 0;
    s -= dislikePenalty(c.artistUri);
    s -= Math.min(skipLoad(c.artistUri), 4) * 0.8;
    if (c.seed) s -= (S.seedPenalty.get(c.seed) || 0) * 1.2;
    const arts = artistsOf(c);
    const fat = arts.length ? Math.max(...arts.map(fatigue)) : 0;
    s -= fat * 1.5;
    if (arts.length && arts.every((a) => artistSince(a) > 400) && (tasteOf(c) > 0 || (graphScore.get(c.artistUri) || 0) > 0)) s += 1.2;
    s -= replayPenalty(c);
    if (settings.character === "popular") s += popularityScore(c) * 2.5;
    else {
      s += nicheScore(c);
      if (isMegaHit(c) && hitRecently()) s -= 2.5;
    }
    const taste = tasteOf(c);
    const near = Math.min(graphScore.get(c.artistUri) || 0, 4);
    const fam = isFamiliar(c);
    if (settings.character === "favorite") s += P.likedTracks.has(c.uri) ? 1.5 : 1;
    else if (settings.character === "unfamiliar") {
      s += taste * 1.0 + near * 0.3;
      if (!taste && !near && c.recency < 0.3) s -= 1.0;
    } else s += taste * (settings.character === "popular" ? 0.5 : 0.7) + near * 0.3;
    if (!settings.character) {
      const famRecent = S.picksFamiliar.slice(-5).filter(Boolean).length;
      if (fam) s += famRecent >= 2 ? -2 : 0.6;
    }
    const genrePools = hardPools().filter((p) => p.key.startsWith("genre:"));
    for (const p of genrePools) s += [0, 0.4, 0.7][genreLevel(p, c)];
    if (genrePools.length) {
      s += taste * 0.8;
      if (!taste && !near && !c.sources.has("walk")) s -= 1.0;
      if (c.sources.size === 1 && c.sources.has("tag") && taste < 1.5) s -= 0.8;
    }
    for (const k of moodKeysSel()) {
      const p = tagPools.get(k);
      if (!p || !p.tracks.length) continue;
      const lvl = moodLevel(c, k);
      if (lvl === 2) s += moodComboExact(c.uri, k) ? 4.0 : 3.5;
      else if (lvl === 1) s += 1.8;
      else if (inPool(p, c)) s += 0.3;
    }
    if (oppositeArtistOnly(c)) s -= 1.0;
    s += Math.random() * 1.2;
    return s;
  }
  let genreWarned = false;
  const RELAX_TIERS = [
    {}, { artistGap: true }, { cooldown: true }, { cooldown: true, tags: "any" },
    { cooldown: true, tags: "any", character: true }, { cooldown: true, tags: true, character: true },
    { cooldown: true, tags: true, character: true, adjacent: true },
    { cooldown: true, tags: true, character: true, adjacent: true, replay: true },
    { cooldown: true, tags: true, character: true, adjacent: true, replay: true, lang: true },
    { cooldown: true, tags: true, character: true, adjacent: true, replay: true, lang: true, liked: true },
  ];
  const RELAX_NOTES = { character: "character", tags: "genre/mood", lang: "language" };
  function isMegaHit(c) {
    const pc = c.playcount || 0;
    if (pc) return pc > 1e8;
    return (c.listeners || artistFame.get(c.artistUri) || 0) > 3e7;
  }
  const hitRecently = () => S.recentHits.slice(-5).some(Boolean);

  function pickNext(k, exclude, avoidArtists, maxTier, okFn) {
    const out = [];
    const deferred = [];
    const hitsOff = settings.character !== "popular";
    const taken = new Set(exclude || []);
    const arts = new Set(avoidArtists || []);
    const lastTier = Math.min(RELAX_TIERS.length - 1, maxTier == null ? 99 : maxTier);
    for (let ti = 0; ti <= lastTier && out.length < k; ti++) {
      const relax = RELAX_TIERS[ti];
      const cands = [...S.pool.values()].filter((c) => !taken.has(c.uri) && hardFilter(c, relax) && (!okFn || okFn(c)));
      if (!cands.length) continue;
      cands.forEach((c) => (c._s = score(c)));
      cands.sort((a, b) => b._s - a._s);
      const before = out.length;
      for (const c of cands) {
        if (out.length >= k) break;
        const as = artistsOf(c);
        if (!relax.adjacent && as.some((u) => arts.has(u))) continue;
        if (hitsOff && isMegaHit(c) && (hitRecently() || out.some(isMegaHit))) { deferred.push(c); continue; }
        as.forEach((u) => arts.add(u));
        taken.add(c.uri);
        out.push(c);
      }
      for (const c of deferred.splice(0)) {
        if (out.length >= k) break;
        if (taken.has(c.uri)) continue;
        taken.add(c.uri); out.push(c);
      }
      if (out.length > before) S.tierUse[ti] = (S.tierUse[ti] || 0) + out.length - before;
      if (out.length > before && ti > 0) {
        logEvent("Filled with a concession", relax);
        S.relaxNotified = S.relaxNotified || {};
        for (const key of ["character", "tags", "lang"]) {
          if (relax[key] === true && !S.relaxNotified[key]) {
            S.relaxNotified[key] = true;
          }
        }
      }
    }
    return out;
  }

  async function verifyInstrumental(picks, k, exclude, avoid) {
    if (settings.language !== "instrumental") return picks;
    for (let round = 0; picks.length; round++) {
      await Promise.all(picks.map((c) => checkLyrics(c.uri, 0)));
      const good = picks.filter((c) => instrumentalOk(c, true));
      if (good.length === picks.length || round === 3) return good;
      const taken = new Set([...(exclude || []), ...picks.map((c) => c.uri)]);
      picks = good.concat(pickNext(k - good.length, taken, avoid));
    }
    return picks;
  }

  const CTX_URI = "spotify:internal:recs:track-ilr";
  async function playCtx(index, seekMs, guard) {
    S.rebuildUntil = Date.now() + 3000;
    await dropOurQueue();
    if (guard && !guard()) { S.rebuildUntil = 0; return; }
    for (const c of S.ctx) S.queued.set(c.uri, c);
    const opts = { skipTo: { index } };
    if (seekMs > 1200) opts.seekTo = Math.floor(seekMs);
    await Spicetify.Platform.PlayerAPI.play(
      { uri: CTX_URI, pages: [{ items: S.ctx.map((c) => ({ uri: c.uri, uid: null, type: "track", provider: null })) }] },
      { featureIdentifier: "volna", referrerIdentifier: "volna" },
      opts
    );
    verifyQueue();
  }
  function verifyQueue() {
    setTimeout(() => {
      try {
        const next = (Spicetify.Queue && Spicetify.Queue.nextTracks) || [];
        const nextUri = next[0]?.contextTrack?.uri || next[0]?.uri;
        const curUri = Spicetify.Player.data?.item?.uri;
        const at = S.ctx.findIndex((c) => c.uri === curUri);
        if (at === -1) return;
        const expected = S.ctx[at + 1]?.uri;
        if (!expected || !nextUri) return;
        S.queueOk = nextUri === expected;
        if (S.queueOk) { S.queueMiss = 0; return; }
        const ours = S.queued.get(nextUri);
        if (S.feedMode && ours && !S.played.has(nextUri)) {
          S.ctx = [...S.ctx.slice(0, S.head + 1), ours, ...S.ctx.slice(S.head + 1).filter((c) => c.uri !== nextUri)];
          S.inSpotifyQueue.add(nextUri);
          S.queueOk = true;
          logEvent("Plan reconciled with the Spotify queue", { next: nextUri });
          return;
        }
        logEvent("WARNING: Spotify is playing a different list", { expected: expected, atSpotify: nextUri });
        const sig = expected + ">" + nextUri;
        if (sig !== S.lastMissSig) { S.lastMissSig = sig; S.queueMiss = (S.queueMiss || 0) + 1; }
        if (S.feedMode && S.queueMiss >= 2) {
          S.feedMode = false;
          logEvent("Spotify queue misbehaving — switching to list rebuild");
          rebuildAhead().catch(() => {});
        }
      } catch {}
    }, 1500);
  }
  async function beginTrack(c) {
    S.played.add(c.uri);
    { const k = songKey(c); if (k) S.playedKeys.add(k); }
    S.pool.delete(c.uri);
    noteRecent(artistsOf(c));
    for (const a of artistsOf(c)) S.artistPlays.set(a, (S.artistPlays.get(a) || 0) + 1);
    S.picksFamiliar.push(isFamiliar(c)); if (S.picksFamiliar.length > 20) S.picksFamiliar.shift();
    noteTrackPlayed(c);
    noteDiscovery(c);
    for (const a of artistsOf(c)) noteArtistPlayed(a, playNo, true);
    saveLater("artistLast", saveArtistHist);
    S.recentHits.push(isMegaHit(c)); if (S.recentHits.length > 20) S.recentHits.shift();
    c.wasLiked = P.likedTracks.has(c.uri) || (!heartApi && await isLiked(c.uri));
  }
  function explainPick(c) {
    return `${c.artistName || "?"} — ${c.name || idOf(c.uri)} [${[...(c.sources || [])].join("+")}] ${c._s != null ? c._s.toFixed(2) : ""}`;
  }

  function applyLike(c) {
    if (c._likeApplied) return;
    c._likeApplied = true;
    const a = c.artistUri;
    bumpAffinity(a, 2); saveAffinity(); P.likedTracks.add(c.uri);
    rememberLike(c); forgiveSkips(a, true); forgiveDislikes(a);
    P.heard.add(c.uri); if (a) P.familiarIds.add(idOf(a));
    learnTasteFromLike(a).catch(() => {});
    likeRadio(c);
  }
  // Instant like: queues two similar tracks right after the current one.
  async function onLikeNow(c) {
    if (!c || !c.uri) return;
    try {
      const list = await recommendByTrack(c.uri);
      const picks = [];
      for (const t of list) {
        if (picks.length >= 2) break;
        if (!t || !t.uri || t.uri === c.uri) continue;
        if (S.queued.has(t.uri) || S.played.has(t.uri) || S.inSpotifyQueue.has(t.uri)) continue;
        if (!hardFilter(t, { cooldown: true })) continue;
        addCand(t, "like", c.uri, 1);
        picks.push(t);
      }
      if (!picks.length) return;
      await enqueue(picks);
      logEvent("Like: similar track queued", picks.length);
    } catch (e) { logEvent("instant like: error", String(e)); }
  }
  async function queueSimilarNext() { return []; }
  async function dropOurQueue() {
    if (!S.inSpotifyQueue.size) return;
    try { await Spicetify.Platform.PlayerAPI.clearQueue(); } catch (e) { logEvent("queue clear: error", String(e)); }
    S.inSpotifyQueue.clear();
  }

  async function recordOutcome(c) {
    c._recorded = true;
    const prog = S.progress.get(c.uri) || 0;
    const dur = S.duration.get(c.uri) || 0;
    const ratio = dur ? prog / dur : 0;
    let outcome;
    if (c._disliked) outcome = "dislike";
    else if (ratio >= 0.8 || (dur && dur - prog < 15000)) outcome = "finished";
    else if (dur ? ratio < 0.5 : prog < 30000) outcome = "skip";
    else outcome = "partial";
    if (outcome !== "dislike" && !c.wasLiked && (heartApi ? S.hearted.has(c.uri) : await isLiked(c.uri))) outcome = "like";
    S.lastOutcome = outcome;
    const a = c.artistUri;
    if (outcome === "finished") { bumpAffinity(a, 0.3); forgiveSkips(a, false); }
    else if (outcome === "partial") bumpAffinity(a, 0.05);
    else if (outcome === "skip") {
      const w = prog < 10000 ? 2.5 : prog < 30000 ? 1.5 : 0.8;
      if (a) S.skipArtist.set(a, (S.skipArtist.get(a) || 0) + w);
      if (c.seed) S.seedPenalty.set(c.seed, (S.seedPenalty.get(c.seed) || 0) + w);
      bumpAffinity(a, -0.1 * w);
      noteSkip(a);
      if (prog < 30000) {
        noteQuickSkip(c);
        playNo = Math.max(0, playNo - 0.5); saveLater("trackHist", saveTrackHist);
      }
      await penalizeDirection(c, w);
    } else if (outcome === "like") applyLike(c);
    else if (outcome === "dislike") {
      bumpAffinity(a, -2); noteSkip(a); noteDislike(c);
      if (a) S.skipArtist.set(a, (S.skipArtist.get(a) || 0) + 2.5);
      await Promise.all([penalizeDirection(c, 2.5), avoidSound(c)]);
    }
    if (outcome === "finished" || outcome === "like") for (const u of artistsOf(c)) S.skipNear.delete(u);
    S.skipStreak = outcome === "skip" || outcome === "dislike" ? S.skipStreak + 1 : 0;
    if (S.skipStreak >= 2 && S.skipStreak % 2 === 0) changeCourse();
    for (const m of [S.skipArtist, S.seedPenalty, S.skipNear, S.soundAvoid]) {
      for (const [k, v] of [...m]) { const nv = v * 0.85; if (nv < 0.1) m.delete(k); else m.set(k, nv); }
    }
    saveAffinity();
    S.history.push({ uri: c.uri, artistUri: a, artistName: c.artistName, name: c.name, outcome, seed: c.seed,
      sources: [...(c.sources || [])].join("+"), at: Date.now() });
    if (S.history.length > 200) S.history.shift();
    noteStats(c, outcome, dur ? Math.min(prog, dur) : prog);
  }
  function penalizeDirection(c, w) {
    const arts = artistsOf(c).filter((u) => !isSourceArtist(u));
    if (!arts.length) return Promise.resolve();
    const apply = (rel) => {
      for (const u of (rel || []).slice(0, 20)) {
        if (arts.includes(u) || isSourceArtist(u)) continue;
        S.skipNear.set(u, Math.min((S.skipNear.get(u) || 0) + 0.4 * w, 3));
      }
    };
    const job = relatedArtists(arts[0]).then(apply).catch(() => {});
    return Promise.race([job, new Promise((r) => setTimeout(r, 300))]);
  }
  function avoidSound(c) {
    const job = recommendByTrack(c.uri).then((list) => {
      for (const t of list || []) if (t && t.uri && !isSourceArtist(t.artistUri)) S.soundAvoid.set(t.uri, Math.max(S.soundAvoid.get(t.uri) || 0, 2.5));
    }).catch(() => {});
    return Promise.race([job, new Promise((r) => setTimeout(r, 300))]);
  }
  function changeCourse() {
    S.courseAt = Date.now();
    S.likeSeed = null;
    for (const c of S.pool.values()) c.recency *= 0.3;
    coldStartSeeds(true).then((seeds) => { if (seeds && seeds.length) { S.coldSeeds = seeds; refreshPool(); } }).catch(() => {});
    logEvent("Skip streak — changing direction", { streak: S.skipStreak });
  }

  async function choosePicks(head, ahead, want, exclude) {
    const need = Math.min(2, ahead.length + want);
    const avoid = new Set([head, ...ahead].flatMap(artistsOf));
    let picks = pickNext(want, new Set([...ahead.map((c) => c.uri), ...(exclude || [])]), avoid);
    if (ahead.length + picks.length < need) {
      await refreshPool();
      const taken = new Set([...ahead, ...picks].map((c) => c.uri));
      picks = picks.concat(pickNext(want - picks.length, taken, avoid));
      if (ahead.length + picks.length < need) {
        await emergencyFill();
        picks = picks.concat(pickNext(want - picks.length, new Set([...ahead, ...picks].map((c) => c.uri)), avoid));
      }
    }
    picks = await verifyInstrumental(picks, want, new Set(ahead.map((c) => c.uri)), avoid);
    if (ahead.length + picks.length < need) {
      await refreshPool(); await emergencyFill();
      const taken = new Set([...ahead, ...picks].map((c) => c.uri));
      picks = picks.concat(await verifyInstrumental(pickNext(want - picks.length, taken, avoid), want - picks.length, taken, avoid));
    }
    return picks;
  }

  const RESERVE_SIZE = 5;
  function genreSafe(c) {
    const gp = hardPools().filter((p) => p.key.startsWith("genre:"));
    if (!gp.length) return true;
    return tasteOf(c) >= 0.5 || (graphScore.get(c.artistUri) || 0) > 0 || !!(c.sources && c.sources.has("walk"));
  }
  const both = (f, g) => (f && g ? (c) => f(c) && g(c) : f || g || null);
  const RESERVE_TIER = () => RELAX_TIERS.length - 2;
  const atFrontier = () => !!S.ctx[S.head] && Spicetify.Player.data?.item?.uri === S.ctx[S.head].uri;
  let feedBusy = false, feedAgain = false, feedTriedAt = 0;
  // Keeps the Spotify queue topped up while the wave plays.
  async function feedQueue() {
    feedTriedAt = Date.now();
    if (feedBusy) { feedAgain = true; return; }
    feedBusy = true;
    try { do { feedAgain = false; await feedOnce(); } while (feedAgain && S.active && S.feedMode); }
    catch (e) { logEvent("next-track pick: error", String(e && e.stack || e)); }
    finally { feedBusy = false; }
  }
  function feedIfEmpty() {
    if (!S.active || S.starting || !S.feedMode || feedBusy || Date.now() - feedTriedAt < 4000 || !atFrontier()) return;
    if (S.ctx.slice(S.head + 1).some((c) => S.inSpotifyQueue.has(c.uri))) return;
    feedQueue();
  }
  async function feedOnce() {
    const head = S.ctx[S.head];
    if (!head || !atFrontier()) return;
    const gen = S.headGen;
    const stale = () => gen !== S.headGen || S.ctx[S.head] !== head;
    const { queued: qList, nextUp } = await spotifyQueueState();
    if (stale()) { feedAgain = true; return; }
    const ahead = qList.filter((u) => u !== head.uri && S.queued.has(u) && !S.played.has(u)).map((u) => S.queued.get(u));
    S.inSpotifyQueue = new Set(ahead.map((c) => c.uri));
    const tail = S.ctx.slice(Math.max(0, S.head - 30), S.head);
    if (ahead.length) { S.ctx = [...tail, head, ...ahead]; S.head = tail.length; return; }
    const reserve = [...S.queued.keys()].filter((u) => !S.played.has(u));
    let picks = null;
    S.urgentPick = true;
    try {
      const careful = choosePicks(head, [], 1, reserve);
      if (settings.language === "instrumental") {
        picks = await Promise.race([careful, new Promise((r) => setTimeout(() => r(null), 1500))]);
        if (!picks) picks = pickNext(1, new Set(reserve), new Set(artistsOf(head)), undefined, (c) => lyricsKnown.get(c.uri) === false && instrumentalOk(c, true));
        if (!picks.length) picks = await careful;
      } else picks = await careful;
    } finally { S.urgentPick = false; }
    if (stale()) { feedAgain = true; return; }
    if (!picks.length) return;
    if (nextUp >= 0 && nextUp < 2 && (Spicetify.Player.getProgress?.() || 0) < 2500) {
      const ex = new Set([...reserve, ...picks.map((c) => c.uri)]);
      const spare = pickNext(RESERVE_SIZE, ex, new Set([head, ...picks].flatMap(artistsOf)), RESERVE_TIER(),
        both(settings.language === "instrumental" ? (c) => lyricsKnown.get(c.uri) === false && instrumentalOk(c, true) : null, genreSafe));
      const t3 = S.ctx.slice(Math.max(0, S.head - 30), S.head);
      S.ctx = [...t3, head, ...picks, ...spare]; S.head = t3.length;
      S.lastPicks = picks.map(explainPick);
      logEvent("List buffer refilled", { tracks: spare.length });
      try { await playCtx(S.head, Spicetify.Player.getProgress?.() || 0, () => !stale() && atFrontier()); } catch (e) { logEvent("buffer refill failed", String(e)); }
      return;
    }
    try {
      if (S.ctx.slice(S.head + 1).some((c) => S.inSpotifyQueue.has(c.uri))) return;
      if (picks.some((x) => S.queued.has(x.uri))) { feedAgain = true; return; }
      await enqueue(picks);
      if (stale()) { feedAgain = true; return; }
      const t2 = S.ctx.slice(Math.max(0, S.head - 30), S.head);
      S.ctx = [...t2, head, ...picks]; S.head = t2.length;
      S.lastPicks = picks.map(explainPick);
      verifyQueue();
      precheckLyrics();
    } catch (e) { logEvent("Spotify queue rejected the track — switching to list rebuild", String(e)); S.feedMode = false; }
  }
  function precheckLyrics() {
    if (settings.language !== "instrumental") return;
    const top = [...S.pool.values()].filter((c) => !lyricsKnown.has(c.uri) && hardFilter(c, { artistGap: true, lang: true }))
      .map((c) => [c, score(c)]).sort((a, b) => b[1] - a[1]).slice(0, 6);
    for (const [c] of top) checkLyrics(c.uri, 1).catch(() => {});
  }
  // Spotify queue. The internal addToQueue avoids the visible 'Added to queue' toast.
  async function enqueue(picks) {
    for (const x of picks) { S.queued.set(x.uri, x); S.inSpotifyQueue.add(x.uri); }
    const items = picks.map((x) => ({ uri: x.uri, uid: null }));
    const PA = Spicetify.Platform.PlayerAPI, inner = PA && PA._queue;
    try { if (inner && typeof inner.addToQueue === "function") await inner.addToQueue(items); else await PA.addToQueue(items); }
    catch (e) { for (const x of picks) { S.queued.delete(x.uri); S.inSpotifyQueue.delete(x.uri); } throw e; }
  }
  async function spotifyQueueState() {
    try {
      const q = await Spicetify.Platform.PlayerAPI.getQueue();
      const uriOf = (x) => x && (x.uri || x.contextTrack?.uri);
      const ups = Array.isArray(q && q.nextUp) ? q.nextUp.map(uriOf).filter((u) => u && S.queued.has(u) && !S.played.has(u)).length : -1;
      return { queued: ((q && q.queued) || []).map(uriOf).filter(Boolean), nextUp: ups };
    } catch { return { queued: S.ctx.slice(S.head + 1).filter((c) => S.inSpotifyQueue.has(c.uri)).map((c) => c.uri), nextUp: -1 }; }
  }

  async function rebuildAhead() {
    const head = S.ctx[S.head];
    const gen = S.headGen;
    const stale = () => gen !== S.headGen || S.ctx[S.head] !== head;
    let ahead = S.ctx.slice(S.head + 1).filter((c) => hardFilter(c, { cooldown: true }));
    const signal = ["skip", "dislike", "like"].includes(S.lastOutcome);
    if (!signal && ahead.length >= 2) return;
    if (signal) ahead = [];
    const picks = await choosePicks(head, ahead, 3 - ahead.length);
    if (stale()) { logEvent("rebuild outdated — skipping"); return; }
    const tail = S.ctx.slice(Math.max(0, S.head - 30), S.head);
    S.ctx = [...tail, head, ...ahead, ...picks];
    S.head = tail.length;
    S.lastPicks = picks.map(explainPick);
    const prog = Spicetify.Player.getProgress?.() || 0;
    try {
      await playCtx(S.head, prog + 250);
      if (stale() && S.ctx[S.head] && Spicetify.Player.data?.item?.uri !== S.ctx[S.head].uri) await playCtx(S.head);
    } catch (e) { logEvent("queue rebuild failed", String(e)); }
  }

  async function coldStartSeeds(shake) {
    if (waveSource && waveSource.tracks.length) {
      const langOk = (t) => settings.language === "ru" ? isRuTrack(t) : settings.language === "foreign" ? !isRuTrack(t) : true;
      const base = waveSource.tracks.filter(langOk);
      return sampleArr(base.length >= 3 ? base : waveSource.tracks, 5).map((t) => t.uri);
    }
    const tags = activeTags();
    if (tags.length) {
      await Promise.all(tags.map(loadTagPool));
      const hard = hardPools(), soft = softPools();
      const main = hard[0];
      if (main) {
        const hardOk = (t) => hard.every((p) => inPool(p, t));
        const langOk = (t) => settings.language === "ru" ? isRuTrack(t) : settings.language === "foreign" ? !isRuTrack(t) : true;
        let base = main.tracks.filter(hardOk);
        if (!base.length) base = main.tracks;
        const exact = [...comboPools(), ...soft].flatMap((p) => p.tracks).filter(hardOk);
        if (exact.length >= 3) base = exact;
        const inLang = base.filter(langOk);
        if (inLang.length >= 3) base = inLang;
        const favIds = new Set((await genreFavorites(main)).map((a) => idOf(a.uri)));
        const own = P.topTracks.filter((t) => t.artistUri && favIds.has(idOf(t.artistUri)) && langOk(t));
        if (own.length >= 3) {
          const pickedOwn = sampleArr(own, 5);
          pickedOwn.forEach((t) => noteRecent(artistsOf(t)));
          return pickedOwn.map((t) => t.uri);
        }
        const mine = base.filter((t) => isFamiliar(t));
        const picked = sampleArr(mine.length >= 3 && !shake ? mine : base, 5);
        picked.forEach((t) => noteRecent(artistsOf(t)));
        return picked.map((t) => t.uri);
      }
    }
    if (shake) return weightedSample(langSeedBase(), 5, likeWeightOf);
    let recent = [];
    try { recent = (await fetchTop("SHORT_TERM", "LAST_PLAYED", "SHORT_TERM", "LAST_PLAYED", 20)).tracks; } catch {}
    recent.forEach(noteArtistLang);
    if (settings.language === "ru") recent = recent.filter(isRuTrack);
    else if (settings.language === "foreign") recent = recent.filter((t) => !isRuTrack(t));
    recent.slice(0, 3).forEach((t) => noteRecent(artistsOf(t)));
    const seeds = recent.slice(0, 3).map((t) => t.uri);
    const filler = P.topTracks.length ? topTracksForLang().slice(0, 30).map((t) => t.uri) : langSeedBase();
    const langOk = (t) => settings.language === "ru" ? isRuTrack(t) : settings.language === "foreign" ? !isRuTrack(t) : true;
    for (const t of weightedSample(recentLikes(40).filter(langOk), 2, likeWeightOf)) { if (seeds.length >= 4) break; if (!seeds.includes(t.uri)) seeds.push(t.uri); }
    for (const u of sampleArr(filler, 6)) { if (seeds.length >= 5) break; if (!seeds.includes(u)) seeds.push(u); }
    return seeds;
  }

  // Wave entry point: profile, seeds, candidate stages, then queue picks.
  async function startWave(opts) {
    if (S.starting) { S.restartPending = true; return; }
    S.starting = true;
    shuffleOff();
    const t0 = Date.now();
    try {
      const before = (Spicetify.Player.data?.item?.artists || []).map((a) => a?.uri).filter(Boolean);
      const nowItem = Spicetify.Player.data?.item, nowMs = Spicetify.Player.getProgress?.() || 0;
      const keepNow = !(opts && opts.shake) && !waveSource && nowItem && typeof nowItem.uri === "string" && nowItem.uri.startsWith("spotify:track:") &&
        !S.queued.has(nowItem.uri) && nowMs > 0 && Spicetify.Player.isPlaying?.() !== false ? {
          uri: nowItem.uri, name: nowItem.name || "", artistUri: nowItem.artists?.[0]?.uri, artistName: nowItem.artists?.[0]?.name || "",
          artistUris: (nowItem.artists || []).map((a) => a?.uri).filter(Boolean), explicit: nowItem.metadata?.is_explicit === "true" } : null;
      const prevPool = [...S.pool.values()];
      const shake = !!(opts && opts.shake);
      resetSession();
      noteRecent(before);
      updateButton();
      await buildProfile(false);
      if (P.taste.size) ensureTaste().catch(() => {}); else await ensureTaste();
      [S.coldSeeds] = await Promise.all([coldStartSeeds(shake), syncRecentLikes(true), markRecentlyPlayed(true), syncWaveLikes()]);
      if (keepNow) S.coldSeeds = [keepNow.uri, ...(S.coldSeeds || []).filter((u) => u !== keepNow.uri)].slice(0, 5);
      await Promise.all(oppositeKeys().map(loadTagPool));
      if (!shake) (prevPool.length >= 30 ? prevPool : loadLastPool()).forEach((t) => addCand(t, "carry", null, 0));
      let picks = [], fast = true;
      const ALL = RELAX_TIERS.length - 1;
      const warm = tasteWalkSelector({}).catch(() => {});
      const stages = [
        async () => { await refreshPoolOnce({ quick: true }); return 4; },
        async () => { await Promise.race([warm, new Promise((r) => setTimeout(r, 1500))]); return 4; },
        async () => { fast = false; await refreshPool(); return ALL; },
        async () => { await emergencyFill(); return ALL; },
      ];
      for (const stage of stages) {
        const maxTier = await stage();
        const taken = new Set(picks.map((c) => c.uri)), avoid = new Set(picks.flatMap(artistsOf));
        const more = pickNext(3 - picks.length, taken, avoid, maxTier, fast ? genreSafe : null);
        picks = picks.concat(await verifyInstrumental(more, 3 - picks.length, taken, avoid));
        if (picks.length >= (fast ? 2 : 3)) break;
      }
      if (!picks.length) {
        Spicetify.showNotification("Drift for Spotify: Spotify isn't returning tracks — check your connection (see Diagnostics)", true);
        return;
      }
      const spare = pickNext(RESERVE_SIZE, new Set(picks.map((c) => c.uri)), new Set(picks.flatMap(artistsOf)), RESERVE_TIER(),
        both(settings.language === "instrumental" ? (c) => lyricsKnown.get(c.uri) === false && instrumentalOk(c, true) : null, genreSafe));
      let now = null;
      if (keepNow) { addCand(keepNow, "current", null, 1); now = S.pool.get(keepNow.uri); }
      S.ctx = [...(now ? [now] : []), ...picks.filter((c) => c !== now), ...spare.filter((c) => c !== now)]; S.head = 0; S.headGen = (S.headGen || 0) + 1;
      S.lastPicks = picks.map(explainPick);
      try { await Spicetify.Platform.PlayerAPI.clearQueue(); } catch (e) { logEvent("queue clear: error", String(e)); }
      await playCtx(0, now ? (Spicetify.Player.getProgress?.() || nowMs) : 0);
      S.active = true;
      await beginTrack(S.ctx[0]);
      updateButton();
      logEvent("Start", { quick: fast, ms: Date.now() - t0 });
      refreshPool();
    } catch (e) {
      logEvent("START ERROR", String(e && e.stack || e));
      Spicetify.showNotification("Drift for Spotify: something went wrong (see Diagnostics)", true);
    } finally {
      S.starting = false;
      if (S.restartPending) { S.restartPending = false; startWave(); }
    }
  }
  function stopWave() {
    S.active = false; updateButton();
    restoreShuffle();
  }
  let shuffleWas = null;
  function shuffleOff() {
    try {
      const on = typeof Spicetify.Player.getShuffle === "function" ? Spicetify.Player.getShuffle() : false;
      if (on) { shuffleWas = true; Spicetify.Player.setShuffle(false); logEvent("Shuffle disabled for the wave"); }
    } catch (e) { logEvent("shuffle: error", String(e)); }
  }
  function restoreShuffle() {
    if (!shuffleWas) return;
    shuffleWas = null;
    try { Spicetify.Player.setShuffle(true); } catch {}
  }
  function toggleWave() { if (S.active) stopWave(); else { waveSource = null; startWave(); } }
  // Starts a wave from a playlist or artist selected in the context menu.
  async function startSourceWave(type, uri) {
    if (!proActive()) { showUpsell(type === "artist" ? "Drift from an artist" : "Drift from a playlist"); return; }
    try {
      const src = await loadSource(type, uri);
      if (!src.tracks.length) { Spicetify.showNotification("Drift for Spotify: couldn't read the tracks", true); return; }
      waveSource = src;
      logEvent("Wave from source", { type, name: src.name, tracks: src.tracks.length });
      await startWave();
    } catch (e) { logEvent("wave from source: error", String(e)); Spicetify.showNotification("Drift for Spotify: something went wrong (see Diagnostics)", true); }
  }
  function clearSource() { waveSource = null; updateButton(); if (S.active) startWave(); }
  function shakeWave() { startWave({ shake: true }); }

  function onPlayerAction(e) {
    if (!e || !e.data || e.data.action !== "skipToPrevious") return;
    if (!S.active || S.starting || !S.feedMode) return;
    if ((Spicetify.Player.getProgress?.() || 0) > 3000) return;
    const at = S.ctx.findIndex((c) => c.uri === Spicetify.Player.data?.item?.uri);
    if (at <= 0) return;
    e.preventDefault();
    const extra = [...S.queued.values()].filter((c) => !S.played.has(c.uri) && !S.ctx.includes(c)).slice(0, RESERVE_SIZE);
    S.ctx = [...S.ctx, ...extra];
    playCtx(at - 1).catch((err) => logEvent("back: failed", String(err)));
  }
  let accountProduct = "";
  setTimeout(() => { try { Spicetify.Platform.ProductStateAPI.getValues().then((v) => { accountProduct = (v && (v.product || v.type)) || ""; }).catch(() => {}); } catch {} }, 3000);
  const playingContext = () => String(Spicetify.Player.data?.context?.uri || Spicetify.Player.data?.context_uri || "");
  function insertedBySpotify(item) {
    if (item && /autoplay/i.test(String(item.provider || ""))) return true;
    const ctx = playingContext();
    return !!ctx && ctx === CTX_URI;
  }
  function endedNaturally() {
    const prev = S.ctx[S.head];
    if (!prev) return false;
    const pp = S.progress.get(prev.uri) || 0, pd = S.duration.get(prev.uri) || 0;
    return pd > 0 && pd - pp < 6000;
  }
  function findTwin(item) {
    if (!item || !item.name) return -1;
    const norm = (n) => String(n || "").toLowerCase().replace(/\([^)]*\)|\[[^\]]*\]/g, " ").replace(/[\s\p{P}\p{S}]+/gu, "");
    const name = norm(item.name), art = item.artists && item.artists[0] && item.artists[0].uri;
    if (!name) return -1;
    for (let i = Math.max(0, S.head); i < Math.min(S.ctx.length, S.head + 8); i++) {
      const c = S.ctx[i];
      if (c && norm(c.name) === name && (!art || !c.artistUri || artistsOf(c).includes(art))) return i;
    }
    return -1;
  }
  async function onSongChange() {
    const cur = Spicetify.Player.data?.item?.uri;
    if (!S.active && cur && S.queued.has(cur) && !S.played.has(cur)) { S.played.add(cur); noteTrackPlayed(S.queued.get(cur)); }
    if (!S.active || S.starting) return;
    if (!cur) return;
    const it = Spicetify.Player.data?.item;
    if (cur.startsWith("spotify:ad:") || it?.type === "ad" || it?.provider === "ad" || it?.metadata?.is_advertisement === "true") return;
    let idx = S.ctx.findIndex((c) => c.uri === cur);
    if (idx === S.head) return;
    if (idx === -1) {
      const ours = S.queued.get(cur);
      if (ours && !S.played.has(cur)) { S.ctx.splice(S.head + 1, 0, ours); idx = S.head + 1; }
      else if (ours && S.feedMode) { logEvent("repeat from buffer — skipping", { track: cur }); Spicetify.Player.next(); return; }
      else if (Date.now() < S.rebuildUntil) return;
      else {
        const item = Spicetify.Player.data?.item, twin = findTwin(item);
        if (twin >= 0) {
          logEvent("Spotify swapped the track for another with the same ID — continuing", { was: S.ctx[twin].uri, now: cur });
          S.ctx[twin] = { ...S.ctx[twin], uri: cur };
          idx = twin;
        } else if ((endedNaturally() || insertedBySpotify(item)) && S.ctx[S.head + 1]) {
          S.steered = (S.steered || 0) + 1;
          S.steerTimes = (S.steerTimes || []).filter((t) => Date.now() - t < 30000).concat(Date.now());
          if (S.steerTimes.length > 3) {
            logEvent("Spotify blocks playback control — wave stopped", { times: S.steerTimes.length, source: item?.provider || "", context: playingContext() });
            Spicetify.showNotification("Drift stopped: Spotify keeps switching to its own tracks (details in Diagnostics)", true);
            S.active = false; updateButton(); restoreShuffle();
            return;
          }
          logEvent("Spotify inserted its own track — restoring the wave", { track: cur, title: item?.name || "", source: item?.provider || "", context: playingContext(), times: S.steered });
          try { await playCtx(S.head + 1, 0, () => S.active); } catch (e) { logEvent("wave restore failed", String(e)); S.active = false; updateButton(); }
          return;
        } else {
          logEvent("Spotify played a foreign track — wave stopped", { track: cur, title: item?.name || "", source: item?.provider || "", context: playingContext(), expected: S.ctx[S.head + 1]?.uri || "" });
          if (Date.now() - S.sessionStart < 60000) Spicetify.showNotification("Drift stopped: Spotify switched to another track (details in Diagnostics)", true);
          S.active = false; updateButton();
          return;
        }
      }
    }
    if (idx < S.head) { S.navBack = true; return; }
    S.inSpotifyQueue.delete(cur);
    const prev = S.ctx[S.head], wasBack = S.navBack, head = S.ctx[idx];
    S.navBack = false;
    S.head = idx; S.headGen++;
    if (!wasBack && prev && !prev._recorded) await recordOutcome(prev);
    else S.lastOutcome = "";
    if (prev && prev._likeHandled && S.lastOutcome === "like") S.lastOutcome = "";
    if (!head) return;
    const isCurrent = () => S.ctx[S.head] === head;
    if (isCurrent() && settings.blockAI && isAIArtist(head.artistUri)) { Spicetify.Player.next(); return; }
    await beginTrack(head);
    if (!isCurrent()) return;
    if (S.feedMode) await feedQueue(); else await rebuildAhead();
    maybeRefresh();
  }
  function maybeRefresh() {
    S.sinceRefresh++;
    const signal = ["skip", "dislike", "like"].includes(S.lastOutcome);
    syncRecentLikes().catch(() => {});
    markRecentlyPlayed().catch(() => {});
    if (!signal && S.sinceRefresh < 2 && passingCount() >= 25) return;
    S.sinceRefresh = 0;
    refreshPool();
  }
  function passingCount() {
    let n = 0;
    for (const c of S.pool.values()) if (hardFilter(c, { cooldown: true })) n++;
    return n;
  }

  function current() {
    const it = Spicetify.Player?.data?.item;
    if (!it) return null;
    return { uri: it.uri, artistUri: it.artists?.[0]?.uri, artistName: it.artists?.[0]?.name, name: it.metadata?.title || it.name };
  }
  let lastDislikeAt = 0;
  function dislikeCurrent() {
    const cur = current(); if (!cur) return;
    if (Date.now() - lastDislikeAt < 700) return;
    lastDislikeAt = Date.now();
    bannedTracks.add(cur.uri);
    { const k = songKey(cur); if (k) bannedTracks.add(k); }
    saveBannedTracks();
    const c = S.ctx[S.head];
    if (S.active && c && c.uri === cur.uri) c._disliked = true;
    else if (cur.artistUri) { bumpAffinity(cur.artistUri, -2); saveAffinity(); noteDislike(cur); }
    if (S.active && !S.feedMode && c && c.uri === cur.uri && S.ctx[S.head + 1]) playCtx(S.head + 1).catch(() => Spicetify.Player.next());
    else Spicetify.Player.next();
  }
  function banArtistCurrent() {
    const cur = current(); if (!cur || !cur.artistUri) return;
    bannedArtists.set(cur.artistUri, Date.now() + settings.dislikeBanMin * 60000);
    bumpAffinity(cur.artistUri, -8); saveAffinity();
    Spicetify.showNotification(`🚫 ${cur.artistName || "Artist"} removed from Drift for Spotify for ${Math.round(settings.dislikeBanMin / 60)} h`);
    Spicetify.Player.next();
  }

  window.Volna = {
    startWave, stopWave, toggleWave, shakeWave, dislikeCurrent, banArtistCurrent,
    rebuildProfile: () => buildProfile(true), getProfile: () => profile, session: S, journal,
    loadTagPool, inPool, blockerOf, getSettings: () => settings, getTaste: () => P.taste,
    clearBannedTracks: () => { bannedTracks.clear(); saveBannedTracks(); },
    startSourceWave, clearSource, getSource: () => waveSource,
    genreLevel, isPro: proActive,
    banTracks: (uris) => { (uris || []).forEach((u) => bannedTracks.add(u)); saveBannedTracks(); return bannedTracks.size; },
    bannedCount: bannedTrackCount,
    flushSaves,
    lyricsOf: (u) => lyricsKnown.get(u),
    openRecap, getStats: () => stats, getPresets: () => presets,
    scanGenres, getGenres: () => genreScan.list, canonicalGenre, genreKey,
  };

  // ==================================================================
  // UI
  // ==================================================================
  const WAVE_SVG =
    '<svg height="18" width="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round">' +
    '<path d="M3 15c3-5 6-5 9-2s6 3 9-2"/><path d="M3 20c3-5 6-5 9-2s6 3 9-2" stroke-opacity="0.5"/>' +
    '<path d="M3 10c3-5 6-5 9-2s6 3 9-2" stroke-opacity="0.5"/></svg>';
  const WAVE_ICON_16 = WAVE_SVG.replace('height="18" width="18"', 'height="16" width="16"');
  const DISLIKE_SVG =
    '<svg height="16" width="16" viewBox="0 0 24 24" fill="currentColor"><path d="M15 3H6c-.83 0-1.54.5-1.84 1.22l-3.02 7.05c-.09.23-.14.47-.14.73v2c0 1.1.9 2 2 2h6.31l-.95 4.57-.03.32c0 .41.17.79.44 1.06L9.83 23l6.59-6.59c.36-.36.58-.86.58-1.41V5c0-1.1-.9-2-2-2zm4 0v12h4V3h-4z"/></svg>';

  function q(sel) { try { return document.querySelector(sel); } catch { return null; } }
  const ICON_PLAY = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M7 5.2v13.6a1 1 0 0 0 1.5.86l11.2-6.8a1 1 0 0 0 0-1.72L8.5 4.34A1 1 0 0 0 7 5.2z"/></svg>';
  const ICON_STOP = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><rect x="5.5" y="5" width="14" height="14" rx="2.2"/></svg>';
  const ICON_SHAKE = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20 4v5h-5"/></svg>';
  function setStartLabel(btn) {
    btn.innerHTML = (S.active ? ICON_STOP : ICON_PLAY) + "<span></span>";
    btn.lastChild.textContent = S.active ? "Stop Drift for Spotify" : "Start Drift for Spotify";
  }
  function makeCtrlBtn(id, svg, title, onClick, onPress) {
    const b = document.createElement("button");
    b.id = id; b.className = "volna-ctrl-btn"; b.innerHTML = svg; b.title = title;
    if (onPress) {
      b.addEventListener("pointerdown", (e) => { if (e.button !== 0) return; e.preventDefault(); e.stopPropagation(); onPress(e); });
      b.addEventListener("click", (e) => { e.stopPropagation(); if (e.detail === 0) onPress(e); });
    } else b.addEventListener("click", (e) => { e.stopPropagation(); onClick(e); });
    return b;
  }
  function findShuffle() {
    const bar = playBar() || document;
    const back = bar.querySelector('[data-testid="control-button-skip-back"]');
    return bar.querySelector('[data-testid="control-button-shuffle"]') ||
      [...bar.querySelectorAll("button")].find((b) => /shuffl|aleator|zufall|zufäll|mélang|melang/i.test(b.getAttribute("aria-label") || "")) ||
      (back && back.parentElement && [...back.parentElement.children].find((b) => b.tagName === "BUTTON" && b !== back && !String(b.id).startsWith("volna-"))) || null;
  }
  function playBar() { return q('[data-testid="now-playing-bar"]') || q('footer') || q('.Root__now-playing-bar'); }
  function findLike() {
    const bar = playBar();
    if (!bar) return null;
    const widget = bar.querySelector('[data-testid^="now-playing-widget"]') || bar;
    const re = /liked songs|add to|save to|remove from|playlist/i;
    return [...widget.querySelectorAll("button")].find((b) => !b.id && b.getAttribute("data-testid") !== "cover-art-button" &&
      (b.getAttribute("data-testid") === "add-button" || re.test(b.getAttribute("aria-label") || ""))) || null;
  }
  function ensureWaveBtn() {
    const cur = document.getElementById("volna-wave-btn"), bar = playBar();
    const shuffle = findShuffle();
    if (cur && (!bar || bar.contains(cur)) && (!shuffle || cur.nextElementSibling === shuffle)) return true;
    if (fallbackBtn) { try { fallbackBtn.deregister(); } catch {} fallbackBtn = null; }
    if (cur && cur.isConnected) cur.remove();
    if (!shuffle || !shuffle.parentNode) return false;
    shuffle.parentNode.insertBefore(makeCtrlBtn("volna-wave-btn", WAVE_SVG, "Drift for Spotify", (e) => togglePanel(e.currentTarget)), shuffle);
    updateButton();
    return true;
  }
  function ensureDislikeBtn() {
    const bar = playBar();
    const existing = [...document.querySelectorAll("#volna-dislike-btn")];
    existing.forEach((b, i) => { if (i > 0 || !bar || !bar.contains(b)) b.remove(); });
    const like = findLike();
    const cur = document.getElementById("volna-dislike-btn");
    if (cur && (!like || cur.previousElementSibling === like)) return true;
    if (cur) cur.remove();
    const btn = makeCtrlBtn("volna-dislike-btn", DISLIKE_SVG, "Don't like this track", null, () => dislikeCurrent());
    if (like && like.parentNode) { like.parentNode.insertBefore(btn, like.nextSibling); return true; }
    const wave = document.getElementById("volna-wave-btn");
    if (wave && wave.parentNode) { wave.parentNode.insertBefore(btn, wave); return true; }
    return false;
  }
  function npvPanel() { return q('aside[aria-label*="Now playing view" i]') || q('#Desktop_PanelContainer_Id'); }
  function ensureNpvDislikeBtn() {
    const panel = npvPanel();
    const cur = document.getElementById("volna-dislike-npv");
    if (!panel) { if (cur) cur.remove(); return false; }
    const re = /liked songs|add to|save to|remove from|playlist/i;
    const like = [...panel.querySelectorAll("button")].find((b) => !b.id && re.test(b.getAttribute("aria-label") || "") &&
      !/copy|share|more/i.test(b.getAttribute("aria-label") || ""));
    if (cur && like && cur.previousElementSibling === like) return true;
    if (cur) cur.remove();
    if (!like || !like.parentNode) return false;
    like.parentNode.insertBefore(makeCtrlBtn("volna-dislike-npv", DISLIKE_SVG, "Don't like this track", null, () => dislikeCurrent()), like.nextSibling);
    return true;
  }
  const panelObs = new Map(); let injectQueued = false;
  function queueInject() {
    if (injectQueued) return;
    injectQueued = true;
    requestAnimationFrame(() => { injectQueued = false; injectButtons(); });
  }
  function watchPanels() {
    setInterval(() => {
      for (const el of [playBar(), npvPanel()]) {
        if (!el || panelObs.has(el)) continue;
        const mo = new MutationObserver(() => {
          if (!document.getElementById("volna-dislike-btn") || !document.getElementById("volna-wave-btn") ||
            (npvPanel() && !document.getElementById("volna-dislike-npv"))) queueInject();
        });
        mo.observe(el, { childList: true, subtree: true });
        panelObs.set(el, mo);
      }
      for (const [el, mo] of panelObs) if (!el.isConnected) { mo.disconnect(); panelObs.delete(el); }
    }, 1000);
  }
  function injectButtons() { try { ensureWaveBtn(); ensureDislikeBtn(); ensureNpvDislikeBtn(); } catch (e) { logEvent("buttons: error", String(e)); } }
  let fallbackTried = false, fallbackBtn = null;
  function addPlaybarFallback() {
    if (fallbackTried) return; fallbackTried = true;
    try {
      if (!document.getElementById("volna-wave-btn") && Spicetify.Playbar && Spicetify.Playbar.Button) {
        const wb = new Spicetify.Playbar.Button("Drift for Spotify", WAVE_SVG, () => togglePanel(wb.element), false, false);
        wb.element.id = "volna-wave-btn"; wb.element.classList.add("volna-ctrl-btn"); fallbackBtn = wb;
        updateButton();
      }
    } catch (e) { logEvent("fallback button: error", String(e)); }
  }
  function updateButton() {
    document.querySelectorAll("#volna-wave-btn").forEach((el) => el.classList.toggle("volna-on", S.active));
    const start = document.getElementById("volna-start");
    if (start) setStartLabel(start);
    const st = document.getElementById("volna-status");
    if (st) st.textContent = (S.active ? "Playing: " : "Off · ") + waveLabel(true);
  }

  let panelEl = null;
  function closePanel() {
    if (panelEl) { panelEl.remove(); panelEl = null; document.removeEventListener("mousedown", onDocDown, true); }
  }
  function onDocDown(e) {
    if (panelEl && !panelEl.contains(e.target) && !e.target.closest?.("#volna-wave-btn")) closePanel();
  }
  function togglePanel(anchor) {
    if (panelEl) { closePanel(); return; }
    panelEl = buildPanel();
    document.body.appendChild(panelEl);
    const r = anchor.getBoundingClientRect();
    const pw = panelEl.offsetWidth, ph = panelEl.offsetHeight;
    const left = Math.max(8, Math.min(Math.round(r.left + r.width / 2 - pw / 2), window.innerWidth - pw - 8));
    panelEl.style.left = left + "px";
    panelEl.style.top = Math.max(8, Math.round(r.top - ph - 10)) + "px";
    setTimeout(() => document.addEventListener("mousedown", onDocDown, true), 0);
  }
  function section(t) { const s = document.createElement("div"); s.className = "volna-sec"; s.textContent = t; return s; }
  function sectionRow(title, action, onAction) {
    const row = document.createElement("div"); row.className = "volna-sec volna-sec-row";
    const t = document.createElement("span"); t.textContent = title; row.appendChild(t);
    if (action) {
      const b = document.createElement("button"); b.className = "volna-link"; b.textContent = action;
      b.addEventListener("click", onAction);
      row.appendChild(b);
    }
    return row;
  }
  function chip(label, active, onClick) {
    const c = document.createElement("button");
    c.className = "volna-chip" + (active ? " on" : "");
    c.textContent = label;
    c.addEventListener("click", (e) => { e.stopPropagation(); onClick(); });
    return c;
  }
  function selectInGroup(groupEl, val) {
    [...groupEl.children].forEach((c) => c.classList.toggle("on", c.dataset.val === String(val)));
  }
  function applyLive() { saveSettings(); updateButton(); if (S.active) startWave(); }
  let chipRegistry = [];
  function labelFor(key, val) {
    const lists = { character: CHARACTERS, mood: MOODS, language: LANGS, activity: ACTIVITIES, genre: GENRES };
    return labelOf(lists[key] || [], val);
  }
  function refreshChipStates() {
    for (const r of chipRegistry) {
      const on = settings[r.key] === r.val;
      const blocker = on ? null : blockerOf(r.key, r.val);
      r.el.classList.toggle("on", on);
      r.el.classList.toggle("blocked", !!blocker);
      r.el.title = blocker ? `Doesn't go with “${labelFor(blocker[0], blocker[1])}”` : "";
    }
  }
  // ---------------- Free / Pro ----------------
  function showUpsell() {}
  function openLink(url) { if (!url) return; try { window.open(url, "_blank"); } catch {} }
  async function checkSubscription() {}
  function showProEndedModal() {}
  function trialReminder() {}

  function openRecap() {}
  function recapNotice() {}
  function recapAvailable() { return false; }
  function recapBanner() { return null; }
  function syncRecapMenu() {}
  function newerVersion(a, b) {
    const x = String(a).split(".").map(Number), y = String(b).split(".").map(Number);
    for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0; }
    return false;
  }
  let latestVersion = null;
  function noteLatest(v, note) {
    if (!/^\d+(\.\d+){0,2}$/.test(String(v)) || !newerVersion(v, VERSION)) return;
    latestVersion = String(v);
    if (lsGet(K.updateSeen) === latestVersion) return;
    lsSet(K.updateSeen, latestVersion);
    const how = EDITION === "free" ? "get it from GitHub" : "send /key to the bot";
    setTimeout(() => Spicetify.showNotification(`🆕 Drift ${latestVersion} is out — ${how}`), 6000);
  }
  async function checkFreeUpdate() {
    if (EDITION !== "free" || !UPDATE_URL) return;
    if (Date.now() - (parseInt(lsGet(K.updateAt) || "0", 10) || 0) < 20 * 3600000) return;
    lsSet(K.updateAt, String(Date.now()));
    try {
      const m = await (await fetch(UPDATE_URL, { cache: "no-store" })).json();
      const v = Array.isArray(m) ? m[0] && m[0].version : m && m.version;
      if (v) noteLatest(v);
    } catch {}
  }
  let lastPro = null;
  function onProChanged() {
    const pro = proActive();
    if (pro === lastPro) return;
    const first = lastPro === null;
    lastPro = pro;
    gateSettings();
    if (EDITION === "pro" && !pro) dropServerMarkup();
    if (EDITION === "pro") {
      const was = lsGet(K.proWas);
      lsSet(K.proWas, pro ? "1" : "0");
      if (!pro && was === "1") { if (remoteChecked || !CONFIG_URL) setTimeout(showProEndedModal, 500); else endModalPending = true; }
    }
    if (first) return;
    if (panelEl) { closePanel(); }
    updateButton();
    if (S.active) startWave();
  }
  function toggleGroup(p, title, options, key, after) {
    const sec = section(title);
    p.appendChild(sec);
    const g = document.createElement("div"); g.className = "volna-chips";
    options.forEach(([v, l, ownKey]) => {
      const k = ownKey || key;
      const c = chip(l, settings[k] === v, () => {
        const blocker = settings[k] === v ? null : blockerOf(k, v);
        if (blocker) {
          Spicetify.showNotification(`“${l}” doesn't go with “${labelFor(blocker[0], blocker[1])}” — turn that off first`);
          return;
        }
        settings[k] = settings[k] === v ? "" : v;
        if (after) after();
        refreshChipStates();
        applyLive();
      });
      c.dataset.val = v; g.appendChild(c);
      chipRegistry.push({ key: k, val: v, el: c });
    });
    p.appendChild(g);
    return g;
  }
  function presetName() {
    const parts = PRESET_KEYS.filter((k) => settings[k]).map((k) => labelFor(k, settings[k]));
    if (waveSource && waveSource.name) parts.unshift(waveSource.name);
    return (parts.join(" · ") || "My wave").slice(0, 40);
  }
  function applyPreset(pr) {
    if (!proActive()) { showUpsell("Saved waves"); return; }
    for (const k of PRESET_KEYS) settings[k] = pr.s[k] || "";
    sanitizeSettings(); saveSettings(); closePanel();
    if (pr.src && pr.src.uri) startSourceWave(pr.src.type, pr.src.uri);
    else { waveSource = null; startWave(); }
  }
  function presetsBlock(p) {
    const sec = section("My waves");
    p.appendChild(sec);
    const g = document.createElement("div"); g.className = "volna-chips";
    presets.forEach((pr) => {
      const c = chip(pr.name, false, () => applyPreset(pr));
      const x = document.createElement("span"); x.className = "volna-chip-x"; x.textContent = "✕"; x.title = "Delete";
      x.addEventListener("click", (e) => { e.stopPropagation(); presets = presets.filter((q) => q !== pr); savePresets(); c.remove(); });
      c.appendChild(x); g.appendChild(c);
    });
    if (presets.length < 6) {
      const add = chip("＋ " + "Save current", false, () => {
        if (!proActive()) { showUpsell("Saved waves"); return; }
        if (g.nextSibling && g.nextSibling.classList?.contains("volna-preset-name")) return;
        const inp = document.createElement("input"); inp.className = "volna-input volna-preset-name"; inp.value = presetName(); inp.maxLength = 40;
        inp.placeholder = "Name (Enter to save)";
        inp.addEventListener("keydown", (e) => {
          e.stopPropagation();
          if (e.key === "Escape") inp.remove();
          if (e.key !== "Enter" || !inp.value.trim()) return;
          presets.push({ name: inp.value.trim(), s: Object.fromEntries(PRESET_KEYS.map((k) => [k, settings[k] || ""])),
            src: waveSource ? { type: waveSource.type, uri: waveSource.uri, name: waveSource.name } : null });
          savePresets(); closePanel(); openSettings();
          Spicetify.showNotification("Wave saved");
        });
        g.after(inp); inp.focus(); inp.select();
      });
      add.classList.add("volna-chip-add");
      g.appendChild(add);
    }
    p.appendChild(g);
  }
  // Settings panel: wave controls, filters, saved waves, footer actions.
  function buildPanel() {
    chipRegistry = [];
    const pro = proActive();
    const p = document.createElement("div");
    p.className = "volna-panel volna-settings";
    p.addEventListener("click", (e) => e.stopPropagation());

    // Settings shell: title bar, section list on the left, one page on the right.
    const head = document.createElement("div"); head.className = "volna-set-head";
    const title = document.createElement("h2"); title.className = "volna-set-title"; title.textContent = "Settings";
    const closeX = document.createElement("button"); closeX.className = "volna-set-close"; closeX.type = "button";
    closeX.setAttribute("aria-label", "Close settings"); closeX.textContent = "✕";
    closeX.addEventListener("click", () => closePanel());
    head.appendChild(title); head.appendChild(closeX);
    p.appendChild(head);

    const body = document.createElement("div"); body.className = "volna-set-body";
    const nav = document.createElement("nav"); nav.className = "volna-set-nav";
    const main = document.createElement("div"); main.className = "volna-set-main";
    body.appendChild(nav); body.appendChild(main);
    p.appendChild(body);

    const pages = {};
    const pageOrder = [["wave", "Wave"], ["filters", "Filters"], ["genres", "Genres"], ["saved", "Saved waves"], ["actions", "Actions"]];
    pageOrder.forEach(([id, label]) => {
      const page = document.createElement("div");
      page.className = "volna-set-page"; page.dataset.page = id;
      main.appendChild(page);
      pages[id] = page;
      const b = document.createElement("button");
      b.type = "button"; b.className = "volna-set-nav-item"; b.textContent = label; b.dataset.page = id;
      b.addEventListener("click", () => showPage(id));
      nav.appendChild(b);
    });
    function showPage(id) {
      pageOrder.forEach(([pid]) => { pages[pid].style.display = pid === id ? "" : "none"; });
      [...nav.children].forEach((b) => b.classList.toggle("active", b.dataset.page === id));
    }
    showPage("wave");
    const pageWave = pages.wave, pageFilters = pages.filters, pageGenres = pages.genres,
          pageSaved = pages.saved, pageActions = pages.actions;

    const st = document.createElement("div"); st.id = "volna-status"; st.className = "volna-status";
    st.textContent = (S.active ? "Playing: " : "Off · ") + waveLabel(true);
    pageWave.appendChild(st);
    if (waveSource) {
      const sr = document.createElement("div"); sr.className = "volna-src";
      const lab = document.createElement("span"); lab.className = "volna-src-name";
      lab.textContent = (waveSource.type === "artist" ? "Artist: " : "Playlist: ") + (waveSource.name || "…");
      lab.title = waveSource.name || "";
      const x = document.createElement("button"); x.className = "volna-src-x"; x.textContent = "✕"; x.title = "Back to regular Drift for Spotify";
      x.addEventListener("click", () => { clearSource(); closePanel(); });
      sr.appendChild(lab); sr.appendChild(x); pageWave.appendChild(sr);
    }

    const banner = recapBanner();
    if (banner) pageWave.appendChild(banner);

    const row = document.createElement("div"); row.className = "volna-row";
    const start = document.createElement("button");
    start.id = "volna-start"; start.className = "volna-start";
    setStartLabel(start);
    start.addEventListener("click", () => toggleWave());
    const shake = document.createElement("button");
    shake.className = "volna-shake"; shake.innerHTML = ICON_SHAKE; shake.title = "Shake up — new direction";
    shake.addEventListener("click", () => shakeWave());
    row.appendChild(start); row.appendChild(shake);
    pageWave.appendChild(row);
    if (pro) presetsBlock(pageSaved);

    if (pro) toggleGroup(pageFilters, "Activity", ACTIVITIES, "activity");
    toggleGroup(pageFilters, "Character", CHARACTERS, "character");
    if (pro) {
      if (UI_RU) {
        toggleGroup(pageFilters, "By mood", MOODS, "mood");
        toggleGroup(pageFilters, "By language", LANGS, "language");
      } else {
        toggleGroup(pageFilters, "Mood", [...MOODS, ["instrumental", "Instrumental", "language"]], "mood");
      }

      // Presets only. Custom genres live in "Your genres" below — one input, one list.
      const genreGroup = toggleGroup(pageGenres, "Genre", GENRES, "genre");

      const names = genreNames();
      pageGenres.appendChild(sectionRow("Your genres", names.length ? "Rescan" : "Scan my genres", async (e) => {
        e.stopPropagation();
        const btn = e.currentTarget;
        btn.textContent = "Scanning…"; btn.disabled = true;
        const list = await scanGenres(true).catch(() => []);
        Spicetify.showNotification(list.length
          ? `Your genres: ${list.length} found`
          : `No genre tags for ${genreSrc.artists} artists (Spotify ${genreSrc.apiErr} err, GraphQL ${genreSrc.gqlErr} err, stats.fm ${genreSrc.statsErr} err) — add one by hand`,
        !list.length);
        closePanel(); openSettings();
      }));

      const mine = document.createElement("div"); mine.className = "volna-chips";
      names.forEach((name) => {
        const val = genreKey(name) || name.toLowerCase();
        const c = chip(name, settings.genre === val, () => {
          settings.genre = settings.genre === val ? "" : val;
          // Choosing a scanned genre pins it: it survives the next rescan.
          if (settings.genre && !myGenres.includes(name)) { myGenres = [...myGenres, name]; saveMyGenres(); }
          selectInGroup(genreGroup, settings.genre);
          applyLive();
          closePanel(); openSettings();
        });
        if (myGenres.includes(name)) {
          const x = document.createElement("span"); x.className = "volna-chip-x"; x.textContent = "✕"; x.title = "Remove";
          x.addEventListener("click", (ev) => {
            ev.stopPropagation();
            myGenres = myGenres.filter((g) => g !== name);
            saveMyGenres(); closePanel(); openSettings();
          });
          c.appendChild(x);
        }
        mine.appendChild(c);
      });
      const add = chip("＋ Add genre", false, () => {
        if (mine.querySelector(".volna-input")) return;
        const inp = document.createElement("input");
        inp.className = "volna-input"; inp.placeholder = "Genre name (Enter to save)";
        inp.addEventListener("keydown", (ev) => {
          ev.stopPropagation();
          if (ev.key === "Escape") inp.remove();
          if (ev.key !== "Enter" || !inp.value.trim()) return;
          const v = inp.value.trim();
          myGenres = [...new Set([...myGenres, v])];
          saveMyGenres(); closePanel(); openSettings();
        });
        mine.after(inp); inp.focus(); inp.select();
      });
      add.classList.add("volna-chip-add");
      mine.appendChild(add);
      pageGenres.appendChild(mine);

      if (!names.length && (P.topArtists || []).length && Date.now() - genreScan.at > 10 * 60000) {
        // First open after a profile exists: fill the scanned half in the background, once.
        scanGenres().then(() => { if (genreScan.list.length && panelEl) { closePanel(); openSettings(); } }).catch(() => {});
      }
    }
    refreshChipStates();

    const check = (label, key) => {
      const r2 = document.createElement("label"); r2.className = "volna-exrow";
      const box = document.createElement("input"); box.type = "checkbox"; box.checked = !!settings[key];
      box.addEventListener("change", () => { settings[key] = box.checked; applyLive(); });
      r2.appendChild(box); r2.appendChild(document.createTextNode(" " + label));
      pageFilters.appendChild(r2);
    };
    check("No AI tracks", "blockAI");
    check("Skip explicit", "explicitFilter");

    const foot = document.createElement("div"); foot.className = "volna-foot";
    if (latestVersion) {
      const upd = document.createElement("button"); upd.className = "volna-link volna-up";
      upd.textContent = `🆕 Update to ${latestVersion} →`;
      upd.title = EDITION === "free" ? "The new version is on the Drift GitHub page" : "The bot will send you the new file";
      upd.addEventListener("click", () => openLink(EDITION === "free" ? (REPO_URL || "https://spicetify.app") : BOT_KEY_URL));
      foot.appendChild(upd);
    }
    const rb = document.createElement("button"); rb.className = "volna-link"; rb.textContent = "Rebuild taste";
    rb.addEventListener("click", async () => { try { await buildProfile(true); Spicetify.showNotification("Taste rebuilt"); } catch {} });
    foot.appendChild(rb);
    pageActions.appendChild(foot);
    return p;
  }
  function openSettings() {
    const a = document.getElementById("volna-wave-btn");
    if (a) togglePanel(a); else Spicetify.showNotification("Drift for Spotify button isn't ready yet — restart Spotify", true);
  }

  // Diagnostics report: build, settings, profile, tags, queue, journal.
  function openDiagnostics() {
    const wrap = document.createElement("div"); wrap.className = "volna-box";
    const report = {
      version: VERSION,
      environment: (() => { try { return { spotify: Spicetify.Platform?.version || "?", spicetify: Spicetify.Config?.version || "?",
        account: accountProduct || "?", shuffle: typeof Spicetify.Player.getShuffle === "function" ? Spicetify.Player.getShuffle() : "?",
        context: playingContext() || "—", extensions: (Spicetify.Config?.extensions || []).join(", ") || "—" }; } catch { return "?"; } })(),
      build: EDITION,
      settings: settings,
      wave: S.active ? "playing" : "off",
      ourQueue: S.queueOk === undefined ? "not checked yet" : (S.queueOk ? "yes" : "NO — Spotify overrides the list"),
      profile: profile ? {
        built: new Date(profile.builtAt).toLocaleString(),
        likes: P.likedTracks.size, familiarArtists: P.familiarIds.size, heardTracks: P.heard.size,
        spotifyHistory: !!profile.historyOk,
        topTracks: P.topTracks.length, tasteNeighborhood: P.taste.size,
        topArtistsList: P.topArtists.slice(0, 12).map((a) => a.name || idOf(a.uri)),
      } : "not built yet",
      tags: [...tagPools.values()].map((p) => `${p.key}: ${p.tracks.length} tracks of ${p.playlists} playlists`),
      candidates: S.lastRefresh,
      lastPicks: S.lastPicks,
      session: S.history.slice(-15).map((h) => `${h.outcome} · ${h.artistName || "?"} — ${h.name || ""} [${h.sources}]`),
      graphql: gqlStats,
      bannedTracks: bannedTrackCount(), dislikedArtists: Object.keys(dislikes).length, aiArtists: aiArtists.size,
      memory: storageUsage(),
      build: { pro: !!BUILD.key, buyer: BUILD.buyer || "—", server: CONFIG_URL ? (remote.ok ? "settings received " + new Date(remote.at).toLocaleString() : "no response: " + remote.reason) : "not set" },
      cache: { artists: Object.keys(artistDisk).length, lyrics: Object.keys(lyricsDisk).length,
        sizeKb: Math.round([K.artists, K.lyrics, K.lastPool, K.trackHist].reduce((n, k) => n + (lsGet(k) || "").length, 0) / 1024) },
      network: { concurrent: netActive, queued: netQ[0].length + netQ[1].length },
    };
    const text = "== REPORT ==\n" + JSON.stringify(report, null, 2) + "\n\n== JOURNAL ==\n" + (journal.join("\n") || "(empty)");
    wrap.innerHTML = '<button id="v-copy">📋 ' + "Copy" + '</button><button id="v-tags">♻ ' + "Refresh tags" +
      '</button><button id="v-cache">🧹 ' + "Clear cache" + '</button><pre id="v-rep"></pre>';
    wrap.querySelector("#v-rep").textContent = text;
    wrap.querySelector("#v-copy").addEventListener("click", async () => {
      try { await Spicetify.Platform.ClipboardAPI.copy(text); Spicetify.showNotification("Copied"); }
      catch { try { await navigator.clipboard.writeText(text); Spicetify.showNotification("Copied"); } catch { Spicetify.showNotification("Select the text manually", true); } }
    });
    wrap.querySelector("#v-tags").addEventListener("click", () => {
      for (const k of Object.keys(TAG_QUERIES)) lsSet(K.tagPrefix + k, "");
      tagPools.clear();
      Spicetify.showNotification("Tags reset — they'll reload on next start");
    });
    wrap.querySelector("#v-cache").addEventListener("click", () => {
      pendingSaves.delete("artists"); pendingSaves.delete("lyrics"); pendingSaves.delete("lastPool");
      artistDisk = {}; lyricsDisk = {};
      for (const k of [K.artists, K.lyrics, K.lastPool]) lsSet(k, "");
      ovCache.clear(); relCache.clear(); lyricsReq.clear(); lyricsKnown.clear();
      Spicetify.showNotification("Cache cleared — data will reload");
    });
    Spicetify.PopupModal.display({ title: "Drift for Spotify — Diagnostics", content: wrap, isLarge: true });
  }

  function registerSourceMenu() {
    const CM = Spicetify.ContextMenu;
    if (!CM || !CM.Item) { logEvent("context menu unavailable"); return; }
    if (EDITION === "free") return;
    const typeOf = (uri) => {
      const U = Spicetify.URI;
      try {
        if (U.isPlaylistV1OrV2 ? U.isPlaylistV1OrV2(uri) : /:playlist:/.test(uri)) return "playlist";
        if (U.isArtist ? U.isArtist(uri) : /:artist:/.test(uri)) return "artist";
      } catch {}
      return /:playlist:/.test(uri) ? "playlist" : /:artist:/.test(uri) ? "artist" : null;
    };
    const one = (uris) => uris && uris.length === 1 ? typeOf(uris[0]) : null;
    new CM.Item("Start Drift", (uris) => startSourceWave("playlist", uris[0]), (uris) => one(uris) === "playlist", WAVE_ICON_16).register();
    new CM.Item("Start Drift", (uris) => startSourceWave("artist", uris[0]), (uris) => one(uris) === "artist", WAVE_ICON_16).register();
  }

  let diagMenu = null, diagMenuOn = false;
  // Injects the playbar button, registers menus and shortcuts, installs styles.
  function initUI() {
    injectButtons();
    setInterval(injectButtons, 1500);
    watchPanels();
    setTimeout(addPlaybarFallback, 4000);
    try {
      syncRecapMenu();
      diagMenu = new Spicetify.Menu.Item("Drift for Spotify — Diagnostics", false, openDiagnostics);
      diagMenu.register(); diagMenuOn = true;
    } catch (e) { logEvent("menu: error", String(e)); }
    try { registerSourceMenu(); } catch (e) { logEvent("context menu: error", String(e)); }
    try {
      Spicetify.Keyboard?.registerShortcut?.({ key: "j", ctrl: true, alt: true }, () => dislikeCurrent());
      Spicetify.Keyboard?.registerShortcut?.({ key: "k", ctrl: true, alt: true }, () => banArtistCurrent());
    } catch {}
    const style = document.createElement("style");
    style.textContent = `
      .volna-ctrl-btn{background:transparent;border:none;color:var(--spice-subtext,#b3b3b3);cursor:pointer;display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;padding:0;border-radius:50%;flex:none;}
      .volna-ctrl-btn:hover{color:var(--spice-text,#fff);}
      .volna-ctrl-btn.volna-on{color:#1ed760;}
      .volna-panel{position:fixed;z-index:9999;width:340px;max-width:92vw;max-height:80vh;overflow-y:auto;background:#181818;border:1px solid rgba(255,255,255,.12);border-radius:12px;padding:14px;box-shadow:0 16px 48px rgba(0,0,0,.6);color:#fff;font-size:13px;box-sizing:border-box;}
  .volna-settings{width:760px;max-width:94vw;max-height:86vh;display:flex;flex-direction:column;gap:0;padding:0;overflow:hidden;background:#14161c;border-radius:14px;border-color:rgba(255,255,255,.08);}
  .volna-set-head{display:flex;align-items:center;justify-content:space-between;padding:16px 20px 10px;}
  .volna-set-title{margin:0;font-size:20px;font-weight:800;letter-spacing:-.02em;color:#5cf2a8;}
  .volna-set-close{background:transparent;border:0;color:#cfd6e2;font-size:16px;cursor:pointer;padding:4px 8px;border-radius:6px;}
  .volna-set-close:hover{background:rgba(255,255,255,.08);}
  .volna-set-body{display:grid;grid-template-columns:190px minmax(0,1fr);min-height:0;flex:1 1 auto;}
  .volna-set-nav{display:flex;flex-direction:column;gap:2px;padding:6px 10px 16px;border-right:1px solid rgba(255,255,255,.07);overflow-y:auto;}
  .volna-set-nav-item{background:transparent;border:0;border-radius:8px;text-align:left;padding:9px 12px;font-size:13px;font-weight:600;color:#8b93a3;cursor:pointer;}
  .volna-set-nav-item:hover{background:rgba(255,255,255,.06);color:#eef1f6;}
  .volna-set-nav-item.active{background:rgba(255,255,255,.08);color:#eef1f6;}
  .volna-set-main{min-width:0;overflow-y:auto;padding:6px 20px 20px;}
  .volna-set-page .volna-sec{margin-top:10px;font-size:14px;font-weight:700;color:#eef1f6;border-top:0;padding-top:0;}
  .volna-set-page .volna-sec:first-child{margin-top:0;}
  .volna-set-main .volna-sec{border-top:1px solid rgba(255,255,255,.08);padding-top:12px;}
  .volna-set-main .volna-status{font-size:12px;opacity:.75;margin-bottom:10px;}
  .volna-set-main .volna-row{display:flex;gap:8px;align-items:center;margin-bottom:10px;}
  .volna-set-main .volna-foot{border-top:1px solid rgba(255,255,255,.08);margin-top:12px;padding-top:12px;display:flex;gap:10px;flex-wrap:wrap;}
  .volna-set-main .volna-exrow{display:flex;align-items:center;gap:8px;padding:6px 0;}
      .volna-status{font-size:12px;opacity:.7;margin-bottom:10px;line-height:1.4;overflow-wrap:anywhere;}
      .volna-src{display:flex;align-items:center;gap:8px;margin:-4px 0 10px;padding:6px 6px 6px 10px;border-radius:8px;background:rgba(255,255,255,.07);}
      .volna-src-name{flex:1;min-width:0;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
      .volna-src-x{flex:none;width:24px;height:24px;border:none;border-radius:50%;background:transparent;color:#fff;opacity:.7;cursor:pointer;font-size:12px;}
      .volna-src-x:hover{opacity:1;background:rgba(255,255,255,.12);}
      .volna-row{display:flex;gap:8px;}
      .volna-start{flex:1;padding:10px;border:none;border-radius:999px;background:#1ed760;color:#000;font-weight:700;cursor:pointer;font-size:14px;}
      .volna-shake{width:44px;border:1px solid rgba(255,255,255,.25);border-radius:999px;background:transparent;color:#fff;cursor:pointer;font-size:16px;display:inline-flex;align-items:center;justify-content:center;}
      .volna-shake:hover{border-color:#fff;}
      .volna-start{display:inline-flex;align-items:center;justify-content:center;gap:8px;}
      .volna-start svg{display:block;flex:none;}
      .volna-sec{margin:14px 0 6px;font-weight:700;opacity:.7;font-size:11px;text-transform:uppercase;letter-spacing:.05em;}
      .volna-sec-row{display:flex;align-items:baseline;justify-content:space-between;gap:8px;}
      .volna-sec-row .volna-link{font-size:11px;font-weight:600;text-transform:none;letter-spacing:0;opacity:.95;}
      .volna-chips{display:flex;flex-wrap:wrap;gap:6px;}
      .volna-chip{padding:6px 12px;border-radius:999px;border:1px solid rgba(255,255,255,.18);background:transparent;color:#fff;cursor:pointer;font-size:12px;}
      .volna-chip:hover{border-color:#fff;}
      .volna-chip.on{background:#1ed760;color:#000;border-color:#1ed760;font-weight:700;}
      .volna-chip.blocked{opacity:.3;cursor:not-allowed;}
      .volna-chip.blocked:hover{border-color:rgba(255,255,255,.18);}
      .volna-chip.locked{opacity:.45;}
      .volna-chip.locked:hover{opacity:.8;border-color:#1ed760;}
      .volna-pro{display:inline-block;margin-left:6px;padding:1px 6px;border-radius:999px;background:#1ed760;color:#000;font-size:9px;letter-spacing:.04em;vertical-align:1px;opacity:1;}
      .volna-up{margin-left:auto;font-weight:700;}
      .volna-input{width:100%;margin-top:8px;padding:7px 10px;border-radius:8px;border:1px solid rgba(255,255,255,.18);background:#121212;color:#fff;box-sizing:border-box;}
      .volna-exrow{display:flex;align-items:center;gap:8px;margin-top:12px;cursor:pointer;}
      .volna-foot{display:flex;gap:14px;margin-top:14px;border-top:1px solid rgba(255,255,255,.1);padding-top:10px;}
      .volna-link{background:none;border:none;color:#1ed760;cursor:pointer;font-size:12px;padding:0;}
      .volna-box pre{white-space:pre-wrap;word-break:break-word;background:#0a0a0a;border:1px solid #333;border-radius:8px;padding:12px;max-height:48vh;overflow:auto;font-size:11px;line-height:1.5;}
      .volna-box button{padding:7px 16px;border-radius:999px;border:none;background:#1ed760;color:#000;font-weight:700;cursor:pointer;margin-right:8px;}
      .volna-box button.volna-btn2{background:transparent;color:#fff;border:1px solid rgba(255,255,255,.3);}
      .volna-end p{margin:0 0 10px;line-height:1.5;font-size:14px;}
      .volna-end-btns{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px;}
      .volna-chip-x{margin-left:7px;opacity:.5;font-size:10px;}
      .volna-chip-x:hover{opacity:1;}
      .volna-chip-add{border-style:dashed;}
      .volna-foot{flex-wrap:wrap;row-gap:6px;}
      .drw-ov{position:fixed;inset:0;z-index:100000;background:rgba(0,0,0,.86);display:flex;align-items:center;justify-content:center;}
      .drw-frame{position:relative;height:min(88vh,860px);aspect-ratio:9/16;border-radius:18px;overflow:hidden;color:#fff;cursor:pointer;user-select:none;box-shadow:0 30px 80px rgba(0,0,0,.6);transition:background .4s;}
      .drw-bars{position:absolute;top:12px;left:12px;right:12px;display:flex;gap:4px;z-index:2;}
      .drw-bar{flex:1;height:3px;border-radius:2px;background:rgba(255,255,255,.35);overflow:hidden;}
      .drw-bar i{display:block;height:100%;width:0;background:#fff;}
      @keyframes drw-fill{from{width:0}to{width:100%}}
      .drw-x{position:absolute;top:24px;right:14px;z-index:3;width:32px;height:32px;border:none;border-radius:50%;background:rgba(0,0,0,.25);color:#fff;font-size:14px;cursor:pointer;}
      .drw-demo{position:absolute;top:30px;left:16px;z-index:3;font-size:11px;padding:2px 8px;border-radius:999px;background:rgba(0,0,0,.35);}
      .drw-stage{position:absolute;inset:0;}
      .drw-slide{position:absolute;inset:0;padding:70px 28px 36px;display:flex;flex-direction:column;justify-content:center;gap:6px;animation:drw-in .5s ease-out;}
      .drw-center{align-items:center;text-align:center;}
      @keyframes drw-in{from{opacity:0;transform:translateY(18px)}to{opacity:1;transform:none}}
      .drw-kicker{font-size:15px;font-weight:700;letter-spacing:.02em;opacity:.9;}
      .drw-big{font-size:96px;font-weight:900;line-height:1;letter-spacing:-.03em;}
      .drw-h1{font-size:40px;font-weight:900;line-height:1.05;letter-spacing:-.02em;}
      .drw-h2{font-size:26px;font-weight:800;}
      .drw-sub{font-size:15px;font-weight:600;opacity:.9;margin-top:8px;line-height:1.4;}
      .drw-logo svg{color:#fff;margin-bottom:10px;}
      .drw-emoji{font-size:84px;line-height:1.1;margin:6px 0;}
      .drw-list{margin-top:18px;display:flex;flex-direction:column;gap:10px;}
      .drw-row{display:flex;align-items:center;gap:12px;font-weight:700;font-size:17px;}
      .drw-num{width:18px;opacity:.8;}
      .drw-ava{width:46px;height:46px;border-radius:50%;object-fit:cover;background:rgba(255,255,255,.2);}
      .drw-name{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
      .drw-hero{width:62%;aspect-ratio:1;border-radius:50%;object-fit:cover;margin:14px 0;box-shadow:0 18px 50px rgba(0,0,0,.35);}
      .drw-curve{width:100%;height:auto;margin:22px 0 6px;overflow:visible;}
      .drw-split{margin:26px 0 10px;}
      .drw-banner{display:flex;flex-direction:column;align-items:flex-start;gap:2px;width:100%;margin:0 0 10px;padding:10px 14px;border:none;border-radius:12px;cursor:pointer;color:#fff;text-align:left;
        background:linear-gradient(110deg,#1a0b4d,#4100f5 45%,#0d72ea 80%,#4100f5);background-size:200% 100%;animation:drw-shine 6s ease-in-out infinite;box-shadow:0 6px 22px rgba(65,0,245,.4);}
      .drw-banner:hover{filter:brightness(1.08);}
      .drw-banner-t{font-size:15px;font-weight:800;}
      .drw-banner-s{font-size:12px;font-weight:600;opacity:.9;}
      .drw-banner{position:relative;}
      .drw-banner-x{position:absolute;top:6px;right:6px;width:22px;height:22px;border:none;border-radius:50%;background:rgba(0,0,0,.25);color:#fff;font-size:11px;line-height:22px;padding:0;cursor:pointer;opacity:.75;}
      .drw-banner-x:hover{opacity:1;background:rgba(0,0,0,.45);}
      @keyframes drw-shine{0%,100%{background-position:0 0}50%{background-position:100% 0}}
      .drw-split-bar{display:flex;height:22px;border-radius:999px;overflow:hidden;background:rgba(255,255,255,.12);}
      .drw-split-bar i{display:block;height:100%;transform-origin:left;transform:scaleX(0);animation:drw-grow .7s ease-out forwards;}
      @keyframes drw-grow{to{transform:scaleX(1)}}
      .drw-split-legend{margin-top:14px;display:grid;grid-template-columns:1fr 1fr;gap:8px 14px;font-size:14px;font-weight:700;}
      .drw-split-row{display:flex;align-items:center;gap:8px;}
      .drw-split-row b{width:12px;height:12px;border-radius:50%;flex:none;box-shadow:0 0 0 1px rgba(255,255,255,.35);}
      .drw-line{stroke-dasharray:1000;stroke-dashoffset:1000;animation:drw-draw 1.6s ease-out .15s forwards;}
      .drw-area{opacity:0;animation:drw-fade .8s ease-out 1.1s forwards;}
      .drw-dot,.drw-lbl{opacity:0;animation:drw-fade .4s ease-out forwards;}
      .drw-lbl{fill:#fff;font-size:17px;font-weight:800;}
      @keyframes drw-draw{to{stroke-dashoffset:0}}
      @keyframes drw-fade{to{opacity:1}}
      .drw-card{height:62%;border-radius:12px;margin:12px 0;box-shadow:0 12px 40px rgba(0,0,0,.5);}
      .drw-actions{display:flex;gap:10px;}
      .drw-btn{padding:10px 18px;border-radius:999px;border:none;background:#1ed760;color:#000;font-weight:800;cursor:pointer;font-size:14px;}
      .drw-btn2{background:transparent;color:#fff;border:1px solid rgba(255,255,255,.4);}`;
    document.head.appendChild(style);
  }

  // ==================================================================
  // ==================================================================
  cleanupStorage();
  loadCachedRemote();
  onProChanged();
  loadWaveLikes();
  loadQuickSkips();
  loadBannedTracks(); loadDislikes(); loadStats(); loadPresets(); loadGenreScan(); loadMyGenres();
  loadAffinity();
  loadTrackHist(); loadArtistHist();
  loadArtistDisk(); loadLyricsDisk(); loadSkipHist();
  try { window.addEventListener("beforeunload", flushSaves); } catch {}
  loadAICache();
  refreshAIList(false);
  try { const c = JSON.parse(lsGet(K.profile) || "null"); if (c) applyProfile(c); } catch {}
  initUI();
  try { Spicetify.Platform.PlayerAPI.getEvents().addListener("action", onPlayerAction); } catch (e) { logEvent("back: event unavailable", String(e)); }
  Spicetify.Player.addEventListener("songchange", () => {
    onSongChange().catch((e) => logEvent("track change: error", String(e && e.stack || e)));
  });
  Spicetify.Player.addEventListener("onprogress", (e) => {
    const u = Spicetify.Player.data?.item?.uri;
    if (!u) return;
    S.progress.set(u, typeof e?.data === "number" ? e.data : (Spicetify.Player.getProgress?.() || 0));
    const d = Spicetify.Player.getDuration?.();
    if (d) S.duration.set(u, d);
    feedIfEmpty();
    if (S.active && probeHeart()) {
      const n = (S.heartTicks.get(u) || 0) + 1; S.heartTicks.set(u, n);
      if (n >= 3 && (S.progress.get(u) || 0) >= 2000 && !S.hearted.has(u)) {
        S.hearted.add(u);
        const c = S.ctx[S.head];
        if (c && c.uri === u) isLiked(u).then((ok) => {
          if (ok) onLikeNow(c).catch((e) => logEvent("like: error", String(e)));
          else S.hearted.delete(u);
        });
      }
    }
  });
  setTimeout(() => { markRecentlyPlayed(true); syncWaveLikes(); }, 3000);
  refreshRemoteConfig().catch(() => {});
  setInterval(() => { refreshRemoteConfig().catch(() => {}); onProChanged(); trialReminder(); recapNotice(); }, 10 * 60000);
  setTimeout(() => { trialReminder(); recapNotice(); checkFreeUpdate(); }, 8000);
  setTimeout(() => { scanGenres().catch(() => {}); }, 15000);
  logEvent("Loaded v" + VERSION);
  // ---------------------------------------------------------------- update card
  // Same shape as the Listening Stats updater dialog: title, release notes rendered from
  // CHANGELOG.md, the update command with a Copy button, a link to the release, and a
  // snooze ("Later"). "Update now" is this project's addition.
  (function UpdateCard() {
    "use strict";
    const RAW = "https://raw.githubusercontent.com/GeeNuTz/drift/main/";
    const PAGE = "https://github.com/GeeNuTz/drift/releases";
    const CHECK_EVERY = 6 * 3600 * 1000;
    const SNOOZE_MS = 3 * 86400000;
    const KEY_SEEN = "volna:updateCard:seen";
    const KEY_CHECKED = "volna:updateCard:checked";
    const KEY_SNOOZE = "volna:updateCard:snooze";
    const CMD = 'curl -fsSL https://raw.githubusercontent.com/GeeNuTz/drift/main/drift.js -o ~/.config/spicetify/Extensions/drift.js';
    const ls = {
      get(k) { try { return window.Spicetify?.LocalStorage?.get(k) ?? localStorage.getItem(k); } catch { return null; } },
      set(k, v) { try { if (window.Spicetify?.LocalStorage?.set) window.Spicetify.LocalStorage.set(k, v); else localStorage.setItem(k, v); } catch {} },
    };
    const parts = (v) => String(v).split(".").map((n) => parseInt(n, 10) || 0);
    function newer(a, b) {
      const x = parts(a), y = parts(b);
      for (let i = 0; i < Math.max(x.length, y.length); i++) {
        const d = (x[i] || 0) - (y[i] || 0);
        if (d) return d > 0;
      }
      return false;
    }
    async function text(url) {
      const r = await fetch(url, { cache: "no-store" });
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.text();
    }

    // Minimal markdown: headings, bullets, paragraphs, inline code and bold.
    function inline(s) {
      const frag = document.createDocumentFragment();
      const re = /(\*\*[^*]+\*\*|`[^`]+`)/g;
      let last = 0, m;
      while ((m = re.exec(s))) {
        if (m.index > last) frag.appendChild(document.createTextNode(s.slice(last, m.index)));
        const tok = m[0];
        if (tok.startsWith("**")) {
          const b = document.createElement("strong");
          b.textContent = tok.slice(2, -2);
          frag.appendChild(b);
        } else {
          const c = document.createElement("code");
          c.textContent = tok.slice(1, -1);
          frag.appendChild(c);
        }
        last = m.index + tok.length;
      }
      if (last < s.length) frag.appendChild(document.createTextNode(s.slice(last)));
      return frag;
    }
    function renderNotes(md) {
      const host = document.createElement("div");
      host.className = "su-notes";
      for (const rawLine of md.split("\n")) {
        const line = rawLine.trim();
        if (!line) continue;
        const h = line.match(/^(#{2,4})\s+(.*)$/);
        const li = line.match(/^[-*]\s+(.*)$/);
        if (h) {
          const tag = h[1].length >= 4 ? "h4" : "h3";
          const node = document.createElement(tag);
          node.appendChild(inline(h[2]));
          host.appendChild(node);
        } else if (li) {
          let ul = host.lastElementChild;
          if (!ul || ul.tagName !== "UL") { ul = document.createElement("ul"); host.appendChild(ul); }
          const item = document.createElement("li");
          item.appendChild(inline(li[1]));
          ul.appendChild(item);
        } else {
          const p = document.createElement("p");
          p.appendChild(inline(line));
          host.appendChild(p);
        }
      }
      return host;
    }

    function styles() {
      if (document.getElementById("su-card-style")) return;
      const s = document.createElement("style");
      s.id = "su-card-style";
      s.textContent = `
        .su-update{position:fixed;inset:0;margin:auto;width:min(560px,calc(100vw - 48px));max-height:calc(100vh - 64px);
          padding:20px;border:0;border-radius:12px;background:#1b1d24;color:#eef1f6;
          box-shadow:0 24px 64px rgba(0,0,0,.55);display:flex;flex-direction:column;gap:12px;z-index:99999}
        .su-update::backdrop{background:rgba(0,0,0,.55)}
        .su-head{display:flex;justify-content:space-between;align-items:center;gap:12px}
        .su-head h2{margin:0;font-size:20px;letter-spacing:-.02em;color:#5cf2a8}
        .su-close{background:transparent;border:0;color:#cfd6e2;cursor:pointer;font-size:18px;line-height:1;padding:4px 6px;border-radius:6px}
        .su-close:hover{background:rgba(255,255,255,.08)}
        .su-notes{flex:1 1 auto;min-height:0;overflow-y:auto;max-width:70ch;font-size:13px;line-height:1.55;color:#cfd6e2}
        .su-notes h3{margin:10px 0 4px;font-size:14px;color:#eef1f6}
        .su-notes h4{margin:8px 0 4px;font-size:13px;color:#eef1f6}
        .su-notes ul{margin:4px 0 8px;padding-left:18px}
        .su-notes li{margin:2px 0}
        .su-notes code{background:#242732;padding:1px 5px;border-radius:4px;font-size:12px}
        .su-muted{color:#8b93a3;font-size:12px;margin:0}
        .su-foot{display:grid;gap:8px;padding-top:12px;border-top:1px solid rgba(255,255,255,.1)}
        .su-cmd{display:flex;align-items:center;gap:8px;min-width:0}
        .su-cmd code{flex:1;min-width:0;overflow-x:auto;white-space:nowrap;padding:8px 10px;border-radius:6px;background:#242732;font-size:11px}
        .su-btn{border:1px solid rgba(255,255,255,.18);background:transparent;color:#cfd6e2;border-radius:8px;padding:6px 12px;cursor:pointer;font-size:12px}
        .su-btn:hover{background:rgba(255,255,255,.06)}
        .su-primary{border:0;background:#5cf2a8;color:#08120c;font-weight:700}
        .su-actions{display:flex;gap:8px;justify-content:flex-end}
        .su-link{color:#5cf2a8;font-size:12px;text-decoration:none}
      `;
      document.head.appendChild(s);
    }

    function copy(value) {
      try {
        const api = window.Spicetify?.Platform?.ClipboardAPI;
        if (api?.copy) api.copy(value); else navigator.clipboard?.writeText(value);
        window.Spicetify?.showNotification?.("Copied. Paste it in a terminal.", false);
      } catch (e) {}
    }

    function show(version, notes) {
      styles();
      document.querySelector(".su-update")?.remove();
      const dlg = document.createElement("dialog");
      dlg.className = "su-update";

      const head = document.createElement("div");
      head.className = "su-head";
      const h2 = document.createElement("h2");
      h2.textContent = "Drift " + version + " is out";
      const close = document.createElement("button");
      close.className = "su-close";
      close.type = "button";
      close.setAttribute("aria-label", "Close");
      close.textContent = "✕";
      head.appendChild(h2); head.appendChild(close);

      const notesEl = notes && notes.trim() ? renderNotes(notes) : document.createElement("div");
      if (!notes || !notes.trim()) notesEl.textContent = "No notes for this release.";

      const foot = document.createElement("div");
      foot.className = "su-foot";
      const hint = document.createElement("p");
      hint.className = "su-muted";
      hint.textContent = "To update, run this in a terminal, then restart Spotify:";
      const cmdRow = document.createElement("div");
      cmdRow.className = "su-cmd";
      const code = document.createElement("code");
      code.textContent = CMD;
      const copyBtn = document.createElement("button");
      copyBtn.className = "su-btn";
      copyBtn.type = "button";
      copyBtn.textContent = "Copy";
      copyBtn.onclick = () => copy(CMD);
      cmdRow.appendChild(code); cmdRow.appendChild(copyBtn);

      const link = document.createElement("a");
      link.className = "su-link";
      link.href = PAGE;
      link.target = "_blank";
      link.rel = "noreferrer noopener";
      link.textContent = "Open the release on GitHub";

      const actions = document.createElement("div");
      actions.className = "su-actions";
      const later = document.createElement("button");
      later.className = "su-btn";
      later.type = "button";
      later.textContent = "Later";
      const now = document.createElement("button");
      now.className = "su-btn su-primary";
      now.type = "button";
      now.textContent = "Update now";

      const dismiss = () => {
        ls.set(KEY_SEEN, version);
        ls.set(KEY_SNOOZE, String(Date.now() + SNOOZE_MS));
        try { dlg.close(); } catch {}
        dlg.remove();
      };
      close.onclick = dismiss;
      later.onclick = dismiss;
      dlg.addEventListener("cancel", (e) => { e.preventDefault(); dismiss(); });
      dlg.addEventListener("click", (e) => {
        const r = dlg.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dismiss();
      });

      now.onclick = async () => {
        now.disabled = true;
        now.textContent = "Updating…";
        try {
          const src = await text(RAW + "drift.js");
          const api = window["Volna"];
          if (api && typeof api.reload === "function") {
            api.reload();
            (0, eval)(src);
            ls.set(KEY_SEEN, version);
            window.Spicetify?.showNotification?.("Drift " + version + " loaded", false);
            dlg.remove();
          } else {
            now.textContent = "Restart Spotify to finish";
            ls.set(KEY_SEEN, version);
            setTimeout(() => { try { dlg.close(); } catch {} dlg.remove(); }, 2200);
          }
        } catch (e) {
          now.textContent = "Update failed — try later";
          setTimeout(() => { now.disabled = false; now.textContent = "Update now"; }, 2500);
        }
      };

      actions.appendChild(later); actions.appendChild(now);
      foot.appendChild(hint); foot.appendChild(cmdRow); foot.appendChild(link); foot.appendChild(actions);
      dlg.appendChild(head); dlg.appendChild(notesEl); dlg.appendChild(foot);
      document.body.appendChild(dlg);
      try { dlg.showModal(); } catch { dlg.setAttribute("open", ""); }
    }

    async function check() {
      if (typeof document === "undefined" || typeof document.createElement !== "function" || !document.body) return;
      const last = parseInt(ls.get(KEY_CHECKED) || "0", 10) || 0;
      if (Date.now() - last < CHECK_EVERY) return;
      ls.set(KEY_CHECKED, String(Date.now()));
      const snoozeUntil = parseInt(ls.get(KEY_SNOOZE) || "0", 10) || 0;
      if (Date.now() < snoozeUntil) return;
      try {
        const src = await text(RAW + "drift.js");
        const m = src.match(/VERSION\s*=\s*"([0-9.]+)"/);
        if (!m || !newer(m[1], VERSION)) return;
        if (ls.get(KEY_SEEN) === m[1]) return;
        const md = await text(RAW + "CHANGELOG.md").catch(() => "");
        const lines = md.split("\n");
        const at = lines.findIndex((l) => /^## /.test(l) && l.indexOf(m[1]) !== -1);
        let section = "";
        if (at !== -1) {
          const rest = lines.slice(at + 1);
          const nextAt = rest.findIndex((l) => /^## /.test(l));
          section = (nextAt === -1 ? rest : rest.slice(0, nextAt)).join("\n");
        }
        show(m[1], section);
      } catch (e) {}
    }

    try { window.DriftUpdateCheck = check; } catch {}
    setTimeout(check, 10000);
    setInterval(check, CHECK_EVERY);
  })();




})();
