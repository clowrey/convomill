// The big view for while it cuts (page/run/next_run.js, run_now.js) with a page that is none (tests/helpers/fake_page.mjs): what it says at each moment, its one button, who sees it, when it opens and shuts,
// and the QR code for a phone (qr.js). On the whole page, with a machine that is pretended: tests/linuxcnc/run-view-page.sh.
import { fileNamed } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import * as module from 'node:module';
import { createPage } from '../../helpers/fake_page.mjs';

const S = new URL('../../../', import.meta.url).href, can = typeof module.registerHooks === 'function', opt = { skip: !can && 'needs a newer node' };
const { document } = createPage('<html><head></head><body><div id="app"><div id="stage"><div id="view3d"></div><i id="hud"></i></div></div><section id="run" hidden></section></body></html>');
Object.assign(globalThis, { document, addEventListener() {} });
const R = can ? await import(`${S}page/run/next_run.js`) : {}, N = can ? await import(`${S}page/run/run_now.js`) : {}, Q = await import('../../../page/run/qr.js');
const el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; };
const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });

// ten moves of a minute each: T5 to line 40, a stop at 25, T2 from 60, the part is turned at 80
const line = { at: Float64Array.from({ length: 11 }, (_q, i) => i), total: 10 }, segments = Array.from({ length: 10 }, (_q, i) => ({ line: 10 * (i + 1), tool: i < 5 ? 5 : 2 }));
const changes = [[5, 5], [55, 2], [82, 2]], stops = [[25, 'stop', false], [35, 'stop', true], [80, 'turn', false]], stations = [{ stop: 0 }, { stop: 80, h: { n: 2, words: 'Bottom up' } }];
const all = { line, segments, changes, stops, stations };

test('when somebody is needed, and for what', opt, () => {
  assert.deepEqual(N.needsOf(all).map((q) => [q.kind, q.at, q.tool || q.k || 0]), [['tool', 0, 5], ['stop', 2, 0], ['tool', 5, 2], ['turn', 7, 1], ['end', 10, 0]]);
  assert.deepEqual(N.needsOf({ ...all, optional: true }).filter((q) => q.kind === 'stop').map((q) => q.at), [2, 3], 'optional stops only where they are switched on');
  assert.deepEqual(N.needsOf({ ...all, changer: true }).map((q) => q.kind), ['stop', 'turn', 'end'], 'a changer needs nobody for a tool');
  assert.deepEqual(N.needsOf({ line: { at: [0], total: 0 }, segments: [] }), []);
  const needs = N.needsOf(all), w = (...a) => N.whereIs(needs, 10, ...a);
  assert.deepEqual([w(1).left, w(1).next.kind, w(1).end, w(1).changes, w(1).share], [1, 'stop', 9, 1, 0.1]);
  assert.deepEqual([w(5).next.kind, w(5).left], ['turn', 2], 'where it stands is behind it');
  assert.equal(w(1, 2).left, 2);
  assert.equal(w(1, Infinity).left, Infinity);
  assert.equal(w(9.5).next.kind, 'end');
  // it waits, and the last thousandth of the way is not told yet
  assert.equal(N.standsAt(needs, 4.9999, { tool: 2 }), 5);
  assert.equal(N.standsAt(needs, 6.9, { line: 80 }), 7);
  assert.equal(N.standsAt(needs, 6.5, { line: 74 }), 0);
  // a turn, and a tool right after it
  const both = N.whereIs(N.needsOf({ ...all, stops: [[72, 'turn', false]], changes: [[5, 5], [75, 2]] }), 10, 6);
  assert.deepEqual([both.next.kind, both.also.map((q) => q.tool)], ['turn', [2]]);
});
test('times without seconds that run', opt, () => {
  assert.deepEqual([0.2, 1, 5.4, 89, 95, 119.8, Infinity].map(N.roughly), ['under 1 min', '1 min', '5 min', '89 min', '1 h 35 min', '2 h 0 min', '']);
});

