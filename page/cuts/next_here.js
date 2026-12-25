// next_here.js - a press on the part in the view opens a small panel right there: what it is ("4 holes 0.266, right through"), the cuts that make it with their tools and
// times, and what can be changed: the tool, with what each means for the whole job, a thread or a fit, its size where the part has it as a number, the last cut along its walls,
// left out, all that are alike or only this one. Nothing is kept here: every choice is the list's own (next_cuts.js, touched) or a field of Sizes (next_sizes.js), so
// panel and list say the same, and what waits to be made has a mark on the part. Which cut made the place: next_pick.js; what it is: part_feature.js.
import { featureOf, featureWords, stepWords, alikeOf, leftOutAt, sizesOf, specAt } from '../../planner/read-program/part_feature.js';
import { clock } from '../../planner/read-program/next_steps.js';

/**
 * ctx: {el, touched(): next_cuts.js's, cells(): the fields of Sizes, [{id, text, label, title, name, words, now}], type(id, text): something is typed there,
 *   spec(): the part as a list of features, or null, units(): inches in one of its units (1 or 1 / 25.4), say(inches): a length as text, toolName(n), colour(n), dirty(): something waits to be made, busy(), make(), drop(): all of it as it was,
 *   list(key): the list of cuts comes to the front, at this cut, marks(list): shows them on the part, may(): can it be changed here,
 *   phone(): null, or on a phone {room: the element it lies in there, low: so many pixels over the lower edge, where the buttons are}}
 */
