// take_along.js - a program as a file for somebody else's LinuxCNC, whose tool table, zeros and folders nobody here knows. No page here (node --test test_take_along.mjs).
//
// The cuts stay letter for letter as they are. Around them goes what that machine lacks:
//   - at the top, in plain words: whose T numbers these are, the tools, the zero, the unit, the fastest speed;
//   - before anything moves a look at the lengths of all its tools in that table: two at 0, and it stops. One at 0 may be the tool that all others are measured from: it waits, and says which;
//   - after each tool change a look at the tool's width there: another tool under this number, and it stops before the spindle turns. Axis reads the program when it opens it, and says
//     both then already;
//   - what the job before may have left on is taken back (M49, G96 and the like), and a zero that was turned is said;
//   - a wait after the spindle was started: LinuxCNC waits for its speed only where somebody has wired that;
//   - before each tool change but the first, and at its end, Z goes up: 1 in over the part is too low to change a tool by hand. How far, LinuxCNC reads in its own INI file: machine Z 0 is
//     the top on one mill and the table on the next, so a fixed G53 Z0 would drive some of them down;
//   - it can't be started at a later line, where LinuxCNC would cut with a spindle that stands still: past the first start of the spindle it looks whether that turns;
//   - it stops at its start where the INI file knows a top speed that is too low, and before the first tap;
//   - a program with stops to turn the part becomes a file for each holding, all from G54: LinuxCNC takes no other orders while a program waits, so nobody could set the next zero,
//     and only this console sets G55 and the others beforehand;
//   - the subroutines it calls are put into it: their folder is not on that machine.
import { holdingsIn } from '../../planner/read-program/holdings.js';
import { ZEROS, inLines } from '../../planner/sides/part_whole_text.js';
import { namedIn } from '../../planner/tools/tool_name.js';
import { rawLies, parallelsWords } from '../../planner/holding/block_words.js';

const CHANGE = /^(?:N\d+\s*)?T(\d+)\s*M0?6\s+G43\s*H(\d+)\s*$/i, SAID = /^\(T(\d+) (\d*\.?\d+) (.+?)(?:, STICKS OUT .*)?\)$/, CALL = /^[^(;]*\bo<(dp_\w+)>\s*call/i;
const NEAR = 0.04;           // a reground cutter is still the same one; 12 mm is not 1/2 in
const UP = [4, 100], UNDER = [0.1, 2.5];      // inch, mm: how far up for a tool change, and how much stays free under the end of the travel
const RUNS_UP = 3, FASTER = 1.25;               // seconds after a start, and after a rise of the speed by so much
const STARTS = /^\s*(?:N\d+\s*)?S(\d+)\s*M0?3\s*$/i, STANDS = /^\s*(?:N\d+\s*)?M0?5\s*$/i;
const TAP = /\bTAP\b(?! DRILL)/, TURNS_BACK = /^\s*(?:N\d+\s*)?M0?4\s*$/i;
const code = (l) => l.replace(/\([^)]*\)/g, '').replace(/;.*/, '');
const num = (v) => String(+v.toFixed(4) || 0);

/** the subroutines that a program calls: ['dp_hole', ...] */
export const callsIn = (gcode) => [...new Set(String(gcode || '').split('\n').map((l) => (CALL.exec(l) || [])[1]).filter(Boolean).map((s) => s.toLowerCase()))];
/** its highest S, 0: none */
const fastest = (gcode) => [...String(gcode || '').matchAll(/^\s*(?:N\d+\s*)?S(\d+)/gm)].reduce((n, m) => Math.max(n, Number(m[1])), 0);
/** counts it in mm? */
export const inMm = (gcode) => /^\s*(?:N\d+\s*)?(?:G\d+(?:\.\d)?\s+)*G21\b/m.test(String(gcode || ''));

/**
 * The tools of a program in the order they come in, as it says itself what they are: [{tool, width: in its own unit, words}]. rows: the tool table, [{tool, diameter: inches, comment}], for one that says nothing
 */
