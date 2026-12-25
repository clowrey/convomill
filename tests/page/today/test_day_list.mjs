// Today's jobs on the whole page, hidden for now (page/switches.js). What the list itself does: test_next_jobs.mjs, test_jobs.py.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runPage, serveDemo } from '../../helpers/page_run.mjs';
import { DAY_LIST } from '../../../page/switches.js';

test('a list that is kept is not seen, not asked for and not lost', async (t) => {
  const service = await serveDemo();
  t.after(() => { setTimeout(() => process.exit(process.exitCode || 0), 300); });          // (the service ends with this)
  const ask = async (url, body) => (await fetch(`${service.base}${url}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: service.base }, body: JSON.stringify(body) } : {})).json();
  const some = (await ask('/api/catalog')).items.slice(0, 2).map((f) => f.name);
  assert.ok((await ask('/api/jobs', { action: 'add', name: some[0] })).ok);
  assert.equal(DAY_LIST, false);
  const p = await runPage(service), $ = (id) => document.getElementById(id);
  p.state(await service.state());
  await p.wait(() => p.asked.includes('GET /api/part') && $('files').querySelector('button'));
  $('b-lib').click();
  await p.wait(() => $('cat-list').children.length > 0);
  $('b-papers').click();
  await p.wait(() => $('papers').children.length > 0);
  // a run has ended, and somebody has changed the list elsewhere
  p.state({ ...await service.state(), runs_version: 99, jobs_version: 99 });
  await new Promise((r) => { setTimeout(r, 300); });
  for (const id of ['day', 'day-list', 'day-sheet', 'cat-day', 'cat-for-day']) assert.equal($(id), null, id);
  assert.equal(document.querySelector('[data-for="jobs"]'), null);
  assert.doesNotMatch(document.body.textContent, /for today|today.s (jobs|list)/i);
  for (const b of document.querySelectorAll('button')) assert.doesNotMatch(`${b.textContent} ${b.title || ''}`, /^today\b|today.s (jobs|list)/i);
  assert.deepEqual(p.asked.filter((q) => /\/api\/jobs/.test(q)), []);
  assert.deepEqual((await ask('/api/jobs')).jobs.map((j) => j.program), [some[0]]);
  assert.deepEqual(p.errors.map(String), []);
});
