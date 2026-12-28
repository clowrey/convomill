// next_steps.js - the new page's reading of a program: sections and steps in plain words, each with the
// G-code lines it became, and the time line (when each move is cut, which tool cuts when).
// Pure functions: no DOM (test_next_steps.mjs).

import { pathSeconds } from '../speeds-and-feeds/machine_time.js';
import { circle } from '../pockets/part_offset.js';

const num = (v) => {
  const n = Number(v);
  return v === '' || v == null || !Number.isFinite(n) ? String(v ?? '') : String(+n.toFixed(4));
};
const sentence = (s) => {
  const t = String(s || '').trim().toLowerCase();
  return t.charAt(0).toUpperCase() + t.slice(1);
};
/** a comment in capitals, as programs have them, for a person: "POCKET 1.5 X 1.25: 1" -> "Pocket 1.5 \u00d7 1.25", "DRILL 0.201: 4" -> "4 \u00d7 Drill 0.201", "T22 0.500 1/2 SPOT DRILL" -> "T22 1/2 spot drill" */
export function plainWords(note) {
  // (NO.8-32: how a program of the control has #8-32, wrapped() in part_whole_text.js)
  if (/\bNO\.\d/.test(note)) note = note.replace(/\bNO\.(?=\d)/g, '#');
  if (/[a-z]/.test(note) || !/[A-Z]{3}/.test(note)) return note;
  const tool = /^(T\d+) (?:\d*\.\d+ )?(.+)$/.exec(note);
  if (tool) return `${tool[1]} ${tool[2].toLowerCase()}`;
  const [, what, n] = /^(.*?)(?:: (\d+))?$/.exec(note), text = sentence(what).replace(/(\d) x (?=[\d.])/g, '$1 \u00d7 ').replace(/\bnpt\b/g, 'NPT').replace(/\b([xyzrmg])(?=-?\d)/g, (m) => m.toUpperCase()).replace(/([+-])([xyz])\b/g, (_, s, a) => s + a.toUpperCase());
  return Number(n) > 1 ? `${n} \u00d7 ${text}` : text;
}
const M_WORDS = { 0: 'Stop', 1: 'Optional stop', 3: 'Spindle on', 4: 'Spindle on, reversed', 5: 'Spindle off', 7: 'Mist on', 8: 'Coolant on', 9: 'Coolant off', 30: 'End of program' };

/** one conversational event as {title, detail, minor} */
export function eventStep(ev) {
  const w = Object.fromEntries((ev.words || []).map(([k, , v]) => [k, v]));
  if (ev.event === '9') {
    const m = w.M === undefined ? null : Number(w.M);
    if (m === 6) return { title: `Tool change to T${num(w.T > 99999 ? w.T % 1000 : w.T)}`, detail: '', minor: true };
    if (m != null && M_WORDS[m]) return { title: M_WORDS[m], detail: w.S !== undefined && (m === 3 || m === 4) ? `${num(w.S)} rpm` : '', minor: true };
    if (m == null && w.E !== undefined) return { title: `Work offset ${num(w.E)}`, detail: '', minor: true };
  }
  if (ev.event === '6') {
    const way = ['X', 'Y', 'Z'].filter((a) => Number(w[a])).map((a) => `${num(w[a])} in ${a}`).join(' and '), codes = (ev.words || []).map(([k, , v]) => `${k}${num(v)}`).join('  ');
    return { title: 'The same again', detail: way ? `${num(w.T)} more, ${way} from one to the next` : codes, codes, minor: true };
  }
  const cycle = ev.event === 'X' && (ev.cycle_label || ev.cycle_name);
  const title = cycle ? sentence(ev.cycle_name || String(ev.cycle_label).replace(/^X\d+\s*/, '')) : sentence(ev.title);
  const words = (ev.words || []).filter(([k]) => !(cycle && k === 'G'));
  const codes = words.map(([k, , v]) => `${k}${num(v)}`).join('  ');
  if (ev.event === '0') return { title, detail: codes, codes, minor: true };
  // the first sizes by name; the rest are in the codes
  const named = words.filter(([, label]) => label && !/ref plane|z-ref/i.test(label)).slice(0, 4).map(([k, label, v]) => (/^(end point|center|centre)$/i.test(label) ? `${k} ${num(v)}` : `${label.toLowerCase()} ${num(v)}`));
  return { title, detail: named.length ? sentence(named.join(', ')).replace(/\b[xyz] (?=-?[\d.])/gi, (m) => m.toUpperCase()) : codes, codes, minor: false };
}

