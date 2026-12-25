// next_ready.js - the panel "Ready-made" of Build: motors, bearings, O-rings, pins and the like as small drawings, in groups, with a search and those used last on top. It is made, and
// its table of sizes (shapes_data.js) fetched, when it is opened for the first time. What is chosen is handed on; where it goes is a press on the plate (next_build_big.js).
import { findShapes, ringsRound, rowSays, rowsOf } from './shapes.js';
import { GROUP_SIGN, READY_SIGNS, signOf } from './shapes_signs.js';
import { typed } from './build_design.js';

const USED = 'build ready used', MOST = 8, SOME = 90;
const PARTS = { nema: 'Stepper motors', servo: 'Servo motors', bearing: 'Ball bearings', bush: 'Bushings', oring: 'Rings in inches, by their number', orm: 'Rings in millimetres, by their cord', guide: 'Linear rails and blocks', shaft: 'Shaft supports', tslot: 'Plates on T-slot profile', din: 'Rails for switch gear', grid: 'Hole grids',
  hex: 'Pockets for nuts and bolt heads', slot: 'Slots for bolts', wire: 'Wire inserts', rivet: 'Rivet nuts', clinch: 'Clinch nuts', magnet: 'Magnets', gland: 'Cable glands', socket: 'Sockets', button: 'Push buttons', vesa: 'Screens', pipe: 'Pipe flanges', hinge: 'Hinges', handle: 'Handles' };

