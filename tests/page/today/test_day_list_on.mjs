// Today's jobs on the whole page, when they are switched on (page/switches.js). What the list itself does: test_next_jobs.mjs, test_jobs.py.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runPage, serveDemo } from '../../helpers/page_run.mjs';

test('switched on it is all there again', async (t) => {
  const service = await serveDemo();
  t.after(() => { setTimeout(() => process.exit(process.exitCode || 0), 300); });          // (the service ends with this)
  const ask = async (url, body) => (await fetch(`${service.base}${url}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: service.base }, body: JSON.stringify(body) } : {})).json();
  const some = (await ask('/api/catalog')).items.slice(0, 2).map((f) => f.name);
  assert.ok((await ask('/api/jobs', { action: 'add', name: some[0] })).ok);
  const p = await runPage({ ...service, texts: { 'switches.js': (text) => text.replace('DAY_LIST = false', 'DAY_LIST = true') } }), $ = (id) => document.getElementById(id);
  p.state(await service.state());
  await p.wait(() => !$('day').hidden && /The list/.test($('day').textContent));
  await p.wait(() => $('files').querySelectorAll('button').some((b) => b.textContent === 'For today'));
  $('b-lib').click();
  assert.equal($('cat-day').hidden, false);
  $('cat-day').click();
  await p.wait(() => $('day-list').children.length > 0);
  assert.equal($('day-sheet').disabled, false);
  assert.deepEqual(p.errors.map(String), []);
});
