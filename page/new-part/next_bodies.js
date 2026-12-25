// next_bodies.js - a STEP file with several parts in it, an assembly: under the card of a program that is made from it they are listed, each with a program of
// its own to open or to make, and all that are missing one after the other. What is in the file: _bodies() in mill.py.
const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
const stemOf = (name) => String(name || '').replace(/\.[^.]*$/, '');

/** which body of its file a script takes: 1 is the largest */
export const bodySaid = (script) => Number((/^part = step\([^)\n]*\bbody=(\d+)/m.exec(String(script)) || [])[1] || 1);
/** how it is called on the page: as in the drawing, else by its number */
export const bodyName = (q) => q.name || `Part ${q.n}`;
export const bodySize = (q, units) => `${q.size.map((v) => String(+v.toFixed(units === 'mm' ? 1 : 3))).join(' \u00d7 ')} ${units === 'mm' ? 'mm' : 'in'}`;

/** The list: bodies: mill.py's; now: the one that is loaded; file: the drawing's name, mark: which one of that name; programs: the catalog's items.
 *  -> [{n, name, says: its size and how many of it, state: 'here' | 'there' | 'none', file: the program that is there}] */
export function bodyRows({ bodies, units, now, file, mark = '', programs }) {
  const made = new Map();
  for (const p of [...programs].sort((a, b) => a.mtime - b.mtime)) { const o = p.origin || {}; if (o.step && same(o.step, file) && (!mark || !o.mark || o.mark === mark) && !o.other_side && !o.based) made.set(o.body || 1, p.name); }
  return (bodies || []).map((q) => ({ n: q.n, name: bodyName(q), says: `${bodySize(q, units)}${q.count > 1 ? `, ${q.count} of it` : ''}`, count: q.count, state: q.n === now ? 'here' : made.has(q.n) ? 'there' : 'none', file: made.get(q.n) || '' }));
}

/** ctx: {el, part, program(), covered(), busy(), open(file), make([{n, name}]): programs for these, several(n): so many of the loaded one at a time; null: it is made that way */
export function createBodies(box, ctx) {
  const { el, part } = ctx;
  let programs = [], no = 0, open = true;
  const here = () => { const p = ctx.program(), o = (p && p.origin) || {}; return o.step && !o.other_side && part.made && (part.made.bodies || []).length > 1 && same(stemOf(part.title), stemOf(p.file || p.title)) ? { file: o.step, mark: o.mark, now: bodySaid(part.script) } : null; };
  const rows = () => { const at = here(); return at ? bodyRows({ ...at, bodies: part.made.bodies, units: part.made.units, programs }) : []; };
  async function load() {
    const mine = (no += 1);
    if (here()) { const r = await fetch('/api/catalog').then((q) => q.json()).catch(() => null); if (mine !== no) return; if (r) programs = r.items || []; }
    render();
  }
  function render() {
    const list = ctx.covered() ? [] : rows();
    box.hidden = !list.length;
    if (box.hidden) { box.replaceChildren(); return; }
    const d = el('details', 'lie sides'), busy = ctx.busy(), missing = list.filter((r) => r.state === 'none');
    d.open = open;
    d.ontoggle = () => { open = d.open; };
    d.append(el('summary', '', `${list.length} parts in this file`));
    for (const r of list) {
      const row = el('div', 'side');
      row.append(el('b', '', r.name), el('span', 'dim', r.state === 'here' ? `This one. ${r.says}` : r.says));
      if (r.state !== 'here') {
        const b = el('button', '', r.state === 'there' ? 'Open' : 'Make it');
        b.title = r.state === 'there' ? stemOf(r.file) : 'A program for this part';
        b.disabled = busy;
        b.onclick = () => (r.state === 'there' ? ctx.open(r.file) : ctx.make([r]));
        row.append(b);
      } else if (r.count > 1 && ctx.several()) {
        const b = el('button', 'quiet', `${r.count} at a time`);
        b.title = 'Out of one plate, or in several vises';
        b.disabled = busy;
        b.onclick = () => ctx.several()(r.count);
        row.append(b);
      }
      d.append(row);
    }
    if (missing.length > 1) {
      const bar = el('div', 'extras'), b = el('button', 'solid', 'Make all of them');
      b.title = 'A program for each part that has none, one after the other';
      b.disabled = busy;
      b.onclick = () => ctx.make(missing);
      bar.append(b);
      d.append(bar);
    }
    box.replaceChildren(d);
  }
  return { load, render };
}
