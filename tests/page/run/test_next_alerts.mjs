// "Call me" on a page (page/run/next_alerts.js): when it makes a sound, what it shows and for how long, what a browser allows, and the settings.
import test from 'node:test';
import assert from 'node:assert/strict';
import { notesOf, iconOf, pageWords, newsOf, createAlerts } from '../../../page/run/next_alerts.js';
import { createPage } from '../../helpers/fake_page.mjs';

const TOOL = { n: 50, kind: 'tool', text: 'Put in T5, 3/8 end mill', at: 1.8e9 }, DONE = { n: 51, kind: 'done', text: 'PLATE is done, 24 minutes', at: 1.8e9 };

test('is it news', () => {
  const mine = { heard: 49, seen: 49, quiet: false, first: false };
  assert.deepEqual(newsOf(TOOL, mine), { show: true, ring: true, heard: 50, seen: 49 });
  assert.deepEqual(newsOf(TOOL, { ...mine, heard: 50 }), { show: true, ring: false, heard: 50, seen: 49 }, 'once');
  assert.deepEqual(newsOf(TOOL, { ...mine, heard: 50, seen: 50 }), { show: false, ring: false, heard: 50, seen: 50 });
  assert.deepEqual(newsOf(TOOL, { ...mine, first: true }), { show: true, ring: false, heard: 50, seen: 49 }, 'who opens the page sees it');
  assert.deepEqual(newsOf(null, mine), { show: false, ring: false, heard: 49, seen: 49 });
  assert.equal(newsOf(TOOL, { ...mine, heard: 9e9, seen: 9e9 }).ring, true, 'the clock of the machine\'s computer went back');
  const stop = { n: 60, kind: 'estop', text: 'Somebody pressed E-stop' };
  assert.deepEqual(newsOf(stop, { ...mine, quiet: true }), { show: false, ring: false, heard: 60, seen: 60 }, 'pressed on this very page');
  assert.equal(newsOf(stop, mine).ring, true);
  assert.equal(newsOf(TOOL, { ...mine, quiet: true }).ring, true);
});

test('each kind has its own sound, and none goes on for long', () => {
  const kinds = ['tool', 'done', 'fault', 'soon'], all = kinds.map((k) => JSON.stringify(notesOf(k)));
  assert.equal(new Set(all).size, 4);
  assert.deepEqual(notesOf('clamps'), notesOf('tool'));
  for (const k of [...kinds, 'estop', 'stop']) { const end = Math.max(...notesOf(k).map((q) => q.at + q.long)); assert.ok(end > 0.2 && end < 4, `${k} ${end}`); }
  assert.match(decodeURIComponent(iconOf('fault')), /dc3d43/);
  assert.notEqual(iconOf('tool'), iconOf(''));
});

