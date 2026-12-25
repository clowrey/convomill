// tool_sets.js - the cutters that small shops buy, as sets that can be taken into the tool list: what is in each, what it is for, and each tool in
// words that the planner and the tool table read ("1/2 end mill, 4 flute, carbide, 1 loc, 1/2 shank"; tool_lists.js, part_reach.js, tools.js).
// Sizes are the usual ones: a cutter that is bought may differ, so the page asks to measure it. What an insert cutter can't do is in its words:
// "no center" is one that must not go straight down, its depth is as long as its inserts reach.
// Not here, since no words of the table say yet what they do: roughing end mills with a wavy edge (they would be taken for the last cut of a wall as
// well), indexable drills (no spot, no pilot hole, coolant through them), annular cutters (through holes only), step drills, gear cutters, and fly
// cutters and boring heads, whose size is what somebody sets. No page here (test_tool_sets.mjs, test_tool_sets.py).
import { sizeWords, kindWords } from './tool_lists.js';
import { withLengths } from '../../planner/tools/part_reach.js';
import { NUMBERS, LETTERS } from '../../planner/tools/drill_sizes.js';

const v = (s) => (typeof s === 'number' ? s : String(s).split(' ').reduce((t, p) => { const [a, b] = p.split('/'); return t + (b ? a / b : +a); }, 0));
const CARBIDE = 'carbide', HSS = 'hss', COBALT = 'cobalt';

// ---------------------------------------------------------------- one tool: its measures in its own unit (mm: true, set by the list it is in)
/** an end mill: size, flutes, made of, how long its edges are, shank (as thick as itself when nothing is said), r: corner radius */
const end = (d, flutes, made, edge, shank = d, r = 0) => ({ use: r ? 'bull' : 'mill', shape: r ? 'bull' : 'flat', d: v(d), flutes, made, edge: v(edge), shank: v(shank), r, type: r ? 'bull nose end mill' : 'flat end mill' });
const ball = (d, flutes, made, edge, shank = d) => ({ use: 'ball', shape: 'ball', d: v(d), flutes, made, edge: v(edge), shank: v(shank), type: 'ball end mill' });
/** cutters with inserts: r: the inserts' corner radius, edge: how deep they cut at most */
const shoulder = (d, inserts, r, edge, shank = d) => ({ use: 'bull', shape: 'bull', d: v(d), r, inserts, edge, shank: v(shank), made: CARBIDE, tag: 'BULL', name: 'indexable shoulder mill', center: false });
const round = (d, inserts, r, edge, shank = d) => ({ use: 'bull', shape: 'bull', d: v(d), r, inserts, edge, shank: v(shank), made: CARBIDE, tag: 'BULL', name: 'round insert mill', center: false });
/** r: what such a cutter counts as in a program: a bigger one would cut into the part, this one leaves a little */
const highFeed = (d, inserts, r, lead, edge, shank = d) => ({ use: 'bull', shape: 'bull', d: v(d), r, inserts, edge, shank: v(shank), made: CARBIDE, tag: 'BULL', name: `high feed mill, ${lead}-deg lead`, center: false });
const face = (d, inserts, lead) => ({ use: 'face', shape: 'flat', d: v(d), inserts, made: CARBIDE, name: `face mill, ${lead}-deg`, center: false });
const ballInsert = (d, shank) => ({ use: 'ball', shape: 'ball', d: v(d), inserts: 1, made: CARBIDE, shank: v(shank), tag: 'BALL', name: 'indexable ball mill' });
const pointed = (d, angle, tip, name, o = {}) => ({ use: 'chamfer', shape: 'chamfer', d: v(d), angle, tip, name: `${angle}-deg ${name}`, tag: 'CHAMFER', made: CARBIDE, ...o });
const spot = (d, angle, made, shank = d) => pointed(d, angle, 0, 'spot drill', { use: 'spot', made, shank: v(shank) });
/** a center drill: a 60 degree cone round a small drill, tip: how thick that is */
const center = (no, d, tip) => ({ use: 'spot', shape: 'chamfer', d: v(d), angle: 60, tip, made: HSS, tag: 'CHAMFER', called: `#${no}`, name: 'center drill' });
const drill = (called, d, edge, angle = 135, made = COBALT) => ({ use: 'drill', shape: 'drill', d: v(d), angle, edge: v(edge), made, tag: 'DRILL', called, name: 'drill' });
/** a head on a neck; h: how thick, neck: 0: not said, and then nothing under a ledge is planned with it until somebody has measured it */
const headed = (use, d, h, neck, called, name, shank, more = {}) => ({ use, shape: 'tslot', d: v(d), h: v(h), neck: v(neck), made: HSS, shank: shank ? v(shank) : 0, tag: 'TSLOT', called, name, ...more });
const threadMill = (up, d, h, neck, flutes) => headed('threadmill', d, h, neck, `${up} and up`, 'single-point thread mill', 0, { made: CARBIDE, flutes });
const tap = (thread, d, hole) => ({ use: 'tap', shape: 'flat', d: v(d), made: HSS, called: thread, name: `tap, spiral point, for a ${hole} hole`, thread });
const reamer = (d, called, more = '') => ({ use: 'ream', shape: 'flat', d, made: HSS, called, name: `reamer${more}` });
const counterbore = (screw, d) => ({ use: 'counterbore', shape: 'flat', d: v(d), made: HSS, called: screw, name: 'socket head screw counterbore' });
/** small: how wide the end beside the edge is at most, with this diameter: with too wide an end in its words it leaves metal on, never takes too much off */
const rounding = (r, d, small, shank) => ({ use: 'round', shape: 'round', r: v(r), d: v(d), made: HSS, shank: v(shank), called: `${r} R`, name: `corner rounding mill, ${small} small end` });

