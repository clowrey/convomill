// part_kept.js - parts that were built before: the same Python with the same mill.py and the same STEP file makes the same part, so
// nobody waits for Python to start and build it again. Kept in this browser (IndexedDB), the oldest go first; the public copy of the
// console also brings the parts of its examples along (prebuilt.json: their keys, prebuilt/KEY.json; online-copy/prebuilt.py makes them).
// How a part is held says nothing about its shape: the setup(), vise() and clamp() lines at the end of a script are read here (endOf()), so that the program
// which was planned for a part, and has written its clamps into the script, doesn't build it a second time.
const NAME = 'built-parts-1', MOST = 80, ROOM = 150e6;

/** 26 hex digits for these bytes, one list after the other. No crypto.subtle: that is missing on a plain http address in the shop. The same in online-copy/prebuilt.py */
export function keyFor(lists) {
  let a = 0xdeadbeef, b = 0x41c6ce57, c = 0x9e3779b9, d = 0x85ebca6b, n = 0;
  for (const list of lists) {
    for (let i = 0; i < list.length; i++) {
      const v = list[i];
      a = Math.imul(a ^ v, 2654435761); b = Math.imul(b ^ v, 1597334677); c = Math.imul(c ^ v, 3266489909); d = Math.imul(d ^ v, 668265263);
      a ^= b >>> 13; c ^= d >>> 11;
    }
    n += list.length;
    a = Math.imul(a ^ 0x100, 2654435761); b = Math.imul(b ^ n, 1597334677); c = Math.imul(c ^ 0x101, 3266489909); d = Math.imul(d ^ n, 668265263);       // where one ends
  }
  const mix = (x) => { x = Math.imul(x ^ (x >>> 16), 2246822507); x = Math.imul(x ^ (x >>> 13), 3266489909); return (x ^ (x >>> 16)) >>> 0; };
  return [mix(a ^ d), mix(b ^ c), mix(c ^ a), mix(d ^ b)].map((x) => x.toString(16).padStart(8, '0')).join('').slice(0, 26);
}

