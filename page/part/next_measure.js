// next_measure.js - "Measured" on the card of the loaded part: type what a size came out at, and the page says how big the cutter really
// is, writes that into the tool table and makes the program again with it. A worn or reground cutter, or one that gives way a little,
// is put right this way without anybody counting. The sums: measurable() and trueSize() in part_cuts.js.
import { measurable, trueSize } from '../../planner/read-program/part_cuts.js';
import { typedLength } from '../../planner/read-program/next_steps.js';

/** ctx: {el, part, sizes, program(), mm(): the program's unit, tools(): the table {units, tools}, toolName(n), post, took(tools), settled(): the page has read all that this changes, plate(): measurable() for a plate with several parts, info, idle(), covered()} */
export function createMeasure(box, ctx) {
  const { el, part, sizes } = ctx;
  let key = '', rows = [], got = new Map(), open = false, wrong = '', busy = false, count = 0;          // count: so many rows of the list are its own, the others were measured with the probe
  const k = () => (ctx.mm() ? 25.4 : 1), show = (v) => (v * k()).toFixed(ctx.mm() ? 2 : 4);

  /** the program or its part has changed */
  async function load() {
    const p = ctx.program();
    await part.known().catch(() => {});
    if (p !== ctx.program()) return;
    const own = part.own, now = JSON.stringify([p && p.title, p && p.version, own && own.bounds, part.cuts && part.cuts.cuts]);
    if (now !== key) { key = now; rows = own && part.title === p.title ? (part.made && part.made.laid ? ctx.plate() : measurable(part.cuts, own.bounds)) : []; count = rows.length; got = new Map(); wrong = ''; }
    render();
  }
  /** what is typed, by tool: [{tool, d: in the table's unit, now: what it is there, by, why, rows}] */
  function said() {
    const table = ctx.tools(), t1 = table.units === 'mm' ? 25.4 : 1, by = new Map();
    for (const [i, text] of got) {
      const v = typedLength(text);
      if (v === null || !rows[i]) continue;
      const r = rows[i];
      if (!by.has(r.tool)) by.set(r.tool, []);
      by.get(r.tool).push({ want: r.want, got: v / k(), outside: r.outside, keys: r.keys });
    }
    return [...by].map(([tool, list]) => { const t = table.tools.find((q) => q.tool === tool); return t ? { tool, now: t.diameter, row: t, list, ...trueSize(list.map((q) => ({ want: q.want * t1, got: q.got * t1, outside: q.outside })), t.diameter, 1 / t1) } : null; }).filter(Boolean);
  }
  const unit = () => (ctx.tools().units === 'mm' ? 'mm' : 'in'), places = () => (ctx.tools().units === 'mm' ? 3 : 4), same = (q) => Math.abs(q.by) < (ctx.tools().units === 'mm' ? 0.004 : 0.00015);
  const foot = el('div', 'said');
  function under() {
    const out = [], all = said();
    for (const q of all) {
      if (q.why) out.push(el('p', 'verdict bad', q.why));
      else if (same(q)) out.push(el('p', 'verdict ok', `T${q.tool} is as big as the tool table says`));
      else out.push(el('p', 'dim', `T${q.tool}, ${ctx.toolName(q.tool)}, cuts as if it were ${q.d.toFixed(places())} ${unit()}, not ${(+q.now).toFixed(places())}`));
    }
    if (wrong) out.push(el('p', 'verdict bad', wrong));
    const put = all.filter((q) => !q.why && !same(q));
    if (put.length) {
      const bar = el('div', 'extras'), b = el('button', 'solid', busy ? 'One moment' : 'Make it again with that');
      b.title = 'Writes this diameter into the tool table';
      b.disabled = busy || sizes.busy || sizes.dirty;
      b.onclick = () => correct(put);
      bar.append(b);
      out.push(bar);
    }
    foot.replaceChildren(...out);
  }
  async function correct(put) {
    if (busy) return;
    if (!ctx.idle()) { wrong = 'A program is running: do this when it has ended'; under(); return; }
    busy = true; wrong = ''; under();
    const keep = {};
    try {
      for (const q of put) {
        const d = +q.d.toFixed(places() + 1), r = await ctx.post('/api/tools', { action: 'update', orig_tool: q.tool, tool: q.tool, pocket: q.row.pocket, diameter: d, z_offset: q.row.z_offset, comment: q.row.comment, measured: true });
        if (r.tools) ctx.took(r.tools);
        if (!r.ok) throw new Error(r.message || 'The tool table was not changed');
        for (const c of (part.cuts || {}).cuts || []) if (c.tool === q.tool && !c.skip) keep[c.key] = q.tool;
      }
      // the page reads the program anew after a change in the table: it is made again only then
      await ctx.settled();
      await part.newTools();
      busy = false;
      got = new Map();
      await sizes.again(keep);
      ctx.info(`T${put.map((q) => q.tool).join(', T')} has its true diameter in the tool table now`);
    } catch (e) { busy = false; wrong = e.message; under(); }
  }
  function render() {
    box.hidden = !rows.length || ctx.covered();
    if (box.hidden) { box.replaceChildren(); return; }
    if (box.dataset.of === key && box.firstChild && got.size) { under(); return; }
    box.dataset.of = key;
    const d = el('details', 'lie');
    d.open = open;
    d.ontoggle = () => { open = d.open; };
    d.append(el('summary', '', 'Measured, and it is a little off'), el('p', 'dim', 'Type what you measured. The page works out how big the cutter really is.'));
    rows.forEach((r, i) => {
      if (i >= 12 && i < count) return;
      const row = el('label', 'size'), q = el('input');
      Object.assign(q, { value: got.get(i) || '', inputMode: 'decimal', autocomplete: 'off', placeholder: 'Measured' });
      q.oninput = () => { if (q.value.trim()) got.set(i, q.value.trim()); else got.delete(i); wrong = ''; under(); };
      row.append(el('span', '', `${r.what}: ${show(r.want)}`), q);
      d.append(row);
    });
    d.append(foot);
    under();
    box.replaceChildren(d);
  }
  /** what the touch probe has measured (next_inspect.js): [{what, want, got, tool, keys, outside}], inches. It stands in the fields as if it had been typed */
  function take(list) {
    rows = rows.slice(0, count);
    got = new Map();
    for (const { got: v, ...r } of list) { got.set(rows.length, show(v)); rows.push(r); }
    open = true; wrong = '';
    delete box.dataset.of;
    render();
    if (box.scrollIntoView) box.scrollIntoView({ block: 'center' });
  }
  return { load, render, take };
}