// ---------------------------------------------------------------- the drills of a 115-piece index
const FLUTES = ['7/8', '1', '1 1/4', '1 1/2', '1 5/8', '1 3/4', '2', '2 1/8', '2 5/16', '2 7/16', '2 1/2', '2 5/8', '2 3/4', '2 7/8', '2 15/16', '3 1/16', '3 3/16', '3 5/16', '3 7/16', '3 1/2', '3 5/8', '3 3/4', '3 7/8', '3 15/16', '4 1/16', '4 3/16', '4 5/16', '4 3/8', '4 1/2'].map(v);         // jobber drills, 1/16 to 1/2 by 64ths
/** a number or letter drill is as long as the fraction below it, or a little longer */
const jobber = (d) => (d < 1 / 16 ? 0.6 : FLUTES[Math.min(28, Math.floor(d * 64 + 1e-6) - 4)]);
const index115 = () => [...FLUTES.map((l, i) => drill('', (i + 4) / 64, l)), ...NUMBERS.map((d, i) => drill(`#${i + 1}`, d, jobber(d))), ...LETTERS.map((d, i) => drill(String.fromCharCode(65 + i), d, jobber(d)))];
/** flute lengths of jobber drills in mm (up to this size, so long) */
const DIN = [[1.06, 12], [1.5, 18], [1.9, 22], [2.12, 24], [2.36, 27], [2.65, 30], [3, 33], [3.35, 36], [3.75, 39], [4.25, 43], [4.75, 47], [5.3, 52], [6, 57], [6.7, 63], [7.5, 69], [8.5, 75], [9.5, 81], [10.6, 87], [11.8, 94], [13.2, 101]];
const metricDrill = (d) => drill('', d, DIN.find(([to]) => d <= to)[1]);

