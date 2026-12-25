// Long work in steps, between which the page answers (page/breath.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBreath } from '../../page/breath.js';

function begin(o = {}) {
  let clock = 0; const heard = {}, page = { addEventListener: (n, f) => { (heard[n] ||= []).push(f); } };
  const at = [], breath = createBreath({ now: () => clock, wait: async (ms) => { clock += Math.max(1, ms); for (const [t, f] of at.splice(0)) if (t <= clock) f(); else at.push([t, f]); }, page, ...o });
  return { breath, clock: () => clock, at: (t, f) => at.push([t, f]), press: (n) => { for (const f of heard[n] || []) f(); } };
}
test('nobody touches the page: it goes on at once', async () => { const p = begin(); await p.breath(); assert.ok(p.clock() <= 1); });
test('somebody pressed: it waits until that is over for a moment, and while a finger is down, but not for ever', async () => {
  const p = begin();
  p.press('pointerdown'); p.at(500, () => p.press('pointerup'));
  await p.breath();
  assert.ok(p.clock() >= 850 && p.clock() < 1000, `${p.clock()}`);
  const q = begin(); q.press('pointerdown'); await q.breath();
  assert.ok(q.clock() >= 5000 && q.clock() < 5200);
});
test('while something is played it waits', async () => { let on = true; const p = begin({ held: () => on }); p.at(24000, () => { on = false; }); await p.breath(); assert.ok(p.clock() >= 24000 && p.clock() < 24200); });
test('still: quiet for so long, counted from the last touch or from the end of what was played', async () => {
  const p = begin(); p.at(1500, () => p.press('keydown')); await p.breath.still(2500);
  assert.ok(p.clock() >= 4000 && p.clock() < 4300, `${p.clock()}`);
  let on = true; const q = begin({ held: () => on }); q.at(9000, () => { on = false; }); await q.breath.still(2500);
  assert.ok(q.clock() >= 11000 && q.clock() < 12000, `${q.clock()}`);
});
