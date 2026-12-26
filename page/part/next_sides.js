// next_sides.js - the sides of the loaded part, under its card: which ones it needs, which have a program, and the buttons that
// make the others, one after the other. Which they are and in what order: part_sides.js; how one is made: next_sizes.js.
import { sidesNeeded, sideRows, chainFor, cutHeights, neverWords, sideOf, standWords } from '../../planner/sides/part_sides.js';
import { otherFace } from '../../planner/part_geom.js';
import { needAway } from '../../planner/background/make_away.js';
import { askTill } from '../link.js';

const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
const titleOf = (p) => String((p && (p.file || p.title)) || ''), stemOf = (p) => titleOf(p).replace(/\.[^.]*$/, '');
const get = async (url) => (await fetch(url)).json();
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

/** ctx: {el, part, program(), sizes(): createSizes()'s, turn(): what the check says of the opposite side of the first program, {needed, partial}, or
 *        null, one(): makes the loaded part's first program anew, for all sides (without it each side gets a program of its own), checked(): the cut of the loaded one is held against the part, open(file), whole(): it is one program for all sides, waits(), idle(), covered(), info, changed(), arrived(): the list of its programs is here} */
export function createSides(box, ctx) {
  const { el, part } = ctx;
  let family = null;         // the service's part_sides(): {title, name, file, script, plate, there}
  const needs = new Map();   // the part's Python, and whether it is turned over anyway -> {sides: [{face}], never}
  let no = 0;
  let work = null;           // the sides being made: {faces, at, stop}
  let wrong = '';
  const turned = new Map();  // a first program's name -> its opposite side is needed for what it leaves
  const none = new Map();    // the same -> faces with nothing to cut, and the Python that was so
  const kept = new Map();    // a program's file and time -> the heights it leaves

  const first = () => (part.made ? part.made.setups[0] : null);
  const loaded = () => stemOf(ctx.program());
  /** the loaded program is the part's first one, or that of another side, and the part in hand is its own */
  const isOne = () => { const p = ctx.program(), o = (p && p.origin) || {}; return !!(p && part.made && same(part.title, titleOf(p)) && (o.other_side || part.ownSetup === part.made.setups[0].name)); };
  const isHere = () => !!family && same(family.title, titleOf(ctx.program()));
  const over = () => {
    const t = ctx.turn();
    if (t && isHere() && !((ctx.program() || {}).origin || {}).other_side) turned.set(family.name, t.needed);
    return !!(family && turned.get(family.name));
  };
  const keyOf = (turn = over()) => JSON.stringify([part.script, (part.step || {}).stamp || '', turn]), known = () => needs.get(keyOf()) || needs.get(keyOf(!over())) || null;
  const nothing = () => { const q = family && none.get(family.name); return q && q.script === family.script ? q.faces : []; };
  /** the rows of the list; [] when there is only one side, or nothing is known yet */
  function rows() {
    const need = ctx.whole && ctx.whole() ? null : known();          // (one program makes all of them)
    if (!need || !isHere() || !isOne()) return [];
    const at = first(), faces = need.sides.map((s) => s.face), opposite = otherFace(at.face);
    if (over() && !faces.includes(opposite)) faces.unshift(opposite);
    const list = sideRows({ first: at, needed: faces, name: family.name, file: family.file, loaded: loaded(), there: family.there, none: nothing() });
    return list.length > 1 ? list : [];
  }
  const missing = () => rows().filter((r) => r.state === 'none' || r.state === 'old').map((r) => r.face);

  /** the program or its part has changed: what the service has of its other sides, and which it needs */
  let newest = null, list = null;           // the last time it was asked: all of it, and the programs alone, which are known sooner
  const load = () => { const mine = (no += 1); list = listNow(mine); return (newest = needsNow(mine, list)); };
  async function listNow(mine) {
    const p = ctx.program();
    if (!p || !p.title) { family = null; render(); return null; }
    const got = await askTill(() => get('/api/part/sides'), (r) => !!r && typeof r.title === 'string', () => mine === no);
    if (mine !== no) return list;
    family = got;
    render();
    if (ctx.arrived) ctx.arrived();
    return null;
  }
  async function needsNow(mine, its) {
    await its;
    if (mine !== no) return newest;
    if (!family) return null;
    const made = part.made;
    if (!made || !isOne() || needs.has(keyOf())) return null;
    const key = keyOf(), face = made.setups[0].face, o = { given: made.setups.slice(1).map((s) => s.face), over: over() };
    const r = await needAway(made, [face], o, () => part.made === made).catch(() => sidesNeeded(made, [face], o));
    if (r) { if (needs.size > 12) needs.clear(); needs.set(key, r); render(); if (rows().length) ctx.changed(); }
    return null;
  }
  const stateOf = (r) => ({ here: 'This one', old: 'Made for the part as it was', none: r.wait ? 'After the other side' : '' }[r.state] || '');
  function render() {
    const list = ctx.covered() ? [] : rows();
    box.hidden = !list.length && !work && !wrong;
    if (box.hidden) { box.replaceChildren(); return; }
    const d = el('div', 'lie sides');
    d.append(el('h3', '', 'Sides'));
    const busy = !!work || ctx.sizes().busy || ctx.sizes().dirty;
    for (const r of list) {
      const row = el('div', 'side');
      const name = el('b', '', r.side), says = el('span', 'dim', stateOf(r));
      row.append(name, says);
      if (r.state !== 'here' && !r.wait && (!ctx.one || r.state === 'there')) {
        const b = el('button', '', r.state === 'there' ? 'Open' : r.state === 'old' ? 'Make it again' : 'Make it');
        b.title = r.state === 'there' ? r.name : 'A program of its own, for the piece as those before it leave it';
        b.disabled = busy;
        b.onclick = () => (r.state === 'there' ? ctx.open(r.file) : make([r.face]));
        row.append(b);
      }
      d.append(row);
    }
    if (work) {
      const n = Math.min(work.at, work.faces.length - 1);
      d.append(el('p', 'verdict wait', `Making the ${sideOf(work.first, work.faces[n]).toLowerCase()}${work.faces.length > 1 ? `, ${n + 1} of ${work.faces.length}` : ''}`));
      if (work.faces.length > 1 && !work.stop) { const b = el('button', 'quiet', 'Stop after this one'); b.onclick = () => { work.stop = true; render(); }; d.append(b); }
    } else if (ctx.one) {
      const bar = el('div', 'extras');
      bar.append(oneButton());
      d.append(bar);
    } else if (missing().length > 1) {
      const b = el('button', 'solid', 'Make all of them');
      b.title = 'The programs that are missing, one after the other';
      b.disabled = busy;
      b.onclick = () => make(missing(), true);
      const bar = el('div', 'extras');
      bar.append(b);
      d.append(bar);
    }
    if (wrong) d.append(el('p', 'verdict bad', wrong));
    if (list.length > 2 && !ctx.one) d.append(el('p', 'dim', 'They are cut in this order.'));
    const never = list.length && known() ? neverWords(known().never) : '';
    if (never) d.append(el('p', 'dim', never));
    box.replaceChildren(d);
  }

  /** one program for all sides in the place of one for each: from the part's first program */
  async function one() {
    if (work || !family || ctx.sizes().busy || ctx.waits() || (ctx.may && !await ctx.may())) return;
    const { name, file } = family;
    wrong = '';
    if (!same(loaded(), name)) {
      await ctx.open(file);
      if (!await arrived(name)) { wrong = `${name} did not open`; render(); return; }
    }
    await ctx.one();
  }
  function oneButton() {
    const b = el('button', 'solid', 'Make the whole part in one program');
    b.title = 'All of its sides, with a stop wherever it has to be turned over';
    b.disabled = !!work || ctx.sizes().busy || ctx.sizes().dirty;
    b.onclick = one;
    return b;
  }

  /** until this program is loaded, with its part made and the list of its sides here */
  async function arrived(name) {
    for (let i = 0; i < 400; i++) {
      if (same(loaded(), name) && !ctx.sizes().busy && ctx.idle() && ctx.checked() && await part.ensure().catch(() => false) && same(part.title, titleOf(ctx.program()))) {
        await load();
        if (isHere()) return true;
      }
      await wait(100);
    }
    return false;
  }
  async function make(faces, back = false) {
    if (work || !family || ctx.waits() || (ctx.may && !await ctx.may())) return;
    const home = family.name, file = family.file, at = first();
    work = { faces, at: 0, stop: false, first: at };
    wrong = '';
    render();
    ctx.changed();
    let made = 0, whole = true;
    try {
      for (; work.at < faces.length && !work.stop; work.at += 1) {
        const face = faces[work.at], opposite = otherFace(at.face);
        render();
        // the opposite side is made from the first program; the others from any whose part is still the same
        const own = family.there.find((q) => same(q.name, loaded())), from = face === opposite || family.plate || !own || own.stale || (own.face || opposite) === face ? home : own.name;
        if (!same(loaded(), from)) await ctx.open(file);
        if (!await arrived(from)) { wrong = `${from} did not open`; break; }
        const { script } = chainFor({ script: family.script, there: face === opposite ? [] : family.there, face, opposite }), side = sideOf(at, face).toLowerCase(), t = face === opposite && ctx.turn();
        const r = await ctx.sizes().beside({ side: face, partial: !!(t && t.partial), script, words: `Making the program for the ${side}` });
        if (r === 'nothing') { none.set(home, { script: family.script, faces: [...nothing(), face] }); continue; }
        if (r !== 'made') { whole = false; break; }               // what is wrong is said there
        made += 1;
        // the new program is on its way
        for (let i = 0; i < 300 && !(ctx.program() && (ctx.program().origin || {}).other_side && (ctx.program().origin.face || opposite) === face && !ctx.sizes().busy); i++) await wait(100);
        if (!await arrived(loaded())) { wrong = 'The new program did not load'; break; }
      }
      if (back && made && !wrong && whole) { await ctx.open(file); ctx.info(`${made} program${made > 1 ? 's' : ''} made, one for each side`); }
    } catch (e) { wrong = e.message; }
    work = null;
    await load();
    render();
    ctx.changed();
  }

  /** how the programs before this side leave the piece, for planning it: {maps, names}; null when one of them can't be read */
  async function before(face) {
    const at = first();
    if (!family || !at) return null;
    const own = family.there.find((q) => same(q.name, loaded()) && (q.face || otherFace(at.face)) === face), chain = chainFor({ script: family.script, there: family.there, face, opposite: otherFace(at.face), loaded: own ? own.name : '' });
    const maps = [], names = [];
    for (const q of [{ name: family.name, file: family.file, setup: at.name, at: 0, plate: family.plate }, ...chain.before]) {
      if (q.plate) return null;                // several parts out of one plate: where this one lay in it is not known here
      const p = await get('/api/catalog/preview?name=' + encodeURIComponent(q.file)).catch(() => null);
      if (!p || !p.ok || !p.workpiece || !p.result) return null;
      const key = `${q.file} ${p.result.segments.length} ${JSON.stringify(p.workpiece.min)} ${q.at}`;
      if (!kept.has(key) || !q.at) kept.set(key, cutHeights(p));
      maps.push({ ...kept.get(key), setup: q.setup });
      names.push(q.name);
    }
    return { maps, names };
  }
  /** for the setup sheet: 'Front, program 3 of 4, after PART and PART_B. Stand it with its front up ...'; '' for a part with one side */
  function said() {
    const list = rows(), at = list.findIndex((r) => r.state === 'here');
    if (at < 0) return '';
    const made = list.filter((r, i) => i < at && r.name).map((r) => r.name);
    return `${list[at].side}, program ${at + 1} of ${list.length}${made.length ? `, after ${made.slice(0, -1).join(', ')}${made.length > 1 ? ' and ' : ''}${made[made.length - 1]}` : ''}${at ? `. ${standWords(first(), list[at].face)}` : ''}`;
  }
  /** on the card of the first program: what is still to be cut from the others */
  function todo() {
    const list = rows().filter((r) => r.state !== 'here'), open = list.filter((r) => r.state !== 'there'), names = (q) => q.map((r) => r.side.toLowerCase()).join(', ').replace(/, ([^,]*)$/, ' and $1');
    if (ctx.one) return open.length ? `Still to be made: ${names(open)}.` : `Its other sides have programs of their own: ${names(list)}.`;
    return open.length ? `Still to be made: ${names(open)}. Each side is a program of its own, see Sides under Cuts.` : `Then come its other sides, each with a program of its own: ${names(list)}.`;
  }
  return { load, known: () => list, render, before, make, said, todo, oneButton, get family() { return family; }, get missing() { return rows().filter((r) => r.state === 'none').map((r) => r.side); }, get shown() { return rows().length > 1; }, get busy() { return !!work; } };
}
