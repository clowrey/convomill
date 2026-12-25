// flashes.mjs FOLDER : looks through all pictures of a draft (film.mjs --draft 1) or of a film for flashes: a page that was half changed for a picture or two. Nobody sees what it was, only that it blinked.
// Says where, and ends with 1 when there is one. Tests: test_film.mjs.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath } from 'node:url';

/** steps: how much each picture differs from the one before it (mean of 0 to 255). A leap is far more than what moves round it; two within a quarter of a second are a flash. -> [[from, to], ...] */
export function flashesIn(steps, { least = 1.2, times = 4, near = 15 } = {}) {
  const leaps = steps.flatMap((v, i) => { const round = [i - 3, i - 2, i + 2, i + 3].map((k) => steps[k]).filter((x) => x !== undefined).sort((a, b) => a - b), usual = round[round.length >> 1] || 0; return v > least && v > times * usual ? [i] : []; });
  return leaps.flatMap((v, k) => (k && v - leaps[k - 1] <= near ? [[leaps[k - 1], v]] : []));
}
export function stepsOf(folder, w = 320, h = 180) {
  const list = fs.readdirSync(folder).filter((f) => /^\d{6}\.(png|jpg)$/.test(f)).sort(), at = list.map((f) => Number(f.slice(0, 6)));
  // (a draft leaves out most of a cut: what lies between two pictures that are not neighbours is no step)
  const told = path.join(os.tmpdir(), `flashes-${process.pid}.txt`);
  fs.writeFileSync(told, list.map((f) => `file '${path.resolve(folder, f)}'\nduration 0.04\n`).join(''));
  return new Promise((ok, no) => {
    const p = spawn('ffmpeg', ['-v', 'error', '-f', 'concat', '-safe', '0', '-i', told, '-fps_mode', 'passthrough', '-vf', `scale=${w}:${h}:flags=area,format=gray`, '-f', 'rawvideo', '-'], { stdio: ['ignore', 'pipe', 'inherit'] }), steps = [0], n = w * h;
    let rest = Buffer.alloc(0), was = null;
    p.stdout.on('data', (d) => { rest = Buffer.concat([rest, d]); while (rest.length >= n) { const now = rest.subarray(0, n); if (was) { let s = 0; for (let i = 0; i < n; i += 1) s += Math.abs(now[i] - was[i]); steps.push(at[steps.length] === at[steps.length - 1] + 1 ? s / n : 0); } was = Buffer.from(now); rest = rest.subarray(n); } });
    p.on('error', no); p.on('close', () => { fs.rmSync(told, { force: true }); ok({ at, steps: steps.slice(0, at.length) }); });
  });
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { at, steps } = await stepsOf(process.argv[2]), all = flashesIn(steps);
  for (const [a, b] of all) console.log(`a flash: pictures ${at[a]} to ${at[b] - 1} (${steps[a].toFixed(1)}, then ${steps[b].toFixed(1)})`);
  console.log(`${steps.length} pictures, ${all.length ? `${all.length} flashes` : 'no flash'}`);
  process.exit(all.length ? 1 : 0);
}
