// The 3D view goes on (simulator/next_stage.js, viewer.js and all that draws in it) on a pretend graphics card (tests/helpers/pretend_gl.mjs): part after part leaves nothing behind, no
// single job for the card is a long one, and when the display takes the view away it comes back by itself with everything in it, or, when it can't, as lines with a button.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLife, notNow, piecesFor, PIECES_UNKNOWN, GIVE_BACK_MS, AGAIN_MS, ASK_MS, ASKS_ELSE } from '../../simulator/viewer.js';
import { viewRun, programsHere, pause } from '../helpers/view_run.mjs';
import { mapBatch, MAP_CORNERS, MOST_KINDS, capMesh } from '../../simulator/metal/stock_hd.js';

const make = await programsHere(), kept = new Map(), program = (kind, name) => { const k = `${kind} ${name}`; if (!kept.has(k)) kept.set(k, make[kind](name)); return kept.get(k); };
const heavy = (c) => [...c.live].filter((o) => o.kind === 'Program' && o.src.join('').includes('traceStock')).length;
const note = (v) => { const n = v.box.querySelector('.ncv-note'); return n.hidden ? '' : n.textContent; };
const compareNow = async (v) => { v.stage.show('compare'); await v.frames(4); await pause(270); await v.frames(4); };
const seen = (v) => ({ at: v.stage.at, showing: v.stage.showing, line: v.stage.atLine, place: v.stage.viewer.placeOf([1, 0.5, -0.3]).map((q) => Math.round(q * 1000)), finish: v.stage.finish.on });

test('ten parts one after the other, looked at in every way: nothing stays that the part before made', async () => {
  const v = await viewRun({ options: { slowBuild: (p) => performance.now() - p.began < 12 } }), rows = [];
  const parts = [['plain', 'curves'], ['turned', 'under_and_front'], ['slotted', 't14'], ['plain', 'five'], ['turned', 'crossing'], ['plain', 'curves'], ['turned', 'slant_hole'], ['slotted', 't14'], ['turned', 'under_and_front'], ['plain', 'curves']];
  for (const [kind, name] of parts) {
    const p = program(kind, name);
    v.open(p);
    await v.frames(4);
    assert.ok(v.stage.check(), name);
    if (p.program.whole) assert.ok(v.stage.checkAll(), name);
    if (p.program.whole) await v.until(() => v.stage.wholeReady);
    assert.match(v.stage.picture(-1, 1400), /^data:/);
    await compareNow(v);
    v.stage.finish.set(true); v.stage.show('stock');
    await v.frames(60, 5);
    v.stage.finish.set(false);
    v.stage.show('part'); await v.frames(2);
    v.stage.show('stock'); await v.frames(2);
    rows.push({ name, bytes: v.card.bytes, ...v.card.count(), kinds: heavy(v.card) });
  }
  assert.deepEqual(v.card.wrong, []);
  // the same part twice. (Not the very first: what the view draws into while something moves is made when that happens for the first time)
  const [a, b] = [rows[5], rows.at(-1)];
  assert.ok(b.bytes <= a.bytes * 1.02 + 1e6, `${a.bytes} grew to ${b.bytes}`);
  for (const k of ['Buffer', 'Framebuffer', 'VertexArray', 'Renderbuffer']) assert.equal(b[k], a[k], k);
  // (of a program with holdings each one that was looked at is kept, with three textures or six: its own, and those of the holdings before it. The same part has as many every time)
  const holdings = (r) => parts.find((q) => q[1] === r.name)[0] === 'turned';
  assert.ok(Math.max(...rows.filter((r) => !holdings(r)).map((r) => r.Texture)) <= 14 && b.Texture <= a.Texture, JSON.stringify(rows));
  for (const r of rows.filter(holdings)) assert.ok(r.Texture <= 14 + 4 * 6 && r.Texture === rows.findLast((q) => q.name === r.name).Texture, JSON.stringify(rows));
  assert.ok(Math.max(...rows.map((r) => r.kinds)) <= MOST_KINDS, 'kinds of the ray tracer that are kept');
  assert.equal(v.card.mostBuilding, 1, 'one long shader is built at a time');
  // nothing is open any more
  v.stage.setPart(null); v.stage.setSource(null);
  await v.frames(4);
  const big = [...v.card.live].filter((o) => o.bytes > 1e6 && o.kind === 'Buffer');
  assert.deepEqual(big.map((o) => o.bytes), []);
});

