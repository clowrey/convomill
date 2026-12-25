// part_kinds.js - the parts that are made from a few choices, their sizes coming out of tables: what "A usual part, by its sizes" under New shows, in groups, and how one of them is found by a word.
// Each begins from the example of that name (examples/parts/NAME.py): a new one is a line here and an example. Pure data and functions, no DOM (test_part_kinds.mjs).

/** [the example it begins from, its name, one line, other words it is looked for by] */
export const KINDS = [
  ['Pipes, motors and bearings', [
    ['pipe_flange', 'Pipe flange', 'Class 150 or PN16, slip-on or blind, 1/2 to 4 in, or your own bolt circle', 'asme ansi b16.5 en 1092 din dn nps gasket bolt circle steam water ring plate'],
    ['bearing_housing', 'Bearing housing', 'A square or round flange or a pillow block, for 608 and 6000 to 6206', 'ball bearing block plummer fit press circlip snap ring shaft 6000 6001 6002 6003 6004 6005 6006 6200 6201 6202 6203 6204 6205 6206'],
    ['motor_plate', 'Motor plate or bracket', 'NEMA 17, 23, 34 or servo, with slots to tighten the belt', 'mount stepper motor angle l bracket foot tension'],
  ]],
  ['On a shaft', [
    ['shaft_collar', 'Shaft collar', 'Clamping, in one piece or two halves, or with a set screw, 1/4 to 2 in, 6 to 50 mm', 'clamp ring stop split locking'],
    ['shaft_coupling', 'Rigid coupling', 'Joins two shafts, also of two sizes', 'clamp sleeve coupler joint connector'],
  ]],
  ['To hold work on the mill', [
    ['t_nut', 'T-nut', 'For slots of 7/16 to 13/16 in and 8 to 22 mm', 'tee nut t-slot tslot table stud din 508'],
    ['step_block', 'Step block and clamp', 'Stairs that hold a clamp at any height, and the clamp', 'strap clamp setup hold down stairs t-slot table'],
    ['vise_jaw', 'Soft vise jaw', 'For 4 and 6 in vises: plain, with a step or a V', 'jaws soft jaw vice holding round step v-block'],
  ]],
  ['Gears, belts and chains', [
    ['spur_gear', 'Spur gear', 'Straight teeth outside. Also its mate, or only a part of the way round (a sector)', 'module diametral pitch teeth pinion cog wheel sector'],
    ['ring_gear', 'Ring gear', 'Teeth inside a ring, and holes to screw it down', 'internal teeth planetary annulus'],
    ['gear_rack', 'Rack', 'A straight bar with teeth', 'gear teeth linear pinion'],
    ['belt_pulley', 'Belt pulley', 'For toothed belts: GT2, HTD, T5, T10, XL and L', 'timing belt teeth synchronous gt2 htd wheel'],
    ['sprocket', 'Sprocket', 'For roller chain, inch or metric', 'chain wheel teeth 40 08b ansi roller'],
    ['clock_wheel', 'Clock wheel', 'Cycloidal teeth, wheel or pinion', 'gear teeth cycloid watch'],
  ]],
];
/** what is not offered, and why */
export const NOT_HERE = [
  'V-belt pulleys. Their groove runs round the rim, under its edge: a cutter that only comes from above can\'t reach it. Turn them on a lathe.',
  'Helical and herringbone gears, worm wheels, spiral bevel and hypoid gears. Their teeth wind round, so a cutter from above can\'t reach their undersides. They need more axes or a gear cutting machine.',
  'Straight bevel gears. They can be reached from above, but a small ball end mill takes hours for one.',
];
const plain = (s) => s.toLowerCase().replace(/[-_\u2010-\u2015]+/g, ' ');
/** all that one of them can be found by; '': it is none of them */
export function wordsOf(stem) {
  const s = String(stem).toLowerCase();
  for (const [, list] of KINDS) for (const [id, name, line, more] of list) if (id === s) return `${name} ${line} ${more}`;
  return '';
}
const split = (s) => plain(s).split(/[^a-z0-9./]+/).filter(Boolean);
const is = (all, w) => all.some((q) => q.startsWith(w)) || (w.length > 3 && w.endsWith('s') && is(all, w.slice(0, -1)));          // a plural s is let go
/** the groups with what these words are said of: each has to begin one of its words. Without a word all of them. A size beside a word ("2 inch flange") says nothing: it is chosen later. Alone it finds what names it: 6204 */
export function kindsFor(find = '') {
  const typed = split(find), named = typed.filter((w) => !/^([\d./]+|in|inch|mm)$/.test(w)), said = named.length ? named : typed;
  return KINDS.map(([group, list]) => [group, list.filter(([id]) => { const all = split(`${id} ${wordsOf(id)}`); return said.every((w) => is(all, w)); })]).filter(([, list]) => list.length);
}
/** what is said of a kind that is not made here, when it is looked for */
export const notHereFor = (find) => NOT_HERE.filter((t) => { const typed = split(find), all = split(t.split('.')[0]); return typed.length && typed.every((w) => is(all, w)); });
