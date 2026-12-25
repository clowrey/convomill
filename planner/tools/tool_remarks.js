// tool_remarks.js - what a program's own remarks say of its tools: what kind, how big, and whether the tool table has another one under that number. For any program that has remarks. Pure: no page.
import { takeApart, word } from '../read-program/gcode_lines.js';
import { toolUse, threadIn } from '../part_cam.js';
import { parseToolCommentProfile } from './tool_comment.js';
import { NUMBERS, LETTERS } from './drill_sizes.js';

export const NUM = '(?:\\d+[\\s-]+\\d+\\/\\d+|\\d+\\/\\d+|\\d*\\.\\d+|\\d+\\.?)';
export const value = (t) => String(t).trim().split(/[\s-]+/).reduce((n, p) => { const [a, b] = p.split('/'); return n + (b ? Number(a) / Number(b) : Number(a)); }, 0);
// numbers that are no diameter: of how many flutes, an angle, a corner, a length, another word of the program
const NOT_SIZE = new RegExp(`\\b(?:CR|R|RAD(?:IUS)?|CORNER\\s*RAD(?:IUS)?|TAPER|ZMIN|ZMAX|Z|LOC|OAL|LEN(?:GTH)?|FL|FLUTES?|H|S|F|RPM|OFFSET|STICK\\s*OUT|TIP|ANGLE|TOOL|T|NO)\\s*[:=#]?\\s*-?${NUM}|${NUM}\\s*-?\\s*(?:FL(?:UTES?|T)?\\b|TEETH|INSERTS?|DEG|°|LOC\\b|OAL\\b|TPI\\b|R\\b|RAD|RPM|SHANK|LONG|HOLES?\\b|OF\\b|(?:MM\\s*)?DEEP)`, 'gi');

