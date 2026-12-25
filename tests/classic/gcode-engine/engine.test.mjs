// engine.test.mjs - tests for the simulation engine (classic/gcode-engine).
//
//   node --test tests/classic/gcode-engine/*.test.mjs
//
// Two kinds of test:
//  * golden: every program in fixtures/ (and each small program in fixtures/errors.cases) must give
//    exactly the canon listing and error message that LinuxCNC 2.9's own interpreter gave for it.
//    The .expected / .error / errors.expected.json files were made by make_expected.mjs from
//    linuxcnc/get-linuxcnc/rs274.sh output; these tests need no WSL.
//  * semantic: what the canon listing does not show - segments, time, world coordinates, units,
//    the probe model, messages, limits, file and line of errors.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { simulate, toCanonText } from '../../../classic/gcode-engine/index.js';
import { FIXTURES, fixtureNames, errorCases, runFixture, runProgram } from './fixtures.mjs';

const near = (a, b, eps = 1e-9, msg = '') => assert.ok(Math.abs(a - b) <= eps, `${msg} ${a} != ${b}`);
const nearArr = (a, b, eps = 1e-9) => b.forEach((v, i) => near(a[i], v, eps, `[${i}]`));
const run = (prog, opts) => simulate(prog, opts);

describe('golden: fixtures match LinuxCNC rs274 output', () => {
  for (const name of fixtureNames()) {
    test(name, () => {
      const exp = fs.readFileSync(path.join(FIXTURES, name + '.expected'), 'utf8');
      const errFile = path.join(FIXTURES, name + '.error');
      const expErr = fs.existsSync(errFile) ? fs.readFileSync(errFile, 'utf8').trim() : null;
      const r = runFixture(name);
      assert.equal(r.error, expErr);
      assert.equal(r.text, exp);
    });
  }
});

describe('golden: error cases match LinuxCNC rs274', () => {
  const golden = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'errors.expected.json'), 'utf8'));
  for (const c of errorCases()) {
    test(c.name, () => {
      const g = golden[c.name];
      assert.ok(g, 'no golden entry: run make_expected.mjs --write');
      const r = runProgram(c.program, c.name);
      assert.equal(r.error, g.error);
      assert.equal(r.text, g.canon);
    });
  }
});

describe('expressions', () => {
  test('precedence and functions', () => {
    const r = run([
      '#1 = [1 + 2 * 3 ** 2]', '#2 = [-7 MOD 3]', '#3 = [1 + 2 EQ 3]', '#4 = FIX[-1.5]', '#5 = FUP[-1.5]',
      '#6 = ROUND[2.5]', '#7 = ATAN[1]/[1]', '#8 = [2 ** 3 ** 2]', '#9 = [1 - 2 - 3]', '#10 = SIN[30]',
      '#11 = [1 LT 2 AND 3 GT 4]', '#12 = [0 OR 2]', '#13 = [5 / 2 * 2]', '#14 = EXISTS[#<_nothing>]', 'M2',
    ].join('\n'));
    assert.ok(r.ok, JSON.stringify(r.errors));
    const p = r.state.params;
    const v = (i) => p[i] ?? 0;
    assert.equal(v(1), 19);
    assert.equal(v(2), 2);       // MOD result takes the divisor's sign
    assert.equal(v(3), 1);       // comparison binds looser than +
    assert.equal(v(4), -2);
    assert.equal(v(5), -1);
    assert.equal(v(6), 3);
    assert.equal(v(7), 45);
    assert.equal(v(8), 64);      // ** is left associative in LinuxCNC
    assert.equal(v(9), -4);
    assert.equal(v(10), 0.5);
    assert.equal(v(11), 0);
    assert.equal(v(12), 1);
    assert.equal(v(13), 5);
    assert.equal(v(14), 0);
  });

  test('parameters set on a line take effect after the line', () => {
    const r = run('#1 = 1\n#1 = 2 #2 = #1\nM2\n');
    assert.equal(r.state.params[2], 1);
  });

  test('errors name the line', () => {
    const r = run('G0 X1\n#1 = SQRT[-1]\nM2\n');
    assert.equal(r.ok, false);
    assert.equal(r.errors[0].message, 'Negative argument to sqrt');
    assert.equal(r.errors[0].line, 2);
    assert.equal(r.ended, 'error');
  });
});