test('the picture of a finished part shows it in its middle, as big as goes, whatever room its holdings take; and the view is where it was', async () => {
  const v = await viewRun({}), p = program('turned', 'under_and_front');
  v.open(p); await v.frames(4); await v.until(() => v.stage.wholeReady);
  v.stage.viewer.carry([1.5, 0, -1]); await v.frames(2);          // (the view as its holdings leave it: the part stands at its side)
  const canvas = v.box.querySelector('canvas'), before = seen(v), data = canvas.toDataURL, { min, max } = v.stage.stations[0].box;
  let on = null;
  canvas.toDataURL = function (...x) { on = Array.from({ length: 8 }, (_v, i) => v.stage.viewer.placeOf([i & 1 ? max[0] : min[0], i & 2 ? max[1] : min[1], i & 4 ? max[2] : min[2]])); return data.apply(this, x); };
  assert.match(v.stage.picture(), /^data:/);
  delete canvas.toDataURL;
  if (canvas.toDataURL !== data) canvas.toDataURL = data;
  const [w, h] = [canvas.clientWidth, canvas.clientHeight], span = [0, 1].map((a) => [Math.min(...on.map((q) => q[a])), Math.max(...on.map((q) => q[a]))]), said = JSON.stringify({ w, h, span });
  assert.ok(Math.abs((span[0][0] + span[0][1]) / 2 - w / 2) < 0.02 * w && Math.max((span[0][1] - span[0][0]) / w, (span[1][1] - span[1][0]) / h) > 0.6, said);
  assert.ok(span[0][0] >= 0 && span[0][1] <= w && span[1][0] >= 0 && span[1][1] <= h, said);
  await v.frames(3);
  assert.deepEqual(seen(v), before);
});
test('the window is made bigger and smaller: the pictures of the size before are given back, and a picture for paper has a limit', async () => {
  const v = await viewRun();
  v.open(program('plain', 'curves'));
  await v.frames(8);
  const n = v.card.count().Texture, c = v.canvases()[0];
  for (const w of [900, 1100, 700, 1500, 800]) { c.style.width = `${w}px`; v.stage.viewer.redraw(); await v.frames(4); }
  assert.ok(v.card.count().Texture <= n + 3, 'layers of other sizes stay');
  let most = 0;
  v.card.afterCall = () => { most = Math.max(most, c.width * c.height); };
  v.stage.picture(-1, 9000);
  assert.ok(most > 1.5e6 && most < 9.1e6, String(most));
});

test('no job for the graphics card is a long one, whatever it is and however slow the card', async () => {
  // 4 s for a picture with every ray, 1 s for 100 million corners: a weak one
  const gpuMs = (d) => (d.pixels * d.rays * 4000) / (1200 * 800 * 4) + d.verts / 1e5, v = await viewRun({ options: { gpuMs } });
  v.open(program('plain', 'curves'));
  await v.frames(3);
  v.stage.check();
  await v.frames(40, 4);
  v.stage.picture(-1, 1600);
  await compareNow(v);
  const all = v.card.draws, long = all.filter((d) => d.ms > 400);
  assert.ok(all.some((d) => d.heavy) && all.length > 50);
  assert.deepEqual(long.map((d) => [d.heavy, d.pixels, d.rays, d.verts, d.ms]), [], 'at once');
  // each of the stripes is sent off by itself
  const sent = new Map();
  for (const d of all) if (d.heavy) sent.set(d.flush, (sent.get(d.flush) || 0) + d.ms);
  assert.ok(Math.max(...sent.values()) <= 800, String(Math.max(...sent.values())));
  const cap = capMesh().length / 3;
  assert.ok(mapBatch(cap) * cap <= MAP_CORNERS && mapBatch(cap) > 100);
  assert.equal(piecesFor(10, 800, false), PIECES_UNKNOWN);
  assert.deepEqual([piecesFor(10, 800), piecesFor(1000, 800), piecesFor(1000, 800, true, 2), piecesFor(1e9, 800), piecesFor(1e9, 40)], [1, 10, 20, 128, 10]);
});

