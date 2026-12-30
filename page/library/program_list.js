// program_list.js - the list of programs as somebody wants to see it: their own first, then the examples as cards with a picture, and all others that came
// with the page behind one line. Searching, or one kind only, is the plain list (renderCatalog() in page.js). Tests: test_program_list.mjs.

/** the examples that show most, in this order; the others follow by their names */
export const BEST = ['first_cut', 'first_cut_mm', 'bearing_seal_housing', 'gearbox_cover', 'electronics_box', 'hydraulic_manifold', 'compass_rose', 'stepped_cube', 'star_knob', 'heat_exchanger_plate', 'sensor_mount', 'bicycle_stem', 'pump_cover', 'drone_frame', 'dished_tray', 'enclosure', 'pipe_flange', 'spur_gear', 'sprocket', 'bearing_housing', 'belt_pulley', 'shaft_coupling', 'motor_plate', 'port_manifold', 'front_panel', 'motor_mount', 'spindle_plate', 'heat_sink', 'bearing_block', 'angle_gauge', 'name_plate'];
export const stemOf = (f) => f.name.replace(/\.[^.]+$/, '');
/** a project's name as people write it: electronics_box.ngc: Electronics box. The file keeps its own */
export const shownName = (name) => { const t = String(name || '').replace(/\.[^.]+$/, '').replace(/_+/g, ' ').trim(); return t.charAt(0).toUpperCase() + t.slice(1); };
/** electronics_box: Electronics box */
export const nameOf = (f) => { const t = stemOf(f).replace(/[_-]+/g, ' ').trim(); return t.charAt(0).toUpperCase() + t.slice(1); };
/** When somebody's own program was changed last, as it stands in the list: {text: 'today 14:05', 'yesterday', 'Fri', '18 Dec', with the year when it is another one, title: all of it}. null: it came with the page, or
 *  nobody knows: then nothing is said, rather than something wrong. f.changed: seconds since 1970, as the service has it */
export function changedOn(f, now = Date.now()) {
  if (!(f.changed > 0) || f.came || (f.origin || {}).example || f.changed * 1000 > now + 6e4) return null;          // (tomorrow: the clock of one of the two is wrong)
  const d = new Date(f.changed * 1000), n = new Date(now), day = (q) => Date.UTC(q.getFullYear(), q.getMonth(), q.getDate()) / 864e5, ago = day(n) - day(d), two = (v) => String(v).padStart(2, '0');
  const at = `${two(d.getHours())}:${two(d.getMinutes())}`, part = (o) => d.toLocaleDateString('en-GB', o), date = `${d.getDate()} ${part({ month: 'short' }).slice(0, 3)}`;
  return { text: ago <= 0 ? `today ${at}` : ago === 1 ? 'yesterday' : ago < 7 ? part({ weekday: 'short' }) : d.getFullYear() === n.getFullYear() ? date : `${date} ${d.getFullYear()}`,
    title: `Last changed ${part({ weekday: 'long' })}, ${d.getDate()} ${part({ month: 'long' })} ${d.getFullYear()}, ${at}` };
}
/** so many of somebody's own stand over the examples, the newest */
export const SHOWN = 6;
/** files: of /api/catalog, in the order of the plain list. came: it came with the page */
export function groupsOf(files) {
  const example = (f) => !!(f.origin || {}).example, rank = (f) => { const i = BEST.indexOf(stemOf(f).toLowerCase()); return i < 0 ? BEST.length : i; };
  return { mine: files.filter((f) => !example(f) && !f.came).sort((a, b) => (b.changed || b.mtime) - (a.changed || a.mtime)), examples: files.filter(example).sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name)), more: files.filter((f) => !example(f) && f.came) };
}

/** ctx: {el, picture(tile, f), row(f): a line of the plain list, open(name), opened(f): it is the open program, changed()} -> {draw(box, files), get more(): the line behind is open} */
export function createProgramList(ctx) {
  const { el } = ctx;
  let more = false, every = false;
  return {
    get more() { return more; },
    draw(box, files) {
      const g = groupsOf(files), out = [];
      if (g.mine.length) {
        const few = every || g.mine.length <= SHOWN + 1 ? g.mine : g.mine.slice(0, SHOWN);
        out.push(el('h3', '', 'Yours'), ...few.map(ctx.row));
        if (g.mine.length > SHOWN + 1) { const b = el('button', 'quiet others', every ? `Only the newest ${SHOWN}` : `Show all ${g.mine.length} of yours`); b.type = 'button'; b.onclick = () => { every = !every; ctx.changed(); }; out.push(b); }
      }
      if (g.examples.length) {
        const cards = el('div', 'cards');
        cards.append(...g.examples.map((f) => {
          const b = el('button', `card${ctx.opened(f) ? ' now' : ''}`), pic = el('i', 'pic');
          b.type = 'button'; b.title = (f.origin || {}).title || ''; b.onclick = () => ctx.open(f.name);
          ctx.picture(pic, f);
          b.append(pic, el('span', '', nameOf(f)));
          return b;
        }));
        out.push(el('h3', '', 'Examples'), cards);
      }
      if (g.more.length) {
        const b = el('button', 'quiet others', `${more ? 'Fewer' : `${g.more.length} more`}: programs without a part`);
        b.type = 'button'; b.setAttribute('aria-expanded', more); b.onclick = () => { more = !more; ctx.changed(); };
        out.push(b, ...(more ? g.more.map(ctx.row) : []));
      }
      box.replaceChildren(...out);
    },
  };
}
