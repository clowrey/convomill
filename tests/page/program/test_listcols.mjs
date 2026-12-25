// The listings' column fit (listcols.js), and that every page script that sizes a listing
// imports it: editor.js and catalog.js once called it without importing it, and the PROGRAM
// page and CATALOG previews threw ReferenceError when they drew a listing.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fitEventColumns } from '../../../page/program/listcols.js';
import { fileNamed, pageNames } from '../../helpers/where.mjs';


function fakeList() {
  const props = {};
  return { props, style: { setProperty: (k, v) => { props[k] = v; } } };
}

test('fitEventColumns: room for N9999, the longest name, capped', () => {
  const a = fakeList();
  fitEventColumns(a, 3, 4);
  assert.equal(a.props['--seqw'], '5.5ch');
  assert.equal(a.props['--evw'], '8.5ch');
  const b = fakeList();
  fitEventColumns(b, 6, 40, 2);
  assert.equal(b.props['--seqw'], '6.5ch');
  assert.equal(b.props['--evw'], '26.5ch');
});

test('every page script that calls fitEventColumns imports it', () => {
  for (const name of pageNames()) {
    if (!name.endsWith('.js') || name === 'listcols.js') continue;
    const src = fs.readFileSync(fileNamed(name), 'utf8');
    if (!/\bfitEventColumns\(/.test(src)) continue;
    assert.match(src, /^import \{ fitEventColumns \} from '\.[./\w-]*\/listcols\.js';$/m, name + ' calls fitEventColumns without importing it');
  }
});