test('taken away and given back: the same part, the same place, the same view, in COMPARE', async () => {
  const lives = [], v = await viewRun({ stage: { onLife: (is, missed) => lives.push([is, missed]) } });
  v.open(program('turned', 'under_and_front'));
  await v.frames(4);
  v.stage.scrubTo(v.stage.startOf(1) + 0.02);
  v.stage.viewer.lookAt([1, 1, 0], { az: 20, el: 50, half: 1.5 });
  await compareNow(v);
  const before = seen(v), said = v.compared.filter(Boolean).at(-1), was = v.canvases()[0];
  assert.ok(said);
  v.card.lose();
  // before the page has heard of it, and after
  assert.equal(v.stage.check(), null);
  assert.equal(v.stage.picture(), '');
  await v.frames(4);
  assert.deepEqual([v.stage.life, note(v), v.card.prevented], ['away', 'The 3D view comes back in a moment', true]);
  assert.deepEqual([v.stage.canCompare, v.stage.hasPart, v.stage.checkAll()], [true, true, null]);
  const n = v.card.draws.length;
  await v.frames(4);
  assert.equal(v.card.draws.length, n, 'nothing is drawn meanwhile');
  v.compared.length = 0;
  v.card.restore();
  await v.frames(6); await pause(270); await v.frames(20);
  assert.deepEqual([v.stage.life, note(v), lives.map(([is]) => is), lives[1][1]], ['here', '', ['away', 'here'], true]);
  assert.deepEqual(seen(v), before);
  assert.equal(v.canvases()[0], was);
  assert.deepEqual(v.compared.filter(Boolean).at(-1), said);
  assert.ok(v.card.draws.slice(n).some((d) => d.heavy));
  assert.deepEqual(v.card.wrong, []);
  assert.ok(v.stage.check() && v.stage.checkAll());
});

test('another part is opened, a view chosen and the marks ticked while it is away: all of it is there afterwards', async () => {
  const v = await viewRun();
  v.open(program('plain', 'curves'));
  await v.frames(3);
  v.card.lose();
  await v.frames(3);
  v.open(program('turned', 'crossing'));
  v.stage.finish.set(true);
  v.stage.show('part');
  v.stage.scrubTo(0.3);
  await v.frames(3);
  const now = seen(v);
  assert.equal(now.finish, true);
  v.card.restore();
  await v.frames(20);
  assert.deepEqual([seen(v), v.stage.stations.length > 1, v.card.wrong], [now, true, []]);
  assert.ok(v.stage.viewer.gl && v.stage.canCompare && v.stage.hasPart);
});

test('at any moment: in the middle of whatever is being made, drawn, read back or saved', async () => {
  const p = program('slotted', 't14'), whole = program('turned', 'under_and_front');
  const walk = async (v) => { v.open(p); await v.frames(2); v.stage.check(); v.open(whole); await v.frames(2); v.stage.checkAll(); v.stage.scrubTo(0.4); await v.frames(2); v.stage.show('compare'); await v.frames(2); v.stage.picture(); await v.frames(2); };
  let calls = 0;
  const all = await viewRun();
  all.card.afterCall = () => { calls += 1; };
  await walk(all);
  all.card.afterCall = null;
  calls *= 0.85;          // (how many pictures a step takes hangs on the clock: the last one of these comes in a quicker walk, too)
  const wrong = [], some = 10;
  for (let i = 0; i < some; i++) {
    let left = 1 + Math.floor((calls * (i + 0.5)) / some), told = 'nothing';
    const v = await viewRun();
    v.card.afterCall = (k, c) => { if ((left -= 1) === 0) { told = k; c.lose(); } };
    try {
      await walk(v);
      v.card.afterCall = null;          // (never later on: the next test would have a view that comes back in the middle of it)
      if (told === 'nothing') wrong.push([told, i]);
      v.card.restore();
      await v.frames(12);
      const life = v.stage.life, ok = v.stage.checkAll();
      if (life !== 'here' || !ok || ok.length !== 3 || v.stage.showing !== 'compare' || v.card.wrong.length) wrong.push([told, i, life, !!ok, v.card.wrong[0]]);
    } catch (e) { wrong.push([told, i, String(e && e.stack).slice(0, 300)]); }
  }
  assert.deepEqual(wrong, []);
});