// ---------------------------------------------------------------- the sets
const GROUPS = [['first', 'Begin with'], ['insert', 'With inserts'], ['carbide', 'Solid carbide'], ['hss', 'High-speed steel'], ['hole', 'Holes and threads']];
/** each: {id, group, name, about: what it is for, look: what to mind, in: its tools in inches, mm: its tools in millimetres (one of them can be missing)} */
export const SETS = [
  { id: 'start', group: 'first', name: 'First cutters for a knee mill', about: 'Most jobs in aluminum and steel: face the top, clear, go round, spot holes and break edges.',
    look: 'Drills come beside it: see the drill index.',
    in: [face('2', 4, 45), ...[['1/8', '1/2'], ['3/16', '5/8'], ['1/4', '3/4'], ['3/8', '1'], ['1/2', '1']].map(([d, l]) => end(d, 4, CARBIDE, l)), spot('3/8', 90, COBALT), pointed('1/2', 90, 0, 'chamfer mill', { flutes: 4, shank: 0.5 })],
    mm: [face(50, 4, 45), ...[[3, 8, 4], [4, 10], [6, 15], [8, 20], [10, 25], [12, 30]].map(([d, l, s]) => end(d, 4, CARBIDE, l, s)), spot(10, 90, COBALT), pointed(12, 90, 0, 'chamfer mill', { flutes: 4, shank: 12 })] },

  { id: 'shoulder', group: 'insert', name: 'Shoulder mills, 90\u00b0', about: 'Clear steel and aluminum quickly, and leave a square wall. APKT or APMT inserts.',
    look: 'They must not go straight down: they start beside the part, or slope in.',
    in: [shoulder('1/2', 1, 0.031, 0.39), shoulder('5/8', 2, 0.031, 0.39), shoulder('3/4', 2, 0.031, 0.39), shoulder('1', 3, 0.031, 0.39), shoulder('1 1/4', 3, 0.031, 0.59, '1 1/4')],
    mm: [shoulder(10, 1, 0.8, 10), shoulder(16, 2, 0.8, 10), shoulder(20, 2, 0.8, 10), shoulder(25, 2, 0.8, 10), shoulder(30, 2, 0.8, 15, 25)] },
  { id: 'face', group: 'insert', name: 'Face mills', about: 'A flat, smooth top. 45\u00b0 (SEHT or SEKT inserts) is the quieter one on a light machine, 90\u00b0 (APKT or APMT) also cuts beside a wall.',
    look: '2 to 2 1/2 in wide (50 to 63 mm) is enough for 5 hp.',
    in: [face('2', 4, 45), face('2 1/2', 5, 45), face('3', 6, 45), face('2', 4, 90)], mm: [face(50, 4, 45), face(63, 4, 45), face(50, 4, 90)] },
  { id: 'round', group: 'insert', name: 'Round-insert mills', about: 'Clear hard or rough steel, and leave a rounded foot at walls. RPMT or RDMT inserts: strong edges, turned many times.',
    look: 'They must not go straight down. Light cuts: they press hard.',
    in: [round('3/4', 2, 0.157, 0.12), round('1', 2, 0.197, 0.14), round('1 1/4', 3, 0.236, 0.14)], mm: [round(16, 2, 4, 3), round(20, 2, 5, 3.5), round(25, 2, 5, 3.5), round(32, 3, 6, 3.5, 25)] },
  { id: 'highfeed', group: 'insert', name: 'High-feed mills', about: 'Clear steel in thin, very fast layers: 0.04 in (1 mm) deep at most.',
    look: 'Only for a machine that moves fast. They must not go straight down.',
    in: [highFeed('5/8', 2, 0.059, 17, 0.04), highFeed('3/4', 3, 0.059, 17, 0.04), highFeed('1', 4, 0.059, 17, 0.04)], mm: [highFeed(16, 2, 1.5, 17, 1), highFeed(20, 3, 1.5, 17, 1), highFeed(25, 4, 1.5, 17, 1)] },
  { id: 'vee', group: 'insert', name: 'Chamfer and V-groove mills', about: 'Break edges and cut V grooves with one cheap TCMT insert. The one with a point goes down the middle of a groove.',
    mm: [pointed(21.2, 90, 0.2, 'indexable V groove mill', { inserts: 1, shank: 20, name: 'indexable V groove mill' }), pointed(23, 90, 5, 'indexable chamfer mill', { inserts: 1, shank: 20 }), pointed(20, 60, 6, 'indexable chamfer mill', { inserts: 1, shank: 16 })] },
  { id: 'ballinsert', group: 'insert', name: 'Ball mills with one insert', about: 'Finish big curved faces: the insert is changed, not the cutter.', mm: [ballInsert(10, 12), ballInsert(16, 16), ballInsert(20, 20)] },

  { id: 'steel', group: 'carbide', name: 'End mills for steel, 4 flute', about: 'Walls, pockets and slots in steel and stainless. AlTiN or TiAlN coated: not for aluminum, it sticks to them.',
    in: [['1/8', '1/2'], ['3/16', '5/8'], ['1/4', '3/4'], ['5/16', '13/16'], ['3/8', '1'], ['1/2', '1']].map(([d, l]) => end(d, 4, CARBIDE, l)), mm: [[3, 8, 4], [4, 10], [5, 13], [6, 15], [8, 20], [10, 25], [12, 30]].map(([d, l, s]) => end(d, 4, CARBIDE, l, s)) },
  { id: 'aluminum', group: 'carbide', name: 'End mills for aluminum, 3 flute', about: 'Room for the chips, sharp edges. Bright or ZrN coated.',
    in: [['1/8', '1/2'], ['3/16', '5/8'], ['1/4', '3/4'], ['3/8', '1 1/8'], ['1/2', '1 1/4']].map(([d, l]) => end(d, 3, CARBIDE, l)), mm: [[4, 12], [6, 18], [8, 20], [10, 25], [12, 30]].map(([d, l]) => end(d, 3, CARBIDE, l)) },
  { id: 'single', group: 'carbide', name: 'Single flute', about: 'Sheet aluminum and plastic at the spindle speed a mill has: one edge leaves the most room for chips.',
    in: [end('1/8', 1, CARBIDE, '1/2'), end('3/16', 1, CARBIDE, '5/8'), end('1/4', 1, CARBIDE, '3/4')], mm: [end(3.175, 1, CARBIDE, 12), end(4, 1, CARBIDE, 12), end(6, 1, CARBIDE, 17)] },
  { id: 'corner', group: 'carbide', name: 'End mills with a corner radius', about: 'Rounded floors of pockets, and longer life in steel: a sharp corner chips first.',
    in: [end('1/4', 4, CARBIDE, '3/4', '1/4', 0.015), end('1/4', 4, CARBIDE, '3/4', '1/4', 0.03), end('3/8', 4, CARBIDE, '1', '3/8', 0.03), end('1/2', 4, CARBIDE, '1', '1/2', 0.03), end('1/2', 4, CARBIDE, '1', '1/2', 0.06)],
    mm: [end(6, 4, CARBIDE, 15, 6, 0.5), end(6, 4, CARBIDE, 15, 6, 1), end(8, 4, CARBIDE, 20, 8, 0.5), end(8, 4, CARBIDE, 20, 8, 1), end(10, 4, CARBIDE, 25, 10, 0.5), end(10, 4, CARBIDE, 25, 10, 1), end(12, 4, CARBIDE, 30, 12, 1)] },
  { id: 'ball', group: 'carbide', name: 'Ball end mills', about: 'Curved faces and round-bottomed grooves.',
    in: [['1/8', '1/2'], ['3/16', '5/8'], ['1/4', '3/4'], ['3/8', '1'], ['1/2', '1']].map(([d, l]) => ball(d, 2, CARBIDE, l)), mm: [[3, 6, 4], [4, 8], [6, 12], [8, 16], [10, 20]].map(([d, l, s]) => ball(d, 2, CARBIDE, l, s)) },
  { id: 'long', group: 'carbide', name: 'Long end mills', about: 'Deep walls. Take light cuts: they bend.',
    in: [['1/8', '1'], ['1/4', '1 1/2'], ['3/8', '1 3/4'], ['1/2', '2']].map(([d, l]) => end(d, 4, CARBIDE, l)), mm: [[6, 30], [8, 35], [10, 40], [12, 45]].map(([d, l]) => end(d, 4, CARBIDE, l)) },
  { id: 'micro', group: 'carbide', name: 'Small end mills', about: 'Narrow slots and tight corners. They break easily and want all the speed the spindle has.',
    in: [['1/32', '5/64'], ['3/64', '9/64'], ['1/16', '3/16'], ['5/64', '3/16'], ['3/32', '3/8']].map(([d, l]) => end(d, 2, CARBIDE, l, '1/8')), mm: [[1, 3], [1.5, 4], [2, 6], [2.5, 7]].map(([d, l]) => end(d, 2, CARBIDE, l, 4)) },
  { id: 'chamfer', group: 'carbide', name: 'Chamfer mills', about: 'Break the edges of a part, and cut small V grooves.',
    in: [pointed('1/8', 90, 0, 'chamfer mill', { flutes: 2, shank: 0.125 }), pointed('1/4', 90, 0, 'chamfer mill', { flutes: 4, shank: 0.25 }), pointed('1/4', 60, 0, 'chamfer mill', { flutes: 4, shank: 0.25 }), pointed('1/2', 90, 0, 'chamfer mill', { flutes: 4, shank: 0.5 })],
    mm: [pointed(6, 90, 0, 'chamfer mill', { flutes: 4, shank: 6 }), pointed(6, 60, 0, 'chamfer mill', { flutes: 4, shank: 6 }), pointed(10, 90, 0, 'chamfer mill', { flutes: 4, shank: 10 })] },
  { id: 'engrave', group: 'carbide', name: 'Engraving bits', about: 'Letters, scales and signs. The smaller the angle, the finer the line and the weaker the point.', look: 'Their points differ: measure yours, the width of a line goes by it.',
    in: [pointed('1/8', 30, 0.004, 'engraving bit', { use: 'engrave' }), pointed('1/8', 45, 0.004, 'engraving bit', { use: 'engrave' }), pointed('1/8', 60, 0.004, 'engraving bit', { use: 'engrave' }), pointed('1/4', 90, 0.008, 'engraving bit', { use: 'engrave' })],
    mm: [pointed(3.175, 30, 0.1, 'engraving bit', { use: 'engrave' }), pointed(3.175, 45, 0.1, 'engraving bit', { use: 'engrave' }), pointed(3.175, 60, 0.1, 'engraving bit', { use: 'engrave' }), pointed(6, 90, 0.2, 'engraving bit', { use: 'engrave' })] },

  { id: 'hss20', group: 'hss', name: 'End mills, 20 pieces', about: 'The cheap way to have every size: 2 and 4 flutes. Slower than carbide, and they forgive more.',
    in: [['3/16', '7/16', '1/2', '3/8'], ['1/4', '1/2', '5/8', '3/8'], ['5/16', '9/16', '3/4', '3/8'], ['3/8', '9/16', '3/4', '3/8'], ['7/16', '13/16', '1', '3/8'], ['1/2', '1', '1 1/4', '1/2'], ['9/16', '1 1/8', '1 3/8', '1/2'], ['5/8', '1 5/16', '1 5/8', '5/8'], ['11/16', '1 5/16', '1 5/8', '5/8'], ['3/4', '1 5/16', '1 5/8', '3/4']].flatMap(([d, two, four, s]) => [end(d, 2, HSS, two, s), end(d, 4, HSS, four, s)]),
    mm: [[3, 5, 8, 6], [4, 7, 11, 6], [5, 8, 13, 6], [6, 8, 13, 6], [8, 11, 19, 10], [10, 13, 22, 10], [12, 16, 26, 12], [14, 16, 26, 12], [16, 19, 32, 16], [20, 22, 38, 20]].flatMap(([d, two, four, s]) => [end(d, 2, HSS, two, s), end(d, 4, HSS, four, s)]) },
  { id: 'tslot', group: 'hss', name: 'T-slot cutters', about: 'T-slots, after an end mill has cut the slot over them. Named by the bolt.', look: 'Measure the neck: it has to fit the slot.',
    in: [['1/4', '9/16', '15/64', '17/64', '1/2'], ['5/16', '21/32', '17/64', '21/64', '1/2'], ['3/8', '25/32', '21/64', '13/32', '3/4'], ['1/2', '31/32', '25/64', '17/32', '3/4'], ['5/8', '1 1/4', '31/64', '21/32', '1'], ['3/4', '1 15/32', '5/8', '25/32', '1']].map(([bolt, d, h, n, s]) => headed('undercut', d, h, n, bolt, 'T-slot cutter', s)),
    mm: [['M6', 12.5, 6, 5, 10], ['M8', 16, 8, 7, 10], ['M10', 18, 8, 8, 12], ['M12', 21, 9, 10, 12], ['M14', 25, 11, 12, 16], ['M18', 32, 14, 15, 16]].map(([, d, h, n, s]) => headed('undercut', d, h, n, '', 'T-slot cutter', s)) },
  { id: 'dovetail', group: 'hss', name: 'Dovetail cutters', about: 'Slides and fixtures: 45\u00b0 and 60\u00b0. The slot between is cleared with an end mill first.',
    in: [['3/8', '1/8', '3/16', '3/8'], ['1/2', '5/32', '1/4', '3/8'], ['3/4', '1/4', '5/16', '3/8'], ['1 3/8', '7/16', '9/16', '5/8']].flatMap(([d, a, b, s]) => [headed('dovetail', d, a, 0, '', '45-deg dovetail cutter', s, { angle: 45 }), headed('dovetail', d, b, 0, '', '60-deg dovetail cutter', s, { angle: 60 })]),
    mm: [[16, 4, 6.3, 12], [20, 5, 8, 12], [25, 6.3, 10, 12], [32, 8, 12.5, 16]].flatMap(([d, a, b, s]) => [headed('dovetail', d, a, 0, '', '45-deg dovetail cutter', s, { angle: 45 }), headed('dovetail', d, b, 0, '', '60-deg dovetail cutter', s, { angle: 60 })]) },
  { id: 'keyseat', group: 'hss', name: 'Key seat cutters', about: 'Seats for Woodruff keys, and grooves in a wall.',
    in: [['404', '1/2', '1/8', 0.19], ['505', '5/8', '5/32', 0.25], ['606', '3/4', '3/16', 0.28], ['807', '7/8', '1/4', 0.34], ['808', '1', '1/4', 0.34]].map(([no, d, h, n]) => headed('undercut', d, h, n, `#${no}`, 'key seat cutter', '1/2')) },
  { id: 'saw', group: 'hss', name: 'Slitting saws', about: 'Cut off, and saw narrow slots such as those of a clamp. On an arbor of 1 in.', look: 'Say how thick your arbor is under the saw (N in its words): until then no slots in a wall are planned with them.',
    in: ['1/32', '1/16', '3/32', '1/8'].map((h) => headed('undercut', '2 3/4', h, 0, '', `slitting saw, ${h} thick`, 0)) },
  { id: 'rounding', group: 'hss', name: 'Corner rounding mills', about: 'A round edge all along a part, in two passes and without ridges.', look: 'Measure the small end of yours, the part that goes beside the edge, and correct it in its words: the way goes by it.',
    in: [['1/16', '7/16', '5/16', '3/8'], ['3/32', '1/2', '5/16', '3/8'], ['1/8', '5/8', '3/8', '1/2'], ['3/16', '7/8', '1/2', '1/2'], ['1/4', '1', '1/2', '1/2']].map((q) => rounding(...q)) },

  { id: 'drills', group: 'hole', name: 'Drill index', about: 'Every hole and every tap drill up to 1/2 in (13 mm): the set to have. Fractions, numbers and letters, or half millimetres and the sizes for taps.',
    in: index115(), mm: [...new Set([...Array(25).keys()].map((i) => 1 + i / 2).concat(3.3, 4.2, 6.8, 10.2))].sort((a, b) => a - b).map(metricDrill) },
  { id: 'spot', group: 'hole', name: 'Spot and center drills', about: 'A small dimple first, so that the drill starts where it should.', look: 'Center drills are made for the lathe: spot with a spot drill where you have one.',
    in: [spot('1/8', 90, CARBIDE), spot('1/4', 90, CARBIDE), spot('3/8', 90, COBALT), spot('1/2', 90, COBALT), center(1, '1/8', 0.047), center(2, '3/16', 0.078), center(3, '1/4', 0.109), center(4, '5/16', 0.125), center(5, '7/16', 0.1875)],
    mm: [spot(4, 90, CARBIDE), spot(6, 90, CARBIDE), spot(8, 90, COBALT), spot(10, 90, COBALT), spot(12, 90, COBALT)] },
  { id: 'sink', group: 'hole', name: 'Countersinks', about: 'Seats for flat head screws: 82\u00b0 for inch screws, 90\u00b0 for metric ones. They also take the edge off holes.',
    in: ['1/4', '3/8', '1/2', '5/8', '3/4', '1'].map((d) => pointed(d, 82, 0, 'countersink', { made: HSS })), mm: [[6.3, 1.5], [8.3, 2], [10.4, 2.5], [12.4, 2.8], [16.5, 3.2], [20.5, 3.5]].map(([d, t]) => pointed(d, 90, t, 'countersink', { made: HSS, flutes: 3 })) },
  { id: 'counterbore', group: 'hole', name: 'Counterbores', about: 'Seats for socket head screws, in one plunge. A pin goes into the hole that was drilled first.',
    in: [['#6', '9/32'], ['#8', '5/16'], ['#10', '3/8'], ['1/4', '7/16'], ['5/16', '17/32'], ['3/8', '5/8'], ['1/2', '13/16']].map((q) => counterbore(...q)), mm: [['M3', 6.5], ['M4', 8], ['M5', 10], ['M6', 11], ['M8', 15], ['M10', 18], ['M12', 20]].map((q) => counterbore(...q)) },
  { id: 'taps', group: 'hole', name: 'Taps, spiral point', about: 'Threads right through: they push the chips out ahead. For the machine, in a floating holder.', look: 'Threads are tapped where there is a tap for them, unless "This shop" says that they are milled.',
    in: [['#4-40', 0.112, '#43'], ['#6-32', 0.138, '#36'], ['#8-32', 0.164, '#29'], ['#10-24', 0.19, '#25'], ['#10-32', 0.19, '#21'], ['1/4-20', 0.25, '#7'], ['5/16-18', 0.3125, 'F'], ['3/8-16', 0.375, '5/16'], ['1/2-13', 0.5, '27/64']].map((q) => tap(...q)),
    mm: [['M3x0.5', 3, '2.5 mm'], ['M4x0.7', 4, '3.3 mm'], ['M5x0.8', 5, '4.2 mm'], ['M6x1', 6, '5 mm'], ['M8x1.25', 8, '6.8 mm'], ['M10x1.5', 10, '8.5 mm'], ['M12x1.75', 12, '10.2 mm']].map((q) => tap(...q)) },
  { id: 'threadmill', group: 'hole', name: 'Thread mills, one tooth', about: 'One cutter for many threads, inch and metric: it goes round in the hole. No tap to break, and no floating holder.',
    in: [threadMill('#6', 0.1, 0.02, 0.06, 3), threadMill('#8', 0.12, 0.025, 0.075, 3), threadMill('1/4', 0.18, 0.04, 0.12, 3), threadMill('5/16', 0.24, 0.05, 0.16, 4), threadMill('1/2', 0.37, 0.08, 0.25, 4)],
    mm: [threadMill('M3', 2.4, 0.4, 1.4, 3), threadMill('M5', 3.9, 0.75, 2.3, 3), threadMill('M8', 6.1, 1.25, 4, 4), threadMill('M10', 7.7, 1.5, 4.8, 4)] },
  { id: 'reamers', group: 'hole', name: 'Reamers for dowel pins', about: 'Holes to a size: 0.001 in under for a pin that stays, 0.001 in over for one that slides. In metric H7.',
    in: ['1/8', '3/16', '1/4', '5/16', '3/8', '7/16', '1/2'].flatMap((d) => [reamer(+(v(d) - 0.001).toFixed(4), d, ', 0.001 under for a press fit'), reamer(+(v(d) + 0.001).toFixed(4), d, ', 0.001 over for a slip fit')]), mm: [3, 4, 5, 6, 8, 10, 12].map((d) => reamer(d, '', ', H7')) },
];
export const groups = GROUPS;

