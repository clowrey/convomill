// From a shop's tool table to its program on the disk, on the whole page. What the file says: test_take_along.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { runPage, serveDemo } from '../../helpers/page_run.mjs';

test('the page says whose T numbers they are, and a tool table that is brought in is the shop\'s', async (t) => {
  const service = await serveDemo();
  t.after(() => { setTimeout(() => process.exit(process.exitCode || 0), 300); });
  const p = await runPage(service), $ = (id) => document.getElementById(id), button = (id, words) => $(id).querySelectorAll('button').find((b) => words.test(b.textContent));
  p.state(await service.state());
  await p.wait(() => button('files', /^Bring in my tools$/));
  assert.match($('files').textContent, /Its T numbers are ConvoMill's own: T\d+[\s\S]*It turns up to \d+ rpm/);
  const saved = [];
  URL.createObjectURL = (b) => { saved.push(b); return 'blob:x'; };
  button('files', /^G-code/).click();
  await p.wait(() => saved.length);
  assert.match(await saved[0].text(), /NOT YOURS[\s\S]*\nM0\n[\s\S]*\(ABORT, T/);
  // text that is copied from the G-code page has none of that: it says where the file is
  $('ng-view').fire('copy');
  assert.match(document.body.textContent, /lacks the safety stops of the saved file: Print or save, G-code \(\.ngc\)/);
  // the shop's own
  button('files', /^Bring in my tools$/).click();
  const text = 'T1 P1 D0.5 Z3.1 ;1/2 4FL carbide endmill\nT3 P9 Z2.2 ;1/8 endmill\nT3 P10 D0.75 ;3/4 endmill\n';
  Object.defineProperty($('tl-file'), 'files', { value: [new File([text], 'tool.tbl')], configurable: true });
  $('tl-file').onchange();
  await p.wait(() => button('tl-box', /^These are the shop's tools$/));
  assert.match($('tl-box').textContent, /taken from their words: T3 1\/8/);
  assert.match($('tl-box').textContent, /T3: it is in the table twice/);
  assert.equal(button('tl-box', /^Add them to the others$/), undefined, 'their numbers would become others');
  button('tl-box', /^These are the shop's tools$/).click();
  await p.wait(() => $('tl-box').hidden);
  const got = await (await fetch(`${service.base}/api/tools`)).json(), out = new Set(got.out);
  assert.deepEqual(got.tools.filter((q) => !out.has(q.tool)).map((q) => [q.tool, q.diameter, q.comment]), [[1, 0.5, '1/2 4FL carbide endmill'], [3, 0.125, '1/8 endmill']]);
  assert.deepEqual(p.errors.map(String), []);
});