// the position event's hole cycles (CYCLES in the translator's events.py; 6 is an origin shift, no hole)
export const HOLES = { 1: 'Drill', 2: 'Counterbore', 3: 'Peck drill', 4: 'Tap', 5: 'Bore', 7: 'Bore', 8: 'Tap' };

/** the steps of consecutive events: a cycle's holes are one step, and so are lines and arcs in a row */
function joiner(steps) {
  let holes = null;       // the hole step, while its cycle is on
  let path = null;
  const add = (st) => { steps.push(st); return st; };
  const more = (st, line, ngc) => { st.lines.push(line); st.ngc.push(...ngc); st.n += 1; };
  return (ev, line, ngc) => {
    const w = Object.fromEntries((ev.words || []).map(([k, , v]) => [k, v]));
    const base = { key: `N${ev.seq}`, lines: [line], ngc: [...ngc], n: 1 };
    if (ev.event === '0') {
      path = null;
      if (w.G !== undefined) {
        const g = Number(w.G);
        holes = null;
        if (HOLES[g] && (w.X !== undefined || w.Y !== undefined || w.Z !== undefined)) {
          holes = add({ ...base, title: HOLES[g], depth: w.Z, minor: false });
        }
      } else if (holes && (w.X !== undefined || w.Y !== undefined)) more(holes, line, ngc);
      if (holes) {
        holes.detail = `${holes.n} hole${holes.n > 1 ? 's' : ''}${holes.depth !== undefined ? `, to Z ${num(holes.depth)}` : ''}`;
        return;
      }
    } else if (ev.event === '1' || ev.event === '2') {
      if (path) { more(path, line, ngc); path.title = 'Contour'; path.detail = `${path.n} moves`; return; }
      path = add({ ...base, ...eventStep(ev) });
      return;
    }
    if (ev.event !== '0') path = null;
    add({ ...base, ...eventStep(ev) });
  };
}

/** Sections of a program: [{title, steps: [{key, title, detail, minor, lines: [its source lines], ngc: [its G-code lines]}]}].
 *  Conversational programs split at their text events, G-code at its tool changes. */
