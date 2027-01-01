// part_materials.js - what can be cut here, and how: speeds, feeds and depths for high-speed steel and for carbide, how hard quick roughing may
// push, what a pound weighs and roughly costs, how people write its name, and the one line that says what it needs. Only tables and the
// functions that read them: no page, no imports. part_cam.js hands MATERIALS and materialOf() on. The assistant's own programs have the same
// numbers and names in Python (CUTTING and material_of() in server/assistant/cad_cam_engine.py; test_materials.py holds the two together).
// Where the numbers come from, and the ranges they are chosen from: README, "Materials and their speeds". They are for a 5 hp mill that turns
// 3750 a minute at most: a cut that could have gone faster costs a minute, one that is too fast costs the tool.

export const MATERIALS = {
  // surface speeds in ft/min for plain HSS tools; feeds as a share of the tool's diameter per turn or
  // tooth; pockets are cleared deep × the diameter at a time, stepping over step × the diameter;
  // power: cubic inches a minute that one horsepower takes off
  // ramp: how steep a way down through metal is at the most, 0.07 is 4 degrees: end mills stand 3 to 10 in soft metals and 1 to 3 in steel, at half the feed (SHARES in part_cam.js)
  aluminum: { name: 'ALUMINUM', drill: 200, mill: 300, tap: 50, turn: 0.018, tooth: 0.008, ramp: 0.07, deep: 0.5, step: 0.4, passes: 2, power: 4 },
  brass: { name: 'BRASS', drill: 150, mill: 200, tap: 50, turn: 0.016, tooth: 0.007, ramp: 0.07, deep: 0.5, step: 0.4, passes: 2, power: 2.5 },
  steel: { name: 'MILD STEEL', drill: 80, mill: 80, tap: 25, turn: 0.012, tooth: 0.005, ramp: 0.04, deep: 0.25, step: 0.35, passes: 3, power: 1.2 },
  stainless: { name: 'STAINLESS', drill: 45, mill: 50, tap: 12, turn: 0.010, tooth: 0.004, ramp: 0.02, deep: 0.2, step: 0.3, passes: 3, power: 0.9 },
  plastic: { name: 'PLASTIC', drill: 200, mill: 300, tap: 50, turn: 0.016, tooth: 0.010, ramp: 0.07, deep: 0.75, step: 0.45, passes: 1, power: 10 },
  // from here on behind "More" (EVERYDAY). dry: its programs leave the coolant off
  alloy: { name: 'ALLOY STEEL, ANNEALED', drill: 50, mill: 60, tap: 18, turn: 0.010, tooth: 0.0045, ramp: 0.03, deep: 0.22, step: 0.33, passes: 3, power: 0.8 },
  prehard: { name: 'PRE-HARD STEEL, 4140 PH', drill: 35, mill: 40, tap: 10, turn: 0.008, tooth: 0.004, ramp: 0.02, deep: 0.18, step: 0.3, passes: 4, power: 0.7 },
  toolsteel: { name: 'TOOL STEEL, ANNEALED', drill: 35, mill: 40, tap: 10, turn: 0.008, tooth: 0.004, ramp: 0.02, deep: 0.18, step: 0.3, passes: 4, power: 0.7 },
  iron: { name: 'CAST IRON', drill: 50, mill: 60, tap: 25, turn: 0.012, tooth: 0.005, ramp: 0.04, deep: 0.25, step: 0.35, passes: 3, power: 1.3, dry: true },
  bronze: { name: 'BRONZE', drill: 60, mill: 90, tap: 25, turn: 0.012, tooth: 0.005, ramp: 0.04, deep: 0.3, step: 0.35, passes: 3, power: 1 },
  copper: { name: 'COPPER', drill: 90, mill: 100, tap: 25, turn: 0.012, tooth: 0.005, ramp: 0.04, deep: 0.3, step: 0.35, passes: 3, power: 0.9 },
  titanium: { name: 'TITANIUM', drill: 20, mill: 30, tap: 8, turn: 0.008, tooth: 0.003, ramp: 0.015, deep: 0.15, step: 0.3, passes: 4, power: 0.6, flood: true },
  acrylic: { name: 'ACRYLIC', drill: 100, mill: 300, tap: 20, turn: 0.012, tooth: 0.012, ramp: 0.05, deep: 0.5, step: 0.4, passes: 2, power: 10 },
  wood: { name: 'WOOD', drill: 150, mill: 450, tap: 30, turn: 0.016, tooth: 0.012, ramp: 0.07, deep: 0.5, step: 0.4, passes: 1, power: 12, dry: true },
  board: { name: 'TOOLING BOARD', drill: 200, mill: 450, tap: 30, turn: 0.016, tooth: 0.012, ramp: 0.07, deep: 0.75, step: 0.45, passes: 1, power: 15, dry: true },
  composite: { name: 'G10, CARBON PLATE', drill: 60, mill: 100, tap: 15, turn: 0.010, tooth: 0.005, ramp: 0.03, deep: 0.3, step: 0.35, passes: 3, power: 5, dry: true },
};
// the same for solid carbide and inserts, most: the biggest bite of a tooth. Starting values on the careful side, for a
// machine without flood at full pressure
export const CARBIDE = {
  aluminum: { drill: 400, mill: 800, tooth: 0.010, most: 0.006 },
  brass: { drill: 250, mill: 500, tooth: 0.009, most: 0.005 },
  steel: { drill: 180, mill: 350, tooth: 0.006, most: 0.004 },
  stainless: { drill: 100, mill: 200, tooth: 0.005, most: 0.0035 },
  plastic: { drill: 300, mill: 800, tooth: 0.012, most: 0.008 },
  alloy: { drill: 140, mill: 250, tooth: 0.005, most: 0.0035 },
  prehard: { drill: 90, mill: 170, tooth: 0.004, most: 0.003 },
  toolsteel: { drill: 90, mill: 150, tooth: 0.004, most: 0.003 },
  iron: { drill: 130, mill: 225, tooth: 0.006, most: 0.004 },
  bronze: { drill: 140, mill: 225, tooth: 0.006, most: 0.004 },
  copper: { drill: 150, mill: 225, tooth: 0.006, most: 0.004 },
  titanium: { drill: 50, mill: 100, tooth: 0.004, most: 0.0025 },
  acrylic: { drill: 150, mill: 500, tooth: 0.014, most: 0.008 },
  wood: { drill: 250, mill: 800, tooth: 0.016, most: 0.008 },
  board: { drill: 300, mill: 800, tooth: 0.016, most: 0.008 },
  composite: { drill: 180, mill: 250, tooth: 0.007, most: 0.003 },
};
// quick roughing (part_adaptive.js). side: the biggest bite, push: how hard the cutter may be pushed, as the depth of a full slot, both shares of
// its diameter; quick: how much faster its edges may go than in a slot, being in the metal so little of the time (carbide)
export const LIGHT = {
  aluminum: { side: 0.2, push: 0.5, quick: 1 },
  brass: { side: 0.18, push: 0.5, quick: 1.2 },
  steel: { side: 0.12, push: 0.35, quick: 1.25 },
  stainless: { side: 0.1, push: 0.28, quick: 1.2 },
  plastic: { side: 0.25, push: 0.75, quick: 1 },
  alloy: { side: 0.11, push: 0.3, quick: 1.1 },
  prehard: { side: 0.09, push: 0.25, quick: 1 },
  toolsteel: { side: 0.09, push: 0.25, quick: 1 },
  iron: { side: 0.12, push: 0.35, quick: 1 },
  bronze: { side: 0.14, push: 0.38, quick: 1 },
  copper: { side: 0.14, push: 0.38, quick: 1 },
  titanium: { side: 0.08, push: 0.21, quick: 1 },
  acrylic: { side: 0.2, push: 0.5, quick: 1 },
  wood: { side: 0.2, push: 0.5, quick: 1 },
  board: { side: 0.25, push: 0.75, quick: 1 },
  composite: { side: 0.14, push: 0.38, quick: 1 },
};