describe('subroutines', () => {
  test('arguments, return value, globals', () => {
    const r = run([
      'o<add> sub', '#<_r> = [#1 + #2]', 'o<add> endsub [#1 * #2]',
      'o<add> call [3] [4]', '#20 = #<_value>', '#21 = #<_value_returned>', '#22 = #<_r>', 'M2',
    ].join('\n'));
    assert.ok(r.ok, JSON.stringify(r.errors));
    assert.equal(r.state.params[20], 12);
    assert.equal(r.state.params[21], 1);
    assert.equal(r.state.params[22], 7);
  });

  test('local parameters are restored after the call', () => {
    const r = run('#1 = 5\no<s> sub\n#1 = 9\no<s> endsub\no<s> call [1]\n#2 = #1\nM2\n');
    assert.equal(r.state.params[2], 5);
  });

  test('sub from the files map; errors report its file and line', () => {
    const files = { 'sq.ngc': 'o<sq> sub\nG1 X#1 F10\n#<_q> = [1/0]\no<sq> endsub\nM2\n' };
    const r = run('G20\no<sq> call [2]\nM2\n', { files });
    assert.equal(r.errors[0].message, 'Attempt to divide by zero');
    assert.equal(r.errors[0].file, 'sq.ngc');
    assert.equal(r.errors[0].line, 3);
    assert.equal(r.segments.length, 1);
    assert.equal(r.segments[0].file, 'sq.ngc');
    assert.equal(r.segments[0].line, 2);
  });

  test('missing sub file', () => {
    const r = run('o<nope> call\nM2\n');
    assert.match(r.errors[0].message, /EOF in file:program\.ngc seeking o-word: o<nope>/);
  });
});

describe('control flow', () => {
  test('while, do, repeat, break, continue', () => {
    const r = run([
      '#1 = 0', '#2 = 0', 'o1 while [#1 LT 10]', '#1 = [#1 + 1]', 'o2 if [#1 EQ 3]', 'o1 continue', 'o2 endif',
      'o3 if [#1 GT 6]', 'o1 break', 'o3 endif', '#2 = [#2 + #1]', 'o1 endwhile',
      '#3 = 0', 'o4 repeat [5]', '#3 = [#3 + 1]', 'o4 endrepeat', 'M2',
    ].join('\n'));
    assert.ok(r.ok, JSON.stringify(r.errors));
    assert.equal(r.state.params[1], 7);
    assert.equal(r.state.params[2], 1 + 2 + 4 + 5 + 6);
    assert.equal(r.state.params[3], 5);
    const d = run('#4 = 0\no5 do\n#4 = [#4 + 1]\no5 while [#4 LT 3]\nM2\n');
    assert.equal(d.state.params[4], 3);
  });

  test('LinuxCNC quirk: after a while-loop break, the next do-while runs only once', () => {
    // rs274 gives #4 = 1 here: the break flag stays set until a do-while tail clears it
    const r = run('o1 while [1]\no1 break\no1 endwhile\n#4 = 0\no5 do\n#4 = [#4 + 1]\no5 while [#4 LT 3]\nM2\n');
    assert.equal(r.state.params[4], 1);
  });

  test('endless loop is stopped by maxLoopIterations', () => {
    const r = run('o1 while [1]\no1 endwhile\nM2\n', { maxLoopIterations: 100 });
    assert.equal(r.ok, false);
    assert.match(r.errors[0].message, /exceeded 100 iterations/);
    assert.equal(r.errors[0].line, 2);
  });

  test('ABORT stops with its message', () => {
    const r = run('#1 = 2\n(ABORT, bad value #1)\nG0 X1\nM2\n');
    assert.equal(r.errors[0].message, ' bad value 2.000000');   // LinuxCNC keeps the space
    assert.equal(r.segments.length, 0);
  });

  test('program end', () => {
    assert.equal(run('G0 X1\nM2\n').ended, 'M2');
    assert.equal(run('G0 X1\nM30\n').ended, 'M30');
    assert.equal(run('%\nG0 X1\n%\n').ended, 'percent');
    assert.equal(run('G0 X1\n').errors[0].message, 'File ended with no percent sign (%) or program end (M2)');
  });
});

