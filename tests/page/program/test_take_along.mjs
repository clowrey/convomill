import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { takeAlong, glance, toolsIn, ownNumbers, bringSubs, callsIn } from '../../../page/program/take_along.js';

const at = (p) => new URL(`../../../${p}`, import.meta.url), read = (p) => readFileSync(at(p), 'utf8');
const rowsOf = (t) => t.split('\n').map((l) => /^T(\d+) .*?D([\d.]+).*?;(.*)$/.exec(l)).filter(Boolean).map((m) => ({ tool: Number(m[1]), diameter: Number(m[2]), comment: m[3] }));
const SIM = rowsOf(read('linuxcnc/practice-machine/tool.tbl')), get = async (name) => new Response(read(`linuxcnc/subroutines/${name}.ngc`));
const code = (t) => t.split('\n').map((l) => l.replace(/\([^)]*\)/g, '').trim()).filter(Boolean);
/** a file without the stops that are only reached when something is odd in that machine: a tool without a length, a zero that is turned */
const usual = (t) => t.replace(/^o(\d+) if \[\[#<_task> EQ 1\] AND .*\n\(MSG, .*\)\nM0\no\1 endif\n/gm, '');
const program = (name) => read(`examples/programs/${name}.ngc`), saved = async (name, rows = SIM) => { const g = program(name); return takeAlong(g, { name, rows, subs: await bringSubs(g, get) }); };

test('whose T numbers they are stands at the top, with every tool', async () => {
  const { own, files: [f] } = await saved('heat_sink'), top = usual(f.text).split('\n').slice(0, 90).join('\n');
  assert.equal(own, false);
  assert.match(top, /THE T NUMBERS ARE CONVOMILL'S OWN, NOT YOURS/);
  assert.match(top, /\(T154: 0\.7087 IN WIDE, CARBIDE 18 MM END MILL\)/);
  assert.match(top, /IT COUNTS IN INCHES\. ITS ZERO IS G54\. ITS FASTEST SPEED IS 3750 RPM\)\n\(IF YOUR SPINDLE TURNS SLOWER/);
  assert.match(top, /\nM0\n/);
  assert.equal(f.name, 'heat_sink.ngc');
});

test("the shop's own list: its numbers, and no stop at the beginning", () => {
  const own = [{ tool: 1, diameter: 0.5, comment: '1/2 4FL carbide endmill' }, { tool: 5, diameter: 0.201, comment: '#7 drill' }], g = '(P: MADE FROM THE PART)\n(T1 0.500 CARBIDE 1/2 4FL ENDMILL, STICKS OUT 0.5 OR MORE)\n(T5 0.201 #7 DRILL)\nG20\nG54\nT1 M6 G43 H1\nS100 M3\nT5 M6 G43 H5\nS100 M3\nM30\n';
  assert.equal(ownNumbers(g, own), true);
  const t = takeAlong(g, { name: 'p', rows: own }).files[0].text;
  assert.doesNotMatch(usual(t), /^M0$/m);
  assert.match(t, /THOSE OF THE TOOL LIST THAT YOU BROUGHT IN/);
  // the same number is another tool since: a program from before the list came in
  assert.equal(ownNumbers(g, [{ tool: 1, diameter: 2, comment: '2 in face mill' }, own[1]]), false);
  assert.equal(ownNumbers(g, [{ ...own[0], comment: '1/2 drill' }, own[1]]), false);
  assert.equal(ownNumbers(g, [own[0]]), false);
  assert.equal(ownNumbers(g, SIM), false);
  assert.equal(ownNumbers(g, [own[0], { ...own[1], given: true }]), false, 'a number that was given here');
});

test('each tool is held against the table of the machine before the spindle turns, in either unit', async () => {
  const lines = (await saved('bus_bar')).files[0].text.split('\n'), i = lines.indexOf('T25 M6 G43 H25');
  // (a start at a later line: no tool came in)
  assert.match(lines[i + 1], /^o\d+ if \[\[#<_task> EQ 1\] AND \[#5400 NE 25\]\]$/);
  assert.match(lines[i + 2], /^\(ABORT, START THIS FILE AT ITS FIRST LINE/);
  lines.splice(i + 1, 3);
  assert.match(lines[i + 1], /^o\d+ if \[\[#5410 GT 0\] AND \[ABS\[#5410 - 0\.2661\] GT 0\.0106\] AND \[ABS\[#5410 - 6\.76\] GT 0\.2704\]\]$/);
  assert.match(lines[i + 2], /^\(ABORT, T25 IS ANOTHER TOOL IN YOUR TOOL TABLE/);
  assert.equal(lines[i + 4], 'S1300 M3');
  const ids = lines.map((l) => /^o(\d+) if/.exec(l)).filter(Boolean).map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length);
});

test('the lengths of all tools are looked at before one is changed: two at 0 stop it, one is asked about by its number', async () => {
  const t = (await saved('first_cut')).files[0].text, head = t.slice(0, t.indexOf('\nT3 M6')), of = (n) => new RegExp(`^G43 H${n}\\no(\\d+) if \\[ABS\\[#<z_bare> - #5422\\] LT 0\\.00001\\]\\no(\\d+) if \\[#<no_length> GT 0\\]\\n\\(ABORT, T${n} AND ANOTHER TOOL BOTH HAVE LENGTH 0 .*\\)\\no\\2 endif\\n#<no_length> = ${n}\\no\\1 endif$`, 'm');
  for (const n of [3, 22, 24]) {
    assert.match(head, of(n));
    assert.match(head, new RegExp(`^o(\\d+) if \\[\\[#<_task> EQ 1\\] AND \\[#<no_length> EQ ${n}\\]\\]\\n\\(MSG, T${n} HAS LENGTH 0 .*\\)\\nM0\\no\\1 endif$`, 'm'));
  }
  // whatever was on before is off when the lengths are looked at, and the tool that is in has its own again afterwards
  assert.ok(head.indexOf('\nG17 G40 G49') < head.indexOf('\nG43 H3') && head.lastIndexOf('\nG43 H') < head.indexOf('\nG43\n'));
  // one tool alone: its zero was set with it, whatever its length
  assert.doesNotMatch(takeAlong('G20\nG54\nT5 M6 G43 H5\nS100 M3\nG1 Z0 F5\nM30\n', { rows: SIM }).files[0].text, /LENGTH 0/);
});
test('what the job before left on is off, in every file: a dead feed slider, a steady cutting speed', async () => {
  for (const f of (await saved('t_nut')).files) assert.ok(f.text.indexOf('\nG17 G40 G49 G80 G90 G91.1 G94 G97\nM48\n') > 0 && f.text.indexOf('\nM48\n') < f.text.search(/^T\d+ M6/m), f.name);
});
test('a spindle that is switched on by hand has to turn before the start: the first tool may not be asked for', async () => {
  for (const f of (await saved('electronics_box')).files) assert.match(f.text, /SWITCH IT ON BY HAND\? THEN HAVE IT RUNNING BEFORE YOU PRESS CYCLE START/);
});
test('a cut that is too much for its cutter is said in the file that has that tool', async () => {
  const g = program('first_cut'), [a] = toolsIn(g), text = takeAlong(g, { rows: SIM, hard: [{ tool: a.tool, words: `T${a.tool} works too hard in Bore 5.00: 8 times what it stands` }, { tool: 999, words: 'T999 works too hard' }] }).files[0].text;
  assert.match(text, /WORKS TOO HARD IN BORE 5\.00: 8 TIMES WHAT IT STANDS\. GIVE THAT CUT A STRONGER TOOL/);
  assert.doesNotMatch(text, /T999/);
});
test('a zero that is turned is said, whichever it counts from', () => {
  const t = (zero) => takeAlong(`G20\n${zero}\nT5 M6 G43 H5\nS100 M3\nG1 Z0 F5\nM30\n`, { rows: SIM }).files[0].text;
  assert.match(t('G54'), /AND \[ABS\[#5230\] GT 0\.0001\]\]\n\(MSG, G54 IS TURNED: [^)]*TYPE G10 L2 P1 R0 IN MDI\)\nM0\n/);
  assert.match(t(''), /AND \[ABS\[#\[5210 \+ 20 \* #5220\]\] GT 0\.0001\]\]\n\(MSG, THE WORK OFFSET IS TURNED/);
});
test('it waits for the spindle after each start, and when it is to turn much faster, but not in the middle of a tap', () => {
  const g = 'G20\nG54\nT1 M6 G43 H1\nS1000 M3\nG1 X1 F5\nS1000 M3\nG1 X2\nS1100 M3\nG1 X3\nS2500 M3\nG1 X4\nM5\nS2500 M3\nG1 X5\nT5 M6 G43 H5\nS600 M3\nG1 Z-1\nM4\nG1 Z0\nM3\nM30\n';
  const c = code(takeAlong(g, { rows: SIM }).files[0].text), waits = c.map((l, i) => (/^G4 P3$/.test(l) ? c[i - 1] + (c[i + 1] === 'M66 P0 L0' ? ' seen' : '') : '')).filter(Boolean);
  assert.deepEqual(waits, ['S1000 M3 seen', 'S2500 M3', 'S2500 M3', 'S600 M3']);
});
test('a start at a later line is found out in the first tool too, by the spindle that does not turn', async () => {
  const t = (await saved('first_cut')).files[0].text;
  assert.match(t, /^S2500 M3\nG4 P3 .*\nM66 P0 L0\no(\d+) if \[\[#<_task> EQ 1\] AND EXISTS\[#<_hal\[spindle\.0\.on\]>\]\]\no(\d+) if \[#<_hal\[spindle\.0\.on\]> EQ 0\]\n\(ABORT, START THIS FILE AT ITS FIRST LINE[^)]*\)\no\2 endif\no\1 endif$/m);
  assert.equal(t.match(/^M66 /gm).length, 1);
});
test('where the metal lies stands in the file of each later side: what to touch, and what to enter', async () => {
  const name = 'electronics_box', g = program(name), { whole } = JSON.parse(read(`examples/programs/${name}.cad.json`)).part_cuts, { files } = takeAlong(g, { name, rows: SIM, subs: await bringSubs(g, get), whole, under: (n) => (n === 1 ? 0.1 : 0) }), one = (f) => f.text.replace(/\)\n\(/g, ' ');
  assert.match(one(files[1]), /THE TOP OF THE METAL, AS IT LIES THERE, IS AT Z0\.3: TOUCH IT AND ENTER 0\.3, NOT 0 ON THE LEFT RAW METAL REACHES TO X-0\.125, IN FRONT TO Y-0\.125\. X0 AND Y0 ARE THE FINISHED SIDES/);
  assert.match(one(files[1]), /ITS ZERO IS AT X-0\.125 Y0\.125 Z-0\.55 FROM THAT OF ELECTRONICS_BOX_1\.NGC: ADD THAT TO THE NUMBERS OF G54/);
  assert.match(one(files[0]), /THE TOOLS GO THROUGH IT, 0\.1 IN UNDER IT: KEEP THE PARALLELS OUT FROM UNDER THEM/);
  assert.doesNotMatch(files[1].text, /PARALLELS OUT/);
  // soft jaws: the bars, then nothing for the part in them, whose zero is left as it was
  const jaws = JSON.parse(read('examples/programs/pipe_flange.cad.json')).part_cuts.whole, p = program('pipe_flange'), k = takeAlong(p, { name: 'pipe_flange', rows: SIM, subs: await bringSubs(p, get), whole: jaws }).files;
  assert.match(one(k[1]), /THE TOP OF THE BARS IS AT Z-0\.5075: TOUCH IT AND ENTER -0\.5075, NOT 0 THE BARS' LEFT END IS AT X-0\.75, AND THE FRONT OF THE FRONT ONE AT Y-0\.4375/);
  assert.doesNotMatch(one(k[2]), /TOUCH IT AND ENTER/);
});

const RISE = /^o\d+ if \[#<z_top> GT -999999\]\no(\d+) if \[\[#<z_top> - #<_abs_z>\] GT ([\d.]+)\]\nG0 Z\[#5422 \+ \2\]\no\1 elseif \[#<z_top> GT #<_abs_z>\]\nG0 Z\[#5422 \+ #<z_top> - #<_abs_z>\]\no\1 endif\no\d+ endif$/gm;
test('Z goes up before each tool change but the first, and at the end, counted from where the tool is', async () => {
  for (const [name, up] of [['first_cut', 4], ['first_cut_mm', 100]]) {
    const { files: [f] } = await saved(name), found = [...f.text.matchAll(RISE)], changes = [...f.text.matchAll(/^T\d+ M6 G43 H\d+$/gm)];
    assert.equal(changes.length, 3);
    assert.deepEqual(found.map((m) => Number(m[2])), [up, up, up]);
    // the spindle and the coolant are off, and nothing moves between the rise and the change, or the end
    for (const [k, m] of found.entries()) {
      const before = code(f.text.slice(0, m.index)), after = f.text.slice(m.index + m[0].length, changes[k + 1] ? changes[k + 1].index : undefined);
      assert.deepEqual(before.slice(-2), ['M9', 'M5']);
      assert.deepEqual(code(after), changes[k + 1] ? [] : ['M30']);
    }
    // the way back down is the planner's: beside the hole first when it stands high
    assert.match(f.text.slice(changes[1].index), /^S\d+ M3\nG4 P3 .*\no(\d+) if \[#5422 LT ([\d.]+)\]\nG0 Z\2\nG0 X\S+ Y\S+\no\1 else\nG0 X\S+ Y\S+\nG0 Z\2\no\1 endif$/m);
    assert.doesNotMatch(f.text, /G53/);
  }
});

test('how high: out of the INI file, in the unit of the program, and only where the machine runs it', async () => {
  const top = async (name) => /^#<z_top> = \[(.*)\]$/m.exec((await saved(name)).files[0].text)[1];
  assert.equal(await top('first_cut'), '#<_ini[AXIS_Z]MAX_LIMIT> / [1 + 24.4 * #<_metric_machine>] - 0.1');
  assert.equal(await top('first_cut_mm'), '#<_ini[AXIS_Z]MAX_LIMIT> * [25.4 - 24.4 * #<_metric_machine>] - 2.5');
  const t = (await saved('first_cut')).files[0].text;
  assert.match(t, /^#<z_top> = -999999\no\d+ if \[EXISTS\[#<_ini\[AXIS_Z\]MAX_LIMIT>\] AND EXISTS\[#<_metric_machine>\] AND \[#<_task> EQ 1\]\]$/m);
  assert.match(t, /NO_FORCE_HOMING> NE 0\]\n#<z_top> = -999999\n/);
});

test('a spindle that is too slow stops it before anything else', async () => {
  const t = (await saved('first_cut')).files[0].text, at = t.search(/^o\d+ if \[\[#<_ini\[SPINDLE_0\]MAX_FORWARD_VELOCITY> \* 1\.03\] LT 2500\]\n\(ABORT, THIS PROGRAM TURNS THE SPINDLE UP TO 2500 RPM/m);
  assert.ok(at > 0 && at < t.indexOf('\nM0\n') && at < t.indexOf('T3 M6'));
});

test('it waits before the first tap, whichever way it taps', async () => {
  const g = (cut) => `G20\nG54\nT24 M6 G43 H24\nS100 M3\nG1 Z-0.5 F5\nM5\n(T26 0.250 1/4-20 TAP)\nT26 M6 G43 H26\nS600 M3\n${cut}\nM5\n(T27 0.3125 5/16-18 TAP)\nT27 M6 G43 H27\nS600 M3\n${cut}\nM5\nM30\n`, own = [[24, 0.201, '#7 drill'], [26, 0.25, '1/4-20 tap'], [27, 0.3125, '5/16-18 tap']].map(([tool, diameter, comment]) => ({ tool, diameter, comment }));
  const hole = 'o<dp_hole> call [1] [1] [-0.4] [0.2] [0.15] [4] [30] [0] [0] [0.02] [0] [0]';
  for (const cut of ['G1 Z-0.4 F30\nM4\nG1 Z0.2\nM3', hole]) {
    const t = takeAlong(g(cut), { rows: own, subs: await bringSubs(g(cut), get) }).files[0].text;
    assert.equal(usual(t).match(/^M0$/gm).length, 1);
    assert.match(t, /\(IT TAPS: /);
    assert.match(t, /^\(MSG, T26 IS A TAP\. IN A RIGID HOLDER IT BREAKS[^)]*\)\nM0\nS600 M3$/m);
  }
  // drills only, with the same subroutine
  const drills = `G20\nG54\nT24 M6 G43 H24\nS100 M3\n${hole.replace('[4]', '[1]')}\nM5\nM30\n`;
  assert.doesNotMatch(takeAlong(drills, { rows: own, subs: await bringSubs(drills, get) }).files[0].text.replace(/[^]*/, usual), /^M0$|IT TAPS/m);
});

test('a file for each holding, all from G54, each complete in itself', async () => {
  const g = program('hinge'), { files } = await saved('hinge');
  assert.deepEqual(files.map((f) => [f.name, f.words]), [['hinge_1.ngc', 'Top up'], ['hinge_2.ngc', 'Bottom up'], ['hinge_3.ngc', 'Soft jaws'], ['hinge_4.ngc', 'Left up']]);
  assert.deepEqual(glance(g, SIM).parts, files.map((f) => f.words));
  for (const [i, f] of files.entries()) {
    const c = code(usual(f.text));
    assert.equal(c.filter((l) => /^G5[4-9]/.test(l)).join(), 'G54', f.name);
    assert.equal(c.filter((l) => l === 'M0').length, 1, `${f.name}: only the stop at its top`);
    assert.equal(c.at(-1), 'M30');
    assert.equal(c.filter((l) => l === 'M30').length, 1);
    assert.ok(c.indexOf('G21') < c.findIndex((l) => /^T\d+ M6/.test(l)) && c.indexOf('G21') >= 0, f.name);
    if (i < 3) assert.match(f.text, new RegExp(`NEXT IS HINGE_${i + 2}\\.NGC`));
  }
  assert.match(files[1].text, /SET G54 ANEW BEFORE YOU START/);
  assert.match(files[1].text, /TURN THE PART OVER FRONT TO BACK/);
  assert.match(files[3].text, /LEAVE G54 AS IT WAS FOR HINGE_3\.NGC/);
});

test('no cut is another one, in any example', async () => {
  // (but for the wait after a start of the spindle, which this file has besides)
  const feeds = (t) => { let f = ''; return code(t.replace(/^G4 P3 \(THE SPINDLE COMES UP TO SPEED\)$/gm, '')).map((l) => { const m = /F([\d.]+)/.exec(l); if (m) f = m[1]; return /^(?:G?[123]\b|X|Y|Z)/.test(l) ? `${l.replace(/ ?F[\d.]+/, '')} F${f}` : /^(T\d|S\d|M[34]$|o<\w+> call|G0?4 )/.test(l) ? l : ''; }).filter(Boolean); };
  for (const n of readdirSync(at('examples/programs')).filter((q) => q.endsWith('.ngc'))) {
    const name = n.slice(0, -4), { files } = await saved(name), own = files.map((f) => f.text.split('\n').filter((l, i, all) => { const from = all.findIndex((q) => /^o<\w+> sub/.test(q)), to = all.findLastIndex((q) => /^o<\w+> endsub/.test(q)); return from < 0 || i < from || i > to; }).join('\n'));
    assert.deepEqual(own.flatMap(feeds), feeds(program(name)), name);
  }
});

test('what it calls goes along, and what that calls', async () => {
  const g = 'G20\nG54\nT5 M6 G43 H5\nS100 M3\no<dp_bolt_circle> call [0] [0]\nM30\n', subs = await bringSubs(g, get);
  assert.deepEqual(Object.keys(subs).sort(), ['dp_bolt_circle', 'dp_hole']);
  const t = takeAlong(g, { rows: SIM, subs }).files[0].text;
  assert.ok(t.indexOf('o<dp_hole> sub') < t.indexOf('o<dp_bolt_circle> sub') && t.indexOf('o<dp_bolt_circle> endsub') < t.indexOf('T5 M6'));
  assert.throws(() => takeAlong(g, { rows: SIM }), /missing/);
  assert.deepEqual(callsIn(program('port_manifold')), ['dp_npt_thread_mill']);
});

test('no line is longer than LinuxCNC reads', async () => {
  for (const n of ['port_manifold', 'hinge', 'heat_sink']) for (const f of (await saved(n)).files) assert.ok(f.text.split('\n').every((l) => l.length < 255), n);
});

test('a program that says nothing of its tools: the table does', () => {
  assert.deepEqual(toolsIn('G21\nN10 M6 T1\n(M6 T9)\nM30\n', [{ tool: 1, diameter: 0.5, comment: '1/2 end mill' }]), [{ tool: 1, width: 12.7, words: '1/2 END MILL' }]);
});
