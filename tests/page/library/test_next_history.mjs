// The earlier states of the open part on the page (page/library/next_history.js), and what is set up and not made yet (page/next_waiting.js), with a service that is none (node --test)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createPage } from '../../helpers/fake_page.mjs';
import { createHistory } from '../../../page/library/next_history.js';
import { createWaiting } from '../../../page/next_waiting.js';

const NOW = Date.UTC(2026, 11, 23, 18, 0), at = (h) => NOW / 1000 - h * 3600, tick = () => new Promise((r) => setImmediate(r)), settle = async () => { for (let i = 0; i < 8; i++) await tick(); };
const core = (height) => ({ ok: true, script: `units("inch")\nheight = ${height}  # Height\npart = Box(4, 3, height)\n`, cam: { material: 'aluminum' }, cuts: [], kind: 'ngc', hand: false, units: 'inch', drawing: '' });
const three = () => [
  { id: 3, at: at(1), how: 'made', mark: 'c', after: 2, what: ['height 0.8 to 0.9'], minutes: 12, tools: [[1, '1/2 end mill']], seen: true, pic: 'data:image/jpeg;base64,xx' },
  { id: 2, at: at(2), how: 'made', mark: 'b', after: 1, what: ['height 0.75 to 0.8'], minutes: 14, tools: [[1, '1/2 end mill'], [4, '1/4 drill']], seen: true },
  { id: 1, at: at(50), how: 'made', mark: 'a', what: [], minutes: 14, tools: [], seen: true, lock: true, ran: at(49), sim: true, called: 'Cut, and good' }];

function world(view = {}, more = {}) {
  const page = createPage('<div id="hist"></div>'), sent = [], looked = [], asked = [], later = [], v = { on: true, name: 'BEARING', file: 'BEARING.ngc', now: 3, states: three(), gone: 0, waits: null, copies: [], room: { used: 5, most: 100 }, ...view };
  const el = (tag, cls = '', text = '') => { const e = page.document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; };
  const ctx = { el, title: () => 'BEARING.ngc', may: () => true, idle: () => true, showing: () => true, leave: async () => true, planned: () => ({ minutes: 9, tools: [[1, '1/2 end mill']] }), picture: async () => 'data:shot', small: async (u) => (typeof u === 'string' && u ? 'data:image/jpeg;base64,yy' : ''), info() {}, say() {}, open: (f) => sent.push(['open', f]),
    look: (p, name) => looked.push(p ? name : null), ask: async (t) => { asked.push(t); return true; }, now: () => NOW, later: (f) => later.push(f),
    get: async (url) => { if (!url.includes('/state')) return structuredClone(v); const id = Number(/id=(\d+)/.exec(url)[1]); return { ...core({ 1: 0.75, 2: 0.8, 3: 0.9 }[id]), ...(url.includes('look') ? { look: { ok: true, result: { segments: [1] } } } : {}) }; },
    post: async (url, body) => { sent.push([url, body]); return { ok: true, message: 'done', name: 'BEARING_NEW.ngc' }; }, ...more };
  const box = page.document.getElementById('hist'), history = createHistory(box, ctx), press = async (text) => { const b = [...box.querySelectorAll('button')].find((q) => q.textContent.includes(text)); assert.ok(b, `${text} in ${box.textContent}`); b.fire('click'); await settle(); };
  return { page, box, history, sent, looked, asked, later, press, v, ctx };
}

test('one press on the name shows the states, a press on one compares it and goes back to it', async () => {
  const w = world();
  await w.history.load();
  assert.match(w.box.textContent, /BEARING3 states, the newest first/);
  assert.match(w.box.textContent, /Height 0\.8 to 0\.9/);
  assert.match(w.box.textContent, /run on the simulator, kept/);
  await w.press('Height 0.75 to 0.8');
  assert.equal(w.looked.length, 1);
  assert.match(w.looked[0], /^BEARING, (today|yesterday), /);
  assert.match(w.box.textContent, /Changed since then: height 0\.8 to 0\.9/);
  assert.match(w.box.textContent, /Tools only then: T4 1\/4 drill/);
  await w.press('Go back to this one');
  assert.deepEqual(w.sent, [['/api/history', { name: 'BEARING.ngc', action: 'back', id: 2 }]]);
  assert.equal(w.looked.at(-1), null);                 // the view is the open program's again
});

test('kept with a name, unlocked, copied as a new part', async () => {
  const w = world();
  await w.history.load();
  await w.press('Height 0.75 to 0.8');
  await w.press('Keep it');
  w.box.querySelector('input').type('good one');
  w.box.querySelector('form').fire('submit');
  await settle();
  assert.deepEqual(w.sent.pop()[1], { name: 'BEARING.ngc', action: 'keep', id: 2, called: 'good one' });
  await w.press('Copy as a new part');
  w.box.querySelector('input').type('BEARING long');
  w.box.querySelector('form').fire('submit');
  await settle();
  assert.deepEqual(w.sent.splice(0), [['/api/history', { name: 'BEARING.ngc', action: 'copy', id: 2, as: 'BEARING_long' }], ['open', 'BEARING_NEW.ngc']]);
  await w.press('Cut, and good');
  await w.press('Unlock');
  assert.deepEqual(w.sent.pop()[1], { name: 'BEARING.ngc', action: 'let', id: 1 });
});

