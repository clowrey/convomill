// next_copies.js - "How many" on the card of the loaded part: several of it out of one plate or in several vises. Another number
// makes the program again (several() in next_sizes.js). How they lie and what is refused: part_copies.js.
import { askedCopies, saysCopies } from '../../planner/several-parts/part_copies.js';
import { typedLength, longTime } from '../../planner/read-program/next_steps.js';

/** ctx: {el, part, sizes, program(), block(), mm(), idle(), covered(): something else is on the card, minutes(): of the whole program, changed(): something was typed here, others(): begins a plate with this part and different ones (next_nest.js)} */
export function createCopies(box, ctx) {
  const { el, part, sizes } = ctx;
  let key = '', d = null, open = false, errors = [], loadNo = 0;
  const k = () => (ctx.mm() ? 1 / 25.4 : 1), show = (v) => (v ? String(+(v / k()).toFixed(ctx.mm() ? 3 : 4)) : '');         // (as fine as the program has it: what is shown is used again)
  const oneSize = () => { const b = part.own && part.own.bounds; return b ? [b.max[0] - b.min[0], b.max[1] - b.min[1]] : null; };       // null: the part is not made yet
  /** what the program was made with, as the fields have it */
  function fields(c) {
    const wp = ctx.block(), wide = c && c.given && wp ? [0, 1].map((a) => show(wp.max[a] - wp.min[a])) : ['', ''], vises = c && c.way === 'vises' && !c.wcs;
    return { count: String(c ? c.count : 1), way: !c || c.way === 'plate' ? 'plate' : c.wcs ? 'zeros' : 'vises', nx: c ? String(c.nx) : '', ny: c ? String(c.ny) : '', gapX: c ? show(c.gapX) : '', gapY: c ? show(c.gapY) : '',
      stepX: vises && c.nx > 1 ? show(c.stepX) : '', stepY: vises && c.ny > 1 ? show(c.stepY) : '', plateX: wide[0], plateY: wide[1] };
  }
  const now = () => part.cam.copies || null, changed = () => !!d && !(d.count === '1' && !now()) && JSON.stringify(d) !== JSON.stringify(fields(now()));
  /** a part whose Python is known can be made again; its other side only in vises: a plate is gone by then */
  const can = () => { const p = ctx.program(); return !!(p && p.title && part.title === p.title && part.script && p.origin && !(p.origin.from || []).includes('gcode')); };
  const second = () => !!((ctx.program() || {}).origin || {}).other_side;

  /** the program that is loaded has arrived */
  async function load() {
    const no = (loadNo += 1), p = ctx.program();
    await part.known().catch(() => {});
    if (no !== loadNo || p !== ctx.program()) return;
    const at = JSON.stringify([p && p.title, p && p.version, now()]);
    if (at !== key) { key = at; d = fields(now()); if (!now() && second()) d.way = 'vises'; errors = []; }
    render();
  }
  function render() {
    box.hidden = !d || !can() || ctx.covered();
    if (box.hidden || box.contains(document.activeElement) && /INPUT/.test(document.activeElement.tagName) && box.dataset.of === key) { if (!box.hidden) foot(); return; }
    box.dataset.of = key;
    const c = now(), all = el('details', 'lie'), many = Number(d.count) > 1;
    all.open = open;
    all.ontoggle = () => { open = all.open; };
    all.append(el('summary', '', `How many: ${saysCopies(c)}`));
    const row = (name, ...x) => { const r = el('div', 'two'); r.append(el('span', 'lbl', name), ...x); all.append(r); };
    const field = (id, label, hint = '') => {
      const q = el('input');
      Object.assign(q, { value: d[id], placeholder: hint, autocomplete: 'off', spellcheck: false, inputMode: /count|nx|ny/.test(id) ? 'numeric' : 'decimal' });
      q.dataset.id = id;
      q.setAttribute('aria-label', label);
      q.oninput = () => {
        const was = Number(d.count) > 1;
        d[id] = q.value.trim();
        // so many of them lie another way: what is not typed follows
        for (const o of { count: ['nx', 'ny'], nx: ['ny'], ny: ['nx'] }[id] || []) { d[o] = ''; const f = box.querySelector(`[data-id="${o}"]`); if (f) f.value = ''; }
        errors = []; q.classList.remove('bad'); foot(); if (ctx.changed) ctx.changed(); if (id === 'count' && was !== Number(d.count) > 1) again(id);
      };
      q.onfocus = () => q.select();
      q.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); make(); } };
      return q;
    };
    const pair = (a, b) => { const t = el('div', 'fields'); t.append(a, b); return t; };
    row('How many', field('count', 'How many of this part'));
    if (many) {
      const way = el('select'), ways = [...(second() ? [] : [['plate', 'From one plate']]), ['vises', 'In vises, a fixed distance apart'], ['zeros', 'In vises, each with its own zero']];
      way.append(...ways.map(([v, text]) => { const o = el('option', '', text); o.value = v; return o; }));
      way.value = d.way;
      way.setAttribute('aria-label', 'How they are held');
      way.onchange = () => { d.way = way.value; errors = []; again(); if (ctx.changed) ctx.changed(); };
      row('Held', way);
      if (d.way !== 'zeros') row('Across, deep', pair(field('nx', 'Across', 'as it fits'), field('ny', 'Deep', 'as it fits')));
      const unit = ctx.mm() ? 'mm' : 'in', plate = c && c.way === 'plate' ? c : null, size = oneSize();
      if (d.way === 'plate') {
        row(`Between them, ${unit}`, pair(field('gapX', 'Between them in X', plate && size ? show(plate.stepX - size[0]) : 'X'), field('gapY', 'Between them in Y', plate && size ? show(plate.stepY - size[1]) : 'Y')));
        const wp = plate && ctx.block();
        row(`The plate, ${unit}`, pair(field('plateX', 'The plate in X', wp ? show(wp.max[0] - wp.min[0]) : 'X'), field('plateY', 'The plate in Y', wp ? show(wp.max[1] - wp.min[1]) : 'Y')));
      } else if (d.way === 'vises') row(`From one to the next, ${unit}`, pair(field('stepX', 'From one vise to the next in X', 'X'), field('stepY', 'From one vise to the next in Y', 'Y')));
    }
    if (ctx.others && !c && !second()) { const b = el('button', 'quiet', 'With other parts in one plate'); b.title = 'Different parts out of one plate, with one program'; b.onclick = ctx.others; all.append(b); }
    all.append(under);
    foot();
    box.replaceChildren(all);
  }
  /** drawn anew though somebody types in it: with that field in use again */
  function again(id) {
    box.dataset.of = '';
    render();
    const q = id && box.querySelector(`[data-id="${id}"]`);
    if (q) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
  }
  const under = el('div', 'foot');
  let doing = '';            // what is being made. How far it is stands over all sections (next_doing.js)
  function foot() {
    if (doing) {
      under.replaceChildren(el('p', 'verdict wait', doing));
      return;
    }
    const rows = errors.map((x) => el('p', 'verdict bad', x)), bar = el('div', 'extras'), n = Number(d.count);
    const hints = { plate: 'Rows and columns with one slot between them. What is left empty is worked out.', vises: 'The same program again for every vise. They have to be alike, and as far apart as you type.', zeros: 'Set X, Y and Z zero in every vise: G54 for the first, G55 for the second, and so on.' };
    if (!errors.length && n > 1 && changed()) rows.push(el('p', 'dim', hints[d.way]));
    if (changed()) {
      const b = el('button', 'solid', n > 1 ? `Make ${n} at a time` : 'Make one at a time');
      b.disabled = sizes.busy || sizes.dirty;
      b.onclick = make;
      const no = el('button', 'quiet', 'Leave it as it was');
      no.onclick = () => { d = fields(now()); errors = []; again(); if (ctx.changed) ctx.changed(); };
      bar.append(b, no);
    }
    rows.push(bar);
    under.replaceChildren(...rows);
  }
  async function make() {
    if (!changed() || sizes.busy || sizes.dirty) return;
    if (!oneSize()) { doing = 'Making the part'; foot(); await part.ensure().catch(() => {}); doing = ''; foot(); }
    if (!ctx.idle()) { errors = ['A program is running: do this when it has ended']; foot(); return; }
    const q = askedCopies(d, k(), typedLength, oneSize() || [1, 1]);
    for (const f of box.querySelectorAll('input')) f.classList.toggle('bad', q.wrong.includes(f.dataset.id));
    if (q.wrong.length) { errors = ['Type numbers, such as 6 parts and 1.25 or 1 1/4 between them']; foot(); return; }
    if (document.activeElement && box.contains(document.activeElement)) document.activeElement.blur();
    sizes.several(q.copies, q.plate, (now, wrong) => { [doing, open] = [now, true]; if (wrong.length) errors = wrong; foot(); });
  }
  return {
    load, render, make,
    /** what is typed and not made yet, or null (next_waiting.js) */
    waiting: { get: () => (can() && changed() ? { ...d } : null), put(v) {
      if (!d || !can()) return !v;
      d = { ...fields(now()), ...v };
      errors = [];
      if (v) open = true;
      if (!box.hidden) again();
      if (ctx.changed) ctx.changed();
      return true;
    } },
    get now() { return now(); },
    /** another number, or another way of holding them, is typed and not made yet: what its button says, or '' */
    get waits() { return !box.hidden && can() && changed() ? (Number(d.count) > 1 ? `Make ${Number(d.count)} at a time` : 'Make one at a time') : ''; },
    /** how far the vises are from each other, for the one who puts them there */
    apart() { const c = now(), u = ctx.mm() ? 'mm' : 'in'; return c && c.way === 'vises' && !c.wcs ? [c.nx > 1 ? `${show(c.stepX)} ${u} in X` : '', c.ny > 1 ? `${show(c.stepY)} ${u} in Y` : ''].filter(Boolean).join(' and ').replace(/^(?=.)/, ', from one to the next ') : ''; },
    /** the part of the open program can be made again, and its fields are there */
    get ready() { const p = ctx.program(); return !!d && can() && JSON.parse(key || '[]')[0] === p.title; },
    /** the field is there with so many in it: how they are held is still to be said, or it is way */
    want(n, way = '') { if (!d || !can()) return; d.count = String(n); if (way) d.way = way; open = true; errors = []; again('count'); box.scrollIntoView({ block: 'nearest' }); if (ctx.changed) ctx.changed(); },
    /** ' (12 minutes a part)' */
    perPart: () => (now() && can() ? ` (${longTime(ctx.minutes() / now().count)} a part)` : ''),
  };
}