test('what the browser does not allow is said', () => {
  const all = { touched: true, secure: true, notify: 'granted', wake: true };
  assert.deepEqual(pageWords(true, all), { says: 'sound on this page', notes: [] });
  assert.equal(pageWords(true, { ...all, touched: false }).says, 'tap once for sound');
  assert.match(pageWords(true, { ...all, touched: false }).notes[0], /Tap anywhere/);
  assert.match(pageWords(true, { ...all, secure: false, notify: 'none', wake: false }).notes.join(), /plain http address/);
  assert.match(pageWords(true, { ...all, notify: 'denied' }).notes.join(), /switched off/);
  assert.match(pageWords(true, { ...all, notify: 'never' }).notes.join(), /no notifications from a page/);
  assert.match(pageWords(true, { ...all, wake: false }).notes.join(), /can't keep the screen on/);
  assert.equal(pageWords(false, all).says, 'quiet on this page');
});

/** a page with as much of a browser as this asks for; o: {secure, notify, run, kept} */
function page(o = {}) {
  const { document } = createPage('<html><head><title>ConvoMill</title></head><body><button id="b-estop"></button><div id="call-bar" hidden></div><details id="call-me"></details></body></html>');
  const heard = new Map(), did = { notes: 0, posts: [], shown: [], locks: 0, freed: 0, asked: 0, said: [] }, kept = new Map(Object.entries(o.kept || {}));
  let clock = 1000, answer = { soon: 0, set: false, can: '' };
  class Sound { constructor() { this.state = 'suspended'; this.currentTime = 0; this.destination = {}; did.made = (did.made || 0) + 1; }
    resume() { if (did.tapped || o.free) this.state = 'running'; return Promise.resolve(); }
    createGain() { return { gain: { setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {} }; }
    createOscillator() { return { frequency: {}, connect() {}, stop() {}, start: () => { did.notes += 1; } }; } }
  function Note(text) { if (o.phone) throw new TypeError('Illegal constructor'); this.text = text; did.shown.push(text); this.close = () => { did.closed = (did.closed || 0) + 1; }; did.note = this; }
  Note.permission = o.notify || 'default';
  Note.requestPermission = async () => { did.asked += 1; Note.permission = 'granted'; };
  const win = { performance: { now: () => clock }, AudioContext: o.noSound ? undefined : Sound, isSecureContext: !!o.secure, Notification: o.secure ? Note : undefined, focus() {}, addEventListener: (n, f) => heard.set(n, f),
    navigator: o.secure ? { wakeLock: { request: async () => { did.locks += 1; return { addEventListener() {}, release: async () => { did.freed += 1; } }; } } } : {} };
  let hidden = false;
  Object.defineProperty(document, 'hidden', { get: () => hidden });
  document.title = 'ConvoMill';
  document.hasFocus = () => !hidden;
  if (!document.head) document.head = document.querySelector('head');
  const el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; };
  const bar = document.getElementById('call-bar'), box = document.getElementById('call-me'), who = { may: o.look ? 'look' : 'run' };
  const q = createAlerts(bar, box, { el, win, doc: document, may: () => who.may, say: (t) => did.said.push(t), info: (t) => did.said.push(t), get: async () => (did.gets = (did.gets || 0) + 1, answer),
    keep: { get: (k, d) => kept.get(k) ?? d, set: (k, v) => kept.set(k, String(v)) },
    post: async (_u, body) => { did.posts.push(body); if (o.reply) { const r = o.reply(body); if (r.alerts) answer = r.alerts; return r; } return { ok: true, message: '' }; } });
  const state = (call, live = true, backend = 'linuxcnc') => q.onState({ call, backend }, live);
  return { q, did, bar, box, kept, document, who, state, set: (a) => { answer = a; }, tap() { did.tapped = true; heard.get('pointerdown')({}); }, later: (ms) => { clock += ms; }, hide(v) { hidden = v; document.fire('visibilitychange'); }, wait: () => new Promise((ok) => { setTimeout(ok, 5); }),
    open: async () => { box.open = true; box.ontoggle(); await new Promise((ok) => { setTimeout(ok, 5); }); }, press: (t) => { const b = box.querySelectorAll('button').find((x) => t.test(x.textContent)); assert.ok(b, `no button ${t} in ${box.textContent}`); assert.ok(!b.disabled, `${t} can't be pressed`); b.click(); } };
}

test('a call: a sound once, a line until it is seen, the title and the icon', async () => {
  const p = page();
  await p.wait();
  p.tap();
  p.state(null);
  assert.equal(p.bar.hidden, true);
  assert.equal(p.document.querySelectorAll('link').length, 0, 'a tab that never called keeps its icon');
  p.state(TOOL);
  const n = p.did.notes;
  assert.equal(n, notesOf('tool').length);
  assert.equal(p.bar.hidden, false);
  assert.match(p.bar.textContent, /^Put in T5, 3\/8 end mill/);
  assert.equal(p.bar.className, 'tool');
  assert.equal(p.document.title, '(!) Put in T5, 3/8 end mill');
  assert.equal(p.document.querySelector('link').getAttribute('href'), iconOf('tool'));
  for (let i = 0; i < 100; i++) p.state({ ...TOOL });
  assert.equal(p.did.notes, n, 'the state comes thirty times a second, the sound once');
  p.bar.querySelector('button').click();
  assert.deepEqual(p.did.posts, [{ action: 'seen', n: 50 }]);
  assert.deepEqual([p.bar.hidden, p.document.title, p.document.querySelector('link').getAttribute('href')], [true, 'ConvoMill', iconOf('')]);
  p.state(TOOL);
  assert.equal(p.bar.hidden, true, 'until the service has heard of it');
  p.state(null);
  p.state(DONE, false);
  assert.equal(p.did.notes, n + notesOf('done').length);
  p.state(null, false);
  assert.equal(p.bar.hidden, true, 'seen on another page');
});

test('a page that is loaded again knows what it has called', async () => {
  const a = page();
  a.tap();
  a.state(null);
  a.state(TOOL);
  const b = page({ kept: Object.fromEntries(a.kept) });
  b.tap();
  b.state(TOOL);
  assert.equal(b.did.notes, 0);
  assert.equal(b.bar.hidden, false, 'nobody has seen it yet');
  // the link was lost for a while: what came meanwhile is called
  b.state(DONE);
  assert.ok(b.did.notes > 0);
});

test('two pages: seen on one, and who only looks tells nobody', () => {
  const p = page({ look: true });
  p.tap();
  p.state(null);
  p.state(TOOL);
  p.bar.querySelector('button').click();
  assert.equal(p.bar.hidden, true);
  assert.deepEqual(p.did.posts, [], 'for this page only');
});

test('before the first tap there is no sound, and the page says so during a run', async () => {
  const p = page();
  p.state(null, false);
  assert.equal(p.bar.hidden, true, 'nothing runs');
  p.state(null);
  assert.equal(p.bar.hidden, false);
  assert.match(p.bar.textContent, /Tap once, so that this page can call you/);
  assert.equal(p.document.title, 'ConvoMill');
  p.state(TOOL);
  assert.equal(p.did.notes, 0);
  assert.match(p.bar.textContent, /Put in T5/, 'the call itself comes first');
  p.tap();
  await p.wait();
  p.state(null);
  assert.equal(p.bar.hidden, true);
  p.state(DONE);
  assert.ok(p.did.notes > 0);
  assert.equal(page({ noSound: true }).bar.hidden, true);
});

test('a kiosk that may make sounds at once is not asked to tap', async () => {
  const p = page({ free: true });
  p.state(null);
  await p.wait();
  p.state(null);
  assert.equal(p.bar.hidden, true);
  p.state(TOOL);
  assert.ok(p.did.notes > 0);
});

test('quiet on this page, and quiet by itself where the machine is only a pretend one', async () => {
  const p = page();
  p.tap();
  p.state(null, true, 'mock');
  p.state(TOOL, true, 'mock');
  assert.equal(p.did.notes, 0);
  assert.equal(p.bar.hidden, false, 'it is shown all the same');
  await p.open();
  assert.match(p.box.textContent, /There is no machine here/);
  p.press(/^Sound$/);
  p.state(DONE, true, 'mock');
  assert.ok(p.did.notes > 0);
  p.press(/^Quiet$/);
  const n = p.did.notes;
  p.state({ ...TOOL, n: 70 }, true, 'mock');
  assert.equal(p.did.notes, n);
  assert.equal(p.kept.get('call.sound'), '0');
});

test('E-stop pressed on this page is no news to it', () => {
  const p = page(), stop = { n: 60, kind: 'estop', text: 'Somebody pressed E-stop on a page while PLATE was running' };
  p.tap();
  p.state(null);
  p.document.getElementById('b-estop').click();
  p.later(800);
  p.state(stop, false);
  assert.deepEqual([p.did.notes, p.bar.hidden], [0, true]);
  p.later(60000);
  p.state({ ...stop, n: 61 }, false);
  assert.ok(p.did.notes > 0);
});

test('a notification only where it may, only when nobody looks, and gone with the call', async () => {
  const p = page({ secure: true, notify: 'granted' });
  p.tap();
  p.state(null);
  p.state(TOOL);
  assert.deepEqual(p.did.shown, [], 'the page is in front');
  p.hide(true);
  p.state(DONE);
  assert.deepEqual(p.did.shown, [DONE.text]);
  p.did.note.onclick();
  assert.equal(p.did.closed, 1);
  assert.equal(p.bar.hidden, true);
  const phone = page({ secure: true, notify: 'granted', phone: true });
  phone.state(null);
  phone.hide(true);
  phone.state(TOOL);
  assert.equal(phone.bar.hidden, false, 'a browser without them goes on');
  const ask = page({ secure: true, notify: 'default', phone: true });
  ask.tap();
  ask.state(null, false);
  await ask.open();
  ask.press(/Notifications too/);
  await ask.wait();
  assert.equal(ask.did.asked, 1);
  assert.match(ask.box.textContent, /shows no notifications from a page/);
  const plain = page();
  plain.state(null);
  plain.hide(true);
  plain.state(TOOL);
  assert.deepEqual(plain.did.shown, []);
  assert.equal(plain.did.asked, 0, 'nothing is asked for by itself');
});

test('the screen stays on during a run', async () => {
  const p = page({ secure: true });
  p.state(null, false);
  assert.equal(p.did.locks, 0);
  p.later(10000);
  p.state(null);
  await p.wait();
  for (let i = 0; i < 20; i++) { p.later(1000); p.state(null); }
  await p.wait();
  assert.equal(p.did.locks, 1);
  p.state(null, false);
  assert.equal(p.did.freed, 1);
  const q = page();
  q.state(null);
  await q.wait();
  assert.equal(q.did.locks, 0);
});

test('the address: typed, kept, tried, and never shown again', async () => {
  const set = { soon: 0, set: true, can: '', host: 'ntfy.example', way: 'text', last: null };
  const p = page({ reply: (b) => (b.action === 'address' ? { ok: true, message: b.url ? '' : 'No address is called any more', alerts: b.url ? { ...set, way: b.way } : { soon: 0, set: false, can: '' } } : b.action === 'try' ? { ok: false, message: 'It did not get there: nothing answers there', alerts: { ...set, last: { ok: false, why: 'nothing answers there', at: 1.8e9 } } } : { ok: true, message: '', alerts: { ...set, soon: b.minutes } }) });
  p.state(null, false);
  await p.wait();
  assert.equal(p.box.querySelector('summary').textContent, 'Call me: tap once for sound');
  await p.open();
  assert.match(p.box.textContent, /Without an address nothing is sent/);
  p.box.querySelector('form input').type(' https://ntfy.example/my-secret-topic ');
  p.box.querySelector('form select').choose('json');
  p.state(null, false);
  assert.equal(p.box.querySelector('form input').value, ' https://ntfy.example/my-secret-topic ', 'what is typed stays');
  p.box.querySelector('form').fire('submit');
  await p.wait();
  assert.deepEqual(p.did.posts, [{ action: 'address', url: 'https://ntfy.example/my-secret-topic', way: 'json' }]);
  assert.match(p.box.textContent, /It calls ntfy\.example, as JSON/);
  assert.ok(!p.document.body.innerHTML.includes('secret'));
  assert.match(p.box.querySelector('summary').textContent, /, and ntfy\.example$/);
  p.press(/Try it/);
  await p.wait();
  assert.match(p.box.textContent, /did not get there: nothing answers there/);
  p.box.querySelectorAll('select').find((s) => /minutes before/.test(s.textContent)).choose('5');
  await p.wait();
  assert.deepEqual(p.did.posts.at(-1), { action: 'soon', minutes: 5 });
  p.press(/Take it away/);
  await p.wait();
  assert.deepEqual(p.did.posts.at(-1), { action: 'address', url: '' });
  assert.match(p.box.textContent, /Without an address nothing is sent/);
});

test('who only looks sees that there is one, and no more', async () => {
  const p = page({ look: true });
  p.set({ soon: 2, set: true, can: '' });
  p.state(null, false);
  await p.open();
  assert.match(p.box.textContent, /It also calls an address of the shop/);
  assert.equal(p.box.querySelectorAll('form, select').length, 0);
  p.who.may = 'run';                                  // logged in: what it may know now is asked for
  const n = p.did.gets;
  p.set({ soon: 2, set: true, can: '', host: 'ntfy.example', way: 'text', last: { ok: true, why: '', at: 1.8e9 } });
  p.state(null, false);
  await p.wait();
  assert.equal(p.did.gets, n + 1);
  assert.match(p.box.textContent, /It calls ntfy\.example, in plain text\. The last one got there at/);
});

test('the online copy says that it takes a machine', async () => {
  const p = page();
  p.set({ soon: 0, set: false, can: 'This copy runs in your browser and has no machine. An address can be called by the console at a machine only' });
  p.state(null, false, 'mock');
  await p.open();
  assert.match(p.box.textContent, /has no machine/);
  assert.equal(p.box.querySelector('form'), null);
});
