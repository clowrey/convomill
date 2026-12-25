// next_undercut.js - the check of what is cut under a ledge (undercut_check.js) on the page: what it looks at, what the card says of it,
// and "Show me": the finished part from the slot's open end, the cutter where it is at that moment, and a red mark at the place.
import { checkUndercuts, judgeUndercut, undercutFaults, lookingAt } from '../../planner/check/undercut_check.js';
import { setupBefore } from '../../planner/part_geom.js';

/** ctx: {part, stage, program(), block(), words(n): a tool's comment, table(): the tool table's unit, len(v), mm(), leftOut(): names of the cuts left out, show(what)} */
export function createUndercut(ctx) {
  let of = [], found = null;
  /** the cutters the program moves, in inches, with their words */
  function toolsOf(p) {
    const used = new Set(((p.result || {}).segments || []).map((s) => String(s.tool)));
    return Object.entries(p.tool_table || {}).filter(([n]) => used.has(n)).map(([n, d]) => ({ tool: Number(n), diameter: Number(d) || 0, comment: ctx.words(Number(n)) || '', profile: (p.tool_profiles || {})[n] || {} }));
  }
  const wordsOf = (p) => (p ? JSON.stringify(toolsOf(p).map((t) => t.comment)) : '');
  /** what it finds for the program and the part that are there now; null: there is nothing to look at */
  function look() {
    const { part } = ctx, p = ctx.program(), key = [p, part.made, part.setupNow, part.placed, wordsOf(p)];
    if (of.length && key.every((v, i) => v === of[i])) return found;
    of = key;
    found = null;
    if (!p || !p.result || !part.made || !part.setupNow || !part.placed) return found;
    const b = ctx.block(), first = part.made.setups[0] === part.setupNow && !setupBefore(part.made, part.setupNow) && !(p.origin || {}).other_side;
    try { found = checkUndercuts({ res: part.made, setup: part.setupNow, segments: p.result.segments, tools: toolsOf(p), block: b && !b.estimated && first ? { min: b.min, max: b.max } : null, places: part.placed.copies || [[0, 0]] }); } catch (e) { console.warn('undercut:', e); found = { failed: true }; }         // (said on the card: nobody may take it for right)
    return found;
  }
  return {
    look,
    /** somebody has said something else about its cutters since it was looked at */
    get old() { const p = ctx.program(); return !!p && of[0] === p && of[4] !== wordsOf(p); },
    judge: (verdict) => judgeUndercut(verdict, look(), ctx.len, { mm: ctx.mm(), leftOut: ctx.leftOut(), table: ctx.table() }),
    /** what is wrong in words, to be corrected by the assistant; '' when nothing is */
    faults: () => undercutFaults(look(), ctx.len, ctx.mm(), ctx.leftOut()).filter((f) => f.kind !== 'out').map((f) => f.text).join('; '),
    /** brings it into view. f: verdict.under */
    async show(f) { await ctx.show('part'); ctx.stage.lookAt(f.at, { ...lookingAt(f), seg: f.i }); },
  };
}