describe('motion, segments and time', () => {
  test('rapid and feed segments, run time', () => {
    const r = run('G20 G0 X1\nG1 X2 F60\nG4 P2\nM2\n');
    assert.deepEqual(r.segments.map((s) => s.type), ['rapid', 'feed']);
    nearArr(r.segments[1].start, [1, 0, 0]);
    nearArr(r.segments[1].end, [2, 0, 0]);
    assert.equal(r.segments[1].line, 2);
    near(r.time.rapid, 0.3);       // 1 in at the default 200 in/min
    near(r.time.feed, 1);          // 1 in at 60 in/min
    near(r.time.dwell, 2);
    near(r.time.total, 3.3);
    near(r.segments[1].t0, 0.3);
    near(r.segments[1].t1, 1.3);
  });

  test('helix: one arc segment with two turns', () => {
    const r = run('G20 G17 G2 X1 Y0 Z-1 I0.5 J0 P2 F10\nM2\n');
    const a = r.segments[0];
    assert.equal(a.type, 'arc');
    assert.equal(a.turns, -2);
    near(a.radius, 0.5);
    nearArr(a.end, [1, 0, -1]);
    nearArr(a.points[a.points.length - 1], [1, 0, -1]);
    near(a.length, Math.hypot(3 * Math.PI * 0.5, 1), 1e-9);   // half a circle plus one full turn
  });

  test('arcs in the XZ and YZ planes', () => {
    const r = run('G20 G18 G2 X1 Z0 I0.5 K0 F10\nG19 G3 Y1 Z0 J0.5 K0\nM2\n');
    assert.ok(r.ok, JSON.stringify(r.errors));
    for (const s of r.segments) {
      assert.equal(s.type, 'arc');
      for (const p of s.points) near(Math.hypot(...p.map((v, i) => v - s.center[i])), 0.5, 1e-9);
    }
  });

  test('G83 pecks and G98 / G99 retract', () => {
    const r = run('G20 G17 G0 X0 Y0 Z1\nG98 G83 X0 Y0 Z-1 R0.1 Q0.3 F10\nG99 G83 X1 Z-1 R0.1 Q0.3\nG80\nM2\n');
    assert.ok(r.ok, JSON.stringify(r.errors));
    const hole1 = r.segments.filter((s) => s.line === 2);
    const hole2 = r.segments.filter((s) => s.line === 3);
    // pecks to -0.2, -0.5, -0.8, -1.0
    assert.deepEqual(hole1.filter((s) => s.type === 'feed').map((s) => +s.end[2].toFixed(4)), [-0.2, -0.5, -0.8, -1]);
    near(hole1[hole1.length - 1].end[2], 1);     // G98: back to the initial Z
    near(hole2[hole2.length - 1].end[2], 0.1);   // G99: back to R
  });

  test('outputUnits mm and bounds', () => {
    const r = run('G20 G0 X1 Y2\nM2\n', { outputUnits: 'mm' });
    assert.equal(r.units, 'mm');
    nearArr(r.segments[0].end, [25.4, 50.8, 0]);
    nearArr(r.bounds.max, [25.4, 50.8, 0]);
  });

  test('G21 program on an inch machine', () => {
    const r = run('G21 G0 X25.4\nM2\n');
    nearArr(r.state.worldPosition, [1, 0, 0]);
    assert.equal(r.state.units, 'mm');
  });

  test('G10 L2 rotation turns the work coordinates', () => {
    const r = run('G20 G10 L2 P1 X1 R90\nG54 G0 X1 Y0\nM2\n');
    nearArr(r.segments[0].end, [1, 1, 0], 1e-12);
    near(r.state.rotation, 90);
  });

  test('tool length offset moves the tool tip, not the program position', () => {
    const r = run('G20 T3 M6 G43\nG0 Z0\nM2\n', { tools: { 3: { diameter: 0.25, zOffset: 1.5 } } });
    near(r.state.position.z, 0);
    near(r.state.worldPosition[2], 0);
    near(r.state.toolOffset.z, 1.5);
  });

  test('cutter comp outside a square keeps the tool radius from the edge', () => {
    // T1 of the default table: 0.125 in
    const r = run('G20 G17 G40 T1 M6\nG0 X-1 Y-1\nG41 D1 G1 X0 Y0 F10\nG1 X0 Y1\nX1\nY0\nX0\nG40 G0 X-1 Y-1\nM2\n');
    assert.ok(r.ok, JSON.stringify(r.errors));
    nearArr(r.bounds.max, [1.0625, 1.0625, 0]);
    // every feed point on the square sides is 0.0625 outside the square
    const cut = r.segments.filter((s) => s.type !== 'rapid' && s.line >= 4 && s.line <= 7);
    for (const s of cut) {
      for (const p of s.points || [s.end]) {
        const dx = Math.max(0 - p[0], 0, p[0] - 1);
        const dy = Math.max(0 - p[1], 0, p[1] - 1);
        near(Math.hypot(dx, dy), 0.0625, 1e-9);
      }
    }
  });

  test('cutter comp inside a square', () => {
    const r = run('G20 G17 G40 T1 M6\nG0 X0.5 Y0.5\nG41 D1 G1 X1 Y0.5 F10\nY1\nX0\nY0\nX1\nY0.5\nG40 G1 X0.5 Y0.5\nM2\n');
    assert.ok(r.ok, JSON.stringify(r.errors));
    // the cuts along the sides (lines 4-7) stay a tool radius inside the square
    const pts = r.segments.filter((s) => s.line >= 4 && s.line <= 7).flatMap((s) => [s.start, s.end]);
    for (const k of [0, 1]) {
      near(Math.min(...pts.map((p) => p[k])), 0.0625);
      near(Math.max(...pts.map((p) => p[k])), 0.9375);
    }
  });
});