// ---------------------------------------------------------------- on the page
/** the ones that stand first in the list; the others are behind "More" */
export const EVERYDAY = ['aluminum', 'steel', 'stainless', 'brass', 'plastic'];
const LABELS = { plastic: 'Plastic: delrin, nylon', prehard: 'Pre-hard steel: 4140 PH, P20', alloy: 'Alloy steel, annealed: 4140', toolsteel: 'Tool steel, annealed: O1, A2, D2', bronze: 'Bronze, also aluminum bronze', wood: 'Wood, plywood, MDF', composite: 'G10, carbon plate' };
/** what stands in the list for a material */
export const labelOf = (id) => LABELS[id] || (MATERIALS[id] ? MATERIALS[id].name.charAt(0) + MATERIALS[id].name.slice(1).toLowerCase() : id);
const WORDS = { alloy: 'alloy steel', prehard: 'pre-hard steel', toolsteel: 'tool steel', iron: 'cast iron', board: 'tooling board', composite: 'G10 or carbon plate' };
/** a material in the middle of a sentence: "in cast iron" */
export const wordOf = (id) => WORDS[id] || id;
// what it needs, in one plain line
const NEEDS = {
  alloy: 'Annealed only, and with coolant. 4140 is often sold pre-hard: choose Pre-hard steel for that, or when nobody knows',
  prehard: 'For steel of about 28 to 32 HRC. Coolant, a firm grip and short tools. Hardened steel needs other tools and speeds',
  toolsteel: 'Annealed only, as it is sold, and with coolant. Once it is hardened these speeds ruin the tool',
  iron: 'Cut it dry: the program leaves the coolant off. Suck the black dust up and wipe the ways, it wears them',
  bronze: 'Sharp tools. The speeds are slow enough for aluminum bronze, the tough one',
  copper: 'It is soft and sticks to the tool: sharp tools and coolant',
  titanium: 'Flood it, and never let the tool rub: keep the feed up and don\'t stop in a cut. Fine chips can burn: clear them away',
  acrylic: 'Sharp, polished tools made for plastic, or it melts and cracks. Try the coolant on a scrap first; never use alcohol or solvent',
  wood: 'Cut it dry: the program leaves the coolant off. Suck the dust away, wear a mask, and never let the tool stand still in it: it burns',
  board: 'Cut it dry: the program leaves the coolant off. Suck the dust away and wear a mask',
  composite: 'The dust harms lungs, and carbon dust shorts out electronics: suck it up at the cutter and wear a mask. Cut dry, with carbide tools',
};
/** what a material needs, one plain line, or '' */
export const needOf = (id) => NEEDS[id] || '';
/** the notes a program in this material comes with. cuts: [{use, hss: is its tool of high-speed steel, tool: its number}]; coolant: the shop's, 'mist' or 'none', else flood */
export function materialNotes(id, cuts = [], coolant = '') {
  const m = MATERIALS[id], need = needOf(id);
  if (!m || !need) return [];
  const says = wordOf(id).charAt(0).toUpperCase() + wordOf(id).slice(1), out = [`${says}: ${need.charAt(0).toLowerCase()}${need.slice(1)}`];
  if (m.flood && ['mist', 'none'].includes(coolant)) out.push(`${says} needs flood, and programs here switch ${coolant === 'none' ? 'no coolant' : 'only mist'} on: it is said on Tools`);
  const soft = id === 'composite' ? [...new Set(cuts.filter((c) => c.hss && ['mill', 'ball', 'face', 'bull', 'drill'].includes(c.use)).map((c) => `T${c.tool}`))] : [];
  if (soft.length) out.push(`${soft.join(', ')}: high-speed steel, which glass and carbon fibers dull in minutes. Use carbide`);
  return out;
}

