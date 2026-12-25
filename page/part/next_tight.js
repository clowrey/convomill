// next_tight.js - "Sizes that must be right": what a size may be off is typed here, and the program holds it (part_tight.js). Under it, when somebody wants that:
// the stop to measure before the last cuts, what was measured there, and at the end the report. What is typed goes into the part's Python (tight_text.js).
import { typedWithin, tightSaid, sayTight, sizesOfList, rowsOf, isGood, reportHtml, fromProbe } from '../../planner/tight-sizes/tight_text.js';
import { machineSays } from '../../planner/tight-sizes/part_tight.js';
import { typedLength } from '../../planner/read-program/next_steps.js';

/** ctx: {el, keep, part, sizes, program(), covered(), busy(), changed(): something is typed, report({title, file, html}): shows it, stem(): the program's name, checks(): what "Check the machine" has found, a promise} */
export function createTight(box, ctx) {
  const { el, part } = ctx;
  let key = '', items = [], rows = [], now = { all: '', sizes: new Map() }, list = null;
  let said = new Map(), stop = null, got = new Map(), open = false, asked = null, sized, machine = null, wrong = '';        // said: 'all' or 'hole 0.5' -> the text, where it is another one now; got: a line's key -> the text in its field
  // (the part's own unit: its Python says it)
  const mm = () => !/^units\(["'](?:in|inch|inches)["']\)/im.test(part.script || ''), k = () => (mm() ? 25.4 : 1), show = (v) => (v * k()).toFixed(mm() ? 3 : 4), unit = () => (mm() ? 'mm' : 'in');
  const store = () => `tight ${ctx.stem()}`, inches = (text) => { const v = typedLength(text || ''); return v === null ? null : v / k(); };
  const first = () => !!(list && list.stop), last = () => !!(list && list.last);

  async function load() {
    const p = ctx.program();
    await part.known().catch(() => {});
    if (p !== ctx.program()) return;
    const own = p && part.title === p.title && !part.spec && !(part.cam || {}).nest && part.cuts && (part.cuts.cuts || []).length, next = own ? JSON.stringify([p.title, p.version, part.cuts, part.script]) : '';
    if (next === key) { render(); return; }
    key = next; said = new Map(); stop = null; sized = undefined; asked = null; wrong = '';
    list = own ? part.cuts.tight || null : null;
    items = own ? sizesOfList(part.cuts, part.own && part.own.bounds, mm()) : [];
    now = own ? tightSaid(part.script) : { all: '', sizes: new Map() };
    rows = rowsOf(list);
    // what was measured stays with the program's name: at the stop, and at the end
    let kept = {};
    try { kept = JSON.parse(ctx.keep.get(store(), '{}')); } catch { /* somebody else's */ }
    got = new Map(Object.entries((kept || {})[first() ? 'first' : 'end'] || {}).filter(([id]) => rows.some((r) => r.key === id)));
    if (rows.some((r) => r.how !== 'cut') && !machine && ctx.checks) { machine = {}; ctx.checks().then((m) => { machine = m || {}; render(); }).catch(() => {}); }
    render();
  }
  function remember() {
    let kept = {};
    try { kept = JSON.parse(ctx.keep.get(store(), '{}')) || {}; } catch { /* anew */ }
    kept[first() ? 'first' : 'end'] = Object.fromEntries(got);
    if (first()) delete kept.end;
    ctx.keep.set(store(), JSON.stringify(kept));
  }
  /** what is changed here, together with what the list of cuts has (cuts: its choices(), or null): {cam, script(s)}, or null */
  function choices(cuts) {
    // (another size of the part itself: what was measured was of the old one, and all of it is cut again)
    if (last() && sized === undefined && (cuts || said.size || ctx.sizes.typed)) return { cam: { ...(cuts ? cuts.cam : {}), sized: null }, script: (s) => (cuts ? cuts.script(s) : s) };
    const bad = [...said.values()].some((t) => (typedWithin(t) || {}).wrong), cam = { ...(stop === null ? {} : { measure: stop, sized: null }), ...(sized === undefined ? {} : { sized }) };
    if (bad || (!said.size && !Object.keys(cam).length)) return cuts;
    const mine = (s) => [...said].reduce((t, [id, text]) => { const [what, size] = id.split(' '); return sayTight(t, what, size, text); }, s);
    // (with other tolerances what was measured before counts for nothing)
    return { cam: { ...(cuts ? cuts.cam : {}), ...(said.size ? { sized: null } : {}), ...cam }, script: (s) => mine(cuts ? cuts.script(s) : s) };
  }
  const dirty = () => said.size > 0 || stop !== null;
  const make = () => ctx.sizes.make();
  function say(id, text, was) { if (text.trim() === was) said.delete(id); else said.set(id, text); under(); ctx.changed(); }

  const foot = el('div', 'said');
  function under() {
    const out = [], bad = [...said.values()].map((t) => (typedWithin(t) || {}).wrong).find(Boolean);
    if (bad) out.push(el('p', 'verdict bad', bad));
    if (wrong) out.push(el('p', 'verdict bad', wrong));
    if (dirty()) {
      const bar = el('div', 'extras'), b = el('button', 'solid', 'Make it'), back = el('button', 'quiet', 'Leave it as it was');
      b.disabled = !!bad || ctx.busy(); back.disabled = ctx.busy();
      b.onclick = make;
      back.onclick = () => { said = new Map(); stop = null; asked = null; render(); ctx.changed(); };
      bar.append(b, back);
      out.push(bar);
    }
    foot.replaceChildren(...out);
  }
  function field(label, value, act, hint, name = label) {
    const row = el('label', 'size'), q = el('input');
    Object.assign(q, { value, autocomplete: 'off', spellcheck: false, placeholder: hint });
    q.setAttribute('aria-label', name);
    q.oninput = () => act(q.value);
    q.onkeydown = (e) => { if (e.key === 'Enter' && dirty()) make(); };
    row.append(el('span', '', label), q);
    return row;
  }
  /** sizes that the part itself says, and nobody has typed here: of its STEP file, or of a ready-made shape in it */
  const ofPart = () => rows.filter((r) => (r.step || r.own) && ![...now.sizes.keys()].some((id) => { const [what, size] = id.split(' '); return what === r.kind && Math.abs(size - r.size * k()) < 0.0006 * k(); }));
  /** what may be off, size by size */
  function typing(d) {
    d.append(field('All sizes, unless said otherwise, ±', said.get('all') ?? now.all, (t) => say('all', t, now.all), mm() ? '0.1' : '0.005'));
    const held = new Set([...now.sizes.keys(), ...[...said.keys()].filter((id) => id !== 'all'), ...(asked ? [asked] : [])]), drawn = new Map(ofPart().map((r) => [`${r.kind} ${+(r.size * k()).toFixed(mm() ? 3 : 4)}`, r.said]));
    for (const id of drawn.keys()) held.add(id);
    for (const id of held) {
      const [what, size] = id.split(' '), it = items.find((q) => q.what === what && Math.abs(q.size - size) < 0.0006 * k()), was = now.sizes.get(id) || '', words = it ? it.words : `${what.charAt(0).toUpperCase()}${what.slice(1)} ${size}`;
      const row = field(`${it && it.n > 1 ? `${it.n} × ` : ''}${words}`, said.get(id) ?? was, (t) => say(id, t, was), drawn.has(id) && !was ? `${drawn.get(id)}, drawn` : 'H7, 0.001 or +0.001 0', `${words} may be off by`), mine = rows.filter((r) => r.own && r.kind === what && Math.abs(r.size * k() - size) < 0.0006 * k());
      row.classList.toggle('new', said.has(id));
      d.append(row);
      if (said.has(id) || !mine.length) continue;
      const r = mine[0], tells = [`${show(r.size + r.lo)} to ${show(r.size + r.hi)} ${unit()}${r.how === 'ream' ? ', reamed' : r.how === 'finish' ? ', with a light last cut' : ''}`, r.why && `It may not come out so: ${r.why}`, machineSays(r, machine, (v) => `${show(v)} ${unit()}`)].filter(Boolean);
      d.append(...tells.map((t, i) => el('p', i ? 'amber' : 'dim', t)));
    }
    const free = items.filter((q) => !held.has(`${q.what} ${q.size}`));
    if (free.length) {
      const q = el('select'), row = el('div', 'size'), opt = (v, t) => { const o = el('option', '', t); o.value = v; return o; };
      q.setAttribute('aria-label', 'Hold one closer');
      q.append(opt('', 'Choose a size'), ...free.map((s) => opt(`${s.what} ${s.size}`, `${s.n > 1 ? `${s.n} × ` : ''}${s.words}`)));
      q.onchange = () => { if (!q.value) return; asked = q.value; render(); const f = [...box.querySelectorAll('input')].find((x) => (x.getAttribute('aria-label') || '').startsWith((items.find((s) => `${s.what} ${s.size}` === asked) || {}).words)); if (f && f.focus) f.focus(); };
      row.append(el('span', '', 'Hold one closer'), q);
      d.append(row);
    }
    if (list && (list.mayStop || list.stop) && !last()) {
      const row = el('label', 'keep'), c = el('input');
      c.type = 'checkbox';
      c.checked = stop ?? !!list.stop;
      c.onchange = () => { stop = c.checked === !!list.stop ? null : c.checked; under(); ctx.changed(); };
      row.append(c, el('span', '', 'Stop before the last cuts, to measure'));
      d.append(row);
    }
  }
  /** what was measured, at the stop or at the end */
  function measuring(d) {
    const some = first() ? rows.filter((r) => r.how === 'finish' && Number.isFinite(r.first)) : rows.filter((r) => r.own || r.how !== 'cut'), all = some.length ? some : rows.slice(0, 12), words = el('div', 'said');
    if (!all.length) return;
    d.append(el('h3', '', first() ? 'At the stop' : 'When it is cut'), el('p', 'dim', first() ? 'The program ends with a little left on. Clean the part, measure it where it is clamped, and type what you find. What you leave open is cut as planned.' : 'Type what you measured, for the report.'));
    const tell = () => {
      const out = [];
      if (!first()) for (const r of all) { const v = inches(got.get(r.key)); if (v !== null && !isGood(r, v)) out.push(el('p', 'verdict bad', `${r.what} ${show(r.size)}: ${show(v)} is not between ${show(r.size + r.lo)} and ${show(r.size + r.hi)}`)); }
      const n = all.filter((r) => inches(got.get(r.key)) !== null).length;
      if (n && !out.length && !first()) out.push(el('p', 'verdict ok', n === all.length ? 'All of them are good' : `${n} of ${all.length} measured, and good`));
      words.replaceChildren(...out);
    };
    for (const r of all) d.append(field(`${r.what} ${show(r.size)}${r.n > 1 ? `, one of ${r.n}` : ''}${first() ? `: ${show(r.first)} now` : ''}`, got.get(r.key) || '', (t) => { if (t.trim()) got.set(r.key, t.trim()); else got.delete(r.key); remember(); tell(); }, 'Measured', `${r.what} ${show(r.size)}, measured`));
    const bar = el('div', 'extras'), b = el('button', first() ? 'solid' : '', first() ? 'Make the last cuts' : 'Size report');
    b.disabled = ctx.busy();
    b.onclick = first() ? lastCuts : report;
    bar.append(b);
    d.append(words, bar);
    tell();
  }
  function lastCuts() {
    const out = {};
    for (const r of rows) { const v = inches(got.get(r.key)); if (r.how === 'finish') (out[r.id] ||= [])[r.i] = v; }
    for (const id of Object.keys(out)) out[id] = Array.from(out[id], (v) => v ?? null);
    sized = out;
    ctx.changed();
    return make();
  }
  function whole() { sized = null; ctx.changed(); return make(); }
  function report() {
    const mine = rows.map((r) => ({ ...r, got: inches(got.get(r.key)) })), html = () => reportHtml({ name: ctx.stem(), date: new Date().toLocaleDateString(), rows: mine, mm: mm() });
    ctx.report({ title: 'Size report', file: `${ctx.stem()}_sizes.html`, html });
  }
  function render() {
    box.hidden = !key || ctx.covered();
    if (box.hidden) { box.replaceChildren(); return; }
    const d = el('details', 'lie'), held = now.sizes.size + new Set(ofPart().map((r) => `${r.kind} ${r.size}`)).size;
    d.open = open || first() || last();
    d.ontoggle = () => { open = d.open; };
    d.append(el('summary', '', `Sizes that must be right${held ? `, ${held}` : ''}`));
    if (last()) {
      const bar = el('div', 'extras'), b = el('button', '', 'All of it again, for the next part');
      b.disabled = ctx.busy(); b.onclick = whole;
      bar.append(b);
      d.append(el('p', '', 'This program has only the last cuts, for the part that is clamped now. Zero stays as it is.'), bar);
    } else typing(d);
    d.append(foot);
    if (!dirty()) measuring(d);
    under();
    box.replaceChildren(d);
  }
  return {
    load, render, choices,
    get dirty() { return dirty(); },
    /** what is typed and not made, for next_waiting.js */
    waiting: { get: () => (dirty() ? { said: [...said], stop } : null), put(v) {
      if (!key) return !v;
      [said, stop] = [new Map(v ? v.said : []), v ? v.stop : null];
      if (v) open = true;
      render();
      ctx.changed();
      return true;
    } },
    /** what the probe has measured; true: there is something here for it */
    take(all) {
      const mine = fromProbe(first() ? rows.filter((r) => r.how === 'finish') : rows, all, mm());
      for (const [id, v] of mine) got.set(id, show(v));
      if (mine.size) { remember(); open = true; render(); if (box.scrollIntoView) box.scrollIntoView({ block: 'center' }); }
      return mine.size > 0;
    },
    wants: () => rows.length > 0,
    /** the check of a program that is only one half of the work: r: how the cut differs from the part; null: it is not one */
    judge: (r) => (!first() && !last() ? null : r && r.gouge ? { ok: false, text: `cuts ${show(r.gouge)} too deep`, show: true } : { ok: null, text: first() ? 'It stops before the last cuts: measure the part then, and type it under Cuts, Sizes that must be right' : 'Only the last cuts: the part is clamped as it was, and zero stays' }),
    /** for the setup sheet: [{what, size}] */
    toCheck: () => rows.filter((r) => r.own).map((r) => ({ what: `${r.what}${r.n > 1 ? `, ${r.n} of them` : ''}, ${r.said}`, size: `${show(r.size + r.lo)} to ${show(r.size + r.hi)}` })),
  };
}
/** what "Check the machine" has found that bears on sizes: {repeat, lost: [x, y]}, inches. results: the newest first */
export function machineOf(results) {
  const of = (kind) => ['X', 'Y'].map((a) => (results || []).find((r) => r.kind === kind && r.axis === a)).filter((r) => r && Number.isFinite(r.value)).map((r) => Math.abs(r.value)), again = of('again'), lost = of('lost');
  return { ...(again.length ? { repeat: Math.max(...again) } : {}), ...(lost.length ? { lost } : {}) };
}
