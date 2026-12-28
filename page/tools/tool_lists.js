// tool_lists.js - a shop's own list of tools, brought in from a file: a tool table (tool.tbl), a spreadsheet saved as CSV, or the tool
// library of a CAM program (.json, or .tools, which is that one zipped). What comes out is what the tool table wants: a number, a diameter
// in the table's own unit, and words the planner can choose by ("1/2 end mill, 3 flute, carbide, 1.25 loc"). A tool that can't be said in
// such words is left out, and said to be: a tool that is taken for another one breaks.
import { splitLengths, withLengths } from '../../planner/tools/part_reach.js';
import { NUMBERS, LETTERS } from '../../planner/tools/drill_sizes.js';

const MOST = 900;                    // tools of one list that can all get a number in the tool table
const LONG = 20000;                  // and of one that goes into the library (tool_levels.py)
const num = (v) => { const m = String(v ?? '').trim().replace(/^[\u00d8\u00f8]\s*/, '').replace(/\s*(?:"|in\.?|inch(?:es)?|mm)$/i, '').replace(/^(\d*),(\d+)$/, '$1.$2').match(/^(?:(\d+)[\s-]+)?(\d*\.?\d+)(?:\/(\d+))?$/); return m && (!m[1] || m[3]) ? (Number(m[1]) || 0) + Number(m[2]) / (Number(m[3]) || 1) : 0; };
const short = (v, n = 4) => String(+v.toFixed(n));
/** 0.5: "1/2", 1.25: "1 1/4", 0.201: "0.201"; mm: "6 mm" */
export function sizeWords(v, mm) {
  if (mm) return `${short(v, 3)} mm`;
  const n = Math.round(v * 64), whole = Math.floor(n / 64);
  if (n < 1 || Math.abs(v * 64 - n) > 0.0064) return short(v);
  let [a, b] = [n % 64, 64];
  while (a && a % 2 === 0) { a /= 2; b /= 2; }
  return a ? `${whole ? `${whole} ` : ''}${a}/${b}` : `${whole} in`;
}
const clean = (s) => String(s ?? '').replace(/[\r\n\t;]+/g, ' ').replace(/[^\x20-\x7e\u00b0\u00c0-\u024f]/g, '').replace(/\s{2,}/g, ' ').trim().slice(0, 160);

const SAID = /(?<![\d.\/-])((?:\d+[\s-]+)?\d+\/\d+|\d*\.?\d+(?=\s*(?:mm\b|in\b|inch|")))\s*(mm\b)?/gi;
/** is a width in millimetres, by the size its own words say ("1/2 end mill", "6 mm drill")? null: no size in them goes with it */
function inMm(words, d) {
  const near = (a, b) => Math.abs(a / b - 1) < 0.02;
  for (const [, n, mm] of String(words).matchAll(SAID)) { const s = num(n) / (mm ? 25.4 : 1); if (near(d, s)) return false; if (near(d / 25.4, s)) return true; }
  return null;
}
/** ... and by what those of the others say, for one that says nothing */
const mostMm = (list) => { const [yes, no] = [true, false].map((w) => list.filter((q) => q === w).length); return yes === no ? null : yes > no; };

// ---------------------------------------------------------------- a tool table
/** how wide a tool is by its own words, for a line of the table that has no D: {d, mm}; null: they don't say one size, or not surely */
function widthSaid(words) {
  const first = [...String(words).matchAll(SAID)][0], drill = /^\s*(?:(?:#|no\.?\s*)(\d{1,2})|([a-z]))\s+(?:\w+\s+)?drill/i.exec(words);
  if (drill) { const d = drill[1] ? NUMBERS[drill[1] - 1] : LETTERS[drill[2].toUpperCase().charCodeAt(0) - 65]; if (d) return { d, mm: false }; }
  return first && num(first[1]) > 0 ? { d: num(first[1]), mm: !!first[2] } : null;
}
/** The numbers stay those of the machine: a tool that can't have its own here is left out, never given another */
function fromTable(text, mm) {
  const tools = [], left = [], guessed = [], seen = new Set();
  for (const line of text.split(/\r?\n/)) {
    const [body, ...rest] = line.split(';'), words = body.toUpperCase();
    const t = words.match(/(?:^|\s)T\s*(\d+)(?=\s|$)/), d = words.match(/(?:^|\s)D\s*([+-]?\d*\.?\d+)/), p = words.match(/(?:^|\s)P\s*(\d+)(?=\s|$)/);
    if (!t || !Number(t[1])) continue;                 // (T0 is the empty spindle)
    const no = Number(t[1]), comment = clean(rest.join(' ')), pocket = p ? Number(p[1]) : undefined, said1 = d && Number(d[1]) > 0 ? null : widthSaid(comment);
    if (seen.has(no)) { left.push(`T${no}: it is in the table twice, and the first one counts`); continue; }
    if (!said1 && (!d || !(Number(d[1]) > 0))) { left.push(`T${no}: no diameter`); continue; }
    seen.add(no);
    if (said1) guessed.push(`T${no} ${sizeWords(said1.d, said1.mm)}`);
    tools.push({ tool: no, pocket, d: said1 ? said1.d : Number(d[1]), comment, ...(said1 ? { mm: said1.mm } : {}) });
  }
  // the file doesn't say its unit, but the words of its tools do; without them: cutters over 1 1/2 in are rare, those over 1.5 mm are not
  const said = tools.map((t) => t.mm ?? inMm(t.comment, t.d)), wide = tools.filter((t) => t.d > 1.5).length, most = mostMm(said) ?? (wide > tools.length / 2 || (mm && tools.some((t) => t.d > 4)));
  return { tools: tools.map((t, i) => ({ ...t, mm: said[i] ?? most })), left, guessed, table: true };
}

// ---------------------------------------------------------------- a spreadsheet
function rowsOf(text) {
  const first = text.split(/\r?\n/).find((l) => l.trim()) || '', by = [';', '\t', ','].reduce((a, b) => (first.split(b).length > first.split(a).length ? b : a));
  const rows = [[]];
  let cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else if (c === '"' && !cell.trim()) { quoted = true; cell = ''; } else if (c === by) { rows.at(-1).push(cell); cell = ''; } else if (c === '\n') { rows.at(-1).push(cell.replace(/\r$/, '')); cell = ''; rows.push([]); } else cell += c;
  }
  rows.at(-1).push(cell);
  return rows.filter((r) => r.some((c) => c.trim()));
}
// (the surest name of a thing first: "T#" before "#", "Diameter" before "D"; the third: what has to stand in every cell of it)
const COLUMNS = [
  ['no', /^t(?:ool)?\s*(?:#|n[ro]\.?|num(?:ber)?|id)$/], ['no', /^t$/], ['no', /^tool$/, /^t?\s*\d{1,3}$/i], ['no', /^(?:#|n[ro]\.?|number|id)$/], ['no', /^(?:pos(?:ition)?|(?:tool\s*)?(?:slot|pocket))$/],
  ['unit', /^units?$/], ['flutes', /^(?:(?:no\.?|number) of )?(?:flutes?|teeth|nof)$/], ['flutes', /^z$/, /^(?:\d|1[0-2])$/],
  ['edge', /flute length|length of cut|cutting length|edge length|\bloc\b|^edges?$|^flute len/], ['shank', /shank|shaft/],
  ['corner', /corner|nose rad/], ['angle', /^(?:(?:point|tip|nose|included|cutting|cone|drill(?: point)?)\s*)?angle$/], ['made', /material|made of|grade/],
  ['d', /^(?:dia\.?|diameter|(?:tool|cutter|cutting|mill) dia(?:meter)?\.?)$/], ['d', /^(?:d|dc|\u00f8)$/],
  ['kind', /^(?:type|kind|tool type)$/], ['words', /^(?:tool|name|what it is|desc(?:ription)?|comments?|tool (?:name|desc(?:ription)?)|title)$/]];
function fromSheet(text, mm) {
  const rows = rowsOf(text), at = rows.slice(0, 5).findIndex((r) => r.length > 1 && columns(r).d);
  if (at < 0) return { error: 'Its first line should say what is in each column, such as: Number, What it is, Diameter, Edges, Shank' };
  const all = rows.slice(at + 1), col = columns(rows[at], all), tools = [], left = [], unread = [];
  if (!col.words && !col.kind) return { error: 'It has no column that says what each tool is: call it "What it is", with words such as "1/2 end mill, 3 flute, carbide"' };
  const cell = (r, k) => (col[k] ? String(r[col[k].i] ?? '').trim() : ''), nameOf = (r) => { const [kind, words] = [clean(cell(r, 'kind')), clean(cell(r, 'words'))]; return [kind && !words.toLowerCase().includes(kind.toLowerCase()) ? kind : '', words].filter(Boolean).join(', '); };
  const most = mostMm(all.map((r) => inMm(nameOf(r), num(cell(r, 'd')))));
  for (const r of all) {
    const of = (k) => cell(r, k), name = nameOf(r), d = num(of('d')), no = parseInt(of('no').replace(/^T/i, ''), 10) || 0;
    // the unit: what its words say, what its own cell says, what the sheet says, what the words of most others say, the table's
    const own1 = /mm\s*$/i.test(of('d')) ? 'mm' : /("|in\.?)\s*$/i.test(of('d')) ? 'in' : '', stated = of('unit') || (col.d && col.d.unit), unit = own1 || stated, metric = inMm(name, d) ?? (unit ? /^m/i.test(unit) : most ?? mm);
    if (!name && !d) continue;
    if (!(d > 0)) { left.push(`${no ? `T${no}` : name}: no diameter`); continue; }
    const low = name.toLowerCase(), more = [];
    if (num(of('corner')) > 0 && /end\s*-?\s*mill/.test(low) && !/ball|bull|corner|\br\s*\d*\.\d/.test(low)) more.push(`bull R${short(num(of('corner')) / (metric && !mm ? 25.4 : !metric && mm ? 1 / 25.4 : 1))}`);
    // (a drill's point is 60 to 160 degrees: anything else in that column is another angle, and 118 holds)
    if (num(of('angle')) > 0 && (!/drill/.test(low) || /spot|cent/.test(low) || (num(of('angle')) >= 60 && num(of('angle')) <= 160)) && !/deg|\u00b0/.test(low) && /drill|chamfer|spot|sink|engrav|v-?bit|dovetail/.test(low)) more.push(`${short(num(of('angle')), 1)}-deg`);
    if (num(of('flutes')) >= 1 && Number.isInteger(num(of('flutes'))) && !/flute|insert/.test(low)) more.push(`${num(of('flutes'))} flute`);
    if (of('made') && !/carbide|hss|cobalt|insert/.test(low)) more.push(clean(of('made')).toLowerCase());
    const said = [name, ...more].join(', '), own = splitLengths(said, metric === mm ? d : metric ? d / 25.4 : d * 25.4, mm);
    const long = (k) => { const v = num(of(k)), u = (col[k] && col[k].unit) || stated; if (!own[k] && !v && /[1-9]/.test(of(k))) unread.push(`${no ? `T${no}` : name}: ${k === 'edge' ? 'edges' : 'shank'} ${clean(of(k))}`); return own[k] ? 0 : v * (u && /^m/i.test(u) !== metric ? (metric ? 25.4 : 1 / 25.4) : 1); };
    tools.push({ tool: no, d, mm: metric, comment: withLengths(said, long('edge') ? short(long('edge')) : '', long('shank') ? short(long('shank')) : '', metric) });
  }
  return { tools, left, unread };
}
function columns(row, under = []) {
  const col = {}, taken = new Set(), heads = row.map((c) => {
    const low = clean(c).toLowerCase(), unit = (low.match(/[([,]\s*(mm|in)(?:ch(?:es)?)?\.?\s*[)\]]?$/) || low.match(/\s(mm|in(?:ch)?)$/) || [])[1], name = low.replace(/\s*(?:[([,]\s*(?:mm|in(?:ch(?:es)?)?)\.?\s*[)\]]?|\s(?:mm|in(?:ch)?))$/, '').trim();
    return { name, unit: unit || '' };
  });
  for (const [key, re, cell] of COLUMNS) {
    const all = (i) => { const c = under.map((r) => String(r[i] ?? '').trim()).filter(Boolean); return c.length > 0 && c.every((v) => cell.test(v)); };
    const i = col[key] ? -1 : heads.findIndex((h, n) => !taken.has(n) && re.test(h.name) && (!cell || all(n)));
    if (i >= 0) { col[key] = { i, unit: heads[i].unit }; taken.add(i); }
  }
  return col;
}

// ---------------------------------------------------------------- the library of a CAM program
const inchThread = (d, pitch) => { const n = Math.round((d - 0.06) / 0.013), size = d < 0.24 && Math.abs(0.06 + 0.013 * n - d) < 0.002 ? `#${n}` : sizeWords(d, false).replace(/ in$/, ''); return `${size}-${short(1 / pitch, 1)}`; };
const threadWords = (d, pitch, mm) => (mm ? `M${short(d, 2)}x${short(pitch, 2)}` : inchThread(d, pitch));
/** a tool's kind and its measures as words; '': nothing here is planned with such a one */
export function kindWords(type, g, mm = false, table = false) {
  // (what stands in the brackets is in the table's unit)
  const D = num(g.DC), size = sizeWords(D, mm), r = num(g.RE), point = num(g.SIG), k = mm === table ? 1 : mm ? 25.4 : 1 / 25.4, tag = (v) => short(v / k), thread = num(g.TP) > 0 ? threadWords(D, num(g.TP), mm) : '';
  switch (type) {
    case 'flat end mill': return `${size} end mill`;
    case 'ball end mill': return `[BALL] ${size} ball end mill`;
    case 'bull nose end mill': return r > 0 && r < D / 2 ? `[BULL R${tag(r)}] ${size} end mill with ${tag(r)} corner radius` : r > 0 ? '' : `${size} end mill`;
    case 'face mill': return `${size} face mill`;
    case 'chamfer mill': { const a = 2 * num(g.TA), tip = num(g['tip-diameter']); return a >= 10 && a <= 175 ? `[CHAMFER ${short(a, 1)}${tip > 0 ? ` T${tag(tip)}` : ''}] ${size} ${short(a, 1)}-deg chamfer mill` : ''; }
    case 'spot drill': return point >= 10 && point <= 175 ? `[CHAMFER ${short(point, 1)}] ${size} ${short(point, 1)}-deg spot drill` : '';
    case 'counter sink': return point >= 10 && point <= 175 ? `[CHAMFER ${short(point, 1)}] ${size} ${short(point, 1)}-deg countersink` : '';
    case 'drill': return `[DRILL ${short(point >= 10 && point <= 175 ? point : 118, 1)}] ${size} drill`;
    case 'reamer': return `${size} reamer`;
    case 'tap right hand': return thread ? `${thread} tap` : '';
    case 'thread mill': return num(g.NT) === 1 ? `${size} single-point thread mill` : thread ? `${thread} thread mill` : '';
    // (a saw, or a key seat cutter: its edges are as long as it is thick, and its shank stands in what it has cut)
    case 'slot mill': { const thick = num(g.LCF), shank = num(g.SFDM); return thick > 0 && shank > 0 && shank < D ? `[TSLOT H${tag(thick)} N${tag(shank)}] ${size} key seat cutter` : ''; }
    default: return '';
  }
}
function fromLibrary(text, table) {
  let list = null;
  try { const all = JSON.parse(text); list = Array.isArray(all) ? all : all && all.data; } catch { /* no such file */ }
  if (!Array.isArray(list)) return { error: 'No tools are found in it' };
  const tools = [], left = [], look = [];
  for (const q of list) {
    if (!q || typeof q !== 'object' || !q.type || /holder/i.test(q.type)) continue;
    const g = q.geometry && typeof q.geometry === 'object' ? q.geometry : {}, mm = /^m/i.test(String(q.unit || '')), no = Number((q['post-process'] || {}).number) || 0, type = clean(q.type).toLowerCase(), d = num(g.DC), words = d > 0 ? kindWords(type, g, mm, table) : '';
    if (!words) { left.push(`${no ? `T${no}, ` : ''}${clean(q.description) || type}${d > 0 ? '' : ': no diameter'}`); continue; }
    const made = String(q.BMC || '').toLowerCase(), of = /carbide/.test(made) ? 'carbide' : /cobalt/.test(made) ? 'cobalt' : /hss|high/.test(made) ? 'hss' : '', teeth = Math.round(num(g.NOF)), milled = /mill/.test(type);
    const said = [words, milled && teeth > 0 && num(g.NT) !== 1 ? `${teeth} flute` : '', of].filter(Boolean).join(', '), long = num(g.LCF), thick = num(g.SFDM);
    // (a face mill's shank is its arbor, and a tap's says nothing)
    tools.push({ tool: no, d, mm, comment: withLengths(said, long > 0 && !/face|thread|tap|slot/.test(type) ? short(long) : '', thick > 0 && !/face|tap|slot/.test(type) ? short(thick) : '', mm) });
    // (in such a file the angle is one side's: whether whoever wrote it meant that too can only be seen by somebody who has the cutter)
    if (type === 'chamfer mill') look.push(`${no ? `T${no} ` : ''}${/([\d.]+)-deg/.exec(words)[1]}\u00b0`);
  }
  return { tools, left, look };
}
/** the first file of a zip, as text */
export async function unzipped(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('not a zip');
  const dir = v.getUint32(end + 16, true), how = v.getUint16(dir + 10, true), size = v.getUint32(dir + 20, true), at = v.getUint32(dir + 42, true), from = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true), part = bytes.subarray(from, from + size);
  if (how === 0) return new TextDecoder().decode(part);
  if (how !== 8) throw new Error('packed in another way');
  return new Response(new Blob([part]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
}

// ---------------------------------------------------------------- all of them
/**
 * name, bytes: the file; mm: is the table in millimetres. -> {error} or {tools: [{tool, diameter, comment}], left: why others are not in it, metric}
 * From a tool table: table: true, guessed: the tools whose width is only in their words. numbered: the numbers that were given here. Its numbers are the machine's, and stay.
 * Of the others: tools without a number, or with one that the list has twice, get the next that is free in it. A list too long for the tool table: tools are those that have
 * a number of their own, and more all others, [{diameter, comment}], for the library.
 */
export async function readTools(name, bytes, mm = false) {
  let got;
  try {
    const zip = bytes[0] === 0x50 && bytes[1] === 0x4b, text = (zip ? await unzipped(bytes) : new TextDecoder().decode(bytes)).replace(/^\ufeff/, '');
    got = zip || /^\s*[[{]/.test(text) ? fromLibrary(text, mm) : /\.tbl$/i.test(name) || /^\s*T\s*\d+\s+(?:P\s*\d+\s+)?[A-Z]/im.test(text) && !columns(rowsOf(text)[0] || []).d ? fromTable(text, mm) : fromSheet(text, mm);
  } catch (e) { return { error: `It can't be read: ${e.message}` }; }
  if (got.error) return got;
  const { left } = got, seen = new Set(), late = [], tools = [];
  for (const t of got.tools) {
    const q = { tool: t.tool, diameter: +(t.mm === mm ? t.d : t.mm ? t.d / 25.4 : t.d * 25.4).toFixed(5), comment: t.comment, ...(t.pocket > 0 && t.pocket !== t.tool ? { pocket: t.pocket } : {}) };
    if (!(q.diameter < (mm ? 305 : 12))) { left.push(`${t.tool ? `T${t.tool}` : t.comment}: its diameter can't be right`); continue; }
    if (Number.isInteger(q.tool) && q.tool >= 1 && q.tool <= 999 && !seen.has(q.tool)) { seen.add(q.tool); tools.push(q); } else late.push(q);
  }
  if (tools.length + late.length > LONG) return { error: `It has ${tools.length + late.length} tools: a list can have ${LONG}` };
  if (tools.length + late.length > MOST) return { tools: tools.sort((a, b) => a.tool - b.tool), more: late.map(({ diameter, comment }) => ({ diameter, comment })), left, look: got.look || [], unread: got.unread || [], given: 0, renumbered: 0 };
  if (got.table) for (const q of late.splice(0)) left.push(`T${q.tool}: numbers here go to 999`);
  const own = new Set(seen);
  let n = 1;
  for (const q of late) { while (seen.has(n)) n++; seen.add(n); tools.push({ ...q, tool: n, was: q.tool || undefined }); }
  tools.sort((a, b) => a.tool - b.tool);
  if (!tools.length) return { error: left.length ? `None of its tools can be used here. ${left[0]}` : 'No tools are found in it' };
  return { tools, left, ...(got.table ? { table: true, guessed: got.guessed } : {}), look: got.look || [], unread: got.unread || [], given: late.filter((t) => !t.tool).length, renumbered: tools.filter((t) => t.was).length, numbered: tools.filter((t) => !own.has(t.tool)).map((t) => t.tool) };
}
/** what came of a list, in plain words. table: so many are in the tool table now, added: so many in the library, had: so many of the others were there already */
export function wentWhere({ table = 0, added = 0, had = 0 }) {
  const of = (n) => `${n} tool${n === 1 ? '' : 's'}`;
  return [table ? `${of(table)} went into the tool table, with ${table === 1 ? 'its own number' : 'their own numbers'}.` : '', added ? `${of(added)} went into the library. ${added === 1 ? 'It has' : 'They have'} no number yet: a program that takes ${added === 1 ? 'it' : 'one'} gives it one.` : '', had ? `${of(had)} of the list ${had === 1 ? 'was' : 'were'} there already.` : ''].filter(Boolean);
}
/** those that are added to a table keep their numbers where these are free there; the others get free ones. taken: the numbers in the table */
export function besides(tools, taken) {
  const used = new Set([...taken, ...tools.map((t) => t.tool)]);
  let n = 1;
  return tools.map((t) => { if (!taken.has(t.tool)) return t; while (used.has(n)) n++; used.add(n); return { ...t, tool: n, was: t.tool }; }).filter((t) => t.tool <= 999);
}
/** the table as a spreadsheet, as it can be brought in again */
export function sheetOf(tools, mm) {
  const cell = (v) => { const s = String(v ?? ''), t = typeof v === 'string' && /^[=+\-@\t]/.test(s) ? `'${s}` : s; return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  // (lengths as decimals: a spreadsheet program takes 3/8 for a day in March)
  const plain = (s) => (num(s) ? short(num(s)) : s);
  const rows = [['Number', 'What it is', 'Diameter', 'Unit', 'Edges', 'Shank'], ...tools.map((t) => { const own = splitLengths(t.comment, t.diameter, mm); return [t.tool, own.words, +Number(t.diameter).toFixed(5), mm ? 'mm' : 'in', plain(own.edge), plain(own.shank)]; })];
  return `${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
}
