// The login on the page (page/login.js, login_page.js, link.js): the sign, the panel, and what else on the page may not notice.
import { fileNamed } from '../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startLogin, signOf, pageAfter } from '../../page/login.js';
import { createPage } from '../helpers/fake_page.mjs';

const SECRET = 'a made up word';          // for these tests only
const wait = (ms = 0) => new Promise((r) => { setTimeout(r, ms); });
const LOOKS = { set: true, real: true, may: 'look', here: false, looking: 'free', broken: false, in: false }, RUNS = { ...LOOKS, may: 'run', in: true };

function setup(first, html = '<html><head></head><body><header id="top"><b>x</b><button id="b-estop">E-STOP</button></header><input id="other"></body></html>') {
  const { document: doc } = createPage(html);
  doc.head = doc.querySelector('head');
  const heard = [], sent = [], news = [];
  const s = { who: first, answer: null };
  const reply = (status, body) => ({ status, ok: status < 300, json: async () => body });
  const win = {
    addEventListener: (n, f, capture) => heard.push([n, f, capture]),
    dispatchEvent: (e) => { news.push(e.type); win.tell(e.type, e); },
    tell(n, e = {}) { for (const [q, f] of heard) { if (q === n && !e.stoppedNow) f(e); } return e; },
    fetch: async (url, init) => {
      const body = init && init.body ? JSON.parse(init.body) : null;
      sent.push([url, body]);
      if (url === '/api/login') return !body ? s.who ? reply(200, s.who) : reply(404, null) : s.answer(body);
      return s.who && s.who.may !== 'run' && body && body.cmd !== 'estop' ? reply(401, { ok: false, login: true, message: 'Log in for that' }) : reply(200, { ok: true });
    },
  };
  const changes = [];
  const login = startLogin({ at: doc.getElementById('top'), before: doc.getElementById('b-estop'), changed: (w) => changes.push(w.may), win, doc });
  const post = (url, body) => win.fetch(url, { method: 'POST', body: JSON.stringify(body) }).then((r) => r.json());
  const key = (n, target, more = {}) => { const e = { type: n, target, stopImmediatePropagation() { e.stoppedNow = true; }, ...more }; return win.tell(n, e); };
  const panel = () => { const p = doc.getElementById('login'); return p && !p.hidden ? p : null; };
  return { doc, win, s, sent, news, changes, login, post, key, panel, reply, who: () => doc.getElementById('who') };
}

test('every order says when this page last heard of the machine, so that one that comes too late is refused there', async () => {
  const heads = [], before = globalThis.EventSource;
  let es;
  globalThis.EventSource = class { constructor() { this.on = {}; es = this; } addEventListener(n, f) { this.on[n] = f; } close() {} };
  try {
    const { listen } = await import('../../page/link.js');
    listen('/x', { state: () => {}, lost: () => {}, every: () => {} });
    es.onmessage({ data: '{"t":77.5}' });
    const doc = createPage('<html><head></head><body><header id="top"></header></body></html>').document, win = { addEventListener() {}, dispatchEvent() {}, fetch: async (url, o) => { heads.push([url, (o || {}).headers || null]); return { status: 200, ok: true, json: async () => RUNS }; } };
    doc.head = doc.querySelector('head');
    startLogin({ at: doc.getElementById('top'), win, doc });
    await win.fetch('/api/cmd', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"cmd":"cycle_start"}' });
    await win.fetch('/api/part');
    await win.fetch('https://elsewhere.example/x', { method: 'POST', body: '' });
    assert.deepEqual(heads.filter(([u]) => u !== '/api/login'), [['/api/cmd', { 'Content-Type': 'application/json', 'X-Seen': '77.5' }], ['/api/part', null], ['https://elsewhere.example/x', null]]);
  } finally { globalThis.EventSource = before; }
});

test('where nothing is asked the page stays as it is', async () => {
  for (const first of [null, { ...LOOKS, set: false, real: false, may: 'run' }]) {
    const p = setup(first), before = p.doc.documentElement.outerHTML;
    await p.login.ready;
    p.win.tell('pointerdown');
    assert.deepEqual(await p.post('/api/cmd', { cmd: 'power' }), { ok: true });
    await wait();
    assert.equal(p.doc.documentElement.outerHTML, before);
    assert.equal(p.login.may(), 'run');
  }
});

