// Offline ConvoMill console: runs the real web service (server.py with its demo machine) in
// this page with Pyodide. Loaded as a classic script before app.js, it answers the page's
// fetch('/api/...') calls and its EventSource('/api/events') stream from Python. Python runs in a
// worker (offline_worker.js), so that it never holds up drawing or a finger on the glass; where a
// browser allows no worker it runs in the page. Both ways it is offline_host.js that runs it.
// online-copy/build.py copies these files next to the console's static files.
//
// The new page does not wait for Python: what it asks at its start was answered when it was built (first_answers.py; the page names the folder and the mark of
// its build). Python starts behind it, with the same numbers, and takes over. What only the service can do waits for it ('service-waits', 'service-here': page.js says so).
// Somebody with programs, tools or prices of their own in this browser sees those: then everything waits, as it does on the other pages.
(() => {
  window.publicCopy = true;       // (page/new-part/welcome.js, and the vise in the picture)
  const PYODIDE = 'https://cdn.jsdelivr.net/pyodide/v0.29.0/full/';
  const realFetch = window.fetch.bind(window);
  const RealEventSource = window.EventSource;
  const streams = new Set();
  let lastState = '';
  let booted = false;
  const made = document.currentScript && document.currentScript.dataset.first ? { ...document.currentScript.dataset } : null;

  // Boot log: shown on the loading screen, and saved to the artifact's db when the page is a
  // claude.ai artifact that declares one, so a stall can be diagnosed from outside.
  const T0 = performance.now();
  const log = [];
  const pending = new Map();      // CDN downloads still running: url -> start ms
  const since = () => Math.round(performance.now() - T0);
  let dbP = null;
  let saveTid = 0;
  function save() {
    if (saveTid) return;
    saveTid = setTimeout(async () => {
      saveTid = 0;
      try {
        if (!dbP) {
          dbP = window.claude && window.claude.use
            ? Promise.race([window.claude.use('db'), new Promise((r) => setTimeout(() => r(null), 15000))]).catch(() => null)
            : Promise.resolve(null);
        }
        const db = await dbP;
        if (db) await db.doc('boot/last').set({ log, booted, pending: [...pending.keys()], ua: navigator.userAgent, when: new Date().toISOString() });
      } catch (e) { /* no db here */ }
    }, 800);
  }
  function note(msg) {
    log.push(since() + ' ms  ' + msg);
    console.log('[offline] ' + msg);
    const el = document.getElementById('offline-log');
    if (el) el.textContent = log.slice(-14).join('\n');
    save();
  }
  window.addEventListener('error', (e) => {
    const t = e.target;
    if (t && t !== window && (t.src || t.href)) { note('could not load ' + (t.src || t.href)); if (t.type === 'module') halfThere(); }
    else note('error: ' + (e.message || e) + (e.filename ? ' (' + e.filename.split('/').pop() + ':' + e.lineno + ')' : ''));
  }, true);
  window.addEventListener('unhandledrejection', (e) => note('unhandled: ' + ((e.reason && e.reason.message) || e.reason)));
  document.addEventListener('securitypolicyviolation', (e) => note('blocked by the page policy: ' + e.blockedURI + ' (' + e.violatedDirective + ')'));

  // One of the page's many files did not arrive: then none of its scripts run and it would stand empty for ever. It loads once more by itself (what did arrive is
  // in the browser's cache); after that it says so.
  // (page: it has said so already, and that all comes back with the network. Then the line about Python is not said as well: on a phone they would lie one over the other)
  const AGAIN = 'page-again', told = { page: false, box: null };
  const alone = () => { told.page = true; if (told.box) { told.box.remove(); told.box = null; } };
  function halfThere() {
    if (navigator.onLine === false) {          // (loading it again now would take away what is there)
      alone();
      const say = document.getElementById('msg');
      if (say) say.textContent = 'There is no network. The rest of the page comes when it is back';
      window.addEventListener('online', () => window.location.reload(), { once: true });
      return;
    }
    try { if (!sessionStorage.getItem(AGAIN)) { sessionStorage.setItem(AGAIN, '1'); window.location.reload(); return; } } catch { /* nothing is kept here: it could go on for ever */ }
    alone();
    const m = document.getElementById('msg');
    if (m) m.textContent = 'Part of this page did not arrive. Please load it again';
  }

  window.addEventListener('page-missing', halfThere);          // (first_look.js)

  const overlay = document.createElement('div');
  overlay.id = 'offline-boot';
  overlay.style.cssText = 'position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;' +
    'flex-direction:column;gap:12px;background:#0d1117;color:#c9d1d9;font:16px system-ui,sans-serif;text-align:center';
  overlay.innerHTML = '<div style="font:700 22px system-ui">ConvoMill console: offline simulator</div>' +
    '<div id="offline-step">Loading Python (about 10 MB the first time)…</div>' +
    '<div style="opacity:.6;font-size:13px;max-width:34em">The real console service and a simulated machine run in this page. Nothing connects to a mill.</div>' +
    '<pre id="offline-log" style="margin-top:14px;font:12px ui-monospace,Consolas,monospace;opacity:.75;text-align:left;white-space:pre-wrap;max-width:90vw"></pre>';
  const step = (t) => { const el = document.getElementById('offline-step'); if (el) el.textContent = t; };
  const showOverlay = () => { if (!document.body) { document.addEventListener('DOMContentLoaded', () => { if (!booted) showOverlay(); }); return; } document.body.appendChild(overlay); document.getElementById('offline-log').textContent = log.slice(-14).join('\n'); };

  // ---- the answers made beforehand
  /** what this browser keeps for the service (offline_host.js): the program that was open last, null when there is something of the visitor's own */
  function lastOpen() {
    return new Promise((res, rej) => {
      const open = indexedDB.open('console-programs', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('files');
      open.onerror = open.onblocked = () => rej(open.error || new Error('blocked'));
      open.onsuccess = () => {
        const db = open.result, tr = db.transaction('files', 'readonly'), s = tr.objectStore('files'), keys = s.getAllKeys(), own = s.get('own'), last = s.get('last');
        tr.oncomplete = () => { db.close(); res((own.result || []).length || keys.result.some((k) => String(k).startsWith('state ')) ? null : String(last.result || '')); };
        tr.onerror = tr.onabort = () => { db.close(); rej(tr.error); };
      };
    });
  }
  /** the tools and prices that were said here are told to the service at the start (page.js: tellTools, loadShop) */
  function toldBefore() {
    try { return Object.keys(localStorage).some((k) => /^next\.(tools|shop)-/.test(k)); } catch { return false; }
  }
  /** null after a second and a half in which the page could listen. (While a slow phone reads its scripts nothing is heard for seconds: one long timer would be over before the store's answer
   * had its turn, and then the visitor waited for all of Python) */
  async function longEnough() {
    for (let i = 0; i < 30; i += 1) await new Promise((r) => { setTimeout(r, 50); });
    return null;
  }
  async function beforehand() {
    if (!made || toldBefore()) return null;
    const last = await Promise.race([lastOpen().catch(() => ''), longEnough()]);
    if (last === null) return null;
    const name = last || made.program, r = await realFetch(`${made.first}${encodeURIComponent(name)}.json`), got = r.ok ? await r.json() : {};
    return got.mark === made.mark && got.program === name ? got : null;
  }
  const first = beforehand().catch(() => null).then((f) => {
    if (f) lastState = JSON.stringify(f.state); else if (!booted) showOverlay();
    return f;
  });
  // the part is in the view before the page's own scripts are there (page/first_look.js)
  if (made) window.firstAnswer = async (url) => { const f = await first, a = f && f.answers[url]; return a ? JSON.parse(a[2]) : null; };
  // on a slow line the page stands empty for some seconds: it says why, until it has its first state
  const slow = () => { const m = !streams.size && !overlay.isConnected && document.getElementById('msg'); if (m && !m.textContent) m.textContent = 'Loading the first part'; };
  if (made) setTimeout(slow, 700);
  const answerOf = ([status, type, body]) => new Response(typeof body === 'string' ? body : Uint8Array.from(atob(body.b64), (c) => c.charCodeAt(0)), { status, headers: { 'Content-Type': type || 'text/plain' } });
  // somebody pressed something that only the service can do: the page says that it is still loading
  let pressed = -Infinity, waiting = 0;
  for (const n of ['pointerdown', 'pointerup', 'keydown']) window.addEventListener(n, () => { pressed = performance.now(); }, true);
  async function service() {
    begin();
    const said = !booted && performance.now() - pressed < 1500;
    if (said && (waiting += 1) === 1) window.dispatchEvent(new Event('service-waits'));
    try { return await ready; } finally { if (said && (waiting -= 1) === 0) window.dispatchEvent(new Event('service-here')); }
  }

  function loadScript(src) {
    return new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = res;
      s.onerror = () => rej(new Error('could not load ' + src));
      document.head.appendChild(s);
    });
  }

  function emit(es, data) {
    const ev = new MessageEvent('message', { data });
    if (typeof es.onmessage === 'function') es.onmessage(ev);
    es.dispatchEvent(ev);
  }

  function onState(js) {
    // (the service begins with the state that the page has already)
    if (!booted && lastState && JSON.stringify({ ...JSON.parse(js), t: 0 }) === JSON.stringify({ ...JSON.parse(lastState), t: 0 })) return;
    lastState = js;
    for (const es of streams) emit(es, js);
  }
  const onText = (kind, text) => (kind === 'step' ? step(text) : kind === 'warn' ? console.warn('[py]', text) : kind === 'log' ? console.log('[py]', text) : note(text));

  /** Python in a worker: {request}; rejects when there can be none */
  function inWorker(from) {
    return new Promise((res, rej) => {
      const w = new Worker('offline_worker.js');
      const calls = new Map();
      let id = 0;
      w.onerror = (e) => { w.terminate(); rej(new Error(e.message || 'the worker did not start')); };
      w.onmessage = ({ data: m }) => {
        if (m.state) onState(m.state);
        else if (m.id) { const c = calls.get(m.id); calls.delete(m.id); if (m.error) c.rej(new Error(m.error)); else c.res(m.answer); }
        else if (m.text) onText(m.kind, m.text);
        else if (m.failed) { w.terminate(); rej(new Error(m.failed)); }
        else if (m.ready) {
          w.onerror = (e) => console.error('[offline] worker', e.message);
          res({ request: (...what) => new Promise((ok, no) => { calls.set(id += 1, { res: ok, rej: no }); w.postMessage({ id, what }); }) });
        }
      };
      w.postMessage({ start: PYODIDE, begin: from, dear });
    });
  }
  async function inPage(from) {
    await loadScript('offline_host.js');
    return window.startOfflineHost({ pyodide: PYODIDE, begin: from, dear, load: loadScript, say: onText, onState });
  }

  // ---- the network went while Python was on its way. What is on the page stays there and can be looked at, turned and played; the rest goes on by itself
  const reached = () => realFetch('offline_worker.js', { cache: 'no-store' }).then((r) => r.ok, () => false);
  function sayLost() {
    const lost = told.box = document.createElement('div');
    lost.id = 'offline-lost';
    lost.setAttribute('role', 'status');
    lost.style.cssText = 'position:fixed;z-index:99999;right:12px;bottom:168px;box-sizing:border-box;width:min(440px,calc(100vw - 24px));padding:12px 14px;display:flex;gap:12px;align-items:center;' +
      'background:#2e2206;color:#ecebe6;border:1px solid #fbbf24;border-radius:12px;font:15px/1.4 system-ui,sans-serif';
    lost.innerHTML = '<span style="flex:1">There is no network. What you see stays. Changing the part goes on when the network is back.</span><button type="button" style="flex:none">Try again</button>';
    document.body.appendChild(lost);
  }
  /** until it may be there again: the browser says so, somebody presses the button, or a while has gone by */
  function network() {
    note('no network');
    step('There is no network. It goes on by itself when it is back');
    if (!overlay.isConnected && !told.box && !told.page && document.body) sayLost();
    return new Promise((r) => { const on = () => { clearTimeout(t); window.removeEventListener('online', on); r(); }, t = setTimeout(on, 15000); window.addEventListener('online', on); if (told.box) told.box.querySelector('button').onclick = on; });
  }

  const watchdog = setInterval(() => {
    if (booted) return clearInterval(watchdog);
    const waits = [...pending].map(([u, t]) => u.split('/').pop() + ' ' + Math.round((performance.now() - t) / 1000) + ' s');
    if (navigator.onLine !== false) step('Still starting after ' + Math.round(since() / 1000) + ' s' + (waits.length ? ': downloading ' + waits.join(', ') : ''));
    save();
  }, 5000);

  // The page and its picture come before Python's 10 MB: it begins when the page stands (page.js: 'page-stands'), on a quick line when the exact picture is there, or as soon as something is asked for that only it can say. Over a line
  // that is paid for by the megabyte it waits for the first touch
  const line = navigator.connection, dear = !!line && (line.saveData || line.type === 'cellular');
  let begin = () => {};
  const wanted = new Promise((r) => { begin = r; });
  // On a quick line the processor is what everybody waits for, and Python and the long shader of the exact picture hold each other up: so one comes after the other, and page.js begins
  // its check of the cut behind both (window.firstWork). A display that takes long over its shader is not waited for. On a slow line the download is what takes long: there it begins at once
  // (over all files together: they share the line, and one alone says nothing. 2000 bytes a millisecond, as soon.js has it)
  const quick = () => { const all = performance.getEntriesByType('resource').filter((q) => q.transferSize > 0 && q.responseEnd > 0), sum = all.reduce((n, q) => n + q.transferSize, 0); return sum > 300000 && sum / (Math.max(...all.map((q) => q.responseEnd)) - Math.min(...all.map((q) => q.startTime))) > 2000; };
  const EXACT_MS = 4000, WORK_MS = 9000, after = (ms) => new Promise((r) => { setTimeout(r, ms); }), heard = (n) => new Promise((r) => { window.addEventListener(n, r, { once: true }); });
  let inOrder = false;
  if (!dear) window.addEventListener('part-seen', () => {
    if (!quick()) return;
    inOrder = true;
    const exact = Promise.race([heard('exact-view'), after(EXACT_MS)]).then(() => begin());
    window.firstWork = Promise.race([Promise.all([exact, ready.catch(() => {})]), after(WORK_MS)]);
  }, { once: true });
  for (const n of dear ? ['pointerdown', 'keydown'] : ['page-stands']) window.addEventListener(n, () => { if (!inOrder) begin(); }, { once: true, capture: true });
  if (!dear) setTimeout(() => begin(), 12000);
  const ready = (async () => {
    const f = await first, from = f && { program: f.program, seed: f.seed };
    if (f) await wanted;
    note('start: ' + navigator.userAgent.replace(/^.*\) /, ''));
    let host = null;
    while (!host) {
      try {
        host = await inWorker(from);
      } catch (e) {
        note('no worker (' + (e && e.message ? e.message : e) + ')');
        if (await reached()) { note('Python runs in the page'); host = await inPage(from); } else await network();
      }
    }
    if (told.box) told.box.remove();
    booted = true;
    note('ready');
    overlay.remove();
    return host;
  })();
  ready.catch((e) => {
    console.error('[offline] boot failed', e);
    if (!overlay.isConnected) { overlay.style.background = 'rgba(13,17,23,.82)'; showOverlay(); }          // (the picture stays behind it)
    note('FAILED: ' + (e && e.message ? e.message : e));
    step('Could not start: ' + (e && e.message ? e.message : e));
  });

  window.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : (input && input.url) || String(input);
    if (!url.startsWith('/api/')) {
      if (!url.startsWith(PYODIDE)) return realFetch(input, init);
      pending.set(url, performance.now());
      try {
        const r = await realFetch(input, init);
        const n = Number(r.headers.get('content-length') || 0);
        note('got ' + url.split('/').pop() + ' HTTP ' + r.status + (n ? ' ' + (n / 1048576).toFixed(1) + ' MB' : ''));
        return r;
      } catch (e) {
        note('download failed: ' + url.split('/').pop() + ': ' + (e && e.message ? e.message : e));
        throw e;
      } finally {
        pending.delete(url);
      }
    }
    const method = String(init.method || 'GET').toUpperCase(), f = booted ? null : await first, known = f && !booted && method === 'GET' && f.answers[url];
    if (known) return answerOf(known);
    const host = await service();
    let body = init.body == null ? '' : init.body;
    if (typeof body !== 'string') body = await new Response(body).text();
    const answer = await host.request(method, url, body);
    return new Response(answer.body, { status: answer.status, headers: { 'Content-Type': answer.type || 'text/plain' } });
  };

  class OfflineEventSource extends EventTarget {
    constructor(url, opts) {
      if (!String(url).startsWith('/api/events')) return new RealEventSource(url, opts);
      super();
      this.url = String(url);
      this.readyState = 0;
      this.onopen = this.onmessage = this.onerror = null;
      first.then((f) => f || ready).then(() => {
        if (this.readyState === 2) return;
        this.readyState = 1;
        const ev = new Event('open');
        if (typeof this.onopen === 'function') this.onopen(ev);
        this.dispatchEvent(ev);
        streams.add(this);
        try { sessionStorage.removeItem(AGAIN); } catch { /* nothing is kept here */ }
        if (lastState) emit(this, lastState);
      });
    }
    close() {
      this.readyState = 2;
      streams.delete(this);
    }
  }
  OfflineEventSource.CONNECTING = 0;
  OfflineEventSource.OPEN = 1;
  OfflineEventSource.CLOSED = 2;
  window.EventSource = OfflineEventSource;
})();
