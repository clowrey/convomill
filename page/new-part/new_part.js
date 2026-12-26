// new_part.js - beginning a new part: the page with the question "What do you have?" and a card for each way to a part, the three steps that stand over the panel while one is
// begun (what it is, block and how it is held, make it) with Back and Next, and what no form of the page asks itself: which part to begin from, what is said to the assistant
// besides the words, the last look before it is made. The forms of a drawing, of Build and of a plate are the page's own (page.js, next_build.js, next_nest.js): they are shown a step at a time
// (new_part.css). What is begun and left is kept and offered again. How it looks: new_part.css. Tests: test_new_part.mjs.
import { groupsOf, nameOf, stemOf } from '../library/program_list.js';
import { KINDS, NOT_HERE, kindsFor, notHereFor } from './part_kinds.js';

const draw = (inside) => `<svg viewBox="0 0 56 44" aria-hidden="true">${inside}</svg>`;
/** the ways to a part: [id, name, one line, its drawing] */
export const WAYS = [
  ['file', 'A drawing or 3D model', 'A STEP, DXF or SVG file. You can also drop it anywhere on this page', draw('<path d="M12 4h20l10 10v26H12Z"/><path d="M32 4v10h10"/><path class="lit" d="M20 30v-7l7-4 7 4v7l-7 4ZM20 23l7 4 7-4M27 27v7"/>')],
  ['photo', 'A photo of a part to trace', 'A gasket or an old broken part on a sheet of paper. You trace its edges and holes', draw('<path d="M5 12h11l4-6h16l4 6h11v26H5Z"/><circle cx="28" cy="24" r="9"/><path class="lit" d="M22 27a7 7 0 1 1 12-6"/>')],
  ['idea', 'An idea', 'Say it in words, out loud, or with a sketch or photo. The assistant makes the part', draw('<path d="M8 6h40v25H27l-9 8v-8H8Z"/><path class="lit" d="M16 15h24M16 22h15"/>')],
  ['block', 'Just a block of metal', 'Build it from numbers: a plate or a round piece, with holes, pockets, slots, steps and text', draw('<path d="M5 20 28 9l23 11-23 11ZM5 20v9l23 11 23-11v-9M28 31v9"/><ellipse class="lit" cx="28" cy="20" rx="8" ry="4"/>')],
  ['plate', 'Several parts from one plate', 'Different parts side by side, cut with one program', draw('<rect x="5" y="6" width="46" height="32" rx="2"/><path class="lit" d="M11 12h14v9H11ZM11 27h20v6H11Z"/><circle class="lit" cx="40" cy="17" r="6"/><circle class="lit" cx="41" cy="31" r="3"/>')],
  ['like', 'Something like it', 'Take an example or one of your parts, and change it', draw('<path d="M5 15 17 9l12 6-12 6ZM5 15v10l12 6 12-6V15M17 21v10"/><path class="lit" d="M31 21 42 15l10 6-10 6ZM31 21v14l11 6 10-6V21M42 27v14"/>')],
  ['kind', 'A usual part, by its sizes', `Flange, hub, gear, sprocket, lever, box with a lid, heat sink, T-nut and more: ${KINDS.flatMap(([, list]) => list).length} kinds`, draw('<path d="M25 6h6l1 5 5 2 4-3 4 4-3 4 2 5 5 1v6l-5 1-2 5 3 4-4 4-4-3-5 2-1 4h-6l-1-4-5-2-4 3-4-4 3-4-2-5-5-1v-6l5-1 2-5-3-4 4-4 4 3 5-2Z" transform="translate(4.500 1) scale(.84)"/><circle class="lit" cx="28" cy="23.500" r="6"/>')],
  ['program', 'A program from somewhere', 'A G-code or conversational file', draw('<path d="M12 4h20l10 10v26H12Z"/><path d="M32 4v10h10"/><path class="lit" d="M19 20h16M19 26h11M19 32h14"/>')],
];
const NAMES = { '': ['What it is', 'Block and how it is held', 'Make it'], plate: ['Which parts, how many', 'Plate and how it is held', 'Make it'], like: ['Which one', 'Its name', 'Change it'] };
/** the names of the three steps */
export const stepsOf = (kind) => NAMES[kind] || NAMES[''];
/** a name nobody has: PART_2 beside PART */
export function freeName(stem, taken) {
  const had = new Set(taken.map((n) => n.toLowerCase())), base = String(stem).replace(/[^A-Za-z0-9_-]+/g, '_').replace(/_\d+$/, '').slice(0, 34) || 'PART';
  for (let i = 2; ; i += 1) if (!had.has(`${base}_${i}`.toLowerCase())) return `${base}_${i}`;
}
/** what the assistant gets: the words, and what was said besides. open: another part is open, and stays as it is */
export function wordsFor(text, { material = '', block = '', held = '' } = {}, open = false) {
  const words = text.trim(), end = !words || /[.!?]$/.test(words) ? '' : '.', more = [material.trim() && `Material: ${material.trim()}.`, block.trim() && `The block is ${block.trim()}.`, held && `It is held ${held}.`].filter(Boolean).join(' ');
  return [open ? 'A new part, not a change of the open one:' : '', words + (more ? end : ''), more].filter(Boolean).join(' ');
}
/** a program with all that belongs to it (part_pack.py), under another name: the text of such a file. The programs of its other sides stay with the one it is from */
export function renamed(pack, name) {
  const stem = stemOf({ name: pack.first }), mine = pack.files.filter((f) => f.name.toLowerCase().startsWith(`${stem}.`.toLowerCase()));
  const files = mine.map((f) => {
    const to = { ...f, name: name + f.name.slice(stem.length) };
    if (!/\.cad\.json$/i.test(f.name)) return to;
    const raw = JSON.parse(f.text);
    delete raw.example;
    if (raw.name) raw.name = name;
    if (raw.part_cam && raw.part_cam.name) raw.part_cam = { ...raw.part_cam, name };
    return { ...to, text: JSON.stringify(raw, null, 1) };
  });
  return JSON.stringify({ millpart: 1, first: name + pack.first.slice(stem.length), files });
}

