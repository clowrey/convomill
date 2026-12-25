// served_moves.mjs - what the page's own service makes of a program's moves (served_moves.py), for tests in node.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./served_moves.py', import.meta.url));
/** the program as /api/program has it: {gcode, tool_changes, tool_table, workpiece, units, result: {segments, bounds}}; tools: T -> diameter in inches; null: there is no Python here */
export function served(text, tools = {}) {
  const r = spawnSync('python3', ['-B', script, JSON.stringify(tools)], { input: text, encoding: 'utf8', maxBuffer: 1e9 });
  if (r.error) return null;
  if (r.status) throw new Error(r.stderr);
  return { title: 'OLD.ngc', file: 'OLD.ngc', version: 1, origin: { from: ['gcode'] }, ...JSON.parse(r.stdout) };
}
/** where its cutting moves end: 'x y z' in inches, one behind the other, without places that come twice in a row */
export const ends = (p, digits = 3) => p.result.segments.filter((s) => s.type !== 'rapid').map((s) => s.end.map((v) => (Math.abs(v) < 0.5 * 10 ** -digits ? 0 : v).toFixed(digits)).join(' ')).filter((v, i, l) => v !== l[i - 1]);
