#!/usr/bin/env node
// first_lines.mjs - can somebody find their way? Lists the files whose first line does not say what they do, and the folders without a README.   node for-developers/first_lines.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TOP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), SKIP = /^(\.git|__pycache__|node_modules|prebuilt|fixtures|films)$/;
const files = [], folders = [];
(function look(d) {
  for (const f of fs.readdirSync(path.join(TOP, d), { withFileTypes: true })) {
    if (SKIP.test(f.name)) continue;
    const at = d ? `${d}/${f.name}` : f.name;
    if (f.isDirectory()) { folders.push(at); look(at); } else files.push(at);
  }
}(''));
const said = (f) => {
  const lines = fs.readFileSync(path.join(TOP, f), 'utf8').split('\n').slice(0, 5).filter((l) => l.trim() && !l.startsWith('#!') && !/^(?:@?charset|#pragma|<!doctype|from __future__)/i.test(l));
  return /^\s*(?:\/\/|\/\*|#|r?"""|<!--|component)/.test(lines[0] || '');
};
const silent = files.filter((f) => /\.(m?js|py|sh|css|hal|comp)$/.test(f) && !/^examples\/parts\//.test(f) && !said(f));
// (the folders of tests stand like the code, and tests/README.md says it once)
const bare = folders.filter((d) => !fs.existsSync(path.join(TOP, d, 'README.md')) && !/^tests\/(page|planner|simulator|server|classic|online-copy)(\/|$)|^docs\/pictures$|\/tests(\/|$)/.test(d));
console.log(`${silent.length} files whose first line does not say what they do${silent.length ? `:\n  ${silent.join('\n  ')}` : ''}`);
console.log(`${bare.length} folders without a README${bare.length ? `:\n  ${bare.join('\n  ')}` : ''}`);
