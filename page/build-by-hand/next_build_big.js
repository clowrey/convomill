// next_build_big.js - Build in the big window of the new page: a bar of features at its top, and under it the part from above, exact and with its sizes on it, or in 3D as
// the page shows it anyway. A shape is put by a press or drawn by a pull, taken with the mouse or a finger and moved, made bigger at its grips; a size that is written there is typed there.
// What lies under the pointer, and what a press does there: build_under.js. What becomes of a press or a pull: build_hands.js. What is drawn: build_picture.js. The list and its numbers at the left: next_build.js, which tells this window its part (attach()).
import { drawn, look, typed } from './build_design.js';
import { TOOLS, depthOf, figuresOf, grab, holdReady, inView, move, placeWords, putAt, rayIn, shapeAt, shapeFor, shapeSeen, sizeWords, stepAt, toolOf } from './build_hands.js';
import { createPhoto } from '../photo/next_photo.js';
import { SIGNS, become, overNodes, pictureNodes } from './build_picture.js';
import { FINGER, MOUSE, under } from './build_under.js';
import { SIX, flatSides, sideOf } from './build_sides.js';
import { canKeep, createOwn } from './next_own.js';

const PULL = 5, CATCH = 7, NEAR = 5;            // pixels: a finger is never quite still; how near something catches; how far beside a small shape still meets it
const HINTS = { hole: 'Press where its middle is, or pull from the middle outward', row: 'Press where it is, or pull from the first hole to the last', circle: 'Press where its middle is, or pull outward', grid: 'Press where its middle is, or pull from corner to corner', corners: 'Press as far in as the holes are',
  slot: 'Press where its middle is, or pull from end to end', step: 'Press at an edge or in a corner, or pull over what is to be lower', ring: 'Press where its middle is, or pull outward', text: 'Press where its middle is', tee: 'Press where it goes through. Pull to say which way', vee: 'Press where it goes through. Pull to say which way' };
const bigs = new WeakMap();
/** The one big window of a page. win: {host: the empty element for it, view: the element the 3D view is in, viewer: that view (rayAt, placeOf), fit(): all of the part in 3D, turn(side): it is turned so that this side is seen} */
export function bigOf(el, win) {
  if (!bigs.has(win.host)) bigs.set(win.host, createBig(el, win));
  return bigs.get(win.host);
}

