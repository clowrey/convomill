// next_sheet.js - a sheet metal part goes to a laser shop as well as to the mill: the line on the card that says so, and the page with its flat, its bends, what the shop
// wants to know, and the files. What a part is as sheet metal: sheet_metal.py, run with the part's own Python. Laid flat, checked, written and drawn: sheet_flat.js,
// sheet_check.js, sheet_dxf.js, sheet_drawing.js. Milling goes on beside it, whatever happens here.
import { layFlat, sheetLike, sheetWords, marksOf, usualK, kindOf, kOf } from './sheet_flat.js';
import { checks, said } from './sheet_check.js';
import { dxfOf, nestFlats, usualGap, usualRim, MOST } from './sheet_dxf.js';
import { drawingHtml } from './sheet_drawing.js';
import { stepScript, stepUnits } from '../../planner/read-files/step_design.js';
import { typedLength } from '../../planner/read-program/next_steps.js';
import { MATERIALS as STUFF, labelOf } from '../../planner/speeds-and-feeds/part_materials.js';

const MATERIALS = [['steel', 'Mild steel'], ['stainless', 'Stainless steel'], ['aluminum', 'Aluminum'], ['brass', 'Brass or copper']];
/** the metals to choose from; own: what the part is made of, when it is none of them (its key in part_materials.js): it is never sent off as mild steel without a word */
export const metals = (own) => { const k = own === 'copper' ? 'brass' : own; return { now: k && k in STUFF ? k : 'steel', list: !k || !(k in STUFF) || MATERIALS.some(([q]) => q === k) ? MATERIALS : [...MATERIALS, [k, labelOf(k)]] }; };
const WAYS = [['k', 'K-factor'], ['ba', 'Allowance'], ['bd', 'Deduction']];
/** the end of a script that asks sheet_metal.py: about its part (what is ''), or for the flat as a STEP file. Its names begin with _: they are none of the script's own */
export const asking = (source, what) => `\nimport types as _types, mill as _mill\n_sheet = _types.ModuleType("sheet_metal")\nexec(compile(${JSON.stringify(source)}, "sheet_metal.py", "exec"), _sheet.__dict__)\n${what || '_mill._s.sheet = _sheet.look(_mill._find_part(globals()))'}\n`;
/** the script that makes the flat of these loops, and its STEP file */
export const flatScript = (source, flat) => {
  const loops = flat.loops.map((l) => (l.round ? [{ c: l.round.c, r: l.round.r }] : l.pieces.map((s) => (s.c ? { a: s.a, b: s.b, c: s.c, w: s.w } : { a: s.a, b: s.b }))));
  const all = JSON.stringify(loops);
  return `from build123d import *\nfrom mill import *\n\nunits("${flat.units === 'mm' ? 'mm' : 'inch'}")${asking(source, `_loops = ${all}\npart = _sheet.flat_solid(_loops, ${flat.t})\n_mill._s.sheet = _sheet.flat_step(_loops, ${flat.t}, ${flat.per})`)}`;
};

/** where all points of a part lie as seen from three of its own: the same however it is turned, but not in its mirror image */
function seenFrom(v, of) {
  const at = (i) => [v[3 * i], v[3 * i + 1], v[3 * i + 2]], minus = (p, q) => p.map((x, i) => x - q[i]), dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2], times = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]], unit = (p) => { const n = Math.hypot(...p) || 1; return p.map((x) => x / n); };
  const far = (how) => { let best = 0, d = -1; for (let i = 0; i < v.length / 3; i++) { const e = how(minus(at(i), o)); if (e > d * (1 + 1e-6)) [best, d] = [i, e]; } return best; }, o = at(0);
  const b = of ? of[0] : far((p) => Math.hypot(...p)), x = unit(minus(at(b), o)), c = of ? of[1] : far((p) => Math.hypot(...times(p, x))), z = unit(times(x, minus(at(c), o))), y = times(z, x);
  return { of: [b, c], p: (i) => { const q = minus(at(i), o); return [dot(q, x), dot(q, y), dot(q, z)]; } };
}
/** the same part once more, as a drawing and as its program have it, turned or not. A left hand and a right hand part are two, and so are two with a hole in
 *  another place. With engraving it is asked again: that would lie another way */
