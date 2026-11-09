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

const platformState = {
  PlaylistAPI: {
    getContents: async () => ({ items: [
      { uri: "spotify:track:t1", name: "One", artists: [{ uri: "spotify:artist:a1", name: "A1" }] },
      { uri: "spotify:track:t2", name: "Two", artists: [{ uri: "spotify:artist:a2", name: "A2" }] },
      { uri: "spotify:track:t3", name: "Three", artists: [{ uri: "spotify:artist:a1", name: "A1" }] },
      { uri: "spotify:episode:e1", name: "Podcast" },
    ] }),
    getMetadata: async () => ({ name: "Test Playlist" }),
  },
  ArtistAPI: { getArtist: async () => ({ name: "Test Artist" }) },
};
const platform = new Proxy(platformState, {
  get(t, k) { if (k in t) return t[k]; return anyProxy("Platform." + String(k)); },
  set(t, k, v) { t[k] = v; return true; },
});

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
  Platform: platform,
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

setTimeout(async () => {
  try {
    await window.Volna.startSourceWave("playlist", "spotify:playlist:test");
    const src = window.Volna.getSource();
    if (!src) throw new Error("no source set");
    if (src.tracks.length !== 3) throw new Error("expected 3 tracks, got " + src.tracks.length);
    if (src.name !== "Test Playlist") throw new Error("name = " + JSON.stringify(src.name));
    if (src.taste.size !== 2) throw new Error("taste size = " + src.taste.size);
    if (src.topArtists.length !== 2 || !src.topArtists[0].uri) throw new Error("topArtists = " + JSON.stringify(src.topArtists));
    console.log("PASS: playlist source loaded — " + src.tracks.length + " tracks, " + src.taste.size + " artists, name \"" + src.name + "\"");
    process.exit(0);
  } catch (e) {
    console.error("FAIL: " + (e.stack || e));
    process.exit(1);
  }
}, 200);
