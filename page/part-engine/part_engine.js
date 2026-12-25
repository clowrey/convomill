// Runs PART page scripts: starts part_worker.js in a sandboxed frame, gives it Python, build123d and
// mill.py (with its letters, stick_font.py and sign_text.py), and hands back the part. Python's files come from the two hosts in part_files.js, each
// checked against its hash, and are kept in the browser, so the internet is needed the first time only. All that the first part needs is asked for at once,
// while Python starts; what hardly any part needs comes later (LATER). When to begin with it, before anybody asks for a part: soon.js.
import { ROOT, FILES, isLater, packageOf } from './part_files.js';
import { keyFor, keptPart, keepPart } from './part_kept.js';
import { unasked, isPhone } from './soon.js';

const HERE = import.meta.url;
const STORE = 'part-python-1';
const FRAME = `<!DOCTYPE html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob:; worker-src blob:">
<script>onmessage = (e) => {
  if (e.source !== parent || !e.data.worker) return;
  const w = new Worker(URL.createObjectURL(new Blob([e.data.worker], { type: 'text/javascript' })));
  w.onerror = (x) => parent.postMessage({ partWorker: String(x.message || 'the worker did not start') }, '*');
  w.postMessage({ port: e.ports[0] }, [e.ports[0]]);
};</script>`;

const NOW = FILES.filter((f) => !isLater(f[0])), REST = FILES.filter((f) => isLater(f[0]));
export const DOWNLOAD_MB = Math.round(NOW.reduce((n, f) => n + f[1], 0) / 1e6);

// one pinned file: from the browser's store, else downloaded and kept
async function pinned(url, onBytes) {
  const f = FILES.find((x) => x[0] === url);
  if (!f) throw new Error('not one of the part engine\'s files: ' + url.slice(0, 120));
  let store = null;
  try { store = await caches.open(STORE); } catch { store = null; }   // needs https or localhost
  const kept = store && await store.match(url).catch(() => null);
  if (kept) {
    const body = await kept.arrayBuffer();
    if (body.byteLength === f[1]) { onBytes(f[1], true); return body; }
  }
  let r;
  try {
    r = await fetch(url, { integrity: 'sha256-' + f[2], credentials: 'omit', referrerPolicy: 'no-referrer' });
  } catch {
    throw new Error('What builds the part could not be fetched (' + url.split('/').pop() + '). The first part needs the internet');
  }
  if (!r.ok) throw new Error('What builds the part could not be fetched (' + url.split('/').pop() + ', ' + r.status + ')');
  const body = await r.arrayBuffer();
  if (store) store.put(url, new Response(body.slice(0))).catch(() => {});
  onBytes(f[1], false);
  return body;
}

// what Python compiled at an earlier start (keep() in part_worker.js), as two entries of the same store: 'mods' and 'library'. The name says which files and which worker they are of
const compiledName = (worker) => `${ROOT}compiled-${keyFor([new TextEncoder().encode(FILES.map((f) => f[2]).join() + worker)])}-`;
async function compiledBefore(name) {
  const out = {};
  try {
    const store = await caches.open(STORE);
    for (const what of ['mods', 'library']) { const r = await store.match(name + what); if (r) out[what] = await r.arrayBuffer(); }
  } catch { /* nothing is kept here */ }
  return out;
}
async function keepCompiled(name, what, body) {
  try {
    const store = await caches.open(STORE);
    for (const k of await store.keys()) if (k.url.startsWith(`${ROOT}compiled-`) && !k.url.startsWith(name)) await store.delete(k);
    await store.put(name + what, new Response(body));
  } catch { /* a browser that keeps nothing, or has no room */ }
}

const texts = new Map(), LETTERS = ['../../planner/python/sign_text.py', '../../planner/letters/sign_fonts.js', '../../planner/python/gear_teeth.py', '../../planner/python/machine_parts.py'];          // (what mill.py needs besides: carve_text(), spur_gear(), keyed_bore())
/** one of this console's own files */
function text1(u) {
  if (!texts.has(u)) {
    texts.set(u, (async () => {
      const r = await fetch(new URL(u, HERE));
      if (!r.ok) throw new Error(u + ' is missing');
      return r.text();
    })());
    texts.get(u).catch(() => texts.delete(u));
  }
  return texts.get(u);
}
/** a name for what a script makes: it says all that this depends on */
async function nameOf(code, step) {
  const enc = new TextEncoder();
  return keyFor([enc.encode(await text1('../../planner/python/mill.py')), enc.encode(await text1('../../planner/python/stick_font.py')), ...(await Promise.all(LETTERS.map(text1))).map((t) => enc.encode(t)), enc.encode(code), step ? new Uint8Array(step) : new Uint8Array(0)]);
}

