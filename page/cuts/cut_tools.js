// cut_tools.js - at the top of 2 Cuts: the tools this program takes, in the order they go in, each with its colour, its name, how many cuts it makes and for how long. A press on one
// shows its cuts: strong in the view and in the list below, the others faint; pressed again, all of them. Tests: test_cut_tools.mjs.

/** used: the tools' numbers in the order of the program; cuts: [{cut: {tool, skip}, minutes}] of the list; time(n): minutes of all its moves -> [{tool, cuts: how many, minutes}] */
export function toolsOfCuts(used, cuts, time) {
  return used.map((tool) => ({ tool, cuts: cuts.filter((r) => r.cut.tool === tool && !r.cut.skip).length, minutes: time(tool) }));
}
const plural = (n) => `${n} cut${n === 1 ? '' : 's'}`;

/**
 * box: an element over the list. list: the element with the cuts, each with data-tool.
 * ctx: {el, used(), cuts(), time(n), name(n), colour(n), clock(minutes), lines(n): the program's lines of that tool, mark(lines): [] none, open: {get(), set(v)}}
 */
export function createCutTools(box, list, ctx) {
  const { el } = ctx;
  let mine = 0;
  /** the list below, as it is drawn now */
  function faint() {
    list.classList.toggle('of-tool', !!mine);
    for (const d of list.querySelectorAll('[data-tool]')) d.classList.toggle('mine', Number(d.dataset.tool) === mine);
  }
  function pick(n) {
    mine = mine === n ? 0 : n;
    render();
    ctx.mark(mine ? ctx.lines(mine) : []);
    const first = mine && list.querySelector('.mine');
    if (first) first.scrollIntoView({ block: 'nearest' });
  }
  function render() {
    const all = toolsOfCuts(ctx.used(), ctx.cuts(), ctx.time);
    if (mine && !all.some((q) => q.tool === mine)) mine = 0;
    box.hidden = !all.length;
    if (box.hidden) { box.replaceChildren(); faint(); return; }
    const d = el('details', 'lie tools');
    d.open = ctx.open.get();
    d.ontoggle = () => ctx.open.set(d.open);
    d.append(el('summary', '', all.length === 1 ? 'One tool' : `${all.length} tools`));
    for (const q of all) {
      const b = el('button', `tool${q.tool === mine ? ' on' : ''}`), dot = el('i'), name = el('span', '', ctx.name(q.tool));
      b.type = 'button'; b.title = q.tool === mine ? 'Show all cuts again' : 'Show its cuts'; b.setAttribute('aria-pressed', q.tool === mine); b.onclick = () => pick(q.tool);
      dot.style.background = ctx.colour(q.tool);
      if (q.cuts) name.append(el('small', '', plural(q.cuts)));
      b.append(dot, el('b', '', `T${q.tool}`), name, el('span', 'dim', ctx.clock(q.minutes)));
      d.append(b);
    }
    box.replaceChildren(d);
    faint();
  }
  return { render, get picked() { return mine; }, faint };
}
