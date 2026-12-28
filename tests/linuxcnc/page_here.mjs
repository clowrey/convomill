// page_here.mjs - the console's whole page (page.html, page.js) against a running service, without a browser: as much of one as the page asks
// for, over tests/helpers/fake_page.mjs. What imports it (live_page.mjs, air_page.mjs) loads page.js then and presses its buttons.
// node PAGE.mjs WEBDIR PORT
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
const [web, port] = process.argv.slice(2);
export const S = pathToFileURL(`${web}/`).href;
const { createPage } = await import(pathToFileURL(`${web}/tests/helpers/fake_page.mjs`).href);

// ---- as much of a browser as the page asks for; nothing is drawn
const { document } = createPage(fs.readFileSync(`${web}/page/page.html`, 'utf8'));
const fetchHere = globalThis.fetch;
export const base = `http://127.0.0.1:${port}`, cookie = process.env.PAGE_COOKIE || '', store = new Map();
export const errors = [];
export const get = (u, o = {}) => fetchHere(u, cookie ? { ...o, headers: { ...o.headers, Cookie: cookie } } : o);         // PAGE_COOKIE: somebody has logged in
const flat = new Proxy({}, { get: (_t, k) => (k === 'measureText' ? () => ({ width: 5 }) : /Gradient$/.test(String(k)) ? () => ({ addColorStop() {} }) : /ImageData$/.test(String(k)) ? (_a, _b, w = 1, h = 1) => ({ data: new Uint8ClampedArray(4 * w * h) }) : () => undefined), set: () => true });
Object.getPrototypeOf(document.body).getContext = (kind) => (kind === '2d' ? flat : null);
class Quiet { observe() {} disconnect() {} postMessage() {} terminate() {} addEventListener() {} }
class Events {
  constructor(u) { this.heard = {}; this.read(u); }
  addEventListener(n, f) { this.heard[n] = f; }
  close() { this.shut = true; }
  async read(u) {
    let buf = '';
    for await (const c of (await get(new URL(u, base))).body.pipeThrough(new TextDecoderStream())) {
      if (this.shut) return;
      buf += c;
      for (let i = buf.indexOf('\n\n'); i >= 0; i = buf.indexOf('\n\n')) {
        const m = buf.slice(0, i);
        buf = buf.slice(i + 2);
        if (m.startsWith('data: {')) this.onmessage({ data: m.slice(6) }); else if (m.startsWith('event: change\n') && this.heard.change) this.heard.change({ data: m.slice(20) }); else if (this.heard.ping) this.heard.ping({ data: m.replace(/^event: ping\ndata: /, '') });
      }
    }
  }
}
Object.assign(document, { head: document.createElement('head'), defaultView: globalThis, hidden: false, createElementNS: (_n, t) => document.createElement(t) });
Object.assign(globalThis, { document, window: globalThis, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => true, matchMedia: () => ({ matches: false, addEventListener() {} }), getComputedStyle: () => ({ getPropertyValue: () => '' }), devicePixelRatio: 1, innerWidth: 1600, innerHeight: 900,
  localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) }, requestAnimationFrame: (f) => setTimeout(() => f(performance.now()), 30), cancelAnimationFrame: clearTimeout,
  ResizeObserver: Quiet, MutationObserver: Quiet, Worker: Quiet, EventSource: Events, location: new URL(base), caches: { has: async () => false, open: async () => ({ match: async () => null, put: async () => {} }) }, fetch: async (u, o) => (String(u).startsWith('file:') ? new Response(fs.readFileSync(new URL(u))) : String(u).startsWith('http') ? Promise.reject(new Error('no network here')) : get(new URL(u, base), o)) });
process.on('uncaughtException', (e) => errors.push(e));
process.on('unhandledRejection', (e) => errors.push(e));

export const wait = (ms) => new Promise((done) => { setTimeout(done, ms); }), $ = (id) => document.getElementById(id);
export const until = async (what, f, ms = 90000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(60)) { const v = f(); if (v) return v; } throw new Error(`${what}: never came. ${$('checks').textContent.slice(0, 1500)} | ${$('msg').textContent}`); };
export const show = (t) => console.log(`    page: ${t}`);