export function createHere(box, ctx) {
  const { el } = ctx;
  let at = null;             // {key, place, all: those that are alike as well, plain: words when it is no cut, feature: of a list of features}
  const sized = new Map();   // a size's id -> where it was pressed: {h, p}

  const button = (cls, text, act, title = '') => { const b = el('button', cls, text); b.type = 'button'; b.onclick = act; if (title) b.title = title; return b; };
  const row = (name, ...x) => { const r = el('div', 'size'); r.append(el('span', '', name), ...x); return r; };
  /** one of two or three: [[value, text]] */
  function seg(list, now, act, name) {
    const s = el('div', 'seg');
    s.setAttribute('role', 'group');
    s.setAttribute('aria-label', name);
    for (const [v, text] of list) { const b = button(v === now ? 'on' : '', text, () => { if (v !== now) act(v); }); b.setAttribute('aria-pressed', String(v === now)); s.append(b); }
    return s;
  }
  function away() { at = null; box.hidden = true; box.replaceChildren(); }
  function close() { const was = at; away(); if (was && was.key) ctx.touched().look('', []); }
  const rowOf = (key) => ctx.touched().rows.find((r) => r.cut.key === key);
  const alike = (key) => { const r = rowOf(key); return r ? alikeOf(ctx.touched().rows, r.cut) : []; };
  const look = () => ctx.touched().look(at.key, at.all ? alike(at.key) : []);

  /** Something is pressed. line: the G-code line of the move that made it, 0: none did; place: {p, h: the holding that move is in, bounds: the part there, places: the same place in every holding, raw: it is a side of the block, seen: the part is there, x, y: where in the view} */
  function press(line, place) {
    const { rows } = ctx.touched(), r = line ? rows.find((q) => q.lines.includes(line)) : null, key = r ? r.cut.key : place && place.seen ? leftOutAt(rows, place.places) : '', spec = ctx.spec();
    if (!place || (!key && !place.seen && !spec)) { close(); return false; }
    if (key) {
      const cut = rowOf(key).cut, mine = place.places.find((q) => q.h && q.h.n === cut.holding);
      at = { key, place: mine ? { ...place, p: mine.p, h: mine.h } : place, all: true };
      look();
      return true;
    }
    if (spec) { const i = specAt(spec, place.p, 1 / ctx.units()); if (i < 0) { close(); return false; } at = { key: '', place, feature: i }; render(); return true; }
    if (!rows.length) { close(); return false; }
    close();
    at = { key: '', place, plain: place.raw ? 'Nothing is cut here: it stays as the block is.' : 'Which cut makes this place can\'t be told from here. All cuts are in the list.' };
    render();
    return true;
  }

  /** the numbers that say how big it is, as fields; they are those of Sizes */
  function sizeRows(cells) {
    return cells.map((c) => {
      const q = el('input'), r = row(c.name ? `${c.label}, ${c.name}` : c.label, q);
      Object.assign(q, { value: c.now, autocomplete: 'off', spellcheck: false, disabled: ctx.busy() });
      q.inputMode = c.words ? 'text' : 'decimal';
      q.setAttribute('aria-label', c.label);
      q.onfocus = () => q.select();
      q.onchange = () => { const v = q.value.trim(); if (v && v !== c.text) sized.set(c.id, { h: at.place.h, p: at.place.p }); else sized.delete(c.id); q.blur(); ctx.type(c.id, v || c.text); render(true); };
      q.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); q.onchange(); if (ctx.dirty()) ctx.make(); } };
      r.classList.toggle('new', c.now !== c.text);
      return r;
    });
  }
  function foot() {
    const bar = el('div', 'extras');
    if (!ctx.dirty()) return bar;
    const go = button('solid', 'Make it with the changes', () => ctx.make()), no = button('quiet', 'Leave it as it was', () => { sized.clear(); ctx.drop(); render(true); });
    go.disabled = no.disabled = ctx.busy();
    bar.append(go, no);
    return bar;
  }
  /** (force: also while somebody types in it) */
  function render(force = false) {
    if (!at) return;
    const now = box.ownerDocument.activeElement;
    if (!force && now && now.tagName && /^input$/i.test(now.tagName) && box.contains(now) && box.dataset.of === at.key && !box.hidden) return;
    const t = ctx.touched(), r = at.key ? rowOf(at.key) : null, out = [], scroll = box.scrollTop;
    if (at.key && !r) { away(); return; }
    box.dataset.of = at.key;
    const top = (words) => { const d = el('div', 'here-top'), x = button('quiet', '×', close, 'Close'); x.setAttribute('aria-label', 'Close'); d.append(el('b', '', words), x); return d; };
    if (at.plain) out.push(top(at.plain), ...(at.place.raw ? [] : [button('quiet', 'Show the list', () => { away(); ctx.list(''); })]));
    else if (!r) {
      const mine = ctx.cells().filter((c) => c.id.startsWith(`${at.feature}.`) && !/\.(?:at|center|from|to|inset)\./.test(c.id));
      out.push(top((mine[0] || {}).title || 'A feature of the part'), ...sizeRows(mine.slice(0, 6)), foot());
    } else out.push(...cutPanel(t, r, top));
    box.replaceChildren(...out.filter(Boolean));
    box.hidden = false;
    box.scrollTop = scroll;
    put();
  }
  function cutPanel(t, r, top) {
    const { cut } = r, f = featureOf(t.rows, cut.key, t.holes), box0 = at.place.bounds && (!at.place.h || !cut.holding || at.place.h.n === cut.holding) ? at.place.bounds : null, out = [top(featureWords(f, box0, ctx.say))];
    // the cuts that make it. One of several is picked by its name
    const steps = el('div', 'here-cuts');
    for (const c of f.cuts) {
      const o = t.now(c), m = (t.rows.find((q) => q.cut === c) || {}).minutes, b = button(`here-cut${c === cut ? ' on' : ''}${o.changed ? ' new' : ''}`, '', () => { if (c !== cut) { at.key = c.key; look(); } }), dot = el('i');
      dot.style.background = o.skip ? 'none' : ctx.colour(o.tool);
      b.setAttribute('aria-pressed', String(c === cut));
      b.append(dot, el('b', '', stepWords(c, f)), el('em', '', o.skip ? 'Left out' : [o.tool ? `T${o.tool} ${ctx.toolName(o.tool)}` : '', m && !o.changed ? clock(m) : ''].filter(Boolean).join(', ')));
      steps.append(b);
    }
    out.push(steps);
    if (!ctx.may()) return out;
    const n = Math.max(...f.cuts.map((c) => c.n || 1)), keys = alike(cut.key), off = t.now(f.main).skip, pair = (c) => (at.all ? alike(c.key) : [c.key]);
    if (keys.length > 1) out.push(row(`${keys.length} are alike`, seg([[true, `All ${keys.length}`], [false, 'Only this one']], at.all, (v) => { at.all = v; look(); }, 'Which are changed')));
    else if (f.type === 'hole' && n > 1) out.push(el('p', 'dim', `The ${n} of them are one cut and are changed together.`));
    out.push(t.fields(cut, true));
    if (f.hole) { const q = t.hole(f.hole); if (q) { q.firstElementChild.textContent = 'Thread or fit'; out.push(q); } }
    out.push(...sizeRows(sizesOf(ctx.cells(), f, box0, 1 / ctx.units())));
    if (f.last && !off) {
      const none = t.now(f.last).skip;
      out.push(row(f.type === 'outside' ? 'Last cut round it' : 'Last cut along its walls', seg([[false, 'Yes'], [true, 'None']], none, (v) => t.leave(pair(f.last), v), 'The last cut')));
      if (none) out.push(el('p', 'dim', 'A little metal stays on there then.'));
    }
    if (f.type === 'outside' || f.type === 'edge') out.push(t.edges());
    if (f.type === 'curves') out.push(t.curves());
    const bar = el('div', 'extras'), can = (f.type === 'hole' ? f.cuts : [f.main]).filter((c) => !c.must);
    if (can.length) bar.append(button('quiet', off ? 'Cut it again' : 'Leave it out', () => t.leave(can.flatMap(pair), !off)));
    bar.append(button('quiet', 'Speed and more', () => { const { key } = at; away(); ctx.list(key); }, 'In the list of cuts'));
    out.push(bar, foot());
    return out;
  }
  /** beside the place that was pressed, all of it in the view. On a phone it lies at the bottom, over the buttons there (next_here.css) */
  const home = box.parentElement;
  function put() {
    const { x = 0, y = 0 } = at.place, phone = ctx.phone ? ctx.phone() : null, room = phone ? phone.room : home;
    if (box.parentElement !== room) room.append(box);
    box.style.bottom = phone ? `${phone.low}px` : '';
    if (phone) return;
    const w = box.offsetWidth || 0, h = box.offsetHeight || 0, W = room.clientWidth || 0, H = room.clientHeight || 0;
    box.style.left = `${Math.round(Math.max(8, x + 18 + w + 8 <= W ? x + 18 : x - 18 - w))}px`;
    box.style.top = `${Math.round(Math.max(8, Math.min(y - 24, H - h - 8)))}px`;
  }
  /** the marks on the part: at every cut that is changed and not made yet, and where a size was typed */
  function marks() {
    const typed = new Set(ctx.cells().filter((c) => c.now !== c.text).map((c) => c.id));
    for (const id of [...sized.keys()]) if (!typed.has(id)) sized.delete(id);
    ctx.marks([...ctx.touched().waiting.map(({ cut, lines }) => ({ lines, holes: (cut.n || 1) > 1 || /^(drill|bore|plunge|ream|tap|thread|sink)$/.test(cut.kind), holding: cut.holding || 0, at: (cut.at || []).map(([x, y]) => [x, y, cut.z]) })), ...[...sized.values()].map((q) => ({ lines: [], holding: q.h ? q.h.n : 0, at: [q.p] }))]);
  }
  box.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
  return { press, render, marks, close, away, /** is it open for a cut: its fields are here and not in the list */ on: () => !!at && !!at.key };
}
