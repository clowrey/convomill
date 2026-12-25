// clock.js - the time of a page that is filmed a picture at a time (film.mjs puts it into the page before anything else runs): performance.now(), Date, timers, requestAnimationFrame and the
// styles' transitions and animations go by a clock that stands until step() is called, and then goes on by exactly one picture. So a picture may take a second to draw and the film is smooth all
// the same. live(true) lets it go by itself, for what is waited for and not filmed. Workers, the part engine's frame and the service keep the real time.
// The function is given to the browser as text: it uses nothing from outside itself. Tests: test_film.mjs.
export function installClock(w, { begins = 1767982200000, most = 20000, dateless = false } = {}) {
  const real = { now: w.performance.now.bind(w.performance), later: w.setTimeout.bind(w), Date: w.Date, fetch: w.fetch && w.fetch.bind(w) };
  const timers = new Map(), seen = new WeakMap(), hopper = new MessageChannel(), hops = [];
  let frames = new Map(), t = 0, ids = 0, order = 0, going = null, asks = 0, wrong = [];
  hopper.port1.onmessage = () => hops.shift()();
  if (hopper.port1.unref) hopper.port1.unref();
  /** lets the browser do what waits: answers, messages of workers, promises */
  const hop = () => new Promise((ok) => { hops.push(ok); hopper.port2.postMessage(0); });
  const call = (f, ...a) => { try { if (typeof f === 'function') f.apply(w, a); else (0, w.eval)(String(f)); } catch (e) { wrong.push(String((e && e.stack) || e)); if (w.console) w.console.error(e); } };
  const put = (f, ms, args, every) => { ids += 1; timers.set(ids, { id: ids, f, args, at: t + Math.max(1, Number(ms) || 0), every: every ? Math.max(4, Number(ms) || 0) : 0, n: order += 1 }); return ids; };
  const set = (o, k, v) => Object.defineProperty(o, k, { value: v, configurable: true, writable: true });
  set(w.performance, 'now', () => t);
  set(w, 'setTimeout', (f, ms, ...a) => put(f, ms, a, false));
  set(w, 'setInterval', (f, ms, ...a) => put(f, ms, a, true));
  set(w, 'clearTimeout', (id) => { timers.delete(id); });
  set(w, 'clearInterval', (id) => { timers.delete(id); });
  set(w, 'requestAnimationFrame', (f) => { ids += 1; frames.set(ids, f); return ids; });
  set(w, 'cancelAnimationFrame', (id) => { frames.delete(id); if (now1) now1.delete(id); });
  set(w, 'requestIdleCallback', (f) => put(() => f({ didTimeout: false, timeRemaining: () => 8 }), 1, [], false));
  set(w, 'cancelIdleCallback', (id) => { timers.delete(id); });
  const RealDate = real.Date;
  function FilmDate(...a) { if (!new.target) return new RealDate(begins + t).toString(); return a.length ? Reflect.construct(RealDate, a, new.target) : Reflect.construct(RealDate, [begins + t], new.target); }
  FilmDate.prototype = RealDate.prototype;
  Object.setPrototypeOf(FilmDate, RealDate);
  FilmDate.now = () => begins + t;
  set(w, 'Date', FilmDate);
  // (no day in a film: it would only say when it was made)
  if (dateless) RealDate.prototype.toLocaleDateString = () => '';
  // (what is asked of the service is waited for, so that its answer is in the next picture; not what comes from elsewhere)
  if (real.fetch) set(w, 'fetch', async (what, o) => { const url = String((what && what.url) || what), mine = !/^https?:/.test(url) || url.startsWith(w.location.origin); if (mine) asks += 1; try { const r = await real.fetch(what, o); if (mine && !/event-stream/.test(r.headers.get('content-type') || '')) await r.clone().arrayBuffer().catch(() => {}); if (mine && shut) await new Promise((ok) => pass(ok)); return r; } finally { if (mine) asks -= 1; } });
  let now1 = null;
  // ---- a gate for what comes from outside: answers of the service, of workers, of the part engine. While it is shut they wait in line. What is made in ten seconds would else be there after a few
  // pictures already, in the middle of whatever is filmed, and with it the page's own steps from the old to the new
  let shut = null;
  const pass = (f) => { if (shut) shut.push(f); else f(); };
  for (const kind of ['Worker', 'MessagePort', 'EventSource']) {
    const proto = w[kind] && w[kind].prototype, own = proto && Object.getOwnPropertyDescriptor(proto, 'onmessage');
    if (!own || !own.set) continue;
    const kept = new WeakMap();
    Object.defineProperty(proto, 'onmessage', { ...own, get() { return kept.get(this) || null; }, set(f) { kept.set(this, f); own.set.call(this, f && ((e) => pass(() => f.call(this, e)))); } });
  }
  const stream = w.EventSource && w.EventSource.prototype, listen = stream && stream.addEventListener;
  if (listen) stream.addEventListener = function (name, f, ...o) { return listen.call(this, name, typeof f === 'function' ? (e) => pass(() => f.call(this, e)) : f, ...o); };
  /** transitions and animations stand where this clock has them */
  function styles() {
    const d = w.document;
    if (!d || !d.getAnimations) return;
    for (const a of d.getAnimations()) {
      let q = seen.get(a);
      if (!q) { q = a.playState === 'running' ? { from: t, was: Number(a.currentTime) || 0 } : { off: true }; seen.set(a, q); if (!q.off) a.pause(); }
      if (q.off) continue;
      const to = q.was + (t - q.from) * (a.playbackRate || 1), end = a.effect ? Number(a.effect.getComputedTiming().endTime) : 0;
      if (to >= end) { q.off = true; try { a.finish(); } catch { a.cancel(); } } else a.currentTime = to;
    }
  }
  async function step(ms = 1000 / 60) {
    const to = t + ms;
    for (let n = 0; ; n += 1) {
      let next = null;
      for (const q of timers.values()) if (q.at <= to + 1e-9 && (!next || q.at < next.at || (q.at === next.at && q.n < next.n))) next = q;
      if (!next) break;
      if (n > most) throw new Error('timers without an end');
      t = Math.max(t, next.at);
      if (next.every) { next.at = t + next.every; next.n = order += 1; } else timers.delete(next.id);
      call(next.f, ...next.args);
      await null;
    }
    t = to;
    styles();
    now1 = frames;
    frames = new Map();
    for (const [id, f] of now1) if (now1.has(id)) { call(f, t); await null; }
    now1 = null;
    await hop();
    styles();
  }
  async function run(q) { let was = real.now(); while (q.on) { const n = real.now(); await step(Math.min(50, Math.max(1, n - was))); was = n; await new Promise((ok) => real.later(ok, 6)); } }
  return {
    step,
    get now() { return t; },
    /** true: it goes by itself; false: it stands again (a promise: once it does) */
    async live(on) { if (on) { if (!going) { going = { on: true }; going.done = run(going); } } else if (going) { const q = going; going = null; q.on = false; await q.done; } },
    /** nothing is asked of the service any more; false: it took longer than ms */
    async quiet(ms = 4000) { const end = real.now() + ms; await hop(); if (shut) return true; while (asks) { if (real.now() > end) return false; await new Promise((ok) => real.later(ok, 4)); } await hop(); return true; },
    real, hop,
    /** true: nothing comes in from now on; false: all that waited does, in its order */
    gate(on) { if (on) shut ||= []; else if (shut) { const q = shut; shut = null; for (const f of q) f(); } },
    /** what went wrong in the page's own timers and frames since it was asked */
    faults() { return wrong.splice(0); },
  };
}