test('numbered copies are offered, and only a press and a yes puts them together', async () => {
  const w = world({ copies: [{ name: 'BEARIN_2', file: 'BEARIN_2.ngc' }, { name: 'BEARIN_3', file: 'BEARIN_3.ngc' }], gone: 2, waits: { set: { sizes: {} } } });
  await w.history.load();
  assert.match(w.box.textContent, /BEARIN_2, BEARIN_3 are copies of this part/);
  assert.match(w.box.textContent, /2 older ones were let go to make room/);
  assert.match(w.box.textContent, /set up for it and not made yet/);
  assert.equal(w.sent.length, 0);
  await w.press('Put together');
  assert.match(w.asked[0], /become earlier states of BEARING/);
  assert.deepEqual(w.sent[0][1], { name: 'BEARING.ngc', action: 'together', with: ['BEARIN_2.ngc', 'BEARIN_3.ngc'] });
});

test('who may only look sees them and changes nothing', async () => {
  const w = world({ copies: [{ name: 'BEARIN_2', file: 'BEARIN_2.ngc' }] }, { may: () => false });
  await w.history.load();
  await w.press('Height 0.75 to 0.8');
  assert.deepEqual([...w.box.querySelectorAll('button')].map((b) => b.textContent).filter((t) => /Go back|Keep it|Copy|Put together/.test(t)), []);
  await w.history.arrived();
  assert.deepEqual(w.sent, []);
});

test('what is new about a state is worked out once: the words, the time, the tools, a picture when it can be drawn', async () => {
  let shot = '';
  const states = three();
  for (const k of ['what', 'minutes', 'tools', 'seen']) delete states[0][k];
  const w = world({ states }, { picture: async () => shot });
  await w.history.arrived();
  assert.deepEqual(w.sent, [['/api/history', { action: 'facts', name: 'BEARING.ngc', id: 3, what: ['height 0.8 to 0.9'], minutes: 9, tools: [[1, '1/2 end mill']] }]]);
  await w.later.shift()();
  assert.equal(w.sent.length, 1);                      // not drawn yet: it is tried again
  shot = 'data:shot';
  await w.later.shift()();
  assert.deepEqual(w.sent[1][1], { action: 'facts', name: 'BEARING.ngc', id: 3, pic: 'data:image/jpeg;base64,yy' });
  assert.equal(w.later.length, 0);
});

/** two browsers and a service: what is set up for each program */
function shop() {
  const kept = {}, open = (file) => {
    const typed = {}, jobs = [], told = [], me = { file, busy: false, ready: true, typed, told, jobs, posts: 0, fail: false };
    const part = (name) => ({ get: () => typed[name] ?? null, put: (v) => { if (!me.ready) return false; if (v) typed[name] = v; else delete typed[name]; return true; } });
    me.w = createWaiting({ title: () => me.file, version: () => 1, may: () => true, busy: () => me.busy, told: (n) => told.push(n), aside: () => !!me.aside, later: (f) => { jobs.push(f); return jobs.length; }, never: () => {}, parts: { sizes: part('sizes'), copies: part('copies') },
      get: async (url) => ({ on: true, waits: kept[decodeURIComponent(/name=([^&]*)/.exec(url)[1])] ? { set: structuredClone(kept[decodeURIComponent(/name=([^&]*)/.exec(url)[1])]) } : null }),
      post: async (_u, b) => { me.posts += 1; if (me.fail) return { ok: false }; if (b.set) kept[b.name] = structuredClone(b.set); else delete kept[b.name]; return { ok: true }; } });
    me.run = async () => { for (const f of jobs.splice(0)) await f(); };
    return me;
  };
  return { kept, open };
}

test('what is typed is there again after a reload, after another program, and says so', async () => {
  const { kept, open } = shop(), a = open('BOX.ngc');
  await a.w.arrived();
  a.typed.sizes = { height: '0.8' };
  a.w.tell(); a.w.tell();
  assert.equal(a.jobs.length, 1);
  assert.equal(a.w.safe, false);
  await a.run();
  assert.deepEqual(kept, { 'BOX.ngc': { sizes: { height: '0.8' } } });
  assert.equal(a.w.safe, true);
  // another program: its card is empty, and nothing of the first one is lost or shown there
  a.typed.copies = { count: '6' };
  await a.w.flush();
  a.file = 'OTHER.ngc';
  delete a.typed.sizes; delete a.typed.copies;
  a.w.tell();
  await a.run();
  await a.w.arrived();
  assert.deepEqual(kept, { 'BOX.ngc': { sizes: { height: '0.8' }, copies: { count: '6' } } });
  assert.deepEqual([a.typed, a.told], [{}, []]);
  a.file = 'BOX.ngc';
  await a.w.arrived();
  assert.deepEqual([a.typed, a.told], [{ sizes: { height: '0.8' }, copies: { count: '6' } }, ['BOX.ngc']]);
  // left as it was: nothing waits any more
  delete a.typed.sizes; delete a.typed.copies;
  a.w.tell();
  await a.run();
  assert.deepEqual(kept, {});
});

