// What stands in the 3D view until a new program is there (page/page.js): the words over it are not about the picture of the one before, and a part with new sizes stays until its program can be shown.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const text = readFileSync(new URL('../../page/page.js', import.meta.url), 'utf8'), cut = (from) => { const at = text.indexOf(from); assert.ok(at >= 0, from); return text.slice(at, text.indexOf('\n}\n', at) + 3); };

test('as long as the picture is that of the program before, the view says nothing of the new one: not "Finished" either', () => {
  const it = new Function(`let preview = null, blank = false, aside = false, firstOnly = false, newSizes = null, drawing = null, compared = null, view = 'make', hud = '', hudAt = '', engineSays = '', verdict = null, state = { pos_work: [1, 2, 3] }, drawnWhole = null;
    const stage = { covered: true, showing: 'stock', stations: [{ h: { words: 'Top up' } }], home: true, homeDone: true, unseen: '', ledges: 'coming', colours: '', heldSays: 'On a board' }, coming = { show() {} }, $ = () => ({ classList: { toggle() {} } }), behindNew = () => false, hudSeen = () => '', mm = () => false, setText = (_n, t) => { hud = t; }, doneWords = (s) => 'Finished, ' + s.h.words.toLowerCase(), lackWords = () => 'lacks', uncoloured = (t) => t, holdingHud = () => 'held', len = String;
    ${cut('function renderHud()')}
    return { stage, says(v = 'make') { view = v; renderHud(); return hud; } };`)();
  assert.equal(it.says(), '');
  assert.equal(it.says('ready'), '');
  // nobody knows yet how it is held and cut: the view is empty, and says so. Where the machine is, is true all the while
  Object.assign(it.stage, { covered: false, ledges: '', unknown: true });
  assert.equal(it.says(), 'This part is still being read. It shows here in a moment');
  it.stage.showing = 'part';
  assert.equal(it.says(), 'This part is still being read. It shows here in a moment');
  it.stage.showing = 'stock';
  assert.match(it.says('ready'), /^X +1\.0000.*in\. This part is still being read/);
  it.stage.unknown = false;
  assert.equal(it.says(), 'Finished, top up');
  assert.match(it.says('ready'), /^X +1\.0000.*in$/);
});

test('Simulate is pressed before the view has the new program: it waits for that, shows its beginning, and then begins with the first cut. Pressed once more it does not; nor when the machine begins to run', () => {
  const it = new Function(`let asThen = null, preview = null, playing = 0, shown = null, watched = false, waits = [], ran = 0; const said = [], b = { classList: { toggle(_n, on) { b.on = on; } }, firstElementChild: {} }, tl = { dataset: { share: 1 } };
    const stage = { arriving: true, busy: false, home: true, showing: 'stock', pictures: 1, ended: false, shown: { seconds: 10, marks: [] }, scrubTo(s) { said.push(s); stage.home = false; tl.dataset.share = s; } }, $ = (id) => (id === 'tl' ? tl : b), window = {}, performance = { now: () => 0 }, setTimeout = () => {};
    const closeSheet = () => {}, show = () => {}, doneButton = () => {}, renderStatus = () => {}, renderDock = () => {}, state = null, stepAtShare = () => null, mark = () => {}, side = () => {}, ending = null, requestAnimationFrame = (f) => { waits.push(f); return waits.length + (ran += 1); }, cancelAnimationFrame = () => { waits = []; };
    const createPlayTime = (_s, from) => { let t = from; return (ms) => (t += ms / 1000); };
    ${cut('function play(on)')}
    return { play, said, stage, b, tl, frame(now) { for (const f of waits.splice(0)) f(now); }, get playing() { return !!playing; } };`)();
  it.play(true);
  assert.deepEqual([it.playing, it.b.on, it.said], [true, true, [0]]);
  for (let i = 1; i < 60; i++) it.frame(i * 50);
  assert.deepEqual(it.said, [0], 'the clock stands still');
  // (its holdings are known now, and it was put to the finished part again)
  it.stage.home = true; it.tl.dataset.share = 1;
  it.frame(3000);
  assert.deepEqual(it.said, [0, 0]);
  it.stage.arriving = false;
  it.frame(3016);
  assert.equal(it.playing, true);
  it.said.length = 0;
  it.frame(0); it.frame(100); it.frame(200);
  assert.deepEqual([it.said.at(0) < 0.001, Math.round(it.said.at(-1) * 1000)], [true, 20]);
  it.play(false);
  for (const ends of [() => it.play(false), () => { it.stage.busy = true; it.frame(4000); }]) {
    Object.assign(it.stage, { arriving: true, busy: false, home: true });
    it.play(true);
    ends();
    it.stage.arriving = false;
    it.said.length = 0;
    it.frame(5000); it.frame(5100);
    assert.deepEqual([it.playing, it.b.on, it.said], [false, false, []]);
  }
});