/** the view with a machine that is said by hand */
function view(o = {}) {
  const run = document.getElementById('run'), pic = document.getElementById('view3d'), stage = document.getElementById('stage');
  stage.prepend(pic);
  run.hidden = true;
  const p = { s: { sim: { on: false }, feed_override: 100, spindle_override: 90, tool: 5, ngc_line: 10 }, may: 'run', at: 0.1, live: true, cutting: true, playing: false, finished: false, lost: false, turning: null, main: { kind: 'stop', text: 'Stop' }, did: [], cond: ['Cutting', 'ok', ''], day: null, note: '', pace: 1, changer: false, program: { title: 'PLATE.ngc', tool_changes: changes, stops }, addr: { at: [], can: 'only here' } };
  p.box = run;
  p.view = R.createRun(run, { el, get: async () => p.addr, state: () => p.s, live: () => p.live, cutting: () => p.cutting, playing: () => p.playing, pause: () => p.did.push('pause'), finished: () => p.finished, noLink: () => p.lost, condition: () => p.cond, may: () => p.may,
    button: { now: () => p.main, start: () => p.did.push('start'), stop: () => p.did.push('stop') }, program: () => p.program, at: () => p.at, line: () => line, segments: () => segments, stations: () => (o.whole ? stations : []), changer: () => p.changer, pace: () => p.pace,
    name: (n) => ({ 5: '1/2 end mill', 2: '1/4 drill' }[n] || ''), out: (n) => (n === 2 ? '1.65 in' : ''), cut: () => ({ title: 'Pocket 1.5 × 1.25', next: 'Drill', tool: 5, station: o.whole ? 1 : -1 }), numbers: () => ({ feed: '20.0 in/min', spindle: '3000 rpm CW' }),
    turn: (k) => ({ words: `${k + 1}. In the vise, bottom up` }), turning: () => p.turning, clamps: () => 'Put clamps at the second places', photos: { row: (n, when) => (o.photos ? el('i', 'ph', `photo ${n} ${when}`) : null), key: () => 0 }, day: () => p.day, said: () => p.note, air: () => p.air || '',
    estop: () => p.did.push('estop'), reset: () => p.did.push('reset'), opened: (on) => p.did.push(on ? 'opened' : 'shut'), picture: pic, redraw() {}, win: { matchMedia: () => ({ matches: !!o.small }), location: o.location || { pathname: '/', hash: '', hostname: '127.0.0.1', origin: 'http://127.0.0.1:8090' } } });
  p.of = (c) => { const e = run.querySelector(`.run-${c}`); return e.hidden ? '' : e.textContent; };
  p.go = run.querySelector('#run-main');
  p.now = (more = {}) => { Object.assign(p, more); p.view.render(); return p; };
  p.hold = async () => { p.go.fire('pointerdown'); await wait(650); p.go.fire('pointerup'); };
  p.press = (t) => { const b = run.querySelectorAll('button').find((q) => t.test(q.textContent) && !q.hidden); assert.ok(b, `no button ${t}`); b.click(); };
  return p;
}

