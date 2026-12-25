// part_noted.js - puts what the material needs (part_materials.js) into the notes of a program that was made: once, whichever way it was made. No page here.
import { edgeOf, toolUse } from './part_cam.js';
import { parseToolCommentProfile } from './tools/tool_comment.js';
import { materialNotes } from './speeds-and-feeds/part_materials.js';

/** out: what makeProgram() gives; o: what it was asked with. The materials without a line of their own change nothing */
export function noted(out, o) {
  const used = new Set((out.cuts || []).map((c) => c.tool));
  const tools = (o.tools || []).filter((t) => used.has(t.tool)).map((t) => ({ ...t, comment: t.comment || '', profile: t.profile || parseToolCommentProfile(t.comment, t.diameter) }));
  const notes = used.size ? materialNotes(o.material, tools.map((t) => ({ tool: t.tool, use: toolUse(t), hss: edgeOf(t) === 'hss' })), (o.machine || {}).coolant) : [];
  // (of several at once the first two lines say how many and how they are held)
  if (notes.length) out.warnings.splice(out.copies || out.nest ? 2 : 0, 0, ...notes);
  return out;
}
