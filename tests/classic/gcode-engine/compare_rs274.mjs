#!/usr/bin/env node
// compare_rs274.mjs - run the subroutine tests in tests/linuxcnc/subroutines through the JS engine and through
// LinuxCNC's own interpreter (linuxcnc/get-linuxcnc/rs274.sh) and compare the results.
//
//   node tests/classic/gcode-engine/compare_rs274.mjs [-v] [--no-rs274] [NAME-FILTER ...]
//
// Valid programs (tests/ngc/test_*.ngc, not *_aborts): every motion call (STRAIGHT_TRAVERSE,
// STRAIGHT_FEED, ARC_FEED, STRAIGHT_PROBE, RIGID_TAP) must match rs274's in order, each number
// within 1e-4 (the engine's unrounded value against rs274's 4-decimal print). The whole canon
// listing (counters and N column dropped) is compared too and its differing lines are counted.
// Abort programs (*_aborts.ngc): each case runs on its own (preamble + case + M2, like
// tests/linuxcnc/subroutines/check_ngc.py); the engine must stop with the `(abort, dp_...)` message, containing the
// case's expect=WORD, before any motion in the case, and with the same text rs274 prints.
// `(check_ngc: tools=FILE)` in a preamble or `tools=FILE` on an abort case selects a tool table
// from tests/linuxcnc/subroutines (read as inches, like rs274.sh does).
//
// rs274 runs through `wsl -d Ubuntu -e bash linuxcnc/get-linuxcnc/rs274.sh` on Windows and `bash linuxcnc/get-linuxcnc/rs274.sh`
// elsewhere (linuxcnc/get-linuxcnc/setup-rs274.sh must have been run once). --no-rs274 skips it: only the abort
// checks of the engine run. Exit status 0 when every check passes.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { simulate, toCanonText } from '../../../classic/gcode-engine/index.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../../..');
const TESTS = path.join(REPO, 'tests/linuxcnc/subroutines');
const NGC = path.join(REPO, 'linuxcnc/subroutines');
const TOL = 1e-4 + 1e-9;
const MOTION = new Set(['STRAIGHT_TRAVERSE', 'STRAIGHT_FEED', 'ARC_FEED', 'STRAIGHT_PROBE', 'RIGID_TAP']);
const PRINTED_ARGS = { RIGID_TAP: 3 }; // rs274 prints x y z, not the scale

const argv = process.argv.slice(2);
const VERBOSE = argv.includes('-v');
const NO_RS274 = argv.includes('--no-rs274');
const FILTERS = argv.filter((a) => !a.startsWith('-'));

// ------------------------------------------------------------------ inputs

function readText(p) {
  return fs.readFileSync(p, 'utf8').replace(/\r\n?/g, '\n');
}

function subFiles() {
  const files = {};
  for (const f of fs.readdirSync(NGC)) if (f.endsWith('.ngc')) files[f] = readText(path.join(NGC, f));
  return files;
}

// LinuxCNC tool table file -> engine tool table ({n: {diameter, zOffset, ...}})
function readToolTable(p) {
  const tools = {};
  for (const raw of readText(p).split('\n')) {
    const line = raw.replace(/;.*$/, '').trim();
    if (!line) continue;
    const e = {};
    let t = null;
    for (const m of line.matchAll(/([A-Za-z])\s*([-+]?[\d.]+)/g)) {
      const k = m[1].toUpperCase();
      const v = Number(m[2]);
      if (k === 'T') t = v;
      else if (k === 'P') e.pocket = v;
      else if (k === 'D') e.diameter = v;
      else if ('XYZABCUVW'.includes(k)) e[k.toLowerCase() + 'Offset'] = v;
      else if (k === 'I') e.frontangle = v;
      else if (k === 'J') e.backangle = v;
      else if (k === 'Q') e.orientation = v;
    }
    if (t !== null) tools[t] = e;
  }
  return tools;
}

function toolsOption(lines) {
  for (const ln of lines) {
    const m = /\(check_ngc:\s*tools=(\S+?)\)/.exec(ln);
    if (m) return m[1];
  }
  return null;
}

// same split as check_ngc.py parse_source: preamble, then cases started by "(DEBUG, case NAME ...)"
const MARK_RE = /^\s*\(debug,\s*case\s+(\S+)(.*)\)\s*$/i;
function parseSource(text) {
  const pre = [];
  const cases = [];
  let cur = null;
  for (const ln of text.split('\n')) {
    const m = MARK_RE.exec(ln);
    if (m) {
      const opts = Object.fromEntries([...m[2].matchAll(/(\w+)=(\S+)/g)].map((x) => [x[1], x[2]]));
      cur = { name: m[1], opts, block: [ln] };
      cases.push(cur);
      continue;
    }
    if (!cur) {
      pre.push(ln);
      continue;
    }
    if (/^\s*M2\b/i.test(ln)) {
      cur = null;
      continue;
    }
    cur.block.push(ln);
  }
  return { pre, cases };
}

