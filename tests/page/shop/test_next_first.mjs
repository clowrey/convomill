// "Set up this shop" (page/shop/next_first.js) and the drawing of the vise (page/shop/vise_picture.js): what is known is not asked, each step keeps its answer where it belongs, a skipped one says what is assumed.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as module from 'node:module';
import { createPage } from '../../helpers/fake_page.mjs';

const S = new URL('../../../', import.meta.url).href;
const { createFirst, partsOf, fillOf, isNew, machineSays, BEGINNINGS } = await import('../../../page/shop/next_first.js'), { visePicture, viseWithPicture } = await import('../../../page/shop/vise_picture.js');
const [knee, centre] = BEGINNINGS, rest = () => new Promise((r) => { setTimeout(r, 5); });
const TOOLS = (more = {}) => ({ units: 'inch', tools: [{ tool: 1 }, { tool: 2 }, { tool: 3 }], out: [2], said: [], spindle: null, max_rpm: 0, machine: { change: 2 }, places: { count: 0 }, ...more });

/** the page over a service that keeps what it is told, as /api/tools does */
function page({ tools = TOOLS(), real = true, probe = null, setter = null } = {}) {
  const { document: doc } = createPage('<div id="b"></div><div id="o" hidden></div>'), el = (tag, cls = '', text = '') => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text !== '') e.textContent = text; return e; };
  const q = { tools, shop: { price: {} }, unit: 'inch', did: [], went: [], box: doc.getElementById('b'), offer: doc.getElementById('o') };
  const said = (k, v, f) => { q.did.push([k, v]); q.tools = { ...q.tools, said: [...new Set([...q.tools.said, ...(k === 'places' ? [] : [k])])] }; f(q.tools); };
  const machine = (k) => async (v) => said(k, v, (t) => { t.machine = { ...t.machine, [k]: v }; });
  q.first = createFirst(q.box, q.offer, { el, tools: () => q.tools, shop: () => q.shop, unit: () => q.unit, setUnit: (u) => { q.unit = u; }, state: () => ({ probe, setter }), real: () => real, travel: async () => [30, 16, 5], may: () => true, say: (t) => q.went.push(t), info: (t) => q.went.push(t),
    vise: { el, mm: () => false, vise: () => q.tools.machine.vise || null, save: async (v) => { said('vise', v, (t) => { t.machine = { ...t.machine, vise: v }; }); return ''; } },
    set: { change: machine('change'), force: machine('force'), against: machine('against'), coolant: machine('coolant'), places: async (n) => said('places', n, (t) => { t.places = { count: n }; }), spindle: async (v) => said('spindle', v, (t) => { t.spindle = v; }) },
    keep: async (s) => { q.shop = { ...q.shop, first: { ...(q.shop.first || { have: [] }), ...s } }; }, setup: async (b) => { q.did.push(['setup', b]); return { ok: b.tool !== 7, message: 'T7 is something else in the tool table. Take a free number' }; },
    openTools: (w) => q.went.push(`tools ${w}`), shelf: { words: () => 'nothing on it yet', show: () => q.went.push('shelf') }, close: () => q.went.push('close'), show: () => q.went.push('show') });
  q.button = (t) => q.box.querySelectorAll('button').find((b) => (t instanceof RegExp ? t.test(b.textContent) : b.textContent === t));
  q.press = async (t) => { const b = q.button(t); assert.ok(b, `${t} in: ${q.box.textContent}`); b.click(); await rest(); };
  q.type = (label, v) => { const e = q.box.querySelectorAll('input').find((x) => x.getAttribute('aria-label') === label); assert.ok(e, label); e.value = v; e.oninput(); };
  q.asks = () => (q.box.querySelector('h3') || { textContent: '' }).textContent;
  return q;
}

