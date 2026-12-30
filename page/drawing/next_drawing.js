// next_drawing.js - "Drawing", beside the setup sheet in 3 Program: the dimensioned drawing of the part, over the 3D view. A size is moved by dragging it, a tap picks one to
// leave out, another one is added between two edges, notes are written; all of that is kept with the part (part_drawing.py). Printed or kept as PDF through the browser,
// saved as SVG, PNG, JPG and DXF, and turned into the measuring report. The drawing is worked out in draw_views.js, draw_sizes.js and draw_layout.js, its files are made in draw_out.js.
import { usual as usualOf } from '../../planner/usual.js';
import { solidOf } from '../../planner/make-drawings/draw_views.js';
import { layDrawing, PAGES, scaleWords } from '../../planner/make-drawings/draw_layout.js';
import { svgOf, dxfOfDrawing, pageHtml, reportLines, reportHtml } from '../../planner/make-drawings/draw_out.js';
import { pickAt, sizeBetween } from '../../planner/make-drawings/draw_pick.js';
import { setupFrame } from '../../planner/part_geom.js';
import { labelOf } from '../../planner/speeds-and-feeds/part_materials.js';
import { pictureButtons } from './next_pictures.js';
import { svgPicture } from './picture_draw.js';
import { DRAWING_DOTS, pictureName } from './picture_file.js';
import { shownName } from '../library/program_list.js';

/** a number for a part that has none: 'bearing_seal_housing' -> 'BSH-01' */
export function numberFor(name) {
  const words = String(name || '').toUpperCase().match(/[A-Z]+/g) || [], short = words.length > 1 ? words.map((w) => w[0]).join('').slice(0, 5) : (words[0] || 'P').slice(0, 3);
  return `${short}-01`;
}
/** what stands in the title block until somebody says it */
const madeUp = (name) => ({ number: numberFor(name), rev: usualOf('drawing', 'rev'), finish: usualOf('drawing', 'finish'), drawn: usualOf('drawing', 'drawn') });
const WORDS = [['name', 'Name'], ['number', 'Number'], ['rev', 'Revision'], ['material', 'Material'], ['finish', 'Finish'], ['tolerance', 'Unless given otherwise'], ['drawn', 'Drawn by'], ['date', 'Date']];
const CHOICES = { units: ['inch', 'mm', 'both'], from: ['zero', 'corner', 'middle'], angle: ['third', 'first'] }, SCALES = [10, 5, 4, 2, 1, 1 / 2, 1 / 4, 1 / 5, 1 / 8, 1 / 10, 1 / 20];
const isNo = (v) => typeof v === 'number' && Number.isFinite(v), isWord = (v, most) => typeof v === 'string' && v.length <= most, pair = (v, most = 5000) => Array.isArray(v) && v.length === 2 && v.every((x) => isNo(x) && Math.abs(x) < most);
/** what was kept of a drawing, with nothing in it but what one can have: it may come out of somebody else's file */
export function cleanDrawing(q) {
  const k = q && typeof q === 'object' && !Array.isArray(q) ? q : {}, out = { title: {}, out: [], moved: {}, added: [], notes: [] }, some = (v) => (Array.isArray(v) ? v : []);
  for (const [f] of WORDS) if (k.title && isWord(k.title[f], 200)) out.title[f] = k.title[f];
  out.out = some(k.out).filter((v) => isWord(v, 200)).slice(0, 500);
  for (const [id, v] of Object.entries(k.moved && typeof k.moved === 'object' ? k.moved : {}).slice(0, 500)) if (isWord(id, 200) && id !== '__proto__' && pair(v)) out.moved[id] = v;
  for (const v of some(k.added).slice(0, 200)) {
    if (!v || !isWord(v.id, 40) || !['top', 'bottom', 'front', 'back', 'left', 'right'].includes(v.view)) continue;
    if (v.kind === 'dist' && [0, 1, 2].includes(v.axis) && isNo(v.a) && isNo(v.b) && pair(v.oa) && pair(v.ob)) out.added.push({ id: v.id, kind: 'dist', view: v.view, axis: v.axis, a: v.a, b: v.b, oa: v.oa, ob: v.ob });
    else if (v.kind === 'note' && isNo(v.r) && v.r > 0 && v.at && v.at[0] && some(v.at[0].p).length === 3 && v.at[0].p.every(isNo)) out.added.push({ id: v.id, kind: 'note', of: 'radius', view: v.view, full: !!v.full, r: v.r, at: [{ p: v.at[0].p, r: v.r, ...(some(v.at[0].turn).length === 3 && v.at[0].turn.every(isNo) ? { turn: v.at[0].turn } : {}) }] });
  }
  for (const v of some(k.notes).slice(0, 100)) if (v && isWord(v.id, 40) && isWord(v.text, 1000) && v.text.trim()) out.notes.push({ id: v.id, text: v.text, ...(pair(v.at) ? { at: v.at } : {}) });
  for (const [f, list] of Object.entries(CHOICES)) if (list.includes(k[f])) out[f] = k[f];
  if (k.page in PAGES && Object.hasOwn(PAGES, k.page)) out.page = k.page;
  if (isNo(k.scale) && k.scale >= 0.001 && k.scale <= 100) out.scale = k.scale;
  for (const f of ['hidden', 'section']) if (k[f] === false) out[f] = false;
  return out;
}
/** the tolerance nobody has asked to be another one: the same that the probe's sizes are held against (next_inspect.js) */
export const usualTolerance = (units) => (units === 'mm' ? '± 0.1 mm, angles ± 1°' : units === 'both' ? '± .005 [0.1], angles ± 1°' : '± .005, angles ± 1°');
/** how far off a size may be by those words, in inches; 0: they don't say it */
export function withinOf(words, units) { const m = /(?:±|\+\/-|\+-)\s*(\d*[.,]?\d+)/.exec(String(words || '')); return m ? Number(m[1].replace(',', '.')) / (units === 'mm' ? 25.4 : 1) : 0; }