/**
 * box: the page with the cards, bar: the steps, foot: Back and Next, more: what is asked or said here of a step. ctx: {el, main: the element that says for the styles how far it is,
 *   has(): a part is open, that it can go back to, was(): {name, pic: an address or ''} of it, library(): opens the list of all of them, assistant(): it can be asked, may(): a new part can be begun now (it says why not), begins(): what is on the page goes aside,
 *   ends(back): it is over (back: to the part that was open), moved(): another step, or another way, left(): what was begun before, [{words, go()}], files(): Promise of the programs of the list,
 *   picture(tile, f), open(name), copy(name, as), way(id): somebody chose this one, ready(): there is something to go on with, goesOn(step): and nothing of it is missing or wrong before that step (it says what, and goes where it is put right), make(), busy(): it is being made, last(): [lines] for the last look,
 *   recent(files): those that were open last, name(set): what it is to be called, {value, hint}; set: a new one}
 */
export function createNewPart({ box, bar, foot, more, ...ctx }) {
  const { el } = ctx, none = { on: false, kind: '', step: 1, sent: false };
  let at = { ...none }, files = [], kinds = false, look = '', like = null, called = '', wrong = '', said = { material: '', block: '', held: '' }, no = 0;
  const button = (text, act, cls = '') => { const b = el('button', cls, text); b.type = 'button'; b.onclick = act; return b; };
  const mark = () => { const d = ctx.main; if (at.on) { d.dataset.begun = at.kind || 'start'; d.dataset.step = String(at.step); } else { d.removeAttribute('data-begun'); d.removeAttribute('data-step'); } d.classList.toggle('sent', at.on && at.sent); };
  const ready = () => (at.kind === 'like' ? !!like : !!at.kind && ctx.ready());

  /** sure: the page itself goes there, as it is being made */
  function to(step, sure = false) {
    if (!at.on || (!sure && ((step > at.step && !ready()) || (step > at.step && at.kind !== 'like' && !ctx.goesOn(step))))) return;
    const other = at.step !== step;
    at.step = Math.max(1, Math.min(3, step));
    if (at.kind === 'like' && at.step === 3) { at.step = 2; take(); return; }
    if (other) at.sent = false;
    mark();
    render();
    ctx.moved();
    if (other) for (const q of [box, more.parentElement]) if (q) q.scrollTop = 0;
  }
  /** the page with the question; false: not now */
  function open() {
    if (at.on && !at.kind) { ctx.moved(); return true; }
    if (!ctx.may()) return false;
    no += 1;
    ctx.begins('');
    at = { ...none, on: true };
    [like, called, wrong] = [null, '', ''];
    mark(); render(); ctx.moved();
    ctx.files().then((list) => { files = list; if (at.on && !at.kind) drawStart(); }).catch(() => {});
    return true;
  }
  /** a way was taken: its form comes now. false: not now */
  function is(kind, step = 1) {
    if (at.on && at.kind === kind) { if (at.step !== step) to(step); return true; }
    if (!ctx.may()) return false;
    no += 1;
    ctx.begins(kind);
    at = { ...none, on: true, kind, step };
    [like, called, wrong] = [null, '', ''];
    said = { material: '', block: '', held: '' };
    mark(); render(); ctx.moved();
    return true;
  }
  function end(back = false) {
    if (!at.on) return;
    no += 1;
    const was = at;
    at = { ...none };
    mark(); render(); ctx.ends(back, was);
  }
  const cancel = () => { if (ctx.has()) end(true); };
  /** a step back: to the one before, to the question, to the part that was open */
  function back() {
    if (!at.on) return;
    if (at.step > 1) to(at.step - 1); else if (at.kind) open(); else cancel();
  }

  // ------------------------------------------------------------------ the question
  function card([id, name, words, svg], act) {
    const b = button('', act, 'have'), text = el('span');
    b.dataset.way = id;
    text.append(el('b', '', name), el('small', '', words));
    const pic = el('i');
    pic.innerHTML = svg;
    b.append(pic, text);
    return b;
  }
  const tile = (f, act) => { const b = button('', act, `card${like === f ? ' now' : ''}`), pic = el('i', 'pic'); b.title = (f.origin || {}).title || ''; ctx.picture(pic, f); b.append(pic, el('span', '', nameOf(f))); return b; };
  const tiles = (list, act) => { const d = el('div', 'cards'); d.append(...list.map((f) => tile(f, () => act(f)))); return d; };
  function drawStart() {
    const left = ctx.left(), out = [];
    if (left.length) { const d = el('div', 'left'); d.append(...left.map((q) => button(`Go on with ${q.words}`, q.go))); out.push(d); }
    out.push(el('h2', '', 'What do you have?'));
    const ways = el('div', 'ways-in'), help = ctx.assistant();
    ways.append(...WAYS.filter(([id]) => id !== 'idea' || help).map((w) => card(w, () => { if (w[0] === 'like' || w[0] === 'kind') beginLike(w[0] === 'kind'); else ctx.way(w[0]); })));
    out.push(ways);
    if (!help) out.push(el('p', 'dim', 'There is no assistant here, so nobody makes a part from words or a picture.'));
    const end = el('p', 'last');
    end.append(button('Write it in Python', () => ctx.way('python'), 'quiet'), button('Open one from the library', () => ctx.library(), 'quiet'));
    out.push(end);
    if (!ctx.has() && files.length) { const g = groupsOf(files), last = [...ctx.recent(files), ...g.mine, ...g.examples].filter((f, i, all) => all.indexOf(f) === i).slice(0, 6); if (last.length) out.push(el('h3', '', 'Open one you had'), tiles(last, (f) => ctx.open(f.name))); }
    box.replaceChildren(...out);
  }

  // ------------------------------------------------------------------ something like it
  function beginLike(only = false) {
    if (!is('like')) return;
    kinds = only;
    look = '';
    const mine = no;
    ctx.files().then((list) => { files = list; if (mine === no) drawLike(); }).catch(() => { if (mine === no) { wrong = 'The library did not come'; drawLike(); } });
  }
  /** the parts whose sizes come out of tables, in groups; what is typed over them leaves those it is said of */
  function drawKinds(choose) {
    const find = el('input', 'find'), all = el('div', 'kinds'), of = new Map(files.map((f) => [stemOf(f).toLowerCase(), f]));
    Object.assign(find, { value: look, placeholder: 'Find: flange, axle, box, chain', autocomplete: 'off', spellcheck: false });
    find.setAttribute('aria-label', 'Find a kind of part');
    const draw1 = () => {
      const why = notHereFor(look), got = kindsFor(look).map(([group, list]) => [group, list.filter(([id]) => of.has(id))]).filter(([, list]) => list.length);
      all.replaceChildren(...got.flatMap(([group, list]) => {
        const box1 = el('div', 'ways-in');
        box1.append(...list.map(([id, name, words]) => { const f = of.get(id), b = button('', () => choose(f), 'have'), pic = el('i', 'pic'), text = el('span'); ctx.picture(pic, f); text.append(el('b', '', name), el('small', '', words)); b.dataset.usual = id; b.append(pic, text); return b; }));
        return [el('h3', '', group), box1];
      }), ...why.map((t) => el('p', 'verdict', `Not here: ${t}`)), ...(got.length || why.length ? [] : [el('p', 'verdict', KINDS.some(([, list]) => list.some(([id]) => of.has(id))) ? 'None of these is called that. Build it from a block, or look in the library.' : 'The examples they begin from are not in the list of programs here')]));
    };
    find.oninput = () => { look = find.value; draw1(); };
    draw1();
    const not = el('details', 'not-here');
    not.append(el('summary', '', 'What is not here, and why'), ...NOT_HERE.map((t) => el('p', 'dim', t)));
    box.replaceChildren(el('h2', '', 'What kind of part?'), ...(wrong ? [el('p', 'verdict bad', wrong)] : []), find, all, el('p', 'dim', 'Each begins as a finished one that runs. Then you choose its size under Sizes: the rest follows from the tables.'), not);
  }
  function drawLike() {
    const g = groupsOf(files.filter((f) => { const o = f.origin || {}; return !o.other_side && !(o.from || ['gcode']).includes('gcode'); }));
    if (at.step === 1) {
      const choose = (f) => { like = f; called = freeName(stemOf(f), files.map(stemOf)); wrong = ''; fresh2 = true; to(2); fresh2 = false; };
      if (kinds) { drawKinds(choose); return; }
      box.replaceChildren(el('h2', '', 'Which one is it like?'), ...(wrong ? [el('p', 'verdict bad', wrong)] : []), ...(g.mine.length ? [el('h3', '', 'Yours'), tiles(g.mine, choose)] : []), ...(g.examples.length ? [el('h3', '', 'Examples'), tiles(g.examples, choose)] : []));
      return;
    }
    const pic = el('i', 'pic big'), row = el('label', 'called'), q = el('input');
    ctx.picture(pic, like);
    if (fresh2) setTimeout(() => { if (q.isConnected !== false && !(globalThis.matchMedia && matchMedia('(pointer: coarse)').matches)) { q.focus(); q.select(); } }, 0);          // (on a phone the keyboard would hide what it is like)
    Object.assign(q, { value: called, autocomplete: 'off', spellcheck: false, maxLength: 36 });
    q.oninput = () => { called = q.value; };
    q.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); take(); } };
    row.append(el('span', '', 'Name of the new part'), q);
    box.replaceChildren(el('h2', '', `Like ${nameOf(like)}`), pic, row, ...(wrong ? [el('p', 'verdict bad', wrong)] : []), el('p', 'dim', `${nameOf(like)} stays as it is. You get a copy of it: change its sizes, its block and its cuts there.`));
  }
  let fresh2 = false;                 // the page with its name has just come: the name is there to be typed over
  async function take() {
    const name = called.trim().replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
    wrong = !name ? 'It needs a name' : files.some((f) => stemOf(f).toLowerCase() === name.toLowerCase()) ? `${name} is there already: give it another name` : '';
    if (!wrong) wrong = await ctx.copy(like.name, name) || '';
    if (wrong && at.kind === 'like') drawLike();
  }

  // ------------------------------------------------------------------ what is asked and said here of a step
  function drawMore() {
    const idea = at.kind === 'idea' && at.step === 2, last = at.on && at.step === 3 && at.kind !== 'like' && !(at.kind === 'idea' && at.sent);
    more.hidden = !idea && !last;
    if (more.hidden) { more.replaceChildren(); return; }
    if (idea) {
      const row = (label, input) => { const r = el('label', 'two'); r.append(el('span', 'lbl', label), input); return r; };
      const field = (key, hint) => { const q = el('input'); Object.assign(q, { value: said[key], placeholder: hint, autocomplete: 'off' }); q.oninput = () => { said[key] = q.value; }; return q; };
      const held = el('select');
      held.append(...[['', 'The assistant decides'], ['in a vise', 'In a vise'], ['with clamps', 'With clamps']].map(([v, t]) => { const o = el('option', '', t); o.value = v; return o; }));
      held.value = said.held;
      held.onchange = () => { said.held = held.value; };
      more.replaceChildren(el('h2', '', 'The block'), row('Material', field('material', 'as you said, else aluminum')), row('Its size', field('block', 'a little bigger than the part')), row('Held', held), el('p', 'dim', 'Nothing has to be typed here. What you leave out, the assistant works out.'));
      return;
    }
    const name = ctx.name();
    const out = [el('h2', '', 'This will be made'), ...ctx.last().map((t, i) => el('p', i ? '' : 'first', t))];
    if (name) {
      const row = el('label', 'called'), q = el('input');
      Object.assign(q, { value: name.value, placeholder: name.hint, autocomplete: 'off', spellcheck: false, maxLength: 36 });
      q.oninput = () => ctx.name(q.value);
      q.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); ctx.make(); } };
      row.append(el('span', '', 'Name'), q);
      out.push(row);
    }
    more.replaceChildren(...out);
  }

  // ------------------------------------------------------------------ the steps, and Back and Next
  let drawnBar = '';
  function render() {
    bar.hidden = !at.on;
    if (!at.on) { drawnBar = ''; foot.hidden = more.hidden = true; more.replaceChildren(); return; }
    if (!at.kind) drawStart(); else if (at.kind === 'like') drawLike();
    drawMore();
    follow();
  }
  /** what can be pressed now: after each change on its form */
  function follow() {
    if (!at.on) return;
    const names = stepsOf(at.kind), can = ready(), busy = ctx.busy(), key = JSON.stringify([at, can, busy, ctx.has() && ctx.was()]);
    if (key === drawnBar) return;
    drawnBar = key;
    const head = el('div', 'bar'), row = el('div', 'three');
    head.append(el('h2', '', 'New part'), el('span', 'grow'));
    if (ctx.has()) {
      const { name, pic } = ctx.was(), b = button('', cancel, 'back');
      b.title = `${name} is as you left it. What you began here is kept`;
      if (pic) { const i = el('img'); i.src = pic; i.alt = ''; b.append(i); }
      b.append(el('span', '', `Back to ${name}`));
      head.append(b);
    }
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', 'Steps to a new part');
    row.append(...names.map((name, i) => {
      const n = i + 1, done = n < at.step, b = button('', () => { if (at.kind === '' || busy) return; to(n); }, `${n === at.step ? 'now' : ''}${done ? 'done' : ''}`);
      b.append(el('i', '', done ? '\u2713' : String(n)), el('span', '', name));
      b.title = n > at.step && !can ? `First: ${names[0]}` : name;
      b.disabled = n > at.step ? !can || busy : busy;
      if (n === at.step) b.setAttribute('aria-current', 'step');
      return b;
    }));
    bar.replaceChildren(head, row);
    const first = at.step === 1 && !at.kind;
    foot.hidden = first || busy;
    // (at the last step the page's big button makes it, and no other one says the same beside it)
    const next = button(at.kind === 'like' && at.step === 2 ? 'Open it to change' : at.step === 3 ? '' : `Next: ${names[at.step].charAt(0).toLowerCase()}${names[at.step].slice(1)}`, () => to(at.step + 1), 'solid');
    next.disabled = !can;
    foot.replaceChildren(button('Back', back, 'out goes'), el('span', 'grow'), ...(at.kind !== 'like' && at.step === 3 ? [] : [next]));
  }
  return {
    open, is, to, back, end, cancel, render, follow,
    get on() { return at.on; }, get kind() { return at.kind; }, get step() { return at.step; }, get sent() { return at.sent; },
    /** the assistant has it now */
    set sent(v) { at.sent = !!v; if (v) at.step = 3; mark(); render(); },
    /** what was said for the assistant besides the words */
    get said() { return said; },
    /** the page's main button */
    get main() {
      if (at.kind === 'like') return { kind: 'tap', text: 'Open it to change', act: () => to(3), off: !like };
      return { kind: 'tap', text: ctx.busy() ? 'One moment' : 'Make it', act: () => ctx.make(), off: ctx.busy() || !ready() || at.sent };
    },
  };
}