/** the pointer: a headless page has none, so one is drawn. set(x, y, press): press 0 to 1; a ring shows it */
export function installPointer(w) {
  const d = w.document, box = d.createElement('div'), ring = d.createElement('div');
  box.id = 'film-pointer';
  box.style.cssText = ring.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;will-change:transform';
  box.innerHTML = '<svg viewBox="0 0 24 24" width="30" height="30" style="display:block;transform-origin:4px 2px;filter:drop-shadow(0 2px 3px rgba(0,0,0,.55))"><path d="M4 2l15 11-7 1.2 4 7.3-3 1.5-3.9-7.4L4 20z" fill="#fff" stroke="#111" stroke-width="1.5" stroke-linejoin="round"/></svg>';
  ring.style.cssText += ';width:44px;height:44px;border-radius:50%;border:2.5px solid #fbbf24;box-sizing:border-box;opacity:0';
  // (the caret in a field would blink by the real time, and scrolling by itself would go by it too)
  const css = d.createElement('style');
  css.textContent = '*{caret-animation:manual!important;scroll-behavior:auto!important}::-webkit-datetime-edit{color:transparent!important}';
  d.head.append(css);
  d.documentElement.append(ring, box);
  return (x, y, press = 0, wave = 0) => {
    box.style.transform = `translate(${(x - 5).toFixed(2)}px,${(y - 2.5).toFixed(2)}px)`;
    box.firstChild.style.transform = `scale(${(1 - 0.16 * press).toFixed(3)})`;
    ring.style.transform = `translate(${(x - 22).toFixed(2)}px,${(y - 22).toFixed(2)}px) scale(${(0.35 + 0.75 * wave).toFixed(3)})`;
    ring.style.opacity = (wave > 0 && wave < 1 ? 0.9 * (1 - wave) : 0).toFixed(3);
  };
}