test('who only looks sees it, and is asked when something needs more', async () => {
  const p = setup(LOOKS);
  await p.login.ready;
  assert.equal(p.who().textContent, 'Looking onlyLog in');
  assert.equal(p.who().nextElementSibling.id, 'b-estop');
  assert.match(p.doc.getElementById('login-css').textContent, /#who \{/);
  // the page asked for something on its own: nobody is bothered
  await p.post('/api/tools', { action: 'have' });
  await wait();
  assert.equal(p.panel(), null);
  p.win.tell('pointerdown');
  for (const action of ['preview', 'check_gcode']) await p.post('/api/edit', { action, text: 'G0' });
  await wait();
  assert.equal(p.panel(), null);
  const got = await p.post('/api/cmd', { cmd: 'cycle_start' });
  assert.equal(got.message, 'Log in for that');          // the part of the page that asked gets its answer as before
  await wait();
  assert.ok(p.panel());
  assert.ok(p.panel().querySelectorAll('button').some((b) => b.textContent === 'E-STOP'));
  const word = p.doc.getElementById('login-word');
  assert.deepEqual([word.type, word.autocomplete, p.doc.activeElement === word], ['password', 'current-password', true]);
  // a wrong one, then the right one
  p.s.answer = () => p.reply(403, { ok: false, message: 'That is not the password' });
  word.value = 'no';
  p.panel().querySelector('form').fire('submit');
  await wait();
  assert.match(p.panel().textContent, /That is not the password/);
  assert.equal(word.value, '');
  p.s.answer = (body) => { assert.deepEqual(body, { action: 'login', password: SECRET }); p.s.who = RUNS; return p.reply(200, { ok: true, ...RUNS }); };
  word.value = SECRET;
  p.panel().querySelector('form').fire('submit');
  await wait();
  assert.equal(p.panel(), null);
  assert.deepEqual([p.who().textContent, p.who().className, p.changes, p.news], ['Log out', 'run', ['run'], ['login-new']]);
  assert.equal(p.sent.filter(([u, b]) => u === '/api/cmd' && b.cmd === 'cycle_start').length, 1);        // it is pressed again, never sent again
  assert.ok(!p.doc.documentElement.outerHTML.includes(SECRET));
  p.s.answer = () => { p.s.who = LOOKS; return p.reply(200, { ok: true, ...LOOKS }); };
  p.who().querySelector('button').click();
  await wait();
  assert.equal(p.who().textContent, 'Looking onlyLog in');
});

test('what is typed in the panel is seen by nothing else', async () => {
  const p = setup(LOOKS);
  await p.login.ready;
  p.login.open();
  const word = p.doc.getElementById('login-word'), others = [];
  p.win.addEventListener('keydown', (e) => others.push(e.key), true);        // as Classic, which takes every key for the control's
  p.key('keydown', word, { key: 's' });
  p.key('keydown', p.doc.getElementById('other'), { key: 'x' });
  assert.deepEqual(others, ['x']);
  p.key('keydown', word, { key: 'Escape' });
  assert.equal(p.panel(), null);
  // on the other pages Esc ends a jog and GO HOME: from the panel, which can open by itself, it does too, at the first press
  assert.deepEqual([others, p.sent.at(-1)], [['x'], ['/api/jog', { action: 'cont_stop' }]]);
});

test('a stop that meets a connection which just ended goes out once more, and nothing else does', async () => {
  const q = setup(RUNS);
  await q.login.ready;
  let lose = 0;
  const calls = [], win = { addEventListener() {}, dispatchEvent() {}, fetch: async (url, init) => { calls.push(init && init.body); if (lose > 0) { lose -= 1; throw new TypeError('Failed to fetch'); } return q.reply(200, url === '/api/login' ? RUNS : { ok: true }); } };
  await startLogin({ at: q.doc.getElementById('top'), win, doc: q.doc }).ready;
  const send = (body) => win.fetch('/api/cmd', { method: 'POST', body: JSON.stringify(body) });
  for (const [body, times] of [[{ cmd: 'estop' }, 2], [{ cmd: 'motion_stop' }, 2], [{ action: 'cont_stop', axis: 'X' }, 2], [{ cmd: 'cycle_start' }, 1], [{ cmd: 'power' }, 1], [{ action: 'run', cmd: 'G0 X1' }, 1]]) {
    calls.length = 0;
    lose = 1;
    if (times === 2) assert.equal((await send(body)).status, 200);
    else await assert.rejects(send(body));
    assert.equal(calls.length, times, JSON.stringify(body));
  }
  lose = 2;
  await assert.rejects(send({ cmd: 'estop' }));              // twice in vain: the page has to say so
});

test('typing elsewhere is not interrupted', async () => {
  const p = setup(LOOKS);
  await p.login.ready;
  const other = p.doc.getElementById('other');
  other.focus();
  p.key('keydown', other, { key: 'x' });
  await p.post('/api/edit', { action: 'set_text' });
  await wait();
  assert.ok(p.panel());
  assert.equal(p.doc.activeElement, other);
});

test('a login that ends is told by the service, and E-stop stays within reach', async () => {
  const p = setup(RUNS);
  await p.login.ready;
  p.win.tell('login', { detail: LOOKS });
  assert.deepEqual([p.who().textContent, p.panel(), p.changes], ['Looking onlyLog in', null, ['look']]);       // the sign says it: nothing pops up over a cut
  p.s.who = { ...LOOKS, looking: 'password', may: '' };
  p.win.tell('login', { detail: p.s.who });
  assert.match(p.panel().textContent, /A cut that runs goes on/);
  p.panel().querySelector('.stop').click();
  await wait();
  assert.deepEqual(p.sent.at(-1), ['/api/cmd', { cmd: 'estop' }]);
  assert.match(p.panel().textContent, /E-stop is on/);
  // "Later" is an answer: what the page goes on asking for by itself does not bring it back, a press does
  p.panel().querySelectorAll('button').find((b) => b.textContent === 'Later').click();
  const asked = p.sent.length;
  await p.post('/api/tools', {});
  await wait();
  assert.deepEqual([p.panel(), p.sent.length], [null, asked + 1]);
  p.win.tell('pointerdown');
  await p.post('/api/cmd', { cmd: 'power' });
  await wait();
  assert.ok(p.panel());
});

test('a real machine without a password says how to set one', async () => {
  const p = setup({ ...LOOKS, set: false });
  await p.login.ready;
  p.who().querySelector('button').click();
  await wait();
  assert.match(p.panel().textContent, /No password yet.*--set-password/);
  assert.equal(p.panel().querySelector('form'), null);
  const q = setup({ ...LOOKS, set: false, here: true });
  await q.login.ready;
  q.login.open();
  assert.equal(q.panel().querySelector('a').href, '/login.html');
});

test('the words of the sign, and where a login leads', () => {
  assert.deepEqual([null, RUNS, LOOKS, { ...LOOKS, may: '' }, { set: false, may: 'run' }, { set: false, may: 'look' }].map(signOf), [null, ['', 'Log out'], ['Looking only', 'Log in'], ['Logged out', 'Log in'], null, ['Looking only', 'Log in']]);
  assert.deepEqual(['', '?then=/', '?then=/current.html', '?then=//evil.example', '?then=https://evil.example/', '?then=javascript:alert(1)', '?then=/login.html', '?then=/\\evil.html', '?then=/a.html?x'].map(pageAfter),
    ['/', '/', '/current.html', '/', '/', '/', '/', '/', '/']);
});

test('the stream passes the news on, and is opened anew after a login', async () => {
  const heard = {}, told = [], all = [];
  const was = [globalThis.addEventListener, globalThis.dispatchEvent, globalThis.EventSource];
  globalThis.addEventListener = (n, f) => { heard[n] = f; };
  globalThis.dispatchEvent = (e) => told.push([e.type, e.detail]);
  globalThis.EventSource = class { constructor() { this.on = {}; all.push(this); } addEventListener(n, f) { this.on[n] = f; } close() { this.closed = true; } };
  const { listen } = await import('../../page/link.js');
  listen('/x', { state() {}, lost() {}, every() {} });
  all[0].on.login({ data: '{"may":"look"}' });
  assert.deepEqual(told, [['login', { may: 'look' }]]);
  heard['login-new']();
  assert.deepEqual([all.length, all[0].closed], [2, true]);
  [globalThis.addEventListener, globalThis.dispatchEvent, globalThis.EventSource] = was;
});

test('every page has it before anything else listens, and the login page suits a password manager', () => {
  const read = (n) => fs.readFileSync(fileNamed(n), 'utf8');
  for (const n of ['page.js', 'app.js', 'classic.js']) {
    const text = read(n).replace(/^import .*$/gm, ''), at = text.indexOf('startLogin(');
    assert.ok(at > 0 && at < Math.min(...['addEventListener(', 'installDragScroll()', 'createJog('].map((w) => { const i = text.indexOf(w); return i < 0 ? Infinity : i; })), n);
  }
  const html = read('login.html');
  assert.match(html, /id="word" type="password" name="password" autocomplete="current-password"/);
  assert.match(html, /id="new-word" type="password" name="password" autocomplete="new-password"/);
  assert.match(html, /id="b-estop"/);
  assert.ok(!/<script(?![^>]*src=)/.test(html) && !/\son\w+=/.test(html));        // the policy of the pages lets none of these run
});

const PAGE = fs.readFileSync(new URL('../../page/login.html', import.meta.url), 'utf8').replace(/<style>[^]*?<\/style>/, '');
let count = 0;
async function loginPage(first, answers = {}) {
  const { document: doc } = createPage(PAGE);
  const sent = [], went = [];
  let who = first;
  Object.assign(globalThis, { document: doc, location: { search: '?then=/current.html', port: '8090', replace: (u) => went.push(u) } });
  globalThis.fetch = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    if (body) sent.push([url, body]);
    const [status, got] = !body ? [200, who] : url !== '/api/login' ? [200, { ok: true }] : answers[body.action](body);
    if (got && got.may !== undefined) who = got;
    return { status, json: async () => got };
  };
  await import(`../../page/login_page.js?${count += 1}`);
  await wait();
  const $ = (id) => doc.getElementById(id);
  return { $, sent, went, shown: () => ['in', 'new', 'old-box', 'on', 'change', 'out', 'out-all'].filter((id) => !$(id).hidden) };
}

