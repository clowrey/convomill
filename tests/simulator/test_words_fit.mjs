// The words over the 3D view fit the picture at every moment (simulator/next_stage.js, next_whole_hud.js): a program with several holdings opens at its finished part, and what draws the
// other holdings' cuts is built beside the page for some seconds. Until then one holding alone is seen, the words say so, and nobody gets a picture of it. On the pretend graphics card.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { viewRun, programsHere } from '../helpers/view_run.mjs';
import { endedIn, isSwap, at as turned } from '../../planner/read-program/whole_view.js';
import { endOf, endAt } from '../../planner/read-program/ending.js';

const make = await programsHere(), { doneWords, lackWords, uncoloured } = await import('../../page/part/next_whole_hud.js');
const several = make.turned('under_and_front'), one = make.plain('curves');
const COMING = 'The first holding. The finished part comes in a moment', DONE = 'Finished, top up';
/** what page.js has over the finished part */
const words = ({ stage }) => (stage.home && (stage.homeDone || stage.unseen) ? doneWords(stage.stations[0], stage.unseen) : '');
/** a view whose long shaders are built when `there` says so (true, or a function of the shader), or never; told: the words each time that the page is told to look */
async function view(own = {}) {
  const at = { there: false }, told = [], v = await viewRun({ options: { slowBuild: (p) => !(typeof at.there === 'function' ? at.there(p) : at.there), ...own }, stage: { onLedges: () => told.push(words(v)) } });
  v.told = told; v.at = at;
  v.open(several); v.stage.goHome();
  return v;
}
/** the picture that is drawn has what all holdings cut in it: the long shader with the sides before is there */
const drawnWhole = (v) => [...v.card.live].some((o) => o.kind === 'Program' && o.done && o.src.join('').includes('#define BEFORE'));