test('loaded again while a new part is begun: that one stays on the page, and what waits comes when the open part is back', async () => {
  const { kept, open } = shop(), a = open('BOX.ngc');
  kept['BOX.ngc'] = { sizes: { height: '0.8' } };
  a.aside = true;
  await a.w.arrived();
  a.w.tell();
  await a.run();
  assert.deepEqual([a.typed, a.told, a.w.safe, kept['BOX.ngc']], [{}, [], true, { sizes: { height: '0.8' } }]);
  a.aside = false;
  a.w.let();
  await a.run();
  assert.deepEqual([a.typed, kept['BOX.ngc']], [{ sizes: { height: '0.8' } }, { sizes: { height: '0.8' } }]);
});

test('a field that is not on the page yet is not forgotten', async () => {
  const { kept, open } = shop(), a = open('BOX.ngc');
  kept['BOX.ngc'] = { sizes: { height: '0.8' } };
  a.ready = false;
  await a.w.arrived();
  a.typed.copies = { count: '2' };
  a.w.tell();
  await a.run();
  assert.deepEqual(kept['BOX.ngc'], { sizes: { height: '0.8' }, copies: { count: '2' } });
  a.ready = true;
  a.w.tell();
  await a.run();
  assert.deepEqual(a.typed.sizes, { height: '0.8' });
});

test('while it is made nothing is written: what was typed is in the program then', async () => {
  const { kept, open } = shop(), a = open('BOX.ngc');
  await a.w.arrived();
  a.typed.sizes = { height: '0.8' };
  a.busy = true;
  a.w.tell();
  await a.run();
  assert.deepEqual(kept, {});
});

test('the program is there anew before its fields are: what was made is not written down again', async () => {
  const { kept, open } = shop(), a = open('BOX.ngc');
  await a.w.arrived();
  a.typed.sizes = { height: '0.8' };
  a.w.tell();
  a.w.gone();
  await a.run();
  a.w.tell();
  await a.run();
  assert.deepEqual(kept, {});
});

test('a second browser follows, and keeps what is being typed in it', async () => {
  const { kept, open } = shop(), a = open('BOX.ngc'), b = open('BOX.ngc');
  await a.w.arrived(); await b.w.arrived();
  await b.w.onVersion(1);
  a.typed.sizes = { height: '0.8' };
  a.w.tell(); await a.run();
  await b.w.onVersion(2);
  assert.deepEqual(b.typed.sizes, { height: '0.8' });
  // made in the first one: it waits nowhere any more
  delete kept['BOX.ngc'];
  await b.w.onVersion(3);
  assert.deepEqual(b.typed, {});
  b.typed.copies = { count: '3' };
  kept['BOX.ngc'] = { sizes: { height: '0.9' } };
  await b.w.onVersion(4);
  assert.deepEqual(b.typed, { copies: { count: '3' } });
});

test('without a connection it is tried again', async () => {
  const { kept, open } = shop(), a = open('BOX.ngc');
  await a.w.arrived();
  a.typed.sizes = { height: '1' };
  a.fail = true;
  a.w.tell(); await a.run();
  assert.equal(a.w.safe, false);
  a.fail = false;
  a.w.tell(); await a.run();
  assert.deepEqual(kept['BOX.ngc'], { sizes: { height: '1' } });
});

test('the earlier states stand on the page of the open project, not in the library', () => {
  const html = fs.readFileSync(new URL('../../../page/page.html', import.meta.url), 'utf8'), tab = html.slice(html.indexOf('data-for="project"'), html.indexOf('data-for="programs"'));
  assert.ok(tab.includes('id="hist"'));
  assert.match(html, /next_history\.css/);
});

test('where the list of programs is what somebody came for, the states are one line until it is pressed', async () => {
  const w = world({}, { brief: (n) => n === 1 || narrow });
  let narrow = true;
  await w.history.load();
  assert.equal(w.box.textContent, 'BEARING3 earlier states');
  await w.press('3 earlier states');
  assert.match(w.box.textContent, /3 states, the newest first.*Height 0\.8 to 0\.9/);
  narrow = false;
  const one = world({ states: three().slice(0, 1), waits: { set: {} } }, { brief: (n) => n === 1 || narrow });
  await one.history.load();
  assert.equal(one.box.textContent, 'BEARINGKeep or copy itChanges are set up for it and not made yet');
});
