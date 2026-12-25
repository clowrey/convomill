// page_run.mjs - the whole new page (page.html with page.js and all it imports) run in node against a service that is really there, on a page made of nothing
// (fake_page.mjs). For what no single module shows: does it start, what does it ask for, what does it touch for each state of the machine.
//   const page = await runPage({ base: 'http://127.0.0.1:8123' });  page.state({...}), page.wait(() => ...), page.touched()
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { createPage, Element0 } from './fake_page.mjs';

const TOP = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..'), PAGE = path.join(TOP, 'page');
/** what a file of the page is asked for by: its place on this disk (its modules name each other by where they lie) */
const fromDisk = async (url) => new Response(readFileSync(fileURLToPath(url)));

/** a demo service in folders of its own (measure_service.py --serve): {base, state(): the machine's state now, end()} */
export async function serveDemo(...args) {
  const p = spawn('python3', [path.join(TOP, 'for-developers/measure_service.py'), '--serve', ...args], { stdio: ['pipe', 'pipe', 'inherit'] });
  const base = await new Promise((ok, no) => { p.stdout.once('data', (b) => ok(String(b).trim())); p.once('exit', () => no(new Error('the service ended'))); });
  return {
    base, end: () => p.stdin.end(),
    async state() {
      const stop = new AbortController(), r = (await fetch(`${base}/api/events`, { signal: stop.signal })).body.getReader();
      for (let t = ''; ;) { t += Buffer.from((await r.read()).value).toString(); const m = /data: (\{.*\})\n\n/.exec(t); if (m) { stop.abort(); return JSON.parse(m[1]); } }
    },
  };
}

