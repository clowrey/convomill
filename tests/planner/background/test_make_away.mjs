// Planning beside the page (planner/background/make_away.js): who holds much memory is told when it takes long, and what the planner kept of a long job goes when somebody else needs the room. No browser: a worker that answers when the test says so.
import test from 'node:test';
import assert from 'node:assert/strict';

const made = [];
globalThis.Worker = class { constructor() { this.got = []; made.push(this); } postMessage(m) { this.got.push(m); } terminate() { this.gone = true; } answer() { this.onmessage({ data: { id: this.got.at(-1).id, done: 'the program' } }); } };
const { makeAway, whenLong, restNow, LONG_MS } = await import('../../../planner/background/make_away.js');
const soon = (ms) => new Promise((r) => { setTimeout(r, ms); });

test('a long planning says so once, and its worker ends when it is asked to; a short one keeps its worker for the next', async () => {
  let told = 0;
  whenLong(() => { told += 1; });
  const short = makeAway({}, {});
  await soon(20);
  restNow();
  assert.ok(!made[0].gone, 'not in the middle of a job');
  made[0].answer();
  assert.equal(await short, 'the program');
  restNow();
  assert.deepEqual([told, made.length, !!made[0].gone], [0, 1, false]);
  const long = makeAway({}, {});
  await soon(LONG_MS + 200);
  assert.deepEqual([told, made.length], [1, 1]);
  restNow();
  assert.ok(!made[0].gone);
  made[0].answer();
  await long;
  restNow();
  assert.ok(made[0].gone);
  const next = makeAway({}, {});
  await soon(20);
  assert.equal(made.length, 2, 'the next one gets a new one');
  made[1].answer();
  await next;
});
test('what the worker has counted comes with how far it is, each job by its own number', async () => {
  const heard = [], tell = (...q) => heard.push(q), w = () => made.at(-1), job = makeAway({}, {}, tell);
  await soon(20);
  const id = w().got.at(-1).id;
  w().onmessage({ data: { id, share: 0.3, words: 'Planning its edges', count: { moves: 7, cuts: 2, plans: 1, side: 1, sides: 2 } } });
  w().answer();
  await job;
  assert.deepEqual(heard, [[0.3, 'Planning its edges', undefined, { job: id, moves: 7, cuts: 2, plans: 1, side: 1, sides: 2 }]]);
});
test('after a long one it ends by itself, too', async () => {
  const long = makeAway({}, {});
  await soon(LONG_MS + 200);
  made[1].answer();
  await long;
  await soon(LONG_MS + 300);
  assert.ok(made[1].gone);
});
