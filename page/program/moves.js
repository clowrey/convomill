// moves.js - the open program as the service sends it, /api/program?short=1, made what the page works with: a list of moves {index, type, start, end, line, tool,
// rpm, turns, feed_ipm, arc}. A long program has a million of them, and written out they are 150 MB; here they come in columns, a fifth of that
// (_short_moves() in long_work.py). Two moves that follow each other share the place between them, so they also take less memory. Nobody changes a move.
/** [[value, how many], ...] -> a function that gives them one after the other */
function each(runs) {
  let k = -1, left = 0, now;
  return () => { while (!left) { k += 1; [now, left] = runs[k]; } left -= 1; return now; };
}
export function movesOf(q) {
  const out = new Array(q.n), type = each(q.type), tool = each(q.tool), rpm = each(q.rpm), feed = each(q.feed), step = each(q.line), { end, turns, start, arc } = q;
  let was = null, line = 0;
  for (let i = 0; i < q.n; i += 1) {
    const to = [end[3 * i], end[3 * i + 1], end[3 * i + 2]], s = { index: i, type: type(), start: start[i] || was, end: to, line: line += step(), tool: tool() }, turn = rpm(), ipm = feed();
    if (turn !== null) { s.rpm = turn; s.turns = turns[i]; }
    if (ipm !== null) s.feed_ipm = ipm;
    if (arc[i]) s.arc = arc[i];
    out[i] = s;
    was = to;
  }
  return out;
}
/** the answer with its moves; the lines of G-code are made when somebody asks for them */
export function programOf(p) {
  if (p.result && p.result.short) { const { short, ...rest } = p.result; p.result = { ...rest, segments: movesOf(short) }; }
  if (p.lines === undefined && p.gcode !== undefined) {
    let lines = null;
    Object.defineProperty(p, 'lines', { enumerable: true, configurable: true, get() { return (lines ||= p.gcode.replace(/\r?\n$/, '').split(/\r?\n/).map((l) => l.trimEnd())); } });
  }
  return p;
}
