// block_words.js - what is said of the block besides its size, on the card, under Get ready and on the setup sheet: that it has to be square and to size already, which plate is sold
// near its thickness, and that the tools go under it into a board. Lengths are inches, len(v) writes one. No page here (test_block_words.mjs).

const size = (b) => [0, 1, 2].map((a) => b.max[a] - b.min[a]);
/** a block just as big as the part, or as thick: what of it is not cut has to be right before it starts. part, block: {min, max} */
export function squareAlready(part, block) {
  if (!part || !block || block.estimated) return '';
  const [a, b] = [size(part), size(block)];
  if (a.every((v, i) => Math.abs(v - b[i]) < 0.002)) return 'No side of it is faced: it has to be square and to size on all six before it goes in';
  // (a plate that is as thick as the part: both of its faces are the part's, as they were bought)
  return Math.abs(a[2] - b[2]) < 0.002 ? 'Its top and its underside are not faced: they stay as they are, and it has to be flat and to its thickness before it goes in' : '';
}

const PLATE = { mm: [2, 3, 4, 5, 6, 8, 10, 12, 15, 16, 20, 25, 30, 35, 40, 45, 50, 60, 70, 80, 90, 100], inch: [0.125, 0.1875, 0.25, 0.3125, 0.375, 0.5, 0.625, 0.75, 0.875, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 3, 3.5, 4] };
/** the thinnest plate that is sold and is no thinner than this, inches; 0: none is */
export const plateFrom = (thick, mm) => { const k = mm ? 25.4 : 1; return (PLATE[mm ? 'mm' : 'inch'].find((v) => v / k > thick - 0.001) || 0) / k; };
/** The next plate or bar one can buy where the block is as thick as none that is sold, or ''. Only its thinnest side counts: the others are sawn */
export function plateSold(block, mm, len) {
  if (!block || block.estimated) return '';
  const thin = Math.min(...size(block)), k = mm ? 25.4 : 1, list = PLATE[mm ? 'mm' : 'inch'].map((v) => v / k);
  if (list.some((v) => Math.abs(v - thin) < 0.004)) return '';
  const next = list.find((v) => v > thin);
  return next ? `Plate is sold ${len(next)} thick, not ${len(thin)}: for that, make the program again with the bigger block` : '';
}

/** how far the cuts go under the block, inches: 0 where they stay in it. Rapid moves and what is beside the block don't count */
export function underBlock(segments, block) {
  if (!block || block.estimated) return 0;
  let low = 0;
  for (const { type, start: a, end: b } of segments || []) {
    if (type === 'rapid' || [0, 1].some((i) => Math.max(a[i], b[i]) < block.min[i] || Math.min(a[i], b[i]) > block.max[i])) continue;
    low = Math.max(low, block.min[2] - Math.min(a[2], b[2]));
  }
  return low < 0.002 ? 0 : low;
}
/** Which of a program's notes stand with its cuts, and not only on the setup sheet: the drill that would save time, and what the machine leaves for a file */
export const worthSaying = (notes) => [/drill in the tool table/, /never on top and stay/, /edges of its underside stay/].flatMap((what) => (notes || []).filter((q) => what.test(q)).slice(0, 2));
/** ... in words, for a piece that clamps hold: under it is the table */
export const boardWords = (deep, len) => (deep > 0 ? `Lay it on a board that may be cut into: the tools go ${len(deep)} under it` : '');
/** ... and in a vise: the parallels lie there */
export const parallelsWords = (deep, len) => (deep > 0 ? `The tools go through it, ${len(deep)} under it: keep the parallels out from under them` : '');
/** ... and is this that line: on the setup sheet it stands under how the piece is held, not again beside the size of the block */
export const ofBoard = (t) => /^Lay it on a board/.test(t);
/** How the metal lies in a later holding, for whoever sets the zero there: its box is known there in that holding's own zero. h: a holding as it is kept (keptWhole()); len(v): a length in the program's unit -> lines, for the file and the setup sheet */
export function rawLies(h, len) {
  const b = h && (h.block || h.box);
  if (!b) return [];
  const [x, y] = b.min, z = b.max[2], what = h.fixture ? 'The top of the bars' : 'The top of the metal, as it lies there', n = (v) => len(Math.abs(v) < 5e-5 ? 0 : v), flush = Math.min(x, y) > -0.002;
  return [`${what}, is at Z${n(z)}: touch it and enter ${n(z)}, not 0`.replace(/, not 0$/, (t) => (n(z) === '0' ? '' : t)).replace('The top of the bars, is', 'The top of the bars is'),
    h.fixture ? `The bars' left end is at X${n(x)}, and the front of the front one at Y${n(y)}` : flush ? 'Its left front corner is X0 Y0' : `On the left raw metal reaches to X${n(x)}, in front to Y${n(y)}. X0 and Y0 are the finished sides`];
}
/** Zero is the finished part's: where the raw block lies in it, for the program itself. Whoever sets zero on the metal at the machine has to know that, and has no page there.
 *  stock: {min, max, own}, inches, in the program's zero; corner: zero is at the part's corner and not in its middle; len(v): a length as the program writes it -> lines, none when it is as big as the part */
export function rawWords(stock, corner, len) {
  if (!stock || stock.own || stock.estimated) return [];
  const [x, y] = stock.min, out = [];
  if (corner && Math.min(x, y) < -0.002) out.push(`The raw block's left front corner is at X${len(x)} Y${len(y)}`);
  if (stock.max[2] > 0.002) out.push(`The raw block's top is at Z${len(stock.max[2])}`);
  return out;
}
