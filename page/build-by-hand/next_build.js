// next_build.js - "Build" on the new page: a part put together from a few numbers, without a drawing, Python or an assistant.
// The list at the left with its fields, going back, and what is kept in the browser. What is asked and what becomes of it: build_design.js. The big window, where the part is
// seen and worked on by hand: next_build_big.js. How the card is shown and the part is made: page.js.
import { heldIn, tightIn } from '../../planner/tight-sizes/tight_text.js';
import { turnBeside } from '../part/both_units.js';
import { asks, buildScript, copyShape, countFrom, freePlace, inUnits, isBuilt, layOut, look, newForm, newShape, perInch, readScript, screwSizes, shown, takenApart, textSizes, typed, whole } from './build_design.js';
import { answered, isMade, newMade } from './shapes.js';
import { answeredOwn, broughtBy, isOwn, partOfBlock } from './own_blocks.js';
import { canKeep, mirrored, ownFields } from './next_own.js';
import { askedOf, readOf } from '../photo/photo_notes.js';
import { thickFollows } from '../photo/photo_shapes.js';
import { createPast, firstField, linesIn, sizeWords, toolFor } from './build_hands.js';
import { SIGNS } from './build_picture.js';
import { flatSides, piecesLeft, sideName, sideOf } from './build_sides.js';
import { bigOf } from './next_build_big.js';
export { sendAlong } from '../photo/next_photo.js';
import { OWN, keepUsed } from './build_text.js';
import { openFont } from '../../planner/letters/sign_text.js';
import { dressed, roundIn, undressed } from '../../planner/read-files/step_design.js';

const EDGES = { inch: '0.01', mm: '0.2' };         // sharp edges are broken from the start: nobody wants to cut a finger on a new part
/** what page.js keeps of a part that is put together here, as of a drawing: {form, units, file: what it is called, asks: not made yet, ...} */
export const newBuild = (units) => { const form = newForm(units); return { form, units: form.units, file: 'Plate', name: '', own: true, up: '+Z', turn: 0, by: '1', size: ['', '', ''], way: 'part', grip: 0, material: 'aluminum', broken: EDGES[form.units], holes: [], text: '', raw: null, busy: '', errors: [], asks: true, picked: -1 }; };
/** something was typed or added: it is worth keeping */
export const isBegun = (d) => d.form.shapes.length > 0 || !!d.asked || JSON.stringify(plainOf(d.form)) !== JSON.stringify(newForm(d.form.units));
/** a form without the side that is just looked at: that is no part of the part */
const plainOf = ({ on, ...form }) => form;
/** the same of a program made here before, by its script; null when it is another one, or somebody has changed that in other ways than
 *  the fields do */
export function buildBehind(script) {
  if (!isBuilt(script)) return null;
  const { script: bare, ...more } = undressed(script), form = readScript(bare);
  return form && { ...newBuild(form.units), form, ...more, asks: false };
}
export function pythonOf(d, origin) {
  // what was said of plain holes of a size (threads, a reamer) under How it is cut goes along as long as there are such holes
  const r = look(d.form), there = (size) => (r.flat || r).all.some((q) => q.ok && q.kind === 'hole' && !['thread', 'ream'].includes(q.s.type) && Math.abs(q.d - Number(size)) < 6e-4 * perInch(d.form));
  return dressed(buildScript(d.form, r, origin), { ...d, holes: d.holes.filter(([size]) => there(size)) });
}
/** a script of ours in which some numbers were changed, written anew, as holes may lie in another pocket now: {script, wrong: [why it can't
 *  be made]}; null: it is not ours to write */
export function writtenAnew(script) {
  const d = buildBehind(script), at = /\nsetup\("top", origin=(?:"(\w+)"|\(([^)\n]*)\))\)/.exec(script);
  if (!d || !at) return null;
  const all = look(d.form), wrong = all.wrong.filter((q) => !q.warn).map((q) => withName(all, q));
  // (the clamps' lines go along: whether they still are in the right place is seen when it is planned)
  return { script: wrong.length ? script : pythonOf(d, at[1] || at[2].split(',').map(Number)) + (script.match(/^clamp\(at=[^\n]*\n/gm) || []).join(''), wrong, notes: warnings(d) };
}
/** the size of the plate [x, y, z]; null: it can't be told yet */
export const plateSize = (d) => { const { plate } = look(d.form); return plate && [...plate.block]; };
/** what is cut out of it, as lines in its block (linesIn()), for the view as long as the part itself is not built */
export const linesInBlock = (d) => linesIn(look(d.form));
/** the first thing that has to be put right before it can be made: {i: which shape, -1 the plate, key: which field, text}, or null */
export function stopping(d) {
  const all = look(d.form), { wrong, plate } = all, first = wrong.filter((q) => !q.warn).sort((a, b) => a.i - b.i)[0];
  if (first) return first;
  const loose = inPieces(d.form, all);
  if (loose) return loose;
  if (d.asked) return { i: -1, key: '', text: 'Say how big the photo is first, and press Use it. Or take it out' };
  return !d.form.shapes.length && (d.way || 'part') === 'part' && !d.grip && !plate.round && !plate.r ? { i: -1, key: '', text: 'There is nothing to cut yet: add holes or a pocket, or choose a bigger block' } : null;
}
/** cuts from several sides can part it, though none of them does so by itself: null, or what is said of it. (It takes a moment: once for each form) */
let lastPieces = { key: '', said: null };
function inPieces(form, r) {
  const key = r.all.some((q) => q.on !== 'top') ? JSON.stringify(plainOf(form)) : '';
  if (!key) return null;
  if (lastPieces.key !== key) { const cuts = r.cuts().filter((c) => c.it.i >= 0 || c.it.kind === 'round'), last = r.all.filter((q) => q.kind !== 'hole' && q.kind !== 'text').at(-1); lastPieces = { key, said: last && piecesLeft(r.plate, cuts) > 1 ? { i: last.i, key: '', text: 'With all that is cut from its sides the part falls into pieces: make something less deep, or smaller' } : null }; }
  return lastPieces.said;
}
/** what is worth knowing about it all the same */
/** what is said of one shape, with its name: where the list of shapes is not in sight */
const withName = (all, q) => (q.i < 0 ? q.text : `${all.shapes[q.i].title}: ${q.text.charAt(0).toLowerCase()}${q.text.slice(1)}`);
export const warnings = (d) => { const all = look(d.form); return all.wrong.filter((q) => q.warn).map((q) => withName(all, q)); };

