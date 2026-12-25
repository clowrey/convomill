// fixtures.mjs - shared by engine.test.mjs and make_expected.mjs: run a fixture program through
// the engine the way linuxcnc/get-linuxcnc/rs274.sh runs it through LinuxCNC.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { simulate, toCanonText } from '../../../classic/gcode-engine/index.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const FIXTURES = path.join(HERE, 'fixtures');
export const SUBS = path.join(FIXTURES, 'subs');

export function fixtureNames() {
  return fs.readdirSync(FIXTURES).filter((f) => f.endsWith('.ngc')).map((f) => f.slice(0, -4)).sort();
}

// fixtures/errors.cases -> [{name, program}]
export function errorCases() {
  const text = fs.readFileSync(path.join(FIXTURES, 'errors.cases'), 'utf8').replace(/\r\n?/g, '\n');
  const out = [];
  let cur = null;
  for (const line of text.split('\n')) {
    const m = /^\(case\s+(\S+)\)\s*$/.exec(line);
    if (m) {
      cur = { name: m[1], lines: [] };
      out.push(cur);
    } else if (cur) cur.lines.push(line);
  }
  return out.map((c) => {
    while (c.lines.length && c.lines[c.lines.length - 1] === '') c.lines.pop();
    return { name: c.name, program: c.lines.join('\n') + '\n' };
  });
}

let subCache = null;
export function subFiles() {
  if (!subCache) {
    subCache = {};
    for (const f of fs.readdirSync(SUBS)) if (f.endsWith('.ngc')) subCache[f] = fs.readFileSync(path.join(SUBS, f), 'utf8');
  }
  return subCache;
}

// "(rs274: --startup "G21" --tools x.tbl)" on the first line -> extra rs274.sh arguments
export function rs274Options(text) {
  const m = /^\(rs274:\s*(.*)\)\s*$/.exec(text.split('\n')[0] || '');
  if (!m) return [];
  const out = [];
  for (const t of m[1].matchAll(/"([^"]*)"|(\S+)/g)) out.push(t[1] ?? t[2]);
  return out;
}

export function engineOptions(text, name) {
  const o = { files: subFiles(), standalone: true, fileName: name + '.ngc' };
  const extra = rs274Options(text);
  for (let i = 0; i < extra.length; i++) {
    if (extra[i] === '--startup') o.startupCode = extra[++i];
  }
  return o;
}

// LinuxCNC names files by their full path in some messages; the engine by the name it was given
export function normalizeMessage(msg) {
  return msg == null ? msg : msg.replace(/(?:\/[^\s/:]+)+\/([^\s/:]+\.ngc)/g, '$1');
}

export function runProgram(text, name, more = {}) {
  const result = simulate(text, { ...engineOptions(text, name), ...more });
  return { result, text: toCanonText(result), error: result.errors.length ? result.errors[0].message : null };
}

export function runFixture(name, more = {}) {
  return runProgram(fs.readFileSync(path.join(FIXTURES, name + '.ngc'), 'utf8'), name, more);
}