export function programSteps(program) {
  if (!program) return [];
  const out = [];
  const open = (title) => { const s = { title, steps: [] }; out.push(s); s.add = joiner(s.steps); return s; };
  let cur = null;
  // several of a part in one go (part_copies.js): a tool goes from one to the next, and what it cuts of each is one and the same
  const PART = /^PART (\d+) OF \d+$/;
  let many = null;
  if (program.is_dp) {
    let heads = [];
    const again = [];         // [the section of the first part, the same of another one]
    for (let ln = 1; ln <= (program.lines || []).length; ln += 1) {
      const ev = (program.events || {})[ln];
      if (!ev) continue;
      if (ev.event === 'T') { heads.push((ev.words || []).map(([, , v]) => v).join(' ')); continue; }
      // several messages in a row: the last one names the section, the first ones the program
      const of = heads.findIndex((h) => PART.test(h));
      if (of >= 0) { const [h] = heads.splice(of, 1); if (h.startsWith('PART 1 ')) many = { of: [], at: -1 }; else if (many) many.at = 0; }
      if (heads.length) {
        const same = many && many.at >= 0 && many.of[many.at];
        if (same && heads.length === 1 && same.title === heads[0]) { many.at += 1; cur = { title: same.title, steps: [] }; cur.add = joiner(cur.steps); again.push([same, cur]); }
        else { for (const h of heads.slice(0, -1)) open(h); cur = open(heads.at(-1)); if (many && many.at < 0) many.of.push(cur); }
        heads = [];
      }
      if (!cur) cur = open('');
      cur.add(ev, ln, [...((program.dp_to_ngc || {})[ln] || [])].sort((a, b) => a - b));
    }
    for (const h of heads) open(h);
    for (const [first, more] of again) more.steps.forEach((st, i) => { const own = first.steps[i]; if (own && own.title === st.title) { own.lines.push(...st.lines); own.ngc.push(...st.ngc); } else first.steps.push(st); });
    return out;
  }
  // G-code: a section per tool, a step per run of lines under a comment
  const lines = String(program.gcode || '').replace(/\n$/, '').split('\n');
  const changes = new Map((program.tool_changes || []).map(([l, t]) => [Number(l), t]));
  let step = null;
  let note = '', tool = '';
  const begin = (title, l) => { step = { key: String(l), title, detail: '', minor: false, lines: [l], ngc: [] }; cur.steps.push(step); };
  lines.forEach((text, i) => {
    const l = i + 1;
    if (changes.has(l)) {
      cur = open(tool.startsWith(`T${changes.get(l)} `) ? tool : `T${changes.get(l)}${note ? ' ' + note : ''}`);
      begin('Tool change', l);
      step.minor = true;
      note = '';
      many = null;
    }
    if (!cur) { cur = open(''); begin('Start', l); step.minor = true; }
    // (what is said before the first tool, and of a tool, is no cut)
    const c = text.match(/^\s*(?:N\d+\s*)?\(([^)]*)\)\s*$/i);
    const of = c && c[1].match(PART);
    if (of) { if (of[1] === '1') many = { steps: [], at: -1 }; else if (many) many.at = 0; }
    // (which version saved it is neither a cut nor a name: page/help/version.js)
    else if (c && c[1].trim() && !/^\s*CONVOMILL \d[\w.+-]*\s*$/.test(c[1])) {
      note = c[1].trim();
      if (/^T\d+ /.test(note)) tool = note;
      const again = many && many.at >= 0 ? many.steps[many.at] : null;
      if (again && again.title === note) { step = again; step.lines.push(l); step.parts += 1; many.at += 1; }
      else if (!/^(msg|debug)/i.test(note)) { begin(note, l); step.parts = 1; step.minor = /^T\d+ |^(HIGH|LOW) GEAR\b/i.test(note) || (changes.size > 0 && l < Math.min(...changes.keys())); if (many && many.at < 0) many.steps.push(step); }
    }
    step.ngc.push(l);
  });
  for (const s of out) for (const st of s.steps) st.title = plainWords(st.title);
  for (const s of out) s.title = plainWords(s.title.replace(/^(T\d+) (?=\1 )/, ''));
  for (const s of out) for (const st of s.steps) st.detail = (st.parts > 1 ? `${st.parts} parts, ` : '') + (st.ngc.length > 1 ? `${st.ngc.length} lines` : '');
  return out;
}

/** the G-code under a step: [[line number, its text]], the first ones only, and how many more there are. (A pass over a turbine wheel has
 *  hundreds of thousands of lines: as rows of their own all of them would stop the page) */
export function codeUnder(ngc, gcode, most = 300) {
  const lines = String(gcode || '').split('\n');
  return { rows: ngc.slice(0, most).map((n) => [n, lines[n - 1] ?? '']), more: Math.max(0, ngc.length - most) };
}

const RAPID_IPM = 100;   // only for moves with the spindle off, which carry no turns

