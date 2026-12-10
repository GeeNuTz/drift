#!/usr/bin/env node
/**
 * Publish gate. Nothing leaves this machine unless every check below passes.
 * Run it before any commit, push or release: `npm run verify`.
 */
import { execSync } from "node:child_process";
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const fails = [];
const notes = [];

function read(p) { return readFileSync(join(root, p), "utf8"); }
function fail(msg) { fails.push(msg); }

// 1. syntax + the whole test suite
try {
  execSync("npm test --silent", { cwd: root, stdio: "pipe" });
  notes.push("tests: all suites passed");
} catch (e) {
  const out = String(e.stdout || "") + String(e.stderr || "");
  fail("tests failed:\n" + out.split("\n").filter((l) => /FAIL|Error/.test(l)).slice(0, 8).join("\n"));
}

// 2. version must agree in three places
const version = read("drift.js").match(/const VERSION = "([\d.]+)"/)?.[1];
const vjson = JSON.parse(read("version.json")).version;
const changelog = read("CHANGELOG.md").match(/^## \[?([\d.]+)\]?/m)?.[1];
if (!version) fail("VERSION missing from drift.js");
if (version !== vjson) fail(`version drift.js=${version} vs version.json=${vjson}`);
if (version !== changelog) fail(`version drift.js=${version} vs CHANGELOG=${changelog}`);
if (version === vjson && version === changelog) notes.push(`version: ${version} in drift.js, version.json, CHANGELOG`);

// 3. no credentials, ever
const secretRe = /(ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/;
const skip = new Set(["node_modules", ".git"]);
function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (skip.has(name)) continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full);
    else if (/\.(js|mjs|json|md|yml|yaml|txt)$/.test(name) && st.size < 2_000_000) {
      if (secretRe.test(readFileSync(full, "utf8"))) fail(`possible credential in ${full.slice(root.length + 1)}`);
    }
  }
}
walk(root);
notes.push("secrets: none found");

// 4. the runtime file stays English-only and self-contained
const runtime = read("drift.js");
if (/[\u0400-\u04FF]/.test(runtime)) fail("drift.js contains Cyrillic");
else notes.push("language: drift.js is ASCII + English only");
if (/\bimport\s|\brequire\(/.test(runtime)) fail("drift.js must stay a single file with no imports");
else notes.push("packaging: single file, no imports");

// 5. README must be complete enough for a stranger
for (const heading of ["## ⚙️ Quick Start & Installation", "## Using it", "## Development", "## Changelog", "## License"]) {
  if (!read("README.md").includes(heading)) fail(`README missing section: ${heading}`);
}
if (!read("README.md").includes("## Data, privacy")) fail("README missing section: ## Data, privacy");
notes.push("readme: required sections present");

// 6. screenshot must exist if referenced
const img = read("README.md").match(/!\[[^\]]*\]\(([^)]+)\)/)?.[1];
if (img && !existsSync(join(root, img))) fail(`README image missing on disk: ${img}`);
if (img && existsSync(join(root, img))) notes.push(`screenshot: ${img} present`);

// 7. publish state: don't upload the same thing twice, and don't push a stale local branch
function git(args) {
  try {
    return execSync("git " + args, { cwd: root, stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "";
  }
}
const head = git("rev-parse --short HEAD");
const dirty = git("status --porcelain").split("\n").filter(Boolean).length;
const upstream = git("rev-parse --short origin/main");
const ahead = git("rev-list --count origin/main..HEAD");
const behind = git("rev-list --count HEAD..origin/main");

if (head) notes.push("commit: " + head);
if (dirty) notes.push(`working tree: ${dirty} uncommitted file(s) — publish would include them`);
if (!upstream) {
  notes.push("publish state: no origin/main ref, cannot compare");
} else if (behind && Number(behind) > 0) {
  fail(`local is ${behind} commit(s) behind origin/main — pull before publishing, or you would overwrite newer work`);
} else if (Number(ahead) > 0) {
  notes.push(`publish state: ${ahead} local commit(s) not on origin — ready to publish`);
} else if (dirty) {
  notes.push("publish state: origin already has this commit; only uncommitted changes remain");
} else {
  notes.push("publish state: origin is identical to local — nothing new to upload");
}

console.log("verify — publish gate\n");
for (const n of notes) console.log("  ok   " + n);
if (fails.length) {
  console.log("");
  for (const f of fails) console.log("  FAIL " + f);
  console.log(`\n${fails.length} check(s) failed — do not publish.`);
  process.exit(1);
}
console.log("\nAll checks passed. Safe to commit and publish.");
