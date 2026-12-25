// Runs the real web service (host.py) with Pyodide, in a worker (offline_worker.js) or, where there can be none, in the
// page (offline.js). A timer runs the service's tick in place of its tick thread: Pyodide has no threads.
(() => {
  // What the visitor makes stays in this browser (IndexedDB), also from the new page to the current one: every file under
  // PROGRAMS that is not as it came. Where a browser keeps nothing, it lasts for the visit.
  const PROGRAMS = '/repo/examples/programs', CAME = new Date(Date.UTC(2026, 0, 1));
  const HISTORY = `${PROGRAMS}/.history`, AS = 'state ';       // the earlier states of the parts (part_history.py), each file under a key of its own: most of them never change
  const WRITES = /^\/api\/(edit|catalog|part|classic|workpiece|jobs|history|papers|blocks|photos)\b/, COUNTS = /^\/api\/(jobs$|history\b)/;      // (asking for today's jobs counts the runs that have finished, and a run locks its state)
  function shelf(mode, act) {
    return new Promise((res, rej) => {
      const open = indexedDB.open('console-programs', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('files');
      open.onerror = open.onblocked = () => rej(open.error || new Error('blocked'));
      open.onsuccess = () => {
        const db = open.result, tr = db.transaction('files', mode), r = act(tr.objectStore('files'));
        tr.oncomplete = () => { db.close(); res(r.result); };
        tr.onerror = tr.onabort = () => { db.close(); rej(tr.error); };
      };
    });
  }
  const inTime = (p, ms) => Promise.race([p, new Promise((_r, no) => { setTimeout(() => no(new Error('took too long')), ms); })]);
  function keeper(FS, say) {
    const stamp = (path) => { const st = FS.stat(path); return `${+st.mtime} ${st.size}`; };
    const each = (fn) => { for (const n of FS.readdir(PROGRAMS)) { const path = `${PROGRAMS}/${n}`; if (n[0] !== '.' && FS.isFile(FS.stat(path).mode)) fn(n, path); } };
    const came = new Map();
    let kept = '', works = true, states = null;             // (states: null: what was kept of them is not here, and is not written over)
    /** every file of the earlier states: {path under HISTORY: its stamp} */
    function statesNow() {
      const out = new Map(), walk = (dir, under) => { for (const n of FS.readdir(dir)) { if (n === '.' || n === '..' || n === '.lock') continue; const path = `${dir}/${n}`; if (FS.isFile(FS.stat(path).mode)) out.set(under + n, stamp(path)); else walk(path, `${under}${n}/`); } };
      try { FS.stat(HISTORY); } catch { return out; }
      walk(HISTORY, '');
      return out;
    }
    async function restoreStates() {
      const range = IDBKeyRange.bound(AS, `${AS}\uffff`), keys = await inTime(shelf('readonly', (s) => s.getAllKeys(range)), 4000), all = await inTime(shelf('readonly', (s) => s.getAll(range)), 8000);
      keys.forEach((k, i) => { const path = `${HISTORY}/${k.slice(AS.length)}`; FS.mkdirTree(path.slice(0, path.lastIndexOf('/'))); FS.writeFile(path, all[i]); });
      states = statesNow();
    }
    /** what has changed of them, all at once: a list never names a file that is not kept */
    async function saveStates() {
      if (!states) return;
      const now = statesNow(), more = [...now].filter(([n, s]) => states.get(n) !== s).map(([n]) => n), less = [...states.keys()].filter((n) => !now.has(n));
      if (!more.length && !less.length) return;
      const data = more.map((n) => FS.readFile(`${HISTORY}/${n}`));
      await inTime(shelf('readwrite', (s) => { more.forEach((n, i) => s.put(data[i], AS + n)); less.forEach((n) => s.delete(AS + n)); return {}; }), 6000);
      states = now;
    }
    const own = () => { const list = []; each((n, path) => { const s = stamp(path); if (came.get(n) !== s) list.push([n, path, s]); }); return list; };
    let last = '';
    return {
      /** the program that was open when the visitor left. Forgotten until this visit has opened it: one that breaks the
       * start does so once. */
      async last() {
        if (!works) return '';
        try {
          last = String((await inTime(shelf('readonly', (s) => s.get('last')), 2000)) || '');
          if (last) await inTime(shelf('readwrite', (s) => s.delete('last')), 2000);
          return last;
        } catch { return ''; }
      },
      async opened(name, first) {
        if (!works || !name || (name === last && !first)) return;
        last = name;
        try { await inTime(shelf('readwrite', (s) => s.put(name, 'last')), 2000); } catch { /* the default one opens the next time */ }
      },
      async restore() {
        each((n, path) => { FS.utime(path, +CAME, +CAME); came.set(n, stamp(path)); });
        try {
          const files = (await inTime(shelf('readonly', (s) => s.get('own')), 4000)) || [];
          for (const f of files) { const at = f.mtime > 0 ? f.mtime : 0; FS.writeFile(`${PROGRAMS}/${f.name}`, f.data); FS.utime(`${PROGRAMS}/${f.name}`, at, at); }          // (0: one that was kept without a date has none in the list)
          if (files.length) say('note', `${files.length} files of your own from this browser`);
          kept = JSON.stringify(own());
          await restoreStates().catch((e) => say('warn', 'the earlier states of your parts did not come back: ' + ((e && e.message) || e)));
        } catch (e) { works = false; say('note', 'nothing is kept in this browser: ' + ((e && e.message) || e)); }
      },
      async save() {
        if (!works) return;
        try {
          const list = own(), now = JSON.stringify(list);
          if (now !== kept) {
            const files = list.map(([name, path]) => ({ name, data: FS.readFile(path), mtime: +FS.stat(path).mtime }));
            await inTime(shelf('readwrite', (s) => s.put(files, 'own')), 3000);
            kept = now;
          }
          await saveStates();
        } catch (e) { say('warn', 'your programs could not be kept in this browser: ' + ((e && e.message) || e)); }
      },
    };
  }

  /** The examples' programs are long: they come one by one, behind everything else or as soon as one is read (offline_worker.js may wait for it on the spot). Until then each stands
   * in the list with its size. list: {path: [bytes, ...]}, at: their folder. all(): the rest of them; missed(): what is to be said of one that could not be read since it was asked the last time, or '' */
  function programsLater(FS, list, at) {
    const left = new Map(), AT = '/repo/', BROKEN = 29;           // (input/output error)
    let miss = '';
    const address = (rel) => `${at}${encodeURIComponent(rel.split('/').pop())}.txt`;
    function put(rel, text) {
      const q = left.get(rel), body = new TextEncoder().encode(text);
      if (!q) return;
      if (body.length !== q.size) throw new Error('another file came');          // (a host may answer with a page where there is nothing)
      q.node.contents = body; q.node.usedBytes = body.length;
      left.delete(rel);
    }
    function now(rel) {
      if (!left.has(rel)) return;
      const x = new XMLHttpRequest();
      try {
        x.open('GET', address(rel), false);
        x.send();
        if (x.status !== 200) throw new Error(`HTTP ${x.status}`);
        put(rel, x.responseText);
      } catch { miss = `${rel.split('/').pop()} could not be fetched. ${x.status ? 'There is a newer version of this page: load it again' : 'Is there a network? Try again when there is'}`; throw new FS.ErrnoError(BROKEN); }
    }
    for (const [rel, [size]] of Object.entries(list)) {
      FS.writeFile(AT + rel, '');
      const { node } = FS.lookupPath(AT + rel), first = (f) => (...a) => { now(rel); return f(...a); }, ops = node.stream_ops, own = node.node_ops;
      node.usedBytes = size;
      node.stream_ops = { ...ops, ...Object.fromEntries(['read', 'write', 'mmap'].filter((k) => ops[k]).map((k) => [k, first(ops[k])])) };
      node.node_ops = { ...own, setattr: (n, a) => { if (a.size === 0) left.delete(rel); else if (a.size !== undefined) now(rel); return own.setattr(n, a); } };          // (written anew: what would come does not count any more)
      left.set(rel, { node, size });
    }
    return {
      missed() { const n = miss; miss = ''; return n; },
      /** true: all are here */
      async all() {
        for (const rel of [...left.keys()]) {
          if (left.has(rel)) try { const r = await fetch(address(rel)); if (!r.ok) return false; put(rel, await r.text()); } catch { return false; }
        }
        return true;
      },
    };
  }

  const REST_MS = 2500, REST_AGAIN_MS = 20000;          // the rest of the programs: so long after the service is up, and after a try without a network
  const IDLE_MS = 200;             // between ticks once nothing has changed and nobody asked for anything
  const IDLE_AFTER_MS = 1500;
  const SHOWN_MS = 6000;
  /** o: {pyodide: its folder, begin: null, or {program, seed}: what the page shows already (offline.js), dear: true: the line is paid for by the megabyte, load(src): a script, say(kind, text): kind note | step | log | warn, onState(json)} -> {request(method, path, body) -> {status, type, body: its bytes}} */
  self.startOfflineHost = async (o) => {
    const t0 = performance.now(), coming = fetch('bundle.json').then((r) => r.json());
    coming.catch(() => {});
    await o.load(o.pyodide + 'pyodide.js');
    o.say('note', 'pyodide.js loaded');
    const py = await self.loadPyodide({ indexURL: o.pyodide });
    o.say('note', 'Python started');
    py.setStdout({ batched: (s) => o.say('log', s) });
    py.setStderr({ batched: (s) => o.say('warn', s) });
    o.say('step', 'Loading the console service…');
    const bundle = await coming;
    o.say('note', 'bundle.json: ' + Object.keys(bundle.files).length + ' files');
    for (const [rel, text] of Object.entries(bundle.files)) {
      const path = '/repo/' + rel;
      py.FS.mkdirTree(path.slice(0, path.lastIndexOf('/')));
      py.FS.writeFile(path, text);
    }
    const rest = programsLater(py.FS, bundle.later || {}, bundle.at || '');
    const mine = keeper(py.FS, o.say);
    await mine.restore();
    o.say('step', 'Starting the simulated machine…');
    py.runPython("import sys; sys.path.insert(0, '/repo/online-copy')");
    const host = py.pyimport('host');
    if (bundle.later) host.know(JSON.stringify(bundle.later));
    const last = await mine.last(), info = JSON.parse(o.begin ? host.boot(o.begin.program, o.begin.seed) : host.boot(last));
    // it opens again the next time once the page has got it and lives: one that is too much for this device must not come back for ever
    let shown = () => { shown = null; setTimeout(() => mine.opened(host.opened(), true), SHOWN_MS); };
    const fastMs = Math.round((info.tick_s || 0.02) * 1000);
    if (o.begin) shown();           // (it has got it already)
    o.say('note', 'service up: ' + info.backend + ', ' + Math.round(performance.now() - t0) + ' ms, ' + (bundle.built || ''));

    let busyAt = performance.now();
    let timer = 0;
    function loop() {
      const t = performance.now();
      let js = '';
      try { js = host.tick(); } catch (e) { console.error('[offline] tick', e); }
      const now = performance.now();
      if (js) { busyAt = now; o.onState(js); }
      timer = setTimeout(loop, now - busyAt > IDLE_AFTER_MS ? IDLE_MS : Math.max(0, fastMs - (now - t)));
    }
    loop();
    const others = async () => { if (await rest.all()) o.say('note', 'all programs are here'); else setTimeout(others, REST_AGAIN_MS); };
    if (!o.dear) setTimeout(others, REST_MS);          // (else each comes when it is opened)
    return {
      request(method, path, body) {
        const said = host.answer(method, path, body), bytes = said.get(2), at = bytes.getBuffer('u8');
        const answer = { status: said.get(0), type: said.get(1), body: at.data.slice() };
        at.release();
        for (const p of [bytes, said]) p.destroy();
        const message = rest.missed();
        if (message) {
          host.forget();
          Object.assign(answer, { status: 200, type: 'application/json', body: new TextEncoder().encode(JSON.stringify({ ok: false, message, error: message })) });
        }
        if (shown && path.split('?')[0] === '/api/program') shown();
        // what was asked for shows at once
        busyAt = performance.now();
        clearTimeout(timer);
        timer = setTimeout(loop, 0);
        // kept before the page hears that it is done: it may be left right after that
        return (method === 'POST' && WRITES.test(path)) || COUNTS.test(path) ? mine.save().then(() => mine.opened(host.opened())).then(() => answer) : answer;
      },
    };
  };
})();
