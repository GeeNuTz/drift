// Verifies the baked-in markup produces a search query for every selectable tag.
const fs = require("fs");
const path = require("path");

const file = path.join(__dirname, "..", "drift.js");
const src = fs.readFileSync(file, "utf8");

const start = src.indexOf("const TAG_QUERIES = {");
const end = src.indexOf("const isMoodKey");
if (start < 0 || end < 0) throw new Error("markup block not found in build");

const block = src.slice(start, end);
const load = new Function(block + "\nreturn { tagQueries, MOOD_WORDS, GENRE_WORDS, QUERY_TEMPLATES };");
const { tagQueries, MOOD_WORDS, GENRE_WORDS, QUERY_TEMPLATES } = load();

const GENRES = ["rap", "phonk", "rock", "pop", "electronic", "lofi", "indie", "metal"];
const MOODS = ["energetic", "happy", "calm", "sad"];
const ACTS = ["wakeup", "work", "workout", "road", "sleep"];

const keys = [];
keys.push("lang:instrumental");
for (const g of GENRES) keys.push("genre:" + g);
for (const m of MOODS) keys.push("mood:" + m);
for (const a of ACTS) keys.push("act:" + a);
for (const m of MOODS) for (const g of [...GENRES, "instrumental"]) keys.push(`combo:mood:${m}|${g}`);
for (const a of ACTS) for (const g of [...GENRES, "instrumental"]) keys.push(`combo:act:${a}|${g}`);

const problems = [];
const seen = new Set();
for (const key of keys) {
  if (seen.has(key)) continue;
  seen.add(key);
  let qs;
  try {
    qs = tagQueries(key);
  } catch (e) {
    problems.push(`${key}: threw ${e.message}`);
    continue;
  }
  if (!Array.isArray(qs) || qs.length === 0) problems.push(`${key}: no queries`);
  else if (qs.some((q) => typeof q !== "string" || !q.trim() || q.includes("{"))) {
    problems.push(`${key}: bad query ${JSON.stringify(qs)}`);
  }
}

// custom genre path must still work through the templates
for (const key of ["genre:ambient", "combo:mood:calm|ambient"]) {
  const qs = tagQueries(key);
  if (!qs.length || qs.some((q) => q.includes("{"))) problems.push(`${key}: custom genre produced ${JSON.stringify(qs)}`);
}

// combos must be cached-key shaped and cover both languages
if (!MOOD_WORDS["mood:sad"] || !GENRE_WORDS.rap) problems.push("word tables incomplete");
if (!QUERY_TEMPLATES.comboEn || !QUERY_TEMPLATES.genre) problems.push("templates incomplete");

console.log(`checked ${seen.size} tag keys`);
if (problems.length) {
  console.error("FAIL:\n" + problems.join("\n"));
  process.exit(1);
}
console.log("PASS: every selectable tag yields search queries");
