// parts that were built before (page/part-engine/part_kept.js): node --test test_part_kept.mjs
import { folderOf } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { keyFor, endOf, fitsEnd } from '../../../page/part-engine/part_kept.js';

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
// ---- how a part is held is no matter of its shape: endOf()
const HEAD = 'from build123d import *\nfrom mill import *\n\nunits("inch")\nbore = 1.375  # Bearing bore\npart = Box(4, 3, 1)\npart -= Cylinder(bore / 2, 1)\n', END = 'setup("top", origin="corner")\nvise(jaws="Y", grip=0.25)\n';
const alike = [`${HEAD}\n${END}`, `${HEAD}setup("top")\n`, HEAD, `${HEAD}\n\n# held by hand\nsetup('top', '+Z', (1, -.5, 0.))\nclamp(at=(1, 0.5, 0), size=(1, 1.5, 0.75), moved=True)      # X1 Y0.5\n`, `# Another name\n${HEAD.replace('  # Bearing bore', '      # Bore')}\n${END}`, `${HEAD.replaceAll('\n', '   \n')}setup(name="top", face="z", origin="Centre")  \n\n`];
const others = [HEAD.replace('1.375', '1.376'), HEAD.replace('"inch"', '"mm"'), HEAD.replace('4, 3', '4,3'), `${HEAD}engrave("A # B", at=(1, 1))\n`, `${HEAD}engrave("A # C", at=(1, 1))\n`, `${HEAD}engrave('''A\n# B''', at=(1, 1))\n`, `${HEAD}engrave('''A\n# C''', at=(1, 1))\n`, `${HEAD}engrave("A  B")\n`, `${HEAD}engrave("A B")\n`, `${HEAD}setup("bottom", "-Z")\n`, `${HEAD}setup("top")\nsetup("bottom", "-Z")\n`, `${HEAD}engrave(f"{bore:.2f} # B")\n`, `${HEAD}engrave(f"{bore:.3f} # B")\n`, `${HEAD}engrave("setup")\n`, `${HEAD}if bore:\n    part += 1\n`, `${HEAD}if bore:\n  part += 1\n`];
const whole = {                       // (all of the script counts)
  'a setup that depends on something': `${HEAD}if bore > 1:\n    setup("top", origin="corner")\n`, 'worked out': `${HEAD}setup("top", origin="corner" if bore else "center")\n`, 'a place with a name': `${HEAD}setup("top")\nclamp(at=(bore, 0, 0), size=(1, 1, 1))\n`,
  'a setup of its own': `${HEAD}def setup(*a): pass\n${END}`, 'another name for it': `${HEAD}clamp = vise\n${END}`, 'work after it': `${HEAD}${END}part += 1\n`, 'from elsewhere': `from other import *\n${HEAD}${END}`, 'inside mill': `import mill\n${HEAD}${END}`, 'part of mill': `from mill import _s\n${HEAD}${END}`,
  'run as text': `${HEAD}exec("x = 1")\n${END}`, 'a line that goes on': `${HEAD}x = 0 and \\\n${END}`, 'twice the same': `${HEAD}setup("top")\nsetup("top")\n`, 'no such side': `${HEAD}setup("top", "Q")\n`, 'no grip': `${HEAD}setup("top")\nvise(grip=0)\n`, 'two numbers': `${HEAD}setup("top")\nclamp(at=(1, 2))\n`,
  'too many': `${HEAD}setup("top", "+Z", "corner", 4)\n`, 'said twice': `${HEAD}setup("top", name="top")\n`, 'a text that does not end': `${HEAD}x = """\n${END}`, 'in the braces of a text': `${HEAD}say_note(f"{setup('a')}")\n${END}`, 'braces that are hard to read': `${HEAD}say_note(f"{x["#"]}")\n${END}`, 'on one line': `${HEAD}setup("top"); part += 1\n`, 'a number too far': `${HEAD}setup("top", origin=(1, 2, 3, 4))\n`, 'not a number': `${HEAD}setup("top", origin=(1, 2, 1e999))\n`,
};
test('the lines that say how a part is held are read, and what is left of the script says all of its shape', () => {
  const [first, ...rest] = alike.map(endOf);
  assert.deepEqual(first.setups, [{ name: 'top', face: '+Z', origin: 'corner' }]);
  assert.deepEqual(first.holding, [{ kind: 'vise', jaws: 'Y', grip: 0.25, opening: null, setup: 'top' }]);
  for (const q of rest) assert.equal(q.text, first.text);
  assert.deepEqual([rest[2].setups, rest[2].holding], [[{ name: 'top', face: '+Z', origin: [1, -0.5, 0] }], [{ kind: 'clamp', at: [1, 0.5, 0], size: [1, 1.5, 0.75], moved: true, setup: 'top' }]]);
  assert.deepEqual(rest[4].setups, [{ name: 'top', face: '+Z', origin: 'center' }]);
  const texts = [first.text, ...others.map((t) => { const q = endOf(t); assert.ok(q, t); return q.text; })];
  assert.equal(new Set(texts).size, texts.length, 'what differs in anything else has another text');
  for (const [what, t] of Object.entries(whole)) assert.equal(endOf(t), null, what);
});
test('what Python says of the part decides whether it goes by that text', () => {
  const end = endOf(alike[0]), part = { setups: [{ name: 'top', face: '+Z', origin: 'corner' }], holding: [{ kind: 'vise', jaws: 'Y', grip: 0.25, opening: null, setup: 'top' }] };
  assert.equal(fitsEnd(part, end), true);
  assert.equal(fitsEnd({ ...part, holding: [] }, end), false);
  assert.equal(fitsEnd({ ...part, nest: [] }, end), false);
  assert.equal(fitsEnd(part, null), false);
});
test('online-copy/prebuilt.py reads them the same way, in the examples too', () => {
  const folder = new URL('../../../examples/programs/', import.meta.url), own = fs.readdirSync(folder).filter((f) => f.endsWith('.cad.json')).map((f) => JSON.parse(fs.readFileSync(new URL(f, folder), 'utf8')).part_script || '').filter(Boolean), all = [...alike, ...others, ...Object.values(whole), ...own];
  const said = JSON.parse(execFileSync('python3', ['-c', 'import json, sys; sys.path.insert(0, sys.argv[1]); import prebuilt; print(json.dumps([prebuilt.end_of(t) for t in json.load(sys.stdin)]))', folderOf('prebuilt.py')], { input: JSON.stringify(all), encoding: 'utf8', maxBuffer: 1e9 }));
  all.forEach((t, i) => assert.deepEqual(said[i], endOf(t), t.slice(-300)));
  assert.ok(own.filter((t) => endOf(t)).length > 0.9 * own.length, 'nearly all examples are read');
});