/** minutes one move takes: the service gives spindle turns and rpm, else length over feed */
export function segMinutes(s) {
  if (s.turns > 0 && s.rpm > 0) return s.turns / s.rpm;
  const p = s.points && s.points.length > 1 ? s.points : [s.start, s.end];
  let len = 0;
  for (let i = 1; i < p.length; i += 1) len += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1], p[i][2] - p[i - 1][2]);
  return len / (s.type !== 'rapid' && s.feed_ipm > 0 ? s.feed_ipm : RAPID_IPM);
}

/** a move as machine_time.js has it. A piece of an arc (arc: its centre and radius) goes along the arc, not along itself; without that an arc's points say how tight it is */
function moveOf(s) {
  if (s.arc) {
    const [cx, cy, r] = s.arc, d = [0, 1, 2].map((a) => s.end[a] - s.start[a]), length = Math.hypot(...d), side = (s.start[0] - cx) * d[1] - (s.start[1] - cy) * d[0] < 0 ? -1 : 1, flat = Math.hypot(d[0], d[1]) / (length || 1), up = d[2] / (length || 1);
    const way = (q) => [-side * (q[1] - cy) / r * flat, side * (q[0] - cx) / r * flat, up];
    return { length, feed: s.type === 'rapid' ? 0 : s.feed_ipm > 0 ? s.feed_ipm : RAPID_IPM, radius: r, from: way(s.start), to: way(s.end) };
  }
  const p = s.points && s.points.length > 1 ? s.points : [s.start, s.end], n = p.length;
  let length = 0;
  for (let i = 1; i < n; i += 1) length += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1], p[i][2] - p[i - 1][2]);
  const way = (a, b) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]); return l > 1e-9 ? [0, 1, 2].map((k) => (b[k] - a[k]) / l) : null; };
  const c = n > 4 ? circle([p[0], p[n >> 2], p[n >> 1]].map((q) => [q[0], q[1]])) : null;
  return { length, feed: s.type === 'rapid' ? 0 : s.feed_ipm > 0 ? s.feed_ipm : RAPID_IPM, radius: c && c[2] < 1e3 ? c[2] : 0, from: way(p[0], p[1]), to: way(p[n - 2], p[n - 1]) };
}
/** {at: Float64Array(n+1) minutes at the start of each move, total, bands: [{tool, from, to}]}; machine: {rapid, accel} (machine_time.js): it speeds up and
 *  slows down, and goes round tight arcs no faster than it can; without it every move has its feed from end to end */
export function timeline(segments, machine = null) {
  const segs = segments || [], real = machine ? new Float64Array(segs.length) : null;
  for (let i = 0; machine && i < segs.length;) {
    let j = i;
    while (j < segs.length && segs[j].tool === segs[i].tool) j += 1;
    const moves = segs.slice(i, j).map(moveOf), seconds = pathSeconds(moves, machine);
    // (what the service counts beside the way, such as waiting at the bottom of a hole, stays)
    moves.forEach((m, n) => { const s = segs[i + n], plain = segMinutes(s) || 0; real[i + n] = s.type === 'rapid' ? seconds[n] / 60 : Math.max(plain, seconds[n] / 60 + Math.max(0, plain - m.length / m.feed)); });
    i = j;
  }
  const at = new Float64Array(segs.length + 1);
  const bands = [];
  segs.forEach((s, i) => {
    at[i + 1] = at[i] + Math.max(0, (machine ? real[i] : segMinutes(s)) || 0);
    const last = bands.at(-1);
    if (last && last.tool === s.tool) last.to = i + 1;
    else bands.push({ tool: s.tool, from: i, to: i + 1 });
  });
  return { at, total: at[segs.length], bands };
}

