// next_load.js - "Cutter's load" under View: how hard the cutter works, in colours on its way in the 3D view, with a scale beside it that says what is under the pointer or a finger; the thin
// band along the time line; and what the list of cuts says of each. Reckoned by planner/speeds-and-feeds/load_along.js beside the page (load_away.js), when the page has nothing else to do.
import { AIR, EASY, WORKS, FULL, TOO_MUCH, UNKNOWN, NO_SIZE, SPEED, classOf, sumOf, packMoves, pieceAt } from '../../planner/speeds-and-feeds/load_along.js';
import { loadAway, placesFor } from '../../planner/background/load_away.js';
import { LOAD_COLOURS, LOAD_WORDS } from '../../simulator/load_colours.js';
import { segAtShare } from '../../planner/read-program/next_steps.js';

const STEPS = [AIR, EASY, WORKS, FULL, TOO_MUCH], REST_MS = 1500;          // REST_MS: so long after a program was opened nothing is begun, as its first picture comes before all else
const PARTS = [[0.04, 'hardly any'], [0.075, 'a twentieth'], [0.115, 'a tenth'], [0.18, 'a seventh'], [0.225, 'a fifth'], [0.29, 'a quarter'], [0.4, 'a third'], [0.6, 'half'], [0.71, 'two thirds'], [0.85, 'three quarters'], [1, 'nearly all']];
/** how much of it is in the air, in words: 'a tenth of it' */
export const airWords = (share) => `${(PARTS.find(([to]) => share < to) || PARTS.at(-1))[1]} of it`;
const capital = (t) => t.charAt(0).toUpperCase() + t.slice(1);
/** what the list says under a cut: {text, kind: the colour of its hardest moment}, or null: nothing is known of it. sum: sumOf() */
export function cutWords(sum) {
  if (!sum || !(sum.minutes > 0) || sum.by[UNKNOWN] > 0.5 * sum.minutes) return null;
  const kind = classOf(sum.peak), air = sum.by[AIR] / sum.minutes;
  if (kind === AIR) return { text: 'All of it in the air', kind };
  return { text: `${capital(airWords(air))} in the air. Hardest: ${LOAD_WORDS[kind]}`, kind };
}
/** what is said of a place on the way. seg: the move; q: {load, wide, deep, spun}; len(v): a length in words, feed(v): a feed */
export function placeWords(seg, q, len, feed) {
  const kind = classOf(q.load), F = seg.feed_ipm > 0 ? feed(seg.feed_ipm) : '', down = seg.end[2] < seg.start[2] && seg.start[2] - seg.end[2] > 0.6 * Math.hypot(seg.end[0] - seg.start[0], seg.end[1] - seg.start[1]);
  if (kind === UNKNOWN) return { kind, how: 'Not known: this tool is not in the tool table', cuts: F };
  if (kind === AIR) return { kind, how: 'In the air: it cuts nothing here', cuts: F };
  const what = q.spun ? 'the spindle should give' : 'it stands', much = kind === TOO_MUCH ? `Too much: ${q.load < 1.95 ? q.load.toFixed(1) : Math.round(q.load)} times what ${what}` : `${capital(LOAD_WORDS[kind])}: ${q.load > 0.97 ? 'all' : q.load < 0.01 ? 'under 1 %' : `${Math.round(100 * q.load)} %`} of what ${what}`;
  if (q.wide === NO_SIZE) return { kind, how: `${much}, by its speed${q.deep === SPEED ? '' : ' and feed'}`, cuts: `How much metal it takes is not reckoned${F ? `, ${F}` : ''}` };
  return { kind, how: much, cuts: `${down ? `Straight down, ${len(q.wide)} wide` : `Cuts ${len(q.wide)} wide, ${len(q.deep)} deep`}${F ? `, ${F}` : ''}` };
}
/** the colour of each dot of a band: Uint8Array of kinds, 255: a turn. line: timeline(); show: showLine(); found: loadAlong()'s; rapid(i): is that move one */
export function bandOf(dots, line, show, found, rapid) {
  const out = new Uint8Array(dots).fill(255), n = line.at.length - 1, by = new Float64Array(6);
  if (!n || !(line.total > 0)) return out;
  let i = 0, p = found.first[0], from = 0;          // the piece that is being laid down, and where it begins
  for (let d = 0; d < dots; d++) {
    const a = show.from(d / dots), b = show.from((d + 1) / dots);
    if (a.turn && b.turn) continue;
    const to = Math.min(1, b.share) * line.total;
    by.fill(0);
    let most = AIR;
    while (i < n) {
      const long = line.at[i + 1] - line.at[i], end = line.at[i] + long * found.till[p], kind = rapid(i) ? AIR : classOf(found.load[p]), upTo = Math.min(end, to);
      if (upTo > from) { by[kind] += upTo - from; from = upTo; }
      if (end > to + 1e-12) break;
      from = Math.max(from, end); p += 1;
      if (p >= found.first[i + 1]) { i += 1; p = found.first[i]; }
    }
    for (let k = 0; k < 6; k++) if (by[k] > by[most]) most = k;
    out[d] = by[TOO_MUCH] > 0 ? TOO_MUCH : most;          // (what is too much is never lost among the rest)
  }
  return out;
}