test('lost while a shader is being built: no word of it, and it is built anew', async () => {
  const v = await viewRun({ options: { slowBuild: (p) => performance.now() - p.began < 60 } }), said = [], warn = console.warn;
  console.warn = (...a) => said.push(a.join(' '));
  try {
    v.open(program('plain', 'curves'));
    await v.until(() => v.card.links.length > 0);
    v.card.lose();
    await v.frames(3);
    v.card.restore();
    await v.until(() => v.card.draws.some((d) => d.heavy));
  } finally { console.warn = warn; }
  assert.deepEqual([said, v.card.links.length], [[], 2]);
});

test('not given back: once a new canvas; twice in a minute, or none to be had: lines and a button, never an empty view', async () => {
  const v = await viewRun();
  v.open(program('plain', 'curves'));
  await v.frames(40, 12);          // (it comes a little nearer when it is at rest)
  const first = v.canvases()[0], at = seen(v);
  v.card.never = true;
  v.card.lose();
  await v.frames(3);
  await pause(GIVE_BACK_MS + 60);
  await v.frames(10);
  await v.until(() => !v.stage.arriving);          // (the exact picture comes in softly over the first one)
  assert.deepEqual([v.stage.life, v.canvases().length, v.canvases()[0] === first, v.cards.length], ['here', 1, false, 2]);
  assert.deepEqual([seen(v), v.card.wrong, v.card.draws.length > 0, note(v)], [at, [], true, '']);
  // and again, at once
  v.card.lose();
  await v.frames(3);
  assert.equal(v.stage.life, 'plain');
  assert.match(note(v), /twice in a minute. Only lines are drawn for now.*Try again/);
  const says = v.box.querySelector('.ncv-note');
  assert.deepEqual([says.classList.contains('over'), says.style.top, says.style.bottom, says.style.background !== 'none'], [true, 'auto', '12px', true], 'at the bottom, on a ground of its own: at the top it lay under the buttons of the page');
  assert.deepEqual([v.stage.viewer.renderer, !!v.canvases()[0].flat, v.stage.check(), v.canvases()[0].style.visibility], ['2d', true, null, undefined]);
  v.open(program('slotted', 't14'));
  await v.frames(3);
  v.card.restore();
  await v.frames(3);
  assert.equal(v.stage.life, 'plain', 'it does not come and go');
  v.box.querySelector('.ncv-note').querySelector('button').click();
  await v.frames(10);
  assert.deepEqual([v.stage.life, note(v), v.cards.length, v.card.draws.length > 0, !!v.stage.check()], ['here', '', 3, true, true]);
  assert.deepEqual([says.hidden, says.style.display, says.classList.contains('over')], [true, 'none', false]);
  // a display that gives none any more
  let some = 1;
  const none = await viewRun({ may: (n) => n < some });
  none.open(program('plain', 'curves'));
  none.card.never = true;
  none.card.lose();
  await none.frames(2);
  await pause(GIVE_BACK_MS + 60);
  await none.frames(3);
  assert.equal(none.stage.life, 'plain');
  assert.match(note(none), /Only lines are drawn so far.*asked again by itself.*Try now/);
  assert.equal(none.stage.linesWhy, 'Only lines are drawn for now');
  const press = () => none.box.querySelector('.ncv-note').querySelector('button').click();
  press();
  assert.equal(none.stage.life, 'plain');
  some = 2;
  press();
  await none.frames(4);
  assert.equal(none.stage.life, 'here');
});