// ---------------------------------------------------------------- what it weighs and costs
// g/cm³: 6061, free-cutting brass, mild steel, 304, acetal, 4140, P20, O1, gray iron, C932, C110, Ti-6Al-4V, cast acrylic, oak, a middling board, G10
export const DENSE = { aluminum: 2.70, brass: 8.49, steel: 7.85, stainless: 8.00, plastic: 1.41, alloy: 7.85, prehard: 7.85, toolsteel: 7.83, iron: 7.2, bronze: 8.9, copper: 8.94, titanium: 4.43, acrylic: 1.19, wood: 0.72, board: 0.7, composite: 1.85 };
// other ones by their names, which have a price of their own then
const NAMED = [['bronze', /alum|\bc?95[45]/, 7.5], ['plastic', /nylon/, 1.14], ['plastic', /hdpe|uhmw|polyeth/, 0.95], ['plastic', /polyprop/, 0.91], ['plastic', /\babs\b/, 1.05], ['plastic', /polycarb/, 1.2],
  ['plastic', /peek/, 1.31], ['plastic', /ptfe|teflon/, 2.18], ['composite', /phenolic/, 1.36], ['composite', /carbon|cfrp/, 1.55], ['wood', /mdf|hdf/, 0.75], ['wood', /plywood/, 0.6], ['wood', /maple/, 0.7], ['wood', /birch/, 0.65], ['wood', /walnut/, 0.61], ['wood', /pine|cedar|spruce|\bfir\b|softwood/, 0.5]];
