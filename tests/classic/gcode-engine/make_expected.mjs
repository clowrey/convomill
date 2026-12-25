#!/usr/bin/env node
// make_expected.mjs - golden files for the engine tests, made by LinuxCNC's own interpreter.
//
//   node tests/classic/gcode-engine/make_expected.mjs            check: engine vs rs274 for every fixture, show diffs
//   node tests/classic/gcode-engine/make_expected.mjs --write    also (re)write the golden files
//   node tests/classic/gcode-engine/make_expected.mjs NAME ...   only fixtures / error cases whose name contains NAME
//
// Fixtures: tests/classic/gcode-engine/fixtures/*.ngc run through linuxcnc/get-linuxcnc/rs274.sh with --subpath fixtures/subs.
// Its stdout becomes NAME.expected; when the interpreter stops with an error, the first stderr line
// (the message) becomes NAME.error. Error cases: fixtures/errors.cases holds many small programs,
// each after a "(case NAME)" line; their messages and canon output go to errors.expected.json.
// engine.test.mjs compares the engine with these files, so the tests run without WSL.
// Check `git diff` after --write: the files are LinuxCNC's word, not the engine's.
// All rs274 runs happen in one WSL call (bash on Linux). Needs linuxcnc/get-linuxcnc/setup-rs274.sh once.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import {
  runFixture, runProgram, fixtureNames, errorCases, FIXTURES, SUBS, rs274Options, normalizeMessage,
} from './fixtures.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../../..');
const argv = process.argv.slice(2);
const WRITE = argv.includes('--write');
const FILTERS = argv.filter((a) => !a.startsWith('-'));
const pick = (n) => !FILTERS.length || FILTERS.some((f) => n.includes(f));

const WIN = process.platform === 'win32';
function toWsl(p) {
  const m = /^([A-Za-z]):[\\/](.*)$/.exec(path.resolve(p));
  return m ? `/mnt/${m[1].toLowerCase()}/${m[2].replace(/\\/g, '/')}` : path.resolve(p);
}
const P = (p) => (WIN ? toWsl(p) : p);
const shq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

// jobs: [{id, file, extra}] -> {id: {rc, out, err}}; one bash process runs them all
function runAll(jobs) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mkexp-'));
  try {
    const lines = ['#!/bin/bash'];
    for (const j of jobs) {
      const args = [P(j.file), '--subpath', P(SUBS), ...j.extra].map(shq).join(' ');
      const o = P(path.join(dir, j.id));
      lines.push(`bash ${shq(P(path.join(REPO, 'linuxcnc/get-linuxcnc/rs274.sh')))} ${args} >${shq(o + '.out')} 2>${shq(o + '.err')}; echo $? >${shq(o + '.rc')}`);
    }
    const script = path.join(dir, 'run.sh');
    fs.writeFileSync(script, lines.join('\n') + '\n');
    const r = WIN
      ? spawnSync('wsl', ['-d', process.env.RS274_WSL_DISTRO || 'Ubuntu', '-e', 'bash', P(script)], { encoding: 'utf8', env: { ...process.env, MSYS_NO_PATHCONV: '1' } })
      : spawnSync('bash', [script], { encoding: 'utf8' });
    if (r.error) throw r.error;
    const res = {};
    for (const j of jobs) {
      const b = path.join(dir, j.id);
      res[j.id] = {
        rc: Number(fs.readFileSync(b + '.rc', 'utf8').trim()),
        out: fs.readFileSync(b + '.out', 'utf8'),
        err: fs.readFileSync(b + '.err', 'utf8'),
      };
    }
    return res;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function showDiff(a, b) {
  const al = a.split('\n');
  const bl = b.split('\n');
  const diffs = [];
  for (let i = 0; i < Math.max(al.length, bl.length); i++) if (al[i] !== bl[i]) diffs.push(i);
  for (const i of diffs.slice(0, 8)) console.log(`    ${i + 1}\n      rs274:  ${al[i] ?? '<none>'}\n      engine: ${bl[i] ?? '<none>'}`);
  return diffs.length;
}

const names = fixtureNames().filter(pick);
const cases = errorCases().filter((c) => pick(c.name));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mkexp-cases-'));
let bad = 0;
try {
  const jobs = names.map((n) => {
    const file = path.join(FIXTURES, n + '.ngc');
    return { id: 'f_' + n, file, extra: rs274Options(fs.readFileSync(file, 'utf8')) };
  });
  for (const c of cases) {
    const file = path.join(tmp, c.name + '.ngc');
    fs.writeFileSync(file, c.program);
    jobs.push({ id: 'c_' + c.name, file, extra: rs274Options(c.program) });
  }
  const res = runAll(jobs);

  for (const n of names) {
    const rs = res['f_' + n];
    if (rs.rc !== 0 && rs.rc !== 1) {
      console.log(`${n}: rs274 exit ${rs.rc}: ${rs.err.trim()}`);
      bad++;
      continue;
    }
    const errLine = rs.rc === 0 ? null : normalizeMessage(rs.err.split('\n')[0]);
    const js = runFixture(n);
    const same = rs.out === js.text && errLine === js.error;
    if (!same) bad++;
    console.log(`${n.padEnd(22)} ${String(rs.out.split('\n').length - 1).padStart(5)} lines  ${same ? 'same' : 'DIFFERENT'}${errLine ? '  (stops: ' + errLine + ')' : ''}`);
    if (errLine !== js.error) console.log(`    rs274 error:  ${errLine}\n    engine error: ${js.error}`);
    if (rs.out !== js.text) showDiff(rs.out, js.text);
    if (WRITE) {
      fs.writeFileSync(path.join(FIXTURES, n + '.expected'), rs.out);
      const ef = path.join(FIXTURES, n + '.error');
      if (errLine) fs.writeFileSync(ef, errLine + '\n');
      else fs.rmSync(ef, { force: true });
    }
  }

  const golden = {};
  let caseBad = 0;
  for (const c of cases) {
    const rs = res['c_' + c.name];
    const errLine = rs.rc === 0 ? null : normalizeMessage(rs.err.split('\n')[0]);
    golden[c.name] = { error: errLine, canon: rs.out };
    const js = runProgram(c.program, c.name);
    const same = errLine === js.error && rs.out === js.text;
    if (!same) {
      caseBad++;
      console.log(`case ${c.name}: ${errLine === js.error ? 'same message' : 'MESSAGE DIFFERS'}${rs.out === js.text ? '' : ', canon differs'}`);
      if (errLine !== js.error) console.log(`    rs274:  ${errLine}\n    engine: ${js.error}`);
      if (rs.out !== js.text) showDiff(rs.out, js.text);
    }
  }
  if (cases.length) console.log(`error cases: ${cases.length - caseBad}/${cases.length} same as rs274`);
  bad += caseBad;
  if (WRITE && cases.length) {
    const file = path.join(FIXTURES, 'errors.expected.json');
    const prev = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
    const all = FILTERS.length ? { ...prev, ...golden } : golden;
    fs.writeFileSync(file, JSON.stringify(all, null, 1) + '\n');
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(bad ? `${bad} difference(s) from rs274` : 'everything matches rs274');
process.exit(bad ? 1 : 0);