// ------------------------------------------------------------------ rs274

function toWsl(p) {
  const abs = path.resolve(p);
  const m = /^([A-Za-z]):[\\/](.*)$/.exec(abs);
  return m ? `/mnt/${m[1].toLowerCase()}/${m[2].replace(/\\/g, '/')}` : abs;
}

function runRs274(programPath, toolsFile) {
  const script = path.join(REPO, 'linuxcnc/get-linuxcnc/rs274.sh');
  const win = process.platform === 'win32';
  const P = (p) => (win ? toWsl(p) : p);
  const args = [P(script), P(programPath), '--subpath', P(NGC)];
  if (toolsFile) args.push('--tools', P(toolsFile));
  const cmd = win ? 'wsl' : 'bash';
  const full = win ? ['-d', process.env.RS274_WSL_DISTRO || 'Ubuntu', '-e', 'bash', ...args] : args;
  const r = spawnSync(cmd, full, { encoding: 'utf8', env: { ...process.env, MSYS_NO_PATHCONV: '1' }, maxBuffer: 1 << 28 });
  if (r.error) throw r.error;
  return { rc: r.status, out: r.stdout || '', err: r.stderr || '' };
}

// ------------------------------------------------------------------ canon text

const PREFIX_RE = /^\s*\d+ N\S*\s+/;
const CALL_RE = /^([A-Z_0-9]+)\((.*)\)$/;

function bodies(text) {
  return text.split('\n').filter((l) => l.trim()).map((l) => l.replace(PREFIX_RE, ''));
}

function numbers(argText) {
  return argText.split(/[,\s]+/).filter(Boolean).map(Number).filter((v) => !Number.isNaN(v));
}

function rsMotions(lines) {
  const out = [];
  lines.forEach((b, i) => {
    const m = CALL_RE.exec(b);
    if (m && MOTION.has(m[1])) out.push({ fn: m[1], nums: numbers(m[2]), text: b, idx: i });
  });
  return out;
}

function engineMotions(result) {
  const out = [];
  for (const c of result.canon) {
    if (!MOTION.has(c.fn)) continue;
    const nums = c.args.filter((v) => typeof v === 'number');
    out.push({ fn: c.fn, nums: PRINTED_ARGS[c.fn] ? nums.slice(0, PRINTED_ARGS[c.fn]) : nums, call: c });
  }
  return out;
}

// ------------------------------------------------------------------ checks

const fails = [];
let checks = 0;
function check(cond, what) {
  checks++;
  if (!cond) fails.push(what);
  return cond;
}

function engineOptions(files, toolsName, fileName) {
  const o = { files, fileName, probe: 'rs274' };
  if (toolsName) {
    o.tools = readToolTable(path.join(TESTS, toolsName));
    o.defaultTools = false;
  }
  return o;
}

function compareValid(file, files) {
  const p = path.join(TESTS, file);
  const text = readText(p);
  const { pre } = parseSource(text);
  const toolsName = toolsOption(pre);
  const res = simulate(text, engineOptions(files, toolsName, file));
  const summary = { file, motions: 0, maxErr: 0, textDiff: 0, textLines: 0 };
  check(res.ok, `${file}: engine error: ${res.errors.map((e) => `${e.file}:${e.line} ${e.message}`).join('; ')}`);
  if (NO_RS274) return summary;
  const rs = runRs274(p, toolsName ? path.join(TESTS, toolsName) : null);
  if (!check(rs.rc === 0, `${file}: rs274 exit ${rs.rc}: ${rs.err.trim().slice(0, 300)}`)) return summary;

  const rsLines = bodies(rs.out);
  const jsLines = bodies(toCanonText(res));
  const a = rsMotions(rsLines);
  const b = engineMotions(res);
  summary.motions = a.length;
  check(a.length === b.length, `${file}: ${b.length} engine motions, rs274 has ${a.length}`);
  let bad = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const x = a[i];
    const y = b[i];
    let ok = x.fn === y.fn && x.nums.length === y.nums.length;
    if (ok) {
      for (let k = 0; k < x.nums.length; k++) {
        const e = Math.abs(x.nums[k] - y.nums[k]);
        if (e > summary.maxErr) summary.maxErr = e;
        if (!(e <= TOL)) ok = false;
      }
    }
    if (!ok) {
      bad++;
      if (bad <= 5) {
        const c = y.call;
        check(false, `${file}: motion ${i + 1} differs\n    rs274:  ${x.text}\n    engine: ${jsLines[res.canon.indexOf(c)]}  (${c.file}:${c.line})`);
      }
    }
  }
  if (bad > 5) check(false, `${file}: ${bad - 5} more motions differ`);
  if (bad === 0) checks++;

  // whole listing, line by line
  const n = Math.max(rsLines.length, jsLines.length);
  summary.textLines = rsLines.length;
  const diffs = [];
  for (let i = 0; i < n; i++) if (rsLines[i] !== jsLines[i]) diffs.push(i);
  summary.textDiff = diffs.length;
  if (diffs.length && VERBOSE) {
    console.log(`  ${file}: ${diffs.length} canon lines differ; first:`);
    for (const i of diffs.slice(0, 5)) console.log(`    ${i + 1}\n      rs274:  ${rsLines[i] ?? '<none>'}\n      engine: ${jsLines[i] ?? '<none>'}`);
  }
  return summary;
}

