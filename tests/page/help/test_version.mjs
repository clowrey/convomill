// The version (the file VERSION) and the comment that says it in a saved G-code file (page/help/version.js, server/app_version.py): both do the same, and LinuxCNC still takes the first line.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { stamped, versionIn } from '../../../page/help/version.js';

const REPO = fileURLToPath(new URL('../../../', import.meta.url)), V = fs.readFileSync(`${REPO}VERSION`, 'utf8').trim();
const CASES = [
  ['(PART: A PLATE)\n(HOLDING 1 OF 1: TOP UP)\nG20\nM30\n', '(PART: A PLATE)\n(CONVOMILL V)\n(HOLDING 1 OF 1: TOP UP)\nG20\nM30\n'],
  ['%\n(PART)\nG21\nM2\n%\n', '%\n(PART)\n(CONVOMILL V)\nG21\nM2\n%\n'],            // the percent sign stays first
  ['%\nG21\nM2\n%\n', '%\n(CONVOMILL V)\nG21\nM2\n%\n'],
  ['G20 G90 (INCHES)\nM2\n', '(CONVOMILL V)\nG20 G90 (INCHES)\nM2\n'],
  ['\n\r\n(PART)\r\nG20\r\n', '\n\r\n(PART)\r\n(CONVOMILL V)\r\nG20\r\n'],
  ['(PART)\n(CONVOMILL 0.0.9-test.4)\nG20\n', '(PART)\n(CONVOMILL 0.0.9-test.4)\nG20\n'],            // made with an older one: it stays
  ['(CONVOMILL LOGO: A SIGN)\nG20\n', '(CONVOMILL LOGO: A SIGN)\n(CONVOMILL V)\nG20\n'],
  ['%', '%\n(CONVOMILL V)'], ['', ''], [' \n', ' \n'],
];
test('a comment of its own under the name, once, and the first line stays what it was', () => {
  for (const [text, want] of CASES) {
    const got = stamped(text, V);
    assert.equal(got, want.replaceAll('(CONVOMILL V)', `(CONVOMILL ${V})`));
    assert.equal(stamped(got, '9.9.9'), got);
  }
});
test('the server does the same', () => {
  const said = execFileSync('python3', ['-c', 'import json,sys; sys.path.insert(0, "server"); import app_version; print(json.dumps([app_version.VERSION, [app_version.stamped(t) for t in json.load(sys.stdin)]]))'], { cwd: REPO, input: JSON.stringify(CASES.map((c) => c[0])) });
  assert.deepEqual(JSON.parse(said), [V, CASES.map(([t]) => stamped(t, V))]);
});
test('the number has one place, and the page has it out of its head', () => {
  assert.match(V, /^\d+\.\d+\.\d+(-[a-z]+\.\d+)?$/);
  assert.equal(versionIn({ querySelector: (q) => (q === 'meta[name="convomill-version"]' ? { getAttribute: () => V } : null) }), V);
  assert.equal(fs.readFileSync(`${REPO}page/page.html`, 'utf8').split('<meta name="convomill-version" content="">').length, 2);
  assert.ok(fs.readFileSync(`${REPO}CHANGELOG.md`, 'utf8').includes(`## ${V}`), 'what is new in it stands in CHANGELOG.md');
});