test('whoever goes to a place in the new program sees that, and not the one before; a press on E-STOP gives up what waits', () => {
  for (const f of ['function seek(share)', 'function pick(st)']) { const t = cut(f); assert.ok(t.indexOf('stage.uncover()') > 0 && t.indexOf('stage.uncover()') < t.indexOf('stage.scrubTo('), f); }
  assert.match(text, /\$\('b-estop'\)\.onclick = [^\n]*stage\.arriving\) && playing\) play\(false\); stage\.uncover\(\);/);
});

test('a page that is loaded after a run was given up shows the piece as that left it, and it does not turn round by itself; otherwise the finished part', () => {
  const it = new Function(`let aside = false, blank = false, firstOnly = false, newSizes = null, hudAt = 0, asThen = null, holdsKnown = null, drawnWhole = null, state = null, left = false;
    const said = [], program = { title: 'A', gcode: '', origin: { from: ['step'] } }, earlier = {}, cuts = { load: async () => {} }, greeting = { again: () => true }, show = () => {}, renderBands = () => {}, showFrom = () => {}, hasCuts = () => true, wholeNow = () => null, holdingsIn = () => [], fromOf = (o) => o.from, seeAgain = () => {};
    const stage = { showing: 'stock', askFace() {}, setSource() { said.push('source'); }, asLeft(s) { said.push(s); return left; }, goHome() { said.push('home'); }, greet() { said.push('greets'); } };
    ${cut('function useProgram()')}
    return { said, opens(s, was) { state = s; left = was; useProgram(); return said.splice(0); } };`)();
  const s = { cut_to: {} };
  assert.deepEqual(it.opens(s, true), ['source', s]);
  assert.deepEqual(it.opens(s, false), ['source', s, 'home', 'greets']);
  assert.deepEqual(it.opens(null, true), ['source', 'home', 'greets']);
});

test('the part with its new sizes: it comes in softly, no block half cut takes its place, and with its program the cut is shown again', () => {
  const it = new Function(`let preview = null, aside = false, blank = false, view = 'make', playing = 0, drawing = null, checking = false, checkNo = 0, verdict = null, firstOnly = false, state = null, hudAt = 0, asThen = null, holdsKnown = null, drawnWhole = null;
    const said = [], program = { title: 'A', gcode: '(HOLDING 1 OF 2: X)', result: { segments: [1] }, origin: { from: ['step'] } }, begun = { on: false }, earlier = {}, cuts = { load: async () => {} }, part = { placed: 'placed' }, greeting = { again: () => false };
    const stage = { showing: 'stock', previewing: false, busy: false, askFace() {}, setSource(p, o) { said.push(['source', p && !!p.preview, o]); }, setPart() {}, goHome() {} }, show = (w) => { stage.showing = w; said.push(['show', w]); };
    const placePart = () => ({ bounds: { min: [0, 0, 0], max: [1, 1, 1] } }), renderBands = () => {}, showFrom = () => {}, hasCuts = () => true, wholeNow = () => null, holdingsIn = () => [1, 2], fromOf = (o) => o.from, where = () => ({}), isLive = () => false, newInView = () => {}, showsPart = () => {}, seeAgain = () => {}, checkCut = () => {};
    let newSizes = null;
    ${cut('function showNew(made, setup)')} ${cut('function showFirst(d,')} ${cut('function useProgram()')}
    return { said, showNew, showFirst, useProgram, known() { holdsKnown = program; } };`)();
  it.showNew({}, {});
  assert.deepEqual(it.said.splice(0), [['source', true, { fit: false, softly: true }], ['show', 'part']]);
  it.showFirst({ file: 'A' }, { segments: [1], block: {}, tools: {}, profiles: {} });
  assert.deepEqual(it.said, []);
  it.useProgram();
  assert.deepEqual(it.said.splice(0), [['source', false, { home: true, softly: true, waits: true }], ['show', 'stock']]);
  // its holdings are known: it is given once more, and nobody waits any longer
  it.known(); it.useProgram();
  assert.deepEqual(it.said.splice(0), [['source', false, { home: true, softly: true, waits: false }]]);
  // (it was put back to the cut as soon as the program was made: a plain block stood there until that had come)
  assert.match(text, /if \(!newSizes\) show\('stock'\); info\(r\.message\); \},\n\}\);\nconst copies/);
});

