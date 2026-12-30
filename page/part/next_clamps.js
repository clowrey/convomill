// next_clamps.js - "With clamps" on the card of a drawing: how big one is, where they stand, moved by typing or by hand in the 3D view;
// the program's own ones in the view; and what is said of them in Get ready, on the setup sheet and by the check of the cut.
// Where they go and what can't be cut because of them: part_clamps.js. Two sets of places, with a stop between them: part_moved.js.
import { CLAMP, STEP, clampsAt, clampsBack, boxOf, placeOf, clampWords, placeClamps, clampOn, clampHits, hitWords, stickOut, withClamps, blockWords } from '../../planner/holding/part_clamps.js';
import { stopLines } from '../../planner/holding/part_moved.js';
import { NOSE } from '../../planner/tools/part_reach.js';
import { blockWith } from '../../planner/read-files/step_design.js';
import { typedLength } from '../../planner/read-program/next_steps.js';
import { placesOf } from '../../planner/several-parts/part_copies.js';

/** the edges of a block as thin bars: the board under it hides its lines */
export function barsOf({ min, max }) {
  const t = 0.0025 * Math.max(...max.map((v, a) => v - min[a])), out = [];
  for (let a = 0; a < 3; a += 1) for (const s of [0, 1, 2, 3]) {
    const lo = [...min], hi = [...max];
    [(a + 1) % 3, (a + 2) % 3].forEach((q, i) => { const v = s >> i & 1 ? max[q] : min[q]; lo[q] = v - t; hi[q] = v + t; });
    out.push({ lo, hi, tone: 'new' });
  }
  return out;
}
/** ctx: {el, keep, part, stage, info, program(), block(), mm(), idle(), drawing(): the one on the card, or null, shown(): the loaded program is what the view
 *  shows, fresh(): a new part that is no program yet, whose block the view shows, or null, past(): how far the program is where the view shows it: its G-code line, or 0, sizeOf(d): the part's box in the drawing's units, or null, copies(d): of the loaded program, or none when that is not this drawing's, redraw(): the card,
 *  moves(): those that are made while they stand there: of a program for a whole part its first holding's; without it all of the program's} */