test('the first time is when nobody has said anything', () => {
  assert.ok(isNew(TOOLS(), { price: {} }));
  for (const [t, s] of [[null, {}], [TOOLS(), null], [{ ...TOOLS(), said: undefined }, {}], [TOOLS({ said: ['vise'] }), {}], [TOOLS({ places: { count: 21 } }), {}], [TOOLS({ levels: {} }), {}], [TOOLS(), { first: { done: true } }]]) assert.equal(isNew(t, s), false);
});
test('a ready beginning fills in only what nobody has said', () => {
  assert.deepEqual(fillOf(centre, TOOLS()).map(([k, v]) => [k, v.hp || v]), [['change', 0.15], ['places', 21], ['spindle', 10], ['force', 1], ['coolant', 'flood']]);
  assert.deepEqual(fillOf(knee, TOOLS({ said: ['change', 'force', 'coolant'], spindle: { hp: 5 } })), []);
  assert.deepEqual(fillOf(knee, TOOLS({ places: { count: 8 }, max_rpm: 4200 })).map(([k]) => k), ['spindle', 'force', 'coolant']);
  assert.equal(fillOf(knee, TOOLS({ max_rpm: 4200 }))[1][1].top, 0);          // LinuxCNC's top speed stays the one that counts
});

test('all of it, one step after the other: each answer goes where it is kept', async () => {
  const q = page({ probe: { can: true, tool: 0 }, setter: { can: true, kind: '' } });
  q.first.open();
  await rest();
  assert.match(q.box.textContent, /Known from LinuxCNC: it travels 30 × 16 × 5 in\./);
  await q.press('Neither: ask me');
  assert.equal(q.asks(), 'How do tools get into the spindle?');
  assert.match(q.box.textContent, /^1 of 7.*Skipped, programs count with this: by hand, 2 minutes each/);
  await q.press('A changer does it');
  q.type('How many tools the changer holds', 'many');
  await q.press('Next');
  assert.match(q.box.querySelector('.verdict').textContent, /such as 21/);
  assert.deepEqual(q.did, []);
  q.type('How many tools the changer holds', '16');
  q.type('Seconds a tool change takes', '6');
  await q.press('Next');
  assert.deepEqual(q.did.splice(0), [['change', 0.1], ['places', 16]]);
  assert.equal(q.asks(), 'How strong is the spindle, and how fast does it turn?');
  q.type('Horsepower of the motor', '7,5');
  q.type('Top speed', '6000');
  await q.press('Next');
  assert.deepEqual(q.did.splice(0), [['spindle', { hp: 7.5, full: 1500, low: 0, top: 6000 }]]);
  await q.press(/^Light or worn/);
  await q.press('Have play');
  await q.press('Next');
  assert.deepEqual(q.did.splice(0), [['force', 0.6], ['against', true]]);
  assert.equal(q.asks(), 'What is the vise like?');
  assert.ok(q.box.querySelector('.vise-picture'));
  await q.press('Skip');
  assert.match(q.box.textContent, /2 of 3 tools/);
  await q.press('Common sets');
  assert.deepEqual(q.went.splice(0), ['tools sets']);
  q.first.open(false);                                                    // back from Tools: where it was
  await q.press('These are the ones we have');
  await q.press('Millimetres');
  await q.press('Mist or air');
  await q.press('Next');
  assert.deepEqual([q.unit, q.did.splice(0)], ['mm', [['coolant', 'mist']]]);
  await q.press('We have one');
  await q.press('Loose plate');
  q.type('The probe\'s tool number', '7');
  q.type('How wide the probe\'s tip is', '0.236');
  await q.press('Keep it');
  assert.match(q.box.querySelector('.verdict').textContent, /T7 is something else/);
  q.type('The probe\'s tool number', '99');
  q.type('How wide its top is', '3/4');
  q.type('How thick the plate is', '1/2');
  await q.press('Keep it');
  assert.deepEqual(q.did.splice(0).map(([, b]) => b).slice(1), [{ action: 'probe', do: 'settings', tool: 99, tip: 0.236 }, { action: 'setter', do: 'settings', kind: 'plate', d: 0.75, thick: 0.5 }]);
  // the end: all of it, and what was skipped as assumed
  const rows = q.box.querySelectorAll('.first-row').map((b) => b.textContent);
  assert.deepEqual([rows.length, rows[0], rows[2]], [8, 'Tool changesA changer with 16 places, 6 seconds a change', 'How sound it isLight or worn: it cuts gently, and its screws have play']);
  assert.match(rows[3], /^ViseAssumed: An ordinary 6 in one/);
  assert.deepEqual(q.shop.first, { have: ['tools', 'work', 'touch'], done: true });
});

