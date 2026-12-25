// part_says.js - what a part's own Python says of it (size_to_check() and say_note() in mill.py): sizes to measure that its faces don't show, as over two pins in a gear, and what is worth
// knowing. For its card, the setup sheet and the drawing. Pure functions: no DOM (test_part_says.mjs).

/** The sizes to check in words: [{what, size}]. res: the part as mill.py's collect() gives it; mm: are they to be shown in mm */
export function checksOf(res, mm) {
  if (!res || !Array.isArray(res.checks)) return [];
  const k = (mm ? 25.4 : 1) / (res.units === 'mm' ? 25.4 : 1), say = (v) => (v * k).toFixed(mm ? 3 : 4);
  return res.checks.filter((q) => q && Number.isFinite(q.size)).slice(0, 20).map((q) => ({ what: String(q.what), size: Number.isFinite(q.lo) && q.hi > q.lo ? `${say(q.size + q.lo)} to ${say(q.size + q.hi)}` : say(q.size) }));
}
/** what is worth knowing of it: [text] */
export const saysOf = (res) => (res && Array.isArray(res.says) ? res.says.slice(0, 8).map(String) : []);
/** both as lines for the drawing */
export const linesFor = (res, mm) => [...checksOf(res, mm).map((q) => `${q.what}: ${q.size}.`), ...saysOf(res).map((t) => (/[.!?]$/.test(t) ? t : `${t}.`))];
