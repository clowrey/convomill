// link.js - the stream of states from the machine service, for all pages: state(s) for each one, lost() when the
// service is not heard of any more. The service says something at least every few seconds; silence without an error (a
// tablet that slept, a dropped Wi-Fi) is a lost link too, and the stream is opened again.
//
// The first state is a whole one; after it the service sends only what is another now, and it is put together here: a page always gets all of it.
// While nobody can see the page, a machine that only moves is told of once a second. Everything else comes at once, seen or not: what stops, asks for a
// tool, fails or calls somebody.
export const SILENT_MS = 7000;
export const HIDDEN_MS = 1000;
/** it says something every 2 s: a bit more than that without a word, and nobody can be sure how the machine is */
export const DOUBT_MS = 3000;
/** what changes while a machine moves and nothing else happens */
const MOVING = new Set(['t', 'pos_work', 'pos_mach', 'dtg', 'feed_rate', 'spindle_rpm', 'line', 'ngc_line', 'live_seg']);
/** A machine that counts in mm says its places and its feed in mm (machine_metric). Every page reckons in inches, as the program's moves are: they are made inches here, for all pages at once */
export function inInches(s) {
  if (!s || !s.machine_metric) return s;
  const list = (v) => (Array.isArray(v) ? v.map((q) => q / 25.4) : v);
  return { ...s, pos_work: list(s.pos_work), pos_mach: list(s.pos_mach), dtg: list(s.dtg), feed_rate: s.feed_rate / 25.4 };
}
// the service's own time as it was heard last, in a state or a ping. Every request sends it back (login.js), so that the service knows how old the picture was that somebody pressed by: an order to
// move that hung on a bad link for seconds is refused there (server/machine/late_order.py). No clock of this device has a part in it. ('' after a word without the time, from a service of another version: then nothing is said of it)
let heardAt = '';
export const seen = () => heardAt;
const hear = (t) => { if (Number.isFinite(Number.parseFloat(t))) heardAt = String(t); };
const onlyMoves = (now, change) => Object.keys(change).every((k) => MOVING.has(k) || (k === 'sim' && !!now && ['on', 'active', 'held', 'done', 'run_id'].every((q) => now.sim[q] === change.sim[q])));

/** an answer that something is reckoned with, a price say: it is asked for again until it has come. good(answer): it is one; still(): it is wanted yet, else null comes back */
export async function askTill(ask, good = (r) => !!r, still = () => true, pause = 1000) {
  while (still()) {
    const r = await Promise.resolve().then(ask).catch(() => null);
    if (good(r)) return r;
    await new Promise((done) => { setTimeout(done, pause); });
  }
  return null;
}

/** known(on): whether the state is that of this moment, for what has to be sure of it. true comes after that state, false at once */
export function listen(url, { state, lost, known = () => {}, now = () => performance.now(), every = setInterval }) {
  let es, tid = 0, heard = now(), pings = false, down = false;
  let all = null, waits = false, told = -Infinity;            // the state as it is, whether the page has not got it yet, when it got the last one
  const page = globalThis.document;
  const unseen = () => !!page && page.hidden === true;
  let sure = null;
  const say = (on) => { if (sure !== on) { sure = on; known(on); } };
  const alive = () => { heard = now(); clearTimeout(tid); tid = 0; };
  const gone = () => { tid = 0; if (!down) { down = true; lost(); } };
  const tell = () => { waits = false; told = now(); state(inInches(all)); };
  const open = () => {
    const own = es = new EventSource(`${url}?changes=1`);
    all = null;
    say(false);
    own.onmessage = (e) => { alive(); down = false; all = JSON.parse(e.data); hear(all.t); tell(); say(true); };
    own.addEventListener('change', (e) => {
      if (own !== es || !all) return;
      alive();
      const change = JSON.parse(e.data), quiet = unseen() && !down && onlyMoves(all, change);
      down = false;
      hear(change.t);
      all = { ...all, ...change };
      if (quiet && now() - told < HIDDEN_MS) waits = true; else tell();
      say(true);
    });
    own.addEventListener('ping', (e) => { pings = true; alive(); heardAt = ''; hear((e || {}).data); if (own === es && all) say(true); });
    own.addEventListener('login', (e) => { alive(); dispatchEvent(new CustomEvent('login', { detail: JSON.parse(e.data) })); });      // who may do what has changed (login.js)
    own.onerror = () => { say(false); if (!tid && !down) tid = setTimeout(gone, 1200); };
  };
  open();
  if (globalThis.addEventListener) addEventListener('login-new', () => { es.close(); open(); });        // the stream is this page's as it was when it was opened
  if (page && page.addEventListener) page.addEventListener('visibilitychange', () => { if (unseen()) return; if (waits) tell(); if (pings) say(false); });          // it is looked at again: as it is now. (Clocks stand still while a phone sleeps: only the next word makes it sure)
  every(() => {
    if (waits && all) tell();               // it moved, and then stood still
    if (pings && now() - heard > DOUBT_MS) say(false);
    if (!pings || now() - heard < SILENT_MS) return;        // (the offline build has no pings and can't lose itself)
    heard = now();
    clearTimeout(tid);
    gone();
    es.close();
    open();                                                 // it begins with the state as it is
  }, 1000);
}
