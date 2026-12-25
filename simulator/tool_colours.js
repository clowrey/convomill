// tool_colours.js - which colour a tool has: in the list, on the time line, on its paths and on what it has cut. The tools of the open program get theirs one
// after the other as they come in, so that no two of them look the same as long as there are colours; by its number alone T10 and T22 would. Pure (test_tool_colours.mjs).

export const COLOURS = 12;
// places in the viewer's PALETTE, those that differ most first: the greens, the reds and the oranges stand far apart
const ORDER = [0, 1, 2, 4, 5, 3, 6, 9, 7, 11, 8, 10];
let slots = new Map();
/** the tools of a program, in the order they come in -> Map tool -> place in the palette */
export function slotsOf(tools) {
  const out = new Map();
  for (const t of tools) { const n = Math.abs(Number(t) || 0); if (n && !out.has(n)) out.set(n, ORDER[out.size % COLOURS]); }
  return out;
}
/** from now on the colours are for these */
export function useTools(tools) { slots = slotsOf(tools); }
export function slotOf(tool) { const n = Math.abs(Number(tool) || 0); return slots.get(n) ?? n % COLOURS; }
/** the tools of a program's moves, as they come */
export function toolsOf(segments) { const out = new Set(); for (const s of segments || []) if (s.tool) out.add(s.tool); return [...out]; }