export function samePart(a, b) {
  if (!a || !b || a.units !== b.units || a.faces.length !== b.faces.length || a.verts.length !== b.verts.length || Math.abs(a.volume - b.volume) > 1e-6 * a.volume || (a.engravings || []).length || (b.engravings || []).length) return false;
  const p = seenFrom(a.verts), q = seenFrom(b.verts, p.of), near = a.units === 'mm' ? 5e-3 : 2e-4;
  for (let i = 0; i < a.verts.length / 3; i++) { const u = p.p(i), w = q.p(i); if (Math.hypot(u[0] - w[0], u[1] - w[1], u[2] - w[2]) > near) return false; }
  return true;
}
/** a number for the shape itself: a file that was saved again can have the same name and the same length */
const prints = new WeakMap();
function printOf(res) {
  if (!prints.has(res)) { let h = 0x811c9dc5; for (const v of res.verts) h = Math.imul(h ^ Math.round(v * 1e5), 0x01000193); prints.set(res, `${res.verts.length} ${res.volume} ${h >>> 0}`); }
  return prints.get(res);
}
const holesOf = (res) => [...(res.threads || []), ...(res.reams || [])];
/** it was drawn along the axes, so that its box is its size */
function isSquare(look) {
  if (!look.flats) return false;
  const f = look.flats.reduce((a, b) => (b.area > a.area ? b : a)), on = (v) => v.some((x) => Math.abs(x) > 0.99999);
  return on(f.n) && f.edges.some((e) => { if (!e.a || e.c) return false; const d = [e.b[0] - e.a[0], e.b[1] - e.a[1]], L = Math.hypot(...d); return on([0, 1, 2].map((i) => (f.u[i] * d[0] + f.v[i] * d[1]) / L)); });
}