test('what keeps the page busy for long waits until the new part has come in: the check of the cut, and the look for where a holder hits something', () => {
  const check = cut('async function checkCut()'), waits = check.indexOf('await stage.there()');
  assert.ok(waits > check.indexOf('part.ensure()') && waits < check.indexOf('stage.checkSoon(') && waits < check.indexOf('stage.check()'));
  assert.match(text, /later: \(f\) => \{ stage\.there\(\)\.then\(/);
});

test('behind the last cut, at rest and on opening: the words say what is seen, the way back is there wherever the finished part is not, and pressing play at the end begins again', () => {
  const line = (from) => { const at = text.indexOf(from); assert.ok(at >= 0, from); return text.slice(at, text.indexOf('\n', at)); }, share = text.slice(text.indexOf('  onShare(share, line, cut = share) {'), text.indexOf('  onCompare(r) {'));
  const it = new Function(`let preview = null, blank = false, aside = false, firstOnly = false, newSizes = null, drawing = null, compared = null, view = 'make', hudAt = '', hud = '', engineSays = '', verdict = null, state = { pos_work: [1, 2, 3] }, drawnWhole = null, playing = 0, cutAt = 0, loads = null, asThen = null, marked = [], watched = false, shown = null;
    const el = {}, $ = (n) => (el[n] ||= { dataset: {}, style: { setProperty() {} }, setAttribute() {}, classList: { toggle() {} }, firstElementChild: {} }), run = { on: false }, window = {}, side = () => {}, setTimeout = () => {}, clock = String, steps = [], hasCuts = () => true, wayBack = ({ cuts, playing, home, showing }) => cuts && !playing && (showing === 'compare' || !home), mark = (st) => marked.push(st), stepAtShare = (s) => s;
    const top = { h: { words: 'Top up' } }, stage = { showing: 'stock', stations: [top, { h: { words: 'Bottom up' } }], at: 0, home: true, homeDone: true, unseen: '', ledges: '', colours: '', heldSays: '', busy: false, shown: { seconds: 10 }, went: [], scrubTo(s) { this.went.push(s); }, goHome() { this.went.push('home'); }, uncover() {} };
    const closeSheet = () => {}, renderStatus = () => {}, renderDock = () => {}, behindNew = () => false, mm = () => false, setText = (n, t) => { if (n === 'hud-text') hud = t; }, doneWords = (s) => 'Finished, ' + s.h.words.toLowerCase(), lackWords = (q) => (q.unseen ? 'lacks ' + q.unseen : ''), uncoloured = (t) => t, holdingHud = () => 'in the vise', len = String, coming = { show() {} };
    let frame = null; const requestAnimationFrame = (f) => { frame = f; return 1; }, cancelAnimationFrame = () => {}, performance = { now: () => 0 }, createPlayTime = (_s, from) => { let at = from; return (ms) => (at += ms / 1000); };
    ${line('const hudSeen = ')} ${line('function doneButton()')} ${cut('function renderHud()')} ${cut('function seek(share)')} ${cut('function play(on)')}
    const told = { ${share} };
    return { stage, marked, at(more, share = 1) { Object.assign(stage, more); told.onShare(share, { total: 1 }); return [hud, !$('b-done').hidden]; }, seek, play(on) { play(on); return stage.went.splice(0); }, picture(ms) { const f = frame; frame = null; f(ms); return stage.went.splice(0); }, get playing() { return !!playing; }, words() { hud = 'something else'; renderHud(); } };`)();
  assert.deepEqual(it.at({}), ['Finished, top up', false]);
  assert.deepEqual(it.at({ out: true }), ['Finished', false], 'it shows itself');
  assert.deepEqual(it.at({ out: false }), ['Finished, top up', false]);
  assert.deepEqual(it.at({ at: 1, home: false }, 0.8), ['in the vise', true]);
  assert.deepEqual(it.at({ at: 0, out: true }, 0.9), ['Finished', true], 'stopped on its way over');
  // (the display gives the view back just then: nothing is seen of it for a moment)
  it.stage.unseen = 'coming'; it.words(); assert.deepEqual(it.at({}, 0.9), ['lacks coming', true]); it.stage.unseen = '';
  // somebody had the words written while it lay still for a picture: the next look puts them right
  it.stage.out = false; it.words(); assert.deepEqual(it.at({ out: true }, 0.9), ['Finished', true]);
  // one holding: held by something, until it is alone
  assert.deepEqual(it.at({ stations: [], at: -1, out: false, alone: false, heldSays: 'In a vise' }, 0.5), ['In a vise', true]);
  assert.deepEqual(it.at({ out: true, alone: true }, 0.95), ['Finished', true]);
  assert.deepEqual(it.at({ out: false, home: true }), ['Finished', false]);
  assert.deepEqual(it.at({ alone: false }), ['In a vise', false], 'a cut is picked: its vise is there again');
  // a chain with one holding: its words are as long gone as its vise is, also when it rests
  const lone = { stations: [{ h: { words: 'Top up' } }], at: 0, homeDone: false, unseen: '' };
  assert.deepEqual(it.at({ ...lone, out: false, alone: false, home: false }, 0.5), ['in the vise', true]);
  assert.deepEqual(it.at({ out: true, alone: true }, 0.95), ['Finished', true]);
  assert.deepEqual(it.at({ out: false, home: true }), ['Finished', false]);
  it.at({ stations: [], at: -1 });
  // the end of the time line is the finished part, with no cut marked; a press on play there begins again
  it.marked.length = 0; it.seek(0.9995); assert.deepEqual([it.stage.went.splice(0), it.marked], [['home'], [null]]);
  it.seek(0.9); assert.deepEqual([it.stage.went.splice(0), it.marked.at(-1)], [[0.9], 0.9]);
  it.at({}, 1); assert.deepEqual(it.play(true), [0]);
  assert.deepEqual(it.picture(1000), [0.1]);
  assert.deepEqual([it.picture(10000), it.playing], [[1, 'home'], false]);
  // from the middle it goes on there, also from the stretch behind the last cut
  it.at({ home: false }, 0.95); assert.deepEqual([it.play(true), it.picture(100)], [[], [0.96]]);
  it.play(false);
  // a run on the machine came to its end: the time line stands behind the last cut, and playing begins with the first one
  it.at({ home: false, ended: true }, 0.9); assert.deepEqual([it.play(true), it.picture(100)], [[0], [0.01]]);
  it.play(false);
  // COMPARE or the part itself is chosen while it plays: nothing moves behind the last cut there, so it ends with that. The cut has its last stretch
  for (const [showing, at] of [['compare', [1, 'home']], ['part', [1, 'home']], ['stock', [0.92]]]) {
    it.at({ ended: false, showing: 'stock', shown: { seconds: 10, end: { at: 0.9, to: 1 } } }, 0.8); it.play(true); it.stage.showing = showing;
    assert.deepEqual(it.picture(500), [0.85]);
    assert.deepEqual([it.picture(1200).map((q) => (q > 0 ? Math.round(q * 1e6) / 1e6 : q)), it.playing], [at, showing === 'stock'], showing);
    it.play(false);
  }
});

test('the first picture of the setup sheet: with one holding the part as it is held, else the finished part; each holding has a picture of its own', () => {
  assert.match(cut('function sheetNow(inside, least = 0)'), /picture = stage\.picture\(stage\.stations\.length \? -1 : 0, least\);[^]*picture: \(k\) => stage\.picture\(k, least\)/);
});

test('parts are tapped quickly, and the answer about the part is of the next one already: this one\'s holdings are not known by that, and it is asked again until they are', async () => {
  const from = text.indexOf('  const mine1 = program'), code = text.slice(from, text.indexOf('\n  })();\n', from) + 9);
  const it = (title, answers) => new Function('title', 'answers', `let loadNo = 1, holdsKnown = null; const no = 1, program = { title }, AGAIN_MS = 1, asked = [], part = { title: null, async known() { const a = answers.shift(); if (a instanceof Error) throw a; part.title = a; }, onProgram: (t) => asked.push(t) };
    ${code}
    return { told, asked, next() { loadNo = 2; }, get known() { return holdsKnown === program; } };`)(title, answers);
  const right = it('A', ['A']); await right.told; assert.deepEqual([right.known, right.asked], [true, []]);
  const late = it('A', ['B', 'B', 'A']); await late.told; assert.deepEqual([late.known, late.asked], [true, ['A', 'A']]);
  // the next one is there: this one is nobody's matter any more
  const left = it('A', ['B']); left.next(); await left.told; assert.deepEqual([left.known, left.asked], [false, []]);
  // no answer at all: it is shown as far as it is known, as ever
  const none = it('A', [new Error('no answer')]); await none.told; assert.equal(none.known, true);
  assert.match(text, /told\.then\(\(\) => \{ if \(program === of && holdsKnown === of && /);
});