test('refused at the start: lines meanwhile, asked again by itself, and then all of it is there', async () => {
  let give = 0;
  const lives = [], v = await viewRun({ may: () => give > 0, refusal: 'Web page caused context loss and was blocked', stage: { onLife: (is, missed) => lives.push([is, missed]) } }), first = v.canvases()[0];
  assert.deepEqual([v.stage.life, v.stage.viewer.renderer, v.cards.length], ['plain', '2d', 0]);
  assert.match(note(v), /Only lines are drawn so far.*asked again by itself.*Try now/);
  v.open(program('turned', 'under_and_front'));
  v.stage.scrubTo(v.stage.startOf(1) + 0.02);
  await v.frames(3);
  assert.deepEqual([v.stage.canCompare, v.stage.linesWhy, v.stage.check()], [false, 'Only lines are drawn for now', null]);
  await pause(ASK_MS[0] + 60);
  assert.deepEqual([v.stage.life, v.canvases().length, v.canvases()[0] === first], ['plain', 1, true], 'a refusal changes nothing on the screen');
  const at = seen(v);
  give = 1;
  await pause(ASK_MS[1] + 60);
  await v.frames(20);
  assert.deepEqual([v.stage.life, note(v), v.canvases().length, v.canvases()[0] === first, v.cards.length], ['here', '', 1, false, 1]);
  assert.deepEqual([seen(v), v.stage.canCompare, v.card.wrong, v.card.draws.some((d) => d.heavy)], [at, true, [], true]);
  assert.deepEqual(lives.at(-1), ['here', true], 'the check that could not look is told');
  assert.ok(v.stage.check() && v.stage.checkAll());
});

test('back at the front it is asked at once; a display that has none gets the last word, after a few times', async () => {
  let give = 0;
  const v = await viewRun({ may: () => give > 0, refusal: 'Web page caused context loss and was blocked' }), { document } = v.page;
  v.open(program('plain', 'curves'));
  document.hidden = true;
  await pause(ASK_MS[0] + 60);
  give = 1;
  await pause(ASK_MS[1] + 60);
  assert.equal(v.stage.life, 'plain', 'nobody looks: it is not asked');
  document.hidden = false;
  document.fire('visibilitychange');
  assert.equal(v.stage.life, 'here');
  const never = await viewRun({ may: () => false, refusal: 'Could not create a WebGL context' });
  const end = performance.now() + ASK_MS.slice(0, ASKS_ELSE).reduce((a, b) => a + b, 0) + 500;
  assert.equal(never.stage.linesWhy, 'Only lines are drawn for now');
  while (performance.now() < end) await pause(100);
  assert.deepEqual([note(never), never.stage.linesWhy, never.stage.canCompare], ['', 'This display can\'t draw solid parts', false]);
  // no to WebGL 2 and yes to the one before it, as long as the browser's own drawing begins anew: waited for, as no solid is drawn in that one
  let two = false;
  const half = await viewRun({ may: (_n, kind) => two || kind === 'webgl' });
  half.open(program('plain', 'curves'));
  assert.deepEqual([half.stage.life, half.cards.length], ['plain', 0]);
  two = true;
  await pause(ASK_MS[0] + 60);
  await half.frames(4);
  assert.deepEqual([half.stage.life, half.stage.canCompare], ['here', true]);
  const bare = await viewRun({ may: () => false, knows: false });
  assert.deepEqual([note(bare), bare.stage.linesWhy], ['', 'This display can\'t draw solid parts'], 'a browser without WebGL is not asked twice');
});

test('the order of things when it is lost', () => {
  const log = [], timers = [];
  let at = 0, back = true, another = true;
  const life = createLife({ now: () => at, later: (f, ms) => { timers.push([f, ms]); return timers.length; }, stop: (n) => { if (n) timers[n - 1] = null; }, forget: () => log.push('forget'), again: () => { log.push('again'); return back; }, other: () => { log.push('other'); return another; }, lines: () => log.push('lines'), tell: (s, why) => log.push([s, why].join(' ').trim()) });
  const said = () => log.splice(0);
  life.lost(); life.lost();
  assert.deepEqual(said(), ['forget', 'away']);
  life.restored();
  assert.deepEqual([said(), timers], [['again', 'here'], [null]]);
  at = AGAIN_MS + 1;
  life.lost();
  assert.equal(timers[1][1], GIVE_BACK_MS);
  back = false;
  life.restored();
  assert.deepEqual(said(), ['forget', 'away', 'again', 'other', 'here'], 'given back, but it can not be used');
  at += AGAIN_MS - 1;
  life.lost(); life.restored();
  assert.deepEqual(said(), ['forget', 'lines', 'plain often']);
  another = false;
  const n = timers.length;
  life.seen();
  assert.deepEqual([said(), timers.length], [[], n], 'taken away twice in a minute: only when somebody says so');
  assert.equal(life.tryAgain(), false);
  another = true;
  assert.equal(life.tryAgain(), true);
  assert.deepEqual([said(), timers.at(-1)], [['other', 'lines', 'plain asking', 'other', 'here'], null]);
});

