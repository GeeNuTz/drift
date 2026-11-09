// Loads the extension against a permissive mock of the Spicetify API and DOM.
// Goal: catch runtime ReferenceErrors (e.g. a variable removed during edits but still used)
// and confirm the module reaches its start section without throwing.
const path = require("path");

const calls = [];
function anyProxy(name, depth = 0) {
  if (depth > 6) return undefined;
  const fn = function () { return anyProxy(name + "()", depth + 1); };
  return new Proxy(fn, {
    get(t, k) {
      if (k === Symbol.toPrimitive) return () => "";
      if (k === Symbol.iterator) return undefined;
      if (k === "then" || k === "catch" || k === "finally") return undefined;
      if (k === "length") return 0;
      if (k === "toString" || k === "valueOf") return () => "";
      if (typeof k === "symbol") return undefined;
      calls.push(name + "." + String(k));
      return anyProxy(name + "." + String(k), depth + 1);
    },
    apply() { return anyProxy(name + "()", depth + 1); },
    construct() { return anyProxy("new " + name, depth + 1); },
    has() { return true; },
  });
}

function fakeEl() {
  const el = {
    style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    children: [], appendChild(c) { this.children.push(c); return c; }, append() {}, prepend() {},
    removeChild() {}, remove() {}, insertBefore() {}, insertAdjacentHTML() {}, contains: () => false,
    setAttribute() {}, getAttribute: () => null, removeAttribute() {}, hasAttribute: () => false,
    addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
    querySelector: () => fakeEl(), querySelectorAll: () => [],
    getBoundingClientRect: () => ({ width: 100, height: 100, top: 0, left: 0 }),
    focus() {}, blur() {}, click() {}, cloneNode: () => fakeEl(),
    innerHTML: "", textContent: "", className: "", id: "", title: "", value: "", placeholder: "",
    offsetWidth: 100, offsetHeight: 100, scrollWidth: 100, scrollHeight: 100, width: 100, height: 100,
    getContext: () => anyProxy("ctx"),
  };
  return el;
}

const documentMock = {
  createElement: fakeEl,
  createElementNS: fakeEl,
  createDocumentFragment: fakeEl,
  createTextNode: (t) => ({ textContent: t }),
  getElementById: () => fakeEl(),
  querySelector: () => fakeEl(),
  querySelectorAll: () => [],
  head: fakeEl(), body: fakeEl(), documentElement: fakeEl(),
  addEventListener() {}, removeEventListener() {},
};

const storage = new Map();
const spicetify = {
  Platform: anyProxy("Platform"),
  Player: Object.assign(anyProxy("Player"), {
    addEventListener() {},
    data: null,
    getProgress: () => 0,
    getDuration: () => 0,
    isPlaying: () => false,
  }),
  Menu: anyProxy("Menu"),
  PopupModal: anyProxy("PopupModal"),
  showNotification() {},
  LocalStorage: { get: (k) => storage.get(k) ?? null, set: (k, v) => storage.set(k, String(v)), remove: (k) => storage.delete(k) },
  GraphQL: { Definitions: {}, Query: async () => ({}) },
  URI: anyProxy("URI"),
  ContextMenu: { Item: function () { this.register = () => {}; } },
  Config: { version: "2.0.0", extensions: [] },
  React: anyProxy("React"),
  ReactDOM: anyProxy("ReactDOM"),
  CosmosAsync: anyProxy("CosmosAsync"),
};

global.window = {
  Spicetify: spicetify, document: documentMock, localStorage: { getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: 0 },
  addEventListener() {}, removeEventListener() {}, open() {}, matchMedia: () => ({ matches: false, addEventListener() {} }),
  innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
  requestAnimationFrame: (fn) => 0, cancelAnimationFrame() {}, getComputedStyle: () => anyProxy("style"),
  navigator: { userAgent: "node", language: "ru-RU", clipboard: { writeText: async () => {} } },
};
global.document = documentMock;
global.navigator = global.window.navigator;
global.localStorage = global.window.localStorage;
global.Spicetify = spicetify;
global.fetch = async () => { throw new Error("network disabled in smoke test"); };
global.crypto = { subtle: { digest: async () => new Uint8Array(32) }, getRandomValues: (a) => a };
global.Image = function () { return { set src(v) {}, onload: null, onerror: null, width: 100, height: 100 }; };
global.HTMLCanvasElement = function () {};
global.requestAnimationFrame = (fn) => 0;

let errors = [];
process.on("uncaughtException", (e) => { errors.push(e); });

try {
  require(path.join(__dirname, "..", "drift.js"));
} catch (e) {
  errors.push(e);
}

setTimeout(() => {
  if (errors.length) {
    console.error("FAIL: module threw during load:");
    for (const e of errors.slice(0, 5)) console.error("  " + (e && e.stack ? e.stack.split("\n").slice(0, 4).join("\n  ") : e));
    process.exit(1);
  }
  const V = window.Volna;
  const cases = [
    ["UKG Revival", "UK Garage"],
    ["uk garage", "UK Garage"],
    ["bassline", "UK Garage"],
    ["drum and bass", "Drum & Bass"],
    ["liquid funk", "Drum & Bass"],
    ["deep house", "Electronic"],
    ["indie pop", "Indie"],
    ["memphis rap", "Phonk"],
    ["lo-fi beats", "Lo-fi"],
    ["shoegaze", "Indie"],
  ];
  const fails = [];
  for (const [input, want] of cases) {
    const got = V.canonicalGenre(input);
    if (got !== want) fails.push(`${input} -> ${got} (want ${want})`);
  }
  const keys = [["Rap", "rap"], ["Lo-fi", "lofi"], ["Electronic", "electronic"], ["Drum & Bass", ""], ["UK Garage", ""]];
  for (const [input, want] of keys) {
    const got = V.genreKey(input);
    if (got !== want) fails.push(`key ${input} -> ${got} (want ${want})`);
  }
  if (typeof V.scanGenres !== "function") fails.push("scanGenres not exposed");
  if (!Array.isArray(V.getGenres())) fails.push("getGenres did not return an array");

  if (fails.length) {
    console.error("FAIL:\n" + fails.join("\n"));
    process.exit(1);
  }
  console.log(`PASS: genre discovery — ${cases.length} aliases folded, ${keys.length} keys mapped`);
  process.exit(0);
}, 300);
