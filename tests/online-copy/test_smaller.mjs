// The scripts of the online copy without their comments (online-copy/smaller.py): word by word the same code. A real parser says so, the one that comes with node.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { folderOf } from '../helpers/where.mjs';

const top = new URL('../../', import.meta.url).pathname, at = folderOf('smaller.py');
const small = (texts) => { const r = spawnSync('python3', ['-c', 'import json, sys; sys.path.insert(0, sys.argv[1]); from smaller import smaller; print(json.dumps([smaller(n, t) for n, t in json.load(sys.stdin)]))', at], { input: JSON.stringify(texts), encoding: 'utf8', maxBuffer: 1e9 }); assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout); };

test('what looks like a comment and is none stays', () => {
  const same = ["const a = 'http://x'; // y", 'const r = /[/*]\\/\\//g; /* z */', 'const t = `// ${b /* c */ + `/* ${d} */`} */`;', 'const q = (a + b) / 2 / c; // d', "if (/^\\s*\\/\\//.test(s)) f(s.split('/')); // e", 'x = y /* one\ntwo */ z'];
  assert.deepEqual(small(same.map((t) => ['a.js', t])).map((s) => s.trim()), ["const a = 'http://x';", 'const r = /[/*]\\/\\//g;', 'const t = `// ${b + `/* ${d} */`} */`;', 'const q = (a + b) / 2 / c;', "if (/^\\s*\\/\\//.test(s)) f(s.split('/'));", 'x = y\nz']);
  assert.deepEqual(small([['a.css', 'a { b: url("data:/*x*/"); } /* c\n */\n\n  d { e: f }']]), ['a { b: url("data:/*x*/"); }\nd { e: f }\n']);
});
test('every script of the page is the same code, and a good deal shorter', () => {
  const files = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.m?js$/.test(e.name)) files.push(p); } };
  for (const d of ['page', 'planner', 'simulator', 'classic']) walk(path.join(top, d));
  const texts = files.map((p) => fs.readFileSync(p, 'utf8')), less = small(texts.map((t, i) => [files[i], t]));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'smaller-')), words = path.join(dir, 'words.cjs'), all = path.join(dir, 'all.json');
  fs.writeFileSync(all, JSON.stringify(files.map((p, i) => [path.relative(top, p), texts[i], less[i]])));
  fs.writeFileSync(words, `const acorn = require('internal/deps/acorn/acorn/dist/acorn'), out = [];
const words = (s) => { const got = []; acorn.parse(s, { ecmaVersion: 'latest', sourceType: 'module', onToken: (t) => got.push(t.type.label + ' ' + (t.value && t.value.pattern !== undefined ? '/' + t.value.pattern + '/' + t.value.flags : t.value)) }); return got.join('\\n'); };
for (const [name, was, now] of JSON.parse(require('fs').readFileSync(${JSON.stringify(all)}, 'utf8'))) try { if (words(was) !== words(now)) out.push(name); } catch (e) { out.push(name + ': ' + e.message); }
console.log(JSON.stringify(out));`);
  const r = spawnSync(process.execPath, ['--expose-internals', words], { encoding: 'utf8' });
  fs.rmSync(dir, { recursive: true, force: true });
  assert.equal(r.status, 0, r.stderr.slice(0, 500));
  assert.deepEqual(JSON.parse(r.stdout), []);
  assert.ok(files.length > 200);
  const n = (list) => list.reduce((a, t) => a + t.length, 0);
  assert.ok(n(less) < 0.85 * n(texts), `${n(less)} of ${n(texts)}`);
});
