// parts that were built before (page/part-engine/part_kept.js): node --test test_part_kept.mjs
import { folderOf } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { keyFor } from '../../../page/part-engine/part_kept.js';

const bytes = (s) => new TextEncoder().encode(s);
test('the key says all that the part depends on, and online-copy/prebuilt.py works out the same', () => {
  const lists = [['mill', 'font', 'part = Box(1, 1, 1)', ''], ['mill', 'font', 'part = Box(1, 1, 2)', ''], ['mil', 'lfont', 'part = Box(1, 1, 1)', ''], ['mill', 'font', 'part = Box(1, 1, 1) # \u2300 \u00e9', 'ISO-10303-21;'], ['', '', '', ''], ['mill', 'font', 'part = Box(1, 1, 1)', '\0']];
  const keys = lists.map((q) => keyFor(q.map(bytes)));
  assert.equal(new Set(keys).size, lists.length);
  assert.ok(keys.every((k) => /^[0-9a-f]{26}$/.test(k)));
  const said = execFileSync('python3', ['-c', 'import json, sys; sys.path.insert(0, sys.argv[1]); import prebuilt; print(json.dumps([prebuilt.key_for([t.encode("utf-8") for t in q]) for q in json.load(sys.stdin)]))', folderOf('prebuilt.py')], { input: JSON.stringify(lists), encoding: 'utf8' });
  assert.deepEqual(JSON.parse(said), keys);
});
test('scripts that differ by one letter somewhere have keys of their own', () => {
  const text = 'from build123d import *\npart = Box(80, 50, 30)\n'.repeat(20), seen = new Set();
  for (let i = 0; i < text.length; i++) seen.add(keyFor([bytes(text.slice(0, i) + '~' + text.slice(i + 1))]));
  assert.equal(seen.size, text.length);
});