export async function runPage({ base, html = readFileSync(path.join(PAGE, 'page.html'), 'utf8'), entry = 'page.js', texts = {} }) {          // texts: {'switches.js': (text) => another one}
  const page = createPage(html), asked = [], loaded = [], errors = [];
  registerHooks({
    resolve(spec, ctx, next) { const r = next(spec, ctx); if (r.url.startsWith('file:') && /\.js(\?|$)/.test(r.url) && !/\/(fixtures|tests)\//.test(r.url)) loaded.push(path.basename(fileURLToPath(r.url.split('?')[0]))); return r; },
    load(url, ctx, next) { return url.startsWith('file:') && url.endsWith('.js') ? { source: (texts[path.basename(fileURLToPath(url))] || ((t) => t))(readFileSync(fileURLToPath(url), 'utf8')), format: 'module', shortCircuit: true } : next(url, ctx); },
  });
  const nothing = () => {}, store = new Map();
  const styles = new Proxy({}, { get: (_t, k) => (k === 'setProperty' || k === 'removeProperty' ? nothing : k === 'getPropertyValue' ? () => '' : '') });
  const streams = [];
  class EventSource { constructor(url) { this.url = url; this.heard = new Map(); streams.push(this); } addEventListener(n, f) { this.heard.set(n, f); } close() { this.closed = true; } }
  const listeners = new Map(), global = globalThis;
  const define = (k, v) => Object.defineProperty(global, k, { value: v, configurable: true, writable: true });
  const frames = []; let frame = 0;
  for (const [k, v] of Object.entries({
    document: page.document, window: global, self: global, EventSource, ResizeObserver: class { observe() {} unobserve() {} disconnect() {} }, IntersectionObserver: class { observe() {} disconnect() {} },
    MutationObserver: class { observe() {} disconnect() {} }, matchMedia: () => ({ matches: false, addEventListener: nothing, addListener: nothing }), getComputedStyle: () => styles, getSelection: () => '',
    localStorage: { getItem: (k2) => (store.has(k2) ? store.get(k2) : null), setItem: (k2, v2) => store.set(k2, String(v2)), removeItem: (k2) => store.delete(k2) },
    sessionStorage: { getItem: () => null, setItem: nothing, removeItem: nothing }, location: new URL(`${base}/`), history: { replaceState: nothing, pushState: nothing }, innerWidth: 1400, innerHeight: 900, devicePixelRatio: 1,
    requestAnimationFrame: (f) => { frames.push(f); return (frame += 1); }, cancelAnimationFrame: nothing, addEventListener: (n, f) => listeners.set(n, [...(listeners.get(n) || []), f]), removeEventListener: nothing, dispatchEvent: (e) => { for (const f of listeners.get(e.type) || []) f(e); return true; },
    Image: class {}, Audio: class { play() { return Promise.resolve(); } pause() {} }, HTMLElement: Element0, Element: Element0, Node: Element0, CustomEvent: class { constructor(type, o = {}) { this.type = type; Object.assign(this, o); } },
    Worker: class { constructor() { throw new Error('no worker here'); } }, screen: { width: 1400, height: 900 }, scrollTo: nothing, alert: nothing,
  })) define(k, v);
  Object.defineProperty(global, 'navigator', { value: { userAgent: 'node', maxTouchPoints: 0, onLine: true, language: 'en' }, configurable: true });
  if (!global.caches) define('caches', { has: async () => false, open: async () => ({ match: async () => undefined, put: async () => {} }) });
  // (elements are found by walking the page here, and at once in a browser)
  const doc = page.document, ids = new Map(), slow = doc.getElementById.bind(doc);
  doc.getElementById = (id) => { let e = ids.get(id); if (!e || !e.isConnected) { e = slow(id); if (e) ids.set(id, e); } return e; };
  for (const [k, v] of Object.entries({ hidden: false, visibilityState: 'visible', createElementNS: (_n, t) => doc.createElement(t), fullscreenEnabled: false, fonts: { ready: Promise.resolve(), load: async () => [], add: nothing }, activeElement: null, hasFocus: () => true })) if (doc[k] === undefined) try { doc[k] = v; } catch { /* it has one */ }
  Object.assign(Element0.prototype, Object.fromEntries(['focus', 'blur', 'scrollIntoView', 'setPointerCapture', 'releasePointerCapture', 'setSelectionRange', 'select', 'animate'].filter((k) => !Element0.prototype[k]).map((k) => [k, nothing])));
  if (!Element0.prototype.getContext) {
    // a drawing surface on which nothing is seen; none for WebGL
    const flat = () => new Proxy({}, { get: (t, k) => (k in t ? t[k] : k === 'measureText' ? () => ({ width: 0 }) : k === 'getImageData' || k === 'createImageData' ? (w, h) => ({ data: new Uint8ClampedArray(4 * (w * h || 1)) }) : () => ({ addColorStop: nothing })), set(t, k, v) { t[k] = v; return true; } });
    Element0.prototype.getContext = function getContext(kind) { return kind === '2d' ? (this.flat ??= flat()) : null; };
  }
  if (!Element0.prototype.getBoundingClientRect) Element0.prototype.getBoundingClientRect = () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 });
  const net = global.fetch;
  define('fetch', (url, o) => { asked.push(`${(o && o.method) || 'GET'} ${url}`); if (String(url).startsWith('file:')) return fromDisk(url); const at = new URL(url, base); return at.origin === new URL(base).origin ? net(at, o) : Promise.reject(new Error('no internet here')); });          // (what builds a part comes from there)
  process.on('unhandledRejection', (e) => errors.push(e));
  // what is changed on the page: each call that puts something else there than what is there already
  const touched = [];
  const watch = (name) => { const d = Object.getOwnPropertyDescriptor(Element0.prototype, name); if (!d) return; Object.defineProperty(Element0.prototype, name, d.set ? { ...d, set(v) { const was = d.get ? d.get.call(this) : undefined; d.set.call(this, v); if (!d.get || d.get.call(this) !== was) touched.push([this, name, v]); } } : { ...d, value(...a) { touched.push([this, name, a[0]]); return d.value.apply(this, a); } }); };
  if (!('options' in Element0.prototype)) Object.defineProperty(Element0.prototype, 'options', { get() { return this.querySelectorAll('option'); }, configurable: true });
  const began = performance.now();
  await import(pathToFileURL(path.join(PAGE, entry)).href);
  const started = performance.now() - began;
  for (const n of ['textContent', 'innerHTML', 'hidden', 'className', 'setAttribute', 'removeAttribute', 'replaceChildren', 'append', 'disabled', 'value']) watch(n);
  return {
    page, asked, loaded, errors, started, streams, frames, listeners,
    state(s) { const es = streams.filter((q) => !q.closed).at(-1); es.onmessage({ data: JSON.stringify(s) }); },
    drawFrames(now = performance.now()) { const now1 = frames.splice(0); for (const f of now1) f(now); return now1.length; },
    touched() { const all = touched.splice(0); return all; },
    async wait(ok, ms = 8000) { const end = Date.now() + ms; while (!ok()) { if (Date.now() > end) throw new Error('it did not come'); await new Promise((r) => { setTimeout(r, 20); }); } },
  };
}