function compareAborts(file, files) {
  const p = path.join(TESTS, file);
  const { pre, cases } = parseSource(readText(p));
  const rows = [];
  for (const c of cases) {
    const label = `${file}:${c.name}`;
    const program = [...pre, ...c.block, 'M2', ''].join('\n');
    const toolsName = c.opts.tools || toolsOption(pre);
    const res = simulate(program, engineOptions(files, toolsName, `${c.name}.ngc`));
    const msg = res.errors.length ? res.errors[0].message : '';
    let ok = check(!res.ok && /dp_/.test(msg), `${label}: expected an abort, got ${res.ok ? 'no error' : msg}`);
    if (ok && c.opts.expect) {
      ok = check(msg.includes(c.opts.expect.replace(/_/g, ' ')), `${label}: abort message lacks '${c.opts.expect}': ${msg}`) && ok;
    }
    // no motion inside the case before the abort
    const startIdx = res.canon.findIndex((k) => k.fn === 'MESSAGE' && /case\s+/i.test(k.args[0]) && k.args[0].includes(c.name));
    const moved = res.canon.slice(startIdx < 0 ? 0 : startIdx).some((k) => MOTION.has(k.fn));
    ok = check(!moved, `${label}: engine moved before aborting`) && ok;
    let rsMsg = null;
    if (!NO_RS274) {
      const tmp = path.join(os.tmpdir(), `cmp_rs274_${process.pid}_${c.name}.ngc`);
      fs.writeFileSync(tmp, program);
      try {
        const rs = runRs274(tmp, toolsName ? path.join(TESTS, toolsName) : null);
        rsMsg = rs.err.split('\n').find((l) => /dp_/.test(l) && !l.startsWith('rs274.sh:')) || rs.err.trim();
        ok = check(rs.rc === 1 && rs.err.includes(msg.trim()), `${label}: rs274 exit ${rs.rc}, its message '${rsMsg.trim()}' vs engine '${msg}'`) && ok;
      } finally {
        fs.rmSync(tmp, { force: true });
      }
    }
    rows.push({ label, ok, msg });
    if (VERBOSE) console.log(`  ${label.padEnd(48)} ${ok ? 'ok' : 'FAIL'}  ${msg}`);
  }
  return rows;
}

// ------------------------------------------------------------------ main

const files = subFiles();
const all = fs.readdirSync(TESTS).filter((f) => /^test_.*\.ngc$/.test(f)).sort();
const chosen = all.filter((f) => !FILTERS.length || FILTERS.some((x) => f.includes(x)));
const t0 = Date.now();
const summaries = [];
const abortRows = [];
for (const f of chosen) {
  if (f.endsWith('_aborts.ngc')) abortRows.push(...compareAborts(f, files));
  else {
    const s = compareValid(f, files);
    summaries.push(s);
    if (!NO_RS274) {
      console.log(`${f.padEnd(32)} motions ${String(s.motions).padStart(5)}  max |err| ${s.maxErr.toExponential(1)}  canon lines ${s.textLines}, differing ${s.textDiff}`);
    }
  }
}
const abortOk = abortRows.filter((r) => r.ok).length;
if (abortRows.length) console.log(`abort cases: ${abortOk}/${abortRows.length} raise the expected message${NO_RS274 ? '' : ' (same text as rs274)'}`);
for (const f of fails) console.log('FAIL ' + f);
console.log(`${checks - fails.length}/${checks} checks passed in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
process.exit(fails.length ? 1 : 0);
