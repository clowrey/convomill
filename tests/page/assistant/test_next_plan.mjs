// What somebody has said in words about how the part is cut (page/assistant/next_plan.js), from the service's answer to the program, with the real planner behind it.
// What is understood and what is refused: test_plan_change.py. node --test test_next_plan.mjs
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { cutsPage, can, closeAll } from '../../helpers/cuts_page.mjs';

const opt = { skip: !can && 'needs a newer node' }, S = new URL('../../../', import.meta.url).href;
const TABLE = [[1, 0.125, '1/8 end mill'], [2, 0.1875, '3/16 end mill'], [3, 0.25, '1/4 end mill'], [5, 0.375, '3/8 end mill'], [7, 0.5, '1/2 end mill'], [22, 0.5, '[CHAMFER 90] spot drill'], [25, 0.201, '[DRILL 118] #7'], [26, 0.25, '1/4-20 tap'], [31, 0.266, '[DRILL 118] 17/64']].map(([tool, diameter, comment]) => ({ tool, diameter, comment }));
let ids = 0;
after(closeAll);
async function asked(plan, opts = {}) {
  const { createPlan } = await import(`${S}page/assistant/next_plan.js`), page = await cutsPage({ name: 'flange', tools: TABLE, here: true, cam: { partial: true }, ...opts }), said = [], sent = [];
  const plans = createPlan({ post: async (url, body) => { sent.push(body); return { ok: opts.taken !== true }; }, say: (t) => said.push(t), part: page.part, cuts: () => page.cuts, sizes: () => page.sizes, program: () => page.program, idle: () => opts.idle !== false, front: () => { page.front = true; } });
  const p = { id: `${ids += 1}`, name: 'PART', words: 'As it was said', over: {}, holes: [], cam: {}, free: [], ...plan };
  await plans.take(p);
  await page.loading;
  return { page, said, sent, plans, p, post: page.posts[0] };
}

test('no spotting, another tool, a thread: chosen in the list and made', opt, async () => {
  const { page, post, sent } = await asked({ cam: { spot: false }, over: { edge: { tool: 5 } }, holes: [['0.266', '5/16-24|machine_tap']] }, { taps: true, tools: [...TABLE, { tool: 40, diameter: 0.3125, comment: '5/16-24 tap' }, { tool: 41, diameter: 0.272, comment: '[DRILL 118] I' }] });
  assert.deepEqual(sent, [{ action: 'plan_take', id: sent[0].id }]);
  assert.equal(page.front, true);
  assert.ok(post, page.$('made').textContent);
  assert.match(post.body.script, /^thread_holes\("5\/16-24", 0\.266, method="machine_tap"\)$/m);
  assert.equal(post.body.cam.spot, false);
  assert.ok(!post.body.cuts.cuts.some((c) => c.kind === 'spot'));
  assert.equal(post.body.cuts.cuts.find((c) => c.key === 'edge').tool, 5);
  assert.equal(page.cuts.dirty, false);
});

test('three of them, out of one plate', opt, async () => {
  const { page, post } = await asked({ count: [3, 'plate'] });
  assert.ok(post, page.$('made').textContent);
  assert.equal(post.body.cam.copies.count, 3);
  assert.equal(post.body.cam.copies.way, 'plate');
});

test('in clamps, and in the vise again', opt, async () => {
  const { page, post } = await asked({ clamps: true }, { name: 'pockets', script: 'units("inch")\npart = step()\nsetup("top")\nvise(jaws="Y", grip=0.2)\n' });
  assert.ok(post, page.$('made').textContent);
  assert.match(post.body.script, /^clamp\(at=/m);
  assert.doesNotMatch(post.body.script, /^vise\(/m);
  const { changesOf } = await import(`${S}page/assistant/next_plan.js`), back = changesOf({ clamps: false }, false, [1, 1]);
  assert.doesNotMatch(back.script(post.body.script), /^clamp\(/m);
  assert.deepEqual(back.how, {});
});

test('one end mill for all: a drill that was picked before gives way', opt, async () => {
  const { page, post } = await asked({ cam: { way: 'mill' }, free: ['drill 0.266'] }, { cam: { partial: true, over: { 'drill 0.266': { tool: 31 } } } });
  assert.ok(post, page.$('made').textContent);
  assert.equal(post.body.cam.way, 'mill');
  assert.ok(!(post.body.cam.over['drill 0.266'] || {}).tool || post.body.cam.over['drill 0.266'].tool !== 31);
  assert.ok(!post.body.cuts.cuts.some((c) => c.tool === 31), post.body.cuts.cuts.map((c) => `${c.key} T${c.tool}`).join());
});

test('what could not be made waits in the list as it was said, and is made like that later', opt, async () => {
  const { page, post } = await asked({ count: [30, 'plate'], words: '30 out of one plate' }, { fits: (b) => (b.max[0] - b.min[0] > 20 ? 'That is too big for this machine' : '') });
  assert.equal(post, undefined);
  assert.match(page.$('made').textContent, /too big for this machine: make fewer at a time/);
  assert.match(page.$('cuts').textContent, /30 out of one plate/);
  assert.equal(page.cuts.choices().how.copies.count, 30);
  page.button(/^Leave it as it was$/).click();
  assert.equal(page.cuts.choices(), null);
  assert.doesNotMatch(page.$('cuts').textContent, /30 out/);
});

test('for another program it is not made, and never while something runs or twice', opt, async () => {
  const a = await asked({ name: 'OTHER', cam: { spot: false } });
  assert.deepEqual([a.page.posts.length, a.said], [0, ['Another program is open now: that change was for OTHER']]);
  const b = await asked({ cam: { spot: false } }, { idle: false });
  assert.deepEqual([b.page.posts.length, b.sent.length, b.said], [0, 0, ['It is changed when the program has ended']]);
  const c = await asked({ cam: { spot: false } }, { taken: true });
  assert.equal(c.page.posts.length, 0);
  const d = await asked({ cam: { spot: false } });
  await d.plans.take(d.p);
  assert.equal(d.page.posts.length, 1);
});
