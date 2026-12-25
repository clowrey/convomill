// read_ngc.mjs - the moves of a plain G-code program as the page gets them from the service, for tests in node: [{type: 'rapid' | 'feed', tool, start, end, line, arc: [cx, cy, r]}] in
// inches. Straight moves and arcs only, as the page's own programs have them; the two ways to come in after a tool change are read as if the tool was high.
export function readNgc(text) {
  const out = [];
  let [g, k, tool, at, skip, first] = [0, 1, 0, [0, 0, 9], false, true];
  text.split('\n').forEach((raw, n) => {
    const t = raw.replace(/\([^)]*\)/g, '');
    if (/^o\d+ if/.test(t)) skip = true; else if (/^o\d+ e/.test(t)) skip = false;
    if (skip || /^o/.test(t)) return;
    const w = {};
    for (const [, a, v] of t.matchAll(/([A-Z])(-?\d*\.?\d+)/g)) if (a === 'G' && +v < 4 && !/G53/.test(t)) g = +v; else if (a === 'G' && v === '21') k = 1 / 25.4; else if (a !== 'G') w[a] = +v;
    if (w.T) tool = w.T;
    if (!('X' in w || 'Y' in w || 'Z' in w) || /G53|G10|G28|G30/.test(t)) return;
    const to = ['X', 'Y', 'Z'].map((a, i) => (a in w ? w[a] * k : at[i])), put = (end, more = {}) => { out.push({ index: out.length, type: g ? 'feed' : 'rapid', tool, start: at, end, line: n + 1, ...more }); at = end; };
    if (g < 2) { if (!first || g) put(to); else at = to; first = false; return; }
    const [cx, cy] = [at[0] + (w.I || 0) * k, at[1] + (w.J || 0) * k], r = Math.hypot(at[0] - cx, at[1] - cy), a0 = Math.atan2(at[1] - cy, at[0] - cx), z0 = at[2];
    let a = Math.atan2(to[1] - cy, to[0] - cx) - a0;
    if (g === 3) while (a <= 1e-9) a += 2 * Math.PI; else while (a >= -1e-9) a -= 2 * Math.PI;
    const m = Math.max(1, Math.ceil(Math.abs(a) / 0.09));
    for (let i = 1; i <= m; i++) put(i === m ? to : [cx + r * Math.cos(a0 + a * i / m), cy + r * Math.sin(a0 + a * i / m), z0 + (to[2] - z0) * i / m], { arc: [cx, cy, r] });
  });
  return out;
}
