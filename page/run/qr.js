// qr.js - a QR code of a short text, such as the address of the big view for a phone (next_run.js). Made here, so that no other service is asked for it.
// Bytes, error correction M, versions 1 to 10 (up to 213 letters). Pure: qrOf(text) gives the squares, qrSvg() draws them. By ISO/IEC 18004.

// for error correction M: [error words in a block, [how many blocks, data words in each], ...]
const BLOCKS = [null, [10, [1, 16]], [16, [1, 28]], [26, [1, 44]], [18, [2, 32]], [24, [2, 43]], [16, [4, 27]], [18, [4, 31]], [22, [2, 38], [2, 39]], [22, [3, 36], [2, 37]], [26, [4, 43], [1, 44]]];
const ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
const dataWords = (v) => BLOCKS[v].slice(1).reduce((n, [many, each]) => n + many * each, 0);

// ------------------------------------------------------------------ the words that mend it (Reed-Solomon over GF(256), 0x11d)
const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i += 1) { EXP[i] = EXP[i + 255] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
const times = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
export function mending(data, many) {
  let gen = [1];
  for (let i = 0; i < many; i += 1) { const next = new Array(gen.length + 1).fill(0); gen.forEach((g, k) => { next[k] ^= g; next[k + 1] ^= times(g, EXP[i]); }); gen = next; }
  const rest = [...data, ...new Array(many).fill(0)];
  for (let i = 0; i < data.length; i += 1) { const lead = rest[i]; if (lead) for (let k = 0; k < gen.length; k += 1) rest[i + k] ^= times(gen[k], lead); }
  return rest.slice(data.length);
}

/** the text as the words of the code, those of its blocks in turns */
function wordsOf(bytes, v) {
  const bits = [], put = (value, n) => { for (let i = n - 1; i >= 0; i -= 1) bits.push(value >> i & 1); }, room = dataWords(v);
  put(4, 4);
  put(bytes.length, v < 10 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  put(0, Math.min(4, room * 8 - bits.length));
  while (bits.length % 8) bits.push(0);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((n, b) => n * 2 + b, 0));
  for (let i = 0; data.length < room; i += 1) data.push(i % 2 ? 17 : 236);
  const [ec, ...groups] = BLOCKS[v], blocks = [];
  for (const [many, each] of groups) for (let i = 0; i < many; i += 1) blocks.push(data.splice(0, each));
  const more = blocks.map((b) => mending(b, ec)), out = [];
  for (let i = 0; i < Math.max(...blocks.map((b) => b.length)); i += 1) for (const b of blocks) if (i < b.length) out.push(b[i]);
  for (let i = 0; i < ec; i += 1) for (const b of more) out.push(b[i]);
  return out;
}

const MASKS = [(r, c) => (r + c) % 2, (r) => r % 2, (_r, c) => c % 3, (r, c) => (r + c) % 3, (r, c) => ((r >> 1) + Math.floor(c / 3)) % 2, (r, c) => r * c % 2 + r * c % 3, (r, c) => (r * c % 2 + r * c % 3) % 2, (r, c) => ((r + c) % 2 + r * c % 3) % 2];
/** value with its own check bits behind it */
function checked(value, n, poly) { let v = value << n; for (let i = 31; i >= n; i -= 1) if (v >>> i & 1) v ^= poly << i - n; return value << n | v; }

/** how hard a mask is to read: the four rules of the standard */
function hard(m) {
  const n = m.length, lines = [...m, ...m.map((_r, c) => m.map((r) => r[c]))];
  let sum = 0, dark = 0;
  for (const l of lines) {
    let run = 1;
    for (let i = 1; i <= n; i += 1) { if (i < n && l[i] === l[i - 1]) run += 1; else { if (run >= 5) sum += run - 2; run = 1; } }
    const s = l.join('');
    for (const p of ['10111010000', '00001011101']) for (let at = s.indexOf(p); at >= 0; at = s.indexOf(p, at + 1)) sum += 40;
  }
  for (let r = 0; r < n; r += 1) for (let c = 0; c < n; c += 1) { dark += m[r][c]; if (r && c && m[r][c] === m[r - 1][c] && m[r][c] === m[r][c - 1] && m[r][c] === m[r - 1][c - 1]) sum += 3; }
  return sum + 10 * Math.floor(Math.abs(dark * 20 - n * n * 10) / (n * n));
}

/** The squares of the code, rows of 0 and 1 (1: dark), without the quiet rim; null: the text is too long */
export function qrOf(text) {
  const bytes = [...new TextEncoder().encode(String(text))];
  let v = 1;
  while (v <= 10 && 4 + (v < 10 ? 8 : 16) + bytes.length * 8 > dataWords(v) * 8) v += 1;
  if (v > 10) return null;
  const n = 17 + 4 * v, m = Array.from({ length: n }, () => new Array(n).fill(0)), fixed = Array.from({ length: n }, () => new Array(n).fill(false));
  const set = (r, c, on) => { if (r >= 0 && c >= 0 && r < n && c < n) { m[r][c] = on ? 1 : 0; fixed[r][c] = true; } };
  for (let i = 0; i < n; i += 1) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [r0, c0] of [[3, 3], [3, n - 4], [n - 4, 3]]) for (let r = -4; r <= 4; r += 1) for (let c = -4; c <= 4; c += 1) { const far = Math.max(Math.abs(r), Math.abs(c)); set(r0 + r, c0 + c, far !== 2 && far !== 4); }
  for (const r0 of ALIGN[v]) for (const c0 of ALIGN[v]) {
    if ((r0 === 6 && (c0 === 6 || c0 === n - 7)) || (c0 === 6 && r0 === n - 7)) continue;
    for (let r = -2; r <= 2; r += 1) for (let c = -2; c <= 2; c += 1) set(r0 + r, c0 + c, Math.max(Math.abs(r), Math.abs(c)) !== 1);
  }
  if (v >= 7) { const q = checked(v, 12, 0x1f25); for (let i = 0; i < 18; i += 1) { const on = q >> i & 1, a = Math.floor(i / 3), b = n - 11 + i % 3; set(a, b, on); set(b, a, on); } }
  /** which mask it is, twice */
  const form = (k) => {
    const q = checked(k, 10, 0x537) ^ 0x5412, bit = (i) => q >> i & 1;          // (M is 00)
    for (let i = 0; i < 8; i += 1) set(8, n - 1 - i, bit(i));
    for (let i = 8; i < 15; i += 1) set(n - 15 + i, 8, bit(i));
    [0, 1, 2, 3, 4, 5, 7, 8].forEach((r, i) => set(r, 8, bit(i)));
    [7, 5, 4, 3, 2, 1, 0].forEach((c, i) => set(8, c, bit(i + 8)));
    set(n - 8, 8, 1);
  };
  form(0);
  const words = wordsOf(bytes, v), free = [];
  for (let right = n - 1, up = true; right > 0; right -= 2, up = !up) {
    if (right === 6) right = 5;
    for (let i = 0; i < n; i += 1) for (const c of [right, right - 1]) { const r = up ? n - 1 - i : i; if (!fixed[r][c]) free.push([r, c]); }
  }
  let best = null;
  for (let k = 0; k < 8; k += 1) {
    free.forEach(([r, c], i) => { m[r][c] = (i >> 3 < words.length ? words[i >> 3] >> 7 - (i & 7) & 1 : 0) ^ (MASKS[k](r, c) === 0 ? 1 : 0); });
    form(k);
    const sum = hard(m);
    if (!best || sum < best.sum) best = { sum, rows: m.map((r) => [...r]) };
  }
  return best.rows;
}

/** as an SVG drawing with its quiet rim of 4, dark on white; '' when the text is too long */
export function qrSvg(text) {
  const m = qrOf(text);
  if (!m) return '';
  const d = m.map((r, y) => r.map((on, x) => (on && !r[x - 1] ? `M${x + 4} ${y + 4}h${r.slice(x).concat(0).indexOf(0)}v1H${x + 4}z` : '')).join('')).join(''), n = m.length + 8;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" role="img" aria-label="QR code"><path d="M0 0h${n}v${n}H0z" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