/** g/cm³ of a kind of it that weighs something else, or null */
export function kindOf(id, words) { const w = String(words || '').toLowerCase(), hit = NAMED.find(([k, is]) => k === id && is.test(w)); return hit ? hit[2] : null; }
/** dollars a pound, small pieces, very roughly, until the shop says what it pays (end of 2026; README says where from) */
export const ROUGH = { aluminum: 5, brass: 9, steel: 2, stainless: 6, plastic: 8, alloy: 3, prehard: 4, toolsteel: 8, iron: 4, bronze: 12, copper: 9, titanium: 30, acrylic: 6, wood: 3, board: 12, composite: 15 };

// ---------------------------------------------------------------- its name as people write it
// material_of() in cad_cam_engine.py has the same lists. null: there are no speeds for it here
const NAMES = [      // words first: "6150 steel" and "aluminum bronze" are no aluminum
  ['stainless', /stainless|\b(?:ss|inox)\b/],
  [null, /inconel|monel|hastelloy|magnesium|beryll|\bbecu\b|\bc172\b|\bar-? ?[2-6]00f?\b/],
  ['titanium', /titan|\bti\b|6al/],
  ['iron', /cast ?-?iron|\bgg+g? ?-?\d|ductile|gr[ae]y iron|meehanite|\ba48\b|\b65-45-12\b/],
  ['bronze', /bronze|\bc(?:932|954|955|544|510|907|863)(?:00)?\b/],
  ['copper', /copper|\bc1(?:01|10|45|47)(?:00)?\b/],
  ['brass', /brass/],
  ['prehard', /\bpre-? ?hard/],
  [null, /^(?!.*alum).*(?:\bhardened|\b[4-6]\d ?(?:h?rc)\b|\b(?:h?rc) ?[4-6]\d\b)/],
  ['=', /steel|\bmild\b|\b[ch]rs\b|chromoly|chrome-? ?mol/],            // which one its grade says (GRADES)
  ['aluminum', /alum|\balu?\b|dural|\bmic-?6\b/],
  ['composite', /\bg-?1[01]\b|fr-?4|fib(?:er|re) ?-?glass|glass ?-?epoxy|carbon ?-?(?:fib|plate|sheet)|\b[cg]frp\b|phenolic/],
  ['board', /tooling ?-?board|model(?:l)?ing ?-?board|tooling foam|(?:polyurethane|\bpu) (?:foam|board)/],
  ['acrylic', /acryl(?!on)|plexi|\bpmma\b/],
  ['plastic', /plastic|delrin|acetal|\bpom\b|nylon|hdpe|uhmw|acrylon|\bpvc\b|\babs\b|poly|peek|ptfe|teflon/],
  ['wood', /wood|\b[mh]df\b|\b(?:oak|maple|pine|birch|walnut|cherry|beech|poplar|cedar|spruce|fir|ash|mahogany|teak)\b/],
];
const GRADES = [     // "4140" alone is taken for the harder one that it often is: too slow for the other, but no tool is lost
  ['stainless', /\b(?:aisi ?)?(?:30[1-4]|316|321|410|416|420|430|440|1[57]-[457])[a-z]*\b|\b1\.4\d{3}/],
  ['toolsteel', /tool ?-?steel|high ?-?speed ?-?steel|\b(?:w1|o1|o2|a2|a6|d2|s7|h1[13]|l6)\b|\b1\.[23]\d{3}\b/],
  ['alloy', /^(?=.*anneal).*(?:\b41[45]\d\b|\b41l40\b|\b43\d\d\b|42crmo|34crnimo|\b1\.(?:7225|6582)\b)/],
  ['prehard', /\bp-?20\b|\b41[45]\d(?:ph|ht)?\b|\b41l40\b|\b43\d\d(?:ph|ht)?\b|42crmo|34crnimo|\b1\.(?:7225|6582)\b/],
  ['alloy', /alloy steel|chromoly|chrome-? ?mol|spring steel|\b(?:41\d\d|86\d\d|51[2-6]0|6150|9310|52100|10[6-9]\d)[a-z]*\b|\b1\.[5-8]\d{3}\b/],
  ['steel', /\b(?:rrs|a36|12l14|1215)\b|\b1[01]\d\d[a-z]*\b|\bst ?\d\d|\bs(?:235|275|355)|\b1\.[01]\d{3}\b/],
  ['aluminum', /\b(?:alu?|a)?-?(?:[257]0\d\d|60\d\d|61[016]\d|6262|6351|2219|7175)(?:-?[tho]\d*)?\b/],
  ['brass', /\bc?360\b/],
];
/** the key in MATERIALS for a material by its name or grade ("6061T6", "1018 CRS", "304"); '' is aluminum; null: no speeds for it */
export function materialOf(words) {
  const low = (String(words ?? '').trim() || 'aluminum').toLowerCase().replace(/\s+/g, ' '), of = (list) => list.find(([, is]) => is.test(low));
  const hit = of(NAMES) || of(GRADES);
  if (!hit) return null;
  return hit[0] === '=' ? (of(GRADES.slice(0, 5)) || ['steel'])[0] : hit[0];
}

