// The menu of assistants, "Keys and cost" (page/assistant/next_keys.js) and talking through the browser (page/assistant/next_talk.js), with stand-ins for the
// page, the service and the browser's speech recognition: node --test test_next_keys.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createPage } from '../../helpers/fake_page.mjs';

const { document } = createPage('<body><section><select id="ai-model"></select><form id="ai-form"></form></section></body>');
globalThis.document = document;
const { menuOf, costWords, dollarsOf, money, overWords, createKeys } = await import('../../../page/assistant/next_keys.js');
const { createTalk, joined, NONE } = await import('../../../page/assistant/next_talk.js');
const el = (tag, cls = '', text = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const tick = () => new Promise((done) => { setTimeout(done, 3); });
const sum = (usd) => ({ usd, in: 0, out: 0, n: 1 });
const KEY = 'sk-ant-pretend-0123456789abcdefWXYZ';
const some = (more = {}) => ({
  available: true, state: 'IDLE', provider: 'gemini', has_api_key: false, key_model: 'big',
  providers: [{ id: 'gemini', name: 'gemini-x', ok: false }, { id: 'claude', name: 'claude-x', ok: false }, { id: 'claude_key', name: 'big', ok: false }],
  keys: { claude: { set: false, ends: '', fixed: false }, gemini: { set: false, ends: '', fixed: false } },
  key_models: [{ id: 'big', words: 'The strong one' }, { id: 'small', words: 'The cheaper one' }],
  costs: { part: sum(0), today: sum(0), month: sum(0), limit: 0, prices_of: '2026-12-10' }, ...more,
});
const withKey = (more = {}) => { const a = some(more); a.keys.claude = { set: true, ends: 'WXYZ', fixed: false }; a.providers[2].ok = true; return a; };

function page(ai = some(), safe = true) {
  const p = { ai, sent: [], said: [], told: [], answer: () => ({ ok: true, message: 'fine' }) }, pick = document.getElementById('ai-model');
  for (const q of document.querySelectorAll('#ai-keys')) q.remove();
  pick.replaceChildren();
  delete pick.typed;
  pick.dataset.names = '';
  p.pick = pick;
  p.keys = createKeys({ el, pick, before: document.getElementById('ai-form'), ai: () => p.ai, send: async (b) => { p.sent.push(b); const r = p.answer(b); if (r.ai) p.ai = r.ai; return r; }, say: (t) => p.said.push(t), info: (t) => p.told.push(t), name: (id) => id.toUpperCase(), safe });
  p.box = document.getElementById('ai-keys');
  p.button = (t) => p.box.querySelectorAll('button').find((b) => t.test(b.textContent));
  p.keys.menu(p.ai, false);
  return p;
}

test('the menu: three assistants, and what has been spent in its last line', () => {
  const words = (a) => menuOf(a, (id) => id.toUpperCase()).map(([, t]) => t);
  assert.deepEqual(words(some()), ['No AI: simple commands only', 'Claude, with your own key', 'Keys and cost']);
  const all = withKey({ costs: { ...some().costs, month: sum(3.104) } });
  all.providers[0].ok = all.providers[1].ok = true;
  assert.deepEqual(words(all), ['GEMINI-X', 'CLAUDE-X', 'Claude, with your own key', 'Keys and cost: $3.10 this month']);
  assert.deepEqual(words({ providers: [] }), ['Not available']);
});
test('money in words', () => {
  assert.deepEqual([0, 0.004, 0.0999, 12].map(money), ['$0', 'under 1 cent', '$0.10', '$12.00']);
  assert.equal(costWords({ part: sum(0.12), today: sum(0.4), month: sum(3.1), limit: 20 }), 'This part $0.12. Today $0.40. This month $3.10 of $20.00.');
  assert.equal(costWords(some().costs), 'Nothing spent this month.');
  assert.match(overWords({ spent: 20.13, limit: 20 }), /has cost \$20\.13, and the limit is \$20\.00/);
  assert.deepEqual(['', '20', '$ 7,50', ' 3. ', '-1', 'x'].map(dollarsOf), [null, 20, 7.5, NaN, NaN, NaN]);
});
test('chosen without a key: the field opens instead, and once the key is in, Claude is chosen', async () => {
  const p = page();
  p.pick.choose('claude_key');
  await tick();
  assert.deepEqual(p.sent, []);
  assert.equal(p.pick.value, 'gemini');
  const field = p.box.querySelector('input[type=password]');
  assert.equal(document.activeElement, field);
  field.value = ` ${KEY} `;
  p.answer = (b) => ({ ok: true, message: 'The Claude key is set', ai: withKey({ provider: b.action === 'provider' ? 'claude_key' : 'gemini' }) });
  field.parentNode.fire('submit');
  await tick();
  assert.deepEqual(p.sent, [{ action: 'key', which: 'claude', key: KEY }, { action: 'provider', provider: 'claude_key' }]);
  assert.equal(field.value, '');
  assert.ok(!document.outerHTML.includes('0123456789abcdef'));
  assert.match(p.box.textContent, /A key is set, ends in \.\.\.WXYZ/);
  p.keys.menu(p.ai, false);
  assert.equal(p.pick.value, 'claude_key');
});
test('opened from the last line, a key does not change who makes the parts', async () => {
  const p = page();
  p.pick.choose('keys');
  await tick();
  p.answer = () => ({ ok: true, message: 'x', ai: withKey() });
  p.box.querySelector('input[type=password]').value = KEY;
  p.button(/^Keep it/).click();
  await tick();
  assert.deepEqual(p.sent.map((b) => b.action), ['key']);
});
test('try it, take it out, the model and the limit', async () => {
  const p = page(withKey());
  p.keys.open();
  p.answer = () => ({ ok: false, message: 'The key is not accepted' });
  p.button(/^Try it/).click();
  assert.equal(p.button(/^Trying it/).disabled, true);
  await tick();
  assert.equal(p.box.querySelector('.key-bad').textContent, 'The key is not accepted');
  p.answer = () => ({ ok: true, message: 'fine' });
  p.box.querySelector('select').choose('small');
  await tick();
  const n = p.box.querySelector('input[inputMode]') || p.box.querySelectorAll('input').find((i) => i.getAttribute('aria-label') === 'Dollars a month');
  n.type('abc');
  n.parentNode.fire('submit');
  assert.match(p.said.at(-1), /number of dollars/);
  n.type('20');
  n.parentNode.fire('submit');
  await tick();
  p.button(/^Take it out/).click();
  await tick();
  assert.deepEqual(p.sent, [{ action: 'key_try', which: 'claude' }, { action: 'key_model', model: 'small' }, { action: 'key_limit', dollars: 20 }, { action: 'key', which: 'claude', key: '' }]);
  p.button(/^Close/).click();
  assert.equal(p.box.hidden, true);
});
test('what is typed is not drawn over, a key from the start can not be changed, and a page without HTTPS says so', () => {
  const p = page(some(), false);
  p.keys.open(true);
  assert.match(p.box.textContent, /could read the key/);
  const field = p.box.querySelector('input[type=password]');
  field.value = 'half a k';
  p.ai = some({ costs: { ...some().costs, today: sum(1), month: sum(1) } });
  p.keys.menu(p.ai, false);
  assert.equal(p.box.querySelector('input[type=password]'), field);
  const q = page(withKey());
  q.ai.keys.claude.fixed = true;
  q.keys.open();
  assert.equal(q.button(/^Take it out/), undefined);
  assert.match(q.box.textContent, /set where the console is started/);
  assert.doesNotMatch(page(some()).box.textContent, /HTTPS/);
});

// ---- talking
function browser({ has = true, local = false, kept = null, yes = true, lost = false } = {}) {
  const b = { said: [], asked: 0, drawn: 0, store: new Map(kept ? [['talk-through-the-browser', kept]] : []), made: null };
  class Speech {
    constructor() { b.made = this; }
    start() { this.going = true; }
    stop() { this.going = false; this.onend(); }
    abort() { this.going = false; this.onend(); }
    hears(...words) { this.onresult({ results: words.map((t) => [{ transcript: t }]) }); }
  }
  if (local) Speech.available = async () => 'available';
  const win = { navigator: { language: 'en-US' }, Event: class { constructor(type) { this.type = type; } }, localStorage: { getItem: (k) => { if (lost) throw new Error('private'); return b.store.get(k) ?? null; }, setItem: (k, v) => { if (lost) throw new Error('private'); b.store.set(k, v); } }, ...(has ? { webkitSpeechRecognition: Speech } : {}) };
  b.box = el('textarea');
  document.body.append(b.box);
  b.talk = createTalk({ win, box: b.box, say: (t) => b.said.push(t), ask: async (m) => { b.asked += 1; b.question = m; return yes; }, redraw: () => { b.drawn += 1; }, safe: false });
  return b;
}
test('Talk goes through the browser only where no Gemini key hears it', () => {
  const b = browser();
  assert.equal(b.talk.takes({ has_api_key: true }), false);
  assert.equal(b.talk.takes({ has_api_key: false }), true);
});
test('it says where the sound goes before the first time, and only then', async () => {
  const b = browser();
  await b.talk.press();
  assert.equal(b.asked, 1);
  assert.match(b.question, /send the sound to their maker/);
  assert.equal(b.talk.on, true);
  b.box.value = '';
  b.made.hears('a plate', 'four by three');
  assert.equal(b.box.value, 'a plate four by three');
  b.talk.press();
  assert.equal(b.talk.on, false);
  await b.talk.press();
  assert.equal(b.asked, 1);
  b.made.hears('half an inch thick');
  assert.equal(b.box.value, 'a plate four by three half an inch thick');
  assert.equal(joined('', ' x '), 'x');
});
test('no: nothing listens. On the computer itself: nothing to ask', async () => {
  const no = browser({ yes: false });
  await no.talk.press();
  assert.deepEqual([no.made, no.talk.on, no.store.size], [null, false, 0]);
  const b = browser({ local: true });
  await b.talk.press();
  assert.deepEqual([b.asked, b.made.processLocally], [0, true]);
  const p = browser({ lost: true });
  await p.talk.press();
  assert.equal(p.talk.on, true);
});
test('what goes wrong is said, and what comes after it was sent is dropped', async () => {
  const none = browser({ has: false });
  await none.talk.press();
  assert.deepEqual(none.said, [NONE]);
  const b = browser({ kept: 'yes' });
  await b.talk.press();
  b.made.onerror({ error: 'not-allowed' });
  b.made.onend();
  assert.equal(b.said.length, 1);
  assert.match(b.said[0], /microphone\. Over the network it takes HTTPS/);
  await b.talk.press();
  const r = b.made;
  r.hears('one');
  b.talk.end();
  b.box.value = '';
  r.hears('one two');
  assert.deepEqual([b.box.value, b.talk.on], ['', false]);
  await b.talk.press();
  b.made.onend();
  assert.equal(b.said.at(-1), 'Nothing was heard');
});