/** the move and the part of it done at a share (0..1) of the time: {idx, t} */
export function segAtShare(line, share) {
  const n = line.at.length - 1;
  const m = Math.max(0, Math.min(1, share)) * line.total;
  if (!n || share >= 1) return { idx: n, t: 0 };
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (line.at[mid] <= m) lo = mid; else hi = mid - 1; }
  const d = line.at[lo + 1] - line.at[lo];
  return { idx: lo, t: d > 0 ? (m - line.at[lo]) / d : 0 };
}
/** the share of the time gone at a move */
export function shareAtSeg(line, idx, t = 0) {
  const n = line.at.length - 1;
  if (!n || !(line.total > 0)) return 0;
  const i = Math.max(0, Math.min(n, Math.floor(idx)));
  return (i >= n ? line.total : line.at[i] + (line.at[i + 1] - line.at[i]) * t) / line.total;
}
/** where the tool is, part of the way along a move */
export function pointOn(seg, t) {
  const p = seg.points && seg.points.length > 1 ? seg.points : [seg.start, seg.end];
  const d = [0];
  for (let i = 1; i < p.length; i += 1) d.push(d[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1], p[i][2] - p[i - 1][2]));
  const want = d.at(-1) * Math.max(0, Math.min(1, t));
  let i = 1;
  while (i < p.length - 1 && d[i] < want) i += 1;
  const f = d[i] > d[i - 1] ? (want - d[i - 1]) / (d[i] - d[i - 1]) : 1;
  return p[i].map((v, k) => p[i - 1][k] + (v - p[i - 1][k]) * f);
}
export function clock(minutes) {
  const s = Math.max(0, Math.round((Number(minutes) || 0) * 60));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return (h ? `${h}:${String(m).padStart(2, '0')}` : String(m)) + ':' + String(s % 60).padStart(2, '0');
}

const near = (a, b, size) => Math.abs(a - b) <= Math.max(0.002, 0.01 * size);
/** where the program's zero is on the stock, in words: [across, up and down]; wp {min, max} in inches, show(inches) -> text */
export function zeroParts(wp, show, sawn = null) {
  // what is left on this piece where it was sawn is not known: X and Y are at the finished part, Z counts from what that lies on
  if (sawn) { const low = sawn.min[2]; return [`${zeroParts(sawn, show)[0]} of the finished part`, Math.abs(low) < 1e-4 ? 'at what the part lies on' : `${show(Math.abs(low))} ${low < 0 ? 'above' : 'below'} what the part lies on`]; }
  const size = [0, 1, 2].map((i) => wp.max[i] - wp.min[i]);
  const side = (i, low, high) => (near(0, wp.min[i], size[i]) ? low : near(0, wp.max[i], size[i]) ? high : near(0, (wp.min[i] + wp.max[i]) / 2, size[i]) ? 'middle' : null);
  const x = side(0, 'left', 'right');
  const y = side(1, 'front', 'back');
  const z = near(0, wp.max[2], size[2]) ? 'on top of the stock' : near(0, wp.min[2], size[2]) ? 'at the bottom of the stock'
    : wp.max[2] > 0 ? `${show(wp.max[2])} below the top of the stock` : `${show(-wp.max[2])} above the stock`;
  let at;
  if (x === 'middle' && y === 'middle') at = 'the middle';
  else if (x && y && x !== 'middle' && y !== 'middle') at = `the ${x} ${y} corner`;
  else if (x && y) at = `the middle of the ${x === 'middle' ? y : x} side`;
  else {
    const edge = (i, name) => near(0, wp.min[i], size[i]) ? `at the ${name} edge` : `${show(Math.abs(wp.min[i]))} ${wp.min[i] > 0 ? 'outside' : 'inside'} the ${name} edge`;
    at = `${edge(0, 'left')} and ${edge(1, 'front')}`;
  }
  return [at, z];
}
export const zeroWords = (wp, show) => zeroParts(wp, show).join(', ');
/** 5:10 -> "5 min", for people */
export function longTime(minutes) {
  const m = Number(minutes) || 0;
  if (m < 1) return `${Math.max(1, Math.round(m * 60))} seconds`;
  if (m < 90) return `${Math.round(m)} minute${Math.round(m) === 1 ? '' : 's'}`;
  const whole = Math.round(m);                   // (119.7 is 2 h 0 min, not 1 h 60 min)
  return `${Math.floor(whole / 60)} h ${whole % 60} min`;
}

