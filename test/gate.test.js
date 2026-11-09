// Verifies the shipped build is locally unlocked and carries no paywall endpoints.
const fs = require("fs");
const path = require("path");

const file = path.join(__dirname, "..", "drift.js");
const src = fs.readFileSync(file, "utf8");
const problems = [];

// 1. no paid/telemetry endpoints anywhere
for (const needle of ["boosty", "t.me/", "workers.dev", "spdrift", "drift-config"]) {
  if (src.toLowerCase().includes(needle)) problems.push(`found endpoint token: ${needle}`);
}

// 2. extraction of the edition switch and proActive()
const edition = src.match(/const EDITION = "([^"]+)"/);
const configUrl = src.match(/const CONFIG_URL = "([^"]*)"/);
if (!edition) problems.push("EDITION not found");
else if (edition[1] !== "dev") problems.push(`EDITION is "${edition[1]}", expected "dev"`);
if (!configUrl) problems.push("CONFIG_URL not found");
else if (configUrl[1] !== "") problems.push(`CONFIG_URL is "${configUrl[1]}", expected empty`);

const start = src.indexOf("function proActive()");
const end = src.indexOf("function loadCachedRemote()");
if (start < 0 || end < 0) problems.push("proActive not found");
else {
  const body = src.slice(start, end);
  const build = new Function(
    `const EDITION = ${JSON.stringify(edition ? edition[1] : "free")};
     const BUILD = { key: "", buyer: "" };
     const CONFIG_URL = ${JSON.stringify(configUrl ? configUrl[1] : "")};
     const remote = { until: 0, trial: false };
     const PRO_GRACE_MS = 3 * 86400000;
     ${body}
     return proActive();`
  );
  if (build() !== true) problems.push("proActive() does not return true for this build");
}

// 3. the Pro-only settings keys must not be stripped when pro is active
if (!/const PRO_KEYS = \["mood", "language", "activity", "genre"\]/.test(src)) problems.push("PRO_KEYS changed unexpectedly");
if (!/function gateSettings\(\) \{[\s\S]{0,200}if \(proActive\(\)\)/.test(src)) problems.push("gateSettings no longer short-circuits on pro");

console.log(problems.length ? "FAIL:\n" + problems.join("\n") : "PASS: build is unlocked, no paywall endpoints, proActive() === true");
process.exit(problems.length ? 1 : 0);
