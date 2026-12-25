// part_shelf.js - what was worked out is kept, so that a second planning of the same part (with fewer tools, without a cut, with the clamps elsewhere)
// works out only what is another one now. A thing is kept under all that it depends on, never under less: what comes from the shelf is to the bit
// what working it out again would give, or the same part would get one program the first time and another the second. No page here.

/** A length as what is kept for it is worked out with, and by. The same length comes out a last bit apart when it is added up another way (0.11155999999999999 and
 *  0.11155999999999998): both are this one. Whatever is kept under a rounded number has to be worked out with that one, or it hangs on who asked first */
export const exact = (v) => Math.round(v * 1e12) / 1e12;

/** things by a key, those that were not asked for the longest go first when there are too many. size: how much one counts, most: all of them together */
export class Shelf {
  constructor(most) { this.most = most; this.all = 0; this.at = new Map(); }
  /** the thing under this key, else make() is, and it is kept */
  get(key, make, size = 1) {
    const was = this.at.get(key);
    if (was) { this.at.delete(key); this.at.set(key, was); return was.it; }
    const it = make();
    this.at.set(key, { it, size });
    this.all += size;
    for (const [k, q] of this.at) { if (this.all <= this.most || k === key) break; this.at.delete(k); this.all -= q.size; }
    return it;
  }
}
/** the thing from a shelf, or without one worked out here */
export const from = (shelf, key, make, size) => (shelf ? shelf.get(key, make, size) : make());

const F = new Float64Array(1), U = new Uint32Array(F.buffer);
/** numbers as a short text that says whether they are the same ones: two sums of 32 bits over all of their bits, and how many they are */
export class Sum {
  constructor() { this.a = 0x811c9dc5; this.b = 0x9e3779b9; this.n = 0; }
  add(v) {
    F[0] = v === undefined ? NaN : v + 0;
    const p = U[0], q = U[1];
    let { a, b } = this;
    a = Math.imul(a ^ p, 0x01000193); a = Math.imul(a ^ (a >>> 15) ^ q, 0x85ebca6b);
    b = Math.imul((b ^ q) + 0x7f4a7c15, 0xc2b2ae35); b = Math.imul(b ^ (b >>> 13) ^ p, 0x27d4eb2f);
    this.a = a; this.b = b; this.n += 1;
  }
  /** a map of heights, all of it */
  map(m) {
    const w = new Uint32Array(m.buffer, m.byteOffset, m.byteLength >> 2);
    let { a, b } = this;
    for (let i = 0; i < w.length; i++) { a = Math.imul(a ^ w[i], 0x01000193); a ^= a >>> 15; b = Math.imul((b ^ w[i]) + 0x7f4a7c15, 0xc2b2ae35); b ^= b >>> 13; }
    this.a = a; this.b = b; this.n += w.length;
    return this;
  }
  /** a path of moves (part_pockets.js) */
  path(moves) { for (const m of moves) { this.add(m.g); this.add(m.x); this.add(m.y); this.add(m.z); if (m.g > 1) { this.add(m.cx); this.add(m.cy); } } return this; }
  /** a text */
  words(text) { for (let i = 0; i < text.length; i++) this.add(text.charCodeAt(i)); return this; }
  /** points, [x, y, z] each */
  points(pts) { for (const p of pts) { this.add(p[0]); this.add(p[1]); this.add(p[2]); } this.add(pts.length); return this; }
  toString() { return `${(this.a >>> 0).toString(36)}.${(this.b >>> 0).toString(36)}.${this.n}`; }
}
