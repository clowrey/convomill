// next_sizes.js - the sizes of the loaded part as fields under its card. A new number makes the part, its program and
// the check of the one against the other anew: no assistant and no code. What the fields are: part_sizes.js.
import { farther } from '../next_doing.js';
import { heldAs } from '../../planner/sides/part_whole.js';
import { guessAt, guessWords } from './gear_time.js';
import { longTime } from '../../planner/read-program/next_steps.js';
import { madeWith, madeList } from '../../planner/tools/tool_levels.js';
import { scriptSizes, resizeScript, sizesTypedIn, specSizes, resizeSpec, blockFor, withSetup, withJaws, pieceLeft } from './part_sizes.js';
import { createTurning } from './both_units.js';
import { inPlain } from '../plain_texts.js';
import { oddSizes, whyNot, saidOf, piecesOf } from './size_sense.js';
import { materialPick } from './next_material.js';
import { placePart, otherFace, setupBefore } from '../../planner/part_geom.js';
import { stockIn, turnBetween } from '../../planner/part_program.js';
import { makeAway } from '../../planner/background/make_away.js';
import { materialOf } from '../../planner/part_cam.js';
import { forMaterial } from '../../planner/read-program/part_cuts.js';
import { wishOf } from '../cuts/next_ways.js';
import { nameFor } from '../../planner/read-files/step_design.js';
import { sideOf, sideEnd, standWords, setupName } from '../../planner/sides/part_sides.js';
import { overTurned } from './next_whole.js';
import { clampsAgain, scriptWith } from '../../planner/holding/part_clamps.js';
import { apartNote, blockAgain, outOfPlate, placesOf, ofFirst } from '../../planner/several-parts/part_copies.js';
import { shownName } from '../library/program_list.js';

const stemOf = (p) => String(p.file || p.title).replace(/\.[^.]*$/, '');
const AHEAD_MS = 600;                 // so long after the last key what is typed is built
const TURNED = '#turned';              // and what was turned over from the other unit (createTurning() in part_sizes.js)
const MATERIAL = '#material';          // the field for the material, among the sizes
const isSame = (a, b) => stemOf(a).toLowerCase() === stemOf(b).toLowerCase();       // the control writes NAME.DP for NAME.dp

/** ctx: {el, keep, post, part, program(), block(), idle(), covered(): something else is on the card, fits(block) -> '' or why not,
 *        ahead(made): may what is typed be built before anybody asks for it: made: the part as it is now, choices(): what is changed in the list of its cuts, {cam, script(s), how: more that scripted() takes}, or null (next_cuts.js),
 *        anew(script): one of build_design.js's with other numbers, written anew, {script, wrong}, or null, piece('own' | 'first'): the piece as the loaded program leaves it, or as its first side did, before(face): how the programs before
 *        this side leave it, {maps, names} or null (next_sides.js), whole(): what is kept with a program for the whole part (part_whole.js), or null, plan(part, o, say, live): makes the program, for the whole part where it has to (makeAway() without it), job(): the tools somebody named for this program (next_levels.js), or null, notesOn(r, made), info, said: the element for what came of the last change, which is seen wherever one is, far(): how far it is has changed (working), changed(): the main button and the like may say something else now, made(), show(made, setup): the part with its new sizes, as soon as it is built, long before its program is planned; null: nothing came of it, first(what): the first holding of it is planned, checked(): what the check of the cut says by now, {ok, text}, or null: it is seen where the sizes are, however far the card is scrolled away} */
