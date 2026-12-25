// What the service and the planner say, in the new page's words (page/plain_texts.js). The texts are read from where they are written: when one
// changes there, this says so.
import { fileNamed } from '../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { inPlain } from '../../page/plain_texts.js';

const read = (name) => fs.readFileSync(fileNamed(name), 'utf8');
const server = read('server.py'), jog = read('jog.js'), planner = ['cam', 'carve', 'engrave', 'undercut', 'geom'].map((n) => read(`part_${n}.js`)).join('\n');
const SHOUTS = /\b(?:RESET|POWER|HOME|LIVE|SIMULATE|TOOLS|FACE|OUTLINE|COMPARE|STOP JOG|REFERENCED|MDI)\b/;

test('what a machine refuses is said without the older page\'s buttons', () => {
  for (const [where, said, plain] of [
    [server, 'E-STOP is active — release E-STOP and click POWER', /^The E-stop is on\. Release it, then turn the power on$/],
    [server, 'Machine power is OFF — click POWER', /^The power is off/],
    [server, 'POWER ON FAILED (CHECK E-STOP)', /^The power did not come on/],
    [server, 'NOT REFERENCED — no travel limits. Jog slowly to the reference marks, then press HOME', /^Not homed yet.*Jog slowly to the marks, then home$/],
    [server, 'SIMULATE is on — press LIVE to move the machine', /^A simulation is on/],
    [server, 'GO HOME refused: on this machine Z 0 is below the tool, and it would drive down. Jog the axes instead', /^Go home would drive the tool down/],
    [server, 'HOME sets machine zero at the current position. ', null],
    [server, 'CYCLE START BLOCKED', /^It did not start/],
    [server, ' Already referenced: work offsets and soft limits will move.', /^ It was homed before/],
    [jog, 'Pick a step (or CONT) and press an axis', /as long as you hold/],
    [jog, 'Rapid to machine home: Z up first, then X and Y. STOP JOG (Esc) stops it', /^Going home/],
    [jog, 'NOT REFERENCED', /^NOT HOMED$/],
  ]) {
    assert.ok(where.includes(said), `nobody says this any more: ${said}`);
    if (plain) { assert.match(inPlain(said), plain); assert.doesNotMatch(inPlain(said).replace('NOT HOMED', ''), SHOUTS); }
  }
  // those that are put together
  assert.equal(inPlain('Axes not homed (X, Y, Z) — jog to the reference marks and press HOME first'), 'X, Y and Z are not homed: jog slowly to the marks, then home');
  assert.equal(inPlain('Axes not homed (Z) — click HOME first'), 'Z is not homed: home the machine first');
  assert.equal(inPlain('Cannot jog while machine is paused — RESET first'), 'It can\'t be jogged while a program is running or waiting: let it end, or press Reset');
  assert.equal(inPlain('Cannot set the zero while machine is in tool change — RESET first'), 'That can\'t be done while a program is running or waiting: let it end, or press Reset');
  assert.equal(inPlain('HOME sets machine zero at the current position. Are X, Y and Z each on their reference marks? Already referenced: work offsets and soft limits will move.'),
    'Home is set where the machine stands now. Are X, Y and Z each at their marks? It was homed before: zero and the ends of the travel move with it.');
  assert.equal(inPlain('HOME moves X and Z to their home switches. It sets zero for Y at the current position. Is the way clear?'), 'X and Z will move to their home switches. Home of Y is set where the machine stands now. Is the way clear?');
  for (const part of ['Axes not homed ({missing}) — jog to the reference marks and press HOME first', 'Cannot {action_label} while machine is {why} — RESET first', "HOME moves {' and '.join(moving)", 'It sets zero for {']) assert.ok(server.includes(part), part);
});

test('what the planner says names no button of the older page, and no word of the Python', () => {
  // every one of its texts with such a word in it ("No setup() has ... up" is for who writes the Python)
  const texts = [...planner.matchAll(/'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\\n]|\\.)*)`/g)].map((m) => m[1] ?? m[2]).filter((t) => /on TOOLS|FACE the|cut the OUTLINE|in COMPARE|hand_tap"|drill_depth|setup\(\)/.test(t) && !/^No setup/.test(t) && t.split(' ').length > 4);
  assert.ok(texts.length >= 14, `only ${texts.length} of them`);
  for (const t of texts) assert.doesNotMatch(inPlain(t), /TOOLS|FACE the|OUTLINE|COMPARE|hand_tap|drill_depth|setup\(\)/, t);
  assert.equal(inPlain('No ball end mill in the tool table: put [BALL] in its comment on TOOLS'), 'No ball end mill in the tool table: put [BALL] in its words on the Tools page');
  // the button "Add that tool" reads these words
  assert.match(inPlain('No reamer of 0.250 in the tool table: on TOOLS, add a tool with "0.250 reamer" in its comment'), /on the Tools page, add a tool with "0\.250 reamer"/);
});

test('anything else stays as it is, and once is enough', () => {
  for (const t of ['T2 is measured. Raise it clear of the part and the clamps, then cut.', '', 'Kept as the default zero']) assert.equal(inPlain(t), t);
  assert.equal(inPlain(undefined), '');
  for (const t of ['NOT REFERENCED', 'The stock still stands over it: FACE the top, or skip this too', 'Machine power is OFF — click POWER']) assert.equal(inPlain(inPlain(t)), inPlain(t));
});