test('while it cuts: the cut and its tool, how long until somebody is needed and for what, feed and spindle, Stop at the touch', opt, () => {
  const p = view();
  p.view.open();
  assert.equal(p.view.face, 'run');
  assert.deepEqual([p.of('title'), p.of('tell'), p.of('more')], ['Pocket 1.5 × 1.25', 'T5, 1/2 end mill', 'Next cut: Drill']);
  assert.deepEqual([p.of('left'), p.of('until'), p.of('end')], ['1 min', 'until it stops for you', '9 min of cutting until the end, and 1 tool change']);
  assert.match(p.of('nums'), /Feed20\.0 in\/minat 100 %Spindle3000 rpm CWat 90 %/);
  p.now({ at: 0.3 });
  assert.deepEqual([p.of('left'), p.of('until')], ['2 min', 'until T2 goes in']);
  assert.equal(p.of('next'), 'ThenPut in T21/4 drill, at least 1.65 in out of its holder');
  p.now({ s: { ...p.s, feed_override: 50 }, pace: 1.5 });
  assert.equal(p.of('left'), '6 min', 'the feed is turned down, and it takes longer here than planned');
  p.now({ s: { ...p.s, feed_override: 0 } });
  assert.equal(p.of('left'), 'Feed is at 0 %');
  assert.equal(document.getElementById('view3d').parentElement.className, 'run-pic', 'the picture is the page\'s own');
  p.go.fire('pointerdown');
  assert.deepEqual(p.did, ['opened', 'stop']);
  p.now({ lost: true });
  assert.match(p.of('note'), /No link to the machine/);
  p.view.close();
});
test('it waits for a tool: that one thing, large, and a button that is held', opt, async () => {
  const p = view();
  p.view.open();
  p.now({ at: 0.49999, cutting: false, s: { ...p.s, tool_change: true, tool_change_number: 2 }, cond: ['Tool change', 'amber', 'Put in T2, 1/4 drill, at least 1.65 in out of its holder, then set its length'], main: { kind: 'hold', text: 'T2 is in: hold' } });
  assert.deepEqual([p.view.face, p.of('about'), p.of('title'), p.of('tell'), p.of('more')], ['tool', 'T5 comes out', 'Put in T2', '1/4 drill, at least 1.65 in out of its holder', 'Then set its length']);
  assert.match(p.of('next'), /^After that, in 2 min/);
  assert.equal(p.go.textContent, 'T2 is in: hold');
  p.go.click();
  p.go.fire('pointerdown'); p.go.fire('pointerup');
  await wait(650);
  assert.deepEqual(p.did, ['opened'], 'a tap goes on with nothing');
  await p.hold();
  assert.deepEqual(p.did, ['opened', 'start']);
  // measuring it is done on the whole page
  let measured = 0;
  p.now({ main: { kind: 'tap', text: 'Measure T2', act: () => { measured += 1; } } });
  await wait(400);
  p.go.click();
  assert.deepEqual([measured, p.box.hidden], [1, true]);
});
test('who only looks sees what is needed and no button that goes on, but can stop it', opt, async () => {
  const p = view();
  p.now({ may: 'look' });
  p.view.open();
  assert.equal(p.go.hidden, false);
  assert.equal(p.go.textContent, 'Stop');
  p.now({ cutting: false, s: { ...p.s, tool_change: true, tool_change_number: 2 }, cond: ['Tool change', 'amber', 'Put in T2, then continue'], main: { kind: 'hold', text: 'T2 is in: hold' } });
  assert.equal(p.go.hidden, true);
  assert.equal(p.of('title'), 'Put in T2');
  assert.match(p.of('note'), /Only looking here/);
  assert.ok(p.box.querySelectorAll('button').find((b) => b.textContent === 'Reset').hidden);
  p.press(/^E-STOP$/);
  assert.equal(p.did.at(-1), 'estop');
  p.view.close();
});
test('the part is turned, the clamps are moved, it stops, E-stop: each says its one thing', opt, () => {
  const p = view({ whole: true, photos: true });
  p.view.open();
  assert.match(p.of('about'), /^Holding 2, bottom up/);
  const stood = { cutting: false, main: { kind: 'hold', text: 'It is turned: hold' } };
  p.now({ ...stood, at: 0.7, s: { ...p.s, ngc_line: 80, paused: true }, cond: ['Turn the part', 'amber', 'x'], turning: { n: 2, of: 2, words: 'Bottom up', say: 'Turn it over. Push it against the stop.' } });
  assert.deepEqual([p.view.face, p.of('about'), p.of('title'), p.of('tell'), p.of('more'), p.of('photo')], ['wait', 'Holding 2 of 2', 'Turn the part', 'Bottom up', 'Turn it over. Push it against the stop.', 'photo 2 turn']);
  assert.match(p.of('next'), /^After that, in 3 minIt is done/);
  p.now({ turning: null, s: { ...p.s, ngc_line: 5 }, cond: ['Move the clamps', 'amber', 'Put clamps at X1 Y1'] });
  assert.deepEqual([p.of('title'), p.of('tell'), p.of('photo')], ['Move the clamps', 'Put clamps at X1 Y1', '']);
  p.now({ s: { ...p.s, ngc_line: 25 }, cond: ['Stopped', 'amber', 'Hold to continue, or reset to give up this run'] });
  assert.deepEqual([p.of('title'), p.of('tell')], ['It waits for you', 'The program stops here']);
  p.press(/^Reset$/);
  assert.equal(p.did.at(-1), 'reset');
  p.now({ s: { ...p.s, estop: true }, cond: ['E-stop', 'bad', 'Release the E-stop, then turn the power on'] });
  assert.deepEqual([p.view.face, p.of('title'), p.of('tell'), p.of('time')], ['estop', 'E-stop', 'Release the E-stop, then turn the power on', '']);
  p.view.close();
});
test('the end: what comes next today, and a photo; nothing is begun from here', opt, async () => {
  const p = view({ photos: true }), job = (id, name, more) => ({ id, name, program: `${name}.ngc`, state: 'to do', done: 0, many: 1, goes: 1, put: [], stay: [], fresh: [], out: [], setup: 'new', ...more });
  p.view.open();
  p.now({ day: { places: 0, jobs: [job(1, 'PLATE', { done: 1, many: 1, goes: 0, state: 'done' }), job(2, 'BRACKET', { put: [4], fresh: [4] })] }, live: false, cutting: false, finished: true, cond: ['Ready', 'ok', ''], main: { kind: 'hold', text: 'Hold to cut' } });
  assert.deepEqual([p.view.face, p.of('about'), p.of('title'), p.of('photo')], ['done', 'Today: 1 of 1 done', 'Done', 'photo 0 end']);
  assert.match(p.of('next'), /^NextBRACKET: new set-up, put in T4 first/);
  assert.equal(p.go.hidden, true);
  await p.hold();
  assert.ok(!p.did.includes('start'), 'also by nobody who fires at it');
  p.view.close();
  // it was given up, and it was a run in the air
  const q = view();
  q.view.open();
  q.now({ live: false, cutting: false, cond: ['Ready', 'ok', ''] });
  assert.deepEqual([q.view.face, q.of('title'), q.of('tell')], ['over', 'The run has ended', 'It did not come to its end.']);
  q.now({ air: 'The run in the air is done. Now for real?' });
  assert.equal(q.of('tell'), 'The run in the air is done. Now for real?');
  q.now({ program: { title: 'OTHER.ngc' } });
  assert.deepEqual([q.view.face, q.of('title')], ['idle', 'OTHER']);
  q.view.close();
});
test('the simulation on the page: nothing moves, and it can be paused', opt, async () => {
  const p = view();
  p.view.open();
  p.now({ live: false, cutting: false, playing: true, at: 0.3, cond: ['Playing', '', ''], s: { ...p.s, feed_override: 0 } });
  assert.deepEqual([p.view.face, p.of('about'), p.of('left')], ['play', 'Nothing moves on the machine', '2 min']);
  await wait(400);
  p.go.click();
  assert.equal(p.did.at(-1), 'pause');
  p.view.close();
});
test('Escape goes back to the whole page as its button does, and neither stops nor starts anything', opt, async () => {
  const p = view({ location: { pathname: '/', hash: '', hostname: 'mill', origin: 'http://mill' } });
  const esc = (more = {}) => document.body.fire('keydown', { key: 'Escape', repeat: false, ...more });
  assert.equal(esc().stopped, false, 'where it is not open the key is everybody\'s');
  p.view.open();
  p.did.length = 0;
  assert.equal(esc().stopped, true);
  assert.deepEqual([p.view.on, p.box.hidden, p.did], [false, true, ['shut']], 'the machine cuts on');
  // the address for a phone lies over it: that goes first
  p.view.open();
  p.press(/^On a phone$/);
  await wait(10);
  esc();
  esc({ repeat: true });
  assert.deepEqual([p.view.on, p.box.querySelector('.run-qr').hidden], [true, true]);
  // held to go on, and left before it does
  p.now({ cutting: false, s: { ...p.s, tool_change: true, tool_change_number: 2 }, main: { kind: 'hold', text: 'T2 is in: hold' } });
  p.did.length = 0;
  p.go.fire('pointerdown');
  esc();
  await wait(700);
  assert.deepEqual([p.view.on, p.did], [false, ['shut']]);
});
test('it opens by itself on a small screen only, shuts where Get ready is needed, and stays at its own address', opt, () => {
  const big = view(), phone = view({ small: true });
  big.view.begins();
  assert.equal(big.view.on, false);
  phone.view.begins();
  assert.equal(phone.view.on, true);
  phone.view.leave();
  assert.deepEqual([phone.view.on, phone.did], [false, ['opened', 'shut']]);
  assert.equal(document.getElementById('stage').firstElementChild.id, 'view3d', 'the picture is back where it was');
  for (const location of [{ pathname: '/run', hash: '' }, { pathname: '/', hash: '#run' }]) {
    const own = view({ location });
    assert.equal(own.view.on, true);
    own.view.leave();
    assert.equal(own.view.on, true);
    own.press(/^Whole page$/);
    assert.equal(own.view.on, false);
  }
});

