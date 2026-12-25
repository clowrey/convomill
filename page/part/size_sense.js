// size_sense.js - do the sizes that somebody typed make sense, and what is said when no part comes of them. The kernel that builds a part speaks of wires and
// constructors, and it takes sizes with which the part falls into pieces: neither is of any use to somebody who only wanted a bigger hole.
// Pure functions: no DOM (test_size_sense.mjs).

/** a size by its name: 'Fins, Width', but no 'Bearing, Bearing seat' */
const nameOf = (c) => (c.title && !c.label.toLowerCase().startsWith(c.title.toLowerCase()) ? `${c.title}, ${c.label}` : c.label);
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** is this name in the script one that says how many of something there are? */
export function isCount(script, name, text) {
  if (!/^\d+$/.test(String(text).trim())) return false;
  const n = `[^\\n]*\\b${esc(name)}\\b`;
  return new RegExp(`\\bint\\(\\s*${esc(name)}\\s*\\)|\\brange\\(${n}|\\bPolarLocations\\([^,\\n]+,\\s*${esc(name)}\\b|\\bGridLocations\\([^,\\n]+,[^,\\n]+,${n}|\\bcount\\s*=\\s*${esc(name)}\\b`).test(String(script || ''));
}

/** What can't be meant: [{id, text}]. cells: [{id, text: as it was, label, title, words}], values: Map id -> number or text, script: the part's Python, or '' */
export function oddSizes(cells, values, script = '') {
  const out = [];
  for (const c of cells) {
    const v = values.get(c.id);
    if (c.words || typeof v !== 'number') continue;
    const was = Number(c.text), name = nameOf(c);
    if (v < 0 && !(was < 0)) out.push({ id: c.id, text: `${name}: type a number over 0` });
    else if (!Number.isInteger(v) && isCount(script, c.id, c.text)) out.push({ id: c.id, text: `${name}: type a whole number` });
  }
  return out;
}

const WHY = [
  [/^"([^"]*)" is not on the part's surface/, (_a, t) => `the text “${t}” has no flat face under all of it any more. Move or shorten it, or make what it runs into smaller`],
  [/tangent arc|fillet with radius of 0(?:\.0+)?\b/i, 'a corner radius of 0 does not work here. For a sharp corner type a very small one'],
  [/width and height must be > 2\*radius/, 'a corner radius is more than half of its side'],
  [/Fillet algorithm failed|creating a fillet|Nothing to fillet/, 'a rounded corner is too big for the edges beside it, or its edge is gone'],
  [/creating a chamfer/, 'a bevel is too big for the edges beside it'],
  [/Slot requires that width > height/, 'a slot has to be longer than it is wide'],
  [/At least \d+ elements|needs at least one place|division by zero/, 'there has to be at least one of each'],
  [/interpreted as an integer/, 'how many there are has to be a whole number'],
  [/(\w+) must be a positive number/, (_a, w) => `${{ dia: 'a diameter', depth: 'a depth', height: 'a height' }[w] || 'a size'} comes out as 0 or less`],
  [/^The (.+?)(?: hole)? at \(([^)]*)\) is not in the part: subtract/, (_a, w, at) => `the ${w} hole at X ${at.split(/,\s*/).slice(0, 2).map((v) => +Number(v).toFixed(3)).join(' Y ')} would be beside the part, or where nothing is left of it. Another size has to change with it`],
  [/no solid in it/, 'nothing would be left of the part'],
  [/^$|Standard_|StdFail|BRep|gp_|planar|offset failed|index out of range|null height|domain error|must connect|two points or more|no closed shape/, 'its shapes do not go together any more. One of them is too big, too small or in another one'],
];
/** what the part's own Python says of one of its sizes, with need(): {id, text}, or null */
export function saidOf(error, cells) {
  const m = String(error || '').trim().split('\n').at(-1).match(/^(?:[A-Za-z_]+Error: *)?At ([A-Za-z]\w*): (.+)$/), c = m && cells.find((q) => q.id === m[1]);
  return c ? { id: c.id, text: `${nameOf(c)}: ${m[2]}` } : null;
}
/** what the kernel says, for somebody who typed a size. typed: the cells that were changed, [{label, title, now}] */
export function whyNot(error, typed = []) {
  const last = String(error || '').trim().split('\n').at(-1).trim(), bare = last.replace(/^(?:[A-Za-z_]+(?:Error|_NotDone|Exception)):\s*/, ''), rule = WHY.find(([re]) => re.test(bare)) || WHY.find(([re]) => re.test(last));
  const why = rule ? (typeof rule[1] === 'string' ? rule[1] : bare.match(rule[0]) ? rule[1](...bare.match(rule[0])) : rule[1](...last.match(rule[0]))) : bare;
  const named = typed.length && typed.length < 3 ? typed.map((c) => `${nameOf(c)} ${c.now}`).join(' and ') : 'these sizes';
  return `The part can't be made with ${named}: ${why}`;
}

/** How many pieces a built part is in: its faces hang together where they share an edge's points. A hollow inside is no piece of its own.
 *  res: {verts, tris, faces: [{v, t}]}, tris: as the part has them, each face counting its own points from 0 */
export function piecesOf(res) {
  const { verts, tris, faces } = res || {};
  if (!faces || !faces.length || !verts || !tris) return 1;
  const up = faces.map((_f, i) => i), root = (i) => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
  const size = Math.max(1e-9, ...[0, 1, 2].map((a) => { let lo = Infinity, hi = -Infinity; for (let i = a; i < verts.length; i += 3) { if (verts[i] < lo) lo = verts[i]; if (verts[i] > hi) hi = verts[i]; } return hi - lo; })), step = size * 1e-6;
  const at = new Map(), volume = faces.map(() => 0);
  let v0 = 0, t0 = 0;
  faces.forEach((f, i) => {
    for (let q = v0; q < v0 + f.v; q += 1) {
      const key = `${Math.round(verts[3 * q] / step)} ${Math.round(verts[3 * q + 1] / step)} ${Math.round(verts[3 * q + 2] / step)}`, j = at.get(key);
      if (j === undefined) at.set(key, i); else { const [a, b] = [root(i), root(j)]; if (a !== b) up[a] = b; }
    }
    for (let q = t0; q < t0 + f.t; q += 1) {
      const [a, b, c] = [0, 1, 2].map((k) => 3 * (v0 + tris[3 * q + k])), p = (n, k) => verts[n + k];
      volume[i] += (p(a, 0) * (p(b, 1) * p(c, 2) - p(b, 2) * p(c, 1)) - p(a, 1) * (p(b, 0) * p(c, 2) - p(b, 2) * p(c, 0)) + p(a, 2) * (p(b, 0) * p(c, 1) - p(b, 1) * p(c, 0))) / 6;
    }
    v0 += f.v; t0 += f.t;
  });
  const sums = new Map();
  volume.forEach((v, i) => { const r = root(i); sums.set(r, (sums.get(r) || 0) + v); });
  return Math.max(1, [...sums.values()].filter((v) => v > 0).length);
}