// ------------------------------------------------------------------ what of a script the shape depends on
const WORD = /[A-Za-z0-9_\u0080-\uffff]/, SIMPLE = /^[^'"\\\n{}#]*$/;
/** The script without its comments and empty lines (bare), and that again without what its texts say (code); null: something in it that is not read here for certain. The same in online-copy/prebuilt.py */
function readScript(text) {
  if (/[\r\f\v\0]/.test(text)) return null;
  const bares = [], codes = [];
  let bare = '', code = '', i = 0;                     // (of the line that is read, with all of a text that goes over several)
  const put = (a, b = a) => { bare += a; code += b; };
  const ended = () => { while (/[ \t]$/.test(bare)) { bare = bare.slice(0, -1); code = code.slice(0, -1); } if (bare) { bares.push(`${bare}\n`); codes.push(`${code}\n`); } bare = code = ''; };
  /** a text that begins at i; false: it can't be followed */
  const string = (formula) => {
    const q = text.startsWith(text[i].repeat(3), i) ? text[i].repeat(3) : text[i];
    put(q);
    i += q.length;
    for (let deep = 0; i < text.length;) {
      if (!deep && text.startsWith(q, i)) { put(q); i += q.length; return true; }
      const c = text[i];
      if (deep) {                      // (inside the braces of an f"" is code)
        if (c === '#' || c === '\\' || c === '\n') return false;
        if (c === '"' || c === "'") { const end = text.indexOf(c, i + 1); if (end < 0 || !SIMPLE.test(text.slice(i + 1, end))) return false; put(text.slice(i, end + 1), c + c); i = end + 1; continue; }
        if (c === '{') deep += 1; else if (c === '}') deep -= 1;
        put(c);
        i += 1;
        continue;
      }
      if (c === '\n' && q.length === 1) return false;
      if (c === '\\') { if (formula) return false; put(text.slice(i, i + 2), ''); i += 2; continue; }
      if (formula && c === '{') { if (text[i + 1] === '{') { put('{{', ''); i += 2; continue; } deep = 1; put(c); i += 1; continue; }
      put(c, c === '\n' ? c : '');
      i += 1;
    }
    return false;
  };
  while (i < text.length) {
    const c = text[i];
    if (c === '\\') return null;                       // (a line that goes on in the next one)
    if (c === '#') { while (i < text.length && text[i] !== '\n') i += 1; continue; }
    if (c === '"' || c === "'") {
      let k = i;
      while (k > 0 && WORD.test(text[k - 1])) k -= 1;
      if (!string(/[ft]/i.test(text.slice(k, i)))) return null;
      continue;
    }
    if (c === '\n') { ended(); i += 1; continue; }
    put(c);
    i += 1;
  }
  ended();
  return { bare: bares.join(''), code: codes.join('') };
}
const KNOWN = new Set(['build123d', 'mill', 'math', 'itertools', 'functools', 'numpy']), FACES = ['+X', '-X', '+Y', '-Y', '+Z', '-Z'];
// (what could give setup() another meaning, or look at the script itself)
const ODD = /\b(?:setup|vise|clamp|exec|eval|compile|globals|locals|vars|dir|setattr|delattr|getattr|open|input|breakpoint|help)\b|\b_\w+__\b|__\w/;
const plain = (code) => !ODD.test(code) && code.split('\n').every((l) => {
  if (!/\b(?:import|mill)\b/.test(l)) return true;
  const m = /^(?:from (\w+) import (\*|\w+(?: as \w+)?(?:, \w+(?: as \w+)?)*)|import (\w+)(?: as \w+)?)$/.exec(l.trim());
  return !!m && KNOWN.has(m[1] || m[3]) && !(m[1] ? m[1] === 'mill' && m[2] !== '*' : m[3] === 'mill');
});
const NUMBER = '-?(?:\\d+(?:\\.\\d*)?|\\.\\d+)', VALUE = `"[ -!#-\\[\\]-~]*"|'[ -&(-\\[\\]-~]*'|${NUMBER}|\\((?: ?${NUMBER} ?,){2} ?${NUMBER} ?\\)|True|False|None`;
const CALL = new RegExp(`^(setup|vise|clamp)\\(((?:(?:\\w+ ?= ?)?(?:${VALUE})(?:, ?(?=[^ )])|(?=\\))))*)\\)$`), ONE = new RegExp(`(?:(\\w+) ?= ?)?(${VALUE})(?:, ?|$)`, 'g');
const TAKES = { setup: ['name', 'face', 'origin'], vise: ['jaws', 'grip', 'opening'], clamp: ['at', 'size', 'moved'] };
const valueOf = (t) => (/^["']/.test(t) ? t.slice(1, -1) : t[0] === '(' ? t.slice(1, -1).split(',').map((v) => Number(v) + 0) : { True: true, False: false, None: null }[t] ?? (t === 'None' ? null : Number(t) + 0));
/** Takes the setup(), vise() and clamp() lines from the end of a script: {text: what the shape depends on, setups, holding: as collect() of mill.py gives them for those lines}, or null: all of
 *  the script counts, as something in it is not read here for certain. The same in online-copy/prebuilt.py */
export function endOf(script) {
  const q = readScript(script);
  if (!q) return null;
  const lines = q.bare.split('\n').slice(0, -1), codes = q.code.split('\n').slice(0, -1), said = [];
  if (lines.length !== codes.length) return null;
  let n = lines.length, m = null;
  while (n && (m = CALL.exec(lines[n - 1]))) { said.unshift(m); n -= 1; }
  if (!plain(codes.slice(0, n).join('\n'))) return null;
  const setups = [], holding = [], num = (v) => typeof v === 'number', three = (v) => Array.isArray(v) && v.every(Number.isFinite);
  for (const [, what, args] of said) {
    const o = {}, takes = TAKES[what];
    let at = 0;
    for (const [, name, v] of args.matchAll(ONE)) {
      const key = name || (at >= 0 ? takes[at] : '');
      at = name ? -1 : at + 1;
      if (!takes.includes(key) || key in o) return null;
      o[key] = valueOf(v);
    }
    if (what === 'setup') {
      let { name = 'top', face = '+Z', origin = 'model' } = o;
      if (typeof name !== 'string' || typeof face !== 'string') return null;
      face = face.toUpperCase();
      if (face.length === 1) face = `+${face}`;
      if (typeof origin === 'string') { origin = origin.toLowerCase().replaceAll('centre', 'center'); if (!['model', 'corner', 'center'].includes(origin)) return null; } else if (!three(origin)) return null;
      if (!FACES.includes(face) || setups.some((s) => s.name === name)) return null;
      setups.push({ name, face, origin });
      continue;
    }
    const setup = setups.length ? setups.at(-1).name : 'top';
    if (what === 'vise') {
      const { jaws = 'Y', grip = 0.25, opening = null } = o;
      if (!/^[xyXY]$/.test(jaws) || !num(grip) || !(grip > 0) || (opening !== null && !(num(opening) && opening > 0))) return null;
      holding.push({ kind: 'vise', jaws: jaws.toUpperCase(), grip, opening, setup });
    } else {
      const { at: place, size = [1, 1, 0.5], moved = false } = o;
      if (!three(place) || !three(size) || !size.every((v) => v > 0) || typeof moved !== 'boolean') return null;
      holding.push({ kind: 'clamp', at: place, size, ...(moved ? { moved: true } : {}), setup });
    }
  }
  if (!setups.length) setups.push({ name: 'top', face: '+Z', origin: 'model' });
  // (_by_size() of mill.py looks at which sides are up: from there a hole that goes through has its thread)
  return { text: `${lines.slice(0, n).map((l) => `${l}\n`).join('')}# up: ${setups.map((s) => s.face).join(' ')}\n`, setups, holding };
}
/** is this part, as Python made it, one that endOf() has read right? Else it is kept under its whole script */
export const fitsEnd = (part, end) => !!end && !part.nest && JSON.stringify([part.setups, part.holding]) === JSON.stringify([end.setups, end.holding]);

let db = null;
const open = () => (db ||= new Promise((ok, no) => {
  const r = indexedDB.open(NAME, 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('parts'); r.result.createObjectStore('about'); };
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
  r.onblocked = () => no(new Error('blocked'));
}));
const done = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const sizeOf = (p) => p.verts.length * 8 + p.tris.length * 4 + p.edges.length * 8 + 2000;

/** the part of this key as the engine gave it, or null. HERE: where this console's files are */
export async function keptPart(key, HERE) {
  try {
    const s = (await open()).transaction(['parts', 'about'], 'readwrite'), part = await done(s.objectStore('parts').get(key));
    if (part) { s.objectStore('about').put({ at: Date.now(), size: sizeOf(part) }, key); return part; }
  } catch { /* a browser that keeps nothing */ }
  try {
    prebuilt ||= fetch(new URL('./prebuilt.json', HERE)).then((r) => (r.ok ? r.json() : null)).then((q) => new Set((q && q.parts) || []));
    if (!(await prebuilt).has(key)) return null;
    const r = await fetch(new URL(`./prebuilt/${key}.json`, HERE));
    if (!r.ok) return null;
    const p = await r.json();
    return { ...p, verts: Float64Array.from(p.verts), tris: Uint32Array.from(p.tris), edges: Float64Array.from(p.edges) };
  } catch { return null; }
}
let prebuilt = null;
/** and kept, so that it is there the next time */
export async function keepPart(key, part) {
  if (part.error || sizeOf(part) > ROOM / 4) return;
  try {
    const base = await open(), s = base.transaction(['parts', 'about'], 'readwrite'), about = s.objectStore('about');
    s.objectStore('parts').put(part, key);
    about.put({ at: Date.now(), size: sizeOf(part) }, key);
    const [keys, all] = [await done(about.getAllKeys()), await done(about.getAll())];
    const list = keys.map((k, i) => ({ k, ...all[i] })).sort((p, q) => q.at - p.at);
    let room = 0;
    list.forEach((q, i) => { room += q.size; if (i >= MOST || room > ROOM) { s.objectStore('parts').delete(q.k); about.delete(q.k); } });
  } catch { /* no room: it is built again the next time */ }
}