test('the address for a phone', opt, async () => {
  const { pageAfter } = await import('../../../page/login.js');
  assert.deepEqual([pageAfter('?then=/run'), pageAfter('?then=/run/x'), pageAfter('?then=//run')], ['/run', '/', '/'], 'after a login it is there');
  const at = (hostname, port = ':8090') => ({ hostname, origin: `http://${hostname}${port}` }), far = 'http://192.0.2.7:8090';
  assert.deepEqual(R.phoneAddress(at('mill.example', ''), { at: [far], can: '' }), { url: 'http://mill.example/run' });
  assert.deepEqual(R.phoneAddress(at('127.0.0.1'), { at: [far], can: '' }), { url: `${far}/run` });
  assert.deepEqual(R.phoneAddress(at('localhost'), { at: [], can: 'only here' }), { why: 'only here' });
  assert.match(R.phoneAddress(at('somewhere.example', ''), { at: [], can: 'This copy runs in your browser and has no machine' }).why, /in your browser/);
  const p = view();
  p.addr = { at: [far], can: '' };
  p.view.open();
  p.press(/^On a phone$/);
  await wait(5);
  assert.match(p.of('qr'), /http:\/\/192\.0\.2\.7:8090\/run/);
  assert.ok(p.box.querySelector('.run-code svg path'));
  p.view.close();
  assert.equal(p.of('qr'), '');
});
test('the QR code: these were read back by another program\'s reader, and each version is taken where it is the smallest', () => {
  const sum = (t) => createHash('sha256').update(JSON.stringify(Q.qrOf(t))).digest('hex').slice(0, 12), long = (n) => 'http://x/'.padEnd(n, 'aB3/xq-9_').slice(0, n);
  assert.deepEqual([14, 15, 26, 27, 42, 43, 62, 63, 84, 85, 106, 107, 122, 123, 152, 153, 180, 181, 213].map((n) => (Q.qrOf(long(n)).length - 17) / 4), [1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10]);
  assert.equal(Q.qrOf(long(214)), null);
  assert.deepEqual(['http://192.0.2.7:8090/run', long(62), long(122), long(213)].map(sum), SUMS);
  assert.match(Q.qrSvg('http://192.0.2.7:8090/run'), /^<svg [^>]*viewBox="0 0 33 33"[^>]*><path d="M0 0h33v33H0z" fill="#fff"\/><path d="M4 4h7v1H4z/);
});
const SUMS = ['3298db35816c', 'b17a409e4cb7', 'ea9b8b9f6b7b', 'a0025a31cfdf'];          // (OpenCV's reader, 22 texts, versions 1 to 10)

test('what brings it onto the page', () => {
  const read = (n) => fs.readFileSync(fileNamed(n), 'utf8'), js = read('page.js'), html = read('page.html');
  assert.match(html, /<link rel="stylesheet" href="[^"]*next_run\.css">/);
  assert.ok(html.indexOf('id="run"') > html.indexOf('</footer>'), 'over the page, not in it');
  assert.match(js, /if \(name === 'ready'\) run\.leave\(\);/);
  assert.match(js, /run\.begins\(\); showView\('machine', true\)/);
  assert.match(js, /createCutButton\(\$\('b-main'\), mainDoes\)[^]*button: mainDoes/, 'its button is the dock\'s');
  assert.match(js, /e\.target\.id === 'b-main' \|\| run\.on\) return;/, 'Space holds its button and plays nothing');
});

test('a run that LinuxCNC gave up in the middle is no finished part', opt, () => {
  const line = { at: new Float64Array([0, 1, 2, 3]), total: 3 }, was = (idx, t) => ({ prog_version: 5, live_seg: { idx, t } }), s = { prog_version: 5, fault_count: 2 };
  assert.equal(N.gaveUp(was(1, 0.5), s, 1, line), true);
  assert.equal(N.gaveUp(was(1, 0.5), s, 2, line), false, 'nothing has come since it began');
  assert.equal(N.gaveUp(was(2, 0.99), s, 1, line), false, 'it was at its end');
  assert.equal(N.gaveUp({ prog_version: 5, live_seg: null }, s, 1, line), false);
  // the service knows whether it came to its end: LinuxCNC stands still before it says that the E-stop is on, and no fault comes with that
  assert.equal(N.gaveUp({ prog_version: 5, live_seg: null }, { ...s, run_over: false }, 2, line), true);
  assert.equal(N.gaveUp(was(1, 0.5), { ...s, run_over: true }, 2, line), false);
  assert.equal(N.gaveUp({ ...was(1, 0.5), prog_version: 4 }, { ...s, run_over: false }, 2, line), false, 'another program');
});