/** The surface a tool can be touched off on when the program comes to this line: {z, raw} in inches. raw: some of the
 *  block's own top is still there; else z is the highest level left, as after facing. */
export function surfaceLeft(program, line, cells = 72) {
  const wp = program && program.workpiece;
  if (!wp || !wp.min || !wp.max) return { z: 0, raw: true };
  const top = wp.max[2];
  const [w, h] = [wp.max[0] - wp.min[0], wp.max[1] - wp.min[1]];
  const map = new Float64Array(cells * cells).fill(top);
  const at = (i, a, size) => wp.min[a] + (i + 0.5) * size / cells;
  for (const s of program.result.segments) {
    if (s.type === 'rapid' || s.line >= line || Math.min(s.start[2], s.end[2]) >= top) continue;
    const r = ((program.tool_table || {})[s.tool] || 0) / 2;
    if (!(r > 0)) continue;
    const [ax, ay, az] = s.start, [dx, dy, dz] = [0, 1, 2].map((k) => s.end[k] - s.start[k]);
    const ll = dx * dx + dy * dy;
    const span = (a, lo, size) => [Math.max(0, Math.floor((Math.min(s.start[a], s.end[a]) - r - lo) / size * cells)), Math.min(cells - 1, Math.ceil((Math.max(s.start[a], s.end[a]) + r - lo) / size * cells))];
    const [i0, i1] = span(0, wp.min[0], w), [j0, j1] = span(1, wp.min[1], h);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = at(i, 0, w) - ax, y = at(j, 1, h) - ay;
      const t = ll ? Math.max(0, Math.min(1, (x * dx + y * dy) / ll)) : 0;
      if (Math.hypot(x - t * dx, y - t * dy) > r) continue;
      const z = ll ? az + t * dz : Math.min(az, az + dz);
      if (z < map[j * cells + i]) map[j * cells + i] = z;
    }
  }
  // a level counts when there is room on it for a cutter: a fiftieth of the block
  const level = [...map].sort((a, b) => b - a), some = Math.ceil(level.length / 50);
  for (let i = 0; i + some <= level.length; i++) if (level[i] - level[i + some - 1] < 0.0005) return { z: level[i], raw: level[i] > top - 0.0005 };
  return { z: level[some], raw: false };
}

/** a length as people type it: 0.25, -.05, 1/4, 1 1/4, with a point or a comma; null when it is none */
export function typedLength(text) {
  const m = String(text).trim().replace(',', '.').match(/^([-+]?)(?:(\d+)\s+)?(?:(\d+)\/([1-9]\d*)|(\d+\.?\d*|\.\d+))$/);
  if (!m || (m[2] && m[5])) return null;
  const v = m[5] !== undefined ? Number(m[5]) : Number(m[2] || 0) + Number(m[3]) / Number(m[4]);
  return m[1] === '-' ? -v : v;
}

// ------------------------------------------------------------------ another piece of the same program
export const ANOTHER_BLOCK = 'A new block is in. Does it sit against the same stop, at the same height, and is it as thick as the last one? Then the zero still holds. If you are not sure, set it again: a thicker block is hit by the tool on its way over.';
/** a piece is done: its zero belonged to the block that comes out. What it was is kept, in case the next one sits just the same */
export function newBlock(ready) {
  if (!ready.zero) return;
  ready.another = { vises: { ...ready.vises } };
  ready.zero = false;
  ready.zeroed = '';
  ready.vises = {};
}
/** somebody has said that the new one sits where the last one sat */
export function sameBlock(ready) {
  if (!ready.another) return;
  ready.vises = ready.another.vises;
  ready.zero = true;
  ready.another = null;
}
