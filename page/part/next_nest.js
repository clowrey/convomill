// next_nest.js - different parts out of one plate, on the page: which parts, how many of each, the plate, and a picture of how they lie. A new plate takes the
// card; under a program that is one its numbers can be changed and it is made again. How they are laid: part_nest.js, the program: part_nest_make.js.
import { joined, nestScript, nestBehind, asOne, layOut, boxesOf, drawn, laidOut, eachOf, whereIs, nestWords, namesOf, sidesSaid, RIM, LEAST } from '../../planner/several-parts/part_nest.js';
import { farther } from '../next_doing.js';
import { placePart } from '../../planner/part_geom.js';
import { makeAway } from '../../planner/background/make_away.js';
import { typedLength } from '../../planner/read-program/next_steps.js';
import { materialOf } from '../../planner/part_cam.js';
import { materialPick } from './next_material.js';
import { groupsOf } from '../library/program_list.js';
import { measurable, sizesToCheck } from '../../planner/read-program/part_cuts.js';
import { madeWith, madeList } from '../../planner/tools/tool_levels.js';
import { CLAMP } from '../../planner/holding/part_clamps.js';
import { noteWords } from '../cuts/next_cuts.js';

const stemOf = (name) => String(name || '').replace(/\.[^.]*$/, '');
const bytesOf = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
/** what was changed in the list of cuts of a part's own program, and stays so in a plate: what is left out, tools, speeds, threads. (The way round it is the plate's) */
export const ownCuts = (cam, cuts) => ({ was: ((cuts || {}).cuts || []).filter((c) => c && c.key).map(({ key, kind, title }) => ({ key, kind, title })), over: Object.fromEntries(Object.entries((cam || {}).over || {}).filter(([key]) => !/^(outline|edge|trim|face)/.test(key))), threads: (cam || {}).threads || {} });
/** what a program of the list has behind it, from its file with all that belongs to it (part_pack.py): {name, script, setup, step, units, material, own: ownCuts()} or {wrong} */
export function partIn(pack, name) {
  const stem = stemOf(name), file = (end) => pack.files.find((f) => f.name.toLowerCase() === `${stem}${end}`.toLowerCase()), side = file('.cad.json');
  let raw = {};
  try { raw = side ? JSON.parse(side.text) : {}; } catch { /* as if there was none */ }
  const script = String(raw.part_script || '');
  if (!script.trim()) return { wrong: `${stem} has no part that can be made here` };
  if (nestBehind(script)) return { wrong: `${stem} is a plate with several parts itself` };
  if ((raw.made_from || {}).kind === 'side') return { wrong: `${stem} cuts another side of its part: take the program of its first side` };
  const step = file('.cad.step');
  return { name: stem, script, setup: String(raw.part_setup || ''), step: step && /\bstep\s*\(/.test(script) ? bytesOf(step.data) : null, units: raw.units === 'mm' ? 'mm' : 'inch', material: (raw.part_cam || {}).material || materialOf(raw.material || '') || '', own: ownCuts(raw.part_cam, raw.part_cuts) };
}

/** ctx: {el, keep, part, post, info, say, mm(), program(), idle(), waits(), covered(): something else is on the card, block(), fits(block) -> '' or why not, notesOn(r, made),
 *        read(file) -> [{name, script, setup, step, units, material, count, flat: the drawing whose thickness is asked for} or {wrong}], scriptOf(flat, thickness as typed) -> its Python,
 *        pick(): the person chooses files, show(placed, block): in the view, open(): the card is this one's now, close(): and is not any more, leave(), changed(), made(r), kind(): 'ngc' or 'dp'} */
const FIELDS = ['plateX', 'plateY', 'thick', 'gap', 'edge', 'clamps', 'material', 'out'];
export function createNest(box, ctx) {
  const { el, part } = ctx;
  let d = null;              // what is on the card: {items: [{name, script, setup, step, units, count: as typed, only, flat, own, res, wrong, at: which one it was in the program that is loaded}], units, plateX, plateY, thick, gap, edge, clamps, material, out: 'ngc' or 'dp', name: the program it replaces, was}
  let begun = null;          // a new plate that made way for another program: it goes on from there
  let files = [], busy = '', far = null, errors = [], ask = null, partly = false, no = 0, open = true, key = '', aside = null;
  const k = () => (d.units === 'mm' ? 1 / 25.4 : 1), show = (v) => (v ? String(+(v / k()).toFixed(d.units === 'mm' ? 2 : 4)) : '');
  const now = () => part.cam.nest || null, fields = (q) => JSON.stringify([q.items.map((i) => [i.name, i.count, !!i.only]), q.plateX, q.plateY, q.thick, q.gap, q.edge, q.clamps, q.material, q.out]);
  const changed = () => !!d && (!d.name || fields(d) !== d.was);
  /** a clamp as this shop has them, as typed for a drawing (next_clamps.js): [across, long, high] in the plate's unit */
  const clampSize = () => { const unit = d.units === 'mm' ? 'mm' : 'inch', s = String(ctx.keep.get(`clamp.${unit}`, '') || '').split(',').map(Number); return s.length === 3 && s.every((v) => v > 0) ? s : CLAMP[unit]; };
  const typed = (text) => { const t = String(text ?? '').trim(); if (!t) return 0; const v = typedLength(t); return v > 0 ? v * k() : NaN; };

  // ------------------------------------------------------------------ the parts
  /** each part by itself, as the engine makes it: those made before are there at once */
  async function build(mine) {
    for (const q of d.items) {
      if (q.res && q.madeOf === q.script) continue;
      if (q.flat) { const t = d.thick.trim(); if (!typed(t)) { q.res = null; continue; } q.script = ctx.scriptOf(q.flat, String(+(typed(t) * (q.units === 'mm' ? 25.4 : 1)).toFixed(4))); if (q.res && q.madeOf === q.script) continue; }
      busy = `Reading ${q.name}`;
      render();
      const r = await part.apart(q.script, q.step, () => mine === no).catch((e) => ({ error: e.message }));
      if (mine !== no) return false;
      q.wrong = r.error ? String(r.error).split('\n').at(-1) : '';
      Object.assign(q, { res: r.error ? null : r, madeOf: q.script });
    }
    busy = '';
    return true;
  }
  /** what is typed, as numbers in inches; it says what is no number */
  function asked() {
    const wrong = [], n = Object.fromEntries(['plateX', 'plateY', 'thick', 'gap', 'edge'].map((id) => { const v = typed(d[id]); if (Number.isNaN(v)) wrong.push(id); return [id, v || 0]; }));
    const counts = d.items.map((q, i) => { const t = String(q.count).trim(); if (!/^\d{1,3}$/.test(t)) { wrong.push(`count${i}`); return 0; } return Number(t); });
    if (!n.plateX !== !n.plateY) wrong.push(n.plateX ? 'plateY' : 'plateX');
    return { wrong, nest: { parts: d.items.map((q, i) => ({ count: counts[i], ...(q.only ? { only: true } : {}) })), gap: n.gap, edge: n.edge, plate: n.plateX && n.plateY ? [n.plateX, n.plateY] : null, thick: n.thick, places: [] } };
  }
  /** how they lie, before anything is planned: with the room that the usual cutter takes. null: not known yet */
  function guess() {
    if (!d || !d.items.length || d.items.some((q) => !q.res)) return null;
    const res = d.joined && d.joinedOf === d.items.map((q) => q.madeOf).join('\0') ? d.joined : joined(d.items, d.units), { wrong, nest } = asked();
    Object.assign(d, { joined: res, joinedOf: d.items.map((q) => q.madeOf).join('\0') });
    const one = asOne(res, null), { sizes, lines } = one.laid, names = namesOf(d.items.map((q) => q.name));
    if (wrong.length || !nest.parts.some((p) => p.count) || nest.parts.reduce((s, p) => s + p.count, 0) > 100) return null;
    if (d.name && !changed() && now()) return { nest: now(), names, sizes, lines, sure: true };
    const T = -one.bounds.min[2] * k(), rim = d.clamps ? 0.65 : RIM;
    for (const D of nest.plate ? [0.5, 0.375, 0.25] : [T < 0.2 ? 0.25 : T < 0.3 ? 0.375 : 0.5]) {
      const out = 1.42 * D, l = layOut(sizes.map(([w, h], i) => ({ w, h, count: nest.parts[i].count, out: [out, out, out, out] })), { gap: nest.gap, edge: nest.edge, plate: nest.plate, rim, least: d.clamps ? rim : LEAST, fine: (v) => v, nice: (v) => Math.ceil(v * 20 - 1e-6) / 20 });
      if (!l.missing.length || D === 0.25) return { nest: { ...nest, size: l.size, places: l.places }, names, sizes, lines, whole: l.whole, missing: l.missing.map((q) => `${q.n} ${names[q.i]}`).join(' and '), need: l.need, T };
    }
    return null;
  }
  const picture = (g) => drawn(g.nest, { names: g.names, lines: g.lines, boxes: boxesOf(g.nest, g.sizes) });

  /** something about the parts is another one: made, and drawn as they will lie */
  async function anew() {
    const mine = (no += 1);
    errors = []; ask = null; partly = false;
    render();
    if (!(await build(mine).catch((e) => { if (mine === no) { busy = ''; errors = [e.message]; render(); } return false; }))) return;
    render();
    preview();
  }
  function preview() {
    const g = d && !d.name && !busy && guess();
    if (!g || !g.nest.places.length || !ctx.idle()) return;
    const placed = d.items.map((q) => { const r = joined([q], d.units); return placePart(...(({ nest: [p], verts, tris, edges }) => [{ ...p, verts, tris, edges, setups: [{ ...p.setups[0], origin: 'corner' }] }, { ...p.setups[0], origin: 'corner' }, 'inch'])(r)); }), all = laidOut(g.nest, placed);
    ctx.show(all, { min: [0, 0, all.bounds.min[2]], max: [...g.nest.size, 0] });
  }
  /** parts to put in: programs of the list or drawings */
  function put(list) {
    const names = d.items.map((q) => q.name);
    for (const q of list) {
      if (q.wrong) { errors = [...errors, q.wrong]; continue; }
      let name = q.name;
      for (let n = 2; names.includes(name); n++) name = `${q.name}_${n}`;
      names.push(name);
      if (!d.items.length && !d.name) { d.units = q.units; d.material = q.material || d.material; }
      d.items.push({ ...q, name, count: String(q.count || 1) });
      // a drawing that says how thick it is says it for the plate
      const t = q.flat ? typedLength(String(q.flat.asked.thickness || '')) * (q.units === 'mm' ? 1 / 25.4 : 1) : 0;
      const taken = !!(q.flat && q.flat.asked.taken);           // (nobody has said it: one that is said counts more)
      if (t > 0 && (!d.thick.trim() || (d.taken && !taken))) Object.assign(d, { thick: show(t), taken }); else if (t > 0 && !taken && Math.abs(typed(d.thick) - t) > 0.002) errors = [...errors, `${name} is drawn ${show(t)} thick: here it is made as thick as the plate`];
    }
  }
  async function add(name) {
    const r = await fetch(`/api/catalog/pack?name=${encodeURIComponent(name)}`).then((q) => q.json()).catch((e) => ({ ok: false, message: e.message }));
    if (!d) return;
    const q = r.ok ? partIn(r.file, r.file.first) : { wrong: r.message };
    if (q.wrong) { errors = [q.wrong]; render(); return; }
    put([q]);
    await anew();
  }
  async function catalog() { const r = await fetch('/api/catalog').then((q) => q.json()).catch(() => null); if (r) files = (r.items || []).filter((f) => { const o = f.origin || {}; return !(o.from || ['gcode']).some((q) => q === 'gcode' || q === 'plate') && !o.other_side; }); }

  // ------------------------------------------------------------------ on the page
  const text = (v) => show(v);
  /** soft: the page is drawn anew for some other reason: whoever types in here is left alone */
  function render(soft = false) {
    if (soft && d && !box.hidden && document.activeElement && box.contains(document.activeElement) && /^(input|select)$/i.test(document.activeElement.tagName) && !(d.name && ctx.covered())) { foot(); return; }
    const mine = !!d && (!d.name || (!ctx.covered() && !!now()));
    box.hidden = !mine;
    if (!mine) { box.replaceChildren(); return; }
    const at = document.activeElement && box.contains(document.activeElement) ? document.activeElement.dataset.id : null;
    const unit = d.units === 'mm' ? 'mm' : 'in', all = el(d.name ? 'details' : 'div', 'lie nest');
    if (d.name) { all.open = open; all.ontoggle = () => { open = all.open; }; all.append(el('summary', '', `Parts out of this plate: ${d.items.reduce((n, q) => n + (Number(q.count) || 0), 0)}`)); } else all.append(el('h2', 'what', 'Several parts out of one plate'));
    const field = (id, value, label, hint, set) => {
      const q = el('input');
      Object.assign(q, { value, placeholder: hint, autocomplete: 'off', spellcheck: false, inputMode: /^count/.test(id) ? 'numeric' : 'decimal', disabled: !!busy && !/^Reading/.test(busy) });
      q.dataset.id = id;
      q.setAttribute('aria-label', label);
      q.oninput = () => { set(q.value); q.classList.remove('bad'); errors = []; ask = null; partly = false; foot(); lie(); };
      q.onfocus = () => q.select();
      q.onchange = () => { if (id === 'thick' && d.items.some((i) => i.flat)) anew(); else preview(); };
      q.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); make(); } };
      return q;
    };
    const list = el('div', 'nest-parts what');
    let step = 'what';                  // (at which step of a new part a line is seen: new_part.css)
    d.items.forEach((q, i) => {
      const row = el('div', 'side'), b = q.res && placeOf(q), off = el('button', 'quiet', 'Take out');
      row.append(el('b', '', q.name), el('span', 'dim', q.wrong || (b ? `${b.map((v) => +(v / k()).toFixed(d.units === 'mm' ? 1 : 3)).join(' \u00d7 ')} ${unit}${q.only ? ', only its top side' : ''}` : q.flat ? (d.name ? 'How thick is the plate?' : 'As thick as the plate. That is asked next') : '')), field(`count${i}`, q.count, `How many ${q.name}`, '1', (v) => { q.count = v; }), off);
      off.title = `${q.name} is not cut out of this plate`;
      off.disabled = !!busy && !/^Reading/.test(busy);
      off.onclick = () => { const q = d.items.splice(i, 1)[0], of = d; anew(); if (ctx.undo) ctx.undo(`${q.name} is out of the plate`, () => { if (d !== of) return; d.items.splice(Math.min(i, d.items.length), 0, q); anew(); }); };
      list.append(row);
    });
    all.append(list, other);
    const row = (name, ...x) => { const r = el('div', `two ${step}`); r.append(el('span', 'lbl', name), ...x); all.append(r); }, pair = (a, b) => { const t = el('div', 'fields'); t.append(a, b); return t; };
    const more = el('select'), pick = el('button', '', 'Drawings');
    const option = ([v, t]) => { const o = el('option', '', t); o.value = v; return o; }, g1 = groupsOf(files), byName = (a, b) => a.name.localeCompare(b.name);
    more.append(option(['', files.length ? 'A program from the list' : 'No program with a part']));
    // (somebody's own first, the newest at the top: those are what goes into a plate)
    for (const [label, list1] of [['Yours', g1.mine], ['Examples', [...g1.examples].sort(byName)], ['Others that came with the page', [...g1.more].sort(byName)]]) if (list1.length) { const q = el('optgroup'); q.label = label; q.append(...list1.map((f) => option([f.name, stemOf(f.name)]))); more.append(q); }
    more.setAttribute('aria-label', 'Add a part from the library');
    more.onchange = () => { const v = more.value; more.value = ''; if (v) add(v); };
    pick.title = 'STEP files, or DXF and SVG drawings: the shapes in those are cut as their layers say, else right through';
    pick.onclick = () => ctx.pick();
    row('Add a part', pair(more, pick));
    step = 'held';
    const set = (id) => (v) => { d[id] = v; }, g = d.name && !changed() && now();
    row(`The plate, ${unit}`, pair(field('plateX', d.plateX, 'The plate in X', g ? text(g.size[0]) : 'as small as it goes', set('plateX')), field('plateY', d.plateY, 'The plate in Y', g ? text(g.size[1]) : 'Y', set('plateY'))));
    row(`Its thickness, ${unit}`, field('thick', d.thick, 'How thick the plate is', d.items.some((q) => q.flat) ? '' : 'as the parts', set('thick')));
    row(`Between parts, ${unit}`, field('gap', d.gap, 'At least so much between two parts', 'what the cutter needs', set('gap')));
    row(`To the edge, ${unit}`, field('edge', d.edge, 'At least so much from a part to the edge of the plate', 'worked out', set('edge')));
    const choose = (label, options, value, act) => { const s = el('select'); s.append(...options.map(([v, t]) => { const o = el('option', '', t); o.value = v; return o; })); s.value = value; s.setAttribute('aria-label', label); s.onchange = () => { act(s.value); errors = []; render(); preview(); }; return s; };
    row('Held', choose('How the plate is held', [['', 'With nothing on top of it'], ['1', `Clamps on its rim, ${clampSize().join(' \u00d7 ')} ${unit}`]], d.clamps ? '1' : '', (v) => { d.clamps = !!v; }));
    row('Material', materialPick(el, d.material, (v) => { d.material = v; errors = []; render(); preview(); }));
    step = 'last';
    row('Program', choose('Kind of program', [['ngc', 'G-code, the quickest cuts'], ['dp', 'Conversational events']], d.out, (v) => { d.out = v; }));
    all.append(sketch, under);
    lie();
    foot();
    box.replaceChildren(all);
    const again = at && box.querySelector(`[data-id="${at}"]`);
    if (again) { again.focus(); if (again.setSelectionRange) again.setSelectionRange(again.value.length, again.value.length); }
  }
  /** a part's size as it lies, in inches */
  const placeOf = (q) => { if (!q.size || q.sizeOf !== q.res) { const r = joined([q], d.units), p = { ...r.nest[0], verts: r.verts, tris: [], faces: [], edges: [] }, b = placePart(p, { ...p.setups[0], origin: 'corner' }, 'inch').bounds; Object.assign(q, { sizeOf: q.res, size: [b.max[0], b.max[1], -b.min[2]] }); } return q.size; };
  const sketch = el('div', 'nest-lie'), under = el('div', 'foot'), other = el('div', 'nest-other what');
  /** the parts of another thickness than most of them, as the planner sees it: {rows: [i], text}, or null */
  function oddOnes() {
    const live = d.items.map((q, i) => ({ i, name: q.name, t: q.res && Number(q.count) > 0 ? placeOf(q)[2] : 0 })).filter((q) => q.t > 0), like = (q) => live.filter((o) => Math.abs(o.t - q.t) < 0.002).length;
    if (!live.length) return null;
    const most = [...live].sort((a, b) => like(b) - like(a) || a.i - b.i)[0], odd = live.filter((q) => Math.abs(q.t - most.t) >= 0.002);
    if (!odd.length) return null;
    const unit = d.units === 'mm' ? 'mm' : 'in', them = odd.length > 1 ? 'them' : 'it';
    return { rows: odd.map((q) => q.i), text: `One plate has one thickness. ${odd.map((q) => `${q.name} is ${text(q.t)} ${unit}`).join(', ')}, ${live.length - odd.length > 1 ? 'the others are' : `${most.name} is`} ${text(most.t)}: take ${them} out, or make ${them} from another plate` };
  }
  function lie() {
    // (said at the list of the parts, where one is taken out, and not under the picture)
    const odd = oddOnes(), g = guess();
    other.replaceChildren(...(odd ? [el('p', 'verdict bad', odd.text)] : []));
    if (!g || (!g.nest.places.length && !g.missing)) { sketch.replaceChildren(); return; }
    const pic = el('div', 'flat');
    pic.hidden = !g.nest.places.length;
    // (numbers and the names we made of them only)
    if (!pic.hidden) pic.innerHTML = picture(g);
    if (odd) { sketch.replaceChildren(pic); return; }
    const size = g.nest.size.map(text).join(' \u00d7 '), unit = d.units === 'mm' ? 'mm' : 'in';
    sketch.replaceChildren(pic, el('p', g.missing ? 'verdict bad' : 'dim', g.missing ? `No room for ${g.missing}. All of them need about ${g.need.map(text).join(' \u00d7 ')} ${unit}` : g.sure ? `The plate: ${size} ${unit}` : g.nest.plate ? `About ${g.whole.map((v, a) => text(Math.min(v, g.nest.size[a]))).join(' \u00d7 ')} ${unit} of the plate are used` : `About ${size} ${unit}`));
  }
  function foot() {
    if (!d) return;
    if (!d.name && ctx.foot) ctx.foot();            // (the page's main button says the same)
    if (busy) {
      if (ctx.far) ctx.far();                       // (what it is at, and Stop, stand over all sections: next_doing.js. Said once is enough)
      under.replaceChildren(...(ctx.far ? [] : [el('p', 'verdict wait', busy)]));
      return;
    }
    const rows = errors.slice(0, 5).map((x) => el('p', 'verdict bad', x.replace(/^([^:]+: )?(.*)$/s, (_a, name, rest) => (name || '') + noteWords(rest)))), bar = el('div', 'extras'), n = d.items.reduce((s, q) => s + (Number(q.count) || 0), 0);
    if (ask) {
      const b = el('button', '', ask.length > 1 ? 'Make only their top sides' : 'Make only its top side');
      b.title = 'What is on the other sides stays to be done when they are out of the plate';
      b.onclick = () => { for (const q of ask) d.items[q.i].only = true; make(); };
      bar.append(b);
    } else if (partly) {
      const b = el('button', '', 'Make what can be made');
      b.title = 'What can\'t be made is left out, and said';
      b.onclick = () => { d.partial = true; make(); };
      bar.append(b);
    }
    if (changed() && d.items.length) {
      const b = el('button', d.name ? 'solid' : 'solid mk', d.name ? 'Make it again' : `Make ${n || 'them'}`);
      b.disabled = !able();
      b.onclick = make;
      bar.append(b);
    }
    if (d.name && changed()) { const b = el('button', 'quiet', 'Leave it as it was'); b.onclick = () => { key = ''; load(); }; bar.append(b); }
    if (!d.name) { const b = el('button', 'quiet leave', 'Leave it'); b.onclick = leave; bar.append(b); }
    rows.push(bar);
    under.replaceChildren(...rows);
  }
  /** what a new one is to be called */
  const called = () => (d && String(d.called || '').normalize('NFKD').replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').toUpperCase().slice(0, d.out === 'dp' ? 8 : 20)) || 'PLATE';
  /** can it be made as it is on the card */
  const able = () => !!d && d.items.some((q) => Number(q.count) > 0) && !d.items.some((q) => !q.res && !q.flat);
  /** what was changed in the cuts, by the parts as they stand now: one that was taken out takes its changes with it */
  const cutsNow = (over) => Object.fromEntries(Object.entries(over || {}).flatMap(([id, v]) => { const m = /^(\d+)\|(.*)$/s.exec(id), i = m ? d.items.findIndex((q) => q.at === Number(m[1])) : 0; return !m ? [[id, v]] : i < 0 ? [] : [[`${i}|${m[2]}`, v]]; }));
  function leave() { no += 1; begun = null; const was = d; d = null; busy = ''; errors = []; ask = null; key = ''; render(); if (was && !was.name) ctx.leave(); load(); }

  /** what has to be typed first: {step: of a new part, ids: the fields, text}, or null */
  function lacks() {
    if (!d) return null;
    const { wrong, nest } = asked(), counts = wrong.filter((id) => /^count/.test(id));
    if (counts.length) return { step: 1, ids: wrong, text: counts.length === wrong.length ? 'How many of each? Type numbers' : 'Type numbers, such as 12 or 7 1/2' };
    if (wrong.length) return { step: 2, ids: wrong, text: 'Type numbers, such as 12 or 7 1/2' };
    const odd = oddOnes();
    if (odd) return { step: 1, ids: odd.rows.map((i) => `count${i}`), text: odd.text, said: true };
    return d.items.some((q) => q.flat) && !nest.thick ? { step: 2, ids: ['thick'], text: 'How thick is the plate? The drawings don\'t say it' } : null;
  }
  function tell(l) {
    errors = l.said ? [] : [l.text];
    foot();
    const all = [...box.querySelectorAll('input')];
    for (const f of all) f.classList.toggle('bad', l.ids.includes(f.dataset.id));
    const first = all.find((f) => l.ids.includes(f.dataset.id));
    if (first) first.focus();
  }

  // ------------------------------------------------------------------ making it
  /** choices: what was changed in the list of its cuts, {cam}, or null (next_cuts.js) */
  async function make(choices = null, tries = 0) {
    if (choices instanceof Object && choices.type) choices = null;            // (a click)
    if (busy || !d) return null;
    const mine = (no += 1), here = () => mine === no, stop = (...why) => { busy = ''; far = null; errors = why; render(); return { ok: false, errors: why }; };
    if (!ctx.idle()) return stop('A program is running: do this when it has ended');
    if (ctx.waits()) return null;
    const { wrong, nest } = asked();
    if (wrong.length) { tell(lacks()); return { ok: false, errors }; }
    if (d.items.some((q) => Array.isArray(q.step))) return stop('The drawings of this plate are not read yet: try again in a moment');
    if (lacks()) { const l = lacks(); if (l.said) { busy = ''; tell(l); return { ok: false, errors: [l.text] }; } return stop(l.text); }
    errors = []; ask = null; partly = false;
    try {
      if (!(await build(mine))) return null;
      const bad = d.items.filter((q) => !q.res);
      if (bad.length) return stop(...bad.map((q) => `${q.name}: ${q.wrong || 'it can\'t be made'}`));
      busy = 'Making the program';
      render();
      await part.load();
      const { script, step } = nestScript(d.items, d.units), res = joined(d.items, d.units), again = !!d.name, own = again ? part.cam : {}, size = clampSize().map((v) => v * k());
      const cam = { out: d.out, material: d.material, over: again ? own.over : {}, ...(again ? { finish: own.finish, partial: own.partial } : {}), threads: Object.assign({}, ...d.items.map((q) => (q.own || {}).threads), own.threads), ...(d.partial ? { partial: true } : {}), ...(choices ? choices.cam : {}), job: (again && ctx.job && ctx.job()) || undefined }, shop = await part.shop(cam.job);
      cam.over = cutsNow(cam.over);
      const made = await makeAway(res, { ...cam, nest, own: d.items.map((q) => (q.at === undefined && q.own ? q.own : null)), ...shop, name: d.name || 'PLATE', ...(d.clamps ? { clamps: { size, at: again && now() && now().clamps ? now().clamps.map((c) => [c.x, c.y]) : null } } : {}),
        ...(Object.values(cam.over).some((q) => q.skip) ? { partial: true } : {}) }, (share, words, _more, count) => { if (here()) { far = farther(far, share, words, count); foot(); } }, here);
      if (!made || !here()) return null;
      if (!made.ok) { const r = stop(...made.errors); ask = made.sides || null; partly = !ask && !made.need && !cam.partial && made.errors.every((x) => namesOf(d.items.map((q) => q.name)).some((n) => x.startsWith(`${n}: `))); foot(); return r; }
      const big = ctx.fits(made.block);
      if (big) return stop(big.replace(/ If its inches.*$/, ''));
      busy = 'Loading the program';
      far = null;
      foot();
      const u = d.units === 'mm' ? 25.4 : 1, data = step ? await new Promise((ok, no1) => { const f = new FileReader(); f.onload = () => ok(f.result.slice(f.result.indexOf(',') + 1)); f.onerror = () => no1(f.error); f.readAsDataURL(new Blob([step])); }) : null;
      const send = (name, overwrite, sure = false) => ctx.post('/api/part', { title: part.title, script, setup: 'top', cam: { ...cam, over: made.over || cam.over, name, nest: made.nest }, ...(data ? { step: { name: 'plate.step', data } } : {}), notes: ctx.notesOn(res, made), cuts: madeList(made),
        make: { ...madeWith(made, shop.tools, shop.library), switch: true, ...(again ? { sizes: true } : {}), name, kind: made.kind, text: made.program, units: d.units, material: d.material, stock: { min: made.block.min.map((v) => v * u), max: made.block.max.map((v) => v * u) }, overwrite, ask_edited: true, replace_edited: sure } });
      let r = null;
      if (d.name) {
        r = await send(d.name, true);
        if (r.edited) { const over = await ctx.mayReplace(d.name); if (!here()) return null; if (over === null) return stop(`${d.name} was changed by hand, and stays as it is`); r = over ? await send(d.name, true, true) : null; }
        else if (/already uses this name/.test(r.message || '')) r = null;
      }
      for (let i = 1; i < 100 && (!r || r.exists || /already uses this name/.test(r.message || '')); i++) r = await send(`${called()}${i > 1 ? `_${i}` : ''}`, false);
      if (r.retake && tries < 3) { busy = ''; return await make(choices, tries + 1); }          // (a number that one of its tools was to get is another one's by now)
      if (!r.ok) return stop(r.message || 'The program was not kept');
      // from here on it is the loaded program's
      no += 1; busy = ''; d = null; key = ''; begun = null;
      open = false;                 // (what came of it is first now)
      box.hidden = true;
      ctx.close();
      ctx.made(r);
      load();
      return r;
    } catch (e) { return here() ? stop(e.message) : null; }
  }

  /** the loaded program has arrived: is it a plate? */
  async function load() {
    const p = ctx.program();
    await part.known().catch(() => {});
    if (p !== ctx.program()) return;
    // somebody opened another program while a new plate was put together: that one it is now
    if (d && !d.name) { if (busy || !p || p.title === d.from) return; no += 1; begun = d; d = null; errors = []; ctx.close(); }
    const c = now(), got = c && p && p.title && part.title === p.title ? nestBehind(part.script) : null, at = got ? JSON.stringify([p.title, part.script, c, part.cam.over]) : '';          // (not the program's version: that is a new one after a change in the tool table, too, and what is typed here would be gone)
    if (at === key && (d || !at)) { render(); return; }
    key = at;
    no += 1; busy = ''; errors = []; ask = null;
    if (!got || c.parts.length !== got.items.length) { d = null; render(); return; }
    d = { items: got.items.map((q, i) => ({ ...q, units: got.units, at: i, count: String(c.parts[i].count), only: !!c.parts[i].only })), units: got.units, clamps: !!c.clamps, material: part.cam.material, out: part.cam.out, name: stemOf(p.file || p.title), thick: '', gap: '', edge: '', plateX: '', plateY: '' };
    Object.assign(d, { thick: text(c.thick), gap: text(c.gap), edge: text(c.edge), ...(c.plate ? { plateX: text(c.plate[0]), plateY: text(c.plate[1]) } : {}) });
    d.was = fields(d);
    if (part.made && part.made.laid && part.made.laid.names.length === d.items.length) split(part.made.laid.of);
    render();
    const mine = no;
    if (d.items.some((q) => Array.isArray(q.step))) { const r = await fetch('/api/part/step'), all = new Uint8Array(r.ok ? await r.arrayBuffer() : 0); if (mine !== no || !d) return; for (const q of d.items) if (Array.isArray(q.step) && q.step[1] <= all.length) q.step = all.slice(...q.step); }
    if (!files.length) { await catalog(); if (mine === no && d) render(); }
  }
  /** the parts are there already, as the engine made all of them for the view */
  function split(of) {
    d.items.forEach((q, i) => { const { at, name, ...rest } = of.nest[i]; if (!q.res) Object.assign(q, { res: { ...rest, verts: of.verts.slice(...at.verts), tris: of.tris.slice(...at.tris), edges: of.edges.slice(...at.edges) }, madeOf: q.script }); });
  }

  return {
    load, render, add,
    /** the part behind the loaded program is made now */
    ready() { if (d && d.name && part.made && part.made.laid && part.made.laid.nest === now() && d.items.some((q) => !q.res)) { split(part.made.laid.of); render(); } },
    /** a new plate is on the card */
    get open() { return !!d && !d.name; },
    /** its parts are there: what is asked next can be said */
    get filled() { return able(); },
    get lacks() { return d && !d.name ? lacks() : null; },
    tell,
    get called() { return (d && d.called) || ''; },
    set called(v) { if (d && !d.name) d.called = v; },
    /** one that was begun and left: how many parts are in it; 0: there is none */
    get waits() { return begun ? begun.items.length : 0; },
    /** what is typed for the plate that is open and not made yet, for next_waiting.js. (Parts that were put in or taken out are not kept, their numbers and the plate's fields are) */
    waiting: { get: () => (d && d.name && changed() ? { counts: d.items.map((q) => [q.name, q.count, !!q.only]), ...Object.fromEntries(FIELDS.map((f) => [f, d[f]])) } : null), put(v) {
      if (!d || !d.name) return !v;
      if (!v) { key = ''; load(); return true; }
      for (const [name, count, only] of v.counts || []) { const q = d.items.find((o) => o.name === name); if (q) Object.assign(q, { count, only }); }
      for (const f of FIELDS) if (f in v) d[f] = v[f];
      render();
      return true;
    } },
    /** a new one in words, before it is made */
    get says() {
      if (!d || d.name) return [];
      const g = guess(), unit = d.units === 'mm' ? 'mm' : 'in', some = d.items.filter((q) => Number(q.count) > 0).map((q) => `${q.count} ${q.name}`);
      return [some.join(', '), `Out of ${g ? `a plate of about ${[...g.nest.size, g.nest.thick || g.T].filter(Boolean).map(text).join(' \u00d7 ')} ${unit}` : 'one plate'}, ${d.material}. ${d.clamps ? 'Held by clamps on its rim' : 'Held with nothing on top of it'}`];
    },
    get on() { return !!now(); },
    /** what the plate that is loaded cuts: [{name, count}], or null */
    get inside() { return d && d.name && now() ? d.items.map((q, i) => ({ name: q.name, count: now().parts[i].count })).filter((q) => q.count) : null; },
    get busy() { return !!busy; },
    /** what is being made: {job, title, words, buttons}, or null */
    get working() { return busy ? { job: 'nest', title: busy, words: far ? far.words : '', far, buttons: [['Stop', '', () => { no += 1; busy = ''; far = null; if (aside) { aside = null; } render(); if (ctx.far) ctx.far(); }]] } : null; },
    /** the main button of the page, while a new plate is on the card */
    get main() { const n = d ? d.items.reduce((s, q) => s + (Number(q.count) || 0), 0) : 0; return { kind: 'tap', text: busy ? 'One moment' : `Make ${n || 'them'}`, act: () => make(), off: !!busy || !able() }; },
    /** begins one: list as put() takes it, or a promise of that; with nothing it is empty. go: these go into the one that was begun before, if there is one */
    async start(list = [], go = false) {
      const was = go ? (d && !d.name ? d : begun) : null;
      begun = null;
      d = was ? Object.assign(was, { from: (ctx.program() || {}).title }) : { items: [], units: ctx.mm() ? 'mm' : 'inch', plateX: '', plateY: '', thick: '', gap: '', edge: '', clamps: false, material: 'aluminum', out: ctx.kind(), name: '', from: (ctx.program() || {}).title };
      const mine = (no += 1);
      [errors, ask, busy, far, key] = [[], null, '', null, ''];
      ctx.open();
      render();
      catalog().then(() => { if (d && !d.name) render(); });
      if (!Array.isArray(list)) { busy = 'Reading the parts'; foot(); list = await list.catch((e) => [{ wrong: e.message }]); if (mine !== no) return; busy = ''; }
      put(list);
      const said = errors;
      await anew();
      if (d && said.length) { errors = [...said, ...errors]; foot(); }
    },
    /** drawings for the plate that is here: files of the person's own */
    async files(list) {
      if (!d) return;
      const mine = (no += 1), said = [];
      busy = 'Reading the drawings';
      foot();
      errors = [];
      for (const f of list) { const r = await ctx.read(f).catch((e) => [{ wrong: e.message }]); if (mine !== no) return; said.push(...r.filter((q) => q.wrong).map((q) => q.wrong)); put(r.filter((q) => !q.wrong)); }
      busy = '';
      said.push(...errors);
      await anew();
      if (d && said.length) { errors = said; foot(); }
    },
    leave,
    /** something else is on the card now */
    away() { no += 1; if (d && !d.name && d.items.length) begun = d; d = null; busy = ''; errors = []; key = ''; box.hidden = true; },
    /** the program made again with what was changed in its list of cuts, with these cutters kept, or more: {out, partial}; for next_sizes.js */
    again: (choices, tools, more = {}) => (d && d.name ? make({ cam: { ...(choices ? choices.cam : {}), ...more, ...(tools ? { over: Object.fromEntries([...Object.entries((choices ? choices.cam.over : part.cam.over) || {}), ...Object.entries(tools).map(([id, tool]) => [id, { ...part.cam.over[id], tool }])]) } : {}) } }) : { ok: false, errors: ['The plate is not read yet: try again in a moment'] }),
    /** what can be measured of the parts, and is to be: each part's own sizes, not those of all of them together. As measurable() and sizesToCheck() for one part */
    measurable() {
      const laid = (part.made || {}).laid;
      return laid ? eachOf(part.cuts, laid).flatMap(({ i, name, box: b, list }) => measurable(list, b).map((q) => ({ ...q, what: `${name}: ${q.what.toLowerCase().replace(/, (?:in )?[xy]$/, '')}`, keys: q.keys.map((id) => `${i}|${id}`) }))) : [];
    },
    toCheck(show1) {
      const laid = (part.made || {}).laid;
      return laid ? eachOf(part.cuts, laid).flatMap(({ name, box: b, list }) => sizesToCheck(list, b, show1).map((q) => ({ ...q, what: `${name}: ${q.what.toLowerCase().replace(/, [xyz]$/, '')}` }))) : [];
    },
    /** how much of the ways round them the tabs of all of them leave, as the check measures it: {share: of their length, long: inches of it as high as the part, in a thin plate}.
     *  dia(tool): a cutter's diameter. More than that, and one of them is not cut free */
    holds(dia) {
      const laid = part.made && part.made.laid, c = now(), list = (part.cuts || {}).cuts || [];
      let [all, tabs] = [1e-9, 0];
      if (laid && c) c.parts.forEach(({ count }, i) => { const q = list.find((o) => o.key === `${i}|outline` && !o.skip), n = q ? Number((/^(\d+) tabs /.exec((q.notes || []).find((x) => /^\d+ tabs /.test(x)) || '') || [])[1] || 0) : 0; all += 2 * count * (laid.sizes[i][0] + laid.sizes[i][1]); tabs += n ? count * n * (0.25 + (dia(q.tool) || 0.5)) : 0; });
      return { share: Math.max(0.12, Math.min(0.7, 0.9 * tabs / all)), long: Math.max(0.75, laid && laid.placed.bounds.min[2] > -0.08 ? 1.3 * tabs : 0) };
    },
    /** the check of the cut, said for all of them: r: what it found */
    judge(v0, r) {
      const laid = part.made && part.made.laid;
      if (!laid || !v0 || !now()) return v0;
      // (it looks from above: what is left to do on another side is said)
      const more = now().parts.flatMap((p, i) => (p.count && p.undone ? [`${laid.names[i]} still needs its ${sidesSaid(p.undone)}`] : [])), v = v0.ok === false || !more.length ? v0 : { ...v0, ok: null, text: `${v0.text.replace(/^The cut matches/, 'From above the cut matches')}. ${more.join('. ')}` };
      const at = r && (r.gouge ? r.gougeAt : r.leftAt), n = laid.boxes.length, bad = v.show && !/^From above the cut matches/.test(v.text) && at;
      return { ...v, text: v.text.replace(/^The cut matches the part/, n > 1 ? `All ${n} match their parts` : 'It matches its part').replace(/the cut matches the part/, n > 1 ? `all ${n} match their parts` : 'it matches its part').replace(/ of its outline is not cut free/, n > 1 ? ' of their outlines is not cut free' : '$&') + (bad ? `. Look at ${whereIs(laid.boxes, laid.names, at)}` : '') };
    },
    /** for the setup sheet: what is in the plate, and its picture */
    get sheet() { const laid = part.made && part.made.laid, c = now(); return laid && c ? { many: nestWords(c, laid.names), lie: drawn(c, laid) } : null; },
  };
}