/** box: {scale, band: a canvas, button}; ctx: {el, keep, stage, program(), shown(): is what the view has that program, inputs(): {tools, material, sure: is it known, spindle, maxRpm, force, before}, known(): a promise: what is
 *  known of its part is here, waits(): is something worked out that comes first, view: the element with the 3D view, toolName(n), cutOf(line): a cut's name or '', len(v), feed(v), changed(): the list has something new to say, stock(): the cut is shown, not the part} */
export function createLoad({ scale, band, button }, ctx) {
  const { el, stage } = ctx;
  let of = '', at = null, found = null, on = ctx.keep.get('load', '') === '1', busy = false, failed = false, sums = new Map(), place = null, held = false, no = 0, timer = 0, rows = null, now = -1, lines = null, shows = false;
  const segs = () => ((at || {}).result || {}).segments || [], pause = () => new Promise((go) => { setTimeout(go, 0); });
  const key = (p, q) => JSON.stringify([p.title, p.version, p.workpiece && [p.workpiece.min, p.workpiece.max], stage.stations.map((s) => [s.from, s.to]), !!q.before, q.tools.map((t) => [t.tool, t.diameter, t.comment]), q.material, q.spindle, q.maxRpm, q.force]);

  async function work() {
    const p = ctx.program();
    if (!p || !p.result || !p.result.segments.length || !p.workpiece) { drop(); return; }
    if (at && at !== p) drop();
    await ctx.known();
    if (ctx.program() !== p) return;
    if (!ctx.shown() || (!on && ctx.waits && ctx.waits())) { me.look(); return; }          // (something else is in the view for now, or is worked out that somebody waits for)
    // (only the tools it takes: another one that is changed in the table is none of its business)
    const all = ctx.inputs(), used = new Set(stage.line.bands.map((b) => b.tool)), q = { ...all, tools: all.tools.filter((t) => used.has(t.tool)) }, k = key(p, q);
    if (k === of) return;
    // (only now is what is being reckoned not wanted any more: this is asked with everything that changes on the card)
    const mine = (no += 1), live = () => mine === no && ctx.program() === p;
    of = k; at = p; busy = true; failed = false;
    render();
    try {
      const { segments } = p.result, o = { moves: await packMoves(segments, pause), places: await placesFor({ segments, workpiece: p.workpiece, stations: stage.stations, before: q.before }, pause), tools: q.tools, material: q.material, spindle: q.spindle, maxRpm: q.maxRpm, force: q.force };
      const got = live() ? await loadAway(o, live) : null;
      if (!live() || of !== k) return;
      found = got && { ...got, kind: Uint8Array.from(got.load, classOf) };
      failed = !got;
    } catch (e) { if (mine !== no) return; console.warn('load:', e); found = null; failed = true; }
    busy = false;
    sums = new Map(); lines = null; place = null; held = false;
    tell();
  }
  function drop() { if (!at) return; no += 1; of = ''; at = found = null; busy = failed = false; sums = new Map(); lines = null; place = null; tell(); }
  function tell() { stage.setLoad(found, on); render(); me.band();
      if (found) ctx.changed(); }

  /** the scale, and what it says of a place */
  function render() {
    const seen = on && stage.showing === 'stock';          // (Part and Compare have colours of their own)
    button.classList.toggle('on', seen); button.setAttribute('aria-pressed', seen);
    // (the band and the words in the list come and go with it)
    if (seen !== shows) { shows = seen; me.band(); if (found) ctx.changed(); }
    scale.hidden = !seen || !at;
    if (scale.hidden) { rows = null; return; }
    const { material, sure } = ctx.inputs(), guessed = [...(at.workpiece.estimated ? ['the block is guessed from the moves'] : []), ...(sure ? [] : [`reckoned as if it were ${material}`]), ...(found && found.unknown.length ? [`T${found.unknown.join(', T')} not known`] : [])];
    rows = new Map(STEPS.map((k) => { const r = el('div', 'hard-step'), i = el('i'); i.style.background = LOAD_COLOURS[k]; r.append(i, el('span', '', LOAD_WORDS[k])); return [k, r]; }));
    const list = el('div', 'hard-steps'); list.append(...rows.values());
    const says = el('div', 'hard-says');
    if (busy) says.append(el('p', '', 'Looking at every move\u2026')); else if (failed) says.append(el('p', '', 'This browser can\'t reckon it')); else if (place) says.append(...words(place)); else if (!ctx.keep.get('load.asked', '')) says.append(el('p', 'dim', matchMedia('(hover: none)').matches ? 'Press the tool path anywhere' : 'Point at the tool path'));
    if (!busy && !failed && guessed.length) says.append(el('p', 'dim', capital(guessed.join(', '))));
    scale.classList.toggle('told', !!place && !busy && !failed);
    scale.replaceChildren(list, ...(says.childElementCount ? [says] : []));
    now = -1;
  }
  function words({ i, p }) {
    const seg = segs()[i], w = placeWords(seg, { load: found.load[p], wide: found.wide[p], deep: found.deep[p], spun: found.spun[p] }, ctx.len, ctx.feed), cut = ctx.cutOf(seg.line), how = el('p', '', w.how), dot = el('i');
    dot.style.background = LOAD_COLOURS[w.kind];
    how.prepend(dot);
    return [how, ...(w.cuts ? [el('p', '', w.cuts)] : []), el('p', 'dim', `T${seg.tool} ${ctx.toolName(seg.tool)}${cut ? `, ${cut}` : ''}`)];
  }
  function look(q) { if (q && !ctx.keep.get('load.asked', '')) ctx.keep.set('load.asked', '1'); const p = q && pieceAt(found, q.i, q.t), next = q ? { i: q.i, p } : null; if (JSON.stringify(next) === JSON.stringify(place)) return; place = next; render(); }

  // the pointer: at most one look for each picture, and none while a button is down (the view is being turned)
  // (what a mouse presses is for the part, as always: the pointer has said it by then. A finger can only press)
  let hover = 0, last = null, mouse = false;
  const canvas = ctx.view;
  if (canvas && canvas.addEventListener) {
    canvas.addEventListener('pointerdown', (e) => { mouse = e.pointerType === 'mouse'; if (mouse) held = false; }, true);
    canvas.addEventListener('pointermove', (e) => { if (!on || !found || e.pointerType !== 'mouse' || e.buttons || held) return; last = [e.clientX, e.clientY]; hover ||= requestAnimationFrame(() => { hover = 0; const t = performance.now(), b = canvas.getBoundingClientRect(); look(stage.loadAt(last[0] - b.left, last[1] - b.top)); slow = performance.now() - t; if (slow > 12) { hover = -1; setTimeout(() => { hover = 0; }, 8 * slow); } }); });
    canvas.addEventListener('pointerleave', () => { if (on && found && !held) look(null); });
  }
  let slow = 0;
  stage.onLoadPick((q) => { if (!on || !found || mouse) return false; held = !!q; look(q); return !!q; });
  /** in the list: of a cut with these lines of G-code */
  function sumFor(ngc) {
    if (!found || at !== ctx.program() || stage.line.at.length !== segs().length + 1 || !ngc.length) return null;
    const name = `${ngc[0]} ${ngc.at(-1)} ${ngc.length}`;
    if (!sums.has(name)) {
      if (!lines) { lines = new Map(); segs().forEach((s, i) => { const l = lines.get(s.line); if (l) l.push(i); else lines.set(s.line, [i]); }); }
      sums.set(name, sumOf(found, stage.line.at, { __proto__: null }, [...new Set(ngc)].flatMap((l) => lines.get(l) || [])));
    }
    return sums.get(name);
  }
  const me = {
    /** looks again when anything it hangs on is another */
    look() { clearTimeout(timer); timer = setTimeout(() => { work().catch((e) => console.warn('load:', e)); }, on ? 60 : REST_MS); },
    get on() { return on; },
    get found() { return at === ctx.program() ? found : null; },
    get busy() { return busy; },
    async set(yes) {
      on = yes; ctx.keep.set('load', on ? '1' : '');
      held = false; place = null;
      if (on) { if (stage.showing !== 'stock') await ctx.stock(); me.look(); }
      stage.setLoad(found, on);
      render();
    },
    render,
    /** the band along the time line; again when that has another width, or other times */
    band() {
      const hard = !shows && !!found && me.tooMuch().length > 0;          // (what is too much shows its place in red, asked for or not)
      band.hidden = !(shows || hard) || !found || stage.line.at.length !== segs().length + 1;
      if (band.hidden) return;
      const dots = Math.max(1, Math.round((band.clientWidth || 600) * Math.min(2, globalThis.devicePixelRatio || 1))), g = band.getContext('2d'), all = segs(), kinds = bandOf(dots, stage.line, stage.shown, found, (i) => all[i].type === 'rapid');
      band.width = dots; band.height = 1;
      if (!g) return;
      for (let d = 0; d < dots;) { let e = d + 1; while (e < dots && kinds[e] === kinds[d]) e += 1; if (kinds[d] !== 255 && (shows || kinds[d] === TOO_MUCH)) { g.fillStyle = LOAD_COLOURS[kinds[d]]; g.fillRect(d, 0, e - d, 1); } d = e; }
      const s = sumOf(found, stage.line.at, { __proto__: null });
      band.setAttribute('aria-label', `How hard the cutter works. ${capital(airWords(s.by[AIR] / s.minutes))} in the air`);
    },
    /** the words for the list of cuts, while the load is shown, and always for one that is too much: {text, colour}, or null */
    says(ngc) { const w = cutWords(sumFor(ngc)); return w && (shows || w.kind === TOO_MUCH) && { text: w.text, colour: LOAD_COLOURS[w.kind] }; },
    /** the tools that somewhere take more than they stand, or than the spindle should give: [{tool, load, spun, line: of the G-code, where it is the worst}] */
    tooMuch() {
      const out = new Map(), all = segs();
      if (!me.found || found.first.length < all.length + 1) return [];
      all.forEach((s, i) => { if (s.type !== 'rapid') for (let p = found.first[i]; p < found.first[i + 1]; p++) if (found.kind[p] === TOO_MUCH && !(out.has(s.tool) && out.get(s.tool).load >= found.load[p])) out.set(s.tool, { tool: s.tool, load: found.load[p], spun: !!found.spun[p], line: s.line }); });
      return [...out.values()];
    },
    /** while it plays: the step of the scale that it is on now; share: of the cutting time, null: at rest */
    now(share) {
      if (!on || !found || !rows) return;
      const c = share === null ? null : segAtShare(stage.line, share), kind = c && segs()[c.idx] ? (segs()[c.idx].type === 'rapid' ? AIR : classOf(found.load[pieceAt(found, c.idx, c.t)])) : -1;
      if (kind === now) return;
      now = kind;
      for (const [k, r] of rows) r.classList.toggle('now', k === kind);
    },
  };
  button.onclick = () => { me.set(!on || stage.showing !== 'stock'); };
  render();
  return me;
}

