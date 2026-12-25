// photo_notes.js - what a part in Build keeps of a photo it was traced from: which of its numbers were read there, and where the picture lies under the plan. No page here (test_photo_shapes.mjs).
// A shape (and the plate) has a text `read`: "dia=0.25:0.2566 x=1.2:1.1987": the field, what it was given, what the photo said. A field whose number is another one now was typed: a typed number
// always wins, and nothing is said of a photo there any more.
//   readOf(s)            {field: {taken, raw}} of those that still are as they were read
//   noted(list)          such a text from [[field, taken, raw], ...]
//   remark(form, s, asked)   the line in the part's Python; '' when nothing is from a photo
//   askedOf(raw)         a photo whose size is still being asked, out of the browser's store, checked
//   photoOf(raw)         the photo of a form that comes from a script or the browser's store, checked; null: there is none
const PAIR = /^(\w{1,8})=([-+.\d]{1,14}):([-+.\d]{1,14})$/;
const all = (s) => Object.fromEntries(String((s && s.read) || '').split(' ').map((q) => q.match(PAIR)).filter(Boolean).map(([, key, taken, raw]) => [key, { taken, raw }]));
export function readOf(s) { const list = all(s); for (const [key, q] of Object.entries(list)) if (String(s[key] ?? '').trim() !== q.taken) delete list[key]; return list; }
export const noted = (list) => list.map(([key, taken, raw]) => `${key}=${taken}:${raw}`).join(' ');
/** the same in another unit; turn(text): a number there */
export const readIn = (s, turn) => noted(Object.entries(all(s)).map(([key, q]) => [key, turn(q.taken), turn(q.raw)]));
export function remark(s, asked) {
  const list = readOf(s), words = asked.filter((q) => list[q.key]).map((q) => `${q.name || 'its outline'} ${list[q.key].raw}`);
  if (!words.length) return s && s.path && /outline=1:1/.test(s.read || '') ? '# its outline was read from a photo, check it' : '';
  return `# read from a photo, check it: ${words.join(', ')}`;
}
const fine = (v, most = 1e6) => Number.isFinite(v) && Math.abs(v) <= most, spot = (p) => Array.isArray(p) && p.length === 2 && p.every((v) => fine(v));
export function photoOf(raw) {
  if (!raw || typeof raw !== 'object' || !/^[a-z0-9]{6,40}$/.test(raw.id || '') || !fine(raw.w) || !fine(raw.h) || !(raw.w > 0 && raw.h > 0)) return null;
  const n = (v, without = 0) => (fine(v) ? v : without), out = { id: raw.id, w: raw.w, h: raw.h, focal: n(raw.focal), how: ['line', 'sheet'].includes(raw.how) ? raw.how : '', at: spot(raw.at) ? raw.at : [0, 0], turn: n(raw.turn), fade: Math.min(1, Math.max(0, n(raw.fade, 0.75))), locked: !!raw.locked, off: !!raw.off, scale: raw.scale > 0.2 && raw.scale < 5 ? raw.scale : 1, keep: !!raw.keep };
  if (out.how === 'line') { if (!Array.isArray(raw.line) || raw.line.length !== 2 || !raw.line.every(spot) || !(raw.mm > 0)) out.how = ''; else Object.assign(out, { line: raw.line, mm: n(raw.mm) }); }
  if (out.how === 'sheet') { if (!Array.isArray(raw.quad) || raw.quad.length !== 4 || !raw.quad.every(spot) || !spot(raw.size) || !raw.size.every((v) => v > 0)) out.how = ''; else Object.assign(out, { quad: raw.quad, size: raw.size, sheet: /^\w{1,8}$/.test(raw.sheet || '') ? raw.sheet : 'own', bend: Math.max(-0.4, Math.min(0.4, n(raw.bend))), thick: Math.max(0, n(raw.thick)), own: raw.own === undefined ? n(raw.thick) > 0 : !!raw.own, far: Math.max(0, n(raw.far)) }); }
  return out;
}
/** a photo whose size was still being asked when the page went away, out of the browser's store, checked; null: there is none */
export function askedOf(raw) {
  const p = photoOf(raw), d = raw && raw.draft, text = (v) => (typeof v === 'string' ? v.slice(0, 40) : ''), all1 = (list, n) => (Array.isArray(list) && list.length === n && list.every(spot) ? list : null);
  if (!p || !d || typeof d !== 'object') return null;
  return { id: p.id, w: p.w, h: p.h, focal: p.focal, how: raw.how === 'line' ? 'line' : 'sheet', draft: { quad: all1(d.quad, 4), line: all1(d.line, 2), size: spot(d.size) ? d.size : null, sheet: /^\w{1,8}$/.test(d.sheet || '') ? d.sheet : '', own: Array.isArray(d.own) ? [text(d.own[0]), text(d.own[1])] : ['', ''], mm: text(d.mm), thick: text(d.thick), far: text(d.far), bend: fine(d.bend, 0.4) ? d.bend : 0, scale: d.scale > 0.2 && d.scale < 5 ? d.scale : 1, said: !!d.said, found: !!d.found } };
}
