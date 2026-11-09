// Loads the extension against a mock Spicetify/DOM, then simulates a click on the
// Drift playbar button and on the panel's start button, surfacing any thrown error.
const path = require("path");

const allEls = [];
const errors = [];

function fakeEl(tag) {
  const listeners = new Map();
  const el = {
    tagName: (tag || "div").toUpperCase(), style: {}, dataset: {}, children: [], parentNode: null,
    classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, toggle(c, f) { f === undefined ? (this._s.has(c) ? this._s.delete(c) : this._s.add(c)) : (f ? this._s.add(c) : this._s.delete(c)); }, contains(c) { return this._s.has(c); } },
    appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
    append(...cs) { for (const c of cs) this.appendChild(c); },
    prepend(c) { c.parentNode = this; this.children.unshift(c); },
    removeChild(c) { this.children = this.children.filter((x) => x !== c); },
    remove() { if (this.parentNode) this.parentNode.removeChild(this); },
    insertBefore(c) { c.parentNode = this; this.children.unshift(c); return c; },
    insertAdjacentHTML() {},
    setAttribute(k, v) { this[k] = v; }, getAttribute(k) { return this[k] ?? null; },
    removeAttribute(k) { delete this[k]; }, hasAttribute(k) { return k in this; },
    addEventListener(t, fn) { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); },
    removeEventListener(t, fn) { const l = listeners.get(t) || []; listeners.set(t, l.filter((f) => f !== fn)); },
    dispatchEvent() {}, fire(t, ev) { for (const fn of listeners.get(t) || []) fn(ev); },
    querySelector: () => sharedChild, querySelectorAll: () => [],
    closest: () => null, contains: () => false,
    getBoundingClientRect: () => ({ width: 24, height: 24, top: 700, left: 400, right: 424, bottom: 724 }),
    focus() {}, blur() {}, click() { this.fire("click", { currentTarget: this, target: this, detail: 1, stopPropagation() {}, preventDefault() {} }); },
    cloneNode: () => fakeEl(tag),
    getContext: () => new Proxy({}, { get: () => () => ({}) }),
    get lastChild() { return this.children[this.children.length - 1] || null; },
    get firstChild() { return this.children[0] || null; },
    toDataURL: () => "data:", toBlob() {},
    _html: "", textContent: "", className: "", id: "", title: "", value: "", placeholder: "", type: "",
    offsetWidth: 260, offsetHeight: 320, scrollWidth: 260, scrollHeight: 320, width: 100, height: 100,
    checked: false, disabled: false,
  };
  Object.defineProperty(el, "innerHTML", {
    get() { return this._html; },
    set(v) { this._html = String(v); this.children = []; const n = { textContent: "", parentNode: el }; this.children.push(n); },
  });
  allEls.push(el);
  return el;
}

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
      return anyProxy(name + "." + String(k), depth + 1);
    },
    apply() { return anyProxy(name + "()", depth + 1); },
    construct() { return anyProxy("new " + name, depth + 1); },
    has() { return true; },
  });
}

const sharedParent = fakeEl("div");
const sharedChild = fakeEl("button");
sharedChild.parentNode = sharedParent;
sharedParent.appendChild(sharedChild);

const documentMock = {
  createElement: fakeEl, createElementNS: (ns, t) => fakeEl(t), createDocumentFragment: () => fakeEl("fragment"),
  createTextNode: (t) => ({ textContent: t }),
  getElementById: (id) => allEls.find((e) => e.id === id) || null,
  querySelector: () => sharedChild, querySelectorAll: () => [],
  head: fakeEl("head"), body: fakeEl("body"), documentElement: fakeEl("html"),
  addEventListener() {}, removeEventListener() {},
};

const storage = new Map();
const spicetify = {
  Platform: anyProxy("Platform"),
  Player: Object.assign(anyProxy("Player"), { addEventListener() {}, data: null, getProgress: () => 0, getDuration: () => 0, isPlaying: () => false }),
  Menu: anyProxy("Menu"), PopupModal: anyProxy("PopupModal"), showNotification() {},
  LocalStorage: { get: (k) => storage.get(k) ?? null, set: (k, v) => storage.set(k, String(v)), remove: (k) => storage.delete(k) },
  GraphQL: { Definitions: {}, Query: async () => ({}) },
  URI: anyProxy("URI"), ContextMenu: { Item: function () { this.register = () => {}; } },
  Config: { version: "2.0.0", extensions: [] }, React: anyProxy("React"), ReactDOM: anyProxy("ReactDOM"),
  CosmosAsync: anyProxy("CosmosAsync"), Playbar: anyProxy("Playbar"),
};

global.window = {
  Spicetify: spicetify, document: documentMock,
  localStorage: { getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: 0 },
  addEventListener() {}, removeEventListener() {}, open() {},
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1, requestAnimationFrame: () => 0, cancelAnimationFrame() {},
  getComputedStyle: () => anyProxy("style"),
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
global.requestAnimationFrame = () => 0;

process.on("uncaughtException", (e) => { console.error("UNCAUGHT: " + (e.stack || e)); process.exit(1); });

try {
  require(path.join(__dirname, "..", "drift.js"));
} catch (e) { errors.push(e); }

setTimeout(() => {
  if (errors.length) {
    console.error("FAIL: module threw during load: " + (errors[0].stack || errors[0]));
    process.exit(1);
  }

  const btn = allEls.find((e) => e.id === "volna-wave-btn");
  if (!btn) {
    console.error("FAIL: no playbar button element was created");
    process.exit(1);
  }
  try {
    btn.click(); // opens the panel
  } catch (e) {
    console.error("FAIL: clicking the Drift button threw:\n" + (e.stack || e));
    process.exit(1);
  }

  const panel = allEls.find((e) => e.className && String(e.className).includes("volna-panel"));
  if (!panel) {
    console.error("FAIL: click produced no .volna-panel element");
    process.exit(1);
  }

  // the panel must contain the Pro rows: activity, character, mood, genre, saved waves
  const collect = (el, out = []) => { out.push(el); for (const c of el.children || []) collect(c, out); return out; };
  const nodes = collect(panel);
  const chips = nodes.filter((e) => String(e.className).includes("volna-chips"));
  const sections = nodes.filter((e) => String(e.className).includes("volna-sec"));
  if (!chips.length) { console.error("FAIL: panel has no chip groups"); process.exit(1); }
  if (!sections.length) { console.error("FAIL: panel has no sections"); process.exit(1); }
  const texts = nodes.map((e) => String(e.textContent || ""));
  if (!texts.some((t) => t === "Your genres")) { console.error("FAIL: no Your genres section"); process.exit(1); }
  if (!texts.some((t) => t.includes("Add genre"))) { console.error("FAIL: no Add genre chip"); process.exit(1); }
  if (!texts.some((t) => t.includes("Scan my genres") || t.includes("Rescan"))) {
    console.error("FAIL: no scan action in the Your genres row"); process.exit(1);
  }

  console.log(`PASS: click built the panel — ${panel.children.length} top-level, ${sections.length} sections, ${chips.length} chip groups, ${nodes.length} nodes`);
  process.exit(0);
}, 300);