test('how often it is asked', () => {
  const run = (blocked, promised, ok = () => false) => {
    const log = [], due = [];
    let asked = 0, t = 0;
    const life = createLife({ now: () => t, later: (f, ms) => { due.push([f, ms]); return due.length; }, stop: () => { due.length = 0; }, forget() {}, again: () => false, other: () => { asked += 1; return ok(t); }, lines() {}, tell: (s, why) => log.push(`${s} ${why}`.trim()), blocked: () => blocked });
    life.begunWithout(promised);
    while (due.length) { const [f, ms] = due.shift(); t += ms; f(); }
    return { log, asked, t, life };
  };
  const block = run(true, false), other = run(false, false), gave = run(false, true);
  assert.deepEqual([block.log, block.asked], [['plain asking', 'plain gone'], ASK_MS.length]);
  assert.ok(block.t > 5 * 60000 && ASK_MS.every((v, i) => !i || v >= ASK_MS[i - 1]), 'longer than a browser blocks a page, with growing pauses');
  assert.deepEqual([other.log, other.asked], [['plain asking', 'plain none'], ASKS_ELSE]);
  assert.deepEqual(gave.log, ['plain asking', 'plain gone']);
  const late = run(true, false, (t) => t > 11000);
  assert.deepEqual([late.log, late.t < 17000], [['plain asking', 'here'], true]);
  block.life.seen();
  assert.equal(block.asked + 0, ASK_MS.length);
  assert.deepEqual(['Web page caused context loss and was blocked', 'WebGL is not supported here', '', null].map(notNow), [true, false, false, false]);
});

test('the block of a new part is seen through, with the part in it; a program\'s own is drawn as ever', async () => {
  const v = await viewRun({}), { gl } = v.card, did = [], b = { min: [0, 0, -1], max: [3, 2, 0] }, src = (workpiece) => ({ title: 'NEW', preview: true, result: { segments: [], bounds: b }, workpiece, tool_table: {}, tool_changes: [] });
  v.card.afterCall = (k) => { if (k === 'drawArrays') did.push(`${v.card.draws.at(-1).verts} ${gl.isEnabled(gl.BLEND)}`); };
  const drawn = async () => { await v.frames(3); did.length = 0; v.stage.viewer.redraw(); await v.frames(2); return [...did]; }, faces = (l) => l.filter((q) => /^36 /.test(q));          // (36: the corners of a block's faces)
  v.stage.setSource(src({ ...b, edges: [[1, 1, 0, 1, 1, -1], [2, 1, 0, 2, 1, -1]], clear: 'bare' }));
  const clear = await drawn();
  assert.ok(faces(clear).includes('36 true'), clear.join());
  assert.ok(clear.includes('4 false'), 'what is in it');
  v.stage.setSource(src({ ...b, edges: [] }));
  assert.deepEqual([...new Set(faces(await drawn()))], ['36 false']);
  // the part as a body: a block that is bigger lies round it, one that it fills has only its edges
  const p = program('plain', 'five');
  for (const [clear1, n] of [['around', '36 true'], ['bare', undefined], [undefined, undefined]]) {
    v.stage.setSource(src({ ...b, edges: [], ...(clear1 ? { clear: clear1 } : {}) })); v.stage.setPart(p.placed); v.stage.show('part');
    assert.equal(faces(await drawn())[0], n, String(clear1));
  }
  assert.deepEqual(v.card.wrong, []);
  // a browser that draws only lines
  const l = await viewRun({ may: () => false });
  l.stage.setSource(src({ ...b, edges: [[1, 1, 0, 1, 1, -1]], clear: 'bare' })); await l.frames(3);
  assert.equal(l.cards.length, 0);
});