/** el: makes an element; store: {get(key), set(key, text)}; own: the group of one's own blocks (mine of next_own.js). -> {box: the panel, open({units, chosen(row, keys), closed(), group}), close(), isOpen} */
export async function createReady(el, store, own = null) {
  const data = await import('./shapes_data.js'), rows = rowsOf(data), byId = new Map(rows.map((r) => [r.id, r]));
  const box = el('div', 'rd'), head = el('div', 'rd-head'), find = Object.assign(el('input', 'rd-find'), { type: 'search', placeholder: 'Find: 608, nema 23, fan 120', autocomplete: 'off', spellcheck: false }), shut = el('button', 'quiet', '\u00d7'), tabs = el('div', 'rd-tabs'), round = el('div', 'rd-round'), list = el('div', 'rd-list');
  let ctx = null, group = '', hole = '', side = 'in';
  find.setAttribute('aria-label', 'Find a ready-made shape');
  shut.type = 'button';
  shut.title = 'Close (Esc)';
  shut.setAttribute('aria-label', 'Close');
  shut.onclick = () => close();
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', 'Ready-made shapes');
  head.append(find, shut);
  box.append(head, tabs, round, list);
  box.hidden = true;
  const used = () => { try { return JSON.parse(store.get(USED) || '[]').filter((id) => byId.has(id)).slice(0, MOST); } catch { return []; } };
  const button = (text, act, cls = '') => { const b = el('button', cls, text); b.type = 'button'; b.onclick = act; return b; };
  const signed = (sign, name, says, act, cls) => { const b = button('', act, cls), pic = el('span', 'rd-sign'), words = el('span', 'rd-words'); pic.innerHTML = READY_SIGNS[sign] || sign; words.append(el('b', '', name)); if (says) words.append(el('em', '', says)); b.append(pic, words); return b; };
  function take(row, keys) {
    if (byId.has(row.id)) try { store.set(USED, JSON.stringify([row.id, ...used().filter((id) => id !== row.id)].slice(0, MOST))); } catch { /* it is only a help */ }
    const { chosen } = ctx;
    close(false);
    chosen(row, keys);
  }
  const card = (r) => { const b = signed(signOf(r), r.n, rowSays(r), (e) => take(r, !e.detail), 'rd-one'); b.dataset.id = r.id; return b; };
  const cards = (some) => { const g = el('div', 'rd-cards'); g.append(...some.map(card)); return g; };
  const title = (text, from = '') => { const h = el('h3', '', text); if (from) h.append(el('small', '', from)); return h; };
  /** a list under its headings, those in the plate's own unit first */
  function parts(some) {
    const by = new Map();
    for (const r of some) { if (!by.has(r.f)) by.set(r.f, []); by.get(r.f).push(r); }
    const mine = (r) => (r.u === ctx.units || r.f === 'nema' ? 0 : 1);          // (NEMA motors by their number, whichever unit their sheet is in)
    return [...by].flatMap(([f, all]) => [title(PARTS[f] || new Map(data.GROUPS).get(all[0].g), data.FROM[f]), cards(all.map((r, i) => [r, i]).sort((a, b) => mine(a[0]) - mine(b[0]) || a[1] - b[1]).map(([r]) => r))]);
  }
  /** what the group of one's own needs of this panel */
  const how = { signed, take, close: () => close(false), again: () => { if (!box.hidden && ctx.mine) { const y = list.scrollTop; draw(); list.scrollTop = y; } } };
  function draw() {
    const text = find.value.trim(), out = [];
    tabs.replaceChildren(...[['', 'All'], ...(ctx.mine ? [['own', 'Mine']] : []), ...data.GROUPS].map(([id, words]) => { const b = button(words, () => { group = id; if (id) find.value = ''; draw(); list.scrollTop = 0; }, !text && id === group ? 'on' : ''); b.setAttribute('aria-pressed', String(!text && id === group)); return b; }));
    tabs.hidden = !text && !group;          // (then the groups themselves are there, big)
    round.hidden = !!text || group !== 'oring';
    if (text) {
      const got = findShapes(data, text);
      // (what a port is looked for by; it is no thing of the table but a thread)
      const pipe = /\b(npt|bsp\w*|ports?|pipe thread)\b|^\s*g ?\d/i.test(text);
      if (pipe) out.push(el('p', 'dim', 'A port with a pipe thread is a hole: close this, choose Hole, and take Threaded. NPT from 1/16 to 1/2 is in its list; other pipe threads are not.'));
      const kind = /\b(gears?|racks?|pulleys?|sprockets?|timing|gt2|htd|pipe flanges?|shaft collars?|collars?|couplings?|t-?nuts?|(?:vise|soft) jaws?|pillow blocks?|housings?)\b/i.test(text);
      if (kind) out.push(el('p', 'dim', 'Gears, pulleys, sprockets, pipe flanges, shaft collars, couplings, bearing housings, T-nuts and vise jaws are parts of their own: New, A usual part, by its sizes.'));
      const my = ctx.mine ? own.find(text) : [];
      if (my.length) { const g = el('div', 'rd-cards'); g.append(...my.map((b) => own.card(b, how))); out.push(title('Mine'), g, ...(got.length ? [title('All')] : [])); }
      if (got.length) out.push(cards(got.slice(0, SOME)));
      if (!got.length && !my.length && !pipe && !kind) out.push(el('p', 'dim', `Nothing is called \u201c${text}\u201d here. Try its size, as 22 or M5.`)); else if (got.length > SOME) out.push(el('p', 'dim', `${got.length - SOME} more: type a little more of its name`));
    } else if (group === 'own') out.push(...own.draw(how));
    else if (!group) {
      const last = used().map((id) => byId.get(id));
      if (last.length) out.push(title('Used last'), cards(last));
      const g = el('div', 'rd-cards rd-groups');
      g.append(...[...(ctx.mine ? [['own', 'Mine']] : []), ...data.GROUPS].map(([id, words]) => signed(`made-${GROUP_SIGN[id] || id}`, words, '', () => { group = id; draw(); list.scrollTop = 0; const first = list.querySelector('.rd-one'); if (first && first.focus) first.focus({ preventScroll: true }); }, 'rd-group')));
      out.push(...(last.length ? [title('All')] : []), g);
    } else {
      const inch = group === 'oring' && hole.trim() ? typed(hole, ctx.units === 'mm' ? 'mm' : 'inch') : null, size = inch === null ? null : inch / (ctx.units === 'mm' ? 25.4 : 1);
      if (size !== null) { const got = ringsRound(data, size, side); out.push(title('Grooves that go round it, the closest first'), got.length ? cards(got.map((r) => ({ ...r }))) : el('p', 'dim', 'No ring in the list is that big. Take one in millimetres: it can have any size.')); } else out.push(...parts(rows.filter((r) => r.g === group)));
    }
    list.replaceChildren(...out);
  }
  // which ring goes round an opening
  {
    const lab = el('label'), input = Object.assign(el('input'), { inputMode: 'decimal', autocomplete: 'off', placeholder: 'any' }), from = el('div', 'seg');
    lab.append(el('span', '', 'It goes round a hole of'), input);
    input.oninput = () => { hole = input.value; draw(); };
    const both = [['in', 'Pressure inside'], ['out', 'Outside']].map(([v, words]) => { const b = button(words, () => { side = v; mark(); draw(); }); b.dataset.side = v; return b; });
    const mark = () => { for (const b of both) { b.classList.toggle('on', b.dataset.side === side); b.setAttribute('aria-pressed', String(b.dataset.side === side)); } };
    mark();
    from.append(...both);
    round.append(lab, from);
  }
  find.oninput = () => { draw(); list.scrollTop = 0; };
  /** the arrows go from one to the next, up from the first one back into the search */
  box.onkeydown = (e) => {
    const all = [...list.querySelectorAll('button')], at = all.indexOf(e.target), stop = () => { e.preventDefault(); e.stopPropagation(); };
    if (e.key === 'Escape') { stop(); if (find.value) { find.value = ''; draw(); find.focus(); } else close(); return; }
    if (e.key === 'Enter' && e.target === find) { stop(); if (find.value.trim() && all[0]) all[0].onclick({ detail: 0 }); return; }
    if (!/^Arrow/.test(e.key) || !all.length || (e.target.tagName.toLowerCase() === 'input' && !/^Arrow(Down|Up)$/.test(e.key))) return;
    stop();
    const across = Math.max(1, all.findIndex((b, i) => i && b.offsetTop !== all[0].offsetTop) || 1), to = at < 0 ? 0 : at + { ArrowDown: across, ArrowUp: -across, ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (to < 0) find.focus(); else all[Math.min(all.length - 1, to)].focus();
  };
  function close(tell = true) { if (box.hidden) return; box.hidden = true; const { closed } = ctx; if (closed) closed(tell); }
  return {
    box, close, get isOpen() { return !box.hidden; },
    /** group: the one to begin with; mine: false: without one's own; touch: no keyboard is wanted before somebody asks for it */
    open(next, touch = false) { ctx = { ...next, mine: !!own && next.mine !== false, units: next.units === 'mm' ? 'mm' : 'in' }; group = next.group || ''; find.value = ''; box.hidden = false; draw(); if (ctx.mine) own.begin(how.again); list.scrollTop = 0; if (!touch) find.focus({ preventScroll: true }); },
  };
}
