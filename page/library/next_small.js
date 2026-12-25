// next_small.js - the small picture of the finished part in the program button and beside each program of the list. It comes after the first picture of the page (next_later.js).
// The service keeps them (small_pictures.py), each under the mark of the part it was drawn for: that mark is in its address, so an old one is never shown. When a program is opened or made
// and there is none of it yet, this page draws it (small_paint.js: from the part's own surface, the big view has nothing to do with it), in a moment in which nothing else is to be done,
// once for each version of a part, and hands it in. A program without a part gets one of its cut block, where the page can work that out; else the plain sign stays (.pic in page.css).
import { paint, png, smallOf } from './small_paint.js';

const MOST = 400, TRIES = 6, AGAIN = 1500;
const idle = () => new Promise((done) => { if (globalThis.requestIdleCallback) requestIdleCallback(() => done(), { timeout: 4000 }); else setTimeout(done, 60); });
const text64 = (bytes) => { let s = ''; for (const b of bytes) s += String.fromCharCode(b); return btoa(s); };
export const addressOf = (name, v) => `/api/catalog/small?name=${encodeURIComponent(name)}&v=${v}`;

/** the picture of a part that is no program yet: an address for an <img>, or '' */
export async function pictureOf(made, setup = '') { const s = smallOf(made, setup); return s ? `data:image/png;base64,${text64(await png(s))}` : ''; }

/**
 * button: where that of the open program goes. ctx: {post(url, body), get(url), may(): this page may keep something, open(): {name: the open program's file, version}, or null,
 *   part(): {v: the mark of the part, made, setup} once the part of the open program is built and is the one that is kept, else null, cut(): its cut block {field, bottom}, or null: not now,
 *   later(f, ms), wait(): a quiet moment, load(url): an address for an <img>, or ''}
 */
export function createSmall(button, ctx) {
  const later = ctx.later || ((f, ms) => setTimeout(f, ms)), wait = ctx.wait || idle, had = new Map();         // had: `${mark} ${name}` -> an address to show, or the promise of one
  const load = ctx.load || (async (url) => { const r = await fetch(url); return r.ok ? URL.createObjectURL(await r.blob()) : ''; });
  let shown = '', at = null, no = 0, again = 0;

  const put = (tile, url) => {
    let i = tile.querySelector('img');
    if (!url) { if (i) i.remove(); return; }
    if (!i) { i = document.createElement('img'); i.alt = ''; i.draggable = false; tile.append(i); }
    if (i.src !== url) i.src = url;
  };
  const keep = (key, url) => {
    had.set(key, url);
    // (an address of a picture that nobody shows is let go; it can be asked for again)
    if (had.size > MOST) { const [k, u] = had.entries().next().value; had.delete(k); if (typeof u === 'string' && u.startsWith('blob:') && k !== shown) URL.revokeObjectURL(u); }
    return url;
  };
  const key = (name, v) => `${v} ${name}`;
  function bring(name, v) {
    const k = key(name, v), it = had.get(k);
    if (it !== undefined) return it;
    const p = load(addressOf(name, v)).catch(() => '').then((url) => { if (url) keep(k, url); else had.delete(k); return url; });
    had.set(k, p);
    return p;
  }

  // ---------------------------------------------------------------- the list: only for rows that are seen
  const names = new WeakMap(), seen = globalThis.IntersectionObserver ? new IntersectionObserver((all) => { for (const q of all) if (q.isIntersecting) { seen.unobserve(q.target); fetchFor(q.target); } }, { rootMargin: '120px' }) : null;
  async function fetchFor(tile) { const { name, v } = names.get(tile), url = await bring(name, v); if (names.get(tile).v === v) put(tile, url); }
  /** tile: of this program of the list */
  function row(tile, f) {
    if (!f.small) return;
    names.set(tile, { name: f.name, v: f.small });
    const it = had.get(key(f.name, f.small));
    if (typeof it === 'string') put(tile, it); else if (seen) seen.observe(tile); else fetchFor(tile);
  }

  // ---------------------------------------------------------------- the open program
  async function show(name, v) {
    const url = await bring(name, v);
    if (at && at.name === name && at.v === v) { shown = key(name, v); put(button, url); }
  }
  /** the open program, its part or what is known of it has changed; resolves when nothing more is done for it now */
  function changed() {
    const now = ctx.open(), mine = (no += 1);
    clearTimeout(again);
    if (!now) { at = null; put(button, ''); return Promise.resolve(); }
    if (!at || at.name !== now.name) { at = { name: now.name, v: '' }; put(button, ''); }          // (never that of another program)
    return ask(mine, TRIES).catch((e) => console.warn('small picture:', e));
  }
  async function ask(mine, left) {
    const live = () => mine === no;
    await wait();
    if (!live()) return;
    const { name, version } = ctx.open() || {}, said = name ? await ctx.get(`/api/catalog/small?name=${encodeURIComponent(name)}`) : null;
    if (!live() || !said || !said.ok) return;
    if (at.v !== said.v) { at.v = said.v; if (shown !== key(name, said.v)) put(button, ''); }
    if (said.there || typeof had.get(key(name, said.v)) === 'string') { await show(name, said.v); return; }
    if (!said.draw) return;
    await wait();
    if (!live() || (ctx.open() || {}).version !== version) return;
    let shades = null;
    if (said.of === 'part') {
      const p = ctx.part();
      if (!p || p.v !== said.v) return;                    // (it is built only now, or read anew: changed() comes again then)
      shades = smallOf(p.made, p.setup);
    } else {
      const cut = ctx.cut();
      if (!cut) { if (left > 1) again = later(() => (live() ? ask(mine, left - 1).catch(() => {}) : null), AGAIN); return; }          // the cut has to be worked out first
      shades = paint(cut);
    }
    if (!shades) return;
    const bytes = await png(shades);
    keep(key(name, said.v), `data:image/png;base64,${text64(bytes)}`);
    if (!live()) return;
    await show(name, said.v);
    if (ctx.may()) await ctx.post('/api/catalog', { action: 'small', name, v: said.v, data: text64(bytes) });
  }
  return { row, changed, put };
}
