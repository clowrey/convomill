// next_photo.js - a photo of a part behind the plan of Build, to trace it: a gasket or an old broken part on a sheet of paper, taken with a phone. It comes in by the bar's Photo button, dropped, pasted or right
// from the phone's camera, and stays in this browser. First somebody says how big it is (the sheet's corners, or a line of a known length), which makes it a true plan; then edges and holes that are pressed
// in it are found and offered as shapes. The reckoning: photo_flat.js (the plan), photo_edges.js (edges), photo_shapes.js (which shape, which size), beside the page in photo_worker.js.
// The big window (next_build_big.js) asks it at each press and draws it; its line in the list at the left (`row`) has all that is set.
import { turnField } from '../part/both_units.js';
import { perInch, shown, typed, unitOf } from '../build-by-hand/build_design.js';
import { SIGNS } from '../build-by-hand/build_picture.js';
import { SHEETS, distanceSays, filmFocal, looksBigger, ordered, sameLook, toPlan, whichSheet } from './photo_flat.js';
import { holds } from './photo_edges.js';
import { smallOf } from '../get-ready/next_photos.js';
import { keepPhoto, keptPhoto } from './photo_kept.js';
import { lies, mapOf, onPlate, offPlate, plateFrom, plateThick, shapesOf, thickFollows, whatIs } from './photo_shapes.js';

const MOST = 2600, BYTES = 80e6;           // pixels along the longer side: more says nothing more; and how big a file may be
const NS = 'http://www.w3.org/2000/svg';
/** how far off a second known size comes out, in words. is: as the photo has it, was: as somebody says it is, in the form's unit */
export function proofWords(is, was, form) {
  const off = 100 * (is / was - 1), much = Math.abs(off), t = (v) => `${shown(+v.toFixed(form.units === 'mm' ? 1 : 3), form)} ${unitOf(form)}`;
  return { off, text: `The other one comes out ${t(is)} instead of ${t(was)}: ${much < 0.05 ? 'the same' : `${much.toFixed(1)} percent too ${off > 0 ? 'big' : 'small'}`}.${much < 0.5 ? ' That is as good as a photo gets.' : much > 3 ? ' That is a lot: look at the corners, or at the size you typed.' : ''}` };
}
/** The part is made: its photo goes with the program when somebody has ticked that, once for each program */
export async function sendAlong(photo, program, post) {
  if (!photo || !photo.keep || sent.has(`${program} ${photo.id}`)) return;
  const blob = await keptPhoto(photo.id), data = blob && await smallOf(blob);
  if (!data) return;
  sent.add(`${program} ${photo.id}`);
  await post('/api/photos', { action: 'add', program, holding: 0, when: 'end', data });
}
const sent = new Set();
const HELP = 'A photo says where things are to about a hundredth of an inch, not better. Measure with calipers what has to fit.';

const box4 = (pts) => [0, 1].map((k) => Math.min(...pts.map((p) => p[k]))).concat([0, 1].map((k) => Math.max(...pts.map((p) => p[k]))));
/** where a box of that size [w, h] goes in a window [W, H] so that it covers least of boxes [x0, y0, x1, y1]: [left, top]. head: what is kept free at the top, for its buttons */
export function offerAt([W, H], [w, h], boxes, head = 58) {
  const low = Math.max(4, H - h - 10), high = Math.max(4, Math.min(low, head)), wide = Math.max(0, W - w - 8), places = [];
  for (let j = 0; j <= 10; j += 1) for (let i = 0; i <= 12; i += 1) places.push([Math.max(4, wide * i / 12 + 4), low + (high - low) * j / 10]);
  const covers = ([x, y]) => boxes.reduce((n, [x0, y0, x1, y1]) => n + Math.max(0, Math.min(x1, x + w) - Math.max(x0, x)) * Math.max(0, Math.min(y1, y + h) - Math.max(y0, y)), 0);
  // (as low as it can be, and in the middle)
  return places.map((p) => ({ p, n: Math.round(covers(p)), far: low - p[1] + 0.4 * Math.abs(p[0] - (W - w) / 2) })).sort((a, b) => a.n - b.n || a.far - b.far)[0].p.map(Math.round);
}