export function createClamps(ctx) {
  const { el, keep, part, stage } = ctx;
  const unit = (d) => (d.units === 'mm' ? 'mm' : 'inch'), k = (d) => (d.units === 'mm' ? 1 / 25.4 : 1), short = (v) => String(+Number(v).toFixed(4) + 0), box3 = (c) => { const b = boxOf(c); return { lo: [b.x0, b.y0, c.z], hi: [b.x1, b.y1, c.z + c.h] }; };
  const sizeKept = (d) => { const s = keep.get(`clamp.${unit(d)}`, '').split(',').map(Number); return s.length === 3 && s.every((v) => v > 0) ? s : [...CLAMP[unit(d)]]; };
  const inPlate = (d) => (ctx.copies(d) || {}).way === 'plate';

  // ---------------------------------------------------------------- those of a drawing on the card: d.clamps
  // {size: [across, long, high], list: [{x, y}] in the drawing's units and the program's coordinates, null: put when it is made, moved: by somebody,
  //  of: [x, y] the block they are for, second: {list, moved}: where they are put halfway, or null, look: 2: those are shown and dragged}, null: held in another way
  /** the part and its block as they are on the card, in inches: {part, block, wide: it has a rim, dims}; null: not known yet */
  function lies(d) {
    const b = ctx.sizeOf(d), q = k(d), wp = ctx.block();
    // (its drawing is not read again yet: the block of its program is known)
    if (!b && wp && d.name && !d.asks) { const s = [0, 1, 2].map((i) => (typedLength(String(d.size[i] || '')) || 0) * q || wp.max[i] - wp.min[i]); return { own: null, part: null, wide: false, block: { min: [0, 0, -s[2]], max: [s[0], s[1], 0] }, dims: [s[0], s[1]] }; }
    if (!b || !b.max.every(Number.isFinite)) return null;
    const own = b.max.map((v, i) => v - b.min[i]), typed = own.map((v, i) => { const t = String(d.size[i] || '').trim(), n = t ? typedLength(t) : 0; return n > v ? n : v; });
    const block = { min: [0, 0, -typed[2] * q], max: [typed[0] * q, typed[1] * q, 0] }, low = [0, 1].map((a) => (typed[a] - own[a]) / 2 * q);
    return { own, block, part: { min: [...low, 0], max: [low[0] + own[0] * q, low[1] + own[1] * q, 0] }, wide: [0, 1].some((a) => typed[a] - own[a] > 0.004 / q), dims: [typed[0] * q, typed[1] * q] };
  }
  /** places in a block of another size: each stays as far from the edge it is at */
  const shifted = (list, of, dims, q) => list.map((p) => [p.x, p.y].map((v, a) => { const w = v * q; return Math.abs(of[a] - dims[a]) >= 0.004 && w > of[a] / 2 ? w + dims[a] - of[a] : w; }));
  /** where they stand now: {list, in inches, need: the size of a block with room for them, at: null while nobody knows} */
  function stand(d) {
    // (its drawing is read in another unit now)
    if (d.clamps && d.clamps.units && d.clamps.units !== d.units) d.clamps = { size: sizeKept(d), list: null, moved: false, of: null, need: null, ...(d.clamps.second ? { second: { list: null, moved: false } } : {}) };
    if (d.clamps) d.clamps.units = d.units;
    const c = d.clamps, it = lies(d), size = c && c.size.map((v) => v * k(d)), many = inPlate(d);
    if (!c || !it) return { list: null, need: null };
    const here = many && ctx.block() ? ctx.block() : it.block, dims = [0, 1].map((a) => here.max[a] - here.min[a]);
    c.of ||= dims;
    const same = c.of.every((v, a) => Math.abs(v - dims[a]) < 0.004);
    if (c.list && (same || c.moved)) {
      // in another block each stays as far from the edge it is at
      const at = shifted(c.list, c.of, dims, k(d));
      return { list: at.map(([x, y]) => clampOn(x, y, size, here, here.max[2])), need: null };
    }
    if (!it.part) return { list: null, need: null };
    if (many || !it.wide) return { list: null, need: many ? null : placeClamps({ block: { ...it.part }, part: it.part, size, mm: d.units === 'mm' }).need };
    const r = placeClamps({ block: it.block, part: it.part, size, mm: d.units === 'mm' }), more = c.need && c.need.some((v, a) => v > dims[a] + 0.004) ? c.need : null;
    return more ? { list: null, need: more } : { ...r };
  }
  const which = (d) => (d.clamps && d.clamps.second && d.clamps.look === 2 && later(d) ? 2 : 1);
  /** where they stand halfway, in inches; null: nobody knows yet */
  function later(d) {
    const s = d.clamps && d.clamps.second, it = s && s.list && lies(d);
    if (!it) return null;
    const dims = [0, 1].map((a) => it.block.max[a] - it.block.min[a]), of = s.of || d.clamps.of || dims;
    // (found for a block of another size: they are found anew. Those put by hand stay at its edges)
    if (!s.moved && !of.every((v, a) => Math.abs(v - dims[a]) < 0.004)) return null;
    return shifted(s.list, of, dims, k(d)).map(([x, y]) => clampOn(x, y, d.clamps.size.map((v) => v * k(d)), it.block, it.block.max[2]));
  }
  const set = (d) => (which(d) === 2 ? later(d) : stand(d).list);
  const put = (d, list, moved) => { const q = k(d), it = lies(d), b = inPlate(d) && ctx.block() ? ctx.block() : it && it.block; if (which(d) === 2) { d.clamps = { ...d.clamps, second: { list: list.map((c) => ({ x: +(c.x / q).toFixed(4) + 0, y: +(c.y / q).toFixed(4) + 0 })), moved, of: b ? [0, 1].map((a) => b.max[a] - b.min[a]) : null } }; return; } d.clamps = { ...d.clamps, list: list.map((c) => ({ x: +(c.x / q).toFixed(4) + 0, y: +(c.y / q).toFixed(4) + 0 })), moved, of: b ? [0, 1].map((a) => b.max[a] - b.min[a]) : null }; };
  /** onto the grid, and no further off the block than it can hold */
  function snap(d, x, y, block, size) {
    const s = STEP[unit(d)] * k(d), c = clampOn(Math.round(x / s) * s, Math.round(y / s) * s, size, block, block.max[2]), keepIn = (v, half, a) => Math.max(block.min[a] - half + 0.3, Math.min(block.max[a] + half - 0.3, v));
    return { ...c, x: keepIn(c.x, c.w / 2, 0), y: keepIn(c.y, c.d / 2, 1) };
  }
  /** a place for one more: as far from the others as there is one */
  function another(d, list, others = []) {
    const it = lies(d), b = inPlate(d) && ctx.block() ? ctx.block() : it.block, size = d.clamps.size.map((v) => v * k(d)), bite = Math.min(0.5, 0.3 * Math.min(b.max[0] - b.min[0], b.max[1] - b.min[1])), out = [];
    for (const t of [0.5, 0.2, 0.8, 0.35, 0.65]) for (const [x, y] of [[b.min[0] + bite - size[1] / 2, null], [b.max[0] - bite + size[1] / 2, null], [null, b.min[1] + bite - size[1] / 2], [null, b.max[1] - bite + size[1] / 2]]) out.push(clampOn(x ?? b.min[0] + t * (b.max[0] - b.min[0]), y ?? b.min[1] + t * (b.max[1] - b.min[1]), size, b, b.max[2]));
    const far = (c) => Math.min(Infinity, ...[...list, ...others].map((o) => Math.hypot(o.x - c.x, o.y - c.y)));
    return out.reduce((a, c) => (far(c) > far(a) + 1e-6 ? c : a));
  }

  let fields = [], last = null;           // the X and Y inputs of the list that is on the card, and what they stand in
  /** the block is another one: the same lines anew, in their place */
  function again() { if (last && last.all.replaceWith) { const { all } = last; all.replaceWith(rows(last.d)); show(); } }
  /** the lines under "Held": how big, where, one more, one less */
  function rows(d) {
    const all = el('div', 'clamps'), unitText = d.units === 'mm' ? 'mm' : 'in';
    fields = [];
    last = { d, all };
    all.hidden = !d.clamps;
    if (!d.clamps) return all;
    const { list, need } = stand(d), c = d.clamps;
    const row = (name, ...x) => { const r = el('div', 'two'); r.append(el('span', 'lbl', name), ...x); all.append(r); return r; };
    const input = (value, label, set, mode = 'decimal') => { const q = el('input'); Object.assign(q, { value, inputMode: mode, autocomplete: 'off', spellcheck: false }); q.setAttribute('aria-label', label); q.onchange = () => set(q.value, q); q.onkeydown = (e) => { if (e.key === 'Enter') q.blur(); }; return q; };
    const trio = el('div', 'trio');
    trio.append(...['across', 'long', 'high'].map((what, i) => { const q = input(short(c.size[i]), `A clamp, ${what}`, (t) => { const v = typedLength(t); if (!(v > 0)) { q.classList.add('bad'); return; } d.clamps.size = d.clamps.size.map((o, j) => (j === i ? v : o)); d.clamps.need = null; keep.set(`clamp.${unit(d)}`, d.clamps.size.join()); changed(d); }); q.title = ['Its width', 'Its length: that way it points at the part', 'Its height over the block, with its bolt'][i]; return q; }));
    row(`One is, ${unitText}`, trio);
    all.append(el('p', 'dim', 'Its width, its length towards the part, and its height with the bolt.'));
    const it = lies(d);
    if (!it) return all;
    const bigger = (cls) => {
      const s = blockWith(d.way, it.own, d.units, need.map((v) => v / k(d))), b = el('button', cls, `Take a block of ${s.map(short).slice(0, 2).join(' \u00d7 ')} ${unitText}`);
      b.type = 'button';
      b.onclick = () => { Object.assign(d, { size: s.map(short), way: 'own', open: true }); d.clamps = { ...d.clamps, list: null, moved: false, of: null }; ctx.redraw(); };
      const bar = el('div', 'extras');
      bar.append(b);
      return bar;
    };
    halfway(d, all);
    if (it.wide && need && !list && c.second && !inPlate(d)) all.append(el('p', 'dim', 'The rim is narrow: they stand on the way round the part, which is cut in two halves. They are placed when it is made.'), bigger('quiet'));
    else if (it.wide && need && !list) all.append(el('p', 'verdict bad', `The rim round the part is too narrow for them: the block has to be ${blockWords(need, d.units === 'mm')} or more.`), bigger('solid'));
    else if (!list) all.append(el('p', 'dim', inPlate(d) ? 'They go on the rim of the plate, which grows for them.' : !it.own ? 'They are placed when it is made.' : 'The block is as big as the part, so they stand on the part itself, where nothing is cut. What can\'t be cut because of them is said when it is made.'), ...(need ? [bigger('quiet')] : []));
    const two = which(d) === 2, shownNow = two ? later(d) : list;
    if (shownNow) {
      shownNow.forEach((q, i) => {
        const pair = el('div', 'pair'), typed = (axis) => (t, f) => { const v = typedLength(t); if (v === null) { f.classList.add('bad'); return; } const next = [...set(d)], to = { ...next[i], [axis]: v * k(d) }; next[i] = to; put(d, next, true); changed(d); };
        const [x, y] = [['x', 'X'], ['y', 'Y']].map(([axis, name]) => input(short(+(q[axis] / k(d)).toFixed(d.units === 'mm' ? 1 : 3)), `Clamp ${i + 1}, ${name}`, typed(axis), 'text')), off = el('button', 'quiet', '\u00d7');
        off.type = 'button';
        off.title = 'Take this clamp off';
        off.setAttribute('aria-label', `Take clamp ${i + 1} off`);
        off.disabled = shownNow.length < 2;
        off.onclick = () => { put(d, set(d).filter((_c, j) => j !== i), true); changed(d); };
        pair.append(x, y, off);
        fields.push([x, y]);
        row(`Clamp ${i + 1}: X, Y`, pair);
      });
      all.append(el('p', 'dim', 'Where the middle of each is, from the program\'s zero. They can also be dragged in the 3D view.'));
      const bar = el('div', 'extras'), add = el('button', 'quiet', 'One more clamp');
      add.type = 'button';
      add.onclick = () => { const now = set(d); put(d, [...now, another(d, now, two ? stand(d).list || [] : [])], true); changed(d); };
      bar.append(add);
      if (two ? d.clamps.second.moved : d.clamps.moved) { const back = el('button', 'quiet', 'Place them by itself'); back.type = 'button'; back.onclick = () => { d.clamps = two ? { ...d.clamps, second: { list: null, moved: false }, look: 1 } : { ...d.clamps, list: null, moved: false, of: null }; changed(d); }; bar.append(back); }
      all.append(bar);
      const now = draft(d), bad = now ? hitsOf(now, which(d)) : [];
      if (bad.length) all.append(el('p', 'verdict bad', `As the program is now, ${hitWords(bad, d.units === 'mm').replace(/^The/, 'the')}. Make it again, so that it goes round.`));
      else if (now || newer(d)) all.append(el('p', 'verdict next', 'Make it again, so that the program goes round them where they are now.'));
    }
    return all;
  }
  /** "Move the clamps halfway" and which of the two sets is shown */
  function halfway(d, all) {
    if (ctx.copies(d)) return;
    const c = d.clamps, tick = el('label', 'halfway'), q = el('input'), known = !!later(d);
    Object.assign(q, { type: 'checkbox', checked: !!c.second });
    q.onchange = () => { d.clamps = { ...d.clamps, second: q.checked ? { list: null, moved: false } : null, look: 1 }; changed(d); };
    tick.append(q, el('span', '', 'Move the clamps halfway'));
    all.append(tick);
    if (!c.second) return;
    all.append(el('p', 'dim', known ? `The machine stops and waits. Then ${c.second.list.length} more clamp${c.second.list.length > 1 ? 's go' : ' goes'} to the second places, the first ones come off, and what was under them is cut.` : c.second.none ? 'It is made without that: why is said with the program.' : 'The machine stops and waits, and what was under them is cut. The second places are found when it is made.'));
    if (!known && c.second.none && stand(d).list) {
      // none were found: as many as the first ones, as far from them as there is a place, to be dragged from there
      const bar = el('div', 'extras'), b = el('button', 'quiet', 'Put them by hand');
      b.type = 'button';
      b.onclick = () => {
        const firsts = stand(d).list, list = [];
        for (const _c of firsts) list.push(another(d, list, firsts));
        d.clamps = { ...d.clamps, look: 2, second: { list: [], moved: true } };
        put(d, list, true);
        changed(d);
      };
      bar.append(b);
      all.append(bar);
    }
    if (!known) return;
    const seg = el('div', 'seg');
    for (const [n, text] of [[1, 'First places'], [2, 'Second places']]) { const b = el('button', which(d) === n ? 'on' : '', text); b.type = 'button'; b.setAttribute('aria-pressed', String(which(d) === n)); b.onclick = () => { d.clamps = { ...d.clamps, look: n }; changed(d); }; seg.append(b); }
    all.append(seg);
  }
  function changed(d) { d.open = true; ctx.redraw(); show(); }

  // ---------------------------------------------------------------- those of the loaded program
  let kept = { key: [], list: [], second: [] };
  function own() {
    const p = ctx.program(), key = [p, part.made, part.script, part.title];
    if (key.every((v, i) => v === kept.key[i]) && kept.key.length) return kept.list;
    kept = { key, list: [], second: [] };
    if (!p || !p.title || part.title !== p.title || (p.origin || {}).other_side) return kept.list;
    if (part.made && part.ownSetup) { const s = part.made.setups.find((q) => q.name === part.ownSetup); if (s) Object.assign(kept, { list: clampsAt(part.made, s), second: clampsAt(part.made, s, true) }); } else {
      // its Python has not been run yet: a drawing's says where they are in plain numbers
      const b = clampsBack(part.script), q = /^units\(["']inch["']\)/m.test(part.script || '') ? 1 : 1 / 25.4, wp = ctx.block();
      const on = (l) => l.map((c) => clampOn(c.x * q, c.y * q, b.size.map((v) => v * q), wp));
      if (b && wp) kept = { key, list: on(b.list), second: b.second ? on(b.second.list) : [] };
    }
    return kept.list;
  }
  /** those from halfway on */
  const own2 = () => { own(); return kept.second; };
  let stop = { p: null, lines: null };
  /** the G-code lines where the program waits for the clamps, {from, to}; null: it doesn't */
  const stopAt = () => { const p = ctx.program(); if (stop.p !== p) stop = { p, lines: p ? stopLines(p.gcode) : null }; return stop.lines; };
  /** a program's moves while these stand there: 1 up to the stop, 2 from there on, 0: all of them */
  const movesWith = (n) => { const p = ctx.program(), all = ctx.moves ? ctx.moves() : p && p.result ? p.result.segments : [], at = n && stopAt(); return at ? all.filter((s) => (s.line > at.to) === (n === 2)) : n === 2 ? [] : all; };
  /** are they moved by now, where the program is or where the view shows it? */
  const isPast = () => !!stopAt() && own2().length > 0 && (ctx.past ? ctx.past() : 0) >= stopAt().from;
  /** in several vises the same ones stand in each */
  const everywhere = (list) => { const c = ctx.copies(), at = c && c.way === 'vises' && !c.wcs ? placesOf(c) : [[0, 0]]; return at.flatMap(([x, y]) => list.map((q) => ({ ...q, x: q.x + x, y: q.y + y }))); };
  function hitsOf(list, n = 0) { const p = ctx.program(), table = (p && p.tool_table) || {}; return p && p.result ? clampHits(movesWith(n), list, (n) => (Number(table[n]) || 0) / 2) : []; }
  let looked = { p: null, list: null, hits: [] };
  function ownHits() { const p = ctx.program(), list = own(); if (looked.p !== p || looked.list !== list) looked = { p, list, hits: list.length ? [...hitsOf(everywhere(list), own2().length ? 1 : 0), ...hitsOf(own2(), 2)] : [] }; return looked.hits; }

  const near = (a, b) => a.length === b.length && a.every((c, i) => ['x', 'y', 'w', 'd', 'h'].every((v) => Math.abs(c[v] - b[i][v]) < 0.002));
  /** the block on the card is the one in the view */
  function sameBlock(d) { const wp = ctx.block(), it = lies(d); return !!wp && !!it && (inPlate(d) || it.dims.every((v, a) => Math.abs(v - (wp.max[a] - wp.min[a])) < 0.004)); }
  /** what is on the card is not in the program yet, or not at the same places: the list, else null */
  function draft(d) { if (!d || !d.clamps || !d.own || d.busy || !sameBlock(d)) return null; const list = set(d); return list && !near(list, which(d) === 2 ? own2() : own()) ? list : null; }
  /** moving them halfway is asked for and not in the program, or the other way round */
  const newer = (d) => !!d.clamps && !!d.own && !!d.name && sameBlock(d) && (d.clamps.second ? !d.clamps.second.none && !own2().length : own2().length > 0);

  // ---------------------------------------------------------------- in the 3D view
  let shown = '', seen = [], live = null;           // live: the one in the hand, {d, list, i, bad}
  const hand = {
    move(i, [x, y]) {
      const d = ctx.drawing(), now = live ? live.list : d && set(d);
      if (!now || !now[i]) return;
      const fresh = ctx.fresh && ctx.fresh() === d, list = [...now], q = d.clamps.size.map((v) => v * k(d)), wp = fresh ? lies(d).block : ctx.block();
      list[i] = snap(d, x, y, wp, q);
      live = { d, list, i, bad: !fresh && hitsOf([list[i]], own2().length ? which(d) : 0).length > 0 };
      if (fields[i]) [list[i].x, list[i].y].forEach((v, a) => { fields[i][a].value = short(+(v / k(d)).toFixed(d.units === 'mm' ? 1 : 3)); });
      show();
    },
    done(i) {
      if (!live) return;
      const { d, list } = live;
      live = null;
      put(d, list, true);
      ctx.info(`Clamp ${i + 1} is at ${placeOf(list[i], d.units === 'mm')} now${ctx.fresh && ctx.fresh() === d ? '' : '. Make it again, so that the program goes round it'}`);
      changed(d);
    },
  };
  /** the clamps in the view: those of the program, or as they are on the card. Called often: it does nothing when nothing changed */
  function show() {
    const fresh = ctx.fresh ? ctx.fresh() : null;
    if (fresh) {          // (nothing is cut yet that could run into them)
      const list = (live ? live.list : fresh.clamps && set(fresh)) || [], key = `new ${JSON.stringify(list)}`;
      if (key !== shown) { shown = key; stage.setClamps(list.length ? [...list.map((c) => ({ ...box3(c), tone: 'set' })), ...barsOf(lies(fresh).block)] : [], list.length ? hand : null); }
      return;
    }
    const d = ctx.drawing(), here = ctx.shown();
    if (!here) { if (shown !== '-') { shown = '-'; stage.setClamps([]); } return; }
    const mine = !!d && !!d.clamps && !!d.own && !d.busy && ctx.idle() && sameBlock(d), other = live ? live.list : mine ? draft(d) : null, second = mine && d.clamps.second ? which(d) === 2 : isPast(), key = JSON.stringify([ctx.program().title, ctx.program().version, own(), own2(), second, other, live && live.bad, mine, !!d && !!d.open, ownHits().length]);
    if (key === shown) return;
    shown = key;
    const hits = other ? null : new Set(ownHits().map((h) => placeOf(h.clamp)));
    const bad = other && !live ? new Set(hitsOf(other, own2().length ? which(d) : 0).map((h) => placeOf(h.clamp))) : null;
    // (the other set is there, too, faint. The finished part stands there without any, but where they are changed on the card, or one is in the way)
    const list = other || (second ? own2() : everywhere(own())), faint = !own2().length ? [] : second ? own() : own2();
    stage.setClamps(list.map((c, i) => ({ ...box3(c), tone: (live ? live.bad && i === live.i : (bad || hits).has(placeOf(c))) ? 'bad' : other ? 'moved' : 'set' })).concat(faint.map((c) => ({ ...box3(c), tone: 'faint' }))), mine && list.length ? hand : null, (mine && !!d.open) || !!other || (bad || hits).size > 0);
  }

  /** with every message of the machine: only a look whether something else is shown */
  function tick() { const now = [ctx.program(), part.made, part.script, ctx.shown(), ctx.idle(), isPast()]; if (now.some((v, i) => v !== seen[i])) { seen = now; show(); } }

  return {
    rows, again, show, tick,
    /** "Held" was changed on the card */
    choose(d, on) { d.clamps = on ? { size: sizeKept(d), list: null, moved: false, of: null, need: null } : null; },
    /** another side is up: they are put anew */
    anew(d) { if (d.clamps) d.clamps = { ...d.clamps, list: null, moved: false, of: null, need: null, look: 1, ...(d.clamps.second ? { second: { list: null, moved: false } } : {}) }; },
    /** what makeProgram() takes for them */
    ask(d) {
      if (!d.clamps) return {};
      const { list } = d.clamps.moved ? stand(d) : { list: null };
      return { clamps: { size: d.clamps.size.map((v) => v * k(d)), at: list ? list.map((c) => [c.x, c.y]) : null, ...(d.clamps.second && !ctx.copies(d) ? { second: { at: d.clamps.second.moved && later(d) ? later(d).map((c) => [c.x, c.y]) : null } } : {}) } };
    },
    /** what is asked for on the card, to be told whether that is another thing than the program has */
    wish: (d) => (d.clamps ? [d.clamps.size, d.clamps.moved ? d.clamps.list : 0, d.clamps.second ? (d.clamps.second.moved ? d.clamps.second.list : 1) : 0] : 0),
    /** the program is made: they stand where it says, and its script says so. r: the part as built */
    made(d, script, made, r) {
      if (!d.clamps || !made.clamps) return script;
      const q = k(d), b = made.block || lies(d).block, moved = d.clamps.moved;
      d.clamps = { ...d.clamps, need: null, moved, of: [0, 1].map((a) => b.max[a] - b.min[a]), list: made.clamps.map((c) => ({ x: +(c.x / q).toFixed(4) + 0, y: +(c.y / q).toFixed(4) + 0 })), look: 1, ...(d.clamps.second ? { second: { moved: !!made.second && d.clamps.second.moved, none: !made.second, of: [0, 1].map((a) => b.max[a] - b.min[a]), list: made.second ? made.second.map((c) => ({ x: +(c.x / q).toFixed(4) + 0, y: +(c.y / q).toFixed(4) + 0 })) : null } } : {}) };
      return withClamps(script, made.clamps, r, r.setups[0], made.second) || script;
    },
    /** it could not be made: perhaps the block is too small for them */
    failed(d, made) { if (d.clamps && made.need) d.clamps = { ...d.clamps, need: made.need }; },
    /** ' with 4 clamps: X.. Y.., ...' for Get ready, both sets of places for the setup sheet (all), or '' */
    words(all = false) { const list = own(), two = own2(); return list.length ? ` with ${clampWords(list, ctx.mm())}${!two.length ? '' : all ? `. The machine stops halfway: then ${two.length} more go to ${two.map((c) => placeOf(c, ctx.mm())).join(', ')}, and the first ones come off, one after the other, never all at once` : `. Have ${two.length} more ready: halfway the machine stops, they go to other places, and these come off`}` : ''; },
    /** the line from which on they are moved, or about to be, 0: they never are; and what is to be done there. at: the G-code line the machine is on */
    get stop() { const n = stopAt(); return n ? n.from : 0; },
    waits: (at) => { const n = stopAt(); return !!n && at >= n.from && at <= n.to + 1; },
    /** where they have to be for a start at this line, when they are moved in this program; else '' */
    places(line) { const n = stopAt(), late = !!n && line > n.from, list = late ? own2() : own(); return n ? `The clamps have to be at the ${late ? 'second' : 'first'} places for that${list.length ? `: ${list.map((c) => placeOf(c, ctx.mm())).join(', ')}` : ''}, and nowhere else` : ''; },
    get moving() { const two = own2(); return `${two.length ? `Put clamps at ${two.map((c) => placeOf(c, ctx.mm())).join(', ')}` : 'Put the clamps at the second places'} and tighten them. Then take the first ones off, one after the other, never all at once`; },
    /** the check of the cut, with what runs into a clamp first */
    judge(verdict) {
      const hits = ownHits();
      // metal that stays beside a clamp is known, and said below
      if (!hits.length) return verdict && verdict.ok === false && !verdict.asked && /^Leaves \S+ \S+ of metal on$/.test(verdict.text) && own().length && (part.notes || []).some((x) => /\bclamp at X/.test(x)) ? { ...verdict, ok: null, text: `${verdict.text}, where a clamp stands in the way` } : verdict;
      const text = hitWords(hits, ctx.mm());
      return { ...(verdict || {}), ok: false, text: verdict && verdict.ok === false ? `${text}. Besides, it ${verdict.text.charAt(0).toLowerCase()}${verdict.text.slice(1)}` : text, asked: false };
    },
    /** how high the highest one reaches, in the program's Z; null: there are none */
    get top() { const all = [...own(), ...own2()]; return all.length ? Math.max(...all.map((c) => c.z + c.h)) : null; },
    /** changes with the clamps */
    key: () => JSON.stringify([own(), own2()]),
    /** the program's own, at both places */
    all: () => [...own(), ...own2()],
    /** how far tools have to stick out where their holders pass over a clamp: [{tool, out}] */
    far() {
      const list = own(), two = own2(), most = new Map();
      if (!list.length) return [];
      for (const t of [...stickOut(movesWith(two.length ? 1 : 0), everywhere(list), NOSE / 2), ...stickOut(movesWith(2), two, NOSE / 2)]) most.set(t.tool, Math.max(most.get(t.tool) || 0, t.out));
      return [...most].map(([tool, out]) => ({ tool, out }));
    },
  };
}