export function toolsIn(gcode, rows = []) {
  const said = new Map(), used = [], k = inMm(gcode) ? 25.4 : 1;
  for (const l of String(gcode || '').split('\n')) {
    const s = SAID.exec(l), c = CHANGE.exec(l) || /\bT(\d+)\b(?=.*\bM0?6\b)|\bM0?6\b.*\bT(\d+)\b/i.exec(code(l));
    if (s && !said.has(Number(s[1]))) said.set(Number(s[1]), { width: Number(s[2]), words: s[3] });
    const n = c ? Number(c[1] || c[2]) : 0;
    if (n && !used.includes(n)) used.push(n);
  }
  return used.map((n) => { const row = rows.find((t) => Number(t.tool) === n), q = said.get(n); return { tool: n, width: q ? q.width : row ? +(row.diameter * k).toFixed(4) : 0, words: q ? q.words : row ? namedIn(row.comment).toUpperCase() : '' }; });
}

const bare = (s) => String(s).toUpperCase().replace(/\bSOLID\b|\bCARBIDE\b/g, '').replace(/[^A-Z0-9.#/]+/g, ' ').trim();
/**
 * Are all of its tools the shop's own, with the shop's numbers? Those that come with ConvoMill say 'sim tool' in the table, those that it numbered itself (a common set, a list without numbers) are `given`; and a program that was made before the shop's list came in has the old numbers.
 */
export function ownNumbers(gcode, rows) {
  const k = inMm(gcode) ? 25.4 : 1, used = toolsIn(gcode, rows);
  return used.every(({ tool, width, words }) => {
    const row = rows.find((t) => Number(t.tool) === tool);
    if (!row || row.given || /\bsim tool\b/i.test(row.comment)) return false;
    // (a tap's words end earlier in the program: which hole it is for is not said there)
    return Math.abs(row.diameter * k - width) <= 0.01 * width + 0.006 && (!words || bare(namedIn(row.comment)).startsWith(bare(words)));
  });
}

/** does it tap with a spindle that turns back, in these lines? (dp_hole and its like have the M4 in them: there the tool says it) */
const taps = (lines, words) => lines.some((l) => TURNS_BACK.test(code(l))) || (TAP.test(words) && lines.some((l) => CALL.test(l)));

/** once, at the top: the highest machine Z that is used, in the program's unit. No limit to read, none that is meant, or a mill that is run without homing: it stays as it is.
 * Not in the preview either (#<_task> is 0 there): that takes the old tool's height on to the next one, and Axis would warn of a limit that a longer tool never comes to */
const findTop = (mm, id) => ['#<z_top> = -999999',
  `o${id} if [EXISTS[#<_ini[AXIS_Z]MAX_LIMIT>] AND EXISTS[#<_metric_machine>] AND [#<_task> EQ 1]]`,
  `#<z_top> = [#<_ini[AXIS_Z]MAX_LIMIT> ${mm ? '* [25.4 - 24.4 * #<_metric_machine>]' : '/ [1 + 24.4 * #<_metric_machine>]'} - ${UNDER[+mm]}]`,
  `o${id} endif`,
  `o${id + 1} if [#<z_top> GT ${mm ? 2500 : 100}]`, '#<z_top> = -999999', `o${id + 1} endif`,
  `o${id + 2} if [EXISTS[#<_ini[TRAJ]NO_FORCE_HOMING>]]`, `o${id + 3} if [#<_ini[TRAJ]NO_FORCE_HOMING> NE 0]`, '#<z_top> = -999999', `o${id + 3} endif`, `o${id + 2} endif`];
/** straight up, never down: counted from where the tool is */
const goUp = (mm, id) => ['(Z UP, OUT OF THE WAY)', `o${id} if [#<z_top> GT -999999]`,
  `o${id + 1} if [[#<z_top> - #<_abs_z>] GT ${UP[+mm]}]`, `G0 Z[#5422 + ${UP[+mm]}]`,
  `o${id + 1} elseif [#<z_top> GT #<_abs_z>]`, 'G0 Z[#5422 + #<z_top> - #<_abs_z>]', `o${id + 1} endif`, `o${id} endif`];
/** once, at the top: LinuxCNC turns a speed that is too high for the spindle down without a word, and feeds on as fast */
const fastEnough = (rpm, id) => [`o${id} if [EXISTS[#<_ini[SPINDLE_0]MAX_FORWARD_VELOCITY>]]`, `o${id + 1} if [[#<_ini[SPINDLE_0]MAX_FORWARD_VELOCITY> * 1.03] LT ${rpm}]`,
  `(ABORT, THIS PROGRAM TURNS THE SPINDLE UP TO ${rpm} RPM. YOURS IS SLOWER: SEE MAX_FORWARD_VELOCITY IN YOUR INI FILE. MAKE THE PROGRAM AGAIN WITH THAT TOP SPEED)`, `o${id + 1} endif`, `o${id} endif`];

/** what the job before may have left on. (An abort in the middle of a tap leaves M49: then the slider for the feed is dead) */
const CLEAR = ['(NOTHING STAYS ON FROM THE JOB BEFORE)', 'G17 G40 G49 G80 G90 G91.1 G94 G97', 'M48'];
/** Once, at the top: the lengths of all of its tools, before one is changed or anything turns. G43 H moves nothing: it only changes where LinuxCNC takes the tip to be. Afterwards that of the tool that is in counts */
function lengths(numbers, id) {
  if (numbers.length < 2) return [];
  const out = ['(HAS EVERY TOOL A LENGTH IN THE TOOL TABLE?)', '#<z_bare> = #5422', '#<no_length> = 0'];
  for (const n of numbers) {
    out.push(`G43 H${n}`, `o${id} if [ABS[#<z_bare> - #5422] LT 0.00001]`, `o${id + 1} if [#<no_length> GT 0]`,
      `(ABORT, T${n} AND ANOTHER TOOL BOTH HAVE LENGTH 0 IN YOUR TOOL TABLE. MEASURE THEM FIRST, OR ONE OF THEM GOES TOO DEEP)`, `o${id + 1} endif`, `#<no_length> = ${n}`, `o${id} endif`);
    id += 2;
  }
  out.push('G43');
  for (const n of numbers) { out.push(`o${id} if [[#<_task> EQ 1] AND [#<no_length> EQ ${n}]]`, `(MSG, T${n} HAS LENGTH 0 IN YOUR TOOL TABLE. IF NOBODY HAS MEASURED IT, STOP: IT GOES TOO DEEP BY ALL OF ITS LENGTH. GO ON ONLY IF THE OTHERS ARE MEASURED FROM IT)`, 'M0', `o${id} endif`); id += 1; }
  return out;
}
/** ... and is a zero turned (G10 L2 R)? Nothing on the screen says so. zeros: those it counts from; none: the one that is on */
function turnedZero(zeros, id) {
  return (zeros.length ? zeros : ['']).flatMap((z, i) => [`o${id + i} if [[#<_task> EQ 1] AND [ABS[${z ? `#${5230 + 20 * ZEROS.indexOf(z)}` : '#[5210 + 20 * #5220]'}] GT 0.0001]]`,
    `(MSG, ${z || 'THE WORK OFFSET'} IS TURNED: THE WHOLE PART WOULD LIE ASKEW. IF YOU DID NOT MEAN THAT, STOP, AND TYPE G10 L2 ${z ? `P${ZEROS.indexOf(z) + 1}` : 'P0'} R0 IN MDI)`, 'M0', `o${id + i} endif`]);
}

/** each tool is held against the machine's own table when it comes in. Its width there (#5410) is in the machine's unit, whichever the program counts in */
function looked(lines, tools, mm, free) {
  const out = [];
  let id = free, was = 0, tapped = false, turns = 0, seen = false;
  for (const [i, l] of lines.entries()) {
    const m = CHANGE.exec(l), n = m && m[1] === m[2] ? Number(m[1]) : 0, t = n && tools.find((q) => q.tool === n);
    if (n && was && was !== n) { out.push(...goUp(mm, id + 1)); id += 2; }
    out.push(l);
    const s = STARTS.exec(code(l));
    if (n || STANDS.test(code(l))) turns = 0;
    if (s) {
      if (Number(s[1]) > turns * FASTER) out.push(`G4 P${RUNS_UP} (THE SPINDLE COMES UP TO SPEED)`);
      turns = Number(s[1]);
      if (!seen) {
        // (what LinuxCNC only reads, on its way to a later line, turns nothing: its own HAL pin says so. M66: it waits until all before is done, and only then looks)
        seen = true; id += 2;
        out.push('M66 P0 L0', `o${id - 1} if [[#<_task> EQ 1] AND EXISTS[#<_hal[spindle.0.on]>]]`, `o${id} if [#<_hal[spindle.0.on]> EQ 0]`, '(ABORT, START THIS FILE AT ITS FIRST LINE. FROM A LATER ONE LINUXCNC LEAVES THE SPINDLE OFF)', `o${id} endif`, `o${id - 1} endif`);
      }
    }
    if (!n) continue;
    // (started at a later line LinuxCNC reads the lines before it and does none of them: no tool comes in, no length counts, and the spindle stands still while it cuts)
    id += 1;
    out.push(`o${id} if [[#<_task> EQ 1] AND [#5400 NE ${n}]]`, '(ABORT, START THIS FILE AT ITS FIRST LINE. FROM A LATER ONE LINUXCNC LOADS NO TOOL, TAKES NO LENGTH AND LEAVES THE SPINDLE OFF)', `o${id} endif`);
    if (t && t.width > 0) {
      const inch = t.width / (mm ? 25.4 : 1), off = (w) => `[ABS[#5410 - ${num(w)}] GT ${num(NEAR * w)}]`;
      id += 1;
      out.push(`o${id} if [[#5410 GT 0] AND ${off(inch)} AND ${off(inch * 25.4)}]`, `(ABORT, T${n} IS ANOTHER TOOL IN YOUR TOOL TABLE. HERE IT IS ${`${num(t.width)} ${mm ? 'MM' : 'IN'} WIDE: ${t.words}`.slice(0, 110)})`, `o${id} endif`);
    }
    was = n;
    const next = lines.findIndex((q, k) => k > i && CHANGE.test(q));
    if (!tapped && taps(lines.slice(i + 1, next < 0 ? lines.length : next), t ? t.words : '')) {
      tapped = true;
      out.push(`(MSG, T${n} IS A TAP. IN A RIGID HOLDER IT BREAKS. GO ON ONLY WITH A FLOATING TAP HOLDER AND A SPINDLE THAT TURNS BOTH WAYS. ELSE STOP HERE, AND HAVE THE THREADS MILLED)`, 'M0');
    }
  }
  const end = out.findLastIndex((l) => /^\s*(?:N\d+\s*)?M(?:30|0?2)\s*$/i.test(code(l)));
  out.splice(end < 0 ? out.length : end, 0, ...goUp(mm, id + 1));
  return out;
}

/** the subroutines, one after the other, each from its first line to its last. files: {dp_hole: its text} */
function within(names, files) {
  const out = [], done = new Set();
  const add = (name) => {
    if (done.has(name)) return;
    done.add(name);
    const text = files[name] || '', lines = text.replace(/\r/g, '').split('\n'), from = lines.findIndex((l) => l.trim().toLowerCase() === `o<${name}> sub`), to = lines.findIndex((l) => l.trim().toLowerCase().startsWith(`o<${name}> endsub`));
    if (from < 0 || to < from) throw new Error(`The subroutine ${name} is missing`);
    const own = lines.slice(from, to + 1);
    callsIn(own.join('\n')).filter((q) => q !== name).forEach(add);
    out.push(...own);
  };
  names.forEach(add);
  return out;
}

/** the program's parts, one for each way it is held: [{n, words, lines, zero: how far it is from the first one's, or '', same: its zero is where the one before had it}] */
function holdings(gcode) {
  const lines = String(gcode || '').replace(/\s+$/, '').split('\n'), found = holdingsIn(gcode), first = found.filter((h, i) => !i || found[i - 1].n !== h.n);
  if (first.length < 2 || first.some((h, i) => i && !h.stop)) return [{ n: 1, words: '', lines, zero: '', same: false }];
  // (a program in a ConvoMill text says each event before it, in a note of its own)
  const begins = first.map((h, i) => (i && /^\(DP N\d+ /.test(lines[h.line - 2]) ? h.line - 2 : h.line - 1));
  const out = first.map((h, i) => ({ n: h.n, words: h.words, lines: lines.slice(i ? begins[i] : 0, begins[i + 1] ?? lines.length), zero: '', same: false, stop: i ? h.stop - 1 - begins[i] : -1 }));
  let feed = '', blend = '';
  const unit = inMm(gcode) ? 'G21' : 'G20';
  out.forEach((h, i) => {
    const [F, G] = [feed, blend];
    for (const l of h.lines) { const c = code(l), f = /F(\d*\.?\d+)/i.exec(c), g = /^\s*G64\b.*$/i.exec(c); if (f) feed = f[0].toUpperCase(); if (g) blend = g[0].trim(); }
    if (!i) return;
    // up to its stop: how the tool gets out of the way is the end of the file before, and what is said there stands at the top of this one
    const before = h.lines.slice(0, h.stop), last = out[i - 1].lines;
    last.push(...before.filter((l) => /^G0\b/.test(l)));
    const zeros = before.map((l) => /^\(ZERO (G5\d(?:\.\d)?) IS (G5\d(?:\.\d)?) (X.*)\)$/.exec(l)).filter(Boolean);
    h.zero = zeros.length === 1 && zeros[0][2] === 'G54' ? zeros[0][3] : '';
    h.same = !!h.zero && h.zero === out[i - 1].zero && /^soft jaws/i.test(out[i - 1].words);
    // (feed, unit and all the rest hold on through the whole program: here it begins anew)
    h.lines = [...before.filter((l) => /^\((?!ZERO |DP N\d)/.test(l)).map((l) => l.replace(/^\(MSG, ?/i, '(')), 'G17 G40 G49 G80 G90 G91.1 G94', unit, ...(G ? [G] : []), ...(F ? [F] : []), ...h.lines.slice(h.stop + 1)];
  });
  for (const h of out) {
    const used = [...new Set(h.lines.map((l) => ZEROS.indexOf(l.trim())).filter((q) => q >= 0))], low = Math.min(...used);
    h.lines = h.lines.map((l) => { const q = ZEROS.indexOf(l.trim()); return q >= 0 ? ZEROS[q - low] : l; });
  }
  out.slice(0, -1).forEach((h) => h.lines.push('M30'));
  return out;
}

/** The same without the files, for the page: {own, tools, rpm: its fastest speed, parts: ['Top up', 'Bottom up'], or [''] for one way of holding it} */
export function glance(gcode, rows) {
  const first = holdings(gcode);
  return { own: ownNumbers(gcode, rows), tools: toolsIn(gcode, rows), rpm: fastest(gcode), parts: first.map((h) => h.words) };
}
/** the texts of the subroutines that this program calls, and of those that these call: {dp_hole: its text} */
export async function bringSubs(gcode, get = (name) => fetch(new URL(`../../linuxcnc/subroutines/${name}.ngc`, import.meta.url))) {
  const out = {}, need = callsIn(gcode);
  for (let name = need.pop(); name; name = need.pop()) {
    if (out[name]) continue;
    const r = await get(name);
    if (!r.ok) throw new Error('a part of it could not be loaded. Try again');
    out[name] = await r.text();
    need.push(...callsIn(out[name]));
  }
  return out;
}

/**
 * gcode: the whole program; o: {name: without its ending, rows: the tool table in inches, subs: the texts of the subroutines it calls, whole: what is kept with a program for the whole part (keptWhole()): how the raw block lies in each holding, under(n): how far the tools go under it in holding n, in a vise, inches, hard: [{tool, words}], the cuts that are too much for their cutter}
 * -> {own: are the T numbers the shop's, tools: toolsIn(), files: [{name: 'PART_2.ngc', words: 'Bottom up' or '', text}]}
 */
export function takeAlong(gcode, { name = 'PROGRAM', rows = [], subs = {}, whole = null, under = () => 0, hard = [] } = {}) {
  const mm = inMm(gcode), own = ownNumbers(gcode, rows), all = toolsIn(gcode, rows), parts = holdings(gcode), called = parts.length > 1 ? (i) => `${name}_${i + 1}.ngc` : () => `${name}.ngc`;
  const files = parts.map((h, i) => {
    const body = h.lines.join('\n'), tools = toolsIn(body, rows).map((t) => all.find((q) => q.tool === t.tool) || t), zeros = [...new Set(h.lines.map((l) => l.trim()).filter((l) => ZEROS.includes(l)))].sort(), top = [], say = (s) => { for (const t of inLines(s, 180)) top.push(`(${t})`); };
    const speeds = fastest(body), names = callsIn(body), guarded = looked(h.lines, tools, mm, 7010), tapping = guarded.some((l) => /^\(MSG, T\d+ IS A TAP/.test(l));
    if (parts.length > 1) say(`File ${i + 1} of ${parts.length}: ${h.words}`);
    say('Made with ConvoMill, which is being tested: no program from it has cut metal yet. Run it in the air above the work first, with a hand on the E-stop');
    say('Start it at its first line. At a later one LinuxCNC loads no tool and leaves the spindle off');
    if (tools.length) say(own ? 'The T numbers are those of the tool list that you brought in' : "Look here first: the T numbers are ConvoMill's own, not yours. Each tool has to be in your tool table under this number, with its width and its length. Or bring your own tool table in on the page, under Tools, and make the program again");
    for (const t of tools) say(`T${t.tool}: ${t.width ? `${num(t.width)} ${mm ? 'mm' : 'in'} wide, ` : ''}${t.words || 'not said what it is'}`);
    say(`It counts in ${mm ? 'mm' : 'inches'}. Its zero is ${zeros.join(', ') || 'the one that is set'}${zeros.length > 1 ? ': set all of them first' : ''}${speeds ? `. Its fastest speed is ${speeds} rpm` : ''}`);
    if (speeds) say('If your spindle turns slower than that, make the program again with its top speed: LinuxCNC would turn it slower and feed on as fast, and the cutter breaks. It stops at its start only if MAX_FORWARD_VELOCITY under [SPINDLE_0] in your INI file says so');
    say(`After each tool Z goes up ${mm ? '100 mm' : '4 in'}, or less: as far as MAX_LIMIT under [AXIS_Z] in your INI file allows. Jog Z to its top once: LinuxCNC has to stop it before the mill does. If the limit can't be read, or your mill runs without homing, Z stays about ${mm ? '25 mm' : '1 in'} above the part`);
    { const t = parallelsWords(under(h.n), (v) => `${num(v * (mm ? 25.4 : 1))} ${mm ? 'mm' : 'in'}`); if (t) say(t); }
    if (speeds) say('LinuxCNC has to start the spindle. Do you switch it on by hand? Then have it running before you press Cycle Start: the first tool is not asked for if it is in already, and it would cut standing still. After that at each tool change, before you confirm the tool');
    for (const t of hard.filter((q) => tools.some((w) => w.tool === q.tool))) say(`${t.words}. Give that cut a stronger tool, or be ready at the feed slider`);
    say('After a stop jog Z up before you start it again: if its first tool is not in, it asks for that at once, wherever the old one stands');
    if (i) say(h.same ? `Leave G54 as it was for ${called(i - 1)}: the jaws were cut from there` : `Set G54 anew before you start: the part lies in another way now${h.zero ? `. If vise and stop have not moved, its zero is at ${h.zero} from that of ${called(0)}: add that to the numbers of G54` : ''}`);
    if (i && !h.same) for (const t of rawLies(((whole || {}).holdings || []).find((q) => q.n === h.n && q.ok), (v) => num(v * (mm ? 25.4 : 1)))) say(t);
    if (tapping) say('It taps: it goes down, turns the spindle back with M4 and comes up again. That needs a tap holder that gives way, and a spindle that turns both ways. It waits before the first tap');
    if (names.length) { say('It needs LinuxCNC 2.9: the lines up to the last ENDSUB are the shapes that it calls'); top.push(...within(names, subs)); }
    if (speeds) top.push(...fastEnough(speeds, 7001));
    const looks = h.same ? toolsIn([...parts[i - 1].lines, ...h.lines].join('\n'), rows) : tools;          // (in the jaws that were just cut the zero is that of the file before, set with its tools)
    top.push(...CLEAR, ...lengths(looks.map((t) => t.tool), 6000), ...turnedZero(zeros, 6900), ...findTop(mm, 7003));
    if (!own && tools.length) top.push("(MSG, THE T NUMBERS IN THIS PROGRAM ARE CONVOMILL'S OWN. COMPARE THEM WITH YOUR TOOL TABLE BEFORE YOU GO ON)", 'M0');
    const lines = guarded, end = lines.lastIndexOf('M30');
    if (i < parts.length - 1) lines.splice(end, 0, `(MSG, ${inLines(`This side is done. Next is ${called(i + 1)}. Its first lines say what to do before you start it`, 240)[0]})`);
    return { name: called(i), words: h.words, text: `${[...top, ...lines].join('\n')}\n` };
  });
  return { own, tools: all, files };
}