// ---------------------------------------------------------------- in words
const short = (n, k = 4) => String(+n.toFixed(k));
/** a tool in the words of a tool table. metric: its own measures are in mm; mm: the table is. What stands in the brackets is in the table's unit */
export function wordsOf(q, metric, mm) {
  const tag = (n) => short(metric === mm ? n : metric ? n / 25.4 : n * 25.4), size = q.called ? `${q.called} ` : `${sizeWords(q.d, metric)} `;
  let head = '';
  if (q.type) head = kindWords(q.type, { DC: String(q.d), RE: String(q.r || 0) }, metric, mm);
  else {
    const args = { BULL: () => ` R${tag(q.r)}`, BALL: () => '', CHAMFER: () => ` ${q.angle}${q.tip ? ` T${tag(q.tip)}` : ''}`, DRILL: () => ` ${q.angle}`, TSLOT: () => ` H${tag(q.h)}${q.neck ? ` N${tag(q.neck)}` : ''}` }[q.tag];
    head = `${q.tag ? `[${q.tag}${args()}] ` : ''}${size}${q.name}`;
  }
  const said = [head, q.flutes ? `${q.flutes} flute` : '', q.inserts ? `${q.inserts} insert${q.inserts === 1 ? '' : 's'}` : '', q.center === false ? 'no center' : '', q.made].filter(Boolean).join(', ');
  return withLengths(said, q.edge ? short(q.edge) : '', q.shank ? short(q.shank) : '', metric);
}
/** the tools of a set, as readTools() in tool_lists.js gives a file's: numbered from 1. metric: its millimetre tools, where it has both; mm: the table is in mm */
export function toolsOf(set, metric, mm) {
  const own = set[metric ? 'mm' : 'in'] ? !!metric : !metric, list = set[own ? 'mm' : 'in'];
  return list.map((q, i) => ({ tool: i + 1, diameter: +(q.d * (own === !!mm ? 1 : own ? 1 / 25.4 : 25.4)).toFixed(5), comment: wordsOf(q, own, mm) }));
}
/** is a set there only in the other unit? */
export const otherUnit = (set, metric) => !set[metric ? 'mm' : 'in'];
/** what is in it, in a few words: "1/8, 3/16, 1/4 in", "115 pieces, 0.04 to 0.5 in" */
export function sizesOf(set, metric) {
  const own = otherUnit(set, metric) ? !metric : !!metric, list = set[own ? 'mm' : 'in'], unit = own ? 'mm' : 'in', all = list.map((q) => q.d), one = (q) => (own ? short(q, 3) : sizeWords(q, false).replace(/ in$/, ''));
  if (list.length > 20) return `${one(Math.min(...all))} to ${one(Math.max(...all))} ${unit}`;
  const names = list.map((q) => (q.called ? q.called.replace(/ and up$/, '+') : '')), named = names.every(Boolean) ? [...new Set(names)] : null;
  return named ? `${named.join(', ')}${/^[#M]|-/.test(named[0]) ? '' : ' in'}` : `${[...new Set(all)].map(one).join(', ')} ${unit}`;
}