function createBig(el, { host, view: view3d, viewer, fit: fit3d = () => {}, turn: turn3d = () => {}, say = () => {}, undo = null, save = () => {}, service = null }) {
  const doc = host.ownerDocument, bar = el('div', 'bb-bar'), tools = el('div', 'bb-tools'), side = el('div', 'bb-side'), win = el('div', 'bb-win'), more = el('div', 'bb-more'), tag = el('div', 'bb-tag'), wrong = el('div', 'bb-say'), hint = el('div', 'bb-hint');
  let ctx = null;                          // the part that is in it, as next_build.js gives it
  let how = 'plan', view = null, own = false;          // view: {x, y: the place at the window's upper left, s: pixels a unit}; own: somebody has moved it
  let tool = '', ghost = null, drag = null, over = null, editing = null, pinch = null, waiting = null, seen = '', guides = [], lit = null;          // ghost: {s: the shape that is being put}; lit: what is under the pointer, or held, as under() says it
  const fingers = new Map();
  const button = (text, act, cls = '', title = '') => { const b = el('button', cls, text); b.type = 'button'; b.onclick = act; if (title) { b.title = title; b.setAttribute('aria-label', title); } return b; };
  const signed = (name, words, act, title) => { const b = button('', act, '', title); b.innerHTML = SIGNS[name]; b.append(el('span', '', words)); return b; };
  const fine = (e) => !!(e && e.shiftKey);

  // ------------------------------------------------------------------ the bar
  const chips = new Map();
  for (const [id, words, kind, list] of TOOLS) {
    const b = signed(id, words, (e) => { if (kind) take(id, !e.detail); else open(b, list); }, '');
    b.dataset.tool = id;
    if (!kind) b.setAttribute('aria-expanded', 'false');
    chips.set(id, b);
    tools.append(b);
  }
  // the ready-made ones have a panel of their own, which comes when it is opened for the first time
  const made = signed('ready', 'Ready-made', (e) => { if (!ctx) return; if (panel && panel.isOpen) { panel.close(); return; } if (ctx.r.plate) choose(e); else take('ready'); }, 'Motors, bearings, O-rings, pins and the like');
  let panel = null, coming = null;
  made.dataset.tool = 'ready';
  made.className = 'ready';
  made.setAttribute('aria-expanded', 'false');
  tools.prepend(made);
  const store = { get: (key) => { try { return globalThis.localStorage.getItem(key); } catch { return ''; } }, set: (key, text) => { try { globalThis.localStorage.setItem(key, text); } catch { /* it is only a help */ } } };
  /** the panel; then: what becomes of the one that is chosen, instead of a press on the plate */
  async function choose(e, then = null, group = '') {
    // (while the size of a photo is asked nothing else is; and what is pressed next is no edge of it any more)
    if (photo.mode === 'set') return;
    quit();
    stopTyping();
    shut();
    photo.stop();
    letGo();
    try { panel ||= await (coming ||= import('./next_ready.js').then((m) => m.createReady(el, store, mine.mine))); } catch { coming = null; say('The table of ready-made shapes did not come. Try once more'); return; }
    if (!ctx || panel.isOpen || photo.mode === 'set') return;
    if (!panel.box.parentNode) host.append(panel.box);
    made.setAttribute('aria-expanded', 'true');
    host.classList.add('chooses');
    panel.open({ units: ctx.form.units, group, mine: !then, chosen: (row, keys) => { if (then) { then(row); return; } if (ctx.bring && ctx.bring(row)) return; holdReady(row); take('made', keys); }, closed: (back1) => { made.setAttribute('aria-expanded', 'false'); host.classList.remove('chooses'); if (back1 && made.focus) made.focus({ preventScroll: true }); } }, touch || (e && e.pointerType === 'touch'));
  }
  more.hidden = true;
  function open(b, list) {
    const was = !more.hidden && more.dataset.of === b.dataset.tool;
    shut();
    if (was) return;
    const round = ctx && ctx.form.plate.form === 'round';
    more.replaceChildren(...list.filter(([id]) => !(round && (id === 'tee' || id === 'corners'))).map(([id, words]) => { const q = signed(id, words, (e) => { shut(); take(id, !e.detail); }, ''); q.dataset.tool = id; return q; }));
    more.dataset.of = b.dataset.tool;
    more.hidden = false;
    b.setAttribute('aria-expanded', 'true');
    const at = b.getBoundingClientRect(), home = host.getBoundingClientRect();
    if (more.style) more.style.left = `${Math.max(6, Math.min(home.width - 200, at.left - home.left))}px`;
  }
  function shut() { more.hidden = true; for (const b of chips.values()) if (b.hasAttribute('aria-expanded')) b.setAttribute('aria-expanded', 'false'); }
  /** a feature is chosen: the next press on the plate puts it. keys: by the keyboard, it goes where there is room */
  function take(id, keys = false) {
    if (!ctx) return;
    quit();
    stopTyping();
    photo.stop();
    if (!ctx.r.plate) { say('Type the size of the plate first'); ctx.pick(-1); return; }
    if (tool === id && !keys) { letGo(); return; }
    if (keys) { letGo(); ctx.add(ctx.roomFor(toolOf(id)), true); return; }
    tool = id;
    mine.shut();
    mine.clear();
    ghost = null;
    tellPointer(null);
    if (ctx.picked >= 0) ctx.pick(-1);
    bars();
    draw();
  }
  function letGo() { tool = ''; ghost = null; bars(); draw(); }
  const looks = el('div', 'seg'), [plan, three] = [['plan', 'From above'], ['3d', '3D']].map(([id, words]) => { const b = button(words, () => show(id)); b.dataset.how = id; return b; });
  looks.setAttribute('role', 'group');
  looks.setAttribute('aria-label', 'The part in the big window');
  looks.append(plan, three);
  const back = button('', () => ctx && !quit() && ctx.undo(), 'back', 'Undo (Ctrl+Z)'), forth = button('', () => ctx && !quit() && ctx.redo(), 'forth', 'Do it again (Ctrl+Y)'), all = button('Fit', () => { if (how === '3d') fit3d(); else { own = false; fit(); draw(); } }, 'fit', 'All of it in the window');
  // the side of the part that is worked on: six words. A dot: something is there
  const six = el('div', 'seg bb-six'), faces = SIX.map(([id, words]) => { const b = button(words, () => { if (!ctx || id === ctx.side) return; quit(); stopTyping(); if (tool === 'pad') letGo(); ctx.turnTo(id); if (how === '3d') turn3d(id); }); b.dataset.side = id; return b; });
  six.setAttribute('role', 'group');
  six.setAttribute('aria-label', 'The side of the part you work on');
  six.append(...faces);
  back.innerHTML = SIGNS.undo;
  forth.innerHTML = SIGNS.redo;
  side.append(looks, back, forth, all);
  bar.append(tools);
  const layer = (cls) => { const s = el('div'); s.innerHTML = `<svg class="${cls}"></svg>`; return s.firstElementChild; };
  let base = layer('base flat'), top = layer('over');
  win.append(base, top, tag, wrong, hint);
  host.append(win, bar, side, six, more);
  host.tabIndex = -1;
  // (one's own building blocks: next_own.js)
  const mine = createOwn(el, { host, say, undo, save, service, store, ctx: () => ctx, redraw: () => { if (!drag) draw(); } });
  // a photo to trace, behind the plan (next_photo.js)
  const photo = createPhoto(el, { host, win, say, redraw: () => { if (!drag) draw(); }, bars: () => bars(), fit: () => { own = false; fit(); draw(); } });
  photo.on.free = () => { closePanel(); if (tool) letGo(); if (ctx && ctx.picked >= 0) ctx.pick(-1); if (how !== 'plan') show('plan'); };
  // (beside the ready-made ones: both bring something in, and at the far end of a long bar nobody would find it)
  made.after(photo.main);
  const openPhoto = photo.main.onclick;
  // (a photo lies behind the part as it is seen from above)
  photo.main.onclick = (e) => { shut(); closePanel(); if (ctx && ctx.side !== 'top') { ctx.turnTo('top'); say('A photo lies behind the top of the part'); } openPhoto(e); };
  side.append(photo.edge);
  function closePanel() { if (panel && panel.isOpen) panel.close(false); }
  // the bar can be longer than there is room, as on a phone: it fades where it goes on, and the wheel moves it sideways
  function ends() { const { scrollLeft: x, clientWidth: w, scrollWidth: all1 } = tools; tools.classList.toggle('before', x > 2); tools.classList.toggle('after', x + w < all1 - 2); }
  tools.onscroll = ends;
  if (tools.addEventListener) tools.addEventListener('wheel', (e) => { if (tools.scrollWidth <= tools.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; e.preventDefault(); tools.scrollLeft += e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY; ends(); }, { passive: false });
  function show(what) {
    if (how === what) return;
    quit();
    stopTyping();
    how = what;
    // (there is no photo in 3D, and no edge to be pressed)
    if (how !== 'plan') photo.stop();
    // (another plate than the last one that was seen in 3D: all of it)
    const size = ctx && ctx.r.plate ? ctx.r.plate.fig && [ctx.form.units, ...ctx.r.plate.block].join() : '';
    if (how === '3d' && size && size !== sized) { sized = size; fit3d(); }
    if (how === '3d' && ctx && ctx.r.plate && ctx.side !== 'top' && !faced()) turn3d(ctx.side);
    over = null;
    seen = '';
    tellPointer(null);
    bars();
    draw();
    watch();
  }
  /** whether the side that is worked on is seen in 3D, not from behind */
  const faced = () => { const c = canvas(); if (!c || !viewer.rayAt) return true; const q = c.getBoundingClientRect(); return rayIn(ctx.r, viewer.rayAt(q.width / 2, q.height / 2)).dir[2] < -0.1; };
  const FROM = { top: 'From above', bottom: 'From below', front: 'From the front', back: 'From the back', left: 'From the left', right: 'From the right' };
  function bars() {
    const on1 = ctx ? ctx.side : 'top', sides = ctx ? flatSides(ctx.form) : [];
    plan.textContent = FROM[on1];
    faces.forEach((b) => { const { side: id } = b.dataset, there = !!ctx && ctx.form.shapes.some((s) => sideOf(s) === id); b.hidden = !sides.includes(id); b.classList.toggle('on', id === on1); b.classList.toggle('has', there); b.setAttribute('aria-pressed', String(id === on1)); b.title = there ? 'Something is on this side' : ''; });
    six.classList.toggle('few', sides.length < 6);
    chips.get('pad').hidden = on1 !== 'top';
    // (a photo that was dropped or pasted while the panel is open)
    if (photo.mode === 'set') closePanel();
    host.classList.toggle('plan', how === 'plan');
    for (const [b, on] of [[plan, how === 'plan'], [three, how === '3d']]) { b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
    const t = TOOLS.find((q) => q[0] === tool || (!q[2] && q[3].some((k) => k[0] === tool)));
    for (const [id, b] of chips) { b.classList.toggle('on', !!t && t[0] === id); if (TOOLS.find((q) => q[0] === id)[2]) b.setAttribute('aria-pressed', String(tool === id)); }
    back.disabled = !ctx || !ctx.past.canUndo;
    forth.disabled = !ctx || !ctx.past.canRedo;
    made.classList.toggle('on', tool === 'made');
    hint.classList.toggle('made', tool === 'made');          // (on a phone, too: the panel has just gone, and the plate says nothing)
    hint.classList.toggle('do', !!tool);          // (what is to be done next is to be seen)
    hint.textContent = tool === 'made' ? `${toolOf(tool).words}: press where its middle is` : tool ? HINTS[tool] || 'Press where its middle is, or pull from corner to corner' : photo.hint;
    hint.hidden = !hint.textContent;
    for (const [b, on] of [[photo.main, photo.mode === 'set'], [photo.edge, photo.mode === 'edge']]) { b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
    for (const e of [win, view3d]) e.classList.toggle('puts', !!tool || photo.mode === 'edge');
  }

  // ------------------------------------------------------------------ where things are seen
  const room = () => { const q = win.getBoundingClientRect(); return { w: q.width || 700, h: q.height || 500, left: q.left, top: q.top }; };
  const visible = () => !!ctx && host.offsetParent !== null && win.getBoundingClientRect().width > 0;
  /** all of the plate, with room for the numbers round it */
  function fit() {
    const { w, h } = room(), P = ctx && ctx.r.plate, small = w < 500;
    if (!P) return;
    const all1 = ctx.side === 'top' && !photo.traced && photo.room(), [x0, y0, x1, y1] = all1 ? all1.map((v, i) => (i < 2 ? Math.min : Math.max)(v, [P.left, P.front, P.right, P.back][i])) : [P.left, P.front, P.right, P.back], [l, t, r, b] = small ? [16, 120, 40, ctx.form.photo ? 38 : 16] : [34, 124, 62, 40], s = Math.max(1e-3, Math.min((w - l - r) / (x1 - x0), (h - t - b) / (y1 - y0)));
    view = { s, x: (x0 + x1) / 2 - (l + (w - l - r) / 2) / s, y: (y0 + y1) / 2 + (t + (h - t - b) / 2) / s };
  }
  const canvas = () => (viewer && viewer.canvas) || null;
  /** a place of the plan, `down` under the top of the plate, in the window's pixels; and the other way round, from the page's */
  function place(p, down = 0) {
    if (how === 'plan') return [(p[0] - view.x) * view.s, (view.y - p[1]) * view.s];
    const q = viewer.placeOf(inView(ctx.r, p, down)), c = canvas().getBoundingClientRect(), o = room();
    return [q[0] + c.left - o.left, q[1] + c.top - o.top];
  }
  const sight = (e) => { const c = canvas().getBoundingClientRect(); return rayIn(ctx.r, viewer.rayAt(e.clientX - c.left, e.clientY - c.top)); };
  function placeAt(e, down = 0) {
    if (how === 'plan') { const o = room(); return [view.x + (e.clientX - o.left) / view.s, view.y - (e.clientY - o.top) / view.s]; }
    const { o, dir } = sight(e), t = Math.abs(dir[2]) < 0.04 ? -1 : (-down - o[2]) / dir[2];
    return t > 0 ? [o[0] + dir[0] * t, o[1] + dir[1] * t] : null;
  }
  /** how long a pixel is, in the form's unit */
  function pixel() {
    if (how === 'plan') return 1 / view.s;
    const { mid, L, W } = ctx.r.plate, a = place(mid), [b, c] = [place([mid[0] + L / 10, mid[1]]), place([mid[0], mid[1] + W / 10])], long = (q) => Math.hypot(q[0] - a[0], q[1] - a[1]);
    return 1 / Math.max(1e-6, long(b) / (L / 10), long(c) / (W / 10));
  }

  // ------------------------------------------------------------------ drawing
  const put = (old, nodes, cls) => { nodes[1] = { class: cls, ...nodes[1] }; become(old, nodes); return old; };
  /** the part with the shape that is just being put, which is its last one then */
  const withGhost = () => (ghost ? look({ ...ctx.form, shapes: [...ctx.form.shapes, ghost.s] }) : ctx.r);
  function draw() {
    if (!visible() || !ctx.r.plate) return;
    if (!view || (!own && !drag)) fit();
    const r = withGhost(), i = ghost ? r.shapes.length - 1 : ctx.picked, px = pixel(), { w, h } = room(), it = i >= 0 ? r.shapes[i] : null, down = it ? depthOf(it) : 0, moving = !!drag && drag.on && !/^(pan|press|number|frame)$/.test(drag.do), P = r.plate;
    if (how === 'plan') { const { k } = drawn(r); put(base, pictureNodes(r, i, [view.x * k, -view.y * k, w / view.s * k, h / view.s * k]), 'base flat'); }
    base.style.display = how === 'plan' ? '' : 'none';
    photo.draw(view, how === 'plan' && ctx.side === 'top');
    put(top, ['svg', { viewBox: `0 0 ${w} ${h}` }, overNodes(r, mine.some ? -1 : i, place, px, { solid: how === '3d', moving: moving && drag.do === 'move', from: drag && drag.from2, guides: moving || ghost ? guides : [], down, few: !!ghost || (moving && drag.do === 'move'), big: (touch ? FINGER : MOUSE).big, lit: ghost ? null : lit, held: moving && drag.do === 'grip' ? drag.grip : '' }).concat(mine.nodes(r, place, depthOf))], 'over');
    const bad = (it && r.wrong.find((q) => q.i === i && !q.warn)) || r.wrong.find((q) => q.i >= 0 && !q.warn && figuresOf(r.shapes[q.i]).length) || (it && moving && r.wrong.find((q) => q.i === i)), of = bad && r.shapes[bad.i];
    wrong.hidden = !bad;
    if (bad) {
      wrong.textContent = bad.text;
      wrong.className = `bb-say${bad.warn ? ' warn' : ''}`;
      const all1 = figuresOf(of).slice(0, 60).map((f) => { const p = place([Math.max(P.left, Math.min(P.right, f.at[0])), Math.max(P.front, Math.min(P.back, f.at[1]))], depthOf(of)); return { p, below: p[1] + Math.min(0.75 * h, (f.d ? f.d / 2 : (f.angle ? Math.hypot(f.w, f.h) : f.h) / 2) / px) }; }), low = all1.sort((a, b) => b.below - a.below)[0], ww = wrong.offsetWidth || 200, hh = wrong.offsetHeight || 26;
      if (low) { const y = low.below + 24 + hh > h ? Math.max(66, low.p[1] - 40 - hh) : low.below + 24; wrong.style.left = `${Math.max(6, Math.min(w - ww - 6, low.p[0] - ww / 2))}px`; wrong.style.top = `${Math.min(h - hh - 6, y)}px`; } else wrong.hidden = true;
    }
    if (!moving && !(ghost && over)) tag.hidden = true;
    // (an input stands where its number is)
    if (editing) stand();
  }
  function tell(e, words) {
    const o = room();
    tag.textContent = words;
    tag.hidden = !words;
    const x = e.clientX - o.left, y = e.clientY - o.top, wide = tag.offsetWidth || 80;
    tag.style.left = `${x + 18 + wide > o.w ? Math.max(4, x - wide - 14) : x + 18}px`;
    tag.style.top = `${Math.max(4, y - (touch ? 58 : 34))}px`;
  }
  /** in 3D the lines go along when the view turns */
  function watch() {
    if (how !== '3d' || !globalThis.requestAnimationFrame || watching) return;
    watching = true;
    const step = () => {
      if (how !== '3d' || !visible()) { watching = false; return; }
      if (ctx.r.plate && ctx.r.plate.fig && !drag) { const P = ctx.r.plate, key = [[P.left, P.front], [P.right, P.front], [P.left, P.back]].map((p) => place(p).map((v) => v.toFixed(1))).join() + room().w; if (key !== seen) { seen = key; draw(); } }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  let watching = false, touch = false, sized = '';

  // ------------------------------------------------------------------ what is under the pointer
  function meets(e) {
    if (how === 'plan') { const p = placeAt(e); return { i: shapeAt(ctx.r, p, (touch ? 10 : NEAR) / view.s), down: 0 }; }
    return shapeSeen(ctx.r, sight(e), (touch ? 10 : NEAR) * pixel()) || { i: -2, down: 0 };
  }

  /** in 3D the side that the pointer is on is the one that is worked on, once something is to be put there. true: it is another now */
  function toFace(e) {
    if (how !== '3d') return false;
    const met = shapeSeen(ctx.r, sight(e)), to = met && met.side;
    if (!to || to === ctx.side || (tool === 'pad' && to !== 'top')) return false;
    ghost = null;
    ctx.turnTo(to);
    return true;
  }

  /** what a press would do here */
  function hitAt(e) {
    const o = room(), px = pixel(), solid = how === '3d', ray = solid ? sight(e) : null, met = solid ? (shapeSeen(ctx.r, ray) || { i: -1 }).i : shapeAt(ctx.r, placeAt(e)), got = under(ctx.r, { at: [e.clientX - o.left, e.clientY - o.top], place, spot: (down) => placeAt(e, down), px, picked: mine.some ? -1 : ctx.picked, met, near: met < 0 ? meets(e).i : met, touch, solid, above: !solid || ray.dir[2] < 0 });
    // (seen right from its side nothing can be pulled: there only the view turns)
    return got.do !== 'view' && !placeAt(e, got.i < 0 ? 0 : depthOf(ctx.r.shapes[got.i])) ? { do: 'none', i: -1, id: '', cursor: 'grab' } : got.do === 'size' && mine.holds(got.i) ? { ...got, do: 'move', id: '', cursor: 'move' } : got;
  }
  /** the pointer's form, and what is lit in the picture; null: neither. held: all over the page, as long as it is pulled. true: another thing is lit than before */
  const same = (a, b) => (a && a.do !== 'none' ? [a.do, a.i, a.id].join() : '') === (b && b.do !== 'none' ? [b.do, b.i, b.id].join() : '');
  function tellPointer(hit, cursor = hit ? hit.cursor : '') {
    const other = !same(hit, lit);
    lit = hit;
    for (const q of [win, view3d]) if ((q.dataset.says || '') !== cursor) q.dataset.says = cursor;
    return other;
  }
  const holds = (cursor) => { const page = doc.documentElement; if (page && (page.dataset.pulls || '') !== cursor) page.dataset.pulls = cursor; };

  // ------------------------------------------------------------------ a press, a pull
  const steps = (e) => { const px = pixel(); return { step: stepAt(ctx.form, px, fine(e)), tol: fine(e) ? 0 : CATCH * px, fine: fine(e) }; };
  /** true: it is this window's, and nobody else is to hear of it */
  function press(e) {
    if (!ctx || !ctx.r.plate || drag) return false;
    touch = e.pointerType === 'touch';
    const num = e.target && e.target.closest ? e.target.closest('[data-k]') : null;
    stopTyping();
    const adds = e.shiftKey || e.ctrlKey || e.metaKey;
    if (num && !tool && !e.button && !adds && !mine.some) { e.preventDefault(); drag = { do: 'number', key: num.dataset.k, id: e.pointerId, at: [e.clientX, e.clientY], view: { ...view }, on: false }; hold(e); return true; }
    shut();
    if (e.button === 1 || e.button === 2) { if (how !== 'plan') return false; e.preventDefault(); drag = { do: 'pan', id: e.pointerId, at: [e.clientX, e.clientY], view: { ...view }, on: false }; hold(e); return true; }
    if (e.button) return false;
    if (host.focus) host.focus({ preventScroll: true });
    const start = { id: e.pointerId, at: [e.clientX, e.clientY], r: ctx.r, on: false };
    if (tool) {
      toFace(e);
      start.r = ctx.r;
      const met = how === '3d' ? meets(e) : null, down = met && met.i !== -2 ? met.down : 0, from = placeAt(e, down);
      if (!from) return false;
      e.preventDefault();
      const q = steps(e), got = putAt(ctx.form, tool, from, null, q), caught = got.guides.length && /^(hole|circle|ring)$/.test(tool);
      ghost = { s: got.s };
      ({ guides } = got);
      // (what is pulled from its middle outward has its middle where a press would put it)
      drag = { ...start, do: 'put', from: caught ? middleOf(got.s) : from, fixed: !!caught, down };
      hold(e);
      draw();
      return true;
    }
    const pulls = how === 'plan' && ctx.side === 'top' && photo.press(e, placeAt(e), pixel());
    if (pulls) { e.preventDefault(); drag = { ...start, do: 'photo', pulls, view: { ...view } }; hold(e); return true; }
    const g = hitAt(e), { i } = g;
    tellPointer(g);
    if (g.do === 'none') return false;
    // (with Shift, or a finger when some are marked: a press marks one more. A finger that stays marks the first)
    const marks = i >= 0 && (adds || (touch && mine.some > 0)), first = ctx.picked, stays = () => { const d = drag; if (touch && !marks && i >= 0) mine.wait(i, () => drag === d && !d.on, () => { drag = null; holds(''); }); };
    // (a pull with Shift beside all shapes is a frame round some; a step reaches far, and is none of them)
    if (adds && how === 'plan' && (i < 0 ? g.do !== 'size' : !canKeep(ctx.form.shapes[i]))) { e.preventDefault(); drag = { ...start, do: 'frame', i: -1, from: placeAt(e) }; hold(e); return true; }
    if (g.do === 'size') {
      e.preventDefault();
      const down1 = i < 0 ? 0 : depthOf(ctx.r.shapes[i]), on = placeAt(e, down1);
      // (one that was not picked is it now)
      if (i >= 0 && i !== ctx.picked) ctx.pick(i, false);
      tellPointer(g);
      // (it is seldom taken right in its middle: nothing jumps)
      drag = { ...start, r: ctx.r, off: [on[0] - g.at[0], on[1] - g.at[1]], do: 'grip', i, grip: g.id, down: down1, was: ctx.copy(i), marks, first, ...(i < 0 && /^c/.test(g.id) ? { view: { ...view }, all: ctx.whole() } : {}) };
      hold(e, g.cursor);
      stays();
      draw();
      return true;
    }
    if (how === '3d' && (i < 0 || i !== ctx.picked)) { const met = shapeSeen(ctx.r, sight(e)); drag = { ...start, do: 'press', i: Math.max(-1, i), side: met ? met.side : null, marks, first, adds }; return false; }          // (the view may be turned from here: it is picked when the pointer has not moved)
    if (i < 0) { drag = { ...start, do: how === 'plan' ? 'pan' : 'press', i: -1, view: { ...view } }; if (how === 'plan') { e.preventDefault(); hold(e); } return how === 'plan'; }
    e.preventDefault();
    if (i !== ctx.picked) ctx.pick(i, false);
    tellPointer(g);
    const down = how === '3d' ? depthOf(ctx.r.shapes[i]) : 0, from = placeAt(e, down);
    if (!from) return false;
    drag = { ...start, r: ctx.r, do: 'move', i, from, from2: from, down, was: ctx.copy(i), go: mine.along(i), marks, first };
    hold(e, g.cursor);
    stays();
    draw();
    return true;
  }
  const middleOf = (s) => ['x', 'y'].map((k) => typed(s[k], ctx.form.units));
  const holder = () => (how === 'plan' ? win : view3d);
  function hold(e, cursor = '') { try { holder().setPointerCapture(e.pointerId); } catch { /* the finger is gone already */ } if (cursor) holds(cursor); }
  function pull(e) {
    if (!drag || e.pointerId !== drag.id) { hover(e); return false; }
    const by = [e.clientX - drag.at[0], e.clientY - drag.at[1]];
    if (!drag.on && Math.hypot(...by) < PULL) return drag.do !== 'press';
    drag.on = true;
    if (drag.do === 'press') { holds('grabbing'); return false; }
    if (drag.do === 'number' || (drag.do === 'photo' && drag.pulls.pan)) drag.do = 'pan';
    if (drag.do === 'pan') { holds('grabbing'); own = true; view = { ...drag.view, x: drag.view.x - by[0] / drag.view.s, y: drag.view.y + by[1] / drag.view.s }; draw(); return true; }
    // (the corner of an outline: the plate's zero goes along, so its pull is counted in the view as it was)
    if (drag.all && view) view = { ...drag.view };
    const to = placeAt(e, drag.down), q = steps(e);
    if (!to) return true;
    if (drag.do === 'photo') { drag.pulls.pull(to); draw(); return true; }
    if (drag.do === 'frame') { mine.frame(ctx.r, drag.from, to); draw(); return true; }
    if (drag.do === 'put') {
      ghost = { s: shapeFor(ctx.form, tool, drag.from, to, { ...q, fixed: drag.fixed }) };
      guides = [];
      const r = withGhost();
      draw();
      tell(e, /^(text|made)$/.test(toolOf(tool).kind) ? placeWords(r, r.shapes.length - 1) : sizeWords(r, r.shapes.length - 1));
      return true;
    }
    const got = drag.do === 'grip' ? grab(drag.r, drag.i, drag.grip, [to[0] - drag.off[0], to[1] - drag.off[1]], q) : move(drag.r, drag.i, [to[0] - drag.from[0], to[1] - drag.from[1]], drag.from, q);
    guides = got.guides;
    // (the hole in the corner that was taken, where it is now)
    if (drag.do === 'move') drag.from2 = to;
    if (got.shift) { ctx.whole(drag.all); ctx.shift(got.shift); if (how === 'plan') { own = true; view = { ...drag.view, x: drag.view.x - got.shift[0], y: drag.view.y - got.shift[1] }; } }
    if (drag.go) drag.go(got.set);
    ctx.live(drag.i, got.set);
    draw();
    tell(e, drag.do === 'grip' ? sizeWords(ctx.r, drag.i) : placeWords(ctx.r, drag.i));
    return true;
  }
  function release(e, lost = false) {
    if (!drag || e.pointerId !== drag.id) return false;
    const d = drag, putting = ghost;
    drag = null;
    guides = [];
    tag.hidden = true;
    holds('');
    if (touch || lost) tellPointer(null);
    if (d.do === 'number') { if (!lost) type(d.key); return true; }
    if (d.do === 'photo') { d.pulls.done(lost ? null : placeAt(e), d.on); draw(); return true; }
    if (d.do === 'press') {
      if (d.on || lost) return false;
      // (Shift beside all shapes: those that are marked stay so)
      if (d.i < 0 && d.adds && mine.some) return false;
      if (d.i < 0 && d.side && d.side !== ctx.side) ctx.turnTo(d.side);
      else if (d.marks && !mine.fits(d.i)) say('Only shapes of one side are marked together. Press Esc to begin on another side');
      else { ctx.pick(d.i); if (d.marks) mine.toggle(d.i, d.first); else mine.clear(); }
      ctx.reveal();
      return false;
    }
    if (d.do === 'frame') { if (d.on && !lost) mine.frame(ctx.r, d.from, placeAt(e), true); else mine.clear(); draw(); return true; }
    if (lost) { if (d.do === 'put') ghost = null; else if (d.was) { if (d.all) { ctx.whole(d.all); view = d.view; } if (d.go) d.go(null); ctx.live(d.i, d.was, true); } draw(); return true; }
    if (d.do === 'put') { ghost = null; tool = ''; bars(); if (putting && putting.s) ctx.add(putting.s, !touch); return true; }
    if (d.do === 'pan') { if (!d.on) mine.clear(); if (!d.on && ctx.picked >= 0) ctx.pick(-1); else draw(); return true; }
    if (!d.on) { if (d.marks) mine.toggle(d.i, d.first); else mine.clear(); }
    if (d.on) ctx.done(); else draw();
    ctx.reveal();
    return true;
  }
  /** something else is wanted in the middle of a pull: all is as it was before it. true: there was one */
  function quit() { if (!drag) return false; release({ pointerId: drag.id }, true); if (tool) letGo(); return true; }
  /** what a press would do here: the shape that is being put goes along, and the pointer says what can be taken */
  function hover(e) {
    if (!ctx || !ctx.r.plate || e.buttons || e.pointerType === 'touch') return;
    touch = false;
    // (a number is typed when it is pressed, a photo has its own ways)
    if (tool || photo.mode || (e.target && e.target.closest && e.target.closest('[data-k]'))) { if (tellPointer(null, !tool && photo.mode === 'move' ? 'move' : '')) draw(); }
    if (!tool && ctx.side === 'top' && photo.hover(how === 'plan' && placeAt(e), pixel())) return;
    if (tool) {
      toFace(e);
      const met = how === '3d' ? meets(e) : null, at = placeAt(e, met && met.i !== -2 ? met.down : 0), P = ctx.r.plate, far = 0.15 * Math.max(P.L, P.W), on = at && at[0] > P.left - far && at[0] < P.right + far && at[1] > P.front - far && at[1] < P.back + far;
      const got = on ? putAt(ctx.form, tool, at, null, steps(e)) : { s: null, guides: [] };
      ghost = on ? { s: got.s } : null;
      ({ guides } = got);
      over = on;
      draw();
      if (on) { const r = withGhost(); tell(e, placeWords(r, r.shapes.length - 1)); } else tag.hidden = true;
      return;
    }
    if (e.target && e.target.closest && e.target.closest('[data-k]')) return;
    if (tellPointer(hitAt(e))) draw();
  }
  // many moves come between two pictures: the last one counts
  const later = globalThis.requestAnimationFrame ? (f) => requestAnimationFrame(f) : (f) => f();
  function soon(e) {
    if (waiting) { waiting = e; return; }
    waiting = e;
    later(() => { const q = waiting; waiting = null; if (q && ctx && visible()) { if (pinch) spread(); else pull(q); } });
  }

  // ------------------------------------------------------------------ two fingers, and the wheel
  function zoom(x, y, k) {
    const P = ctx.r.plate, { w } = room(), s = Math.max(0.2 * w / Math.max(P.L, P.W) / 2, Math.min(view.s * k, 400 * w / Math.max(P.L, P.W)));
    view = { s, x: view.x + x / view.s - x / s, y: view.y - y / view.s + y / s };
    own = true;
  }
  function spread() {
    const [a, b] = [...fingers.values()], o = room(), d = Math.hypot(a[0] - b[0], a[1] - b[1]), c = [(a[0] + b[0]) / 2 - o.left, (a[1] + b[1]) / 2 - o.top];
    if (pinch.d > 0 && d > 0) zoom(pinch.c[0], pinch.c[1], d / pinch.d);
    view.x -= (c[0] - pinch.c[0]) / view.s;
    view.y += (c[1] - pinch.c[1]) / view.s;
    pinch = { d, c };
    draw();
  }
  function second(e) {
    if (e.pointerType !== 'touch') return false;
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    if (fingers.size !== 2) return false;
    if (drag) release({ pointerId: drag.id }, true);
    if (how === 'plan') { const [a, b] = [...fingers.values()], o = room(); pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), c: [(a[0] + b[0]) / 2 - o.left, (a[1] + b[1]) / 2 - o.top] }; }
    return true;
  }
  const lift = (e) => { fingers.delete(e.pointerId); if (fingers.size < 2) pinch = null; };

  // from above: all of it is this window's
  win.onpointerdown = (e) => { if (how !== 'plan' || !ctx) return; if (e.target === editing?.input) return; if (second(e) || pinch) { e.preventDefault(); return; } press(e); };
  win.onpointermove = (e) => { if (how !== 'plan' || !ctx) return; if (fingers.has(e.pointerId)) fingers.set(e.pointerId, [e.clientX, e.clientY]); if (e.target === editing?.input) return; soon(e); };
  win.onpointerup = (e) => { if (how !== 'plan' || !ctx) return; flush(e); const two = !!pinch; lift(e); if (!two && release(e)) hover(e); };
  win.onpointercancel = (e) => { lift(e); release(e, true); };
  win.onpointerleave = () => { if (tool && !drag && ghost) { ghost = over = null; draw(); } leave(); };
  const leave = () => { if (!drag && tellPointer(null)) draw(); };
  if (view3d.addEventListener) view3d.addEventListener('pointerleave', leave);
  win.oncontextmenu = (e) => e.preventDefault();
  // two presses on a traced outline: a corner more, or less (grab() with 'c')
  win.ondblclick = (e) => {
    if (how !== 'plan' || !ctx || !ctx.r.plate || tool || photo.mode) return;
    const i = [ctx.picked, -1].find((k) => (k < 0 ? ctx.r.plate.fig : figuresOf(ctx.r.shapes[k])[0] || {}).free && Object.keys(grab(ctx.r, k, 'c', placeAt(e), { tol: 9 * pixel() }).set).length);
    if (i === undefined) return;
    const got = grab(ctx.r, i, 'c', placeAt(e), { tol: 9 * pixel() });
    if (got.shift) { ctx.shift(got.shift); view = { ...view, x: view.x - got.shift[0], y: view.y - got.shift[1] }; }
    ctx.live(i, got.set);
    ctx.done();
  };
  function flush(e) { if (waiting) { waiting = null; if (!pinch) pull(e); } }
  if (win.addEventListener) win.addEventListener('wheel', (e) => { if (how !== 'plan' || !ctx || !ctx.r.plate) return; e.preventDefault(); stopTyping(); const o = room(); zoom(e.clientX - o.left, e.clientY - o.top, Math.exp(-(e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY) * 0.0015)); draw(); if (!drag) hover(e); }, { passive: false });
  // in 3D the view turns as ever, but for what is taken hold of here: that it does not hear
  const on3d = (e) => how === '3d' && visible() && e.target.tagName === 'CANVAS';
  let first = null;                        // the first finger, that the view has not heard of
  let passing = false;
  const pass = (q) => { if (!q) return; passing = true; try { canvas().dispatchEvent(new PointerEvent('pointerdown', { pointerId: q.pointerId, pointerType: 'touch', clientX: q.clientX, clientY: q.clientY, button: 0 })); } finally { passing = false; } };
  view3d.addEventListener('pointerdown', (e) => {
    if (passing || !on3d(e)) return;
    if (second(e)) { pass(first); first = null; return; }
    if (press(e)) { first = e.pointerType === 'touch' ? { pointerId: e.pointerId, clientX: e.clientX, clientY: e.clientY } : null; e.stopPropagation(); }
  }, true);
  view3d.addEventListener('pointermove', (e) => { if (!on3d(e) && !(drag && how === '3d')) { if (how === '3d') leave(); return; } if (drag && drag.id === e.pointerId && drag.do !== 'press') { soon(e); e.stopPropagation(); } else if (drag) pull(e); else if (!e.buttons) soon(e); }, true);
  for (const n of ['pointerup', 'pointercancel']) view3d.addEventListener(n, (e) => { if (how !== '3d' || !ctx) return; const mine = drag && drag.id === e.pointerId; if (mine) flush(e); lift(e); if (first && first.pointerId === e.pointerId) first = null; if (release(e, n === 'pointercancel')) e.stopPropagation(); if (mine && n === 'pointerup' && on3d(e)) hover(e); }, true);
  // (one of two fingers may come down on a number)
  top.onpointerdown = (e) => { if (how !== '3d' || !ctx || e.pointerType !== 'touch') return; e.stopPropagation(); if (second(e)) { pass(first); first = null; pass(e); } else first = { pointerId: e.pointerId, clientX: e.clientX, clientY: e.clientY }; };
  top.onpointerup = top.onpointercancel = (e) => { if (how === '3d') { lift(e); first = null; } };
  top.onclick = (e) => { if (how !== '3d' || !ctx) return; const num = e.target.closest('[data-k]'); if (num) type(num.dataset.k); };

  // ------------------------------------------------------------------ a size is typed where it stands
  function type(key) {
    stopTyping();
    const input = Object.assign(el('input', 'bb-type'), { inputMode: 'decimal', autocomplete: 'off', spellcheck: false, value: ctx.text(key) });
    editing = { key, input, was: ctx.text(key) };
    input.setAttribute('aria-label', ctx.label(key));
    input.oninput = () => ctx.type(key, input.value);
    input.onkeydown = (e) => {
      if (e.key === 'Enter') { e.preventDefault(); stopTyping(); if (host.focus) host.focus({ preventScroll: true }); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); const { was } = editing; ctx.type(key, was); stopTyping(); if (host.focus) host.focus({ preventScroll: true }); } else if (e.key === 'Tab') {
        const list = [...top.querySelectorAll('[data-k]')].map((q) => q.dataset.k), n = list.indexOf(key);
        if (list.length > 1) { e.preventDefault(); type(list[(n + (e.shiftKey ? -1 : 1) + list.length) % list.length]); }
      }
    };
    input.onblur = () => { if (editing && editing.input === input) stopTyping(); };
    win.append(input);
    stand(true);
    input.focus({ preventScroll: true });
    input.select();
  }
  /** (it stays where it is while its number is typed: the picture moves, not the hand) */
  function stand(now = false) {
    const t = [...top.querySelectorAll('[data-k]')].find((q) => q.dataset.k === editing.key);
    if (!t || !now) return;
    const o = room(), q = t.getBoundingClientRect();
    editing.input.style.left = `${Math.max(2, Math.min(o.w - 90, q.left + q.width / 2 - o.left - 43))}px`;
    editing.input.style.top = `${Math.max(2, Math.min(o.h - 38, q.top + q.height / 2 - o.top - 17))}px`;
  }
  function stopTyping() { if (!editing) return; const { input } = editing; editing = null; input.remove(); if (ctx) ctx.pause(); draw(); }

  // ------------------------------------------------------------------ keys
  const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
  function key(e) {
    if (!visible() || e.altKey || e.defaultPrevented) return;
    const t = e.target, types = /^(input|textarea|select)$/i.test(t.tagName || ''), here = host.contains(t) || ctx.box.contains(t), k = e.key.length === 1 ? e.key.toLowerCase() : e.key, stop = () => { e.preventDefault(); e.stopPropagation(); };
    if ((e.ctrlKey || e.metaKey) && (k === 'z' || k === 'y')) { if (types && !here) return; stop(); if (quit()) return; stopTyping(); if (k === 'y' || e.shiftKey) ctx.redo(); else ctx.undo(); return; }
    if (e.ctrlKey || e.metaKey) return;
    if (panel && panel.box.contains(t)) return;
    if (e.key === 'Escape') {
      if (editing) return;
      if (drag) { stop(); quit(); } else if (panel && panel.isOpen) { stop(); panel.close(); } else if (photo.escape() || mine.escape()) stop(); else if (!more.hidden) { stop(); shut(); } else if (tool) { stop(); letGo(); } else if (types && here) { stop(); host.focus({ preventScroll: true }); } else if (ctx.picked >= 0) { stop(); ctx.pick(-1); }
      return;
    }
    if (types || (t !== doc.body && !here)) return;
    if (!drag && /^(Delete|Backspace)$/.test(e.key) && mine.removed()) { stop(); return; }
    if (ctx.picked < 0 || drag || photo.mode === 'set') return;
    if (k === 'r' && ctx.turn) { if (ctx.turn(ctx.picked, e.shiftKey ? -90 : 90)) stop(); return; }
    if (ARROWS[e.key]) {
      const { step } = steps(e), i = ctx.picked, it = ctx.r.shapes[i], P = ctx.r.plate;
      stop();
      if (!(it.ok || it.ghost)) return;
      const { set } = move(ctx.r, i, ARROWS[e.key].map((v) => v * step), [P.left, P.front], { step: 0 });
      mine.along(i)(set);
      ctx.live(i, set);
      ctx.done(`key ${i}`);
    } else if (e.key === 'Delete' || e.key === 'Backspace') { stop(); ctx.remove(ctx.picked); }
  }
  doc.addEventListener('keydown', key, true);
  doc.addEventListener('pointerdown', (e) => { if (panel && !panel.box.contains(e.target) && !bar.contains(e.target)) closePanel(); if (!more.hidden && !more.contains(e.target) && !bar.contains(e.target)) shut(); }, true);
  // (its size is known once it is on the page)
  if (globalThis.ResizeObserver) new ResizeObserver(() => { if (!drag) draw(); watch(); ends(); }).observe(win);
  bars();

  return {
    /** another side is looked at now */
    turned() { own = false; seen = ''; view = null; ghost = null; guides = []; tellPointer(null); mine.clear(true); },
    /** the part that it shows from now on: {box, form, r, side, turnTo(side), picked, past, pick(i), copy(i), live(i, set), done(tag), add(shape), remove(i), roomFor(tool), text(key), label(key), type(key, text), pause(), undo(), redo()} */
    attach(next) { const other = !ctx || ctx.form !== next.form; closePanel(); stopTyping(); drag = null; ghost = null; holds(''); tellPointer(null); ctx = next; if (other) { own = false; view = null; tool = ''; how = 'plan'; sized = ''; } mine.shut(); mine.clear(); photo.attach(next); bars(); draw(); },
    /** something in it is another now */
    draw() { if (!drag) { tellPointer(null); bars(); draw(); } },
    photo,
    get how() { return how; }, get tool() { return tool; }, get drags() { return !!drag; }, show, take, quit, choose,
    /** some shapes, by their numbers, are to be kept as one's own */
    keep(which) { quit(); letGo(); mine.ask(which.every(mine.holds) ? mine.marked : which); },
    /** nothing is typed any more: the keys are for the picked shape */
    rest() { if (host.focus) host.focus({ preventScroll: true }); },
  };
}
