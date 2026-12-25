// link.js - the stream of states from the machine service, for all pages: state(s) for each one, lost() when the
// service is not heard of any more. The service says something at least every few seconds; silence without an error (a
// tablet that slept, a dropped Wi-Fi) is a lost link too, and the stream is opened again.
//
// The first state is a whole one; after it the service sends only what is another now, and it is put together here: a page always gets all of it.
// While nobody can see the page, a machine that only moves is told of once a second. Everything else comes at once, seen or not: what stops, asks for a
// tool, fails or calls somebody.
export const SILENT_MS = 7000;
export const HIDDEN_MS = 1000;
/** what changes while a machine moves and nothing else happens */
const MOVING = new Set(['t', 'pos_work', 'pos_mach', 'dtg', 'feed_rate', 'spindle_rpm', 'line', 'ngc_line', 'live_seg']);
const onlyMoves = (now, change) => Object.keys(change).every((k) => MOVING.has(k) || (k === 'sim' && !!now && ['on', 'active', 'held', 'done', 'run_id'].every((q) => now.sim[q] === change.sim[q])));

export function listen(url, { state, lost, now = () => performance.now(), every = setInterval }) {
  let es, tid = 0, heard = now(), pings = false, down = false;
  let all = null, waits = false, told = -Infinity;            // the state as it is, whether the page has not got it yet, when it got the last one
  const page = globalThis.document;
  const unseen = () => !!page && page.hidden === true;
  const alive = () => { heard = now(); clearTimeout(tid); tid = 0; };
  const gone = () => { tid = 0; if (!down) { down = true; lost(); } };
  const tell = () => { waits = false; told = now(); state(all); };
  const open = () => {
    const own = es = new EventSource(`${url}?changes=1`);
    all = null;
    own.onmessage = (e) => { alive(); down = false; all = JSON.parse(e.data); tell(); };
    own.addEventListener('change', (e) => {
      if (own !== es || !all) return;
      alive();
      const change = JSON.parse(e.data), quiet = unseen() && !down && onlyMoves(all, change);
      down = false;
      all = { ...all, ...change };
      if (quiet && now() - told < HIDDEN_MS) waits = true; else tell();
    });
    own.addEventListener('ping', () => { pings = true; alive(); });
    own.addEventListener('login', (e) => { alive(); dispatchEvent(new CustomEvent('login', { detail: JSON.parse(e.data) })); });      // who may do what has changed (login.js)
    own.onerror = () => { if (!tid && !down) tid = setTimeout(gone, 1200); };
  };
  open();
  if (globalThis.addEventListener) addEventListener('login-new', () => { es.close(); open(); });        // the stream is this page's as it was when it was opened
  if (page && page.addEventListener) page.addEventListener('visibilitychange', () => { if (waits && !unseen()) tell(); });          // it is looked at again: as it is now
  every(() => {
    if (waits && all) tell();               // it moved, and then stood still
    if (!pings || now() - heard < SILENT_MS) return;        // (the offline build has no pings and can't lose itself)
    heard = now();
    clearTimeout(tid);
    gone();
    es.close();
    open();                                                 // it begins with the state as it is
  }, 1000);
}
