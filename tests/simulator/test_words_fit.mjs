// The words over the 3D view fit the picture at every moment (simulator/next_stage.js, next_whole_hud.js): a program with several holdings opens at its finished part, and what draws the
// other holdings' cuts is built beside the page for some seconds. Until then one holding alone is seen, the words say so, and nobody gets a picture of it. On the pretend graphics card.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { viewRun, programsHere } from '../helpers/view_run.mjs';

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
test('a turn: the piece on its way over is in the view, and afterwards the view is as before; one that somebody has moved stays', async () => {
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
  assert.deepEqual(spot(), own);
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