describe('probing against the stock box', () => {
  test('G38.2 stops on the stock top and sets #5061-#5063, #5070', () => {
    const r = run('G20 G0 Z1\nG38.2 Z-1 F10\n#1 = #5063\n#2 = #5070\nM2\n');
    assert.ok(r.ok, JSON.stringify(r.errors));
    assert.equal(r.state.params[1] ?? 0, 0);
    assert.equal(r.state.params[2], 1);
    assert.equal(r.segments[1].type, 'probe');
    assert.equal(r.segments[1].tripped, true);
  });

  test('G38.3 without contact sets #5070 = 0, G38.2 without contact is an error', () => {
    const r = run('G20 G0 Z1\nG38.3 Z0.5 F10\n#1 = [#5070 + 10]\nM2\n');
    assert.equal(r.state.params[1], 10);
    const e = run('G20 G0 Z1\nG38.2 Z0.5 F10\nM2\n');
    assert.equal(e.errors[0].message, 'G38.2 move finished without making contact.');
  });

  test('custom stock box and probe tool radius', () => {
    const stock = { min: [0, 0, -1], max: [2, 2, 0] };
    const r = run('G20 T1 M6\nG0 X-1 Y1 Z-0.5\nG38.2 X1 F10\n#1 = #5061\nM2\n', { stock });
    near(r.state.params[1], -0.0625);   // stops a tool radius before the side at X0
  });
});

describe('messages and canon text', () => {
  test('MSG, DEBUG, PRINT, M0', () => {
    const r = run('(MSG,hello)\n#1 = 2\n(DEBUG,x=#1)\n(PRINT,p=#1)\nM0\nM2\n');
    assert.deepEqual(r.messages.map((m) => [m.type, m.text, m.line]), [
      ['message', 'hello', 1], ['debug', 'x=2.000000', 3], ['print', 'p=2.000000', 4], ['pause', 'M0', 5],
    ]);
  });

  test('toCanonText prints 4 decimals in rs274 style', () => {
    const t = toCanonText(run('G20 G0 X1.23456\nM2\n'));
    assert.match(t, /^ {4}\d N\.\.\.\.\. STRAIGHT_TRAVERSE\(1\.2346, 0\.0000, 0\.0000, 0\.0000, 0\.0000, 0\.0000\)$/m);
    assert.match(t, /ON_RESET\(\)\n$/);
  });

  test('result.canon is the call list', () => {
    const r = run('G20 G0 X1\nM2\n');
    const c = r.canon.find((x) => x.fn === 'STRAIGHT_TRAVERSE');
    assert.equal(c.args[0], 1);
    assert.equal(c.line, 1);
  });
});

describe('segment.top: the main-program line behind each move', () => {
  test('moves of the main program carry their own line; subroutine moves the call line', () => {
    const files = {
      'inner.ngc': 'o<inner> sub\nG1 X#1 F10\no<inner> endsub\n',
      'outer.ngc': 'o<outer> sub\nG0 Y1\no<inner> call [#1]\no<outer> endsub\n',
    };
    const r = run('G20\nG0 X0 Y0 Z0\no<outer> call [2]\n(comment)\no<inner> call [3]\nG0 Z1\nM2\n', { files });
    assert.ok(r.ok, JSON.stringify(r.errors));
    assert.deepEqual(r.segments.map((s) => [s.file, s.line, s.top]), [
      ['program.ngc', 2, 2], ['outer.ngc', 2, 3], ['inner.ngc', 2, 3], ['inner.ngc', 2, 5], ['program.ngc', 6, 6],
    ]);
  });

  test('sub defined in the main file, cutter comp queue and errors keep top', () => {
    const r = run([
      'G20', 'o<sq> sub', 'G1 X#1 F10', 'Y#1', 'X0', 'Y0', 'o<sq> endsub',
      'T1 M6', 'G0 X-1 Y-1', 'G41 G1 X0 Y0 F10', 'o<sq> call [1]', 'G40 G1 X-1 Y-1', 'M2',
    ].join('\n'));
    assert.ok(r.ok, JSON.stringify(r.errors));
    for (const s of r.segments) {
      if (s.line >= 3 && s.line <= 6) assert.equal(s.top, 11, `line ${s.line}`);
      else assert.equal(s.top, s.line, `line ${s.line}`);
    }
    const e = run('G20\no<bad> sub\n#1 = [1/0]\no<bad> endsub\nG0 X1\no<bad> call\nM2\n');
    assert.equal(e.errors[0].line, 3);
    assert.equal(e.errors[0].top, 6);
  });
});