/** the cutter's diameter in inches as its words say it, or 0; mm: the program is in millimetres, for a number without a unit */
export function sizeIn(words, mm = false) {
  const s = String(words || '').replace(/(\d),(\d)/g, '$1.$2').toUpperCase(), unit = (n, u) => (/^MM/.test(u || '') ? n / 25.4 : /^(?:"|IN)/.test(u || '') ? n : mm && !(n < 1 && /^\d*\.\d{3,}$/.test(String(n))) ? n / 25.4 : n);
  let m = new RegExp(`(?:\\b(?:D|DIA(?:METER)?)\\.?\\s*[=:]\\s*|\\bDIA(?:METER)?\\.?\\s+|[ØÖ]\\s*)(${NUM})\\s*(MM\\b|"|IN)?`).exec(s);
  if (m && value(m[1]) > 0) return unit(value(m[1]), m[2]);
  // (as the programs from here say it: 0.3125 5/16-18 TAP, 0.240 5/16 AND UP THREAD MILL: the first number is how wide it is, whatever comes behind it)
  if ((m = /^\s*(\d*\.\d{2,})\s+(?!MM\b|IN(?:CH)?\b|")\S.*\d/.exec(s)) && value(m[1]) > 0) return unit(value(m[1]), '');
  if (/\bBALL\b/.test(s) && (m = new RegExp(`\\bR\\s*(${NUM})\\s*(MM\\b)?`).exec(s)) && !new RegExp(NUM).test(s.replace(m[0], ''))) return 2 * unit(value(m[1]), m[2]);
  const tap = /\bTAP\b(?!\s*DRILL)/.test(s) && threadIn(s);
  if (tap) return tap.major;
  if ((m = /#\s*(\d{1,2})\b(?!\s*-)/.exec(s)) && /DRILL/.test(s) && NUMBERS[m[1] - 1]) return NUMBERS[m[1] - 1];
  if ((m = /\b(?:NO|NUMBER)\.?\s*(\d{1,2})\s+DRILL/.exec(s)) && NUMBERS[m[1] - 1]) return NUMBERS[m[1] - 1];
  if ((m = /(?:\bLETTER\s+([A-Z])\b|(?:^|\s)"?([A-Z])"?\s+DRILL)/.exec(s))) return LETTERS[(m[1] || m[2]).charCodeAt(0) - 65] || 0;
  const rest = s.replace(/\([^)]*\)/g, ' ').replace(NOT_SIZE, ' ');
  if ((m = new RegExp(`(?<![\\w./-])(${NUM})\\s*(MM\\b|"|IN(?:CH)?\\b)`).exec(rest))) return unit(value(m[1]), m[2]);
  if ((m = /(?<![\w./-])(\d+[\s-]+\d+\/\d+|\d+\/\d+)(?![\d/])/.exec(rest))) return value(m[1]);
  if ((m = /(?<![\w./-])(\d*\.\d+|\d+\.?)(?![\w/])/.exec(rest)) && value(m[1]) > 0) { const v = unit(value(m[1]), ''); return v < 8 ? v : 0; }
  return 0;
}
const CUTTER = /\b(?:end\s*-?\s*mill|endmill|\bem\b|drill|tap|ream|mill|cutter|spot|chamfer|c\s*'?sink|countersink|counterbore|c\s*'?bore|ball|bull|boring|engrav|v\s*-?\s*bit|saw|dovetail|router|bit|probe)/i;
/** a tool as the planner's own functions want it, out of words: {tool, diameter, comment, profile, use} */
export function asTool(tool, words, diameter) {
  const comment = String(words || '').toLowerCase().replace(/end\s?mill|endmill/g, 'end mill').replace(/\bc'?\s*sink\b/g, 'countersink').replace(/\bc'?\s*bore\b/g, 'counterbore').trim(), t = { tool, diameter, comment, profile: parseToolCommentProfile(comment, diameter) };
  return { ...t, use: toolUse(t) };
}
/** what the program's comments say of its tools: Map T -> {tool, words, d: inches or 0, use: '' when it is not told, line} */
export function toolsSaid(text, mm = false) {
  const lines = text.split('\n'), listed = new Map(), beside = new Map(), changes = [];
  const note = (l) => [...l.matchAll(/\(([^()]*(?:\([^()]*\)[^()]*)*)\)|;(.*)$/g)].map((m) => (m[1] ?? m[2]).trim()).filter(Boolean), tidy = (s) => s.replace(/^(?:[\s\-=:|,]|\.(?!\d))+|[\s\-=:|,.]+$/g, '').replace(/\s*\|\s*/g, ', ').replace(/\s+/g, ' ');
  let pending = 0;
  lines.forEach((l, i) => {
    if (!/[(;TM]/i.test(l)) return;
    for (const n of note(l)) { const m = /^(?:TOOL|T)\s*(?:NO\.?|NUMBER|#)?\s*[:=]?\s*0*(\d{1,4})\b(?!\s*[./]\s*\d)(.*)$/i.exec(n); if (m && /[a-z0-9]/i.test(m[2]) && !listed.has(+m[1])) listed.set(+m[1], { words: tidy(m[2]), line: i + 1 }); }
    // (LOAD 3IN FLY CUTTER IN T20)
    for (const n of note(l)) { const m = !/^DP N\d/.test(n) && /^(?:OP(?:ERATION)?\s*\d+\s*[:.\-]\s*)?(?:(?:LOAD|PUT|USE)\s+)?(.*?\S)\s*(?:\b(?:IN(?:TO)?|AS|IS)\b|[=:,\-])?\s*\bT(?:OOL)?\s*#?0*(\d{1,4})$/i.exec(n); if (m && CUTTER.test(m[1]) && !/\bT\s*\d/i.test(m[1]) && !listed.has(+m[2])) listed.set(+m[2], { words: tidy(m[1]), line: i + 1 }); }
    if (!/T\s*\d|M0*6(?!\d)/i.test(l)) return;
    const q = takeApart(l), t = word(q, 'T');
    if (t) pending = t.v;
    if (pending && (t || q.words.some((w) => w.a === 'M' && w.v === 6))) changes.push([i, pending]);
  });
  for (const [i, t] of changes) {
    // on its line, just before it or just after it
    const near = [...note(lines[i]), ...(i ? (takeApart(lines[i - 1]).words.length ? [] : note(lines[i - 1])) : []), ...(lines[i + 1] !== undefined && !takeApart(lines[i + 1]).words.length ? note(lines[i + 1]) : [])].map((n) => tidy(n.replace(/^(?:TOOL|T)\s*#?\s*\d+\b/i, ''))).filter((n) => CUTTER.test(n) || /\d\s*(?:mm|")|\bdia/i.test(n));
    if (near.length && !beside.has(t)) beside.set(t, { words: near[0], line: i + 1 });
  }
  const out = new Map();
  for (const t of new Set([...changes.map(([, n]) => n), ...listed.keys()])) {
    const [a, b] = [listed.get(t), beside.get(t)], best = a && (sizeIn(a.words, mm) || !b) ? a : b;
    if (!best) continue;
    const d = sizeIn(best.words, mm), both = CUTTER.test(best.words) || !a || !b ? best.words : `${best.words}, ${best === a ? b.words : a.words}`;
    // (3/4 BORING BAR - G5 FEED BORE, G2 CBORE: what comes behind the dash is what it does)
    const [name] = both.split(/\s-+\s/);
    out.set(t, { tool: t, words: both, d, use: asTool(t, CUTTER.test(name) ? name : both, d).use, line: best.line });
  }
  return out;
}

/** What somebody wrote himself of a tool in the middle of a remark, as in a conversational program: '(OP1: LOAD 3IN FLY CUTTER IN T20)', '(OP2: 1/4 HSS DRILL T3 PECK G3)': Map as toolsSaid()'s. Only
 *  where a size and the kind of cutter stand right before its number, and that number stands alone in the remark */
export function toolsInRemarks(text, mm = false) {
  const out = new Map();
  text.split('\n').forEach((l, i) => {
    const m = /^\(([^()]*)\)\s*$/.exec(l.trim()), all = m && !/^DP N/.test(m[1]) ? [...m[1].matchAll(/\bT\s*0*(\d{1,4})\b/g)] : [];
    if (all.length !== 1 || !all[0].index || out.has(+all[0][1])) return;
    const before = m[1].slice(0, all[0].index).replace(/\s+IN\s*$/i, '').replace(/^.*?[:;]\s*/, '').replace(/^\s*(?:LOAD|PUT|USE|WITH|INSERT|MOUNT)\s+/i, '').trim(), d = sizeIn(before, mm);
    if (d && CUTTER.test(before) && new RegExp(`^${NUM}`).test(before)) out.set(+all[0][1], { tool: +all[0][1], words: before, d, use: asTool(+all[0][1], before, d).use, line: i + 1 });
  });
  return out;
}

const same = (a, b) => Math.abs(a - b) <= Math.max(0.0015, 0.004 * a);
// kinds that may stand in for each other without a word: what differs more is said
const alike = (a, b) => !a || !b || a === b || [['mill', 'rougher', 'insert', 'face'], ['spot', 'chamfer'], ['bull', 'mill']].some((q) => q.includes(a) && q.includes(b));
export const USE_WORDS = { mill: 'end mill', ball: 'ball end mill', bull: 'end mill with a corner radius', drill: 'drill', tap: 'tap', ream: 'reamer', spot: 'spot drill', chamfer: 'chamfer mill', face: 'face mill', insert: 'mill with inserts', boring: 'boring bar', threadmill: 'thread mill', counterbore: 'counterbore', undercut: 'T-slot or key seat cutter', dovetail: 'dovetail cutter', engrave: 'engraving bit', rougher: 'roughing end mill', probe: 'probe', round: 'corner rounding mill' };
/**
 * The program's tools beside the shop's. used: [T], said: toolsSaid()'s, table: [{tool, diameter: inches, comment}], out: numbers that are not in the shop, here: those at hand
 * -> [{tool, said: {words, d, use} or null, here: the table's row or null, state: 'size' another diameter | 'kind' another kind | 'gone' not in the table or not in the shop | 'bare' in the table without a diameter |
 *     'unsaid' the program says nothing of it | 'same', fits: [other tools of the table that are what the program wants, the ones at hand first]}]
 */
export function besideTable(used, said, table, { out = [], here = [] } = {}) {
  const rows = new Map(table.map((t) => [t.tool, t])), whole = (t) => ({ ...t, profile: t.profile || parseToolCommentProfile(t.comment, t.diameter) });
  return used.map((n) => {
    const s = said.get(n) || null, row = rows.get(n) || null, use = row ? toolUse(whole(row)) : '', d = s ? s.d : 0;
    const state = !row || out.includes(n) ? 'gone' : !(row.diameter > 0) ? 'bare' : !s || !(d || s.use) ? 'unsaid' : d && !same(d, row.diameter) ? 'size' : !alike(s.use, use) ? 'kind' : 'same';
    const fits = d ? table.filter((t) => t.tool !== n && !used.includes(t.tool) && !out.includes(t.tool) && t.diameter > 0 && same(d, t.diameter) && s.use && toolUse(whole(t)) === s.use).sort((a, b) => here.includes(b.tool) - here.includes(a.tool) || Math.abs(a.diameter - d) - Math.abs(b.diameter - d) || a.tool - b.tool) : [];
    return { tool: n, said: s, here: row, use, state, fits: state === 'same' || state === 'unsaid' ? [] : fits };
  });
}
/** what the program's own words name otherwise than the tool table does, for a program that was not planned here: ['T20 is another size here. ...']; size(inches): in words */
export const otherThanSaid = (used, text, table, size, mm = false) => besideTable(used, new Map([...toolsInRemarks(text, mm), ...toolsSaid(text, mm)]), table).filter((r) => r.state === 'size' || r.state === 'kind').map((r) => rowWords(r, size));
/** 'a 1/4 ball end mill', 'an end mill', 'an 8 mm drill' */
const one = (t) => `${/^(?:[aeio]|8|1[18](?![\d/]))/.test(t) ? 'an' : 'a'} ${t}`;
export function rowWords(r, size) {
  const s = r.said, wants = s ? [s.words, s.d ? size(s.d) : ''].filter(Boolean).join(', ') : '', has = r.here ? `${String(r.here.comment || '').replace(/\[[^\]]*\]/g, '').replace(/,? *sim tool.*$/i, '').trim() || 'a tool without a name'}, ${size(r.here.diameter)}` : '';
  return {
    size: `T${r.tool} is another size here. The program was made for ${wants}; T${r.tool} in your tool table is ${has}. Do not cut with that one.`,
    kind: `The program says T${r.tool} is ${one(s ? s.words.split(/\s-+\s|,/)[0].toLowerCase() : 'another tool')}. In your tool table it is ${s && ['ball', 'bull'].includes(s.use) && ['mill', 'rougher'].includes(r.use) ? 'a flat one' : one(USE_WORDS[r.use] || 'another tool')}: ${has}.`,
    gone: `T${r.tool} is not in ${r.here ? 'the shop' : 'your tool table'}${wants ? `. The program was made for ${wants}` : ', and the program does not say what it is'}.`,
    bare: `T${r.tool} has no diameter in your tool table${wants ? `. The program was made for ${wants}` : ''}.`,
    unsaid: `T${r.tool}: the program does not say what it is. Here it is ${has}. Is that what it was made for?`,
    same: `T${r.tool}: ${wants}, as in your tool table.`,
  }[r.state];
}