test('right after opening: the first holding is said, and finished only when all of it is drawn, in that very frame', async () => {
  const v = await view();
  for (let i = 0; i < 12; i++) { await v.frames(1, 5); assert.deepEqual([words(v), v.stage.homeDone, drawnWhole(v)], [COMING, false, false]); }
  assert.deepEqual(v.told, [COMING]);
  v.at.there = true;
  for (let i = 0; i < 300 && !v.stage.homeDone; i++) { await v.frames(1, 5); assert.equal(words(v), drawnWhole(v) && !v.stage.unseen ? DONE : COMING); }
  await v.frames(2);
  assert.deepEqual([words(v), v.told], [DONE, [COMING, DONE]]);
  // the next program has it at once
  v.open(several); v.stage.goHome();
  for (let i = 0; i < 4; i++) { await v.frames(1); assert.equal(words(v), DONE); }
});
test('the words are asked for in the middle of a frame, while the program is being opened: they are told again when that is over', async () => {
  let hud = '', said = [];
  const v = await viewRun({ options: {}, stage: { onLedges: () => { hud = words(v); } } });
  for (let go = 0; go < 3; go++) {
    v.open(several); v.stage.goHome();
    hud = words(v);                  // (the page looks for reasons of its own, before the first frame)
    said.push(hud);
    for (let i = 0; i < 60 && !v.stage.homeDone; i++) await v.frames(1, 5);
    await v.frames(2);
    assert.equal(hud, DONE, `opened ${go + 1} times`);
  }
  assert.ok(said.includes(COMING));
});
test('a picture that is kept waits for all of the cut, and no longer', async () => {
  const v = await view();
  await v.frames(8, 5);
  assert.deepEqual([v.stage.wholeReady, v.stage.picture(-1, 900), v.stage.picture(1)], [false, '', '']);
  assert.match(v.stage.picture(0), /^data:/);                  // (the raw block, as it goes in first)
  assert.equal(v.stage.at, 0);
  let done = false;
  const whole = v.stage.whole().then(() => { done = true; });
  await v.frames(8, 5);
  assert.equal(done, false);
  v.at.there = true;
  await whole;
  // at once, without a frame in between
  assert.equal(v.stage.wholeReady, true);
  for (const k of [-1, 0, 1, 2]) assert.match(v.stage.picture(k, 900), /^data:/, `${k}`);
  assert.match(v.stage.picture(), /^data:/);
});
test('further on in the program, and while it is compared', async () => {
  const v = await view();
  await v.frames(4, 5);
  v.stage.scrubTo(v.stage.startOf(1));
  await v.frames(2);
  assert.deepEqual([v.stage.at, lackWords(v.stage)], [1, 'What was cut before comes in a moment']);
  v.stage.scrubTo(v.stage.startOf(0));
  await v.frames(2);
  assert.deepEqual([v.stage.at, lackWords(v.stage)], [0, '']);
  v.stage.scrubTo(null); v.stage.show('compare');
  await v.frames(3);
  assert.equal(lackWords(v.stage), 'The colours come in a moment');
  assert.equal(uncoloured('The whole piece, after all 3 holdings: 0.500 in left on (blue), seen with its top up. 0.1 in too deep (red)', v.stage), 'The whole piece, after all 3 holdings: 0.500 in left on, seen with its top up. 0.1 in too deep');
  v.stage.show('part');
  await v.frames(2);
  assert.equal(lackWords(v.stage), '');
  v.stage.show('compare');
  v.at.there = (p) => !p.src.join('').includes('#define WHOLE_PIECE');
  await v.frames(1);
  // (the colours of this side come first, those of the others need a shader of their own)
  await v.until(() => lackWords(v.stage) === 'The colours on its other sides come in a moment');
  v.at.there = true;
  await v.until(() => lackWords(v.stage) === '');
  assert.equal(uncoloured('0.500 in left on (blue)', v.stage), '0.500 in left on (blue)');
});
test('a turn: the piece on its way over is in the view, and afterwards the view is as before, also one that somebody has moved', async () => {
  const v = await view(), { stage } = v, m = stage.shown.marks[0], mid = m.at + 0.4 * (m.to - m.at), spot = () => stage.viewer.placeOf([0.5, 0.5, 0]).map((q) => Math.round(q));
  v.at.there = true;
  await v.frames(4);
  stage.scrubTo(m.at - 0.02); await v.frames(3);
  const rest = spot();
  stage.scrubTo(mid); await v.frames(3);
  assert.notDeepEqual(spot(), rest);
  stage.scrubTo(m.at - 0.02); await v.frames(3);
  assert.deepEqual(spot(), rest);
  // through the turn into the next holding: the same view of the same room, whose zero is another one
  stage.scrubTo(mid); await v.frames(3);
  stage.scrubTo(stage.startOf(1)); await v.frames(3);
  const p = stage.stations[1].off, there = stage.viewer.placeOf([0.5, 0.5, 0].map((q, i) => q - p[i])).map((q) => Math.round(q));
  assert.ok(there.every((q, i) => Math.abs(q - rest[i]) <= 1), `${there} ${rest}`);
  stage.scrubTo(m.at - 0.02); await v.frames(3);
  assert.deepEqual(spot(), rest);
  stage.viewer.lookAt([0.4, 0.4, 0], { half: 1 }); await v.frames(3);
  const own = spot();
  stage.scrubTo(mid); await v.frames(3);
  assert.notDeepEqual(spot(), own);
  stage.scrubTo(m.at - 0.02); await v.frames(3);
  assert.deepEqual(spot(), own);
});
test('soft jaws: where one thing goes out of the vise and another comes in, the view goes back and comes nearer in small steps', async () => {
  const v = await view(), { stage } = v, { viewer } = stage, five = make.jaws();
  v.at.there = true;
  v.open(five); stage.goHome(); await v.frames(4);
  const { marks } = stage.shown, swaps = marks.filter((m) => isSwap(stage.stations[m.k - 1], stage.stations[m.k]));
  assert.equal(swaps.length, 2);
  for (const m of swaps) {
    const { off } = stage.stations[m.k];
    let was = null, most = 0, moved = 0;
    for (let i = 0; i <= 50; i += 1) {
      const s = 0.001 + 0.998 * i / 50;
      stage.scrubTo(m.at + (m.to - m.at) * s); await v.frames(1, 0);
      // (a place of the room and one an inch over it, whichever holding's zero they are told from: that changes halfway)
      const [a, b] = [0, 1].map((z) => viewer.placeOf(s >= 0.5 ? [-off[0], -off[1], z - off[2]] : [0, 0, z])), now = [a[0], a[1], Math.hypot(b[0] - a[0], b[1] - a[1])];
      if (was) { most = Math.max(most, Math.abs(Math.log(now[2] / was[2]))); moved = Math.max(moved, Math.hypot(now[0] - was[0], now[1] - was[1])); }
      was = now;
    }
    assert.ok(most < 0.07 && moved < 30, `turn ${m.k}: ${most} nearer or farther, ${moved} pixels aside`);
  }
});
/** the corners of what is drawn, wherever it is just now, in the picture */
const corners = (stage, box, poses) => poses.flatMap((p) => Array.from({ length: 8 }, (_q, i) => stage.viewer.placeOf(turned(p, [0, 1, 2].map((a) => (i >> a & 1 ? box.max[a] : box.min[a]))))));
test('a view that somebody has turned and brought nearer: the part stays in the picture on its way out of the vise and over, and then the view is theirs again', async () => {
  const v = await view(), { stage } = v, { viewer } = stage, { end } = stage.shown, place = (s) => end.at + s * (1 - end.at);
  v.at.there = true;
  await v.frames(4); await stage.whole(); await v.frames(4);
  const e = endOf(stage.stations, endedIn(stage.stations), stage.part.bounds), look = () => { const q = viewer.looking; return [...q.p, q.az, q.el, q.half].map((x) => Math.round(x * 1e6) / 1e6); }, spot = () => viewer.placeOf([0.5, 0.5, 0]).map((q) => Math.round(q * 100));
  viewer.lookAt([1.5, 1, -0.2], { az: -20, el: 55, half: 2 });
  stage.goHome(); await v.frames(4);
  const own = look(), rest = spot(), seen = () => { const { pose } = endAt(e, seen.s); return corners(stage, stage.part.bounds, [pose]).every(([x, y]) => x >= 0 && x <= 1200 && y >= 0 && y <= 800); };
  let out = 0;
  for (seen.s = 0.4; seen.s < 0.95; seen.s += 0.1) { stage.scrubTo(place(seen.s)); await v.frames(2); assert.ok(seen(), `all of it is in the picture at ${seen.s.toFixed(1)}`); assert.deepEqual(look(), own, 'what they made of it is known all the while'); out += spot().join() === rest.join() ? 0 : 1; }
  assert.ok(out > 4, 'room was made');
  stage.goHome(); await v.frames(2);
  assert.deepEqual([look(), spot()], [own, rest]);
  // turned, moved and brought nearer meanwhile: that stays, and only the room goes again
  stage.scrubTo(place(0.5)); await v.frames(2);
  const canvas = v.box.querySelector('canvas'), says = (type, x, y, more = {}) => { for (const f of canvas.heard.get(type) || []) f({ offsetX: x, offsetY: y, pointerId: 1, button: 0, preventDefault() {}, type, ...more }); };
  says('pointerdown', 100, 100, { shiftKey: true }); says('pointermove', 160, 130); says('pointerup', 160, 130);
  says('wheel', 600, 400, { deltaY: -300, deltaMode: 0 }); await v.frames(2);
  const { half, el } = viewer.looking;
  assert.ok(Math.abs(half / own[5] - Math.exp(-0.45)) < 1e-6 && el === own[4], `${half} of ${own[5]}`);
  stage.goHome(); await v.frames(2);
  assert.ok(Math.abs(viewer.looking.half - half) < 1e-9);
  assert.deepEqual(look(), look());
  // nearer to one place of it, some of the way or all of it: as its box is fitted
  viewer.fit(); const wide = viewer.looking.half, near = { min: [0, 0, -0.5], max: [1, 1, 0] };
  viewer.ease({ out: 0, near: 1, nearer: 1, close: near }); const close = viewer.looking.half, back1 = viewer.frame(near); assert.ok(close < 0.6 * wide && Math.abs(viewer.looking.half - close) < 1e-9); back1();
  viewer.ease({ out: 0, near: 0.5, nearer: 1, close: near }); assert.ok(Math.abs(viewer.looking.half - Math.sqrt(close * wide)) < 1e-9);
  viewer.ease(null); assert.ok(Math.abs(viewer.looking.half - wide) < 1e-9);
  // the page's own Fit: as it was fitted
  viewer.fit(); await v.frames(2); const fitted = spot();
  stage.scrubTo(place(0.5)); await v.frames(2); assert.notDeepEqual(spot(), fitted);
  stage.goHome(); await v.frames(2); assert.deepEqual(spot(), fitted);
});
test('a display that can not build it: never finished, no half picture, and nobody waits for ever', async () => {
  const warn = console.warn; console.warn = () => {};
  try {
    const v = await view({ refuses: () => true });
    v.at.there = true;
    await v.stage.whole();
    await v.frames(3);
    assert.deepEqual([v.stage.unseen, v.stage.homeDone, words(v), v.stage.wholeReady, v.stage.picture()], ['missing', false, 'The first holding. This display can\'t draw what the others cut', true, '']);
  } finally { console.warn = warn; }
});
test('a program with one holding has nothing to wait for', async () => {
  const v = await view();
  v.open(one);
  await v.frames(3);
  assert.deepEqual([v.stage.unseen, v.stage.wholeReady], ['', true]);
  await v.stage.whole();
  assert.match(v.stage.picture(), /^data:/);
  v.at.there = true;          // (nothing goes on asking after the test)
});
test('compare of a program with one holding: its colours are named when they are there', async () => {
  const v = await view();
  v.open(one); v.stage.show('compare');
  await v.frames(4, 5);
  assert.deepEqual([v.stage.colours, lackWords(v.stage), uncoloured('From this side: 0.500 in left on (blue)', v.stage)], ['coming', 'The colours come in a moment', 'From this side: 0.500 in left on']);
  v.at.there = true;
  await v.until(() => !v.stage.colours);
  assert.deepEqual([lackWords(v.stage), uncoloured('0.500 in left on (blue)', v.stage)], ['', '0.500 in left on (blue)']);
});
test('on a phone the words over a low picture, as over the open Library, end under its buttons', () => {
  const css = readFileSync(new URL('../../page/page.css', import.meta.url), 'utf8'), lines = [...css.matchAll(/\[data-view="programs"\][^{]*#hud-text \{[^}]*-webkit-line-clamp: (\d)/g)].map((m) => +m[1]), share = +/#main\[data-view="programs"\] #stage \{ flex-basis: (\d+)%/.exec(css)[1] / 100;
  // (the bar, the steps and the buttons at the foot take about 197 px; the buttons over the picture end at 53, the words 8 over its lower edge, a line has 14)
  for (const [i, high] of [667, 780].entries()) assert.ok((high - 197) * share - 8 - 14 * lines[i] > 53, `${lines[i]} lines at ${high}`);
});