/** card: what the line stands after; ctx: {el, part, keep, say, info, save(name, text, type), source(): the part that is looked at: {key, name, from, script, bytes(): of its STEP file, or null, res, units, material}, or null, asks(): may Python be asked now though nobody pressed anything, may(part): the same of a part that was just made} */
export function createSheet(card, ctx) {
  const { el, part, keep } = ctx, box = el('div');
  box.setAttribute('id', 'sheet-line');
  box.hidden = true;
  card.after(box);
  const css = el('link');
  css.rel = 'stylesheet';
  css.href = new URL('./next_sheet.css', import.meta.url);
  document.querySelector('head').append(css);
  let text = null;                   // the text of sheet_metal.py
  const python = async () => { text ??= (async () => { const r = await fetch(new URL('../../planner/python/sheet_metal.py', import.meta.url)); if (!r.ok) throw new Error('sheet_metal.py is missing'); return r.text(); })().catch((e) => { text = null; throw e; }); return text; };
  const found = new Map();           // key -> {look, box, marks} once it is known, for the last few parts
  const source = () => { const s = ctx.source(); return s && s.res ? { ...s, key: `${s.key} ${printOf(s.res)}` } : s; };
  /** what is known of one goes for the other: but its threads are its own */
  const alsoFor = (src, from) => { const q = found.get(from.key); if (q && q.look) found.set(src.key, { ...q, holes: holesOf(src.res) }); };
  let last = null, now = null, page = null;       // now: the source on the card; page: what the open page shows

  async function ask(src, still = undefined) {
    if (found.has(src.key)) return found.get(src.key);
    const job = (async () => {
      // (it was looked at right when it was built: else it would be built a second time for that)
      const known = part.sheetOf && src.res ? await part.sheetOf(src.res, await python()) : null, r = known ? { ...src.res, sheet: known } : await part.apart(src.script + asking(await python()), await src.bytes(), still);
      if (r.error) throw new Error(r.error);
      if (!r.sheet) throw new Error('Nothing came back about the sheet');
      return { look: r.sheet, box: isSquare(r.sheet) ? [0, 1, 2].map((i) => r.bounds.max[i] - r.bounds.min[i]) : null, marks: marksOf(r), carved: (r.engravings || []).some((e) => e.kind === 'carve'), holes: holesOf(r) };
    })();
    found.set(src.key, job);
    while (found.size > 12) found.delete(found.keys().next().value);
    try { const r = await job; if (found.get(src.key) === job) found.set(src.key, r); return r; } catch (e) { found.delete(src.key); throw e; }
  }
  /** may it be one for a laser? (Flat and thicker than 1/4 in: nobody thinks of one there, and 3 Program has the button for it) */
  const maybe = (res) => { const like = sheetLike(res); return !!like && (like.bent || like.t <= 0.26 * per(res)) ? like : null; };
  part.sheets = (res) => (!res.nest && (!ctx.may || ctx.may(res)) && maybe(res) ? python() : null);
  /** the line under the part's size. A look at the part itself comes first, so that a part which is no sheet costs no Python */
  function render() {
    const src = source();
    if (!src || !src.res) { box.hidden = true; now = null; return; }          // (between a drawing and its program there is none for a moment: the page stays)
    if (now && now.key === src.key && !(now.wrong && now.tries < 4 && Date.now() - now.wrong > 10000)) { box.hidden = !now.words; return; }
    // the program of the drawing that was here has come: the same part, and nothing is asked again
    if (page && page.src.key !== src.key) { if (samePart(page.src.res, src.res)) { alsoFor(src, page.src); page.src = src; if (page.items[0].look) { page.items[0].holes = holesOf(src.res); work(page); } } else close(); }
    if (last && last.key !== src.key && samePart(last.res, src.res)) alsoFor(src, last);
    last = src;
    // (not beside a part that is being made, and not on a phone, where Python would come back for this alone: 3 Program has the button)
    if (ctx.asks && !ctx.asks()) { box.hidden = true; now = null; return; }
    const mine = now = { ...src, words: '', tries: now && now.key === src.key ? now.tries + 1 : 1 }, like = maybe(src.res);
    box.hidden = true;
    if (!like) return;
    ask(src, ctx.asks).then(({ look }) => {
      if (now !== mine) return;
      // a plate with steps or pockets is a part for the mill, and nothing is said here. One with bends says why it can't be laid flat
      if (look.t && !look.bends.length && (look.sunk || []).length) return;
      if (look.t) try { mine.words = sheetWords(look.t, layFlat(look, { units: src.units, material: 'steel' }).bends.length, src.units); } catch (e) { mine.words = 'Bent sheet part'; mine.no = e.message; } else if (look.no && like.bent) { mine.words = 'Bent sheet part'; mine.no = look.no; } else return;
      draw(mine);
    }).catch((e) => { mine.wrong = Date.now(); console.warn('sheet:', e.message); });          // (nothing is made while a program runs: later)
  }
  function draw(mine) {
    const row = el('p', 'sheet-says'), b = el('button', '', 'Drawing for the laser');
    row.append(el('span', '', mine.words));
    if (mine.no) row.append(el('span', 'dim', mine.no)); else { b.title = 'The part laid flat, for a shop that cuts it with a laser and bends it. Milling it stays as it is'; b.onclick = open; row.append(b); }
    box.replaceChildren(row);
    box.hidden = false;
  }

  // ------------------------------------------------------------------ the page
  const kept = () => { try { return JSON.parse(keep.get('bends', '{}')) || {}; } catch { return {}; } };
  const place = (p, look, kind) => `${p.material}|${(look.t / per(p)).toFixed(3)}|${kind}`, per = (p) => (p.units === 'mm' ? 25.4 : 1);
  /** what the shop has said of these bends, kept for the next part of this sheet: lengths are kept in inches */
  function ownOf(p, look) {
    const all = kept(), out = {};
    for (const b of look.bends) { const kind = kindOf(b, per(p)), q = all[place(p, look, kind)]; if (q) out[kind] = q.k ? { k: q.k } : q.ba ? { ba: q.ba * per(p) } : { bd: q.bd * per(p) }; }
    return out;
  }
  async function open() {
    const src = source();
    if (!src) return;
    if (page) close();
    const p = page = { src, name: src.name, units: src.units, material: metals(src.material).now, over: false, items: [{ name: src.name, count: 1 }], gap: '', wide: '', high: '', sheets: [], flat: null, error: '', busy: 'Laying it flat' };
    build(p);
    try {
      const got = await ask(src);
      if (page !== p) return;
      if (!got.look.t) throw new Error(got.look.no || 'It is no sheet part: it has to be one thickness all over, no more than 1/2 in, cut square through');
      Object.assign(p.items[0], got);
      p.busy = '';
    } catch (e) { if (page !== p) return; p.busy = ''; p.error = e.message; }
    settings(p);
    work(p);
  }
  function close() { if (!page) return; page.at.remove(); document.removeEventListener('keydown', escape); page = null; }
  const escape = (e) => { if (e.key === 'Escape' && page) { e.preventDefault(); close(); } };
  function build(p) {
    const at = p.at = el('section'), bar = el('div', 'bar'), b = (text, title, act, cls = '') => { const q = el('button', cls, text); q.title = title; q.onclick = act; bar.append(q); return q; };
    at.setAttribute('id', 'laser');
    at.setAttribute('aria-label', 'Drawing for the laser');
    bar.append(el('h2', '', 'Drawing for the laser'), el('span', 'grow'));
    p.files = [b('Save DXF', 'The flat part at true size, for the laser', () => saveDxf(p), 'solid'), b('Print', 'The page with the bends, to go with the DXF', () => { const w = p.frame.contentWindow; w.focus(); w.print(); }), b('Save as web page', 'The same page as one file (.html), to send', () => ctx.save(`${p.name}_flat.html`, p.html, 'text/html')), b('STEP', 'The flat part as a STEP file', () => saveStep(p))];
    b('Close', 'Back to the part', close, 'quiet');
    p.set = el('div', 'laser-set');
    p.frame = el('iframe');
    p.frame.title = 'The flat part';
    p.frame.onload = () => { try { p.frame.contentDocument.addEventListener('keydown', escape); p.frame.style.height = ''; if (matchMedia('(max-width: 760px)').matches) p.frame.style.height = `${p.frame.contentDocument.documentElement.scrollHeight + 30}px`; } catch { /* it is gone */ } };
    const body = el('div', 'laser-in');
    body.append(p.set, p.frame);
    at.append(bar, body);
    document.getElementById('main').append(at);
    document.addEventListener('keydown', escape);
    settings(p);
    p.files.forEach((q) => { q.disabled = true; });
  }
  const row = (name, ...x) => { const r = el('div', 'two'); r.append(el('span', 'lbl', name), ...x); return r; };
  function choice(label, list, value, change) { const s = el('select'); s.append(...list.map(([v, text]) => { const o = el('option', '', text); o.value = v; return o; })); s.value = value; s.setAttribute('aria-label', label); s.onchange = () => change(s.value); return s; }
  function field(label, value, hint, change) {
    const q = el('input');
    Object.assign(q, { value, placeholder: hint, autocomplete: 'off', spellcheck: false, inputMode: 'decimal' });
    q.setAttribute('aria-label', label);
    q.onfocus = () => q.select();
    q.onchange = () => { q.classList.toggle('bad', change(q.value.trim(), q) === false); };
    return q;
  }
  function settings(p) {
    const list = [], main = p.items[0], unit = p.units === 'mm' ? 'mm' : 'in';
    p.words = el('p', 'verdict', p.busy || p.error || '');
    list.push(p.words);
    if (main.look) {
      const again = () => { settings(p); work(p); };
      list.push(row('Material', choice('Material', metals(p.src.material).list, p.material, (v) => { p.material = v; again(); })));
      const looks = p.items.filter((q) => q.look), kinds = new Map();
      for (const { look } of looks) for (const b of look.bends) { const k = kindOf(b, per(p)); if (!kinds.has(k)) kinds.set(k, { b, look, n: 0 }); kinds.get(k).n += 1; }
      if (kinds.size) {
        list.push(el('h3', '', 'Bends'), el('p', 'dim', 'The bending shop decides how much a bend takes up: ask it for its number. Until then these are usual values.'));
        for (const [kind, { b, look }] of kinds) {
          const all = kept(), q = all[place(p, look, kind)] || {}, way = p.way && p.way[kind] ? p.way[kind] : q.bd !== undefined ? 'bd' : q.ba ? 'ba' : 'k', k = way === 'k' ? 1 : per(p);
          const store = (v) => { const a = kept(), at = place(p, look, kind); if (v === null) delete a[at]; else a[at] = { [way]: v }; keep.set('bends', JSON.stringify(a)); work(p); };
          const two = el('div', 'fields'), usual = usualK(p.material, b.r, look.t);
          two.append(choice(`How the shop says it, ${kind}`, WAYS, way, (v) => { (p.way ||= {})[kind] = v; settings(p); }), field('Its number', q[way] !== undefined ? String(+(q[way] * k).toFixed(4)) : '', way === 'k' ? String(usual) : unit, (v) => {
            if (!v) { store(null); return true; }
            const n = typedLength(v);
            if (!Number.isFinite(n) || n === null || (way === 'k' ? !(n > 0 && n < 1) : way === 'ba' && !(n > 0))) return false;
            const made = way === 'k' ? n : kOf(b, look.t, way === 'ba' ? n : 2 * Math.tan(b.angle * Math.PI / 360) * (b.r + look.t) - n);
            if (!(made > 0 && made < 1)) return false;
            store(n / k);
            return true;
          }));
          list.push(row(`${+b.angle.toFixed(1)}\u00b0, radius ${said(b.r, p.units)}`, two));
        }
      }
      const turn = el('button', 'quiet', 'Seen from the other side');
      turn.title = 'Which side of the sheet lies up on the laser';
      turn.onclick = () => { p.over = !p.over; work(p); };
      list.push(turn, el('h3', '', 'How many'));
      p.items.forEach((q, i) => {
        const r = row(q.name, field(`How many of ${q.name}`, String(q.count), '1', (v) => { const n = Number(v); if (!Number.isInteger(n) || n < (i ? 0 : 1) || n > MOST) return false; if (n) q.count = n; else p.items.splice(i, 1); again(); return true; }));
        r.classList.add('many');
        list.push(r);
      });
      const more = el('button', 'quiet', 'Add another part'), pick = el('input');
      Object.assign(pick, { type: 'file', accept: '.step,.stp', multiple: true, hidden: true });
      more.title = 'STEP files of other parts from the same sheet';
      more.onclick = () => pick.click();
      pick.onchange = () => add(p, [...pick.files]);
      list.push(more, pick);
      if (p.items.reduce((s, q) => s + q.count, 0) > 1) {
        const len = (key, label, hint) => field(label, p[key], hint, (v) => { const n = v ? typedLength(v) : 1; if (!(n > 0)) return false; p[key] = v; work(p); return true; }), size = el('div', 'fields');
        size.append(len('wide', 'Sheet across', 'as needed'), len('high', 'Sheet up', 'as needed'));
        list.push(row(`Between, ${unit}`, len('gap', 'Between two parts', said(usualGap(main.look.t, p.units), p.units))), row(`Sheet, ${unit}`, size));
      }
      if (looks.some((q) => q.look.bends.length || (q.marks || []).length)) list.push(row('In the DXF', choice('In the DXF', [['', 'Cuts and bend lines'], ['1', 'Cuts only']], p.only ? '1' : '', (v) => { p.only = !!v; })));
      p.notes = el('div');
      list.push(p.notes);
    }
    p.set.replaceChildren(...list);
  }
  async function add(p, files) {
    for (const f of files) {
      p.words.textContent = `Reading ${f.name}`;
      try {
        const bytes = await f.arrayBuffer(), text = new TextDecoder('latin1').decode(bytes);
        if (!text.slice(0, 2000).includes('ISO-10303-21')) throw new Error('that is not a STEP file');
        const own = stepUnits(text), name = f.name.replace(/\.(step|stp)$/i, ''), got = await ask({ key: `${f.name} ${f.size} ${f.lastModified} ${p.units}`, script: stepScript({ name: f.name, units: p.units, origin: 'model' }), bytes: async () => bytes, own });
        if (page !== p) return;
        if (!got.look.t) throw new Error(got.look.no || 'it is no sheet part');
        if (Math.abs(got.look.t - p.items[0].look.t) > 2e-3 * per(p)) throw new Error(`it is ${said(got.look.t, p.units)} thick, and this sheet ${said(p.items[0].look.t, p.units)}`);
        p.items.push({ name, count: 1, ...got });
      } catch (e) { if (page !== p) return; ctx.say(`${f.name}: ${e.message}`); }
    }
    settings(p);
    work(p);
  }
  /** all of it once more with what the fields say */
  function work(p) {
    if (page !== p || !p.items[0].look) { if (p.at) p.files.forEach((q) => { q.disabled = true; }); return; }
    p.error = '';
    const total = p.items.reduce((s, q) => s + q.count, 0), num = (v) => (v ? typedLength(v) : 0), wide = num(p.wide), high = num(p.high);
    try {
      p.items.forEach((q, i) => { q.flat = layFlat(q.look, { units: p.units, material: p.material, own: ownOf(p, q.look), marks: q.marks, over: i ? false : p.over }); });
      const t = p.items[0].look.t;
      const laid = total > 1 ? nestFlats(p.items, { units: p.units, gap: num(p.gap) || usualGap(t, p.units), rim: usualRim(p.units), sheet: wide > 0 && high > 0 ? [wide, high] : null }) : { sheets: [], left: [] };
      if (laid.left.length) throw new Error(`${laid.left.map((q) => `${q.n} of ${p.items[q.i].name}`).join(', ')}: too big for a sheet of ${said(wide, p.units)} \u00d7 ${said(high, p.units)}`);
      p.sheets = laid.sheets;
      p.share = laid.share;
    } catch (e) { p.error = e.message; }
    const main = p.items[0], { flat } = main;
    p.files.forEach((q) => { q.disabled = !!p.error; });
    p.frame.hidden = !!p.error;
    p.words.className = `verdict ${p.error ? 'bad' : 'ok'}`;
    p.words.textContent = p.error || `${sheetWords(main.look.t, flat.bends.length, p.units)}. Flat: ${flat.size.map((v) => said(v, p.units)).join(' \u00d7 ')}`;
    if (p.notes) p.notes.replaceChildren();
    if (p.error) return;
    const warnings = p.items.flatMap((q) => checks(q.look, q.flat, p.material).map((x) => (p.items.length > 1 ? `${q.name}: ${x}` : x)));
    if (total > 1 && (wide > 0) !== (high > 0)) warnings.push('The size of the sheet needs both numbers: with one alone it is not used');
    for (const q of p.items) if (q.carved) warnings.push(`${p.items.length > 1 ? `${q.name}: ` : ''}Carved letters or shapes are left out: a laser does not cut a V`);
    if (p.items.some((q) => q.flat.hiddenMarks)) warnings.push('Some engraving is on the other side of the sheet: a laser engraves one side only. That is left out');
    if (warnings.length) p.notes.append(el('p', 'verdict next', `${warnings.length === 1 ? 'One thing' : `${warnings.length} things`} to look at`), ...warnings.map((x) => el('p', 'dim', x)));
    if (p.sheets.length) p.notes.append(el('p', 'dim', `${p.sheets.length === 1 ? 'One sheet' : `${p.sheets.length} sheets`} of ${p.sheets[0].size.map((v) => said(v, p.units)).join(' \u00d7 ')}, ${Math.round(100 * p.share)} % of it used. Parts may lie turned by 90\u00b0: say so if the grain matters.`));
    p.html = drawingHtml({ name: p.name, from: p.src.from, date: new Date().toLocaleDateString(), material: metals(p.src.material).list.find(([k]) => k === p.material)[1], flat, sheet: main.look, holes: main.holes, box: main.box, warnings, count: main.count, sheets: p.sheets, names: p.items.map((q) => q.name), others: p.items.slice(1).map((q) => ({ name: q.name, flat: q.flat, sheet: q.look, holes: q.holes, box: q.box, count: q.count })) });
    if (p.frame.srcdoc !== p.html) p.frame.srcdoc = p.html;
  }
  function saveDxf(p) {
    const { flat, look } = p.items[0], bends = [...new Set(p.items.flatMap((q) => q.flat.bends.map((b) => `${+b.angle.toFixed(1)} deg, inside radius ${said(b.r, p.units)}, K-factor ${b.k.toFixed(3)}`)))], notes = [`Thickness ${said(look.t, p.units)}, ${MATERIALS.find(([k]) => k === p.material)[1]}`, ...bends.map((x) => `Bends of ${x}`)];
    if (!p.sheets.length) { ctx.save(`${p.name}_flat.dxf`, dxfOf([{ flat }], { units: p.units, notes, only: p.only }), 'application/dxf'); return; }
    p.sheets.forEach((s, i) => ctx.save(`${p.name}_sheet${p.sheets.length > 1 ? i + 1 : ''}.dxf`, dxfOf(s.places, { units: p.units, only: p.only, notes: [...notes, `Sheet ${s.size.map((v) => said(v, p.units)).join(' x ')}`] }), 'application/dxf'));
    if (p.sheets.length > 1) ctx.info(`${p.sheets.length} files, one for each sheet`);
  }
  async function saveStep(p) {
    const b = p.files[3], { flat } = p.items[0];
    b.disabled = true;
    try {
      const r = await part.apart(flatScript(await python(), flat), null);
      if (r.error) throw new Error(r.error);
      if (Math.abs(r.sheet.volume - flat.area * flat.t) > 1e-4 * flat.area * flat.t) throw new Error('It did not come out right');
      ctx.save(`${p.name}_flat.step`, r.sheet.step, 'model/step');
    } catch (e) { ctx.say(`No STEP file: ${e.message}`); }
    b.disabled = false;
  }
  return { render, open, close, get shown() { return !!page; } };
}
