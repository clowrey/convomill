// measure_page.mjs - what a page costs to open, counted from its files: requests, bytes, how deep its imports go, what is there before the first picture and what
// comes later, and how long the network alone takes for it. Nothing is guessed about the browser's own work.
//
//   node measure_page.mjs [page.html] [--static DIR] [--big]      --big: the biggest modules, and what would go if one was not asked for at the start
//
// The network is worked out, not measured: six connections, one question at a time on each, one line for all of them. That is how a browser asks the console's
// service. "As found": a module is asked for when the one that imports it is there; "listed": all are named in the page's head (page_files.py).
import { readFileSync, existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const TOP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), PAGE = 'page/page.html';           // the folder that the addresses count from (folders.py), and the page in it

/** the files of a page: {entry, sheets, html} and, by name, each module's {bytes, packed, imports, later, workers} */
export function readPage(page = PAGE, dir = TOP) {
  const html = readFileSync(path.join(dir, page)), text = html.toString();
  const file = (name) => path.join(dir, name);
  const modules = new Map();
  const at = (from, to) => new URL(to, `http://x/${from}`).pathname.slice(1);
  const read = (name) => {
    let m = modules.get(name);
    if (!m) {
      const body = readFileSync(file(name)), t = body.toString();
      const all = (re) => [...new Set([...t.matchAll(re)].map((q) => at(name, q[1] || q[2])))].filter((q) => existsSync(file(q)));
      m = { bytes: body.length, packed: gzipSync(body).length, imports: all(/^\s*(?:import|export)\b[^'"`;]*?\bfrom\s*['"]([^'"]+)['"]|^\s*import\s*['"]([^'"]+)['"]/gm),
        later: all(/\b(?:import|later)\(\s*(?:new URL\(\s*)?['"]([^'"]+\.m?js)['"]/g), workers: all(/new Worker\(\s*(?:new URL\(\s*)?['"]([^'"]+)['"]/g) };
      modules.set(name, m);
    }
    return m;
  };
  const entry = at(page, /<script type="module" src="([^"]+)"/.exec(text)[1]), sheets = [...text.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)].map((q) => at(page, q[1]));
  return { page, html: { bytes: html.length, packed: gzipSync(html).length }, entry, sheets: sheets.map((name) => { const b = readFileSync(file(name)); return { name, bytes: b.length, packed: gzipSync(b).length }; }), modules, read };
}
/** all that comes with these modules, without what is there already: name -> how deep */
export function closure(p, from, without = new Set()) {
  const depth = new Map();
  let now = [].concat(from).filter((n) => !without.has(n));
  for (const n of now) depth.set(n, 1);
  while (now.length) {
    const next = [];
    for (const n of now) for (const q of p.read(n).imports) if (!depth.has(q) && !without.has(q)) { depth.set(q, depth.get(n) + 1); next.push(q); }
    now = next;
  }
  return depth;
}
const sum = (p, names, key) => [...names].reduce((s, n) => s + p.read(n)[key], 0);

/** seconds until the last module is there. how: {ms: there and back, mbit, packed, listed, kept: the browser has it all, asks: but asks for each} */
export function overTheNet(p, { ms, mbit, packed = false, listed = false, kept = false, asks = false }) {
  const trip = ms / 1000, rate = mbit * 1e6 / 8, HEAD = 350;             // (bytes of the head of an answer)
  const free = Array(6).fill(-1);                                        // when each connection can be asked again; -1: not open yet
  const size = (f) => HEAD + (kept ? 0 : packed ? f.packed : f.bytes);
  let line = 0, last = 0, asked = 1;
  const ask = (t, bytes) => {
    let k = 0;
    for (let i = 1; i < 6; i++) if (Math.max(free[i], t) + (free[i] < 0 ? trip : 0) < Math.max(free[k], t) + (free[k] < 0 ? trip : 0)) k = i;
    const begin = Math.max(free[k], t) + (free[k] < 0 ? trip : 0) + trip;
    line = Math.max(begin, line) + bytes / rate;
    free[k] = line;
    return line;
  };
  const start = ask(0, HEAD + (packed ? p.html.packed : p.html.bytes));
  if (kept && !asks) return { seconds: start, asked };
  const wait = [], seen = new Set(), found = (n, t) => { if (!seen.has(n)) { seen.add(n); wait.push([t, n]); } };
  for (const s of p.sheets) { last = Math.max(last, ask(start, size(s))); asked += 1; }
  if (listed) for (const n of closure(p, p.entry).keys()) found(n, start); else found(p.entry, start);
  while (wait.length) {
    wait.sort((a, b) => a[0] - b[0]);
    const [t, n] = wait.shift(), done = ask(t, size(p.read(n)));
    asked += 1;
    last = Math.max(last, done);
    for (const q of p.read(n).imports) found(q, done);
  }
  return { seconds: Math.max(last, start), asked };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), dir = args.includes('--static') ? args[args.indexOf('--static') + 1] : undefined;
  const p = readPage(args.find((q) => q.endsWith('.html')) || PAGE, dir), kb = (n) => `${Math.round(n / 1000)} kB`;
  const first = closure(p, p.entry), there = new Set(first.keys());
  console.log(`${p.page}: ${first.size} modules before the first picture, ${kb(sum(p, there, 'bytes'))}, packed ${kb(sum(p, there, 'packed'))}, ${Math.max(...first.values())} rounds of imports; ${p.sheets.length} style sheets, ${kb(p.sheets.reduce((s, q) => s + q.bytes, 0))}`);
  const late = new Set([...there].flatMap((n) => p.read(n).later));
  for (const n of [...late].sort()) { const own = closure(p, n, there); if (own.size) console.log(`  later: ${n}, ${own.size} modules, ${kb(sum(p, own.keys(), 'bytes'))}, packed ${kb(sum(p, own.keys(), 'packed'))}`); }
  for (const n of new Set([...there].flatMap((q) => p.read(q).workers))) { const all = closure(p, n), own = closure(p, n, there); console.log(`  worker: ${n}, ${all.size} modules, ${kb(sum(p, all.keys(), 'bytes'))}, ${own.size} of them only for it`); }
  for (const [name, net] of [['phone on Wi-Fi (40 ms, 20 Mbit/s)', { ms: 40, mbit: 20 }], ['computer on the network (3 ms, 200 Mbit/s)', { ms: 3, mbit: 200 }]]) {
    const say = (how) => { const r = overTheNet(p, { ...net, ...how }); return `${r.seconds.toFixed(2)} s (${r.asked} questions)`; };
    console.log(`  ${name}: as found, not packed ${say({})}; packed ${say({ packed: true })}; packed and listed ${say({ packed: true, listed: true })}; the next time ${say({ kept: true, packed: true })}`);
  }
  if (args.includes('--big')) {
    const rows = [...there].map((n) => { const without = closure(p, p.entry, new Set([n])), gone = [...there].filter((q) => !without.has(q)); return [sum(p, gone, 'bytes'), n, gone.length]; }).sort((a, b) => b[0] - a[0]);
    for (const [b, n, k] of rows.slice(1, 41)) console.log(`  ${kb(b).padStart(7)}  ${n}${k > 1 ? `, with ${k - 1} more` : ''}`);
  }
}