const HIDDEN_MS = 300000, REST_MS = 20000, FETCH = 'Fetching the part builder', START = 'Starting the part builder';
/** its files are in this browser already; null: a browser that keeps none, as at another computer's http:// address */
export async function known() {
  if (!globalThis.caches) return null;
  try { const store = await caches.open(STORE); return (await Promise.all(NOW.map(([url]) => store.match(url)))).every(Boolean); } catch { return false; }
}
/** May Python stay between two parts? It takes about a gigabyte with the code of its libraries, and gives nothing back but by ending. On a phone there is no room for that beside planning and drawing.
 *  Elsewhere it stays, but for a long planning (rest(), called by page.js), after a part with very many faces (tris: triangles), and after one that made its own memory (heap, bytes) grow far. It starts again when a size is typed, or with the next part */
export const mayStay = (heap, tris, { phone = isPhone(), memory = globalThis.navigator && navigator.deviceMemory } = {}) => !phone && !(memory <= 4) && !(heap > MOST_HEAP) && !(tris > MOST_TRIS);
export const MOST_HEAP = 400e6, MOST_TRIS = 20000;
const LEAVE_MS = 300;          // (a changed size makes the part twice, as it was and as it will be, one right after the other)
/** onStatus(text, fraction 0..1 or null) while it loads. onStart(): Python begins, and will need its memory */
export function createPartEngine({ onStatus = () => {}, restMs = REST_MS, stays = mayStay, leaveMs = LEAVE_MS, onStart = () => {} } = {}) {
  let live = null;       // {frame, port, ready, fail, run}
  let runs = 0;

  function stop(why = 'Stopped') {
    const l = live;
    live = null;
    if (!l) return;
    clearTimeout(l.leaves);
    l.port.close();
    l.frame.remove();      // ends the worker, also one in an endless loop
    onStatus('', null);    // (nothing is on its way any more)
    l.fail(new Error(why));
    if (l.run) l.run.no(new Error(why));
  }

  let distrust = false;  // what was kept of an earlier start did not work
  function start() {
    if (live) { clearTimeout(live.leaves); return live.ready; }
    onStart();
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.hidden = true;
    frame.srcdoc = FRAME;
    const ch = new MessageChannel();
    const me = { frame, port: ch.port1, run: null };
    me.ready = new Promise((ok, no) => { me.ok = ok; me.fail = no; });
    me.ready.catch(() => {});
    live = me;
    let got = 0, told = false, fetching = false, text = START;          // (told: it is known whether something has to be fetched)
    const total = NOW.reduce((n, f) => n + f[1], 0);
    const tell = () => { if (live === me && told) onStatus(...(fetching && got < total ? [FETCH, got / total] : [text, 1])); };
    const broke = (msg) => { if (live === me) stop(msg); };
    const oops = (e) => {
      if (e.source === frame.contentWindow && e.data && e.data.partWorker) { removeEventListener('message', oops); broke(e.data.partWorker); }
    };
    addEventListener('message', oops);
    me.ready.catch(() => {}).then(() => removeEventListener('message', oops));
    known().then((all) => { told = true; fetching ||= !all; tell(); });
    // all of it at once: it comes while Python starts
    const come = new Map(NOW.map(([url]) => [url, pinned(url, (n, was) => { got += n; if (!was) fetching = true; tell(); })]));
    for (const p of come.values()) p.catch((err) => broke(err.message));
    let name = '', compiled = {};
    me.port.onmessage = async (e) => {
      const m = e.data;
      if (m.get) {
        try {
          const body = await (come.get(m.get) || pinned(m.get, () => {}));
          come.delete(m.get);
          if (live === me) me.port.postMessage({ id: m.id, body }, [body]);
        } catch (err) {
          broke(err.message);
        }
      } else if (m.status) { text = m.status; tell(); }
      else if (m.ready) { me.up = true; onStatus('', null); me.ok(); if (name && !compiled.library) setTimeout(() => { if (live === me && !me.ran) { me.asked = true; me.port.postMessage({ keep: true }); } }, 1500); }
      // (one comes before it is ready, the other when it was asked for before any script ran here: a script can't put another one in its place)
      else if (m.compiled) { const sure = m.compiled === 'library' ? me.asked : !me.up; me.asked = false; if (sure && name && m.body) keepCompiled(name, m.compiled === 'library' ? 'library' : 'mods', m.body); }
      else if (m.result) { const r = me.run; me.run = null; onStatus('', null); if (!stays(m.heap || 0, ((m.result || {}).tris || []).length / 3)) me.leaves = setTimeout(() => { if (live === me && !me.run) stop(); }, leaveMs); if (r) r.ok(m.result); }
      else if (m.failed && !me.up && (compiled.mods || compiled.library)) {           // (that may be at fault: once more without it)
        distrust = true;
        caches.open(STORE).then((c) => Promise.all(['mods', 'library'].map((q) => c.delete(name + q)))).catch(() => {});
        live = null;
        me.port.close();
        me.frame.remove();
        start().then(me.ok, me.fail);
      }
      else if (m.failed) broke(m.failed);
      else if (m.log) console.warn('part:', m.log);
    };
    (async () => {
      const [worker, mill, font, ...letters] = await Promise.all(['./part_worker.js', '../../planner/python/mill.py', '../../planner/python/stick_font.py', ...LETTERS].map(text1));
      if (globalThis.caches) { name = compiledName(worker); compiled = distrust ? {} : await compiledBefore(name); }
      if (live !== me) return;
      frame.onload = () => {
        frame.contentWindow.postMessage({ worker }, '*', [ch.port2]);
        me.port.postMessage({ boot: { root: ROOT, wheels: NOW.map((f) => f[0]).filter((u) => packageOf(u)), more: Object.fromEntries(REST.map((f) => [packageOf(f[0]), f[0]])), mill, font, letters: LETTERS.map((n, i) => [n.split('/').at(-1), letters[i]]), compiled } }, Object.values(compiled));
      };
      document.body.append(frame);
    })().catch((e) => broke(e.message));
    return me.ready;
  }

  // the rest is fetched, not started, some time after the first part: then a script that needs it does so without the internet, too
  let brought = false;
  function bringRest() {
    if (brought || !globalThis.caches) return;
    brought = true;
    setTimeout(async () => {
      // (a program that starts on the machine stops the part builder, and then nothing is fetched beside it either: after the next part)
      try { const store = await caches.open(STORE); for (const [url] of REST) { if (!live) { brought = false; return; } if (!await store.match(url) && unasked({ known: false })) await pinned(url, () => {}); } } catch { /* it comes when it is needed */ }
    }, restMs);
  }

  /** start ahead of the first run. sure: somebody is about to need it, else only when its files are in the browser already */
  async function warm(sure = false) { if (sure || await known()) await start().catch(() => {}); }
  // Python takes some hundred megabytes. A page that nobody has looked at for a while gives them back, and starts it again when it is looked at
  let rests = 0, rested = false;
  document.addEventListener('visibilitychange', () => {
    clearTimeout(rests);
    if (document.hidden) rests = setTimeout(() => { if (live && !live.run) { rested = true; stop(); onStatus('', null); } }, HIDDEN_MS);
    else if (rested) { rested = false; warm(); }
  });

  return {
    get running() { return !!(live && live.run); },
    get loaded() { return !!live; },
    start,
    warm,
    stop,
    /** it gives its memory back, if it makes no part just now */
    rest() { if (live && live.up && !live.run) { stop(); onStatus('', null); } },
    /** The part a script makes: mill.collect()'s data plus {verts, tris, edges, out, ms}, or {error, line, out}.
     *  step: the bytes of the STEP file that step() reads, if there is one. One that was built before comes at once, without Python. */
    async run(code, step = null) {
      if (live && live.run) throw new Error('A part is being made');
      const key = await nameOf(code, step).catch(() => ''), kept = key && await keptPart(key, HERE);
      if (kept) return { ...kept, ms: 0 };
      await start();
      const me = live;
      if (!me) throw new Error('Stopped');
      return new Promise((ok, no) => {
        me.run = { ok: (r) => { ok(r); if (key) keepPart(key, r); bringRest(); }, no };
        me.ran = true;
        me.port.postMessage({ run: { code, id: ++runs, step } });
      });
    },
  };
}