test('a ready beginning, and only what is left is asked', async () => {
  const q = page();
  q.first.open();
  await q.press(/^A machining centre/);
  assert.deepEqual(q.did.map(([k]) => k), ['change', 'places', 'spindle', 'force', 'coolant']);
  assert.match(q.box.textContent, /^1 of 2What is the vise like/);
  const form = q.box.querySelector('form');
  form.fields.open.value = '8';
  form.onsubmit({ preventDefault() {} });
  await rest();
  assert.equal(q.tools.machine.vise.open, 8);
  assert.match(q.asks(), /^Which tools/);
  await q.press('Skip');
  // later, from the menu: the page with all of it, a line opens its setting and nothing else
  q.first.open();
  await q.press(/^Vise/);
  assert.match(q.box.textContent, /^One setting/);
  await q.press('Leave it as it is');
  await q.press(/^Shelf/);
  await q.press('Done');
  assert.deepEqual(q.went, ['shelf', 'close']);
});
test('Not now: it does not come again, and it is said where it is', async () => {
  const q = page();
  q.first.open();
  await q.press('Not now');
  assert.deepEqual([q.shop.first.done, q.went, q.first.isNew], [true, ['It is in the menu: Set up this shop', 'close'], false]);
});
test('a copy without a machine offers it in one line', () => {
  const q = page({ real: false }), m = page();
  m.first.offer();
  assert.ok(m.offer.hidden);
  q.first.offer();
  assert.ok(!q.offer.hidden);
  q.offer.querySelector('button').click();
  assert.deepEqual(q.went, ['show']);
  q.shop = { first: { done: true } };
  q.first.offer();
  assert.ok(q.offer.hidden);
  assert.ok(!partsOf({ tools: q.tools, unit: 'mm', probe: { can: false }, setter: { can: false } }).some((x) => x.id === 'touch'));
  assert.equal(machineSays(TOOLS({ units: 'mm', machine: { rapid: 100 }, max_rpm: 4000 }), [10, 5, 4]), 'Known from LinuxCNC: it travels 254 × 127 × 102 mm, moves up to 2540 mm a minute, turns 4000 rpm at most.');
});

test('the vise is drawn as the form says it, while it is typed', () => {
  const { document: doc } = createPage('<div></div>'), el = (tag, cls = '', text = '') => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  const a = visePicture({ stop: 'left', fixed: 'back', open: 6, high: 1.75 }, false), b = visePicture({ stop: 'right', fixed: 'front', open: 6, high: 1.75 }, true);
  assert.match(a, />6 in<.*>1 3\/4 in</);
  assert.match(b, />152\.4 mm<.*>44\.45 mm</);
  const y = (svg, cls) => Number(new RegExp(`class="${cls}" x="[\\d.]+" y="(\\d+)"`).exec(svg)[1]), x = (svg, cls) => Number(new RegExp(`class="${cls}" x="(\\d+)"`).exec(svg)[1]);
  assert.ok(y(a, 'still') < y(a, 'moves') && y(b, 'still') > y(b, 'moves') && x(a, 'stop') < x(b, 'stop'));
  assert.ok(!/NaN|undefined/.test(a + b + visePicture({}, false) + visePicture({ parallels: [1.25, 1.5], high: 1.75 }, false)));
  const form = viseWithPicture({ el, mm: () => false, vise: () => null, save: async () => '' });
  form.fields.open.value = '8 1/2';
  form.fire('input');
  assert.match(form.querySelector('.vise-picture').innerHTML, />8 1\/2 in</);
});
