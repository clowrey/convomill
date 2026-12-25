// The list of a part's sides on its card (page/part/next_sides.js), with stand-ins for the page, the service and what makes a
// program: what it shows, and "Make all of them" from the first click to the first program again.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as module from 'node:module';

const S = new URL('../../../', import.meta.url).href, can = typeof module.registerHooks === 'function';
// the page's files name each other from the server's root
const { part } = JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_sides.json', import.meta.url), 'utf8')).under_and_front;

class El {
  constructor(tag, text = '') { Object.assign(this, { tag, own: text, kids: [], hidden: false }); }
  append(...k) { this.kids.push(...k); }
  replaceChildren(...k) { this.kids = k; }
  says() { return [this.own, ...this.kids.map((k) => k.says())].filter(Boolean).join('|'); }
  button(text) { return this.kids.flatMap((k) => [k, ...k.kids.flatMap((q) => [q, ...q.kids])]).find((k) => k.tag === 'button' && k.own === text); }
}
const TOP = 'part = x\nsetup("top", origin="corner")\n';

test('the sides of a part: shown, and made one after the other', { skip: !can && 'needs a newer node' }, async () => {
  const { createSides } = await import(`${S}page/part/next_sides.js`);
  const files = new Map([['PLATE', { name: 'PLATE', file: 'PLATE.dp', face: '', script: TOP }]]), asked = [], said = [];
  let loaded = 'PLATE', fail = '', at = 0;
  const others = () => [...files.values()].filter((f) => f.face), segments = [{ type: 'feed', tool: 1, start: [0, 0, 0], end: [1, 0, -0.2] }];
  globalThis.fetch = async (url) => ({ json: async () => (/sides$/.test(url) ? { title: `${loaded}.dp`, name: 'PLATE', file: 'PLATE.dp', script: TOP, there: others() }
    : { ok: true, workpiece: { min: [0, 0, -1], max: [3, 2, 0] }, tool_table: { 1: 0.25 }, tool_profiles: {}, result: { segments } }) });
  const program = () => ({ title: `${loaded}.dp`, origin: files.get(loaded).face ? { other_side: true, based: 'PLATE', face: files.get(loaded).face } : {} });
  const thePart = { get title() { return `${loaded}.dp`; }, get script() { return files.get(loaded).script; }, get made() { return part; }, ownSetup: 'top', ensure: async () => true };
  const sizes = { busy: false, dirty: false, async beside(how) {
    asked.push([how.side, how.partial, (how.script.match(/^setup/gm) || []).length]);
    if (how.side === '-Y') { const b = await sides.before('-Y'); asked.at(-1).push(b.names.join(' '), b.maps.map((m) => m.setup).join(' ')); }
    if (fail) return '';
    const name = { '-Z': 'PLATE_B', '-Y': 'PLATE_F' }[how.side], setup = { '-Z': 'back', '-Y': 'front' }[how.side];
    files.set(name, { name, file: `${name}.dp`, face: how.side, setup, stale: false, at: (at += 1), script: `${how.script}setup("${setup}", "${how.side}", origin="corner")\n` });
    loaded = name;
    return 'made';
  } };
  const box = new El('div'), sides = createSides(box, { el: (tag, _cls, text) => new El(tag, text), part: thePart, program, sizes: () => sizes, turn: () => ({ needed: true, partial: false }), checked: () => true,
    open: async (file) => { loaded = file.replace('.dp', ''); }, waits: () => false, idle: () => true, covered: () => false, info: (t) => said.push(t), changed() {} });
  await sides.load();
  assert.equal(box.says(), 'Sides|Top|This one|Bottom|Make it|Front|After the other side|Make all of them|They are cut in this order.');
  assert.equal(sides.said(), 'Top, program 1 of 3');
  // something is wrong with the first of them: the others are not made, and the page can go on
  fail = 'x';
  await sides.make(['-Z', '-Y'], true);
  assert.deepEqual([asked.splice(0).length, sides.busy, loaded], [1, false, 'PLATE']);
  fail = '';
  const run = box.button('Make all of them').onclick();
  while (sides.busy) await new Promise((r) => { setTimeout(r, 20); });
  await run;
  // each with the setups of those before it, and the front one from how the two before it leave the piece
  assert.deepEqual(asked, [['-Z', false, 1], ['-Y', false, 2, 'PLATE PLATE_B', 'top back']]);
  assert.deepEqual([loaded, said], ['PLATE', ['2 programs made, one for each side']]);
  assert.equal(box.says(), 'Sides|Top|This one|Bottom|Open|Front|Open|They are cut in this order.');
  await box.button('Open').onclick();
  await sides.load();
  assert.equal(sides.said(), 'Bottom, program 2 of 3, after PLATE. Turn the part over front to back, so that its left side stays on the left.');
  // the first program was changed: they are made again, the opposite side first
  loaded = 'PLATE';
  for (const f of others()) f.stale = true;
  await sides.load();
  assert.equal(box.says(), 'Sides|Top|This one|Bottom|Made for the part as it was|Make it again|Front|Made for the part as it was|Make all of them|They are cut in this order.');
});

test('where one program can make all sides, that is what is offered: from the first program, also when another one is open', { skip: !can && 'needs a newer node' }, async () => {
  const { createSides } = await import(`${S}page/part/next_sides.js`);
  let loaded = 'PLATE_B', made = 0;
  const there = [{ name: 'PLATE_B', file: 'PLATE_B.dp', face: '-Z', setup: 'back', stale: false, at: 1, script: TOP }];
  globalThis.fetch = async () => ({ json: async () => ({ title: `${loaded}.dp`, name: 'PLATE', file: 'PLATE.dp', script: TOP, there }) });
  const thePart = { get title() { return `${loaded}.dp`; }, script: TOP, made: part, ownSetup: 'top', ensure: async () => true }, sizes = { busy: false, dirty: false };
  const box = new El('div'), sides = createSides(box, { el: (tag, _cls, text) => new El(tag, text), part: thePart, program: () => ({ title: `${loaded}.dp`, origin: loaded === 'PLATE' ? {} : { other_side: true, based: 'PLATE', face: '-Z' } }), sizes: () => sizes,
    turn: () => ({ needed: true, partial: false }), checked: () => true, open: async (file) => { loaded = file.replace('.dp', ''); }, waits: () => false, idle: () => true, covered: () => false, info() {}, changed() {}, one: async () => { made += 1; assert.equal(loaded, 'PLATE'); } });
  await sides.load();
  assert.match(box.says(), /Make the whole part in one program/);
  assert.doesNotMatch(box.says(), /Make it|Make all of them/);
  await box.button('Make the whole part in one program').onclick();
  assert.equal(made, 1);
});
