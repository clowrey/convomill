// moves_of.mjs - the moves of a G-code program that the planner wrote, as the service gives them to the page, for tests in node.
/** (in inches, whatever the program is in.) Straight moves and arcs (as short straight pieces of the same line); a cycle's or a subroutine's own moves are left out */
export function movesOf(gcode) {
  const out = [], k1 = /^[^(]*\bG21\b/m.test(gcode) ? 1 / 25.4 : 1;
  let [p, g, tool] = [[0, 0, 5], 0, 0];
  const put = (type, end, line) => { out.push({ index: out.length, type, start: p, end, line, tool, feed: 10 }); p = end; };
  gcode.split('\n').forEach((l, i) => {
    if (/^\(/.test(l)) return;
    const t = /^T(\d+) M6/.exec(l), m = /^(?:N\d+ )?G0?([0-3])(?![\d.])/.exec(l), word = (a, or) => { const q = new RegExp(`${a}(-?[\\d.]+)`).exec(l); return q ? Number(q[1]) * k1 : or; };
    if (t) tool = Number(t[1]);
    if (m) g = Number(m[1]);
    if (!/[XYZIJ]-?[\d.]/.test(l) || /^G(10|28|43|5\d)/.test(l)) return;
    const to = ['X', 'Y', 'Z'].map((a, k) => word(a, p[k])), [cx, cy] = [p[0] + word('I', 0), p[1] + word('J', 0)];
    if (g > 1 && Math.hypot(cx - p[0], cy - p[1]) > 1e-6) {
      const r = Math.hypot(p[0] - cx, p[1] - cy), w = Math.atan2(p[1] - cy, p[0] - cx), all = Math.atan2(to[1] - cy, to[0] - cx) - w, sweep = g === 3 ? (all <= 1e-7 ? all + 2 * Math.PI : all) : (all >= -1e-7 ? all - 2 * Math.PI : all), n = Math.max(4, Math.ceil(Math.abs(sweep) / 0.08)), z = p[2];
      for (let k = 1; k <= n; k++) put('feed', k === n ? to : [cx + r * Math.cos(w + sweep * k / n), cy + r * Math.sin(w + sweep * k / n), z + (to[2] - z) * k / n], i + 1);
    } else if (to.some((v, a) => v !== p[a])) put(g ? 'feed' : 'rapid', to, i + 1);
  });
  return out;
}