// ------------------------------------------------------------------ kept in the browser until it is made
const KEPT = ['form', 'file', 'name', 'own', 'size', 'way', 'grip', 'material', 'broken', 'holes', 'text', 'script', 'picked', 'clamps', 'tight', 'asked', 'round'];
const isRound = (q) => !!q && ['corner', 'center'].includes(q.origin) && ['inch', 'mm'].includes(q.units) && ['', 'typed', 'free'].includes(q.plate) && !!q.block && [q.part, q.block.min, q.block.max].every((l) => Array.isArray(l) && l.length === 3 && l.every(Number.isFinite)) && Array.isArray(q.size) && q.size.length === 3 && q.size.every((v) => typeof v === 'string');
/** the part that is not finished yet, in the browser's store: save(d, open: it is on the card), load() -> {d, open} or null, drop() */
export function createDraft(keep) {
  return {
    save(d, open = true) { keep.set('build', JSON.stringify({ open, ...Object.fromEntries(KEPT.map((q) => [q, d[q]])) })); },
    drop() { keep.set('build', ''); },
    load() {
      try {
        const o = JSON.parse(keep.get('build', '') || 'null'), form = o && whole(o.form), text = (v) => (typeof v === 'string' ? v.slice(0, 80) : '');
        if (!form) return null;
        const d = { ...newBuild(form.units), form, file: text(o.file) || 'Plate', name: text(o.name), own: o.own !== false, way: ['part', 'saw', 'bar', 'own'].includes(o.way) ? o.way : 'part', grip: Number(o.grip) > 0 ? Number(o.grip) : 0, material: text(o.material) || 'aluminum', broken: text(o.broken), text: o.text && typeof o.text === 'object' ? { ...o.text, text: text(o.text.text) } : text(o.text),
          script: typeof o.script === 'string' ? o.script : '', picked: Number.isInteger(o.picked) ? o.picked : -1 };
        if (Array.isArray(o.size) && o.size.length === 3) d.size = o.size.map(text);
        if (Array.isArray(o.holes) && o.holes.every((q) => Array.isArray(q) && q.length === 2 && q.every((v) => typeof v === 'string'))) d.holes = o.holes;
        if (Array.isArray(o.tight)) d.tight = o.tight.filter((q) => typeof q === 'string' && /^(hold_size|tolerance)\([^\n]{1,120}\)$/.test(q)).slice(0, 60);
        if (o.clamps && Array.isArray(o.clamps.size) && o.clamps.size.length === 3 && o.clamps.size.every((v) => v > 0 && v < 1000)) d.clamps = { size: o.clamps.size, list: null, moved: false, units: form.units, ...(o.clamps.second ? { second: { list: null, moved: false } } : {}) };
        if (isRound(o.round)) d.round = o.round;
        const asked = askedOf(o.asked);
        if (asked) d.asked = asked;
        return { d, open: !!o.open };
      } catch { return null; }
    },
  };
}
/** the other unit, for all of it */
function setUnits(d, units) {
  const was = d.units, k = units === 'mm' ? 25.4 : 1 / 25.4;
  if (units === was) return;
  // (a new one, with nothing on it: the edges that are usual in that unit)
  const fresh = !isBegun(d) && d.broken === EDGES[was];
  Object.assign(d.form, inUnits(d.form, units, d.turned ||= new Map()));
  // (a block that lies round the part is the same one in the other unit, so it still does)
  const stays = d.round && String(d.size) === String(d.round.size), round = d.round && roundIn(d.round, units);
  turnBeside(d, was, units);
  if (stays) d.size = [...round.size];
  Object.assign(d, { units, ...(round ? { round } : {}), raw: null, holes: [], tight: (d.tight || []).map((q) => tightIn(q, k)) }, fresh ? { broken: EDGES[units] } : {});
}