// Can this spindle turn this tap? A tap's feed is its thread's pitch and can't be made smaller: where a small motor stands still, the feed goes on and the tap breaks.
// Lengths are inches, turning forces inch-pounds.
// what makers of taps reckon with, pitch x pitch x diameter x what the metal stands / 8, is for a new one. A dull one, and chips in its flutes, take about a third more
const DULL = 1.3, PIPE = 2;             // (a pipe tap cuts with all of its teeth, not only with those of its tip)
const SHORT = 1.5;                      // for the few seconds of a thread a motor gives half as much again as it does all day

/** what it takes to turn it. mat: a row of MATERIALS; t: {major, pitch, npt} */
export const tapTakes = (mat, t) => DULL * (t.npt ? PIPE : 1) * t.pitch * t.pitch * t.major * (396000 / mat.power) / 8;
/** what the spindle gives at such a speed. power(rpm): horsepower at the tool */
export const spindleGives = (power, rpm) => SHORT * power(rpm) * 63025 / rpm;
/** the speed to tap at: this one, or that of the low gear (0: there is none) where only that is strong enough; null: this spindle can't */
export function tapSpeed(mat, t, rpm, power, low) {
  const needs = tapTakes(mat, t), slow = low && rpm > low ? Math.floor(low / 10) * 10 : rpm;
  return spindleGives(power, rpm) >= needs ? rpm : spindleGives(power, slow) >= needs ? slow : null;
}