test('the login page: in, and on to where one came from', async () => {
  const p = await loginPage(LOOKS, { login: (b) => (b.password === SECRET ? [200, { ok: true, ...RUNS }] : [429, { ok: false, message: 'Too many wrong ones: wait 4 s, then try again' }]) });
  assert.deepEqual([p.shown(), p.$('on').textContent], [['in', 'on'], 'Only look']);
  p.$('word').value = 'x';
  p.$('in').fire('submit');
  await wait();
  assert.deepEqual([p.$('note').textContent, p.$('word').value, p.went], ['Too many wrong ones: wait 4 s, then try again', '', []]);
  p.$('word').value = SECRET;
  p.$('in').fire('submit');
  await wait();
  assert.deepEqual(p.went, ['/current.html']);
  p.$('b-estop').fire('pointerdown');
  p.$('b-stop').fire('pointerdown');
  await wait();
  assert.deepEqual(p.sent.slice(-2), [['/api/cmd', { cmd: 'estop' }], ['/api/cmd', { cmd: 'motion_stop' }]]);
  const n = p.sent.length;
  p.$('b-estop').fire('click', { detail: 1 });          // the click after the touch
  p.$('b-estop').fire('click', { detail: 0 });          // Enter on it
  assert.equal(p.sent.length, n + 1);
});

test('the login page: the first password, at the machine and elsewhere', async () => {
  const away = await loginPage({ ...LOOKS, set: false });
  assert.deepEqual(away.shown(), ['on']);
  assert.match(away.$('says').textContent, /127\.0\.0\.1:8090\/login\.html.*--set-password/);
  const p = await loginPage({ ...LOOKS, set: false, here: true }, { set: () => [200, { ok: true, ...RUNS, here: true }], logout_all: () => [200, { ok: true, message: 'Everybody is logged out' }] });
  assert.deepEqual(p.shown(), ['new', 'on']);
  p.$('new-word').value = SECRET;
  p.$('again').value = 'another';
  p.$('new').fire('submit');
  await wait();
  assert.deepEqual([p.$('note').textContent, p.sent], ['The two are not the same', []]);
  p.$('again').value = SECRET;
  p.$('new').fire('submit');
  await wait();
  assert.deepEqual(p.sent[0][1], { action: 'set', password: SECRET, old: '', looking: 'free' });
  assert.deepEqual(p.shown(), ['on', 'change', 'out', 'out-all']);
  p.$('change').click();
  await wait();
  assert.deepEqual(p.shown().slice(0, 2), ['new', 'old-box']);
});