// ------------------------------------------------------------------ the card
/** what of a part can be undone: its form and its name; and what goes along when its unit is another one */
const stateOf = (d) => ({ form: plainOf(d.form), file: d.file, ...(d.tight && d.tight.length ? { tight: d.tight } : {}), unit: Object.fromEntries(['size', 'grip', 'broken', 'holes', 'round'].map((q) => [q, d[q]])) });
let lastPast = null;                       // the steps of the part that was here last: it may come back, as after Back
/** The plate and the shapes as a list, the picked one open with its numbers: one element. win: the big window (bigOf() in next_build_big.js), where the part is seen
 *  and worked on. go(): Enter was pressed in its name; changed(what): something is another now, 'plate' when it is the plate's size or the unit, 'photo' when only the photo behind it. It has show(stop), which
 *  opens the field that a stopping() is about */
export function buildBox(el, d, { go, changed, win }) {
  const { form } = d, box = el('div', 'shapes build'), plate = el('div', 'bd-row'), plateIn = el('div', 'bd-plate'), rows = el('div', 'bd-rows'), big = bigOf(el, win);
  // (one that is open in the list is seen, as after the page was loaded again)
  if (form.shapes[d.picked] && sideOf(form) !== sideOf(form.shapes[d.picked])) form.on = sideOf(form.shapes[d.picked]);
  const inner = { i: -1, j: -1 };          // which shape of an open block is open
  let r = seen1(), lastSize = sizeOf(), said = new Map();        // said: 'which shape.field' -> where its fault is written
  const past = d.past || (lastPast && lastPast.is(stateOf(d)) ? lastPast : createPast(stateOf(d)));
  d.past = lastPast = past;
  past.note(stateOf(d));                   // (Start over is something that can be undone, too)
  function sizeOf() { return JSON.stringify([form.units, r && r.plate && r.plate.block]); }
  const button = (text, act, cls = '', title = '') => { const b = el('button', cls, text); b.type = 'button'; b.onclick = act; if (title) { b.title = title; b.setAttribute('aria-label', title); } return b; };
  /** two or three choices side by side */
  const seg = (list, now, act, label) => { const s = el('div', 'seg'); s.setAttribute('role', 'group'); s.setAttribute('aria-label', label); s.append(...list.map(([v, text]) => { const b = button(text, () => { if (v !== now) act(v); }, v === now ? 'on' : ''); b.setAttribute('aria-pressed', String(v === now)); return b; })); return s; };
  /** (that somebody typed how thick the plate is, and not the photo: thickFollows()) */
  const saidThick = (of, key, text) => { if (of === form.plate && key === 't') of.typed = text.trim(); };
  const targetOf = (i) => (i < 0 ? form.plate : form.shapes[i]);

  /** what is typed has changed: the faults, the titles and the picture follow, the fields stay as they are */
  function follow() {
    r = seen1();
    for (const [key, e] of said) if (e.text) { const [i, field] = key.split(/\.(.*)/), mine = r.wrong.filter((q) => q.i === Number(i) && (q.key === field || (field === '' && !said.has(`${i}.${q.key}`)))), w = mine.find((q) => !q.warn) || mine[0]; e.text.textContent = w ? w.text : ''; e.text.className = `bd-oops${w && w.warn ? ' warn' : ''}`; e.text.hidden = !w; if (e.input) e.input.classList.toggle('bad', !!w && !w.warn); }
    for (let i = -1; i < r.shapes.length; i += 1) {
      const e = said.get(`${i}`), w = r.wrong.find((q) => q.i === i && !q.warn) || r.wrong.find((q) => q.i === i), open = i === d.picked, u = form.units === 'mm' ? 'mm' : 'in';
      if (!e) continue;
      e.title.textContent = i < 0 ? 'Plate' : r.shapes[i].title;
      e.says.textContent = w && !open ? w.text : i >= 0 ? r.shapes[i].says : r.plate ? `${r.plate.round ? sizeWords(r, -1) : `${shown(r.plate.block[0], form)} \u00d7 ${shown(r.plate.block[1], form)}`} \u00d7 ${shown(r.plate.block[2], form)} ${u}` : '';
      e.says.className = w && !open ? `bd-oops${w.warn ? ' warn' : ''}` : '';
    }
    tellNotes();
    for (const e of said.values()) if (e.own) e.own.tell();
    big.draw();
  }
  /** something was done: it is kept, and can be undone. tag: as in note() of createPast() */
  function done(tag = '') {
    keepUsed(form);
    thickFollows(form);
    d.raw = null;
    past.note(stateOf(d), tag);
    follow();
    const size = sizeOf(), other = size !== lastSize;
    lastSize = size;
    changed(other ? 'plate' : '');
  }

  /** a choice with a word on each of its answers: buttons under each other */
  function cards(q, of, i, at = '') {
    const c = el('div', 'bd-cards'), text = el('em', 'bd-oops'), all1 = q.list.map(([v, words, more]) => { const b = button('', () => { if (of[q.key] === v) return; of[q.key] = v; drawRows(); done(); focus(i, at + q.key); }, v === of[q.key] ? 'on' : ''); b.append(el('b', '', words), el('em', '', more)); b.setAttribute('aria-pressed', String(v === of[q.key])); return b; }), now = all1.find((b) => b.classList.contains('on')) || all1[0];
    c.setAttribute('role', 'group');
    c.setAttribute('aria-label', q.label);
    now.dataset.key = `${i}.${at}${q.key}`;
    c.append(el('span', '', q.label), ...all1, text);
    said.set(`${i}.${at}${q.key}`, { text, input: now });
    return c;
  }
  /** the form as look() has it, and what only shows with the limits that are kept beside it: something of the same size with other ones, since all of one size are cut alike */
  function seen1() {
    const got = look(form), near = form.units === 'mm' ? 0.0152 : 6e-4, kept = (d.tight || []).map(heldIn).filter(Boolean), other = (a, b) => a.what === b.what && Math.abs(a.size - b.size) < near && Math.abs(2 * a.size + a.lo + a.hi - 2 * b.size - b.lo - b.hi) > near / 30;
    for (const it of got.all) {
      const mine = it.made ? it.made.holds.map(([what, q, , [lo, hi]]) => ({ what, size: q.v, lo, hi })) : it.ok && it.v && it.v.dia > 0 ? kept.filter((q) => Math.abs(q.size - it.v.dia) < near) : [];
      if (mine.some((a) => kept.some((b) => other(a, b)))) got.wrong.push({ i: it.i, key: '', warn: true, text: 'Something of this size was taken apart and has other limits. All of one size are cut alike: they get the limits of one of them. Leave both ready-made: then each gets its own' });
    }
    return got;
  }
  /** a plain hole or pocket that was taken out of a ready-made shape: its limits are kept beside the form (d.tight), so they are said here. '' when it has none */
  function limitsOf(it) {
    if (!it.v || !(it.v.dia > 0)) return '';
    const mm = form.units === 'mm', q = (d.tight || []).map(heldIn).filter((h) => h && /^(hole|pocket)$/.test(h.what) && Math.abs(h.size - it.v.dia) < (mm ? 0.0025 : 1e-4)).at(-1), t = (v) => String(+v.toFixed(mm ? 3 : 4));
    return q && (it.kind === 'pocket' || it.kind === 'ring' || (it.kind === 'hole' && it.s.type === 'drill')) ? `Must be right: ${t(q.size + q.lo)} to ${t(q.size + q.hi)} ${mm ? 'mm' : 'in'}. Type another size and that is gone` : '';
  }
  /** what comes out of a ready-made shape, in words */
  function notes(i) { const p = el('div', 'bd-notes'); said.set(`${i}~notes`, { notes: p }); return p; }
  function tellNotes() { for (const [key, e] of said) if (e.notes) { const it = r.all[Number(key.split('~')[0])], own = it && !it.made ? limitsOf(it) : null; if (own) { e.notes.replaceChildren(el('p', '', own)); continue; } const list = it && it.made ? it.made.notes.map((q) => el('p', '', q)) : []; if (it && isMade(it.s) && it.s.row.ask) list.unshift(el('p', 'amber', it.s.row.ask)); e.notes.replaceChildren(...list); } }
  /** one thing that is asked, as a cell of the grid; of: the shape, or the plate, whose it is. sub: it is one of the shapes of block i: {j: which, at: how its fields begin, form: with only those} */
  function cell(q, of, i, sub = null) {
    const at = sub ? sub.at : '', whose = sub ? sub.form : form, n = sub ? sub.j : i;
    if (q.cards) return cards(q, of, i, at);
    const long = q.kind === 'pick' && q.list.some(([, words]) => words.length > 11), c = el('label', `bd-f${q.kind === 'words' ? ' long wide' : long ? ' long' : ''}`), input = el(q.kind === 'pick' ? 'select' : q.kind === 'words' ? 'textarea' : 'input'), text = el('em', 'bd-oops');
    if (q.kind === 'pick') {
      input.append(...q.list.map(([v, words]) => { const o = el('option', '', words); o.value = v; return o; }));
      input.value = of[q.key];
      // (another choice asks other things)
      input.onchange = () => { if (input.value === OWN) { input.value = of[q.key]; ownFont(i, of); return; } const was = of[q.key]; of[q.key] = input.value; if (q.key === 'cut') Object.assign(of, textSizes(whose, n, was)); if (q.key === 'screw') Object.assign(of, screwSizes(input.value, whose)); if (q.key === 'lay' && !sub) Object.assign(of, layOut(form, i)); if (isMade(of)) Object.assign(of, answered(whose, of, q.key)); spaced(i, of, { [q.key]: was }); drawRows(); done(); focus(i, at + q.key); };
    } else {
      Object.assign(input, { value: of[q.key] ?? '', inputMode: q.kind === 'words' ? 'text' : 'decimal', autocomplete: 'off', spellcheck: false, placeholder: q.none === undefined ? '' : String(q.none) });
      if (q.kind === 'words') Object.assign(input, { maxLength: 200, rows: input.value.split('\n').length, title: 'Enter begins another line' });
      input.oninput = () => { const was = of[q.key]; saidThick(of, q.key, input.value); of[q.key] = input.value; if (!sub) spaced(i, of, { [q.key]: was }); if (q.kind === 'words') input.rows = input.value.split('\n').length; done(`type ${i}.${at}${q.key}`); };
      input.onfocus = () => input.select();
      input.onblur = () => past.pause();
      // (a number and Enter, as at a control: it is kept. Only the button makes the part)
      if (q.kind !== 'words') input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); input.blur(); big.rest(); } };
    }
    input.dataset.key = `${i}.${at}${q.key}`;
    c.append(el('span', '', q.label), input, text);
    said.set(`${i}.${at}${q.key}`, { text, input });
    return c;
  }
  /** a row of blocks: turned or told otherwise, they lie as far apart as they are long now, and the row stays on the plate. was: what was changed, as it was */
  function spaced(i, s, was) { if (!isOwn(s)) return; const now = answeredOwn(form, s, { ...s, ...was }); Object.assign(s, now); for (const key of Object.keys(now)) { const f = said.get(`${i}.${key}`); if (f && f.input !== box.ownerDocument.activeElement) f.input.value = s[key]; } }
  /** a font from this computer for a text */
  function ownFont(i, of) {
    const file = Object.assign(el('input'), { type: 'file', accept: '.ttf,.otf,.ttc' });
    file.onchange = async () => {
      if (!file.files || !file.files[0]) return;
      try { of.font = openFont(await file.files[0].arrayBuffer()); drawRows(); done(); focus(i, 'font'); } catch (e) { const { text } = said.get(`${i}.font`) || {}; if (text) Object.assign(text, { textContent: e.message, className: 'bd-oops', hidden: false }); }
    };
    file.click();
  }
  const grid = (list, of, i) => { const g = el('div', 'bd-grid'), read = Object.entries(readOf(of)).filter(([k]) => list.some((q) => q.key === k && q.kind !== 'path')); g.append(...list.filter((q) => q.kind !== 'path').map((q) => cell(q, of, i))); if (read.length) g.append(el('p', 'bd-read', `The photo said ${read.map(([k, q]) => `${list.find((o) => o.key === k).label.toLowerCase()} ${q.raw}`).join('; ')}. A number you type counts more.`)); return g; };
  /** what is wrong with a shape, but with no one field of it */
  const rest = (i) => { const p = el('p', 'bd-oops'); said.set(`${i}.`, { text: p }); return p; };
  /** the line of a shape in the list, or of the plate: its sign, what it is, its size */
  function head(i, sign) {
    const open = i === d.picked, b = button('', () => pick(open ? -1 : i), 'bd-head'), words = el('span', 'bd-what'), title = el('b'), says = el('em'), pic = el('span', 'bd-sign');
    pic.innerHTML = SIGNS[sign];
    words.append(title, says);
    b.append(pic, words, el('i', '', open ? '\u25be' : '\u25b8'));
    b.setAttribute('aria-expanded', String(open));
    said.set(`${i}`, { title, says });
    return b;
  }
  function drawPlate() {
    for (const key of [...said.keys()]) if (/^-1(\.|$)/.test(key)) said.delete(key);
    const top = el('div', 'bd-top'), from = el('div', 'bd-from');
    top.append(seg([['rect', 'Rectangle'], ['round', 'Round'], ...(form.plate.path ? [['free', 'Outline']] : [])], form.plate.form, (v) => { form.plate.form = v; all(); }, 'Shape of the plate'), seg([['inch', 'in'], ['mm', 'mm']], form.units, (v) => { setUnits(d, v); all(); }, 'Unit'));
    from.append(el('span', '', 'Places count from'), seg([['corner', form.shapes.some((s) => sideOf(s) !== 'top') ? 'Lower left corner' : 'Left front corner'], ['middle', 'Middle']], form.from, (v) => { Object.assign(form, countFrom(form, v)); all(); }, 'Places count from'));
    plateIn.replaceChildren(top, grid(asks(form, null).filter((q) => q.kind !== 'pick'), form.plate, -1), rest(-1), from);
    plate.replaceChildren(head(-1, 'plate'), plateIn);
    plateIn.hidden = d.picked >= 0;
    plate.className = `bd-row${d.picked < 0 ? ' open' : ''}`;
  }
  /** which side a shape is on: another choice moves it there. Asked once something is on another side than the top */
  function sideCell(i, s) {
    const q = { key: 'on', label: 'Side', kind: 'pick', list: flatSides(form).filter((on) => on === 'top' || !(isOwn(s) ? s.shapes : [s]).some((o) => o.kind === 'pad')).map((on) => [on, sideName(on)]) }, c = el('label', 'bd-f'), input = el('select');
    input.append(...q.list.map(([v, words]) => { const o = el('option', '', words); o.value = v; return o; }));
    input.value = sideOf(s);
    input.onchange = () => {
      big.quit();
      if (input.value === 'top') delete s.on; else s.on = input.value;
      // (where it was may be beside this side)
      form.on = sideOf(s);
      const got = look(form), it = got.shapes[i];
      if (got.plate && 'x' in s && s.lay !== 'corners' && got.wrong.some((w) => w.i === i && !w.warn && /beside|runs out/.test(w.text))) Object.assign(s, { x: shown(got.plate.mid[0], form), y: shown(got.plate.mid[1], form) }, it.s.lay ? layOut(form, i) : {});
      sees(sideOf(s));
      drawRows();
      done();
    };
    c.append(el('span', '', q.label), input);
    return c;
  }
  let lines = new Map();                   // the row of each shape
  function drawRows() {
    for (const key of [...said.keys()]) if (!/^-1(\.|$)/.test(key)) said.delete(key);
    lines = new Map();
    const used = flatSides(form).concat(['front', 'back', 'left', 'right']).filter((on, n, l) => l.indexOf(on) === n && form.shapes.some((s) => sideOf(s) === on)), several = used.some((on) => on !== 'top'), rowsOf = (on) => form.shapes.flatMap((s, i) => (sideOf(s) === on ? [rowOf(s, i, several)] : []));
    // (more than one side: each has its name over its shapes)
    rows.replaceChildren(...used.flatMap((on) => [...(several ? [button(sideName(on), () => { if (form.on !== on) turnTo(on); }, 'bd-side', 'Look at this side')] : []), ...rowsOf(on)]));
  }
  function rowOf(s, i, several) {
    const beside = (by) => { let k = i + by; while (k >= 0 && k < form.shapes.length && sideOf(form.shapes[k]) !== sideOf(s)) k += by; return k; };
    const open = i === d.picked, row = el('div', `bd-row${open ? ' open' : ''}`);
    row.append(head(i, toolFor(s)));
    if (open) {
      const bar = el('div', 'bd-bar'), swap = (to) => { big.quit(); [form.shapes[i], form.shapes[to]] = [form.shapes[to], form.shapes[i]]; d.picked = to; drawRows(); done(); };
      const up = button('\u2191', () => swap(beside(-1)), 'quiet', 'Further up in the list'), down = button('\u2193', () => swap(beside(1)), 'quiet', 'Further down in the list');
      up.disabled = beside(-1) < 0;
      down.disabled = beside(1) >= form.shapes.length;
      bar.append(button('Copy', () => { big.quit(); form.shapes.splice(i + 1, 0, copyShape(form, i)); d.picked = i + 1; drawRows(); done(); }, 'quiet', 'The same once more, beside it'), up, down, el('span', 'grow'), button('Remove', () => remove(i), 'quiet', 'Remove it (Delete)'));
      if (asks(form, s).some((q) => q.key === 'angle')) up.before(button('Turn 90\u00b0', () => turn(i, 90), 'quiet', 'Turn it by 90 degrees (R)'));
      if (canKeep(s)) up.before(button('Keep as my own', () => big.keep([i]), 'quiet', 'Keep it under a name, for the next part'));
      const g = grid(asks(form, s), s, i);
      if (several) g.append(sideCell(i, s));
      row.append(g, rest(i));
      if (isOwn(s)) {
        if (inner.i !== i) Object.assign(inner, { i, j: -1 });
        const own = el('div', 'bd-bar bd-made'), list = ownFields(el, { form, s, seen: inner, cell: (q, of, sub) => cell(q, of, i, sub), again: () => { drawRows(); follow(); } });
        own.append(button('Mirror', () => { mirrored(s); drawRows(); done(); }, '', 'Left and right change places'));
        if (takenApart(form, i)) own.append(button('Take apart', () => apart(i), '', 'Make single shapes of it, to move and change one by one'));
        said.set(`${i}~own`, { own: list });
        row.append(list.box, own);
      }
      if (isMade(s)) {
        const own = el('div', 'bd-bar bd-made');
        own.append(button('Another size', (e) => big.choose(e, (r1) => swapRow(i, r1), s.row.g), '', 'Another one from the list, in the same place'));
        if (takenApart(form, i)) own.append(button('Take apart', () => apart(i), '', 'Make plain holes and pockets of it, to change one by one'));
        row.append(notes(i), own);
      }
      else if ((d.tight || []).length) row.append(notes(i));
      row.append(bar);
    }
    lines.set(i, row);
    return row;
  }
  /** this side is the one that is worked on from now on */
  function sees(on) {
    if (sideOf(form) === on) return;
    if (on === 'top') delete form.on; else form.on = on;
    big.turned();
  }
  function turnTo(on) {
    sees(on);
    if (d.picked >= 0 && sideOf(form.shapes[d.picked]) !== on) { d.picked = -1; past.pause(); drawPlate(); drawRows(); }
    follow();
  }
  function all() { drawPlate(); drawRows(); done(); }
  function turn(i, by) {
    const s = form.shapes[i], v = s && asks(form, s).some((q) => q.key === 'angle') ? typed(s.angle || '0', form.units) : null;
    if (v === null) return false;
    const to = ((v + by) % 360 + 360) % 360, was = s.angle;
    s.angle = to ? shown(to, form) : '';
    spaced(i, s, { angle: was });
    drawRows();
    done(`turn ${i}`);
    return true;
  }
  /** another one of the table in its place; what was answered stays where it is asked again */
  function swapRow(i, row) {
    const was = form.shapes[i], { plate: P } = look({ ...form, shapes: [] }), s = newMade(form, row, P), old = newMade(form, was.row, P);
    // (what goes with the thing itself comes from its new line: a bearing's depth and shoulder, a fan's opening. The rest that somebody chose or typed stays: right through, three holes, a ring round 80)
    const itsOwn = (key) => ['body', 'seal', 'under', 'open', 'shaft'].includes(key) || (key === 'depth' && row.t === 'bearing');
    for (let n = 0; n < 2; n += 1) for (const q of asks(form, s)) if (q.key in was && !itsOwn(q.key) && (['x', 'y', 'angle', 'inner'].includes(q.key) || String(was[q.key]) !== String(old[q.key]) || (q.kind === 'pick' && !['screw', 'seat'].includes(q.key))) && (q.kind !== 'pick' || q.list.some(([v]) => v === was[q.key]))) s[q.key] = was[q.key];
    Object.assign(s, answered(form, s, 'clip'));
    form.shapes[i] = s;
    d.picked = i;
    drawPlate();
    drawRows();
    done();
  }
  function apart(i) {
    const got = takenApart(form, i);
    if (!got) return;
    big.quit();
    form.shapes.splice(0, form.shapes.length, ...got.form.shapes);
    d.tight = [...(d.tight || []).filter((q) => !got.tight.includes(q)), ...got.tight];
    d.picked = i;
    drawPlate();
    drawRows();
    done();
  }
  function pick(i, look1 = true) {
    big.quit();
    if (i >= 0) sees(sideOf(form.shapes[i]));
    d.picked = i;
    past.pause();
    drawPlate();
    drawRows();
    follow();
    changed('');
    const line = lines.get(i);
    if (look1 && line && line.scrollIntoView) line.scrollIntoView({ block: 'nearest' });
  }
  /** a whole part of one's own on a plate where nothing was typed yet: it comes with its plate. true: that was it */
  function bring(row) {
    const { block } = row, bare = !form.shapes.length && JSON.stringify(form.plate) === JSON.stringify(newForm(form.units).plate);
    if (!block || !block.plate) return false;
    const tell = (text) => { if (win.say) win.say(text, 'info'); };
    if (!bare && !block.shapes.length) { tell('All of it belongs to its own plate: begin a new part, and put it on the empty plate'); return true; }
    if (!bare) { if (block.edge && block.edge.length) tell(`${block.edge.some((s) => s.on) ? 'Only what is on its top comes, without its edges' : 'Its steps and slots at the edge stay behind: they belong to its own plate'}. On a new plate all of it comes`); return false; }
    const all1 = partOfBlock(block, form.from);
    setUnits(d, all1.units);
    Object.assign(form, { units: all1.units, plate: all1.plate, shapes: all1.shapes });
    broughtWith({ kind: 'own', units: block.units }, block);
    sees('top');
    d.picked = -1;
    all();
    return true;
  }
  /** what goes along with a block: its fonts, its limits */
  function broughtWith(s, from = s) { if (!isOwn(s)) return; const with1 = { ...from, units: s.units }, tight = broughtBy(form, with1); delete s.fonts; delete s.tight; if (tight.length) d.tight = [...(d.tight || []).filter((q) => !tight.includes(q)), ...tight]; }
  function remove(i) { big.quit(); form.shapes.splice(i, 1); d.picked = -1; drawPlate(); drawRows(); done(); }
  function removeAll(list) { big.quit(); for (const i of [...list].sort((a, b) => b - a)) form.shapes.splice(i, 1); d.picked = -1; drawPlate(); drawRows(); done(); }
  /** the cursor into a field, by its shape and name */
  function focus(i, key) { const e = said.get(`${i}.${key}`); if (e && e.input) e.input.focus({ preventScroll: true }); return e && e.input; }
  /** a step back, or forth again: the form as it was, with what was changed picked */
  function goTo(was) {
    if (!was) return;
    const old = structuredClone(form), key = doc.activeElement && doc.activeElement.dataset ? doc.activeElement.dataset.key : '';
    if (was.form.units !== form.units) Object.assign(d, was.unit, { units: was.form.units });
    d.file = was.file;
    d.tight = was.tight || [];
    for (const q of Object.keys(form)) if (q !== 'on' && !(q in was.form)) delete form[q];
    Object.assign(form, was.form);
    const n = form.shapes.length, other = Array.from({ length: n }, (_v, i) => i).find((i) => JSON.stringify(form.shapes[i]) !== JSON.stringify(old.shapes[i]));
    d.picked = other !== undefined && n >= old.shapes.length ? other : JSON.stringify(old.plate) !== JSON.stringify(form.plate) || d.picked >= n || n < old.shapes.length ? -1 : d.picked;
    called.value = d.file === 'Plate' ? '' : d.file;
    // (what has come back is seen)
    if (d.picked >= 0) sees(sideOf(form.shapes[d.picked])); else if (n < old.shapes.length) { const gone = old.shapes.find((s, i) => JSON.stringify(s) !== JSON.stringify(form.shapes[i])); if (gone && flatSides(form).includes(sideOf(gone))) sees(sideOf(gone)); }
    drawPlate();
    drawRows();
    // (no step of its own: it is there already)
    keepUsed(form);
    d.raw = null;
    follow();
    const other1 = sizeOf() !== lastSize;
    lastSize = sizeOf();
    changed(other1 ? 'plate' : '');
    if (key) { const [i, field] = key.split('.'); focus(Number(i), field); }
  }

  const name = el('label', 'bd-name'), called = el('input'), doc = box.ownerDocument;
  Object.assign(called, { value: d.file === 'Plate' ? '' : d.file, placeholder: 'PLATE', autocomplete: 'off', spellcheck: false, maxLength: 24 });
  called.oninput = () => { d.file = called.value.trim() || 'Plate'; done('name'); };
  called.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } };
  name.append(el('span', '', 'Name'), called);
  name.hidden = !!d.name;
  box.append(plate, big.photo.row, rows, name);
  if (d.picked >= form.shapes.length) d.picked = -1;
  drawPlate();
  drawRows();
  const field = (key) => { const [i, k] = [Number(key.split('.')[0]), key.split('.')[1]]; return { i, k, of: targetOf(i) }; };
  big.attach({
    box, form, past, pick, remove, removeAll, bring,
    /** what must be right in the part, and what it is called: for a block that is kept of it */
    tight: () => d.tight || [], name: () => d.name || d.file,
    get r() { return r; }, get picked() { return d.picked; }, get side() { return r && r.plate ? r.plate.on : 'top'; }, turnTo,
    copy: (i) => ({ ...targetOf(i) }),
    /** numbers from a pull: seen at once, and kept when it is let go of (done()). all of them: as before it was taken */
    live(i, set) { Object.assign(targetOf(i), set); for (const [k, text] of Object.entries(set)) { const f = said.get(`${i}.${k}`); if (f && f.input && f.input.value !== text) f.input.value = text; } follow(); },
    done, all,
    /** the photo whose size is being asked: it is kept with the part, and is no step of its own. null: it is not asked any more */
    asked(q) { if (JSON.stringify(q || null) === JSON.stringify(d.asked || null)) return; if (q) d.asked = q; else delete d.asked; changed('photo'); },
    waits: () => d.asked || null,
    /** something of the photo only: kept, and can be undone, but the part is no other for it */
    quiet(tag) { past.note(stateOf(d), tag); follow(); changed('photo'); },
    /** all that lies on the plate goes so far back in its numbers, as its zero has gone there */
    shift(by) { for (const s of form.shapes) for (const [q, k] of ['x', 'y'].entries()) { const v = typed(s[k], form.units); if (v !== null && s.lay !== 'corners') { const t = shown(v - by[q], form); s.read = String(s.read || '').replace(new RegExp(`(^| )${k}=${s[k].replace(/[.+]/g, '\\$&')}:`), `$1${k}=${t}:`); s[k] = t; } } if (form.photo) form.photo.at = form.photo.at.map((v, q) => v - by[q] * 25.4 / perInch(form)); },
    /** the places of all shapes and of the photo as they are, to be brought back by whole(them) */
    whole(was) { if (!was) return { shapes: form.shapes.map((s) => [s.x, s.y, s.read]), at: form.photo ? [...form.photo.at] : null }; form.shapes.forEach((s, i) => { [s.x, s.y] = was.shapes[i]; if (was.shapes[i][2] === undefined) delete s.read; else [,, s.read] = was.shapes[i]; }); if (form.photo && was.at) form.photo.at = [...was.at]; return was; },
    /** several at once, as one step; the last one is picked when it is the only one */
    addAll(list) { form.shapes.push(...list); d.picked = -1; past.pause(); drawPlate(); drawRows(); done(); },
    /** a new shape: picked, and the cursor in the number that matters most (a block is right as it is: R and the arrows are for it) */
    add(s, cursor) { broughtWith(s); form.shapes.push(s); d.picked = form.shapes.length - 1; past.pause(); drawPlate(); drawRows(); done(); const row = lines.get(d.picked); if (row && row.scrollIntoView) row.scrollIntoView({ block: 'nearest' }); if (!cursor) return; if (isOwn(s)) big.rest(); else focus(d.picked, firstField(s)); },
    /** where there is room for it, for somebody without a mouse */
    roomFor(t) { if (t.row) return freePlace(form, newMade(form, t.row, r.plate)); const s = newShape(t.kind, form); if (t.kind !== 'hole' || s.lay === t.set.lay) return { ...s, ...t.set }; const as = { ...s, ...t.set }, i = form.shapes.length; return { ...as, ...layOut({ ...form, shapes: [...form.shapes, as] }, i) }; },
    turn,
    text: (key) => { const { k, of } = field(key); return String(of[k] ?? ''); },
    label: (key) => { const { k, i } = field(key); return (asks(form, i < 0 ? null : form.shapes[i]).find((q) => q.key === k) || { label: '' }).label; },
    type(key, text) { const { k, of } = field(key), f = said.get(key); saidThick(of, k, text); of[k] = text; if (f && f.input) f.input.value = text; done(`type ${key}`); },
    /** the picked one's numbers into sight: the list may be long */
    reveal() { const row = lines.get(d.picked); if (row && row.scrollIntoView) row.scrollIntoView({ block: 'nearest' }); },
    pause: () => past.pause(), undo: () => goTo(past.undo()), redo: () => goTo(past.redo()),
  });
  follow();
  box.photo = big.photo;
  box.show = ({ i, key }) => { if (i !== d.picked) pick(i); if (/^\d+\//.test(key)) { Object.assign(inner, { i, j: parseInt(key, 10) }); drawRows(); follow(); } const e = focus(i, key); if (e && e.scrollIntoView) e.scrollIntoView({ block: 'center' }); };
  return box;
}