export function createSizes(box, ctx) {
  const { el, part } = ctx;
  let key = '';
  let of = null;             // {spec} or {script}: what the fields belong to
  let cells = [];            // [{id, text, input}]
  let asked1 = [];           // groups that are there only with a choice: [{when, box}]
  const typed = new Map();   // id -> the text in the field, where it is another one
  const turning = createTurning();          // how much a size is that was turned over from mm to inch or back
  let busy = '';
  let errors = [];
  let partly = null;         // makes the same again without what no tool here makes, when that is why it was refused
  let back = null;           // {title, text, go()}: how the part was before the last change
  let loadNo = 0;
  let waitTid = 0;
  let aside = null;          // who else shows what is being made and what went wrong: aside(busy, errors, {share, words})
  const foot = el('div', 'foot'), said = ctx.said || el('div');

  /** the program that is loaded has arrived */
  async function load() {
    const no = (loadNo += 1);
    const p = ctx.program();
    clearTimeout(waitTid);
    busy = '';
    if (aside) aside('', [], null);
    aside = null;
    await part.known().catch(() => {});
    if (no !== loadNo || p !== ctx.program()) return;
    const next = part.spec ? { spec: part.spec } : { script: part.script || '' }, stuff = metal(p, next);
    const now = p && p.title ? JSON.stringify([p.title, next, stuff]) : '';
    if (now !== key) {
      key = now;
      of = next;
      typed.clear();
      turning.clear();
      errors = [];
      // a second side has the sizes of its first: they are changed there
      draw(p && p.title && !(p.origin || {}).other_side ? (next.spec ? specSizes(next.spec) : scriptSizes(next.script)) : [], stuff);
    }
    if (back && (!p || !isSame(p, back))) back = null;
    render();
  }
  /** what it is made of, where that is changed here: for a part in Python. One from a drawing or from Build has it with its block */
  const metal = (p, next) => { const o = (p && p.origin) || {}; return !next.spec && next.script && part.camKnown && !part.cam.nest && !o.other_side && !o.step && !o.dxf && !o.svg && !o.built ? part.cam.material : ''; };
  function draw(groups, stuff = '') {
    cells = [];
    asked1 = [];
    if (!groups.length && !stuff) { box.replaceChildren(foot); return; }
    const d = el('details', 'lie');
    d.open = ctx.keep.get('sizes', '1') === '1';
    d.ontoggle = () => ctx.keep.set('sizes', d.open ? '1' : '');
    d.append(el('summary', '', !groups.length ? 'Material' : groups.some((g) => g.rows.some((r) => r.cells.some((c) => c.pick && !of.spec && sizesTypedIn(of.script, c.id).length))) ? 'Sizes' : `Sizes, ${(of.spec ? of.spec.units === 'mm' : /^units\(["']mm["']\)/m.test(of.script)) ? 'mm' : 'in'}`));
    for (const g of groups) {
      // (a group that is folded away, or there only with a choice, has a box of its own)
      const box1 = g.fold ? el('details', 'more') : g.when ? el('div') : d, grid = el('div', 'grid');
      if (g.title) box1.append(el(g.fold ? 'summary' : 'h3', '', g.title));
      if (box1 !== d) d.append(box1);
      if (g.when) asked1.push({ when: g.when, box: box1 });
      for (const r of g.rows) {
        const row = el('div', 'size' + (r.cells.length > 1 || (r.cells[0].words && !(r.cells[0].pick && r.cells[0].pick.every((v) => v.length < 15))) ? ' wide' : ''));
        row.append(el('span', '', r.label));
        const fields = el('div', 'fields');
        for (const c of r.cells) {
          if (c.pick) {
            const q = el('select');
            q.append(...c.pick.map((v) => { const o = el('option', '', v); o.value = v; return o; }));
            q.value = c.text;
            q.setAttribute('aria-label', [g.title, r.label].filter(Boolean).join(', '));
            q.oninput = q.onchange = () => { turnUnits(c, q.value); if (q.value === c.text) typed.delete(c.id); else { typed.set(c.id, q.value); if (ctx.typing) ctx.typing(); } ahead(); errors = []; q.classList.remove('bad'); render(); };
            fields.append(q);
            cells.push({ ...c, label: r.label, title: g.title, input: q });
            continue;
          }
          const q = el('input');
          Object.assign(q, { value: c.text, autocomplete: 'off', spellcheck: false });
          q.inputMode = c.words || c.text === 'through' ? 'text' : 'decimal';
          q.classList.toggle('words', !!c.words);
          q.setAttribute('aria-label', [g.title, r.label, c.name].filter(Boolean).join(', '));
          q.oninput = () => { if (q.value.trim() === c.text) typed.delete(c.id); else { typed.set(c.id, q.value); if (ctx.typing) ctx.typing(); } ahead(); errors = []; q.classList.remove('bad'); render(); };
          q.onfocus = () => { q.select(); if (ctx.typing) ctx.typing(); };          // (what builds the part takes some seconds to start: who goes into a field will change it)
          q.onkeydown = (e) => {
            if (e.key === 'Enter') { e.preventDefault(); make(); }
            if (e.key === 'Escape' && typed.has(c.id)) { e.stopPropagation(); q.value = c.text; q.oninput(); }
          };
          if (c.name) { const l = el('label'); l.append(el('i', '', c.name), q); fields.append(l); } else fields.append(q);
          cells.push({ ...c, label: r.label, title: g.title, input: q });
        }
        row.append(fields);
        grid.append(row);
      }
      box1.append(grid);
    }
    if (stuff) {
      const row = el('div', 'two size'), at = el('div');
      let list = null, v = stuff;
      // (a list in place of a field: it is read, set and marked like one)
      const input = { get value() { return v; }, set value(x) { v = x; const q = materialPick(el, x, (id) => { v = id; if (id === stuff) typed.delete(MATERIAL); else typed.set(MATERIAL, id); errors = []; render(); }); list = q.firstChild; at.replaceChildren(q); }, classList: { toggle: (c, on) => list.classList.toggle(c, on), remove: (c) => list.classList.remove(c) }, set disabled(on) { list.disabled = on; } };
      input.value = stuff;
      row.append(el('span', 'lbl', 'Material'), at);
      d.append(row);
      cells.push({ id: MATERIAL, text: stuff, name: '', words: true, label: 'Material', title: '', input });
    }
    d.append(foot);
    box.replaceChildren(d);
  }
  function render() {
    box.hidden = !cells.length || ctx.covered();
    for (const c of cells) { c.input.classList.toggle('new', typed.has(c.id)); c.input.disabled = !!busy; }
    for (const { when, box: b } of asked1) { const c = cells.find((q) => q.id === when.id); b.hidden = !!c && !when.is.includes(c.input.value); }
    const rows = errors.map((x) => el('p', 'verdict bad', inPlain(x)));
    const bar = el('div', 'extras'), out = el('div', 'extras'), add = (to, cls, text, act) => { const b = el('button', cls, text); b.onclick = act; to.append(b); };
    if (!busy) {
      if (errors.length && partly) add(out, '', 'Make what can be made', partly);
      if (typed.size) { add(bar, 'solid', 'Make it', make); add(bar, 'quiet', 'Leave them as they were', drop); } else if (back) {
        const v = !errors.length && ctx.checked ? ctx.checked() : null;
        if (v) rows.push(el('p', `verdict ${v.ok ? 'ok' : v.ok === null ? '' : 'bad'}`, v.text));
        add(out, 'quiet', back.text, back.go);
      }
    }
    const about = !busy && typed.size && !of.spec && ctx.takes ? timeAt() : '';
    foot.replaceChildren(...(about ? [el('p', 'dim', about)] : []), bar);
    said.hidden = !!busy || !(errors.length || out.childElementCount) || ctx.covered();
    said.replaceChildren(...(said.hidden ? [] : [...rows, out]));
    ctx.changed();
  }
  /** mm chosen in place of inch: the lengths that are typed in it stay as long as they are, and are shown in it */
  function turnUnits(c, to) {
    const was = typed.has(c.id) ? typed.get(c.id) : c.text;
    if (was === to || of.spec) return;
    for (const id of sizesTypedIn(of.script, c.id)) {
      const q = cells.find((x) => x.id === id), text = q ? turning.turn(q, q.input.value.trim(), was, to) : null;
      if (text === null) continue;
      q.input.value = text;
      q.input.oninput();
    }
  }
  function drop() { for (const c of cells) { c.input.value = c.text; c.input.classList.remove('bad'); } typed.clear(); turning.clear(); errors = []; render(); }
  /** about how long a gear takes at the sizes that are typed, in words; '': it is none, or a size is no number yet */
  function timeAt() {
    const values = new Map();
    for (const c of cells) { if (!typed.has(c.id) || c.id === MATERIAL) continue; const text = typed.get(c.id).trim(), v = c.words ? text || null : turning.value(c, text); if (v === null) return ''; values.set(c.id, v); }
    try { return guessWords(guessAt(of.script, values, { material: part.cam.material, next: typed.get(MATERIAL), maxRpm: part.cam.maxRpm, spindle: part.cam.spindle }, ctx.takes()), longTime, /^units\(["']mm["']\)/m.test(of.script)); } catch { return ''; }
  }
  /** a field that something is wrong with: marked, and seen */
  function mark(id) { const c = cells.find((q) => q.id === id); if (!c) return; c.input.classList.add('bad'); const f = c.input.closest && c.input.closest('details.more'); if (f) f.open = true; }
  const changes = () => (ctx.choices ? ctx.choices() : null);
  /** -> (): is it still the loaded program, with the same part? The page reads it anew when the tool table has changed, and that is no other one */
  const staying = () => { const p = ctx.program(), script = part.script; return () => { const q = ctx.program(); return p === q || (!!p && !!q && p.title === q.title && p.version === q.version && part.script === script); }; };
  let planned = null;          // how far the planning is: farther()'s
  function say(now, wrong = []) { busy = now; errors = aside ? [] : wrong; planned = null; if (aside) aside(now, wrong, null); render(); }
  const far = (share, words, more, count) => {
    if (!busy) return;
    if (more && more.first && ctx.first) ctx.first(more.first);
    planned = farther(planned, share, words, count);
    if (ctx.far) ctx.far();
  };

  /** What is typed is built while somebody still looks at it, so that "Make it" finds the part there. The next number may follow at once: so not for a part that takes long, as the one that is begun has to end first */
  let aheadTid = 0, begunAhead = '';
  function ahead() {
    clearTimeout(aheadTid);
    if (!ctx.ahead) return;
    aheadTid = setTimeout(async () => {
      if (busy || !typed.size || !of || !of.script || part.script !== of.script || part.cam.nest || /\bstep\s*\(/.test(of.script) || changes() || !ctx.idle() || !ctx.ahead(part.made)) return;
      const values = new Map();
      for (const c of cells) {
        if (!typed.has(c.id) || c.id === MATERIAL) continue;
        const text = typed.get(c.id).trim(), v = c.words ? text || null : turning.value(c, text);
        if (v === null) return;
        values.set(c.id, v);
      }
      if (!values.size || oddSizes(cells, values, of.script).length) return;
      const now = resizeScript(of.script, values), anew = ctx.anew ? await ctx.anew(now) : null, script = anew ? anew.script : now;
      if ((anew && anew.wrong.length) || script === part.script || script === begunAhead || busy) return;
      begunAhead = script;
      part.apart(script, null, () => begunAhead === script && typed.size > 0).catch(() => {});          // (what is wrong with it is said when it is made. One that waits for its turn, and is not what is typed any more, is left out)
    }, AHEAD_MS);
  }

  async function make() {
    if (busy || !(typed.size || changes())) return;
    clearTimeout(aheadTid);
    if (!ctx.idle()) { say('', ['A program is running: change the part when it has ended']); return; }
    const values = new Map(), material = typed.get(MATERIAL);
    for (const c of cells) {
      if (!typed.has(c.id) || c.id === MATERIAL) continue;
      const text = typed.get(c.id).trim();
      const v = c.words ? text || null : /^thr(ough|u)$/i.test(text) && /\.depth$/.test(c.id) ? 'through' : turning.value(c, text);
      c.input.classList.toggle('bad', v === null);
      if (v !== null) values.set(c.id, v);
    }
    if (values.size < typed.size - (material ? 1 : 0)) { say('', [cells.some((c) => c.words && c.id !== MATERIAL && typed.has(c.id) && !values.has(c.id)) ? 'Type the text to engrave' : 'Type a number, such as 1.25 or 1 1/4']); return; }
    // its Python was saved since: these fields are of the text before
    if (!of.spec && part.script !== of.script) { await load(); say('', ['The Python of this part was changed meanwhile. These are its sizes now']); return; }
    const was = of, odd = oddSizes(cells, values, was.script || '');
    if (odd.length) { for (const q of odd) cells.find((c) => c.id === q.id).input.classList.toggle('bad', true); say('', odd.map((q) => q.text)); return; }
    const script = was.spec ? '' : resizeScript(was.script, values), anew = script && ctx.anew ? await ctx.anew(script) : null;
    if (anew && anew.wrong.length) { say('', anew.wrong); return; }
    if (script && begunAhead !== (anew ? anew.script : script)) begunAhead = '';
    await remake(was.spec ? { spec: resizeSpec(was.spec, values) } : { script: anew ? anew.script : script, how: { ...(changes() || {}).how, ...(material ? { material } : {}), ...(anew ? { notes: anew.notes } : {}) } });
  }
  /** the program as it was before, with all that belongs to it, and what somebody had changed in it by hand */
  const goBack = () => remake({ back: true });
  /** the loaded part as another list of features or another script */
  async function remake(next, tell = null) {
    if (ctx.waits()) return;
    aside = tell;
    partly = null;
    const p = ctx.program();
    const here = staying();
    say('Making it');
    let made = false;
    try {
      const r = next.back ? await ctx.post('/api/part', { title: part.title, back: true })
        : next.spec ? await ctx.post('/api/part', { title: part.title, spec: next.spec }) : await fromScript(next.script, here, next.how);
      if (!r) { say(''); return; }                             // another program came
      made = r.ok;
      if (!r.ok) { if (r.part && !tell) partly = () => remake({ ...next, how: { ...next.how, some: true } }); say('', r.errors || [r.message.charAt(0).toUpperCase() + r.message.slice(1)]); return; }
      typed.clear();
      const mine = isSame(r.part, p);
      back = { title: r.part.title, text: mine ? 'Back to how it was before' : `Back to ${shownName(p.file || p.title)}`, go: () => (mine ? goBack() : ctx.open(p.file || p.title)) };
      say('Loading the program');
      waitTid = setTimeout(() => say(''), 15000);
      ctx.made(r);
      if (!here()) load();                                     // it was here before the answer
    } catch (e) { say('', [e.message]); } finally { if (!made && ctx.show) ctx.show(null); }
  }
  /** The part and the wishes that the program would be made with now, for whoever wants to know what comes of it: {part, o: as makeProgram() takes them, of: the script it is
   *  made from, fits(room): '' or why so much doesn't fit on the machine}, or null. changed: what is changed in the list of its cuts, as choices() has it; live(): somebody still waits for it */
  let asIs = null;           // the part of the last one: {part, of}. It is not built again for each cut that somebody looks at
  async function asked(changed, live) {
    // (its Python was saved since: "Make it" doesn't go on with these sizes either)
    if (busy || typed.size || !of || of.spec || part.cam.nest || !part.script || part.script !== of.script) return null;
    const p = ctx.program(), anew = ctx.anew ? await ctx.anew(resizeScript(of.script, new Map())) : null, script = anew ? anew.script : of.script, now = changed(), id = JSON.stringify([p.title, p.version, now ? now.script(script) : script]);
    let got = null;
    if (!anew || !anew.wrong.length) await fromScript(script, () => p === ctx.program() && live(), { changed: () => now, known: asIs && asIs.of === id ? asIs : null, plan: (r, o) => { got = { part: r, o, of: id, fits: ctx.fits }; return null; } });
    if (got) asIs = got;
    return got;
  }
  /** the loaded part, so many of it in one go: copies (part_copies.js; null: one), plate: [x, y] in inches when its size was typed */
  const several = (copies, plate, tell) => remake({ script: part.script, how: { copies, plate } }, tell);
  /** Another way to make it (next_ways.js): made: the program, which is there already, wish: what it was planned with. If anything of that is another now, it is planned anew */
  const take = (way, made, wish) => {
    let first = true;
    const plan = (r, o, far1, live) => { const same = first && wishOf(o) === wish; first = false; return same ? made : (ctx.plan || makeAway)(r, o, far1, live); };
    return remake({ script: part.script, how: { changed: () => ({ cam: { way }, script: (s) => s }), plan } });
  };
  /** the same part once more, as after a change in the tool table; tools: {a cut's key: the tool it keeps}; some: what can't be made is left out */
  const again = (tools, tell, some = false) => remake({ script: part.script, how: { tools, some } }, tell);
  /** the whole part once more, held another way: {way, without: [faces]} (cleanHold() in part.js) */
  const held = (hold) => remake({ script: part.script, how: { hold } });
  /** a program beside this one: the loaded part as plain G-code ({out: 'ngc'}), soft jaws that hold it for this side ({jaws: true}) or for a holding of a program for the whole part ({jaws: the holding}), or another side of it ({side: the face
   *  that is up, or true for the opposite one}; partial: for a program that leaves metal on, of which it makes what it can; script: with the
   *  setups of the sides before it). 'made', 'nothing': there is nothing to cut on that side, or '' with what is wrong said here */
  async function beside(how) {
    if (busy || typed.size || changes() || ctx.waits()) return '';
    if (!ctx.idle()) { say('', ['A program is running: do this when it has ended']); return ''; }
    const p = ctx.program(), here = staying();
    aside = null;
    say(how.words || how.side ? how.words || 'Making the other side' : how.jaws ? 'Making the jaws' : 'Making the G-code');
    try {
      const r = await fromScript(how.script || part.script, here, how);
      if (!r) { say(''); return ''; }
      if (!r.ok && (how.partial || how.words) && (r.errors || [])[0] === 'There is nothing to cut from this side') { say(''); return 'nothing'; }
      if (!r.ok) { say('', r.errors || [r.message]); return ''; }
      back = how.words ? null : { title: r.part.title, text: `Back to ${shownName(p.file || p.title)}`, go: () => ctx.open(p.file || p.title) };
      say('Loading the program');
      waitTid = setTimeout(() => say(''), 15000);
      ctx.made(r);
      if (!here()) load();
      return 'made';
    } catch (e) { say('', [e.message]); return ''; }
  }
  /** a number that a tool of the library was to get has gone to another tool meanwhile: it is planned again, with those that are free now */
  async function fromScript(...how) { let r = await scripted(...how); for (let n = 0; n < 3 && r && r.retake; n++) r = await scripted(...how); return r; }
  async function scripted(script, here, { out = '', side = false, partial = false, jaws = false, copies, plate = null, tools = null, some = false, hold = null, clamps = null, material: stuff = '', notes: found = [], changed = changes, known = null, plan = ctx.plan || makeAway } = {}) {
    const extra = out || side || jaws ? null : changed();
    if (part.cam.nest) return side || jaws ? { ok: false, errors: ['That is not made for a plate with several parts'] } : ctx.plate(extra, tools, { ...(out ? { out } : {}), ...(some ? { partial: true } : {}) });
    if (extra) script = extra.script(script);
    const p = ctx.program(), o = p.origin || {};
    // how many it makes, now and then; the other side of parts that came out of one plate is cut one at a time
    const was = part.cam.copies, many = (side || jaws) && was && was.way === 'plate' ? null : copies === undefined ? was : copies, wp0 = ctx.block();
    if (was && was.given && copies === undefined && wp0) plate = [0, 1].map((a) => wp0.max[a] - wp0.min[a]);
    if (!(await part.ensure())) return { ok: false, errors: [`The part can't be made as it is${part.error ? `: ${part.error.text.split('\n').at(-1)}` : ''}`] };
    if (!here()) return null;
    const all = !side && !jaws && ctx.whole ? ctx.whole() : null;
    let { setup, bounds: old } = all ? { setup: part.made.setups[0].name, bounds: placePart(part.made, part.made.setups[0], 'inch').bounds } : part.own;                    // what the program is for, not what is looked at on the Python page
    const own1 = part.made.setups.find((s) => s.name === setup), first = o.other_side ? part.made.setups[0] : own1, opposite = otherFace(first.face), face = side === true ? opposite : side || own1.face;
    // neither the first side nor the opposite one: the part has its size by then, and the other programs have cut what they see
    const across = !jaws && face !== first.face && face !== opposite && (!!side || !!o.other_side), left = !across && !jaws && (side ? partial : !!o.other_side && !!o.left);
    // the metal a first side leaves standing is in the way of the second one: that is planned for the piece as it is
    const before = !across ? null : known ? known.o.piece && { maps: known.o.piece, names: [] } : await ctx.before(face);
    let piece = left ? ctx.piece(side ? 'own' : 'first') : null;
    if (!here()) return null;
    if (left && !piece) return { ok: false, errors: ['The piece as its first side leaves it can\'t be looked at just now: try again in a moment'] };
    if (jaws) {
      const mm = part.made.units === 'mm', tall = (old.max[2] - old.min[2]) * (mm ? 25.4 : 1);
      // (a holding of a whole part has the part in its own way: that box is meant, and its zero)
      const held1 = jaws.face ? placePart(part.made, { name: jaws.setup, face: jaws.face, origin: jaws.origin }, 'inch').bounds : null;
      script = withJaws(script, held1 ? jaws.face : own1.face, held1 ? (held1.max[2] - held1.min[2]) * (mm ? 25.4 : 1) : tall, mm, [0, 1].map((a) => (held1 || old).min[a] * (mm ? 25.4 : 1)));
      if (!script) return { ok: false, errors: ['Jaws can only be made for a part that is called part in its Python'] };
      setup = 'jaws';
    }
    if (side) ({ script, setup } = withSetup(script, part.made.setups, face, setupName(first, face)));
    const bytes = !known && /\bstep\s*\(/.test(script) && part.step ? await (await fetch('/api/part/step')).arrayBuffer() : null;
    const r = known ? known.part : await part.apart(script, bytes, here);
    if (!here()) return null;
    const own2 = r.error && saidOf(r.error, cells);
    if (own2) { mark(own2.id); return { ok: false, errors: [own2.text] }; }
    if (r.error) return { ok: false, errors: [whyNot(r.error, cells.filter((c) => typed.has(c.id) && c.id !== MATERIAL).map((c) => ({ ...c, now: typed.get(c.id).trim() })))] };
    // (a slot as deep as the part is high: nobody wants the two ends of it)
    if (!known && !side && !jaws && !part.cam.nest && !(r.bodies || []).length && script !== part.script) { const n = piecesOf(r); if (n > piecesOf(part.made)) return { ok: false, errors: [`With these sizes the part falls into ${n} pieces. Something goes right through it: make that smaller, or not so deep`] }; }
    const at = r.setups.find((s) => s.name === setup) || r.setups[0];
    if (side && !r.setups.some((s) => s.name === first.name && s.face === first.face)) return { ok: false, errors: ['The Python of this part has no setup() that can be read: add setup("top") at its end'] };
    const now = placePart(r, at, 'inch').bounds;
    const wp = ctx.block();
    // the other side starts from the piece as this program leaves it: turned over, and faced down to the part
    const joined = part.made.holding.some((h) => h.kind === 'vise' && h.setup === first.name), turn1 = turnBetween(r, at, side ? first : setupBefore(r, at) || at), out0 = side ? placesOf(was)[0] : o.turn && o.other_side ? [0, 1].map((a) => o.turn.shift[a] - turn1.shift[a]) : [0, 0];
    if (piece) piece = { ...piece, lo: [piece.lo[0] - out0[0], piece.lo[1] - out0[1]] };          // the first of them in their plate
    const block = jaws || across ? null : plate && (!wp || wp.estimated) ? { min: [0, 0, now.min[2]], max: [...plate, now.max[2]] } : !wp || (wp.estimated && !piece) ? null
      : side ? stockIn(r, first, at, was && !many ? outOfPlate(was, wp, old, joined) : pieceLeft(wp, old, ofFirst(was, p.result.segments, wp), piece)) : was || many ? blockAgain(was, many, wp, old, now, plate) : blockFor(wp, old, now);
    let stock = block || now;
    // (many of them can be too much for the machine where one is not)
    const reach = (b) => { const big = ctx.fits(b); return big && many ? `${big.replace(/\. If its inches.*/, '')}: make fewer at a time` : big && across ? `With its ${sideOf(first, face).toLowerCase()} up: ${big.replace(/ If its inches .*$/, '')}` : big; }, big = reach(stock);
    if (big) {
      // (it is one of the sizes that were changed: they are marked, and it is no matter of inches and millimetres then)
      const mine = side || jaws ? [] : cells.filter((c) => typed.has(c.id) && c.id !== MATERIAL);
      for (const c of mine) mark(c.id);
      return { ok: false, errors: [mine.length ? `${mine.length < 3 ? mine.map((c) => `${c.label} ${typed.get(c.id).trim()}`).join(' and ') : 'With these sizes'}: with its block it is too big for this machine. ${big.replace(/ If its inches.*$/, '')}` : big] };
    }
    if (ctx.show && !side && !jaws && !out && !known && plan === (ctx.plan || makeAway) && script !== part.script) ctx.show(r, at);
    // what an assistant or this page made is changed itself; somebody's own program stays, and gets one beside it
    // (a program that was only held against a STEP file is somebody's own as well; one made from a drawing is not)
    const stem = stemOf(p), family = o.other_side ? o.based : stem, end1 = side ? sideEnd(first, face) : '';
    const own = !out && !side && !jaws && !(many && !was) && ((o.from || []).includes('prompt') || (!!(o.step || o.dxf || o.svg || o.built) && part.camKnown && String(part.cam.name).toLowerCase() === stem.toLowerCase()) || !!o.based || (part.keeps && !o.example && o.from && !!part.script));         // (kept: how it was before stays in its list)
    const words = (wp && wp.material) || '';
    const material = stuff || (part.camKnown ? part.cam.material : words ? materialOf(words) : part.cam.material);
    if (!material) return { ok: false, errors: [`There is no cutting data here for ${words}. Choose the nearest material under Python, and make the program there`] };
    const cam = { ...part.cam, material, copies: many, ...(out ? { out } : p.is_dp ? { out: 'dp' } : {}), ...(side || jaws ? { out: p.is_dp ? 'dp' : 'ngc', over: {}, partial: false } : {}), sawn: !jaws && (side ? block && was && !many && block.max[0] - block.min[0] > now.max[0] - now.min[0] + 0.002 : part.cam.sawn) ? { min: now.min, max: now.max } : null, ...(jaws ? { material: 'aluminum', hold: undefined } : {}), ...(extra ? extra.cam : {}), job: (!jaws && (extra && 'job' in extra.cam ? extra.cam.job : ctx.job && ctx.job())) || undefined };
    // (a speed and a feed that somebody typed were for the metal it was)
    if (material !== part.cam.material) cam.over = forMaterial(cam.over, part.cam.material, material);
    for (const [key, tool] of Object.entries(tools || {})) cam.over = { ...cam.over, [key]: { ...cam.over[key], tool } };          // these cuts stay with their cutter
    // (another side first: what was chosen for its cuts goes along)
    if (hold) { const first1 = (h) => (/^from /.test((h || {}).way || '') ? h.way.slice(5) : part.made.setups[0].face), was1 = all ? all.holdings[0].face : first1(cam.hold); if (hold.way) cam.over = overTurned(cam.over, was1, hold.way === 'one' ? part.made.setups[0].face : first1(hold)); cam.hold = hold; }
    const clamped = clampsAgain(r, at, stock, JSON.stringify(many) === JSON.stringify(was) && (!wp || [0, 1].every((a) => Math.abs(stock.max[a] - stock.min[a] - wp.max[a] + wp.min[a]) < 0.002 || (many && many.way === 'plate'))));
    const shop = await part.shop(cam.job);
    const made = await plan(r, { ...cam, ...(some ? { partial: true } : {}), ...shop, setup: at.name, ...(clamps ? { clamps } : clamped), ...heldAs(cam.hold), name: side ? nameFor(family, end1, cam.out) : stem, ...(block ? { block } : {}), ...(across ? { partial: true, piece: before && before.maps } : left ? { partial: true, piece } : {}), ...(Object.values(cam.over).some((q) => q.skip) ? { partial: true } : {}), ...(side || jaws ? {} : { was: (part.cuts || {}).cuts || null }) }, far, here);        // (what is left out by hand may stay)
    if (!made || !here()) return null;
    if (!made.ok) return { ok: false, errors: made.errors.slice(0, 5), part: !some && made.errors.some((x) => /in the tool table|on TOOLS/.test(x)) };
    if (made.over) cam.over = made.over;
    if (made.way) cam.way = made.way;          // (chosen by cost: cheapestOf() in part_ways.js)
    script = scriptWith(script, made, r, at);
    if (made.holdings && made.block) stock = made.block;
    if (made.copies) {
      const wide = reach(made.room);
      if (wide) return { ok: false, errors: [wide] };
      [cam.copies, stock] = [made.copies, made.block];
    }
    const second = side || (!!o.other_side && !jaws);                    // a second side stays one, also as G-code
    const turn = side ? standWords(first, face, now.max.map((v, i) => v - now.min[i]), r.units === 'mm') : (part.notes || []).find((x) => /^(Turn the part over|Stand it) /.test(x));
    const notes = [...(second && turn ? [turn] : []), ...(side && was && !many ? [apartNote(stem, was.count)] : []),
      ...(jaws && jaws.face ? [`Clamp two aluminum jaws on a spacer in the vise. Where X and Y zero are for this program, they are for holding ${jaws.n} of ${stem} too: type the same X and Y into ${jaws.zero.wcs} there. Only Z is set anew`] : jaws ? [`Clamp two aluminum jaws on a spacer in the vise. X and Y zero stay as they are for ${stem}, which the part is then cut with: only Z is set anew`] : []), ...ctx.notesOn(r, made), ...found];
    const k = r.units === 'mm' ? 25.4 : 1;
    const put = (name, overwrite, sure = false) => ctx.post('/api/part', { title: part.title, script, setup: at.name, cam: { ...cam, name }, notes, cuts: madeList(made),
      make: { ...madeWith(made, shop.tools, shop.library), name, kind: made.kind, text: made.program, units: r.units, sizes: true, side: second, ...(side ? { turn: { ...turn1, shift: turn1.shift.map((v, i) => v + (out0[i] || 0)) }, left } : {}), ...(second && (side || across) ? { face, called: sideOf(first, face).toLowerCase() } : {}), ...(across ? { after: before ? before.names : [] } : {}), material: jaws ? 'aluminum' : stuff || words, ...(!side && !jaws && !out ? { changed: true } : {}), overwrite, replace_edited: sure, stock: { min: stock.min.map((v) => v * k), max: stock.max.map((v) => v * k) } } });
    let got = null;
    if (own) {
      got = await put(stem, true);
      // somebody changed it by hand: replaced only when they say so, else this one goes beside it
      if (got.edited) { const over = await ctx.mayReplace(stem); if (!here()) return null; if (over === null) return { ok: false, errors: [`${stem} was changed by hand, and stays as it is`] }; got = over ? await put(stem, true, true) : null; }
      if (got && !(part.keeps && /already uses this name/.test(got.message || ''))) return got;          // (NAME.nc stays as well: this one goes beside it)
      got = null;
    }
    // made before from this very program: made again in its place
    if (side || jaws) {
      // (under the short name, too, that all of them had before)
      const files = (await (await fetch('/api/catalog')).json()).items, [name, old1] = [made.kind, 'dp'].map((k) => { const n = side ? nameFor(family, end1, k) : nameFor(stem, '_J', k); return [n, files.find((f) => stemOf({ file: f.name }) === n)]; }).find(([, f], i) => f || i) || [];
      if (old1 && (jaws || (old1.origin.other_side && (old1.origin.face || opposite) === face)) && old1.origin.based.toLowerCase() === (side ? family : stem).toLowerCase()) got = await put(name, true);
      if (got && !got.edited) return got;
      got = null;
    }
    const end = side ? end1 : jaws ? '_J' : out ? '_G' : many && !was ? '_M' : '';
    for (let i = end ? 1 : 2; i < 100 && (!got || got.exists || /already uses this name/.test(got.message || '')); i += 1) got = await put(nameFor(side ? family : stem, end ? `${end}${i > 1 ? i : ''}` : `_${i}`, end ? made.kind : 'ngc'), false);          // (BEARING_BLOCK_2 beside bearing_block, as events too: only the name in the first event is short)
    return got;
  }
  /** something is typed into one of the fields, from elsewhere on the page */
  function type(id, text) { const c = cells.find((q) => q.id === id); if (c && !busy && !(c.pick && !c.pick.includes(text))) { c.input.value = text; c.input.oninput(); } }
  /** what is typed and not made yet, by the fields' names, or null (next_waiting.js) */
  const waiting = { get: () => (typed.size ? { ...Object.fromEntries(typed), ...(turning.said ? { [TURNED]: turning.said } : {}) } : null), put(v) {
    if (!cells.length || busy) return v ? false : true;
    for (const c of cells) { const t = v && typeof v[c.id] === 'string' ? v[c.id] : null; if (t === null) typed.delete(c.id); else typed.set(c.id, t); c.input.value = t === null ? c.text : t; c.input.classList.remove('bad'); }
    turning.said = v && typeof v[TURNED] === 'string' ? v[TURNED] : '';
    errors = [];
    render();
    return true;
  } };
  return { load, render, make, waiting, drop, type, /** the check has come to something else */ told() { if (back && !busy) render(); }, /** what is typed, in words */ get called() { return !typed.has(MATERIAL) ? 'the new sizes' : typed.size > 1 ? 'the new sizes and material' : 'the new material'; }, /** the fields as they are: [{id, text: as it is made, now: as it is typed, label, title, name, words}] */ get cells() { return cells.filter((c) => c.id !== MATERIAL).map(({ input, ...c }) => ({ ...c, now: typed.get(c.id) ?? c.text })); }, beside, several, again, asked, take, held, /** a size is typed that is not made yet */ get typed() { return typed.size > 0; }, get dirty() { return typed.size > 0 || !!changes(); }, get busy() { return !!busy; }, /** what is being made: {job, title, words}, or null */ get working() { return busy ? { job: 'sizes', title: busy, words: planned ? planned.words : '', far: planned } : null; } };
}