/** env: {host: the big window, win: the part of it with the plan, say(text), redraw(): the window draws itself again, bars(): and its bar, fit()} */
export function createPhoto(el, { host, win, say, redraw, bars, fit }) {
  const doc = host.ownerDocument, page = doc.defaultView || globalThis, mk = (tag, cls = '') => { const e = doc.createElementNS ? doc.createElementNS(NS, tag) : doc.createElement(tag); if (cls) e.setAttribute('class', cls); return e; };
  const button = (text, act, cls = '', title = '') => { const b = el('button', cls, text); b.type = 'button'; b.onclick = act; if (title) { b.title = title; b.setAttribute('aria-label', title); } return b; };
  const sign = (name, words, act) => { const b = button('', act); b.innerHTML = SIGNS[name]; b.append(el('span', '', words)); b.dataset.tool = name; return b; };
  const row = el('div', 'bd-row bp-row'), flat = el('canvas', 'bp-flat'), lines = mk('svg', 'bp-lines'), offer = el('div', 'bp-offer'), menu = el('div', 'bb-more bp-menu'), set = el('div', 'bp-set'), pics = el('canvas', 'bp-pic'), marks = mk('svg', 'bp-marks'), glass = el('canvas', 'bp-glass');
  const main = sign('photo', 'Photo', () => { if (menu.hidden && !photo()) openMenu(); else if (photo()) { shut(); open = true; setOpen(true); reveal(); } else shut(); }), edge = sign('edge', 'Edge', () => trace(mode !== 'edge'));
  let ctx = null, pic = null, raster = null, found = null, mode = '', open = true, busy = '', wrong = '', no = 0, worker = null, chosen = null, over = -1, taken = new Set(), key = '', loading = '';
  let how = 'sheet', view = null, held = null, proof = null, draft = null, last = null, snapping = null, snapped = '';             // of the window in which its size is said: draft: {quad, sheet, own, line, mm, thick, far} as typed
  const waiting = new Map(), fingers = new Map();
  const photo = () => (ctx && ctx.form.photo) || null, form = () => ctx.form, per = () => perInch(form()) / 25.4, len = (text) => { const v = typed(text, form().units); return v > 0 ? v / per() : 0; }, show = (mm, digits = form().units === 'mm' ? 1 : 2) => String(+(mm * per()).toFixed(digits));
  set.append(pics, marks, glass);
  set.hidden = offer.hidden = menu.hidden = glass.hidden = true;
  main.setAttribute('aria-haspopup', 'true');
  edge.hidden = true;
  edge.className = 'bp-edge';
  for (const n of ['onpointerdown', 'onpointermove', 'onpointerup', 'ondblclick']) offer[n] = (e) => e.stopPropagation();          // (it lies in the plan's window, but is not for it)
  win.prepend(flat);
  win.append(lines, offer);
  host.append(set, menu);

  // ------------------------------------------------------------------ the reckoning, beside the page
  function ask(m, give = []) {
    if (!worker) worker = new Promise((ok) => {
      let w = null;
      try { w = new Worker(new URL('./photo_worker.js', import.meta.url), { type: 'module' }); } catch { /* then here */ }
      if (w) { w.onmessage = (e) => hear(e.data); w.onerror = (e) => { if (e.preventDefault) e.preventDefault(); for (const [n, q] of waiting) { waiting.delete(n); q.no(new Error('That did not work in this browser')); } }; ok((q, g) => w.postMessage(q, g)); } else import('./photo_work.js').then(({ createPhotoWork }) => { const work = createPhotoWork((q) => hear(q)); ok((q) => setTimeout(() => work(q), 0)); });
    });
    const n = (no += 1);
    return new Promise((ok, bad) => { waiting.set(n, { ok, no: bad, more: m.more }); worker.then((send) => send({ ...m, more: undefined, no: n }, give)); });
  }
  function hear(m) { const q = waiting.get(m.no); if (!q) return; if (m.error) { waiting.delete(m.no); q.no(new Error(m.error)); } else if (q.more && m.found === undefined && !m.none) q.more(m); else { waiting.delete(m.no); q.ok(m); } }

  // ------------------------------------------------------------------ a picture comes in
  const picker = Object.assign(el('input'), { type: 'file', accept: 'image/*', hidden: true });
  picker.onchange = () => { const f = picker.files && picker.files[0]; picker.value = ''; if (f) take(f); };
  host.append(picker);
  function pick(camera) { shut(); if (camera) picker.setAttribute('capture', 'environment'); else picker.removeAttribute('capture'); picker.click(); }
  function openMenu() {
    const touch = !!(page.matchMedia && page.matchMedia('(pointer: coarse)').matches);
    menu.replaceChildren(...(touch ? [button('Take a photo', () => pick(true))] : []), button('Choose a picture', () => pick(false)), button('Try it with an example', () => example()), el('p', 'dim', touch ? 'Lay the part on a sheet of paper, all four corners of the sheet in the picture, and hold the phone straight above it. Daylight is best: a lamp throws a hard shadow.' : 'Or drop one here, or paste it. Lay the part on a sheet of paper and have all four corners of the sheet in the picture. Daylight is best: a lamp throws a hard shadow.'));
    menu.hidden = false;
    const at = main.getBoundingClientRect(), home = host.getBoundingClientRect();
    menu.style.left = `${Math.max(6, Math.min(home.width - 270, at.left - home.left))}px`;
    main.setAttribute('aria-expanded', 'true');
  }
  function shut() { menu.hidden = true; main.setAttribute('aria-expanded', 'false'); }
  async function example() {
    shut();
    try { const r = await page.fetch(new URL('./photo_example.jpg', import.meta.url).href); if (!r.ok) throw new Error(); await take(await r.blob()); } catch { say('The example did not come'); }
  }
  /** a file, or a picture that was pasted */
  async function take(file) {
    shut();
    if (!ctx) return;
    if (file.size > BYTES) { say('That picture is too big: 80 MB at most'); return; }
    const mine = (loading = `${Math.random()}`);
    stop();
    busy = 'One moment: the picture is read';
    openSet();
    try {
      const bytes = new Uint8Array(await file.arrayBuffer()), focal = filmFocal(bytes), img = await decoded(new page.Blob([bytes], { type: file.type || 'image/jpeg' }));
      const w0 = img.width || img.naturalWidth, h0 = img.height || img.naturalHeight, k = Math.min(1, MOST / Math.max(w0, h0)), w = Math.round(w0 * k), h = Math.round(h0 * k);
      if (mine !== loading) return;
      if (Math.min(w, h) < 60) throw new Error('That picture is too small');
      Object.assign(pics, { width: w, height: h });
      const g = pics.getContext('2d', { willReadFrequently: true });
      g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, w, h);
      if (img.close) img.close();
      const id = Array.from({ length: 12 }, () => 'abcdefghijkmnpqrstuvwxyz23456789'[Math.floor(Math.random() * 32)]).join('');
      const blob = await new Promise((ok) => { pics.toBlob(ok, 'image/jpeg', 0.92); });
      if (blob && !(await keepPhoto(id, blob))) say('This browser keeps no pictures: the photo is gone when the page is loaded anew');
      pic = { id, w, h, focal };
      draft = { quad: null, line: null, sheet: '', own: ['', ''], mm: '', thick: '', far: '', bend: 0 };
      proof = null; view = null; how = 'sheet';
      busy = 'Looking for the sheet of paper';
      render(); drawSet();
      const got = await opened(true);
      if (mine !== loading || !pic || pic.id !== id) return;
      busy = '';
      // (dark, and like no sheet that there is: that is the part itself, on a bigger sheet)
      const like = got.sheet && whichSheet(pic, got.sheet.quad, pic.focal, got.sheet.bend);
      if (like && !(got.sheet.dark && like.odd > 0.03)) { Object.assign(draft, { quad: got.sheet.quad, bend: got.sheet.bend, found: true }); whichOne(); } else { how = 'line'; wrong = 'No sheet of paper was found in it. Pull a line over something whose length you know, or choose Sheet of paper and pull its corners into place.'; }
      render(); drawSet();
    } catch (e) { if (mine !== loading) return; busy = ''; askedNoMore(); closeSet(); say(/small|big/.test(e.message) ? e.message : 'This browser can\'t read that picture. Send it as a JPEG'); }
  }
  async function decoded(blob) {
    if (page.createImageBitmap) try { return await page.createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch { /* some can't */ }
    const url = page.URL.createObjectURL(blob), img = new page.Image();
    try { img.src = url; await img.decode(); return img; } finally { setTimeout(() => page.URL.revokeObjectURL(url), 1000); }
  }
  /** the pixels go to the reckoning */
  function opened(look) { const { data } = pics.getContext('2d').getImageData(0, 0, pic.w, pic.h); pic.there = true; return ask({ do: 'open', w: pic.w, h: pic.h, data: data.buffer, look }, [data.buffer]); }
  /** which sheet it is, by its looks; not over what somebody has said */
  function whichOne() { const q = whichSheet(pic, draft.quad, pic.focal, draft.bend); if (!q) return; if (!draft.said) draft.sheet = q.id; draft.size = q.size; }

  // ------------------------------------------------------------------ how big it is: the picture as it is, with marks to pull
  function openSet() { mode = 'set'; open = true; set.hidden = false; offer.hidden = true; host.classList.add('bp-setting'); setOpen(true); render(); bars(); if (row.scrollIntoView) row.scrollIntoView({ block: 'start' }); }
  /** what is asked just now goes into the browser's store with the part, so that it is there after the page was loaded anew. Without a photo to ask about: nothing */
  function noteAsked() {
    if (!ctx || !ctx.asked || mode !== 'set' || !pic || !draft) return;
    const { found: seen1, ...rest } = draft;
    ctx.asked({ id: pic.id, w: pic.w, h: pic.h, focal: pic.focal, how: how === 'proof' ? last : how, draft: { ...rest, found: !!seen1 } });
  }
  function askedNoMore() { if (ctx && ctx.asked) ctx.asked(null); }
  /** and there it is again */
  async function bring(q) {
    const mine = (loading = `${Math.random()}`);
    busy = 'One moment: the photo comes back';
    openSet();
    try {
      await again(q);
      if (mine !== loading) return;
      how = q.how; draft = q.draft; proof = null; view = null;
      if (!draft.quad && how === 'sheet') { const got = await opened(true); if (mine !== loading) return; if (got.sheet) { Object.assign(draft, { quad: got.sheet.quad, bend: got.sheet.bend, found: true }); whichOne(); } else how = 'line'; }
      busy = '';
      render(); drawSet();
    } catch { if (mine !== loading) return; busy = ''; askedNoMore(); closeSet(); say('The photo is not in this browser any more. Choose it once more'); }
  }
  function closeSet() { if (mode === 'set') mode = ''; set.hidden = glass.hidden = true; held = null; host.classList.remove('bp-setting'); render(); bars(); redraw(); }
  const room = () => { const q = set.getBoundingClientRect(); return { w: q.width || 700, h: q.height || 500, left: q.left, top: q.top }; };
  function fitSet() { const { w, h } = room(), s = Math.min((w - 24) / pic.w, (h - 24) / pic.h); view = { s, x: (pic.w - w / s) / 2, y: (pic.h - h / s) / 2 }; }
  const seen = ([x, y]) => [(x - view.x) * view.s, (y - view.y) * view.s], under = (e) => { const o = room(); return [view.x + (e.clientX - o.left) / view.s, view.y + (e.clientY - o.top) / view.s]; };
  /** what can be pulled now: [name, place] */
  const ends = () => (!draft ? [] : how === 'sheet' ? (draft.quad || []).map((p, i) => [`q${i}`, p]) : how === 'line' ? (draft.line || []).map((p, i) => [`l${i}`, p]) : proof ? proof.line.map((p, i) => [`p${i}`, p]) : []);
  function drawSet() {
    if (set.hidden || !pic || !draft) { marks.innerHTML = ''; return; }
    if (!view) fitSet();
    pics.style.transform = `translate(${-view.x * view.s}px, ${-view.y * view.s}px) scale(${view.s})`;
    const out = [], line = (list, cls, close) => out.push(`<path class="${cls}" d="M${list.map((p) => seen(p).map((v) => v.toFixed(1)).join(' ')).join('L')}${close ? 'Z' : ''}"/>`), dots = (list, name) => list.forEach((p, i) => { const [x, y] = seen(p); out.push(`<circle class="bp-end${held && held.name === `${name}${i}` ? ' on' : ''}" data-end="${name}${i}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="11"/><circle class="bp-dot" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="1.6"/>`); });
    const word = (list, text) => { const [a, b] = list.map(seen); out.push(`<text x="${((a[0] + b[0]) / 2).toFixed(1)}" y="${((a[1] + b[1]) / 2 - 12).toFixed(1)}">${text.replace(/[<&>]/g, '')}</text>`); };
    if (how === 'sheet' && draft.quad) { line(ordered(draft.quad) || draft.quad, 'bp-quad', true); dots(draft.quad, 'q'); }
    if (how === 'line' && draft.line) { line(draft.line, 'bp-line'); dots(draft.line, 'l'); if (draft.mm) word(draft.line, `${draft.mm} ${unitOf(form())}`); }
    if (how === 'proof' && proof) { line(proof.line, 'bp-line two'); dots(proof.line, 'p'); if (proof.is) word(proof.line, `${shown(+proof.is.toFixed(3), form())}`); }
    marks.innerHTML = out.join('');
    if (!held && !busy) noteAsked();
  }
  /** a round piece of the picture, three times as big, beside the finger */
  function magnify(e, p) {
    const o = room(), R = 64, g = glass.getContext && glass.getContext('2d');
    if (!g) return;
    if (glass.width !== 2 * R) Object.assign(glass, { width: 2 * R, height: 2 * R });
    const k = Math.max(3 * view.s, 1.5), n = R / k;
    g.fillStyle = '#111'; g.fillRect(0, 0, 2 * R, 2 * R);
    g.imageSmoothingEnabled = k < 4;
    g.drawImage(pics, p[0] - n, p[1] - n, 2 * n, 2 * n, 0, 0, 2 * R, 2 * R);
    g.strokeStyle = '#ffb000'; g.lineWidth = 1; g.beginPath(); g.moveTo(R, 0); g.lineTo(R, R - 5); g.moveTo(R, R + 5); g.lineTo(R, 2 * R); g.moveTo(0, R); g.lineTo(R - 5, R); g.moveTo(R + 5, R); g.lineTo(2 * R, R); g.stroke();
    const x = e.clientX - o.left, y = e.clientY - o.top, up = y > 2 * R + 46;
    glass.style.left = `${Math.max(4, Math.min(o.w - 2 * R - 4, up ? x - R : x > o.w / 2 ? x - 2 * R - 46 : x + 46))}px`;
    glass.style.top = `${up ? y - 2 * R - 40 : Math.max(4, Math.min(o.h - 2 * R - 4, y - R))}px`;
    glass.hidden = false;
  }
  const put = (name, p) => { const i = Number(name[1]), q = [Math.max(0, Math.min(pic.w, p[0])), Math.max(0, Math.min(pic.h, p[1]))]; if (name[0] === 'q') { draft.quad = draft.quad.map((v, k) => (k === i ? q : v)); draft.bend = 0; } else if (name[0] === 'l') draft.line = draft.line.map((v, k) => (k === i ? q : v)); else { proof.line = proof.line.map((v, k) => (k === i ? q : v)); weigh(); } };
  set.onpointerdown = (e) => {
    if (!pic || !draft || busy || (e.button && e.button !== 1)) return;
    e.preventDefault();
    if (e.pointerType === 'touch') { fingers.set(e.pointerId, [e.clientX, e.clientY]); if (fingers.size > 1) { if (held && held.back) held.back(); held = { pinch: true }; glass.hidden = true; return; } }
    const p = under(e), reach = (e.pointerType === 'touch' ? 30 : 16) / view.s, near = ends().map(([name, q]) => ({ name, q, d: Math.hypot(q[0] - p[0], q[1] - p[1]) })).filter((q) => q.d < reach).sort((a, b) => a.d - b.d)[0];
    try { set.setPointerCapture(e.pointerId); } catch { /* gone already */ }
    const old = { quad: draft.quad, bend: draft.bend, line: draft.line, proof: proof && { ...proof } }, back = () => { Object.assign(draft, { quad: old.quad, bend: old.bend, line: old.line }); if (proof || old.proof) proof = old.proof; };
    if (near && e.button !== 1) { held = { name: near.name, off: [near.q[0] - p[0], near.q[1] - p[1]], from: [e.clientX, e.clientY], back, id: e.pointerId }; magnify(e, near.q); } else if (e.button !== 1 && (how === 'line' || how === 'proof')) {
      // a new line begins here
      held = { name: how === 'line' ? 'l1' : 'p1', off: [0, 0], from: [e.clientX, e.clientY], back, fresh: true, id: e.pointerId };
      if (how === 'line') draft.line = [p, p]; else proof = { ...(proof || { was: '' }), line: [p, p] };
      magnify(e, p);
    } else held = { pan: { ...view }, from: [e.clientX, e.clientY], id: e.pointerId };
    drawSet();
  };
  set.onpointermove = (e) => {
    if (!held || !pic) return;
    if (held.pinch) {
      if (!fingers.has(e.pointerId) || fingers.size < 2) return;
      const o = room(), [a, b] = [...fingers.values()], d0 = Math.hypot(a[0] - b[0], a[1] - b[1]), c0 = [(a[0] + b[0]) / 2 - o.left, (a[1] + b[1]) / 2 - o.top];
      fingers.set(e.pointerId, [e.clientX, e.clientY]);
      const [u, v] = [...fingers.values()], d = Math.hypot(u[0] - v[0], u[1] - v[1]), c = [(u[0] + v[0]) / 2 - o.left, (u[1] + v[1]) / 2 - o.top];
      if (d0 > 0) zoom(c0, d / d0);
      view.x -= (c[0] - c0[0]) / view.s; view.y -= (c[1] - c0[1]) / view.s;
      drawSet(); return;
    }
    if (e.pointerId !== held.id) return;
    if (held.pan) { view = { ...held.pan, x: held.pan.x - (e.clientX - held.from[0]) / held.pan.s, y: held.pan.y - (e.clientY - held.from[1]) / held.pan.s }; drawSet(); return; }
    const p = under(e), at = [p[0] + held.off[0], p[1] + held.off[1]];
    put(held.name, at); magnify(e, at); drawSet();
    if (how === 'proof') render(true);
  };
  set.onpointerup = set.onpointercancel = async (e) => {
    fingers.delete(e.pointerId);
    if (!held || (held.pinch ? fingers.size > 1 : e.pointerId !== held.id)) return;
    const h = held;
    held = null; glass.hidden = true;
    if (h.pinch) return;
    if (e.type === 'pointercancel') { if (h.back) h.back(); drawSet(); render(); return; }
    const far = Math.hypot(e.clientX - h.from[0], e.clientY - h.from[1]);
    if (h.fresh && far < 6) { h.back(); drawSet(); return; }
    if (h.pan) return;
    wrong = '';
    drawSet(); render();
    if (h.name[0] === 'l' && h.fresh) focus('mm');
    if (h.name[0] === 'p' && h.fresh) focus('was');
    if (h.name[0] !== 'q') return;
    // to the sheet's edges that are near. The same corner moved a little once more: somebody knows better
    const knows = snapped === h.name && far < 14;
    snapped = knows ? '' : h.name;
    if (!knows) { const q = draft.quad; snapping = ask({ do: 'snap', quad: q, reach: Math.min(90, 22 / view.s) }).catch(() => null); const got = await snapping; snapping = null; if (draft && draft.quad === q && got && got.sheet && got.sheet.quad.every((p) => q.some((v) => Math.hypot(v[0] - p[0], v[1] - p[1]) < 34 / view.s))) Object.assign(draft, { quad: got.sheet.quad, bend: got.sheet.bend }); }
    if (draft && draft.quad) whichOne();
    drawSet(); render();
  };
  if (set.addEventListener) set.addEventListener('wheel', (e) => { if (!pic || !view) return; e.preventDefault(); const o = room(); zoom([e.clientX - o.left, e.clientY - o.top], Math.exp(-(e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY) * 0.0015)); drawSet(); }, { passive: false });
  function zoom([x, y], k) { const o = room(), least = 0.5 * Math.min(o.w / pic.w, o.h / pic.h), s = Math.max(least, Math.min(12, view.s * k)); view = { s, x: view.x + x / view.s - x / s, y: view.y + y / view.s - y / s }; }

  /** how thick the part is: as typed here, or else as the plate is */
  function thickSaid() {
    if (draft.thick.trim()) return { thick: len(draft.thick), own: true };
    const as = { ...form(), photo: { ...photo(), id: pic.id, w: pic.w, h: pic.h, focal: pic.focal, how: 'sheet', quad: ordered(draft.quad) || draft.quad, size: draft.size || [297, 210], bend: draft.bend, far: len(draft.far), thick: 0, own: false } };
    thickFollows(as);
    return { thick: as.photo.thick, own: false };
  }
  /** what is said of its size as a photo of the form; null: something is missing yet */
  function asPhoto() {
    if (!pic || !draft) return null;
    // (another picture of it begins in the middle of the plate)
    const was = photo() && photo().id === pic.id ? photo() : null, base = { id: pic.id, w: pic.w, h: pic.h, focal: pic.focal, at: was ? was.at : null, turn: was ? was.turn : 0, fade: was ? was.fade : 0.8, locked: true, off: false, scale: draft.scale || 1, keep: !!(was && was.keep) }, kind = how === 'proof' ? last : how;
    if (kind === 'line') { const mm = len(draft.mm); return draft.line && mm ? { ...base, how: 'line', line: draft.line, mm } : null; }
    if (!draft.quad || !draft.sheet) return null;
    let size = draft.size;
    if (draft.sheet === 'own') { const q = draft.own.map(len); if (!(q[0] && q[1])) return null; const long = (draft.size && draft.size[0] < draft.size[1]) !== (q[0] < q[1]); size = long ? [q[1], q[0]] : q; } else { const s = SHEETS.find(([id]) => id === draft.sheet); size = draft.size && draft.size[0] < draft.size[1] ? [s[3], s[2]] : [s[2], s[3]]; }
    return { ...base, how: 'sheet', quad: ordered(draft.quad) || draft.quad, size, sheet: draft.sheet, bend: draft.bend, ...thickSaid(), far: len(draft.far) };
  }
  /** the second known size, as the plan has it now */
  function weigh() { const q = asPhoto(), map = q && mapOf(q); if (!proof) return; proof.is = map && proof.line ? (() => { const [a, b] = proof.line.map((p) => toPlan(map, p)); return Math.hypot(a[0] - b[0], a[1] - b[1]) * q.scale * per(); })() : 0; }
  async function use() {
    // (a corner may be on its way to the sheet's edges still)
    if (snapping) { await snapping; await null; if (!draft || mode !== 'set') return; }
    // (a number that can't be read would quietly count as none)
    const odd1 = how === 'sheet' && [['thick', 'How thick the part is'], ['far', 'How far the phone was']].find(([k]) => { const v = draft[k].trim() ? typed(draft[k], form().units) : 0; return v === null || !(v >= 0); });
    if (odd1) { wrong = `${odd1[1]}: that is no size`; render(); focus(odd1[0]); return; }
    const q = asPhoto(), map = q && mapOf(q);
    if (!map) { wrong = how === 'sheet' ? (draft.quad ? 'Say which sheet it is' : 'Pull the four corners onto those of the sheet') : 'Pull a line over something, and type how long that is'; render(); return; }
    if (map.high && q.thick > 0.5 * map.high) { wrong = 'The part can\'t be as thick as that: the phone was hardly further away'; render(); return; }
    const P = ctx.r.plate, was = photo(), bigger = (o) => JSON.stringify([o.how, o.quad, o.size, o.line, o.mm, o.scale, o.thick, o.far]), old = traced();
    if (was && old && bigger(was) !== bigger(q)) say('What was traced before keeps its old numbers. Take it anew where they matter');
    const plate1 = plateThick(form());
    if (!q.at) q.at = P ? P.mid.map((v) => v / per()) : [0, 0];
    form().photo = q;
    if (laidAs(q) !== key) key = '';          // (said to the end: it is laid at once)
    askedNoMore();
    // (a thickness that was typed for the plate stays, also where another one was typed here)
    if (q.own && q.thick && !plate1) form().plate.t = shown(q.thick * per(), form()); else if (q.own && q.thick && Math.abs(plate1 - q.thick) > 0.05) say(`The plate stays ${shown(plate1 * per(), form())} ${unitOf(form())} thick, as you typed it`);
    taken = new Set();
    closeSet();
    ctx.all();
    trace(true);
    fit();
  }

  // ------------------------------------------------------------------ behind the plan
  function out() { stop(); loading = ''; askedNoMore(); if (mode === 'set') closeSet(); pic = raster = found = draft = null; key = busy = wrong = ''; if (form().photo) { delete form().photo; ctx.all(); } render(); bars(); redraw(); }
  let layTid = 0;
  const traced = () => [form().plate, ...form().shapes].some((s) => s.read);
  const laidAs = (q) => JSON.stringify([q.id, q.how, q.quad, q.size, q.line, q.mm, q.bend, q.far, `thick ${q.thick || 0}`]);
  /** its picture as seen from above, once for each way it is laid */
  async function lay(anew = false) {
    const q = photo(), now = q ? laidAs(q) : '', but = (k) => k.replace(/"thick [^"]*"\]$/, '');
    if (now === key) return;
    // (only the plate is thicker or thinner now: once it is typed to the end, and no letter of it anew)
    const thicker = !!raster && !!now && but(now) === but(key);
    if (thicker && mode === 'set') return;          // (somebody is in the form for its size, which would go meanwhile: once that is shut)
    if (thicker && !anew) { clearTimeout(layTid); layTid = setTimeout(() => lay(true), 600); return; }
    if (thicker) { taken = new Set(); if (traced()) say('The photo is laid anew, for a part as thick as that. What was traced before keeps its old numbers. Take it anew where they matter'); }
    key = now;
    raster = found = null;
    chosen = null; over = -1;
    if (!q) { busy = wrong = ''; if (mode === 'edge' || mode === 'move') mode = ''; offer.hidden = true; render(); bars(); }
    if (!q || !q.how) return;
    busy = 'One moment: the photo is laid flat'; render();
    try {
      if (!pic || pic.id !== q.id) await again(q);
      if (now !== key) return;
      if (!pic.there) await opened(false);
      const map = mapOf(q);
      if (!map) throw new Error('Say anew how big it is');
      const got = await ask({ do: 'flat', map, thick: q.thick || 0, quad: q.quad || null, more(m) { if (now !== key) return; Object.assign(flat, { width: m.raster.w, height: m.raster.h }); flat.getContext('2d').putImageData(new page.ImageData(new Uint8ClampedArray(m.data), m.raster.w, m.raster.h), 0, 0); ({ raster } = m); busy = 'Looking for edges'; render(); redraw(); } });
      if (now !== key) return;
      found = got.found || [];
      busy = '';
      wrong = found.length ? '' : 'No edges were found in it. Holes and pockets can still be put over it by hand: it lies behind the plan.';
    } catch (e) { if (now !== key) return; busy = ''; wrong = e.message; }
    render(); redraw(); bars();
  }
  /** the picture out of the browser's store */
  async function again(q) {
    const blob = await keptPhoto(q.id), img = blob && await decoded(blob);
    if (!img) throw new Error('The photo itself is not in this browser any more. What was traced from it stays');
    Object.assign(pics, { width: q.w, height: q.h });
    pics.getContext('2d', { willReadFrequently: true }).drawImage(img, 0, 0, q.w, q.h);
    pic = { id: q.id, w: q.w, h: q.h, focal: q.focal };
  }
  /** how big it is, once more */
  async function resize() {
    const q = photo();
    if (!q || busy) return;
    stop();
    if (!pic) try { await again(q); } catch (e) { wrong = e.message; render(); return; }
    how = q.how || 'sheet';
    const say1 = (mm) => (mm ? shown(mm * per(), form()) : '');
    draft = { quad: q.quad || null, size: q.size, sheet: q.sheet || '', said: true, own: q.size ? q.size.map(say1) : ['', ''], line: q.line || null, mm: say1(q.mm), thick: q.own ? say1(q.thick) || '0' : '', far: say1(q.far), bend: q.bend || 0, scale: q.scale };
    view = null; proof = null; wrong = '';
    openSet(); drawSet();
  }

  // ------------------------------------------------------------------ edges
  /** while edges are pressed the plate's own sizes are away: they lie right over the photo's edges. And a plate that is not traced yet is not the part */
  function marked() { host.classList.toggle('bp-edging', mode === 'edge'); host.classList.toggle('bp-untraced', !!photo() && !/=/.test(form().plate.read || '')); }
  const FIRST = 'Press the edge of the part first, then its holes', untraced = () => !!found && found.some((f) => f.inside < 0) && !/=/.test(form().plate.read || '');
  function trace(on) { if (on && !photo()) return; mode = on ? 'edge' : ''; chosen = null; over = -1; offer.hidden = true; if (on) env0.free(); bars(); drawOffer(); render(); redraw(); }
  /** nothing of the photo is in the hand any more */
  function stop() { if (mode === 'edge' || mode === 'move') { const was = mode; mode = ''; chosen = null; over = -1; offer.hidden = true; if (was === 'move' && photo()) photo().locked = true; render(); bars(); return true; } return false; }
  const env0 = { free() {} };
  /** which of those that were found lies at p (in the form's unit), near: how far beside it still counts. -1: none */
  function which(p, near) {
    if (!found || !photo()) return -1;
    const q = offPlate(photo(), form(), p), n = near / per() / photo().scale;
    let best = -1, least = n;
    for (const f of found) { for (let i = 0; i < f.pts.length; i += 1) { const a = f.pts[i], b = f.pts[(i + 1) % f.pts.length], u = [b[0] - a[0], b[1] - a[1]], t = Math.max(0, Math.min(1, ((q[0] - a[0]) * u[0] + (q[1] - a[1]) * u[1]) / (u[0] * u[0] + u[1] * u[1] || 1))), d = Math.hypot(q[0] - a[0] - t * u[0], q[1] - a[1] - t * u[1]); if (d < least) { least = d; best = f.id; } } }
    if (best >= 0) return best;
    // in the middle of a hole that hole is meant; in the middle of the part nothing is
    const round = found.filter((f) => f.inside >= 0 && holds(f.pts, q)).sort((a, b) => a.area - b.area)[0];
    return round ? round.id : -1;
  }
  /** what of it is on the plate already, as it is now: the number of the shape, -1: nothing */
  const there1 = (id) => { const f = found.find((q) => q.id === id), r = ctx.r; return f && r && r.shapes ? lies(r.shapes, f, form()) : -1; };
  const asPlate = (id) => taken.has(id) && /=/.test(form().plate.read || '');
  function choose(id) {
    if (id >= 0 && !(chosen && chosen.id === id) && there1(id) >= 0) { chosen = null; say('That one is in the part already. Its numbers are in the list at the left'); drawOffer(); redraw(); return; }
    if (id < 0) { chosen = null; if (found) say(found.length ? 'There is no edge here. Press right on one, or put a hole or a pocket there by hand' : 'No edges were found in this photo'); } else if (chosen && chosen.id === id) { accept(); return; } else {
      const w = whatIs(found, id, form());
      chosen = { id, w, role: w.role === 'plate' && asPlate(id) ? w.roles[0][0] : w.role, size: '', together: !!w.alike && !w.alike.loose };
    }
    drawOffer(); redraw();
  }
  function drawOffer() {
    offer.hidden = !chosen || mode !== 'edge';
    if (offer.hidden) return;
    const { w } = chosen, head = el('div', 'bp-what'), chips = (list, now, act, label) => { const d = el('div', 'bp-chips'); d.setAttribute('role', 'group'); d.setAttribute('aria-label', label); d.append(...list.map(([v, text, more]) => { const b = button(text, () => { act(v); drawOffer(); redraw(); }, v === now ? 'on' : ''); if (more) b.append(el('small', '', more)); b.setAttribute('aria-pressed', String(v === now)); return b; })); return d; };
    const out1 = [head], hole = chosen.role === 'hole';
    head.append(el('b', '', chosen.role === 'plate' ? 'The part\'s outline' : (w.roles.find(([r]) => r === chosen.role) || ['', ''])[1]), el('span', '', `the photo says ${w.raw}`));
    out1.push(chips(w.roles, chosen.role, (v) => { chosen.role = v; chosen.size = ''; }, 'What it is'));
    if (hole) { const own = chosen.together && w.alike && w.alike.loose ? w.alike : w, list = own.sizes.map((s) => [s.text, s.name.startsWith('for a') ? `\u2300${s.text}` : s.name.replace(/ in$/, '"'), s.name.startsWith('for a') ? s.name : /^\d+(\.\d+)? /.test(s.name) || s.name.startsWith(s.text) ? '' : s.text]); if (!list.some(([v]) => v === own.dia)) list.push([own.dia, own.dia, own === w ? 'as read' : 'in the middle']); out1.push(chips(list, chosen.size || list[0][0], (v) => { chosen.size = v; }, 'Which size')); }
    if (hole && w.alike) out1.push(chips([[true, `All ${w.alike.n}${w.alike.loose ? '' : ' alike'}`, w.alike.pattern ? w.alike.pattern.words : 'each by itself'], [false, 'Only this one']], chosen.together, (v) => { chosen.together = v; if (w.alike.loose) chosen.size = ''; }, 'How many'));
    if (w.unsure) out1.push(el('p', 'bp-unsure', `${w.unsure}.`));
    const end = el('div', 'bp-end-row');
    end.append(button('Take it', accept, 'solid'), button('No', () => { chosen = null; drawOffer(); redraw(); }, 'quiet'));
    out1.push(end);
    offer.replaceChildren(...out1);
  }
  function accept() {
    const { id, role, size, together, w } = chosen;
    chosen = null;
    if (role === 'plate') {
      const got = plateFrom(found, id, form());
      if (!got) { say('That outline can\'t be used'); drawOffer(); redraw(); return; }
      ctx.shift(got.shift);
      Object.assign(form(), { photo: got.photo });
      Object.assign(form().plate, got.plate);
      taken = new Set([id]);
      ctx.all();
      fit();
      say(form().photo.thick ? 'The plate is as big as that now' : 'The plate is as big as that now. Type how thick it is');
    } else {
      const list = shapesOf(found, id, form(), { role, size, together });
      if (!list.length) say('That can\'t be used as it is: put a pocket over it by hand'); else ctx.addAll(list);
    }
    drawOffer(); render(); redraw();
  }

  // ------------------------------------------------------------------ its line in the list
  function focus(name) { const q = row.querySelector(`[data-photo="${name}"]`); if (q && q.focus) { q.focus({ preventScroll: true }); q.select(); if (q.scrollIntoView) q.scrollIntoView({ block: 'nearest' }); } }
  function reveal() { if (row.scrollIntoView) row.scrollIntoView({ block: 'nearest' }); }
  function setOpen(v) { open = v; render(); }
  let live = null;                         // the words that follow while something is typed or pulled
  const follow = () => { if (live) live(); };
  /** what is typed about the photo stays as long as it is when the part's unit is another one now */
  function sameLong() {
    if (!draft || !ctx) return;
    const { units } = form(), from = asIn.get(draft) || units;
    asIn.set(draft, units);
    if (from === units) return;
    const was = typedIn.get(draft) || new Map(), turn = (name, text) => turnField(was, name, text || '', from, units, typed);
    typedIn.set(draft, was);
    Object.assign(draft, { own: draft.own.map((v, i) => turn(`own${i}`, v)), mm: turn('mm', draft.mm), thick: turn('thick', draft.thick), far: turn('far', draft.far) });
    if (proof) { proof.was = turn('proof', proof.was); weigh(); }
    noteAsked();
  }
  let inUnit = '';
  const asIn = new WeakMap(), typedIn = new WeakMap();          // a draft -> the unit it is typed in, and what was typed before it was turned over
  function render(only = false) {
    if (only) { follow(); return; }
    sameLong();
    inUnit = ctx ? form().units : '';
    const q = photo(), there = !!q || mode === 'set' || !!busy;
    row.hidden = !there;
    host.classList.toggle('bp-there', !!q && !q.off);
    marked();
    edge.hidden = !q;
    live = null;
    if (!there) { row.replaceChildren(); return; }
    const head = button('', () => setOpen(!open), 'bd-head'), pic1 = el('span', 'bd-sign'), words = el('span', 'bd-what'), box = el('div', 'bp-in');
    pic1.innerHTML = SIGNS.photo;
    words.append(el('b', '', 'Photo'), el('em', '', busy || (mode === 'set' ? 'How big is it?' : wrong || (q.off ? 'not shown' : found ? `${found.length} ${found.length === 1 ? 'edge' : 'edges'} found` : ''))));
    head.append(pic1, words, el('i', '', open ? '\u25be' : '\u25b8'));
    head.setAttribute('aria-expanded', String(open));
    row.className = `bd-row bp-row${open ? ' open' : ''}${mode === 'set' ? ' asks' : ''}`;
    row.replaceChildren(head, ...(open ? [box] : []));
    if (!open) return;
    const p = (text, cls = 'dim') => el('p', cls, text), seg = (list, now, act, label) => { const s = el('div', 'seg'); s.setAttribute('role', 'group'); s.setAttribute('aria-label', label); s.append(...list.map(([v, text]) => { const b = button(text, () => act(v), v === now ? 'on' : ''); b.setAttribute('aria-pressed', String(v === now)); return b; })); return s; };
    const field = (label, name, value, act, hint = '') => { const c = el('label', 'bd-f'), i = el('input'); Object.assign(i, { value, placeholder: hint, inputMode: 'decimal', autocomplete: 'off', spellcheck: false }); i.dataset.photo = name; i.oninput = () => { act(i.value); wrong = ''; weigh(); follow(); drawSet(); }; i.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); if (mode === 'set' && how !== 'proof') use(); else i.blur(); } }; c.append(el('span', '', label), i); return c; };
    const grid = (...list) => { const g = el('div', 'bd-grid'); g.append(...list); return g; }, bar = (...list) => { const b = el('div', 'bd-bar'); b.append(...list); return b; }, fault = p(wrong, 'bd-oops warn'), unit = unitOf(form());
    fault.hidden = !wrong;
    if (busy) { box.append(p(busy)); return; }
    if (mode === 'set' && draft) {
      if (how === 'proof') {
        const told = p('', 'bp-told'), go = button(`Go by this one`, () => { draft.scale = (draft.scale || 1) * typed(proof.was, form().units) / proof.is; weigh(); render(); drawSet(); }, 'quiet', 'Make the whole photo bigger or smaller, so that this size is right');
        live = () => { const was = proof && typed(proof.was, form().units); fault.hidden = !wrong; if (proof && proof.is && was > 0) { const w = proofWords(proof.is, was, form()); told.textContent = w.text; go.hidden = Math.abs(w.off) < 0.05; } else { told.textContent = proof && proof.is ? `It comes out ${shown(+proof.is.toFixed(3), form())} ${unit}.` : ''; go.hidden = true; } };
        box.append(p('Pull a line over another size that you know: a hole\'s width, or the part\'s length. Best one that lies the other way.'), grid(field('It should be', 'was', proof ? proof.was : '', (v) => { proof = { ...(proof || { line: null }), was: v }; }, unit)), told, bar(button('Done', () => { how = last; render(); drawSet(); }), el('span', 'grow'), go), p(HELP));
        live();
        return;
      }
      box.append(seg([['sheet', 'Sheet of paper'], ['line', 'One known size']], how, (v) => { how = v; wrong = ''; if (v === 'sheet' && !draft.quad) draft.quad = [[0.15, 0.15], [0.85, 0.15], [0.85, 0.85], [0.15, 0.85]].map(([x, y]) => [x * pic.w, y * pic.h]); if (v === 'sheet') whichOne(); render(); drawSet(); }, 'How its size is known'), fault);
      if (how === 'sheet') {
        const c = el('div', 'bp-sheets'), among = el('div'), one = (id, name, more) => { const b = button('', () => { draft.sheet = id; draft.said = true; wrong = ''; render(); drawSet(); }, id === draft.sheet ? 'on' : ''); b.append(el('b', '', name), el('small', '', more)); b.dataset.sheet = id; b.setAttribute('aria-pressed', String(id === draft.sheet)); return b; };
        among.setAttribute('role', 'group'); among.setAttribute('aria-label', 'Which sheet is it?');
        among.append(...SHEETS.map(([id, name]) => one(id, ...name.split(', '))), one('own', 'Another', 'type its sides'));
        c.append(el('span', '', 'Which sheet is it?'), among);
        const told = p('', 'bp-told'), odd = p('', 'bp-told warn'), twins = p('', 'bp-told');
        live = () => {
          fault.hidden = !wrong; fault.textContent = wrong;
          const o = asPhoto(), m = o && mapOf(o), far1 = m ? distanceSays(pic, draft.quad, o, (mm) => `${show(mm, form().units === 'mm' ? 0 : 1)} ${unit}`) : '', thick = o ? o.thick : 0, away = row.querySelector('[data-photo="far"]');
          const own = row.querySelector('[data-photo="thick"]');
          if (own) own.placeholder = o && !o.own && thick ? shown(thick * per(), form()) : '0';
          if (away && m) away.placeholder = `${show(m.high, form().units === 'mm' ? 0 : 1)}`;
          told.textContent = !m ? '' : `The phone was ${show(m.high, form().units === 'mm' ? 0 : 1)} ${unit} away${m.lean > 1 ? `, ${m.lean.toFixed(0)}\u00b0 from straight above` : ', straight above'}${m.known ? '' : ' (going by an ordinary phone)'}. ${thick ? `${o.own ? '' : `The part counts as ${shown(thick * per(), form())} ${unit} thick, as the plate is. `}Its face looks ${looksBigger(m.high, thick).toFixed(1)} percent bigger than it is: that is taken out.` : `Each ${form().units === 'mm' ? '5 mm' : '1/4 in'} of thickness makes it look ${looksBigger(m.high, form().units === 'mm' ? 5 : 6.35).toFixed(1)} percent bigger. Type how thick it is: nothing typed counts as flat as paper.`}${m.lean > 35 ? ' That is far from straight above: better take it anew.' : ''}${m && m.odd > 0.03 && !(far1 && o.far) ? ` ${draft.sheet === 'own' ? 'These corners do not look like a rectangle with those sides' : 'These corners do not look like that sheet'}: look at them, or choose another. As it is, sizes come out wrong.` : ''}`;
          told.classList.toggle('warn', !!m && (m.odd > 0.03 || m.lean > 35 || !thick));
          // (A5, A4 and A3 look the same in a photo, only the phone was nearer or further away)
          const like = m && draft.quad && !draft.said ? sameLook(draft.sheet) : [];
          twins.textContent = like.length ? `${like.map(([, name]) => name.split(',')[0]).join(' and ')} have the same shape as ${SHEETS.find(([id]) => id === draft.sheet)[1].split(',')[0]}: only you can say which one it is.` : '';
          odd.textContent = far1;
          for (const [name, on] of [['use', !odd.textContent], ['check', !!odd.textContent]]) { const b = row.querySelector(`[data-photo="${name}"]`); if (b) b.classList.toggle('solid', on); }
        };
        // (the question first: on a phone hardly more than that is seen above the button)
        box.append(c, twins, p(draft.found ? 'These should be the corners of the sheet. Pull one if it is not right.' : 'Pull the four corners onto those of the sheet. They go to its edges by themselves.'), ...(draft.sheet === 'own' ? [grid(field('Its long side', 'own0', draft.own[0], (v) => { draft.own[0] = v; }), field('The other', 'own1', draft.own[1], (v) => { draft.own[1] = v; }))] : []), grid(field('How thick the part is', 'thick', draft.thick, (v) => { draft.thick = v; }, '0'), field('How far the phone was', 'far', draft.far, (v) => { draft.far = v; })), odd, told);
      } else {
        live = () => { fault.hidden = !wrong; fault.textContent = wrong; };
        box.append(p('Pull a line from one end to the other of something whose length you know, on the part itself.'), grid(field('How long that is', 'mm', draft.mm, (v) => { draft.mm = v; }, unit)), p('Right only when the phone was held straight above the part. A sheet of paper under it is better: then an angle does no harm.'));
      }
      const go = button('Use it', use, 'solid'), check = button('Check it', () => { if (!asPhoto()) { use(); return; } last = how; how = 'proof'; proof = null; wrong = ''; render(); drawSet(); }, '', 'Hold it against a second size that you know');
      go.dataset.photo = 'use'; check.dataset.photo = 'check';
      box.append(bar(go, check, el('span', 'grow'), button('Take it out', out, 'quiet')), p('A lens bends straight lines a little near the rim of a picture: keep the part in its middle.'));
      if (live) live();
      return;
    }
    if (!q) return;
    const fade = el('label', 'bp-fade'), slide = el('input');
    Object.assign(slide, { type: 'range', min: '0', max: '100', value: String(Math.round(q.fade * 100)) });
    slide.oninput = () => { q.fade = Number(slide.value) / 100; ctx.quiet('photo fade'); };
    fade.append(el('span', '', 'How strong it is seen'), slide);
    const turn = field('Turned, degrees', 'turn', q.turn ? String(+q.turn.toFixed(2)) : '', (v) => { const a = v.trim() ? typed(v, form().units) : 0; if (a !== null && Math.abs(a) <= 360) { about(a); ctx.quiet('photo turn'); } }, '0');
    const move1 = button(mode === 'move' ? 'It is right: lock it' : 'Move it', () => { if (mode === 'move') { stop(); ctx.quiet(''); } else { env0.free(); mode = 'move'; q.locked = false; chosen = null; offer.hidden = true; render(); bars(); redraw(); } }, mode === 'move' ? 'solid' : '');
    const see = button(q.off ? 'Show it' : 'Hide it', () => { q.off = !q.off; if (q.off) stop(); ctx.quiet('photo off'); render(); bars(); }, 'quiet');
    box.append(...(wrong ? [fault] : []), p(mode === 'edge' ? (untraced() ? `${FIRST}.` : 'Press an edge or a hole in the photo. It is found, and you say what it is.') : mode === 'move' ? 'Pull the photo to where it belongs. The round grip turns it.' : 'Press Edge at the top, then an edge or a hole in the photo. Or put any shape over it.'), fade, ...(mode === 'move' ? [grid(turn)] : []), bar(move1, button('Its size', resize, '', 'Say anew how big it is, or check it'), el('span', 'grow'), see, button('Take it out', out, 'quiet')), keeps(q), p(HELP));
  }
  /** (nothing leaves this browser unless somebody ticks this) */
  function keeps(q) { const l = el('label', 'bp-keep'), i = el('input'); i.type = 'checkbox'; i.checked = q.keep; i.onchange = () => { q.keep = i.checked; ctx.quiet('photo keep'); }; l.append(i, el('span', '', 'Keep the photo with the program, under Photos')); return l; }
  /** turned round the middle of the sheet */
  function about(a) { photo().turn = +a.toFixed(4); }

  // ------------------------------------------------------------------ in the big window
  const lineOf = (f, at) => `M${f.pts.map((p) => at(onPlate(photo(), form(), p)).map((v) => v.toFixed(1)).join(' ')).join('L')}Z`;
  const gripAt = () => { const q = photo(), r = raster ? 0.42 * raster.h / raster.s : 100; return onPlate(q, form(), [0, r]); };
  function draw(v, plan) {
    if (ctx && inUnit !== form().units) render();          // (its sizes are asked in the part's unit)
    if (mode === 'set') follow();           // (the plate may be another one now)
    lay();                                  // (first: laid anew, there is nothing to be drawn for a while)
    const q = photo(), on = !!q && !q.off && plan && !!raster && !!v;
    flat.style.display = on ? '' : 'none';
    lines.style.display = on ? '' : 'none';
    if (offer.hidden !== (!on || !chosen || mode !== 'edge')) offer.hidden = !on || !chosen || mode !== 'edge';
    if (!on) return;
    const at = (p) => [(p[0] - v.x) * v.s, (v.y - p[1]) * v.s], corner = (a, b) => at(onPlate(q, form(), [raster.x0 + a / raster.s, raster.y1 - b / raster.s])), o = corner(0, 0), x = corner(1000, 0), y = corner(0, 1000);
    flat.style.opacity = String(q.fade);
    flat.style.transform = `matrix(${[(x[0] - o[0]) / 1000, (x[1] - o[1]) / 1000, (y[0] - o[0]) / 1000, (y[1] - o[1]) / 1000, o[0], o[1]].map((n) => +n.toFixed(6)).join(',')})`;
    const list = [];
    if (mode === 'edge' && found) { const mine = mine1(); for (const f of found) list.push(`<path class="${mine.has(f.id) ? 'on' : f.id === over ? 'over' : asPlate(f.id) || there1(f.id) >= 0 ? 'done' : ''}" d="${lineOf(f, at)}"/>`); }
    if (mode === 'move') { const c = at(onPlate(q, form(), [0, 0])), g = at(gripAt()); list.push(`<path class="on" d="M${c.map((n) => n.toFixed(1)).join(' ')}L${g.map((n) => n.toFixed(1)).join(' ')}"/><circle class="bp-turn" cx="${g[0].toFixed(1)}" cy="${g[1].toFixed(1)}" r="10"/>`); }
    lines.innerHTML = list.join('');
    if (!offer.hidden) lay1(found.filter((f) => mine1().has(f.id)).map((f) => box4(f.pts.map((p) => at(onPlate(q, form(), p))))));
  }
  const mine1 = () => (chosen ? new Set(chosen.role === 'hole' && chosen.together && chosen.w.alike ? chosen.w.alike.ids : [chosen.id]) : new Set());
  /** the offer goes where it covers least of these, below them if it can */
  function lay1(boxes) {
    const { clientWidth: W, clientHeight: H } = win, { offsetWidth: w, offsetHeight: h } = offer;
    if (!W || !w) return;
    const [left, top] = offerAt([W, H], [w, h], boxes, W < 500 ? 44 : 58);
    offer.style.left = `${left}px`; offer.style.top = `${top}px`;
  }
  /** a press in the plan at p: null: it is not for the photo. px: how long a pixel is; else {pan: a pull moves the picture, pull(p), done(p, pulled)} */
  function press(e, p, px) {
    const q = photo();
    if (!q || q.off || !mode || mode === 'set') return null;
    const near = (e.pointerType === 'touch' ? 24 : 12) * px;
    if (mode === 'edge') return { pan: true, pull() {}, done(to, pulled) { if (to && !pulled) choose(which(p, near)); } };
    const was = structuredClone(q), g = gripAt(), mm = 1 / per();
    if (Math.hypot(g[0] - p[0], g[1] - p[1]) < 1.6 * near) { const c = onPlate(q, form(), [0, 0]), a = Math.atan2(p[1] - c[1], p[0] - c[0]); return { pull(to) { let d = (Math.atan2(to[1] - c[1], to[0] - c[0]) - a) * 180 / Math.PI; d -= 360 * Math.round(d / 360); const all = was.turn + d, right = 90 * Math.round(all / 90); q.turn = +(Math.abs(all - right) < 0.4 ? right : all).toFixed(2); }, done(to) { if (!to) Object.assign(q, was); else ctx.quiet(''); render(); } }; }
    return { pull(to) { q.at = [was.at[0] + (to[0] - p[0]) * mm, was.at[1] + (to[1] - p[1]) * mm]; }, done(to, pulled) { if (!to) Object.assign(q, was); else if (pulled) ctx.quiet(''); } };
  }
  function hover(p, px) { if (mode !== 'edge' || !p) return mode === 'move'; const id = which(p, 10 * px); if (id !== over) { over = id; redraw(); } return true; }
  // dropped on the page or pasted while a part is built: it is a photo of it
  const here = () => !!ctx && host.offsetParent !== null && host.getBoundingClientRect().width > 0, image = (list) => [...(list || [])].find((f) => /^image\//.test(f.type) && !/svg/.test(f.type));
  if (doc.addEventListener) {
    doc.addEventListener('drop', (e) => { const f = here() && e.dataTransfer && image(e.dataTransfer.files); if (!f) return; e.preventDefault(); e.stopPropagation(); take(f); }, true);
    doc.addEventListener('paste', (e) => { const f = here() && e.clipboardData && image(e.clipboardData.files); if (!f) return; e.preventDefault(); e.stopPropagation(); take(f); }, true);
    doc.addEventListener('pointerdown', (e) => { if (!menu.hidden && !menu.contains(e.target) && !main.contains(e.target)) shut(); }, true);
  }
  if (page.ResizeObserver) new page.ResizeObserver(() => { if (!set.hidden && pic) { view = null; drawSet(); } }).observe(set);

  return {
    row, main, edge, draw, press, hover, stop, take, on: env0,
    /** the first question, for somebody who comes from the page with the cards */
    begin() { if (!photo() && mode !== 'set') openMenu(); },
    attach(next) { const other = !ctx || ctx.form !== next.form; if (other) { if (mode === 'set') closeSet(); mode = ''; taken = new Set(); if (pic && !(next.form.photo && next.form.photo.id === pic.id)) { pic = null; } key = ''; raster = found = null; busy = wrong = loading = ''; } ctx = next; shut(); render(); const q = other && next.waits && next.waits(); if (q) bring(q); },
    /** true: something was going on, and is not any more */
    escape() { if (!menu.hidden) { shut(); return true; } if (chosen) { chosen = null; drawOffer(); redraw(); return true; } if (mode === 'set') { if (how === 'proof') { how = last; render(); drawSet(); } else { loading = ''; askedNoMore(); closeSet(); if (!photo()) { pic = draft = null; render(); } } return true; } return stop(); },
    get hint() { return mode === 'edge' ? (busy || (found && !found.length ? '' : chosen ? 'Press it once more, or Take it' : untraced() ? FIRST : 'Press an edge or a hole in the photo')) : mode === 'move' ? 'Pull the photo to where it belongs' : ''; },
    get mode() { return mode; }, get found() { return found; }, get busy() { return busy; },
    /** the room it takes in the plan, for all of it to be seen: [x0, y0, x1, y1], or null */
    room() { const q = photo(); if (!q || q.off || !raster) return null; const list = [[0, 0], [raster.w, 0], [raster.w, raster.h], [0, raster.h]].map(([a, b]) => onPlate(q, form(), [raster.x0 + a / raster.s, raster.y1 - b / raster.s])); return [0, 1].map((k) => Math.min(...list.map((p) => p[k]))).concat([0, 1].map((k) => Math.max(...list.map((p) => p[k])))); },
    /** has anything been traced: then the plate is what matters, not the whole photo */
    get traced() { return !!(photo() && /=/.test(form().plate.read || '')); },
  };
}
