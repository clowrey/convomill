// About how long a gear takes, said before it is made (page/part/gear_time.js): held against programs that the planner made of the same sizes.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';

const S = new URL('../../../', import.meta.url).href;
registerHooks({ resolve: (s, c, next) => next(s.startsWith('/') && !s.startsWith('/home') && !s.startsWith('/mnt') ? S + s.slice(1) : s, c) });
const { gearMinutes, guessAt, guessWords } = await import(`${S}page/part/gear_time.js`), { resizeScript } = await import(`${S}page/part/part_sizes.js`), { longTime } = await import(`${S}planner/read-program/next_steps.js`);
const script = (name, sizes = {}) => resizeScript(fs.readFileSync(new URL(`../../../examples/parts/${name}.py`, import.meta.url), 'utf8'), new Map(Object.entries(sizes)));

// [example, sizes, material, minutes of its program: for-developers/check_load.mjs]
const MADE = [['spur_gear', {}, 'steel', 70], ['spur_gear', { teeth: 36, size: '12 DP', width: 0.25, mate: 72, backlash: 'none' }, 'steel', 137], ['spur_gear', { teeth: 32, size: '8 DP', backlash: 'none' }, 'steel', 119],
  ['spur_gear', { teeth: 45, size: '24 DP', width: 0.1, bore: 0.25, keyway: 'none' }, 'steel', 134], ['ring_gear', {}, 'steel', 264], ['ring_gear', { teeth: 60, size: '8 DP', width: 0.5, mate: 24 }, 'steel', 585], ['gear_rack', {}, 'steel', 32],
  ['belt_pulley', { teeth: 24 }, 'aluminum', 16], ['belt_pulley', { belt: 'HTD 8M', belt_wide: 20 }, 'aluminum', 27], ['belt_pulley', { belt: 'XL', teeth: 20, bore: 6, keyway: 'none' }, 'aluminum', 27]];

test('within about twice or half of what the programs take', () => {
  for (const [name, sizes, material, made] of MADE) { const g = gearMinutes(script(name, sizes), { material }); assert.ok(g && g.minutes > made / 2.1 && g.minutes < 2.1 * made, `${name} ${JSON.stringify(sizes)}: ${g && g.minutes.toFixed(0)}, made in ${made}`); }
});
test('the program that is there puts it right, and what takes half a day is said', () => {
  const s = script('ring_gear'), g = guessAt(s, new Map(), { material: 'aluminum' }, 80);
  assert.ok(Math.abs(g.minutes - 80) < 1e-6);
  const long = guessAt(s, new Map([['size', '8 DP'], ['width', 0.5], ['teeth', 60]]), { material: 'aluminum', next: 'steel' }, 80);
  assert.ok(long.minutes > 240);
  assert.match(guessWords(long, longTime, false), /^Roughly .* That is long: only an end mill of 0\.0\d+ in goes between the teeth/);
  assert.doesNotMatch(guessWords(g, longTime, false), /long/);
});
test('what is no gear, or has sizes that make none, says nothing', () => {
  assert.equal(gearMinutes(script('sprocket'), { material: 'steel' }), null);
  assert.equal(gearMinutes(script('spur_gear', { teeth: 0 }), { material: 'steel' }), null);
  assert.equal(gearMinutes(script('spur_gear', { size: 'own', own_module: 0.1 }), { material: 'steel' }), null);
  assert.equal(guessWords(null), '');
});
