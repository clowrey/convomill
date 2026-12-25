// measure_states.mjs - what each state of the machine costs the new page: its own time, and how much of the page it touches. The whole page runs in node against a
// demo service (tests/helpers/page_run.mjs), so this is without layout, painting and the 3D view, which only a browser has.
//
//   node measure_states.mjs [--letters 2000000]      a long program instead of the demo's
import { runPage, serveDemo } from '../tests/helpers/page_run.mjs';

const service = await serveDemo(...process.argv.slice(2)), p = await runPage(service), s = await service.state();
console.log(`${new Set(p.loaded).size} modules at the start`);
p.state(s);
await p.wait(() => p.asked.includes('GET /api/part') && globalThis.nextApp.stage.line.total, 60000);
await new Promise((r) => { setTimeout(r, 1500); });
console.log(`asked: ${[...new Set(p.asked)].filter((q) => q.includes('/api/')).map((q) => `${q.replace(/^GET (http:\/\/[^/]*)?/, '')} ${p.asked.filter((x) => x === q).length}`).join(', ')}`);
if (p.errors.length) console.log('errors:', p.errors.map(String));
function cost(name, of, n = 200) {
  for (let i = 0; i < 20; i += 1) p.state(of(i));
  p.touched();
  const t = performance.now();
  for (let i = 0; i < n; i += 1) p.state(of(i));
  const ms = (performance.now() - t) / n, all = p.touched(), by = new Map();
  for (const [e, what, v] of all) { const k = `${e.id || e.className || e.tagName}.${what}`; by.set(k, (by.get(k) || 0) + 1); void v; }
  console.log(`${name.padEnd(28)}${ms.toFixed(2).padStart(6)} ms ${(all.length / n).toFixed(1).padStart(6)} touches   ${[...by].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `${k} ${(v / n).toFixed(1)}`).join(', ')}`);
}
const at = (i) => ({ pos_work: [i / 10, 0, 0], pos_mach: [i / 10, 0, 0] });
cost('nothing new', () => ({ ...s }));
cost('it moves', (i) => ({ ...s, ...at(i) }));
cost('simulating', (i) => ({ ...s, line: 3 + (i >> 3), ngc_line: 10 + i, sim: { ...s.sim, on: true, active: true, pos: [i / 10, 0, 0], seg_idx: i, seg_t: 0.5, t_at: i, t_total: 100, run_id: 2 } }));
globalThis.nextApp.showView('machine');
cost('cutting, Machine is open', (i) => ({ ...s, ...at(i), interp: 'READING', backend: 'linuxcnc', line: 3 + (i >> 3), ngc_line: 10 + i, live_seg: { i, t: 0.5 } }));
service.end();
process.exit(0);