/** What the probe has measured in a setup, as the drawing has it, or [] when that setup stands otherwise than the drawing counts. got: {setup, rows} of next_inspect.js */
export function measuredFor(part, got) {
  if (!got || !got.setup || !got.rows) return [];
  const [p, q] = [got.setup, part.setups[0]].map((s) => setupFrame(s, part.bounds)), k = part.units === 'mm' ? 1 / 25.4 : 1;
  if (p.rows.some((r, i) => r.some((v, j) => v !== q.rows[i][j]))) return [];
  const by = [0, 1].map((i) => (p.zero[i] - q.zero[i]) * k);
  return got.rows.map((r) => ({ ...r, at: r.at.map((v, i) => v + by[i]) }));
}

/** ctx: {el, keep, say, info, save(name, text, type), get(url), post(url, body), source(): the loaded program's part {title, name, res, material}, or null, measured(): next_inspect.js's {setup, rows} or null} */
export function createDrawing(ctx) {
  const { el } = ctx;
  let page = null;                   // {src, solid, o: what is kept, d: the drawing, picked: the size that is marked, mode: '' | 'add', first, report, at, ...}
  const css = el('link');
  css.rel = 'stylesheet';
  css.href = new URL('./next_drawing.css', import.meta.url);
  document.querySelector('head').append(css);

  const today = () => new Date().toLocaleDateString(), heads = () => String(ctx.keep.get('drawing-head', '')).split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 4);
  const unitsOf = (p) => p.o.units || (p.src.res.units === 'mm' ? 'mm' : 'inch');
  const titleOf = (p) => ({ name: shownName(p.src.name), material: p.src.material ? labelOf(p.src.material) : '', date: today(), tolerance: usualTolerance(unitsOf(p)), ...madeUp(p.src.name), ...Object.fromEntries(Object.entries(p.o.title).map(([k, v]) => [k, /^none$/i.test(v) ? '' : v])), head: p.head.length ? p.head : [usualOf('paper', 'shop')] });

  async function open(report = false) {
    const src = ctx.source();
    if (!src || !src.res) { ctx.say('There is no part behind this program to draw'); return; }
    close();
    const p = page = { src, o: cleanDrawing(null), head: heads(), report, mode: '', picked: '', undo: [] };
    build(p);
    try {
      const [kept, shop, papers] = await Promise.all([ctx.get('/api/part'), ctx.get('/api/shop').catch(() => null), ctx.get('/api/papers').catch(() => null)]), own = (papers && papers.head) || {};
      if (page !== p) return;
      if (kept && kept.title === src.title) p.o = cleanDrawing(kept.drawing);
      // (what the shop puts over its papers, when it has said so for all of them)
      if (shop && Array.isArray(shop.head) && shop.head.some((x) => typeof x === 'string' && x.trim())) { p.head = shop.head.filter((x) => typeof x === 'string'); p.shopHead = true; }
      else if (!p.head.length && own.name) p.head = [own.name, ...[own.address, own.contact].filter(Boolean).flatMap((t) => t.split('\n'))].slice(0, 4);          // (as on its quotes)
    } catch { /* then as it comes */ }
    if (page !== p) return;
    await new Promise((ok) => { setTimeout(ok, 0); });                  // (so that "Drawing it" is seen meanwhile)
    if (page !== p) return;
    try { p.solid = solidOf(src.res); } catch (e) { console.error(e); p.error = `It could not be drawn: ${e.message}`; }
    settings(p);
    work(p);
  }
  function close() { if (!page) return; page.at.remove(); document.removeEventListener('keydown', escape); page = null; }
  const escape = (e) => { if (e.key !== 'Escape' || !page) return; e.preventDefault(); if (page.mode || page.picked) { page.mode = ''; page.first = null; pick(page, ''); show(page); } else close(); };
  /** another program was loaded, or this one made again: the page is not about it any more */
  const follow = () => { if (!page) return; const now = ctx.source(); if (!now || now.title !== page.src.title) close(); else if (now.res && now.res !== page.src.res) open(page.report); };

  function build(p) {
    const at = p.at = el('section'), bar = el('div', 'bar'), b = (text, title, act, cls = '') => { const q = el('button', cls, text); q.title = title; q.onclick = act; bar.append(q); return q; };
    at.setAttribute('id', 'drawing');
    at.setAttribute('aria-label', 'Drawing');
    p.heading = el('h2', '', 'Drawing');
    bar.append(p.heading, el('span', 'grow'));
    p.files = [b('Print or PDF', 'The browser prints it, or keeps it as a PDF file. Choose "Actual size" there to measure on the paper', () => print(p), 'solid'), b('SVG', 'The drawing as a picture that stays sharp', () => ctx.save(`${p.src.name}_drawing.svg`, svgOf(p.d), 'image/svg+xml')), b('DXF', 'For a CAD program: the views at true size, each kind of line on a layer of its own', () => ctx.save(`${p.src.name}_drawing.dxf`, dxfOfDrawing(p.d), 'application/dxf'))];
    p.pictures = pictureButtons({ el, say: ctx.say, info: ctx.info, save: ctx.save, make: async (type) => {
      const { d, src } = p, rev = titleOf(p).rev, q = await svgPicture(svgOf(d), d.page.w / 25.4, d.page.h / 25.4, DRAWING_DOTS, type);
      return [{ ...q, name: pictureName(src.name, 'drawing', type, { rev }) }];
    } });
    p.pictures.able(false);
    bar.append(...p.pictures.buttons);
    p.other = b('Measuring report', 'The same drawing with its sizes numbered, and a list with a column for what is measured', () => { p.report = !p.report; p.mode = ''; pick(p, ''); settings(p); work(p); });
    b('Close', 'Back to the part', close, 'out');
    const body = el('div', 'drawing-in');
    p.set = el('div', 'drawing-set');
    p.paper = el('div', 'drawing-paper');
    p.paper.append(el('p', 'dim', 'Drawing it'));
    body.append(p.set, p.paper);
    at.append(bar, body);
    document.getElementById('main').append(at);
    document.addEventListener('keydown', escape);
    p.files.forEach((q) => { q.disabled = true; });
  }

  // ------------------------------------------------------------------ what stands beside it
  const row = (name, ...x) => { const r = el('div', 'two'); r.append(el('span', 'lbl', name), ...x); return r; };
  function choice(label, list, value, change) { const s = el('select'); s.append(...list.map(([v, text]) => { const o = el('option', '', text); o.value = v; return o; })); s.value = value; s.setAttribute('aria-label', label); s.onchange = () => change(s.value); return row(label, s); }
  function field(label, value, hint, change) { const q = el('input'); Object.assign(q, { value, placeholder: hint, autocomplete: 'off', spellcheck: false, maxLength: 200 }); q.setAttribute('aria-label', label); q.onchange = () => change(q.value.trim()); return row(label, q); }
  const quiet = (text, act) => { const b = el('button', 'quiet', text); b.onclick = act; return b; };
  function settings(p) {
    if (page !== p) return;
    const list = [], { o } = p, set = (k, v, usual) => { if (v === usual || v === '') delete o[k]; else o[k] = v; changed(p); settings(p); };
    p.words = el('p', 'verdict', p.error || '');
    verdict(p);
    p.tools = el('div', 'drawing-tools');
    list.push(p.words, p.tools);
    if (p.error) { p.set.replaceChildren(...list); return; }
    const usual = titleOf({ ...p, o: { ...o, title: {} } }), made = madeUp(p.src.name);
    list.push(el('p', 'dim', 'What is grey is made up, until you type your own. "none" leaves it out.'));
    for (const [k, label] of WORDS) list.push(field(label, o.title[k] ?? (made[k] ? '' : usual[k]) ?? '', made[k] || '', (v) => { if (v === (usual[k] ?? '') || (!v && made[k])) delete o.title[k]; else o.title[k] = v; changed(p); }));
    list.push(el('h3', '', 'How it is drawn'),
      choice('Sizes in', [['inch', 'Inches'], ['mm', 'Millimetres'], ['both', 'Inches [mm]']], unitsOf(p), (v) => set('units', v, p.src.res.units === 'mm' ? 'mm' : 'inch')),
      choice('Count from', [['zero', "The part's zero"], ['corner', 'A corner'], ['middle', 'The middle']], o.from || 'zero', (v) => set('from', v, 'zero')),
      choice('Views', [['third', 'Third angle (US)'], ['first', 'First angle (Europe)']], o.angle || 'third', (v) => set('angle', v, 'third')),
      choice('Page', [['', 'As it needs'], ...Object.entries(PAGES).map(([k, q]) => [k, q.name])], o.page || '', (v) => set('page', v)),
      choice('Scale', [['', 'As it fits'], ...SCALES.map((s) => [String(s), scaleWords(s)])], o.scale ? String(o.scale) : '', (v) => set('scale', v && Number(v))),
      choice('Hidden edges', [['1', 'Shown'], ['', 'Not shown']], o.hidden === false ? '' : '1', (v) => { if (v) delete o.hidden; else o.hidden = false; changed(p); }),
      choice('Section', [['1', 'Where it helps'], ['', 'None']], o.section === false ? '' : '1', (v) => { if (v) delete o.section; else o.section = false; changed(p); }));
    if (!p.shopHead) {
      const head = el('textarea');
      Object.assign(head, { value: p.head.join('\n'), rows: 3, placeholder: `${usualOf('paper', 'shop')}\nStreet and place\nPhone`, maxLength: 300 });
      head.setAttribute('aria-label', 'Your shop');
      head.onchange = () => { ctx.keep.set('drawing-head', head.value); p.head = heads(); work(p); };
      list.push(el('h3', '', 'Your shop'), head, el('p', 'dim', 'Kept in this browser, for every drawing.'));
    }
    if (o.out.length) {
      list.push(el('h3', '', 'Left out'));
      for (const id of o.out) { const q = el('div', 'drawing-out'); q.append(el('span', '', p.named && p.named.get(id) ? p.named.get(id) : id), quiet('Bring back', () => { o.out = o.out.filter((x) => x !== id); changed(p); settings(p); })); list.push(q); }
    }
    if (Object.keys(o.moved).length || o.out.length || o.added.length || o.notes.length) list.push(quiet('Take back all changes to the sizes', () => { Object.assign(o, { moved: {}, out: [], added: [], notes: [] }); pick(p, ''); changed(p); settings(p); }));
    p.set.replaceChildren(...list);
    tools(p);
  }
  /** what can be done with the size that is picked, or with none */
  function tools(p) {
    if (!p.tools) return;
    const list = [], { o } = p, item = p.picked && p.d && p.d.items.find((q) => q.id === p.picked), note = item && o.notes.find((q) => q.id === item.id), own = item && o.added.some((q) => q.id === item.id);
    if (p.report) list.push(el('p', 'dim', 'Sizes are moved, left out and added on the drawing itself.'));
    else if (p.mode === 'add') list.push(el('p', '', p.first ? 'Now the other edge. The same one again: its length, or how wide a circle is.' : 'Tap the first edge or circle.'), quiet('Never mind', () => { p.mode = ''; p.first = null; show(p); tools(p); }));
    else if (note) {
      const t = el('textarea');
      Object.assign(t, { value: note.text, rows: 3, maxLength: 1000 });
      t.setAttribute('aria-label', 'The note');
      t.onchange = () => { if (!t.value.trim()) { o.notes = o.notes.filter((q) => q !== note); pick(p, ''); } else note.text = t.value; changed(p); };
      list.push(t, quiet('Take it away', () => { o.notes = o.notes.filter((q) => q !== note); delete o.moved[note.id]; pick(p, ''); changed(p); }));
      p.writing = t;
    } else if (item) {
      list.push(el('p', '', nameOf(p, item.id)), el('p', 'dim', 'Drag it to move it.'));
      if (!item.tag) list.push(quiet(own ? 'Take it away' : 'Leave it out', () => { if (own) o.added = o.added.filter((q) => q.id !== item.id); else o.out.push(item.id); delete o.moved[item.id]; pick(p, ''); changed(p); settings(p); }));
      if (o.moved[item.id]) list.push(quiet('Back to where it was', () => { delete o.moved[item.id]; changed(p); }));
    } else {
      const add = el('button', '', 'Add a size'), write = el('button', '', 'Write a note');
      add.title = 'Between two edges or circles of one view';
      add.onclick = () => { p.mode = 'add'; p.first = null; pick(p, ''); };
      write.onclick = () => { const id = newId(p, 'note'); o.notes.push({ id, text: 'Note' }); changed(p); pick(p, id); if (p.writing) { p.writing.focus(); p.writing.select(); } };
      const bar = el('div', 'extras');
      bar.append(add, write);
      list.push(bar, el('p', 'dim', 'Drag a size to move it. Tap it to leave it out.'));
    }
    p.tools.replaceChildren(...list);
  }
  const newId = (p, kind) => { const used = new Set([...p.o.added, ...p.o.notes].map((q) => q.id)); let n = 1; while (used.has(`${kind} ${n}`)) n += 1; return `${kind} ${n}`; };
  const nameOf = (p, id) => { const q = p.d.sizes.all.find((x) => x.id === id); return !q ? id.replace(/^tag /, '') : q.kind === 'row' ? `The places along ${'XYZ'[q.axis]}` : (q.lines || [q.text]).join(', ').replace(/↧/g, 'deep ').replace(/⌴/g, 'counterbore ').replace(/⌵/g, 'countersink '); };

  // ------------------------------------------------------------------ the drawing
  function work(p) {
    if (page !== p || p.error) return;
    try {
      p.d = layDrawing(p.solid, { ...p.o, title: titleOf(p), report: p.report });
      p.wrong = p.d ? '' : 'It does not fit on this page at this scale. Choose a bigger page, or let the page and the scale come by themselves';
    } catch (e) { console.error(e); p.d = null; p.wrong = `It could not be drawn: ${e.message}`; }
    p.named = new Map(p.d ? p.d.sizes.all.map((q) => [q.id, nameOf(p, q.id)]) : []);
    verdict(p);
    p.files.forEach((q) => { q.disabled = !p.d; });
    if (p.files[1]) p.files[1].hidden = p.files[2].hidden = p.report;
    p.pictures.able(!!p.d); p.pictures.show(!p.report); p.pictures.forget();
    p.heading.textContent = p.report ? 'Measuring report' : 'Drawing';
    p.other.textContent = p.report ? 'Back to the drawing' : 'Measuring report';
    show(p);
    tools(p);
  }
  /** the line over the fields: page and scale, or what is wrong */
  function verdict(p) {
    if (p.error || (!p.d && !p.wrong)) return;
    p.words.className = `verdict${p.wrong ? ' bad' : ''}`;
    p.words.textContent = p.wrong || `${p.d.page.name}, scale ${scaleWords(p.d.scale)}${p.d.small ? '. No usual page is big enough for it: this is a large one' : ''}`;
  }
  function report(p) {
    const t = titleOf(p), lines = reportLines(p.d, measuredFor(p.src.res, ctx.measured ? ctx.measured() : null));
    return reportHtml(p.d, lines, { name: t.name, number: t.number, date: t.date, tolerance: t.tolerance, within: withinOf(t.tolerance, unitsOf(p)) });
  }
  function show(p) {
    if (page !== p) return;
    if (!p.d) { p.paper.replaceChildren(); return; }
    if (p.report) {
      const f = el('iframe');
      f.title = 'Measuring report';
      f.srcdoc = report(p);
      p.paper.replaceChildren(f);
      return;
    }
    p.paper.innerHTML = svgOf(p.d, true);
    const svg = p.paper.querySelector('svg');
    svg.setAttribute('class', `sheet edit${p.mode ? ' adding' : ''}`);
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', `Drawing of ${titleOf(p).name}`);
    svg.removeAttribute('width');
    svg.removeAttribute('height');
    svg.onpointerdown = (e) => down(p, svg, e);
    mark(p);
  }
  function mark(p) {
    for (const g of p.paper.querySelectorAll('.item')) g.classList[g.getAttribute('data-id') === p.picked ? 'add' : 'remove']('picked');
    for (const old of p.paper.querySelectorAll('.edge-dot')) old.remove();
    if (p.first) { const dot = el('span', 'edge-dot'); Object.assign(dot.style, { left: `${100 * p.first.paper[0] / p.d.page.w}%`, top: `${100 * (1 - p.first.paper[1] / p.d.page.h)}%` }); p.paper.append(dot); }
  }
  function pick(p, id) { p.picked = id; p.writing = null; if (p.d && !p.report) mark(p); tools(p); const svg = p.paper.querySelector('svg'); if (svg && !p.report) svg.setAttribute('class', `sheet edit${p.mode ? ' adding' : ''}`); }
  /** a place on the screen as millimetres on the paper */
  const onPaper = (p, svg, e) => { const r = svg.getBoundingClientRect(); return [(e.clientX - r.left) / (r.width || 1) * p.d.page.w, (1 - (e.clientY - r.top) / (r.height || 1)) * p.d.page.h]; };
  function down(p, svg, e) {
    if (e.button) return;
    const from = onPaper(p, svg, e), screen = svg.getBoundingClientRect(), mm = p.d.page.w / (screen.width || 1);
    if (p.mode === 'add') {
      e.preventDefault();
      const hit = pickAt(p.solid, p.d, from, Math.max(2.5, 14 * mm));
      if (!hit) { ctx.say('There is no edge there. Tap a line or a circle of a view'); return; }
      if (!p.first) { p.first = hit; mark(p); tools(p); return; }
      const got = sizeBetween(p.first, hit, { items: p.d.sizes.items });
      p.first = null;
      if (got.why) { ctx.say(got.why); mark(p); tools(p); return; }
      const id = newId(p, 'added');
      p.mode = '';
      p.o.added.push({ id, ...got.size });
      changed(p);
      pick(p, id);
      return;
    }
    const g = e.target && e.target.closest ? e.target.closest('.item') : null, id = g ? g.getAttribute('data-id') : '';
    if (!id) { if (p.picked) pick(p, ''); return; }
    e.preventDefault();
    if (svg.setPointerCapture && e.pointerId !== undefined) svg.setPointerCapture(e.pointerId);
    pick(p, id);
    let by = null;
    svg.onpointermove = (m) => {
      const at = onPaper(p, svg, m), d = [at[0] - from[0], at[1] - from[1]];
      if (!by && Math.hypot(...d) < 5 * mm) return;             // (a tap is not steady)
      by = d;
      g.setAttribute('transform', `translate(${d[0].toFixed(2)} ${(-d[1]).toFixed(2)})`);
    };
    const end = (keepIt) => {
      svg.onpointermove = svg.onpointerup = svg.onpointercancel = null;
      if (!by || !keepIt) { g.removeAttribute('transform'); return; }
      const note = p.o.notes.find((q) => q.id === id), was = p.o.moved[id] || [0, 0], block = p.d.blocks.find((b) => b.name === id), to = (v) => Math.round(v * 100) / 100;
      if (note) note.at = [to((note.at || block.at)[0] + by[0]), to((note.at || block.at)[1] + by[1])]; else p.o.moved[id] = [to(was[0] + by[0]), to(was[1] + by[1])];
      changed(p);
      pick(p, id);
    };
    svg.onpointerup = () => end(true);
    svg.onpointercancel = () => end(false);
  }

  // ------------------------------------------------------------------ kept, printed
  function changed(p) {
    work(p);
    clearTimeout(p.wait);
    p.wait = setTimeout(() => keepIt(p), 500);
  }
  async function keepIt(p) {
    const r = await ctx.post('/api/part', { title: p.src.title, drawing: p.o }).catch((e) => ({ ok: false, message: e.message }));
    if (!r || !r.ok) ctx.say(`The drawing's changes are not kept: ${(r && r.message) || 'no answer'}`);
  }
  function print(p) {
    const f = el('iframe'), html = p.report ? report(p) : pageHtml(p.d, `${p.src.name} drawing`);
    f.className = 'drawing-print';
    f.srcdoc = html;
    f.onload = () => { f.contentWindow.focus(); f.contentWindow.print(); setTimeout(() => f.remove(), 60000); };
    document.body.append(f);
  }
  return { open, close, follow, get shown() { return !!page; } };
}
