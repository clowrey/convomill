// part_cam.js - from a part's holes and declared threads to a list of cuts: which tool, how deep, how
// fast, in what order. It knows nothing of G-code or the conversational: part_post.js writes either
// from this list. Lengths are inches (as the tool table), in the setup's program coordinates.
import { ONLY, slantName, sharedNames, outlineSize, openSize } from './pockets/pocket_name.js';
import { leftBy, rings, fence, bayOf, hangsOut, stillFull, floorOf as bottomOf, afresh, kept, clearPath, skimmed, wallPath, follow, outOfReach, ridgeLeft, clearedUnder, wentLow, pen, layersOf } from './pockets/part_pockets.js';
import { outlinePath, tabsOf, tabPair, farthest, outOf } from './outside/part_outline.js';
import { withBox, part as pieceOf, distance, at as along, lengthOf, least as leastOf, most as mostOf, DRAWN } from './pockets/part_offset.js';
import { faceRegion, facePath, overAll } from './outside/part_face.js';
import { chamferRuns, chamferPath } from './edges/part_chamfer.js';
import { floorFillet, filletPath } from './edges/part_fillet.js';
import { lightCut, lightPocket, lightOutline, lightRest, lightBulk, minutesOf } from './pockets/part_adaptive.js';
import { spaceOf, sizesOf, bestWay } from './pockets/part_rough.js';
import { cleanMachine, MACHINE, speedKind, mineFor, isBy } from './speeds-and-feeds/machine_time.js';
import { sharpEdges, standing, edgeRuns } from './edges/part_edges.js';
import { engraveCuts } from './letters/part_engrave.js';
import { passFor, lastPass, staysOver, goesDown, longer, clearOf, standsBeside, barsOf, checkReach } from './tools/part_reach.js';
import { inTheWay, clipped } from './holding/part_clamps.js';
import { cutShort, bridges } from './holding/part_moved.js';
import { planRing, splitAt, rimIn, fitsIn, clampsFit, blockFor, ringWide, cutsInMetal, slower } from './holding/part_free.js';
import { reachOf } from './several-parts/part_copies.js';
import { slowDown } from './check/part_down.js';
import { checked, another } from './outside/part_again.js';
import { carveCuts } from './letters/part_carve.js';
import { insertOf, comesFlat, asInsert, limitsOf, layerFor, insertSpeeds, insertDrill, slopeOn, windPath, checkMiddle } from './tools/part_inserts.js';
import { roundCuts, nearOnly } from './edges/part_forms.js';
import { formUse, pilotIn } from './tools/tool_forms.js';
import { tapSpeed } from './tools/tap_force.js';
import { MATERIALS, CARBIDE, materialOf } from './speeds-and-feeds/part_materials.js';
import { clearBy } from './speeds-and-feeds/part_quicken.js';
import { openAbove } from './grooves/part_vee.js';
import { boreHook, reamsFor, widestHeld } from './tight-sizes/part_tight.js';
import { Sum } from './part_shelf.js';
import { canStick, holderOf, ringsOf } from './tools/holder.js';
import { costOf, fetchOf, hasLevels, orderOf, near, thin } from './other-ways/part_cost.js';
import { bullsOf, cornerOf, flatOf, dropOf, withBull } from './surfaces/part_bull.js';
import { FINISH, alone, outOfBall, overBall, longOf, passesOf, afterBall, surfacePath, metalMap, bulkOver, bulkPath, getsOf, restOf, squaresOf, heldUp, footOf, downBeside, levelAll } from './surfaces/part_surface.js';

export { MATERIALS, materialOf };
/** the spindle: hp, what its motor's plate says; full: the spindle speed at which the motor gives all of that; low: up to
 *  which speed there is a low gear for it, 0 without one. A motor on an inverter gives less in proportion below its rated
 *  speed. This is for a machine nobody has said anything about: a small one */
export const SPINDLE = { hp: 3, full: 1500, low: 0 };
/** what a roughing end mill with a wavy edge may do more than a plain one, and what it leaves on the walls for the last cut: they are wavy too */
/** How much wider each round of the spiral in a bore of diameter d is. Deeper than the cutter is wide it takes little from the side, and in hard metal the less the deeper it goes, so that it never has more to cut
 *  than in a slot. Where all that is left beside the helix is no more than that, it goes in one */
const boreStep = (D, d, deep, mat) => {
  const usual = (deep > D ? 0.15 : 0.4) * D, most = (deep > D ? 0.6 : 0.9) * mat.deep * D * D / deep;
  return (d - D) / 2 - 0.008 - 0.425 * D <= most ? usual : Math.min(usual, most);
};
const ROUND = [[0, 0], [1, 0], [0.7, 0.7], [0, 1], [-0.7, 0.7], [-1, 0], [-0.7, -0.7], [0, -1], [0.7, -0.7]];          // a place and eight about it
const WAVY = { tooth: 1.25, deep: 1.5, fin: 0.02 };
const SHARE = 0.65;                     // of the plate, what is counted on at the tool: belts and gears take some, and some is kept back
export const powerAt = (s, rpm) => s.hp * SHARE * Math.min(1, rpm / (s.low && rpm <= s.low ? s.low : s.full));
export function cleanSpindle(s) {
  const n = (v, lo, hi) => (Number(v) >= lo && Number(v) <= hi ? Number(v) : null), [hp, full, low] = [n((s || {}).hp, 0.05, 200), n((s || {}).full, 20, 100000), n((s || {}).low, 0, 100000)];
  return hp && full ? { hp, full, low: low && low < full ? low : 0 } : { ...SPINDLE };
}
export const GAP = 0.1;                 // feed starts this far above the metal, and tools travel this far above everything
const SIZE = 0.0025;                    // a drill this close to the hole's size makes it
export const THIN = 12;                 // times its diameter: with a neck behind its edges that is about as far down as an end mill is sold
const DEEPEST = 8;                      // times its diameter: as far down as an end mill makes a hole
const EXACT = 0.0015;                   // an end mill this close to the counterbore's size plunges it
const SAME = 3e-4;                      // one and the same size, as a tool table and a drawing say it
/** How wide a pocket is in X and Y, for its name: that of what is cut there. Its box may go on into a room that another side makes, under metal that stays: then it is as wide as what is open from above there, up to the wall (a window or a deeper pocket in it belongs to that) */
export function widthsOf(p) {
  const b = p.box, { X0: x0, Y0: y0, cx, cy } = p.grid || {}, out = [b.x1 - b.x0, b.y1 - b.y0];
  if (!p.cells || !p.count || !(cx > 0)) return out;
  let [i0, i1, j0, j1] = [Infinity, -1, Infinity, -1];
  const nx = p.grid.nx, high = p.height || [];
  for (let c = 0; c < p.cells.length; c++) if (p.cells[c] || high[c] < p.z) { const i = c % nx, j = (c - i) / nx, x = x0 + (i + 0.5) * cx, y = y0 + (j + 0.5) * cy; if (x < b.x0 || x > b.x1 || y < b.y0 || y > b.y1) continue; if (i < i0) i0 = i; if (i > i1) i1 = i; if (j < j0) j0 = j; if (j > j1) j1 = j; }
  const ends = [[x0 + i0 * cx, x0 + (i1 + 1) * cx, b.x0, b.x1, cx], [y0 + j0 * cy, y0 + (j1 + 1) * cy, b.y0, b.y1, cy]];
  return ends.map(([lo, hi, from, to, cell], a) => {
    // (a few cells less are only a narrow end that the grid has not seen)
    if (Math.max(lo - from, to - hi) < Math.max(0.05, 6 * cell) || p.open) return out[a];
    // (where a round end or a wall straight across lies, that is it; else a corner. A room behind cuts the walls into pieces, whose ends say nothing)
    const round = (w) => w.r !== undefined && w.a0 !== undefined, of = (w) => (round(w) ? [[w.cx, w.cy][a] - w.r, [w.cx, w.cy][a] + w.r] : [[w.x0, w.y0][a], [w.x1, w.y1][a]]), across = p.walls.filter((w) => { const [q, r] = of(w); return round(w) || (Math.abs(q - r) < 1e-5 && Math.hypot(w.x1 - w.x0, w.y1 - w.y0) > 2 * cell); }).flatMap(of), all = p.walls.flatMap(of);
    const near = (at, v) => at.reduce((n, q) => (Math.abs(q - v) < Math.abs(n - v) ? q : n), Infinity), snap = (v) => [near(across, v), near(all, v)].find((q) => Math.abs(q - v) < 2 * cell) ?? v;
    return snap(hi) - snap(lo);
  });
}
const SHARP = 0.5;                      // corners that are drawn sharp keep the radius of no bigger a cutter than this, unless that would be too long for how deep they are
const BREAK = 0.03;                     // how far a drill's full diameter goes out of the bottom
/** the lead at a reamer's end, the short 45° taper that cuts: over that length the hole hasn't its full size yet */
export const reamLead = (d) => Math.min(0.06, d / 4);
// how much a hole is drilled under the reamer's size: enough to cut, and no more than it can take; for metric ones the usual
// 0.2 mm (5.8 for 6), over 10 mm 0.4
const underReam = (d, tool) => (tool && /\d\s*mm\b|\bh7\b/i.test(tool.comment) ? (d < 0.4 ? 0.2 : 0.4) / 25.4 : d < 0.25 ? 0.05 * d : 0.0125 + 0.0125 * (d - 0.25));
// a pipe thread's outside diameter at the face, by its size (translator's NPT cycle presets)
const NPT_TOP = { '1/8': 0.4032, '1/4': 0.5361, '3/8': 0.6715, '1/2': 0.8356, '3/4': 1.0460, 1: 1.3082 };

// how deep a pipe tap goes, by the thread's size: its taper makes the thread wider the deeper it goes, so the depth is the size. The
// thread fits its gauge when the tap's point is as deep as the hand-tight engagement L1 (ASME B1.20.1, basic dimensions: 0.1615 for
// 1/8, 0.2278 for 1/4) and what a standard tap stands out of the L1 ring gauge (ASME B94.9, taper pipe taps: 0.312, 0.459) together.
// That is about 12 1/2 turns, and more than the wrench makeup's 3 turns L3 over L1, with the tap's own lead under them
const NPT_TAP = { '1/16': 0.472, '1/8': 0.473, '1/4': 0.687, '3/8': 0.694, '1/2': 0.899, '3/4': 0.904, 1: 1.078 };

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const tan = (deg) => Math.tan(deg * Math.PI / 180);
export const dia = (d) => d.toFixed(4).replace(/0$/, '');

/** a thread written in a tool's comment ("5/16-18 tap", "M6x1 tap"): {major, pitch, npt} in inches, or null */
export function threadIn(text) {
  const s = String(text || '').toUpperCase();
  let m = s.match(/\bM(\d+(?:\.\d+)?)\s*[X-]\s*(\d*\.?\d+)/);
  if (m) return { major: +m[1] / 25.4, pitch: +m[2] / 25.4, npt: false };
  m = s.match(/(#?)(\d+\s+\d+\/\d+|\d+\/\d+|\d+)\s*-\s*(\d+(?:\.\d+)?)\s*(NPT)?/);
  if (!m || !+m[3]) return null;
  const size = m[2].split(/\s+/).reduce((n, p) => { const [a, b] = p.split('/'); return n + (b ? a / b : +a); }, 0);
  const major = m[1] || (/^\d+$/.test(m[2]) && +m[2] <= 12 && +m[3] >= 24) ? 0.06 + 0.013 * +m[2] : size;
  return { major, pitch: 1 / +m[3], npt: !!m[4] };
}

/** the size of the screw that a counterbore cutter is for ("1/4 socket head screw counterbore", "#10 ...", "M6 ..."), inches, or 0: its
 *  pilot goes into that screw's hole */
export function screwOf(tool) {
  const m = String(tool.comment || '').match(/(?:#(\d+)|\bM(\d+(?:\.\d+)?)|(?<![\d./])(?:(\d+)\s+)?(\d+)\/(\d+)|(?<![\d./])(\d*\.\d+))(?:\s*[-x]\s*\d*\.?\d+)?(?:\s*in\b)?\s*(?:socket|cap|shcs)/i);
  if (!m) return 0;
  const d = m[1] ? 0.06 + 0.013 * +m[1] : m[2] ? +m[2] / 25.4 : m[4] ? +(m[3] || 0) + +m[4] / +m[5] : +m[6];
  return d > 0.3 * tool.diameter && d < 0.9 * tool.diameter ? d : 0;
}
// how much a metric H7 hole may be over its size, mm
const H7 = (mm) => (mm <= 3 ? 0.010 : mm <= 6 ? 0.012 : mm <= 10 ? 0.015 : mm <= 18 ? 0.018 : 0.021);
/** is d drawn over a metric H7 reamer's own size by what such a hole may have: 6.012 for 6 mm */
function overH7(tool, d) {
  const mm = Math.round(tool.diameter * 2540) / 100, over = d * 25.4 - mm;
  return /\bh7\b/i.test(tool.comment) && over > 0.003 && over <= H7(mm) + 0.001;
}
const reams = (tool, d) => Math.abs(tool.diameter - d) <= 3.01e-4 || overH7(tool, d);
/** Is this a size that only a hole with a fit has? Not one that a drill makes, nor a drill's written short (0.188 for 3/16).
 *  floor: it ends on a floor, which a reamer can't cut: then a size anybody would pick (1/2, 10 mm) is no fit either */
function meansFit(d, tool, drills, floor) {
  if (overH7(tool, d)) return true;
  const near = Math.min(Infinity, ...drills.map((t) => Math.abs(t.diameter - d))), short = Math.abs(d * 1000 - Math.round(d * 1000)) < 0.05;
  const off = (n) => Math.abs(d * n - Math.round(d * n)) / n;             // from the nearest 1/n of an inch
  return near > 4.5e-4 && !(short && near < 6e-4) && !(floor && (off(64) < 2e-4 || off(50.8) < 1.2e-4));
}

/** what a tool of the table is for: its own words decide, never its diameter */
export function toolUse(tool) {
  const text = String(tool.comment || '');
  const low = text.toLowerCase();
  const shape = (tool.profile && tool.profile.shape) || 'flat', form = formUse(low);
  if (form && !(form === 'rougher' && comesFlat(tool))) return form;                     // (one that gives a shape: tool_forms.js; without a center it is one that can't go straight down first of all)
  if (/thread\s*-?\s*mill/.test(low)) return 'threadmill';
  if (comesFlat(tool)) return 'insert';                          // (it can't go straight down: part_inserts.js)
  if (insertOf(tool)?.kind === 'face45') return 'face';
  if (shape === 'flat' && /face\s*-?\s*mill|fly\s*-?\s*cutter|shell\s*-?\s*(?:end\s*-?\s*)?mill/.test(low)) return 'face';
  if (/\btap\b/.test(low) && !/\btap\s*-?\s*drill/.test(low)) return 'tap';
  if (/\bengrav(?:er|ing)/.test(low)) return 'engrave';
  if (/\bspot/.test(low) || /cent(er|re)\s*drill/.test(low)) return 'spot';
  if (/\bream/.test(low)) return 'ream';
  // from here on also what the planner cuts nothing with yet: known, so that nobody is asked what they are
  if (/counter\s*-?\s*bore/.test(low)) return 'counterbore';
  if (/dovetail/.test(low)) return 'dovetail';
  if (/\btouch\s*-?\s*probe\b/.test(low)) return 'probe';
  if (/boring/.test(low)) return 'boring';
  if (shape === 'tslot') return 'undercut';
  if (shape === 'bull') return 'bull';
  if (shape === 'drill') return 'drill';
  if (shape === 'chamfer') return 'chamfer';
  if (shape === 'ball') return 'ball';
  if (shape === 'flat' && (/^\s*;*\s*\[\s*flat/i.test(text) || /end\s*-?\s*mill|slot drill|\bem\b/.test(low))) return 'mill';
  return '';
}

/** what a tool's edges are made of, 'carbide' or 'hss' (high-speed steel): its own words say it. tool.edge: what the shop says
 *  of its end mills without a word about it (server.py). Nothing said: high-speed steel, whose speeds hurt no tool */
export function edgeOf(tool) {
  const low = String((tool && tool.comment) || '').toLowerCase();
  if (/\bhss\b|high\s*-?\s*speed\s*steel|\bcobalt\b|\bhss-?co\b/.test(low)) return 'hss';
  if (/carbide|\binserts?\b|\bindexable\b|\bvhm\b/.test(low)) return 'carbide';
  return tool && tool.edge === 'carbide' && ['mill', 'ball', 'bull', 'rougher'].includes(toolUse(tool)) ? 'carbide' : 'hss';
}
/** a material's values for a machine that may cut harder or has to cut more gently: less deep at a time, and a smaller bite of each tooth. force: 1 as usual */
export const forced = (mat, force = 1) => (force === 1 ? mat : { ...mat, deep: mat.deep * force ** 0.65, tooth: mat.tooth * force ** 0.35, bite: force ** 0.35 });
/** reach: how deep below the top it goes; area: how much metal it takes at once, across its way, in square inches (0: as in a full pass; of a drill: nothing was drilled there before) */
export function speedsOf(mat, use, d, tool, limit, spindle = SPINDLE, reach = 0, area = 0) {
  // (single-point thread mills, taps, countersinks and spot drills stay with the careful speeds)
  const own = tool && ['mill', 'face', 'drill'].includes(use) ? insertOf(tool) : null, how = { limit, power: (r) => powerAt(spindle, r), low: spindle.low };
  if (own && own.kind === 'drill' && use === 'drill') return insertDrill(mat, d, how);
  if (own && comesFlat(tool)) { const s = insertSpeeds(mat, use, tool, area, how); if (s) return s; }
  const hard = ['mill', 'ball', 'face', 'drill'].includes(use) && edgeOf(tool) === 'carbide' ? CARBIDE[Object.keys(MATERIALS).find((k) => MATERIALS[k].name === mat.name)] : null, more = mat.bite || 1;
  // a reamer turns at half a drill's speed and goes in twice as far a turn: it only scrapes the wall to size
  if (use === 'ream') { const r = speedsOf(mat, 'drill', d, null, limit, spindle), rpm = Math.max(20, Math.round(r.rpm / 20) * 10); return { rpm, feed: clamp(2 * rpm * clamp(mat.turn * d, 0.0008, 0.010), 0.5, 60) }; }
  // a counterbore cuts with all of its end at once: slower than a drill, and with half its feed a turn
  if (use === 'counterbore') { const r = speedsOf(mat, 'drill', d, null, limit, spindle), rpm = Math.max(20, Math.round(0.06 * r.rpm) * 10); return { rpm, feed: clamp(rpm * clamp(0.5 * mat.turn * d, 0.0008, 0.005), 0.5, 60) }; }
  // a wide head on a thin neck, in a slot its chips hardly get out of: half an end mill's speed and half its bite
  if (use === 'undercut' || use === 'dovetail') {
    const p = (tool && tool.profile) || {}, r = Math.min(limit, 6 * mat.mill / (Math.PI * d)), rpm = Math.max(20, r > 500 ? Math.round(r / 50) * 50 : Math.round(r / 10) * 10), teeth = p.flutes || (/\bsaw\b/i.test((tool || {}).comment || '') ? 12 : 4);
    const bite = 0.5 * clamp(mat.tooth * Math.min(d, 2 * (p.head_height || 0.3 * d)), 0.0004, 0.004);
    return { rpm, feed: clamp(Math.min(rpm * teeth * bite, area ? powerAt(spindle, rpm) * mat.power / area : Infinity), 0.3, 60) };
  }
  // a corner rounding cutter takes a wide chip on a thin end: a little over half an end mill's bite. They have four teeth when nothing else is said
  if (use === 'round') { const p = (tool && tool.profile) || {}, s = speedsOf(mat, 'mill', d, { ...tool, profile: { ...p, flutes: p.flutes || 4 } }, limit, spindle, reach, area); return { rpm: s.rpm, feed: clamp(0.6 * s.feed, 0.5, 60) }; }
  const sfm = use === 'tap' ? mat.tap : use === 'drill' || use === 'spot' || use === 'chamfer' ? (hard || mat).drill : (hard || mat).mill;
  let rpm = Math.min(limit, 12 * sfm / (Math.PI * Math.max(d, 0.03)));
  if (use === 'tap') rpm = Math.min(rpm, 600);                    // the spindle has to stop and turn back
  if (use === 'spot' || use === 'chamfer') rpm *= 0.6;
  rpm = rpm > 500 ? Math.round(rpm / 50) * 50 : Math.max(20, Math.round(rpm / 10) * 10);
  rpm = Math.min(rpm, limit);
  const teeth = (tool && tool.profile && tool.profile.flutes) || (use === 'threadmill' ? 1 : 2);
  if (use === 'mill' || use === 'ball' || use === 'face') {
    const soft = clamp(mat.tooth * d, 0.0004, 0.004 * more), full = hard ? Math.max(soft, more * Math.min(hard.tooth * d, hard.most)) : soft;
    // the spindle has to be able to turn it, in a slot as wide as the tool (a ball only takes what others left)
    const across = area || (use === 'face' ? 0.7 * d * 0.1 : 0.6 * d * mat.deep * d), most = (r) => (use === 'ball' ? Infinity : powerAt(spindle, r) * mat.power / across);
    const feedAt = (r, bite) => clamp(Math.min((use === 'ball' ? 1.5 : 1) * r * teeth * bite, most(r)), 0.5, 60);       // (a ball's passes are close together: thin chips)
    // a big cutter in hard metal is done sooner in the low gear, where the motor has its strength
    if (spindle.low && rpm > spindle.low && use !== 'ball' && feedAt(spindle.low, full) > feedAt(rpm, full)) rpm = Math.floor(spindle.low / 10) * 10;
    // a long thin one that clears metal bends: smaller bites, down to those of high-speed steel
    // (a wavy edge breaks the chips: a bigger bite)
    const tooth = use === 'mill' ? (tool && tool.use === 'rougher' ? WAVY.tooth : 1) * Math.max(soft, full * Math.min(1, 4.5 * d / Math.max(reach, 1e-9))) : full;
    return { rpm, feed: feedAt(rpm, tooth), tooth, teeth };
  }
  if (use === 'drill' && tool) {
    // the spindle has to turn it as well: it takes no more in a turn than there is power for, down to a third of what it should, as thinner chips only rub. The low gear, put in by hand, only where that is not enough. over: how many times the power it takes even so
    const ring = area || Math.PI * d * d / 4, full = clamp(mat.turn * d, 0.0008, 0.010), most = (r) => powerAt(spindle, r) * mat.power / ring, feedAt = (r) => clamp(Math.min(r * full, Math.max(most(r), r * full / 3)), 0.3, 60);
    if (spindle.low && rpm > spindle.low && most(rpm) < rpm * full / 3) rpm = Math.floor(spindle.low / 10) * 10;
    const feed = feedAt(rpm), over = feed / most(rpm);
    return { rpm, feed, ...(over > 1.01 ? { over } : {}) };
  }
  const feed = use === 'threadmill' ? rpm * teeth * clamp(mat.tooth * d, 0.0004, 0.004)
    : rpm * clamp(mat.turn * d, 0.0008, 0.010) * (use === 'chamfer' ? 0.5 : 1);
  return { rpm, feed: clamp(feed, 0.5, 60) };
}
/**
 * How far down a cutter winds itself into a hole in one turn. Its middle goes round on a small circle there: no steeper than any other way down through metal (mat.ramp). But its feed counts at its
 * rim, so in a hole hardly wider than itself its middle creeps, and down it came ten times slower than down a ramp: there up to twice as steep, and never faster down than a ramp is at half the feed
 */
export function windsBy(mat, D, d) {
  const round = Math.PI * Math.min(d - D, 0.85 * D), rim = round + Math.PI * D;          // (in a wide hole it winds down first and goes out to the wall after that)
  return Math.min(0.15 * D, mat.ramp * Math.max(round, Math.min(2 * round, 0.5 * rim)));
}
/**
 * The feed of a pointed cutter along an edge or a line. Where it cuts it is as thin as its groove is wide, and went at the feed of an end mill that thin, less than half a thousandth a tooth: there it
 * rubs more than it cuts. But a point is a cone, a good deal stouter than such an end mill: twice its bite, at the least a tenth of what a 1 in cutter of this material may take (0.0008 in aluminum, 0.0005
 * in steel), at the most 0.003. wide: how wide the cutter is there
 */
export const pointFeed = (mat, wide, rpm, teeth) => clamp(rpm * teeth * clamp(2 * mat.tooth * wide, Math.max(0.0004, 0.1 * mat.tooth), 0.003), 0.5, 60);
/** how wide a pointed cutter is so far over its tip */
const wideOver = (t, high) => Math.min(t.diameter, ((t.profile || {}).tip_dia || 0) + 2 * high * tan(((t.profile || {}).tip_angle || 90) / 2));
/** how far a way goes straight down at a feed at once, at the most: in a place hardly wider than the cutter the chips stay in there */
function plunges(path) {
  let [z, most] = [null, 0];
  for (const m of path || []) { if (m.g && z !== null && m.z !== undefined && m.x === undefined && m.y === undefined) most = Math.max(most, z - m.z); z = m.z ?? z; }
  return most;
}
/** What is better and not quicker, once it is settled which cutters make what: walls at once where they went in layers, floors with a light pass of their own. A cut that was changed since (a tight size) stays as it is.
 *  Nor does a wall come at once where the cutter would have to go further straight down for that than in layers (most). plan.cuts are changed -> how many */
export function finerCuts(plan) {
  let n = 0;
  for (const c of plan.cuts) for (const p of c.at) {
    const q = p.finer;
    if (!q) continue;
    delete p.finer;
    const r = !c.skip && !c.error && !plan.errors.length && q.of === p.path ? q.make() : {}, first = r.path && r.path.find((m) => m.x !== undefined);
    if (!first || (q.most && plunges(r.path) > q.most + 1e-6)) continue;
    Object.assign(p, { path: r.path, x: first.x, y: first.y });
    if (q.layer && !c.light) c.layer = q.layer;
    if (q.note) c.notes = [...c.notes, q.note];
    n += 1;
  }
  return n;
}
/** the feed's share for a path's moves that aren't plain cutting: the cutter buried in a slot, going down a ramp, straight down */
export const SHARES = { slot: 0.6, ramp: 0.5, down: 0.4 };
const nice = (f) => (f >= 10 ? Math.round(f * 2) / 2 : Math.round(f * 10) / 10);
/**
 * How deep the control's own pockets go at a time. Each of their layers begins with a slot as wide as the cutter, and they know one feed only, the whole one, where a slot gets 0.6 of it (SHARES): as
 * deep as usual that is 1.7 times what a cutter stands. So three quarters of that, 1.25 times, as much as easeCuts() lets a cutter of a G-code program take
 */
const pocketCycle = (mat, D) => 0.75 * mat.deep * D;
/** ... and its circles, a quarter of the cutter's diameter: less in hard metal. (Its first way round has the hole beside it that the cutter came down in, so it is no whole slot: 1.25 times as deep as usual stays well under what it stands) */
const circleCycle = (mat, D) => Math.min(0.25, 1.25 * mat.deep) * D;
/** how fast an end mill may go straight down into full metal: as in any other way down, but no faster than the spindle turns it there, as its whole end cuts at once */
const downFeed = (c, mat, spindle) => Math.min(SHARES.down * c.feed, powerAt(spindle, c.rpm) * mat.power / (Math.PI / 4 * c.tool.diameter ** 2));
/** (in tenths, and never more than it was: a small spindle's feed is so low that rounding up is much) */
const niceDown = (f) => Math.max(0.1, Math.floor(f * 10 + 1e-6) / 10);

const tables = new WeakMap();
/** the tools with what each is for, levels: whether it matters where they are (part_cost.js), and exact: notes are to say all that is less exact, as plans are compared by them: one and the same list for all plans with these tools, as it is asked whether two cuts have the same tool */
export function tableOf(tools) { if (tools.levels !== undefined) return tools; if (!tables.has(tools)) { const table = tools.filter((t) => t.diameter > 0).map((t) => asInsert({ ...t, use: toolUse(t) })); tables.set(tools, Object.assign(table, { levels: tools.uneven ?? hasLevels(table), exact: !!tools.exact })); } return tables.get(tools); }

const VAST = 12000;               // pieces of walls round all pockets with no exact outline
/**
 * The plan: {cuts, errors, warnings, handTaps, clear, floor}.
 *   found   holesOfSetup()'s answer; tools: the tool table's rows (inches)
 *   opts    {stock: {min, max}, bottom: the part's underside, clamps: highest clamp or -Infinity, material,
 *            maxRpm, spindle: {hp, full, low} (SPINDLE), machine: {rapid, accel, change, fetch} (machine_time.js), spot: bool, mm: say sizes in mm, over: {key: {tool, rpm, feed, skip, mill: true: these holes with an end mill, whatever drill there is}}}
 *   (quick: also c.pilot, the size of the hole a drill made first in the middle of a bore; use 'counterbore': a plunge with such a cutter,
 *   c.clear: how high it travels, for its pilot)
 * A cut: {key, kind, title, tool, use, rpm, feed, plunge, at: [{x, y, from, z, ...}], choices, error, notes, lacks: the
 *   note that says what of its shape no tool in the table can make, rubs: the one that says that its tool is known to be too short}
 *   kind: pocket | rest | walls (their at has the path: part_pockets.js; rest: a cutter between those two, only where the first did not get) | spot | drill | bore | plunge | sink | ream | tap | thread | npt
 *     outline | trim | edge (as pocket | rest | walls, round the outside) | face | chamfer | bevel (a chamfer after the outline)
 *     leave: a chamfer that can't be cut: left out and named, the rest is made all the same (part_make.js)
 *     rounding (rounded edges with a cutter of that shape: part_forms.js) | trough, vee (V grooves: part_vee.js; opts.vees(o): veeCuts() of the part) | under (slots wider below than at their mouth, with a T-slot, dovetail or key seat cutter: part_undercut.js; opts.undercuts(o): undercutCuts() of the part) | engrave (letters and lines: part_engrave.js) | hollow, carve (shapes carved with a V tool, and first the flat floors in them: part_carve.js) | fillet (a corner-radius end mill round a pocket's floor) | surface (a ball end mill over curved faces) | bulk (what stands far over them); late: after the outline
 *   opts.across: [x, y], how big the part is, for the outline's name; opts.outline: findOutline()'s, or null; opts.left: how much of its height an earlier setup left uncut (null: there
 *   was none), opts.turned: a later setup cuts what this one leaves; opts.guard: the clamps from above
 *   opts.gone: for a side that is neither of the two: (x, y, z) -> nothing is left over z there by the setups before; opts.empty: (x, y, r, z) -> how high the metal begins under z there; opts.metal: (x, y, r) -> the
 *   highest metal under a disc, when that is known
 *   opts.stands: (x, y) -> metal stands there that an earlier setup was to cut right through; null: all of it is gone
 *   opts.pockets: findPockets()'s, without those that are holes; opts.jaws: {top, x: bool, y: bool} of the vise
 *   opts.fast: quick roughing (part_adaptive.js) where it is done sooner, in a conversational program only where the control has no event of its own for the shape; c.light: its bite, layer, rpm and feed
 *   opts.threads: {'1/4-20': 'thread_mill' | 'machine_tap' | 'hand_tap'}: how these are made, whatever the part's Python says
 *   opts.broken: how wide the chamfer on sharp edges is to be that the part doesn't show (part_edges.js), 0: none
 *   opts.finish: how smooth curved faces get (FINISH in part_surface.js)
 *   opts.plate: it is one of several in a plate (createPlate() in part_copies.js): opts.stock has no end near it, and all of the plate is faced once
 *   opts.free: no vise holds it: freeFor()'s in part_free.js; the answer has ring: how it is cut free
 *   opts.lost, opts.blocked: holes that a clamp is over, and whether anything is left out because of one (part_clamps.js)
 *   opts.without: kinds of cutters that the planner doesn't take by itself: 'insert', 'rougher', 'round' (part_special.js); 'light': no quick roughing
 *   opts.last: the number of the tool that is in the spindle when it begins; opts.peek(cuts): asked when all but the curved faces is planned; opts.flat: without those
 *   opts.quick: the program is G-code: a bore gets the cutter that is done first (the control's own cycle has another feed)
 *   opts.top: the part's; what stands over it is faced off first; opts.high: the highest metal, if that isn't stock's;
 *   opts.bars: barsOf()'s in part_reach.js, kept from plan to plan: tools whose shank would hit
 *   opts.marks: engravingsOf()'s; opts.chamfers: chamfersOfSetup()'s; opts.curves: {regions(faces, outside), drop, view, paths} for the curved faces
 */
export function planHoles(found, tools, opts) {
  // round parts are measured on a fine polygon: 3.9998 is said as 4.000
  const edgeLong = (d) => (opts.mm ? `${Math.max(1, Math.round(d * 25.4))} mm` : `${Math.max(0.1, d).toFixed(1)} in`);          // (how much of the edges: no number of them)
  const size = (d) => (opts.mm ? (d * 25.4).toFixed(2) : dia(Math.abs(d - Math.round(d * 1000) / 1000) < 3e-4 ? Math.round(d * 1000) / 1000 : d));
  // a size with a fit: to a tenth of a thousandth, or a thousandth of a millimetre
  const fine = (d) => (opts.mm ? (d * 25.4).toFixed(3) : dia(d));
  const where = (t) => `X${(t.x * (opts.mm ? 25.4 : 1)).toFixed(opts.mm ? 2 : 3)} Y${(t.y * (opts.mm ? 25.4 : 1)).toFixed(opts.mm ? 2 : 3)}`;
  const force = cleanMachine(opts.machine).force || 1, mat = forced(MATERIALS[opts.material] || MATERIALS.aluminum, force), against = !!cleanMachine(opts.machine).against, stuff = `${opts.material}${force === 1 ? '' : ` ${force}`}${against ? ' against' : ''}`;
  const limit = opts.maxRpm || 3750, spindle = opts.spindle || SPINDLE;
  // no feed the machine can't do, and a little less
  const machine = cleanMachine(opts.machine), most = 0.95 * machine.rapid, speeds = (...a) => { const s = speedsOf(...a); return s.feed > most ? { ...s, feed: most } : s; };
  const over = opts.over || {}, over1 = over;                    // (outline() has another over: how much bigger the block is)
  const skipped = (key) => !!(over[key] && over[key].skip);
  // all other cuts start from the part's own top once the stock over it is off
  // (clamps that are moved halfway: what one stands on is cut round it, and the rest when it stands elsewhere. All else counts on nothing of that)
  // opts.faced: the first half has faced what these ones stand on, so all of the top is off once this one has faced the rest
  const partly = (key) => !!(over[key] && over[key].part) && !skipped(key);
  const off = opts.top === undefined ? 0 : opts.stock.max[2] - opts.top, facing = off > 0.002 && !skipped('face') && (!partly('face') || !!opts.faced);
  const top = facing ? opts.top : opts.stock.max[2];
  const clear = Math.max(opts.stock.max[2], opts.high ?? -Infinity, opts.clamps ?? -Infinity) + GAP;
  const table = tableOf(tools), inWay = (x, y, R) => (opts.guard || []).find((g) => outOf(g, x, y) < R + 0.1);        // (a clamp there)
  // minutes a tool change is worth when ways to make something are compared
  const CHANGE = (opts.machine || MACHINE).change ?? MACHINE.change;
  const without = (kind) => (opts.without || []).includes(kind);
  // which tools are at hand: with levels a tool that the program has not got yet costs its fetching too, and of those that do as well the nearest is taken (part_cost.js)
  const levels = table.levels, inIt = (t, but = null) => [...cuts.values()].some((q) => q !== but && q.tool === t && !skipped(q.key)), cost = (t) => (levels ? costOf(t, opts.machine) : CHANGE), fetch = (t, c = null) => (levels && t && !inIt(t, c) ? fetchOf(t, opts.machine) : 0);
  const nearest = (list, best, as, minutes = null) => (levels ? near(list, best, as, inIt, minutes && ((t) => minutes(t) + (inIt(t) ? 0 : cost(t)))) : best), wanted = (list) => { const mine = levels ? list.filter((t) => t.named) : []; return mine.length ? mine : list; }, byOrder = (list) => (levels ? list.map((t) => [t, orderOf(t, inIt(t))]).sort((a, b) => a[1] - b[1]).map(([t]) => t) : list);
  const bars = opts.bars || barsOf();      // tools that are too short for a cut (part_reach.js)
  const cuts = new Map();
  const errors = [], warnings = [], handTaps = [];
  // (what an earlier plan has found out about them is not known yet)
  for (const p of [...(opts.pockets || []), ...(opts.outline ? [opts.outline] : [])]) afresh(p);

  const cut = (key, make) => {
    if (!cuts.has(key)) cuts.set(key, { key, at: [], notes: new Set(), error: '', ...make() });
    return cuts.get(key);
  };
  // the tool for a cut: the operator's own choice, else the best of the ones labelled for it. as(t, best): t makes the cut as accurately as that one; minutes(t): about how long it takes
  const choose = (key, use, fits, rank, alsoUse = () => false, as = null, minutes = null) => {
    const all = table.filter((t) => fits(t) && (t.use === use || !t.use || alsoUse(t)));
    const own = over[key] && all.find((t) => t.tool === over[key].tool), choices = all.filter((t) => t === own || !bars.never(key, t));
    const good = choices.filter((t) => t.use === use || alsoUse(t)).sort((a, b) => rank(a) - rank(b) || (edgeOf(b) === 'carbide') - (edgeOf(a) === 'carbide'));
    const open = good.filter((t) => !bars.rather(key, t)), best = open[0] || good[0] || null, like = as || (() => false);
    return { tool: own || (open.length ? nearest(open, best, like, minutes) : best), choices, like: (now) => (!now ? [] : good.filter((t) => t === now || like(t, now))) };
  };
  // a speed or feed that somebody typed is for that tool in that material
  const typed = (c) => {
    const o = over[c.key] || {};
    if (!o.by || !c.tool || isBy(o.by, c.tool, opts.material)) return o;
    const [t, m, d] = o.by.split(' '), text = `${c.title}: the speed typed for ${t} in ${m}${t === `T${c.tool.tool}` && m === opts.material && d ? `, when it was ${size(Number(d))} wide,` : ''} is not used any more`;
    if (!warnings.includes(text)) warnings.push(text);
    return {};
  };
  const speed = (c, use, d) => {
    if (!c.tool) return;
    const s = c.light || speeds(mat, use, d, c.tool, limit, spindle, top - Math.min(...c.at.map((p) => p.z ?? top)), c.area);
    // (a spot drill only cuts as wide as its spots are: it turns as fast as a drill of that size would, by as much slower as it does at its own, and goes in as far a turn)
    if (c.kind === 'spot' && c.tool.profile && c.tool.profile.tip_angle) {
      const wide = Math.max(0.25 * d, ...c.at.map((p) => wideOver(c.tool, p.from - GAP - p.z))), q = speeds(mat, 'spot', Math.min(d, wide), c.tool, limit, spindle);
      if (q.rpm > s.rpm) { s.feed = Math.min(60, s.feed * q.rpm / s.rpm); s.rpm = q.rpm; }
    }
    if (c.edge && ['chamfer', 'bevel', 'engrave', 'carve'].includes(c.kind) && (c.tool.profile || {}).tip_angle) s.feed = Math.max(s.feed, pointFeed(mat, c.edge, s.rpm, c.tool.profile.flutes || 2));
    // the hair that comes off a sharp edge is no load: a tooth takes what a small end mill's would, not what the point's own size says
    // (nor does it need a countersink's careful speed, which has its whole edge in the metal)
    if (c.kind === 'broken') { s.rpm = Math.min(limit, Math.round(s.rpm / 0.6 / 10) * 10); s.feed = Math.max(s.feed, Math.min(60, s.rpm * ((c.tool.profile || {}).flutes || 2) * clamp(0.5 * mat.tooth * Math.min(1, 0.02 / (opts.broken || 0.02)), 0.0004, 0.004))); }
    if (use === 'tap') s.rpm = tapSpeed(mat, { ...threadIn(c.tool.comment), major: d, pitch: c.pitch }, s.rpm, (r) => powerAt(spindle, r), spindle.low) || s.rpm;
    let o = typed(c);
    // what somebody wants of this tool in this material for this kind of work, unless something else is typed for this very cut
    const mine = !o.rpm && !o.feed && mineFor(opts.machine, c.tool, opts.material, speedKind(c.kind, !!c.light));
    if (mine) { o = { rpm: mine[0] * s.rpm, feed: mine[1] && nice(mine[1] * s.feed) }; c.mine = true; }
    c.plan = [Math.round(s.rpm), Math.min(most, nice(s.feed))];                    // (without what anybody said)
    c.rpm = clamp(Math.round(o.rpm || s.rpm), 1, use === 'tap' ? Math.min(limit, Math.max(1, Math.floor(most / c.pitch))) : limit);
    c.feed = use === 'tap' ? c.rpm * c.pitch : Math.min(most, o.feed || nice(s.feed * c.rpm / s.rpm));
  };
  // a tool nobody has said what it is may be the one: then the message says which
  const maybe = (list, what) => { const t = list.choices.filter((q) => !q.use)[0]; return t ? `. T${t.tool} ${size(t.diameter)} would fit: if it is ${what}, say so in its comment on TOOLS` : ''; };
  // a shape asked for that no tool here can give: a note on the page, and no program where nobody reads notes
  const lacks = (c, text, by) => { c.notes.add(text); if (by > 0.005) c.lacks = text; };
  const tip = (t) => t.diameter / 2 / tan(((t.profile && t.profile.tip_angle) || 118) / 2);

  const drillFor = (d) => choose('drill ' + dia(d), 'drill', (t) => Math.abs(t.diameter - d) <= SIZE, (t) => Math.abs(t.diameter - d), undefined, (t, b) => Math.abs(t.diameter - d) <= Math.abs(b.diameter - d) + 1e-4 && pointFits(d, t, b));
  // a blunter drill has a shorter point: with a longer one, that is nearer, there has to be room for it in every hole of this size (and under a reamer), and none of them keeps more of it on a flat floor
  const lasts = found.holes.map((h) => ({ h, l: h.levels.filter((l) => l.type === 'cyl').pop() })).filter((q) => q.l);
  const pointFits = (d, t, b) => tip(t) <= tip(b) + 1e-6 || lasts.every(({ h, l }) => {
    if (2 * l.r < d - SIZE || 2 * l.r > d + 0.03) return true;
    const goes = (q) => (h.end === 'open' ? roomFor(q, h) - tip(q) >= 0.005 : h.end !== 'flat' || (l.thread && l.bottom - tip(q) >= opts.bottom - 1e-6));
    return goes(t) || (!goes(b) && h.end === 'open');
  });
  // how long the G-code's spiral into a hole and out to its wall takes with this cutter (bore() in part_post.js): the
  // feed counts at the cutter's edge, so one that nearly fills the hole creeps
  const boreMinutes = (t, d, deep) => {
    const tr = t.diameter / 2, rf = d / 2 - tr, rr = rf > 0.03 ? rf - 0.008 : rf, rc = Math.min(rr, 0.85 * tr);
    const round = (r) => 2 * Math.PI * (r + tr) / speeds(mat, 'mill', t.diameter, t, limit, spindle).feed;
    const pitch = windsBy(mat, t.diameter, d);
    const step = boreStep(t.diameter, d, deep, mat);
    return (Math.ceil((deep + GAP) / pitch) + 1) * round(rc) + (Math.ceil(2 * (rr - rc) / step) / 2) * round((rr + rc) / 2) + round(rr) + round(rf);
  };
  const drilling = (t, z) => 1.3 * (z + GAP + tip(t)), ringOf = (t, p) => Math.PI * (t.diameter ** 2 - (p ? p.diameter : 0) ** 2) / 4;          // (the way out for its chips, too)
  /** A wide drill in hard metal takes more than the spindle has: a thinner one goes first, and it cuts only the ring that is left. The one with which that is done soonest, null: it needs none, or there is none here */
  const thinnerFirst = (t, z) => {
    if (!speeds(mat, 'drill', t.diameter, t, limit, spindle).over) return null;
    let best = null;
    for (const p of byOrder(table.filter((q) => q.use === 'drill' && !insertOf(q) && q.diameter >= 0.3 * t.diameter && q.diameter <= 0.9 * t.diameter && goesDown(q, z + tip(q) + BREAK)))) {
      const s = speeds(mat, 'drill', p.diameter, p, limit, spindle), after = speeds(mat, 'drill', t.diameter, t, limit, spindle, 0, ringOf(t, p));
      if (s.over || after.over) continue;
      const minutes = drilling(p, z) / s.feed + drilling(t, z) / after.feed + cost(p);
      if (!best || minutes < best.minutes - 0.05) best = { p, minutes, area: ringOf(t, p) };
    }
    return best;
  };
  const drillMinutes = (t, z) => { const first = t.tool && thinnerFirst(t, z); return first ? first.minutes : drilling(t, z) / speeds(mat, 'drill', t.diameter, t, limit, spindle).feed; };
  // the same for the control's own cycle ((4) in part_post.js, dp_circle.ngc): layers of a quarter of its diameter, or less in hard metal (circleCycle()), each from the middle outwards
  const cycleMinutes = (t, d, deep) => {
    const D = t.diameter, feed = speeds(mat, 'mill', D, t, limit, spindle).feed, rf = (d - D) / 2, rr = rf - 0.008, rounds = Math.max(1, Math.ceil(rr / (0.5 * D) - 1e-4)), layer = circleCycle(mat, D);
    return Math.ceil((deep + GAP) / layer) * (layer / (0.4 * feed) + (Math.PI * rr * (rounds + 1) + 2 * rr) / feed) + 2 * Math.PI * rf / feed;
  };
  // an end mill of the hole's own size follows a drilled hole down
  const plungeMinutes = (t, d, deep) => (deep + GAP) / (0.4 * speeds(mat, 'mill', t.diameter, t, limit, spindle).feed) * (deep > 1.5 * d ? 1.3 : 1);
  /** Holes that no drill in the table makes: a smaller drill first, then an end mill, if that is done sooner than spiralling
   *  down into full metal. The middle is gone then, so nothing has to cut to its centre. A drilled hole inside them serves as well.
   *  jobs: all of one size, [least, widest]: of the end mill; -> {tool, drill: null for the one inside, d: the pilot's size, plunge, minutes: for all of them, milling: of these without the drill's} or null */
  const piloted = (d, jobs, [least, widest] = [0, Infinity]) => {
    const deep = Math.max(...jobs.map((q) => top - q.l.bottom)), all = jobs.reduce((n, q) => n + Math.max(0, metalOf(q) - floorOf(q)), 0) + GAP * jobs.length;
    // a stout one, or where the hole is too deep for that one no thinner than would spiral down it otherwise
    const stout = table.filter((t) => t.use === 'mill' && t.diameter * 4 >= deep), usual = stout.some((t) => t.diameter <= d + EXACT) ? null : millFor(d, deep).tool;
    const mills = (usual ? table.filter((t) => t.use === 'mill' && t.diameter >= usual.diameter - 1e-6) : stout)
      .filter((t) => t.diameter >= least && t.diameter <= widest && !bars.never('bore ' + dia(d), t)), near1 = byOrder(mills), inner = Math.min(...jobs.map((q) => q.inner || 0));
    const spots = spotting(jobs);
    const used = new Set([...cuts.values()].filter((c) => c.kind === 'drill' && c.tool && !skipped(c.key)).map((c) => c.tool.tool));
    const fits = (t) => t.use === 'drill' && t.diameter <= d - 0.01 && 10 * t.diameter >= deep && goesDown(t, deep + tip(t) + BREAK) && jobs.every((q) => comesOut(t, q));
    let best = null;
    for (const p of [...(inner ? [{ d: inner, drill: null, minutes: 0 }] : []), ...byOrder(table.filter(fits)).map((t) => ({ d: t.diameter, drill: t, minutes: jobs.reduce((n, q) => n + drillMinutes(t, q.lt - q.l.bottom), 0) + (used.has(t.tool) ? 0 : cost(t)) + spots }))]) {
      for (const t of near1) {
        if (levels && best && p.minutes + fetch(t) >= best.minutes) continue;
        const feed = speeds(mat, 'mill', t.diameter, t, limit, spindle).feed, tr = t.diameter / 2, rf = d / 2 - tr;
        let minutes;
        // one of the hole's own size follows the pilot down and takes a thin ring off; out for its chips where it is deep
        if (Math.abs(t.diameter - d) <= EXACT) { if (d > 0.5 + 1e-6 || p.d < 0.6 * d || (levels && Math.abs(t.diameter - d) > SAME)) continue; minutes = all / (0.4 * feed) * (deep > 1.5 * d ? 1.3 : 1); }
        // a smaller one goes down inside the pilot and opens it from there, a layer at a time (opened() in part_post.js)
        else if (t.diameter <= p.d - 0.01) {
          const o = opening(mat, t, d, p.d), round = (r) => 2 * Math.PI * (r + tr) / feed;
          minutes = all / (0.4 * feed) + jobs.reduce((n, q) => n + Math.ceil((metalOf(q) - floorOf(q)) / o.layer - 1e-6) * (o.halves / 2 * round((o.r0 + o.rr) / 2) + round(o.rr) + 2 * o.rr / feed), 0) + jobs.length * round(rf);
        } else continue;
        const milling = minutes;
        minutes += p.minutes + fetch(t);
        if (!best || minutes < best.minutes - 0.05) best = { tool: t, drill: p.drill, d: p.d, plunge: Math.abs(t.diameter - d) <= EXACT, minutes, milling };
      }
    }
    return best;
  };
  // where the metal is that a bore starts in, and how deep it goes; is there room below for a drill's point
  const metalOf = (q) => (q.entry < q.lt ? q.entry : Math.max(q.lt, q.l.top));
  // how far out of the bottom: under a reamer, as far as its end goes; where a wider hole meets it with a drill's point, as far as that is wide.
  // Where the hole opens in a chamfer underneath, out of that as well: else a skin stays that the next side has to cut out, or under a wide bore with a long rounding a lump in its middle that no side cuts
  const outOfEdge = (q) => { const more = q.gap === Infinity && opts.bottom !== undefined ? q.l.bottom - opts.bottom : 0; return more > 1e-4 && (more < 0.13 || q.mouth) ? more : 0; };
  // Under a thread as far as its tap has to go, where the block goes on under the part
  const pastOf = (q) => Math.max((q.ream ? q.ream.past : BREAK) + outOfEdge(q), q.flare ? q.flare + 0.01 + outOfEdge(q) : 0, q.forTap || 0);
  // (how far down the piece goes on under where a hole ends: the block under the part, and what a side that comes later takes away there)
  const slabAt = (z) => { const d = opts.stock ? z - opts.stock.min[2] : 0; return Number.isFinite(d) && d > 1e-3 ? d : 0; };
  /**
   * How far a hole for a tap goes on in what is under it: more block, or metal that another side takes later. Its thread is to be whole at its end, so the tap's tip goes 4 pitches on, or
   * 1.5 at least with a bottoming one, and a pitch of room for it and its chips has to be under it at the drill's full width. The drill's point stays in the block; where that is too thin
   * for it, it goes right through, as it does where nothing is under the part. {past, full: is that enough, through}
   */
  const tapRoom = (l, gap, point) => {
    const { pitch, depth } = l.thread, goes = depth == null || depth > l.top - l.bottom - 1e-6, over = goes ? 0 : (l.top - l.bottom) - depth, want = (goes ? 5 : 2.5) * pitch - over, least = 2.5 * pitch - over;
    if (least <= BREAK) return { past: 0, full: true };
    const slab = slabAt(l.bottom), room = (gap === Infinity ? slab : gap) - 0.02 - point, past = Math.min(want, room);
    if (gap !== Infinity) return { past: Math.max(0, past), full: past >= least };
    return !slab ? { past: 0, full: true, free: true } : past >= least ? { past, full: true } : { past: slab + BREAK, full: true, free: true, through: true };
  };
  const floorOf = (q) => (q.end === 'open' ? q.l.bottom - Math.max(0, Math.min(pastOf(q), q.gap - 0.02)) : q.l.bottom);
  // what is drilled gets a spot first
  const spots = table.filter((t) => t.use === 'spot'), spotting = (jobs) => (opts.spot && spots.length ? 0.1 * jobs.length + ([...cuts.values()].some((c) => c.kind === 'drill' && !c.key.startsWith('pilot')) ? 0 : cost(nearest(spots, spots[0], () => true))) : 0);
  // a drill's point is a cone: what is under the hole's rim is further from it than what is under its middle
  const roomFor = (t, q) => (q.under && t ? q.under(2 * tip(t) / t.diameter) : q.gap);
  const comesOut = (t, q) => q.end !== 'open' || roomFor(t, q) - tip(t) - 0.005 >= 0;
  const pilotKey = (p, d) => `pilot ${dia(p)} ${dia(d)}`;
  // how well a cutter suits a bore, where the time doesn't tell: stout and with room to spiral, or not
  const suits = (t, d, deep) => (Math.abs(t.diameter - d) <= EXACT ? 9 : (t.diameter <= d * 0.8 ? 1 : t.diameter <= d * 0.9 ? 2 : 5) + (t.diameter * 4 < deep ? 2 : 0));
  // pilot: every hole of this size has a smaller drilled one inside, so an end mill of its size can go straight down
  const millFor = (d, deep, pilot = false, n = 1, key = 'bore ' + dia(d)) => choose(key, 'mill', (t) => t.diameter <= d - 0.002 || Math.abs(t.diameter - d) <= EXACT, (t) => {
    if (levels && pilot && opts.quick && Math.abs(t.diameter - d) <= SAME) return n * plungeMinutes(t, d, deep) + fetch(t);
    if (Math.abs(t.diameter - d) <= EXACT) return pilot && !(levels && opts.quick) ? (opts.quick ? -1 : 0.1) : (opts.quick ? 1e6 : 0) + 9;
    // time only decides between cutters that are stout enough and have room to spiral; the others stay in the order below
    if (opts.quick && t.diameter * 4 >= deep && t.diameter <= 0.9 * d) return levels ? n * boreMinutes(t, d, deep) + fetch(t) : boreMinutes(t, d, deep);
    // the largest that leaves room to spiral down; long reaches want a stout one
    return (opts.quick ? 1e6 : 0) + (t.diameter <= d * 0.8 ? 1 : t.diameter <= d * 0.9 ? 2 : 5) + (d - t.diameter) / d + (t.diameter * 4 < deep ? 2 : 0);
  }, undefined, (t, b) => (t.named || !opts.quick || b.diameter * 4 < deep || b.diameter > 0.9 * d) && suits(t, d, deep) <= suits(b, d, deep) && Math.abs(t.diameter - d) <= EXACT === Math.abs(b.diameter - d) <= EXACT);

  // quick roughing: how, with this tool, deep at a time and all in all; and the minutes a path takes, with those speeds or the usual ones
  // (a conversational program has the control's own event for a plain upright rectangle, to be read and changed: that stays. Everything else is moves one by one there too)
  const lightly = opts.fast !== false && !(opts.without || []).includes('light'), mayBe = (p) => lightly && (opts.quick || !p.rect), change = (t, c) => ([...cuts.values()].some((q) => q !== c && q.tool === t && !skipped(q.key)) ? 0 : cost(t));
  // What makes a cut better and not quicker waits until the plan is settled (finerCuts()): with it in every plan that is tried, thinner cutters were taken for the minutes that it saves or costs.
  // path(): {path} or {error}; layer: how deep it goes at a time then, note: what is said of it
  const finer = (c, path, more) => { for (const p of c.at) if (p.path) p.finer = { of: p.path, make: path, ...more }; };
  // how deep the last cut along a wall can go at once, when that is more than it goes: 0: no deeper. (Whoever has switched the deep, light cuts off has said that the cutters are not to go that deep)
  const atOnce = (t, high, layer) => (lightly && high > layer + 1e-6 && lastPass(t, high, layer) >= high - 1e-6 ? high : 0);
  // a cutter with inserts (part_inserts.js): what is at the walls' foot when it has been there is what a flat one as wide as its flat end leaves, that
  // much further off the wall. It comes down in ramps of its own, its path is looked at once more, and it only clears
  const inserted = (t) => t.use === 'insert', roundOf = (t) => (inserted(t) ? limitsOf(t).corner : 0), layerOf = (t) => (inserted(t) ? layerFor(mat, t, { limit, power: (r) => powerAt(spindle, r), low: spindle.low }) : mat.deep * t.diameter), stepOf = (t) => (inserted(t) ? limitsOf(t).step : mat.step * t.diameter);
  // (where the next cutter would have to take all of that foot at once with a finishing cut: a way before that)
  const widthOf = (t, next) => (inserted(t) ? Math.max(limitsOf(t).flat, next && roundOf(t) > 0.12 * next.diameter ? next.diameter + 0.002 : 0) : t.diameter);
  const entersOf = (t) => (inserted(t) ? { flat: limitsOf(t).flat, enter: (loop) => slopeOn(loop, limitsOf(t), mat.ramp) } : {}), looked = (t, path, from, at) => (inserted(t) ? checkMiddle(path, limitsOf(t), { from, stock: at }) : path);
  const clears = (t) => inserted(t) && !!limitsOf(t) && !opts.half;
  const tellInsert = (c, next) => { if (c.tool && inserted(c.tool)) { c.rect = null; c.notes.add(`it comes in from the side or down a flat ramp: nothing cuts at its middle`); if (roundOf(c.tool) > 0.0005) c.notes.add(next ? `T${next.tool} takes the radius of ${size(roundOf(c.tool))} it leaves at the foot of the wall` : `a radius of ${size(roundOf(c.tool))} stays at the foot of the wall: no cutter comes after it`); } };
  const lightOf = (t, deep, reach) => lightCut({ tool: t, material: opts.material, force, deep, full: mat.deep, step: mat.step, slot: speeds(mat, 'mill', t.diameter, t, limit, spindle, reach), limit, carbide: edgeOf(t) === 'carbide', power: (r) => powerAt(spindle, r) * mat.power, most });
  const feedFor = (t, reach, area) => speeds(mat, 'mill', t.diameter, t, limit, spindle, reach, area).feed, timed = (r, feed, shares) => ({ ...r, minutes: r.path ? minutesOf(r.path, feed, shares, machine) : Infinity });
  const better = (c) => (t) => (levels ? 4 * (3 - orderOf(t, inIt(t, c))) + (inIt(t, c) ? 2 : 0) : change(t, c) ? 0 : 2) + (edgeOf(t) === 'carbide' ? 1 : 0), noWay = () => { throw new Error('not lightly'); };
  // one tool of each size, and of those that have to be fetched not every size
  const farFor = (c) => (levels ? (t) => fetch(t, c) > 0 : null), sizesFor = (tools, c, keep = []) => { const list = sizesOf(tools, better(c)); return levels ? thin(list, farFor(c), keep) : list; };
  // (high-speed steel has to be quicker by more)
  const rough = { slope: mat.ramp, step: mat.step, deep: mat.deep, margin: (t) => (edgeOf(t) === 'carbide' ? 1 : 1.2) };
  // how deep a layer really is when a depth is shared between layers of at most this; and what a slot takes at that depth: the
  // cutter's whole width goes slower than the rest by about as much as it takes more
  const shared = (all, layer) => all / Math.max(1, Math.ceil(all / layer - 1e-6)), slotOf = (t, layer) => 0.6 * t.diameter * layer;

  // a part all of free-form faces (a turbine wheel) has pockets with thousands of pieces round them: there every cutter that is tried takes
  // seconds, so only the usual one is, and in rings
  const many = (opts.pockets || []).reduce((n, p) => n + p.walls.length, 0) > 200, vast = (opts.pockets || []).reduce((n, p) => n + (p.shadow ? p.walls.length : 0), 0) > VAST;

  /** a small cutter's work in what a bigger one left: layer by layer (r, at this feed), or lightly (run; null: not here), with what comes after that (walls) at its own feed */
  const inRest = (r, feed, t, all, reach, run, walls = null) => {
    const usual = timed(r(), feed, SHARES), cut = run && lightly && !vast && !partly('outline') && lightOf(t, all, reach);
    if (!cut || !usual.path) return usual;
    const how = { ...cut, shares: { ...cut.shares, wall: walls ? walls.feed / cut.feed : 1 } };
    const quick = timed(run(how), how.feed, how.shares), margin = edgeOf(t) === 'carbide' ? 1 : 1.2;
    return quick.path && margin * quick.minutes < usual.minutes - 0.02 ? { ...quick, cut: how } : usual;
  };
  /** the last cut along a wall, with another end mill where this one would touch it (part_again.js) */
  const lastCut = (v, choices, before, run) => {
    const { r, instead } = another(v, over[v.key] && over[v.key].tool ? [] : choices, before, run);
    if (instead) v.notes.add(`with ${size(instead.diameter)} its way would touch a wall`);
    if (r.hair) v.notes.add(`${size(r.hair)} stays on its walls, so as not to touch them`);
    return r;
  };
  const lightCuts = (c, how) => {
    c.light = how;
    c.notes.add(`light, quick cuts: ${size(how.layer)} deep and ${size(how.bite)} from the side. Its edges must be that long`);
  };
  /** The cutters between the clearing one and the walls': what bestWay() needs to know of them. The operator's own come first */
  const between = (key, c, tools) => {
    const mine = [1, 2].map((k) => over[`${key} rest ${k}`] || {}), own = mine.map((q) => (q.tool && !q.skip && table.find((t) => t.tool === q.tool)) || null);
    return { may: tools, far: farFor(c), mids: sizesFor(tools, c), must: !mine[0].skip && own.some(Boolean) ? own : null, between: mine[0].skip ? 0 : mine[1].skip ? 1 : 2 };
  };
  /** ... and their cuts, from the way that was chosen; the last cutter that was there before the walls */
  const cornersBy = (c, kind, title, way, may, area) => {
    let last = c.tool;
    for (const k of [1, 2]) {
      const m = (way.mids || [])[k - 1], key = `${c.key} rest ${k}`;
      if (!m && !skipped(key)) continue;
      const r = cut(key, () => ({ kind, use: 'mill', title, nest: c.nest, of: c.of, step: k, tool: m ? m.tool : c.tool, choices: may.filter((t) => t.diameter < c.tool.diameter - 1e-6) }));
      r.at.push({ ...c.at[0], path: undefined });
      if (!m) continue;                                       // (left out by hand: its row stays, to be put back)
      if (m.error) { r.tool = m.tool; r.error = `With this end mill it can't be worked out: ${m.error}`; continue; }
      const first = m.path.find((q) => q.x !== undefined);
      Object.assign(r.at[0], { path: m.path, x: first.x, y: first.y });
      Object.assign(r, { area: area(m.tool), fin: c.fin });
      if (m.cut) lightCuts(r, m.cut);
      r.notes.add('only where the bigger one can\'t get');
      last = m.tool;
    }
    return last;
  };

  /** does it leave no more in corners of this radius than b does (0: sharp ones, which keep any cutter's radius) */
  const sharper = (t, b, corner) => Math.max(0, t.diameter / 2 - corner) <= Math.max(0, b.diameter / 2 - corner) + 5e-5;

  /** about how long a cutter takes along walls that are so long and so high */
  const alongIt = (t, long, high) => long * Math.max(1, Math.ceil(high / (mat.deep * t.diameter) - 1e-6)) / feedFor(t, high, slotOf(t, mat.deep * t.diameter));

  const say = opts.say || (() => {});
  // pockets first: what is drilled in their floors then starts from there
  // V grooves before them: the narrow bottom of one needs no pocket of its own
  const vees = opts.vees && opts.chamfers ? opts.vees({ table, over, skipped, barred: (key, t) => bars.never(key, t), mat, top, clear, stock: opts.stock, jaws: opts.jaws, inWay, clamp: inTheWay, mine: (i) => opts.chamfers.bands.some((b) => b.index === i) || opts.chamfers.other.includes(i),
    pockets: opts.pockets || [], gone: opts.gone, size, change: CHANGE, minutes: (path, t, edge, area) => timed({ path }, speeds(mat, 'mill', edge, t, limit, spindle, 0, area).feed, SHARES).minutes }) : null;
  const cleared = [];                     // {p, r, left}: a pocket, the radius its floor is clear for, and what stays on its walls; rough, fin: the same before its walls are cut
  const ids = new Set();
  for (const [i, p] of (opts.pockets || []).entries()) {
    if (vees && vees.floors.has(p)) continue;
    say(0.16 + 0.12 * i / opts.pockets.length, `Planning its pockets${opts.pockets.length > 1 ? `, ${i + 1} of ${opts.pockets.length}` : ''}`);
    let id = `${dia((p.box.x0 + p.box.x1) / 2)} ${dia((p.box.y0 + p.box.y1) / 2)} ${dia(-p.z)}`;
    for (let n = 2; ids.has(id); n++) id = `${id.split('#')[0]}#${n}`;          // two round the same middle
    ids.add(id);
    const [w, h] = [p.box.x1 - p.box.x0, p.box.y1 - p.box.y0], wide = widthsOf(p), round = !p.through && !p.open && !!p.rect && Math.abs(w - h) < 1e-3 && p.rect.r > w / 2 - 1e-3;
    const what = p.through ? 'WINDOW' : p.open ? 'OPEN POCKET' : p.rect && p.rect.r > Math.min(w, h) / 2 - 1e-3 ? 'SLOT' : 'POCKET';
    const deep = top - p.z;
    // where the block goes on outside its open side, what clears it goes out only a little: a wider cutter would run into the block there
    const [s0, s1] = [opts.stock.min, opts.stock.max], goesOn = p.open ? Math.max(p.open.x0 ? p.bounds.x0 - s0[0] : 0, p.open.x1 ? s1[0] - p.bounds.x1 : 0, p.open.y0 ? p.bounds.y0 - s0[1] : 0, p.open.y1 ? s1[1] - p.bounds.y1 : 0) : 0;
    // the pocket whose floor it starts from: what that one's cutter was too wide for still stands in here, and then it is the one over that
    const over1 = (q) => q.parent && cleared.find((e) => e.p === q.parent);
    let up = over1(p), full = false;
    // (and where the block goes on outside its open side, this one may go further out than that one did)
    const further = (q) => goesOn > 0.02 && hangsOut(p, q.rough, q.rough) > hangsOut(q.p, q.rough, q.rough) + 0.01;
    while (up && (further(up) || stillFull(p, up.p, up.rough))) { full = true; up = over1(up.p); }
    const goesIn = (t) => t.diameter <= p.room + 5e-4 && (p.open || t.diameter < Math.min(w, h) + 5e-4), high = (full ? (up ? up.p.z : top) : p.parent ? p.parent.z : top) - p.z, fits = (t) => goesIn(t) && staysOver(t, high);
    // through its narrowest place: with room to finish both sides (0), just so (5), not at all (10)
    const way1 = Math.min(p.narrow, bayOf(p)), gap = (t) => (t.diameter <= way1 - Math.min(0.01, 0.1 * t.diameter) ? 0 : t.diameter <= way1 + 5e-4 ? 5 : 10);
    // (and one that is longer than any is sold only where no thicker one goes in: rather a radius stays in the corners. But not where a stouter one doesn't get through to some of it at all:
    // up to where it breaks for sure the thin one goes there then, and is warned of)
    const long = (t) => (1.5 * THIN * t.diameter < high - 1e-6 ? 50 : THIN * t.diameter < high - 1e-6 ? 29.5 : t.diameter * 4 < deep ? 3 : 0), roomy1 = (t) => (t.diameter <= 0.7 * p.room ? 0 : t.diameter <= p.room - 0.01 ? 1 : 2);
    const roundIt = () => (p.space ||= spaceOf(p.box, (x, y) => !!p.cells[p.cellAt(x, y)], () => true)).round;
    // the walls' cutter: the biggest that goes into the corners; the clearing one: with room to turn, which of those is seen below
    // (where all that would go into the corners are too long, the thinnest of the others that is stout enough)
    const into = p.corner === 0 ? Math.min(0.3 * p.room, Math.max(SHARP, high / 4)) : p.soft && !p.mouth && !p.vee ? 0.3 * p.room : 2 * p.corner + 1e-3;
    const inThem = Number.isFinite(p.corner) ? table.filter((t) => t.use === 'mill' && fits(t) && t.diameter <= into) : [], less = inThem.length > 0 && inThem.every((t) => THIN * t.diameter < high - 1e-6), longWall = (t) => (less && THIN * t.diameter >= high - 1e-6 ? (DEEPEST * t.diameter < deep - 1e-4 ? 3 : 0) : long(t));
    const wallT = choose('walls ' + id, 'mill', fits, (t) => (t.diameter <= into ? -t.diameter : 20 + t.diameter) + gap(t) + longWall(t), undefined, (t, b) => sharper(t, b, p.soft && !p.mouth && !p.vee ? 0 : p.corner) && gap(t) <= gap(b) && longWall(t) <= longWall(b), (t) => alongIt(t, roundIt(), Math.max(0, high)));
    const clearT = choose('pocket ' + id, 'mill', fits, (t) => (inserted(t) ? 1e3 : 0) + (t.diameter <= 0.7 * p.room ? -t.diameter : t.diameter <= p.room - 0.01 ? 10 + t.diameter : 15 + t.diameter) + long(t), clears, (t, b) => inserted(t) === inserted(b) && roomy1(t) <= roomy1(b) && long(t) <= long(b));
    const outside = (t, by) => t.diameter > by.diameter + 1e-6 && goesOn > by.diameter / 2;
    const from = up ? Math.min(up.p.z, p.starts ?? Infinity) : p.vee && p.vee.from !== undefined ? p.vee.from + 0.01 : Math.min(top, p.over === undefined ? top : Math.max(p.over, p.z) + 0.01);
    const nest = p.parent ? p.parent.nest + 1 : 0;
    p.nest = nest;
    // (an open one's box is as fine as the map it was found on; how wide it is at its narrowest is known exactly)
    const true1 = (v) => (p.open && Math.abs(v - p.narrow) < 1.6 * p.cell ? p.narrow : v), name = round ? `ROUND POCKET ${size(w)}` : slantName(p, what, size) || `${what} ${(p.open ? openSize(p) : wide).map((v) => size(true1(v))).join(' × ')}`;
    const c = cut('pocket ' + id, () => ({ kind: 'pocket', use: 'mill', title: name, nest, of: p, rect: p.rect, ...clearT }));
    c.at.push({ x: p.box.x0, y: p.box.y0, from, z: p.through ? p.z - 0.02 : p.z });
    if (skipped(c.key)) continue;
    if (!c.tool) { c.error = `No end mill in the tool table fits in it${Number.isFinite(p.narrow) ? `: it is ${size(p.narrow)} wide` : ''}${table.some((t) => t.use === 'mill' && goesIn(t)) ? `, ${size(high)} deep, and the shank of a thin enough one would hit its wall` : maybe(c, 'an end mill')}`; continue; }
    if (p.open && opts.jaws && p.z < opts.jaws.top + 0.02 && ((opts.jaws.y && (p.open.y0 || p.open.y1)) || (opts.jaws.x && (p.open.x0 || p.open.x1)))) c.error = 'It runs out over a vise jaw: grip less, or turn the part';
    const snug = c.tool.diameter > p.room - 0.0014;               // just as wide as the cutter: one way through, and nothing left to finish
    if (snug && wallT.tool === c.tool) c.rect = null;
    const [title1, title2] = sharedNames(name, c.tool.diameter, p.narrow);
    c.title = title1;
    const v = cut('walls ' + id, () => ({ kind: 'walls', use: 'mill', title: title2, nest, of: p, rect: p.rect, ...wallT }));
    v.at.push({ ...c.at[0] });
    v.shape = { corner: p.corner, soft: !!p.soft && !p.mouth && !p.vee };
    if (!v.tool && inserted(c.tool)) v.error = 'No end mill in the tool table cuts its walls to size: a cutter with inserts only clears it';
    // how much stays for the last cut, where the narrowest place the cutter goes into has room for that
    const leaves = (D) => { const spare = D <= p.narrow + 5e-4 ? (p.narrow - D) / 2 - 2e-4 : 1; return spare < 5e-4 ? 0 : Math.min(0.01, D * 0.05, spare); };
    const trueD = (D) => (leaves(D) ? D : Math.min(D, p.narrow) - 2e-4);
    const o = { from, top, gap: GAP, clear, ramp: mat.ramp, against };
    const stock = { x0: opts.stock.min[0], y0: opts.stock.min[1], x1: opts.stock.max[0], y1: opts.stock.max[1] };
    // beside a round part that the first side was cut all the way round there is nothing left of its block: only where that is so for a little way all about, as a thin rib would be met at rapid
    const nothing = p.open && opts.below ? (x, y) => ROUND.every(([a, b]) => opts.below(x + 0.045 * a, y + 0.045 * b) >= top - 2e-3) : null;
    const make = (cutter, key, run) => {
      const k = JSON.stringify([key, cutter.diameter, passFor(cutter, 1.5 * cutter.diameter), from, top, clear, stuff, stock, up ? [up.r, up.left, up.rough, up.fin] : 0]);        // (with how the one around it was cleared: that may be another cutter the next time)
      return kept([p], k, () => { try { return checked(p, run, trueD(cutter.diameter), from); } catch (e) { return { error: e.message }; } });
    };
    const set = (q, r) => { if (r.error) q.error ||= /does not fit in it$/.test(r.error) ? (q.tool && p.narrow > q.tool.diameter ? `No way was found into it for T${q.tool.tool}: what stands in it leaves too little room` : `${q.tool ? `T${q.tool.tool}` : 'The end mill'} does not fit in it${Number.isFinite(p.narrow) ? `: at its narrowest it is ${size(p.narrow)} wide` : ''}`) : /went over the part$/.test(r.error) ? 'No way was found through it that keeps clear of the part: try another tool for it' : `This pocket can't be worked out: ${r.error}`; else { const first = r.path.find((m) => m.x !== undefined); Object.assign(q.at[0], { path: r.path, x: first.x, y: first.y }); } };
    // clearing with this tool, in rings or lightly, and the walls after that
    const by = (d, t = null) => ({ ...o, ...(t && entersOf(t)), tool: trueD(d), fin: leaves(d), sure: up && ((x, y) => clearedUnder(up.p, up.rough, x, y, trueD(d) / 2 + (up.fin || 0))) });
    // Cleared lightly, deep at once, as much as on the walls stays on the floor too, for a pass of its own over it: that way comes down in a hundred places. (In rings, half a diameter deep at a time, it does so once)
    const skimOf = (t, cut) => (!p.through && shared(down, cut.layer) >= 0.6 * t.diameter ? leaves(t.diameter) : 0);
    const lightO = (t, cut) => ({ ...by(t.diameter), bite: cut.bite, layer: cut.layer, quick: cut.quick, next: v.tool ? v.tool.diameter : 0, stock, nothing }), lightKey = (cut) => `light ${cut.bite} ${cut.layer} ${cut.quick} ${p.open && v.tool ? v.tool.diameter : 0}`;
    const withSkim = (t, cut, skim) => make(t, `${lightKey(cut)} over ${skim}`, () => { const q = lightO(t, cut), path = lightPocket(p, { ...q, floor: p.z + skim }); return path ? skimmed(p, path, { ...by(t.diameter), skim }, 'ring') : noWay(); });
    const rings = (t) => make(t, inserted(t) ? `clear ${JSON.stringify([limitsOf(t), layerOf(t)])}` : 'clear', () => looked(t, clearPath(p, { ...by(t.diameter, t), step: stepOf(t), deep: layerOf(t) }), from, stock)), leftBy1 = (t) => leaves(t.diameter) + roundOf(t);
    // what the one before it (rough) could not get at, with a smaller one: as much as that one left stays on the walls
    const rest = (t, big, left) => make(t, `rest ${big} ${left}`, () => wallPath(p, { ...o, rest: true, fin: left, left, tool: t.diameter, rough: big, cleared: trueD(big), step: mat.step * t.diameter, deep: mat.deep * t.diameter, sure: up && ((x, y) => clearedUnder(up.p, up.rough, x, y, t.diameter / 2 + (up.fin || 0))) }));
    // (what stays on the walls for a small cutter comes off with the last cut, unless that is too much for it)
    const finOf = (left) => { const t = v.tool.diameter, own = leaves(t); return own && left <= 0.15 * t ? Math.max(own, left) : own || left; };
    const wallPass = (t) => passFor(v.tool, leaves(t) ? 1.5 * t : mat.deep * t);
    const wallsO = (rough, left, rest, more = 0) => { const t = v.tool.diameter; return { ...o, fin: finOf(left), left, rest, tool: trueD(t) + more, rough, cleared: trueD(rough), step: mat.step * t, deep: mat.deep * t, pass: wallPass(t), sure: up && ((x, y) => clearedUnder(up.p, up.r, x, y, t / 2 + up.left)) }; };
    const walls = (rough, left) => make(v.tool, `walls ${rough} ${left}`, (more) => wallPath(p, wallsO(rough, left, undefined, more)));
    const down = from - bottomOf(p), inRings = (t) => slotOf(t, shared(down, layerOf(t)));
    // what the walls' cutter takes at once: in the corners a bigger one left, and along the wall
    const inCorners = (t) => mat.step * t * shared(down, mat.deep * t);
    const atWalls = (rough, left) => { const t = v.tool.diameter, own = leaves(t); return Math.max(rough > t + 1e-6 ? inCorners(t) : 0, (left || own || 0.002) * shared(down, wallPass(t))); };
    const own = over[c.key] && over[c.key].tool, turns = c.choices.filter((t) => t.use === 'mill' && t.diameter <= 0.7 * p.room), stout = turns.filter((t) => 4 * t.diameter >= deep);
    // rather a stout one; where all are too thin for that depth, none thinner than the walls need anyway
    const roomy = [...(stout.length ? stout : turns.filter((t) => !v.tool || t.diameter > v.tool.diameter)), ...(v.tool && v.tool.diameter <= p.room - 0.0014 ? [v.tool] : [])];
    const inLeft = (t, big, left, cut) => ({ ...o, fin: left, left, tool: t.diameter, rough: big, cleared: trueD(big), bite: cut.bite, layer: cut.layer, quick: cut.quick, stock, sure: up && ((x, y) => clearedUnder(up.p, up.rough, x, y, t.diameter / 2 + (up.fin || 0))) });
    p.space ||= spaceOf(p.box, (x, y) => !!p.cells[p.cellAt(x, y)], () => true);
    // (winding, many times longer than wide, everywhere about as narrow, and shallow, as a big letter: clearing it lightly takes seconds to plan and is no quicker; of
    // many such, what a bigger cutter left is not tried lightly either. In wider ones it saves minutes)
    const winding = !p.open && p.room < 0.4 && p.walls.length > 8 && down < 1.5 * p.room && p.space.round > 12 * p.room && 2 * p.space.area > 0.55 * p.room * p.space.round;
    const trims = (t, big, left) => inRest(() => rest(t, big, left), feedFor(t, deep, inCorners(t.diameter)), t, down, deep, (winding && many) || !mayBe(p) ? null : (cut) => make(t, `light rest ${big} ${left} ${cut.bite} ${cut.layer} ${cut.quick}`, () => lightRest(p, inLeft(t, big, left, cut)) || noWay()));
    const sides = (big, left) => {
      const t = v.tool, slow = () => walls(big, left), feed = feedFor(t, deep, atWalls(big, left)), fin = finOf(left);
      if (!(big > t.diameter + 1e-6) || Math.abs(fin - left) > 1e-6 || trueD(t.diameter) !== t.diameter) return timed(slow(), feed, SHARES);
      return inRest(slow, feed, t, down, deep, (winding && many) || !mayBe(p) ? null : (cut) => make(t, `light walls ${big} ${left} ${cut.bite} ${cut.layer} ${cut.quick}`, (more) => [...(lightRest(p, inLeft(t, big, left, cut)) || noWay()), ...wallPath(p, wallsO(big, left, false, more))]), { feed: feedFor(t, deep, atWalls(t.diameter, left)) });
    };
    // cutters with inserts: where there may be room for them to wind down (round an island it needs no wide hole: their path is looked at), and a cutter for the walls comes after them
    const wound = own || snug || skipped(v.key) || !v.tool ? [] : c.choices.filter((t) => inserted(t) && (t.named || !without('insert')) && t.diameter <= 0.9 * p.room && t.diameter <= p.narrow - 0.03 && t.diameter > v.tool.diameter - 1e-6 && 4 * t.diameter >= deep && !outside(t, v.tool));
    const extra = between(c.key, c, turns.filter((t) => t.diameter <= p.narrow - 2 * 0.01 - 4e-4 || t.diameter > p.narrow + 5e-4));
    const usual = own || snug ? null : v.tool && v.tool.diameter >= 0.6 * c.tool.diameter ? v.tool : c.tool;
    const pool = wound.length ? [...roomy, ...wound] : roomy, named = wanted(pool), find = (once, tools = named) => bestWay({ ...rough, space: p.space, down, open: !!p.open, once, many: once ? 0 : p.walls.length > 150 || (p.traced && p.traced.yes) ? 1 : 2, last: skipped(v.key) ? null : v.tool,
      tools: own || snug || !roomy.length ? [c.tool, ...sizesFor(tools.filter(inserted), c)] : [...sizesFor(tools.filter((t) => !inserted(t)), c, [usual, v.tool]), ...sizesFor(tools.filter(inserted), c)], sure: usual, layer: layerOf, wide: stepOf, apart: inserted, change: (t) => change(t, c),
      feed: (t) => feedFor(t, deep, inRings(t)), rings: (t) => timed(rings(t), feedFor(t, deep, inRings(t)), SHARES), light: mayBe(p) && !snug && !once ? (t) => (winding || inserted(t) ? null : lightOf(t, down, deep)) : null,
      lightly: (t, cut) => timed(make(t, lightKey(cut), () => lightPocket(p, lightO(t, cut)) || noWay()), cut.feed, cut.shares),
      ...extra, rest: (t, big, first) => trims(t, widthOf(big, t), leftBy1(first)), after: (t, first) => sides(widthOf(t, v.tool), leftBy1(first)).minutes });
    let way = find(vast && !!usual);
    if (!way.tool && vast && usual) way = find(false);
    if (!way.tool && named !== pool) way = find(false, pool);
    // (in a slot hardly wider than the walls' cutter no way was found for that one: then with the one picked for clearing, or the next thinner ones)
    if (!way.tool && !own && p.narrow < 0.3) for (const t of [c.tool, ...c.choices.filter((q) => q.use === 'mill' && !inserted(q) && q.diameter < c.tool.diameter - 1e-6 && 5 * q.diameter >= deep).sort((q, r) => r.diameter - q.diameter || q.tool - r.tool).slice(0, 2)]) {
      const r = rings(t);
      if (r.path) { way = { ...timed(r, feedFor(t, deep, inRings(t)), SHARES), tool: t, mids: [] }; break; }
    }
    if (way.tool) { c.tool = way.tool; if (way.cut) lightCuts(c, way.cut); }
    if (v.tool && outside(v.tool, c.tool)) {
      if (over[v.key] && over[v.key].tool === v.tool.tool) v.error = `T${v.tool.tool} is wider than the cutter that clears it, and the block goes on outside its open side: take one of ${size(c.tool.diameter)} or less`;
      else {
        // (what clears may be no cutter for a wall: then the widest of those for walls that has room)
        const less = c.tool.use === 'mill' ? c.tool : v.choices.filter((t) => t.use === 'mill' && !outside(t, c.tool)).sort((a, b) => b.diameter - a.diameter || a.tool - b.tool)[0];
        if (less) v.tool = less; else v.error = `No end mill in the tool table of ${size(c.tool.diameter)} or less: a wider one would run into the block outside its open side`;
      }
    }
    const R = (trueD(c.tool.diameter) - 2 * roundOf(c.tool)) / 2, fin = leftBy1(c.tool), last = cornersBy(c, 'rest', `CORNERS OF ${name}`, way, extra.may, (t) => inCorners(t.diameter));
    Object.assign(c, { fin, step: c.light ? c.light.bite : stepOf(c.tool), layer: c.light ? c.light.layer : layerOf(c.tool), area: inRings(c.tool) });
    tellInsert(c, skipped(v.key) ? null : v.tool);
    if (inserted(c.tool)) v.rect = null;
    set(c, way);
    if (way.cut && skimOf(c.tool, way.cut)) { const { tool: t } = c, { cut } = way, skim = skimOf(t, cut); finer(c, () => withSkim(t, cut, skim), { note: `its floor comes last, in a light pass of ${size(skim)}` }); }
    let floorFor = R + fin, hair = 0;
    if (snug && wallT.tool === c.tool) {
      cuts.delete(v.key);
      floorFor = R;
      // (the last one that goes into its corners says what stays there)
      const t = last.diameter, q = [...cuts.values()].filter((e) => e === c || e.key.startsWith(`${c.key} rest `)).pop();
      if (p.corner === 0) q.notes.add(`its sharp inside corners keep the cutter's radius, ${size(t / 2)}`); else if (!p.soft && t / 2 > p.corner + 1e-3) q.notes.add(`its corners of radius ${size(p.corner)} keep the cutter's radius, ${size(t / 2)}`);
    } else if (!skipped(v.key) && v.tool) {
      const r = lastCut(v, wallT.choices, last, () => sides(widthOf(last, v.tool), fin)), t = v.tool.diameter;
      Object.assign(v, { step: mat.step * t, layer: t < c.tool.diameter - 1e-6 || !leaves(t) ? mat.deep * t : wallPass(t), area: atWalls(widthOf(last, v.tool), fin) });
      set(v, r);
      if (r.cut) lightCuts(v, r.cut);
      const once = leaves(t) && !v.error && mayBe(p) ? atOnce(v.tool, down, wallPass(t)) : 0, before = widthOf(last, v.tool);
      if (once) finer(v, () => make(v.tool, `walls at once ${before} ${fin} ${JSON.stringify(r.cut ? [r.cut.bite, r.cut.layer, r.cut.quick] : 0)}`, (more) => [...(r.cut ? lightRest(p, inLeft(v.tool, before, fin, r.cut)) || noWay() : []), ...wallPath(p, { ...wallsO(before, fin, r.cut ? false : undefined, more), pass: once })]), { layer: once, most: plunges(r.path) });
      // (to leave s on its walls, or the last cut after one that left `was`: part_tight.js)
      // (touches(x, y): only where the cutter's middle is there)
      if (opts.tight && r.path) v.toSize = (s, was, pass, again = 0, touches = undefined) => {
        const w = wallsO(widthOf(last, v.tool), fin, r.cut ? false : undefined, 2 * s), run = was === null ? () => [...(r.cut ? lightRest(p, inLeft(v.tool, widthOf(last, v.tool), fin, r.cut)) || noWay() : []), ...wallPath(p, { ...w, fin: Math.max(1e-3, w.fin - s) })]
          : () => wallPath(p, { ...wallsO(t, was, false, 2 * s), fin: was - s, pass, ...(touches ? { touches, stays: true } : {}) }), { path } = checked(p, () => run(), t + 2 * s, from), first = path.find((m) => m.x !== undefined);
        return [{ ...v.at[0], path: Array(1 + again).fill(path).flat(), x: first.x, y: first.y }];
      };
      if (!v.error) {
        floorFor = t / 2 + (r.hair || 0);
        hair = r.hair || 0;
        if (p.corner === 0) v.notes.add(`its sharp inside corners keep the cutter's radius, ${size(t / 2)}`);
        else if (p.soft && !p.mouth && !p.vee) v.notes.add('the ball end mill goes into its corners');
        else if (t / 2 > p.corner + 1e-3) lacks(v, `its corners of radius ${size(p.corner)} need an end mill of ${size(2 * p.corner)} or less`, t / 2 - p.corner);
        else if (t > p.narrow + 5e-4 && kept([p], `ridge ${t}`, () => ridgeLeft(p, t)) > 0.002) v.notes.add(`a place ${size(p.narrow)} wide is too narrow for this end mill: ${size(kept([p], `ridge ${t}`, () => ridgeLeft(p, t)))} stays on the wall there`);
        else if (kept([p], `out of reach ${t}`, () => outOfReach(p, t)) > 0.002) v.notes.add('some of it is too narrow for this end mill: blue in COMPARE');
      }
      if (deep > 4.5 * t) v.notes.add(`reaches ${size(deep)} down, over 4 times the tool's diameter`);
    }
    if (deep > 4.5 * c.tool.diameter) c.notes.add(`reaches ${size(deep)} down, over 4 times the tool's diameter`);
    if (!c.error && !v.error) cleared.push({ p, r: floorFor, left: floorFor === R + fin ? fin : hair, rough: R + fin, fin });
  }
  // the metal's top over a hole when it is drilled: the floor of the deepest pocket cleared over it, or what is under a room there that an earlier holding made
  const topAt = (x, y, r) => { const z = clearTo(x, y, r); return opts.empty ? opts.empty(x, y, r, z) : z; };
  const clearTo = (x, y, r) => Math.min(top, opts.metal ? opts.metal(x, y, r) : top, ...cleared.filter((q) => clearedUnder(q.p, q.r, x, y, r + q.left)).map((q) => q.p.z));

  /** The reaming of a hole that is to have a fit: the part's Python says so (reamed_hole() in mill.py), or its size is a
   *  reamer's and no drill's. -> null, or {d: the size it is made with before, note, cone: the drill's point where one is
   *  drawn, made: true when the drill of the hole below it goes through it anyway}; the cut itself is put in the list here */
  function reaming(h, l, end, gap, lt, entry, next) {
    const d = l.r * 2, key = 'ream ' + dia(d), floor = end === 'step' || end === 'flat', asked = l.ream;
    const name = asked ? `The ${asked.name} at ${where(h)}` : '', drills = table.filter((t) => t.use === 'drill');
    const held = !asked && (opts.fits || []).some((q) => Math.abs(q.size - d) < 3e-4);       // (a tight size: part_tight.js. On a floor it is bored)
    if (held && floor) return null;
    // (a bore with a keyway is milled as one opening: it is gone when the reamer would come, which has nothing to go into under it)
    if (!asked && lt <= l.bottom + 1e-3) return null;
    const picked = choose(key, 'ream', (t) => (held ? reamsFor(opts.fits, t, d) : reams(t, d)), (t) => (overH7(t, d) ? 0 : Math.abs(t.diameter - d)), undefined, (t, b) => overH7(t, d) === overH7(b, d) && Math.abs(t.diameter - d) <= Math.abs(b.diameter - d) + 1e-5), t = picked.tool;
    if (!asked && !(t && (held || meansFit(d, t, drills, floor)))) return null;
    const c = () => cut(key, () => ({ kind: 'ream', use: 'ream', title: `REAM ${fine(d)}`, d, must: false, ...picked }));
    const no = (why) => {
      if (!asked) return null;
      const q = c();
      q.must = true;
      q.error ||= why;
      q.at.push({ x: h.x, y: h.y, from: lt + GAP, z: l.bottom });
      if (!opts.partial) return null;
      // what can be made of it: the hole under size, for a reamer by hand. At its full size it would be no fit for good
      const want = underReam(d, null), near = drills.map((q) => q.diameter).filter((v) => d - v >= 0.6 * want && d - v <= 1.5 * want).sort((a, b) => Math.abs(d - a - want) - Math.abs(d - b - want))[0];
      return { d: near || Math.round((d - want) * 1e4) / 1e4, past: BREAK, note: `left under size: ream it to ${fine(d)} by hand` };
    };
    if (!t) return no(`No reamer of ${fine(d)} in the tool table: on TOOLS, add a tool with "${fine(d)} reamer" in its comment${maybe(picked, 'a reamer')}`);
    // what it is made with first: a drill, or on a floor an end mill, which cuts that too
    const best = underReam(d, t), less = (v) => d - v >= 0.6 * best && d - v <= 1.5 * best, off = (q) => Math.abs(d - q.diameter - best);
    const under1 = (use) => { const list = table.filter((q) => q.use === use && less(q.diameter)).sort((a, b) => off(a) - off(b)); return nearest(list, list[0], (a, b) => off(a) <= off(b) + 0.2 * best); };
    // (one under it that is reamed as well has no size of its own yet)
    const fitted = (q) => !q.thread && (q.ream || table.some((r) => r.use === 'ream' && reams(r, 2 * q.r) && meansFit(2 * q.r, r, drills, false)));
    const inner = next && next.type === 'cyl' && !fitted(next) ? 2 * next.r : 0, made = inner > 0 && less(inner);
    if (inner > d - 0.6 * best) return no(`the ${size(inner)} hole under it leaves the reamer nothing to cut`);
    const mill = floor && millFor(d - best, top - l.bottom).tool, first = made ? null : floor && mill ? under1('mill') || under1('drill') : under1('drill');
    if (!asked && ((!made && !first) || (end === 'step' && !mill))) return null;
    const under = made ? inner : first ? first.diameter : Math.round((d - best) * 1e4) / 1e4;
    // how deep: its lead goes out of the bottom, or stays over the drill's point or the floor. Its end cuts nothing: what is
    // before it is as deep as it goes, also in what still stands under the part
    const lead = reamLead(t.diameter), point = end === 'flat' && !mill && first ? tip(first) : 0;
    let z = l.bottom + point + 0.01, past = BREAK;
    if (asked && asked.floor == null && end !== 'open') return no('it is declared through, but its hole is blind: give it a depth');
    if (end === 'open' && !(asked && asked.floor != null && asked.floor - lead >= l.bottom)) {
      const room = (first ? roomFor(first, { gap, under: h.under }) - tip(first) : gap) - 0.02;
      if (room < lead) return no(`the reamer's lead needs ${size(lead + 0.02 + (first ? tip(first) : 0))} below the hole, with the drill's point before it, and hits the part first`);
      past = Math.min(lead + BREAK, room);
      z = l.bottom - past;
    } else if (asked) {
      if (end !== 'open' && asked.floor - lead < z - 1e-6) return no(`the hole must go ${size(lead + point + 0.01)} deeper than what is reamed, for the reamer's lead: give a drill_depth`);
      z = asked.floor - lead;
    } else if (l.top - z - lead < d / 2) return null;         // a shallow one: there is hardly anything it could make
    const q = c(), low = Math.max(0, z + lead - l.bottom), put = { x: h.x, y: h.y, from: (entry < lt ? entry : Math.max(lt, l.top)) + GAP, z, under, ...(asked && end !== 'open' ? { short: low } : {}) };
    if (asked) q.must = true;
    q.lead = lead;
    q.at.push(put);
    if (skipped(key) && !q.must) return null;                  // left out by hand: made as if there were no reamer
    // the hole it goes into is left out: never into full metal
    const drilled = first && !(floor && mill);
    if (((made || drilled) && skipped('drill ' + dia(under))) || ((made || !drilled) && skipped('bore ' + dia(under)))) {
      if (asked && !opts.partial) { errors.push(`${name}: its hole is skipped`); return null; }
      if (asked) warnings.push(`Not made: REAM ${fine(d)}: its hole is left out`);
      q.at.pop();
      if (!q.at.length) cuts.delete(key);
    } else if (!asked && low > 0) {
      q.notes.add(`the last ${size(low)} over the ${floor ? 'floor' : 'drill\'s point'} keeps the size of the first cut, ${fine(under)}`);
      if (floor) (q.short ||= []).push(h);
    }
    return { d: under, made, past, note: `under size: reamed to ${fine(d)} after it`, cone: end === 'point' && next && next.type === 'cone' && next.r2 === 0 ? next : null };
  }

  /** a cone under a hole of its width, with a drill's slope: a drill's point over a narrower hole, and no countersink */
  const isPoint = (up, l) => !!up && !!l && up.type === 'cyl' && l.type === 'cone' && Math.abs(up.r - l.r) < 1e-3 && Math.abs(2 * Math.atan((l.r - l.r2) / (l.top - l.bottom)) * 180 / Math.PI - 118) < 1.5;
  /** is the pocket a place in a hole lies in left out: the lowest of those that end at z or over it */
  const shut = (x, y, z) => { const p = (opts.pockets || []).filter((q) => q.z >= z - 1e-4 && q.cells[q.cellAt(x, y)]).sort((a, b) => a.z - b.z)[0]; return !!p && [...cuts.values()].some((c) => c.kind === 'pocket' && c.of === p && skipped(c.key)); };
  const jobs = [], milledOnes = new Map();
  /** can this end mill make a hole of this size: with room to go round in it, or of its very size and straight down */
  const boresIt = (t, d) => t.use === 'mill' && (t.diameter <= d - 0.002 || Math.abs(t.diameter - d) <= EXACT);
  /** Somebody has picked an end mill for the holes that this drill makes: then all of them are bored, tapped, reamed and blind ones too */
  const byHand = (d) => { const said = over['drill ' + dia(d)], t = said && said.tool && table.find((q) => q.tool === said.tool); return !!t && boresIt(t, d); };
  /** how deep each hole of this size is, when all of them are plain ones right through, which an end mill makes as well as a drill does; else null */
  const plainOnes = (d) => {
    const drills = table.filter((t) => t.use === 'drill');
    if ((opts.fits || []).some((q) => Math.abs(q.size - d) < 3e-4) || table.some((t) => t.use === 'ream' && reams(t, d) && meansFit(d, t, drills, false))) return null;         // (it may be one with a fit: that is made in another way)
    const all = found.holes.flatMap((h) => h.levels.map((l, i) => ({ h, l, i }))).filter(({ l }) => l.type === 'cyl' && !l.drilled && dia(2 * l.r) === dia(d));
    if (!all.length || all.some(({ h, l, i }) => h.end !== 'open' || i !== h.levels.length - 1 || l.ream || l.thread || (h.cut || []).some((q) => q.type === 'cyl' && q.top <= l.bottom + 1e-4 && q.r < l.r))) return null;
    return Object.assign(all.map(({ h, l }) => Math.min(topAt(h.x, h.y, h.levels[0].r), Math.max(l.top, h.levels[0] === l ? Infinity : l.top)) - l.bottom + BREAK), { reach: Math.max(...all.map(({ l }) => top - l.bottom)) });
  };
  /** a stout one with room to go round: its hole is as exact as a drill's */
  const boresWell = (t, d, deep) => t.use === 'mill' && t.diameter <= 0.9 * d && 4 * t.diameter >= deep.reach;
  const boring = (t, d, deep) => deep.reduce((n, z) => n + (opts.quick ? boreMinutes : cycleMinutes)(t, d, z), 0);
  /** What the search for fewer tools needs to know of a drill's cut (part_fewer.js): the end mills that make all of its holes as well, and minutes, theirs and the drill's.
   *  any: those too that make them a little less exact; null: these holes are for a drill, unless somebody says so */
  const millsFor = (c, d) => (any = false) => {
    const deep = plainOnes(d);
    return deep && { drilling: deep.reduce((n, z) => n + drillMinutes(c.tool, z), 0), mills: table.filter((t) => (any ? boresIt(t, d) && 8 * t.diameter >= deep.reach : boresWell(t, d, deep)) && goesDown(t, Math.max(...deep)) && !bars.never(c.key, t)).map((tool) => ({ tool, minutes: Math.abs(tool.diameter - d) <= EXACT ? deep.reduce((n, z) => n + plungeMinutes(tool, d, z), 0) : boring(tool, d, deep) })) };
  };
  /** Holes right through whose drill has to be fetched, while a stout end mill that is nearer makes all of this size sooner, all in all. (Only where it does so as well as a drill) */
  const ratherMilled = (d) => {
    const key = 'drill ' + dia(d), said = over[key];
    if (!levels && !(said && said.mill)) return false;
    if (!milledOnes.has(key)) milledOnes.set(key, look());
    return milledOnes.get(key);
    function look() {
      const drill = drillFor(d).tool;
      if (!drill || (said && !said.mill) || (!said && (!fetch(drill) || drill.named)) || Object.keys(over).some((k) => k === 'bore ' + dia(d) || k.endsWith(` ${dia(d)}`) && k.startsWith('pilot'))) return false;
      const deep = plainOnes(d), mill = deep && millFor(d, Math.max(...deep), false, deep.length, key).tool;
      if (!mill || !boresWell(mill, d, deep)) return false;
      return !!said || boring(mill, d, deep) + (inIt(mill) ? 0 : cost(mill)) < deep.reduce((n, z) => n + drillMinutes(drill, z), cost(drill)) + spotting(deep);
    }
  };
  for (const h of found.holes) {
    const lt = topAt(h.x, h.y, h.levels[0].r);
    let entry = lt, stays = shut(h.x, h.y, h.levels[0].top);       // how high metal can still stand over the next level, and is what lies over it left out
    const at = { x: h.x, y: h.y };
    const last = h.levels.filter((l) => l.type === 'cyl').pop(), mine = [];
    for (const [i, l] of h.levels.entries()) {
      const next = h.levels[i + 1];
      if (l.type === 'cone') {
        if (l.r2 > 0 && !isPoint(h.levels[i - 1], l)) jobs.push({ sink: l, at, lt, stays, levels: h.levels.slice(i + 1), above: [...h.levels.slice(0, i), ...(h.cut || [])].filter((q) => q.type === 'cyl' && q.bottom >= l.top - 1e-4), below: last && last.bottom - (h.end === 'open' ? Math.max(0, Math.min(BREAK + 0.6 * last.r, h.gap - 0.02)) : 0) });      // (through a hole its point may go as deep as the drill went)
        continue;
      }
      // an earlier setup made the narrower hole below: this one ends on a floor. Its middle is not open: that drill went
      // only a little past the floor, and what lies nearer to this side is solid
      const made = l === last ? (h.cut || []).filter((q) => q.type === 'cyl' && q.top <= l.bottom + 1e-4 && q.r < l.r).sort((a, b) => b.top - a.top)[0] : null;
      let end = l !== last || made ? 'step' : h.end === 'point' || (next && next.type === 'cone') ? 'point' : h.end;
      // over a narrower opening that is no hole of its own, as a wide slit goes through its wall: there is a ring all round that the drill's point would go into, so it is a floor
      if (end === 'open' && !l.thread && !l.drilled) { const t = drillFor(l.r * 2).tool; if (t && roomFor(t, h) - tip(t) < 0.005 && millFor(l.r * 2, top - l.bottom).tool) end = 'step'; }
      const gap = end === 'open' ? h.gap : 0;
      // one with a fit is made under size first, as any hole of that size, and then reamed
      const ream = l.thread ? null : reaming(h, l, end, gap, lt, entry, next);
      if (ream && ream.made) continue;
      const d = ream ? ream.d : l.r * 2;
      const drill = drillFor(d), mill = millFor(d, top - l.bottom);
      // (a flat floor further down than any end mill of that width gets: it would bend and break, and the drill of the hole's size goes there. Its point stops on the floor)
      const tooDeep = end === 'flat' && !l.thread && !ream && !!drill.tool && !(over['bore ' + dia(d)] || {}).tool && !mill.choices.some((t) => t.use === 'mill' && boresIt(t, d) && DEEPEST * t.diameter >= top - l.bottom);
      const mustMill = end === 'step' || (end === 'flat' && !l.thread && mill.tool && !tooDeep);
      // an end mill instead of the drill: the cut keeps the drill's name (key), so that the drill can be picked again
      const rather = !mustMill && !l.drilled && (byHand(d) || (end === 'open' && !ream && !!mill.tool && ratherMilled(d)));
      const job = { l, at, lt, d, ream, end, gap, cone: isPoint(l, next), stays, tooDeep, drilled: !!l.drilled, under: end === 'open' ? h.under : null, flare: end === 'open' ? h.flare : 0, mouth: end === 'open' && !!h.mouth, entry, rather, milled: mustMill || rather || !(drill.tool || (l.thread && !mill.tool)), pilot: false, inner: 0, floor: end === 'point' && next && next.type === 'cone' && next.r2 > 0 && !isPoint(l, next) ? next.bottom : null };
      if (l.thread && end === 'open' && !l.drilled) { job.tapped = tapRoom(l, gap, job.milled || !drill.tool ? 0 : tip(drill.tool)); job.forTap = job.tapped.past; }
      job.key = (job.milled && !rather ? 'bore ' : 'drill ') + dia(d);
      jobs.push(job);
      mine.push(job);
      if (job.milled && !job.drilled) stays = skipped(job.key);
      // only what this program really clears may be passed through at rapid
      if (job.milled && mill.tool && !skipped(job.key) && !(ream && next && d < 2 * next.r + 0.01)) entry = l.bottom;
    }
    // the middle of a wider one is gone when this program really drills the hole below it: one with a flat floor is milled, and later
    for (const j of mine) {
      const inside = mine.find((q) => q.l === h.levels[h.levels.indexOf(j.l) + 1]);
      if (inside && !inside.milled && drillFor(inside.d).tool && !skipped('drill ' + dia(inside.d))) Object.assign(j, { pilot: true, inner: inside.d, inside });
    }
  }
  for (const c of cuts.values()) if (c.short) warnings.push(`${c.title}: a reamer can't cut down to a floor, so the hole at ${where(c.short[0])}${c.short.length > 1 ? ` and ${c.short.length - 1} more` : ''} stays a little narrower at its bottom`);
  // what a drill makes
  for (const j of jobs.filter((q) => q.l && !q.milled && !q.drilled)) {
    const c = cut(j.key, () => ({ kind: 'drill', use: 'drill', title: `DRILL ${size(j.d)}`, d: j.d, ...drillFor(j.d) }));
    if (!c.tool) { c.error = `No drill ${size(j.d)} in the tool table${j.l.thread ? '' : ', and no end mill that fits'}`; }
    const point = c.tool ? tip(c.tool) : 0;
    let z = j.l.bottom - point;
    if (j.ream) c.notes.add(j.ream.note);
    if (j.ream && j.ream.cone) z = Math.max(j.ream.cone.bottom, j.l.bottom - (j.l.r - j.d / 2) * (j.ream.cone.top - j.ream.cone.bottom) / j.ream.cone.r - point);     // its smaller point goes as deep as the one that is drawn
    else if (j.end === 'open') {
      const room = roomFor(c.tool, j) - point;
      z -= Math.max(0, Math.min(pastOf(j), room - 0.02));
      if (room < 0.005) c.error = `The drill's point needs ${size(point)} below the hole and hits the part first`;
    } else if (j.end === 'flat') {
      if (j.l.thread) c.notes.add(`the drill's point goes ${size(point)} below the hole's flat floor`);
      else { z = j.l.bottom; c.notes.add(j.tooDeep ? 'its flat floor is too far down for an end mill: the drill stops with its point on it' : 'no end mill for the flat floor: the drill stops with its point on it'); }
    }
    if (j.floor !== null) z = Math.max(z, j.floor);              // (a chamfer round a flat floor is no drill's point)
    if (z < opts.bottom - 1e-6 && j.end === 'flat') c.error = 'The drill\'s point comes out of the part\'s underside';
    // (through two walls one behind the other: one stroke)
    const same = c.at.find((p) => Math.hypot(p.x - j.at.x, p.y - j.at.y) < 1e-4);
    if (same) { same.from = Math.max(same.from, j.lt + GAP, j.l.top + GAP); same.z = Math.min(same.z, z); same.top = Math.max(same.top, j.lt); } else c.at.push({ ...j.at, from: Math.max(j.lt, j.l.top) + GAP, z, top: j.lt });
  }
  for (const c of [...cuts.values()]) if (c.kind === 'drill' && c.tool && c.key.startsWith('drill ') && c.at.length && !skipped(c.key)) {
    const deep = Math.max(...c.at.map((p) => p.top - p.z)) - tip(c.tool), way = thinnerFirst(c.tool, deep);
    if (way) {
      const { p } = way, first = cut(pilotKey(p.diameter, c.d), () => ({ kind: 'drill', use: 'drill', title: `PILOT DRILL ${size(p.diameter)} FOR ${size(c.d)}`, d: p.diameter, tool: p, choices: [p] }));
      for (const q of c.at) first.at.push({ ...q, z: q.z + tip(c.tool) - tip(p) });
      if (!skipped(first.key)) c.area = way.area;
    }
    if (!c.area && speeds(mat, 'drill', c.tool.diameter, c.tool, limit, spindle).over) c.notes.add('takes more than the spindle has at this speed: drill it smaller first, or let an end mill make it');
  }
  // (an end mill can be picked for a drill's holes, and is looked at for them when all of the program is there)
  for (const c of cuts.values()) if (c.kind === 'drill' && c.tool && c.key.startsWith('drill ')) {
    const deep = top - Math.min(...c.at.map((p) => p.z)) - tip(c.tool);
    c.choices = [...c.choices, ...table.filter((t) => boresIt(t, c.d) && 8 * t.diameter >= deep && goesDown(t, deep) && !bars.never(c.key, t))];
    c.instead = millsFor(c, c.d);
    c.plain = () => !!plainOnes(c.d);
  }
  // what an end mill makes: wide ones first, so a deeper one inside starts from their floor
  const milled = jobs.filter((q) => q.l && q.milled && !q.drilled).sort((a, b) => b.d - a.d);
  const sizes = [...new Map(milled.map((q) => [q.key, q.d]))].map(([key, d]) => { const of = milled.filter((q) => q.key === key); return { key, d, of, pilot: of.every((q) => q.pilot) }; });
  for (const { key, d, of, pilot } of sizes) {
    const like = opts.quick ? of : of.slice(0, 1);                  // one cutter for all of a size: the deepest decides
    const c = cut(key, () => ({ kind: 'bore', use: 'mill', title: `BORE ${size(d)}`, d, deep: 0, ...millFor(d, Math.max(...like.map((q) => top - q.l.bottom)), pilot, of.length, key) }));
    if (opts.quick) quicker(c, d, like);
  }
  // (with all the others known it can be told what a counterbore cutter saves)
  for (const { key, d, of } of sizes) { counterbored(cuts.get(key), d, of); if (key.startsWith('drill ')) { const c = cuts.get(key); c.choices = [...drillFor(d).choices, ...c.choices]; c.plain = () => !!plainOnes(d); } }
  for (const j of milled) {
    const c = cuts.get(j.key), { pilot } = sizes.find((q) => q.key === j.key);
    if (!c.tool) c.error = (j.end === 'step' || j.end === 'flat' ? `No end mill in the tool table fits this ${size(j.d)} counterbore` : `No drill ${size(j.d)} and no end mill that fits in the tool table`) + (maybe(drillFor(j.d), 'a drill') || maybe(c, 'an end mill'));
    else if (c.use === 'counterbore' || Math.abs(c.tool.diameter - j.d) <= EXACT) { c.kind = 'plunge'; if (pilot) c.title = `COUNTERBORE ${size(j.d)}`; }
    const tight = !!c.tool && c.kind === 'bore' && !c.pilot && c.tool.diameter > 0.9 * j.d;        // no room to spiral down: straight down, then round the wall
    if ((c.kind === 'plunge' && !pilot && !c.pilot) || tight) c.notes.add('plunged: the end mill must cut to its centre');
    if (j.rather && c.kind === 'plunge') c.notes.add('less exact: an end mill of the hole\'s own size cuts it a little too wide');
    else if (j.rather && c.tool && 4 * c.tool.diameter < top - j.l.bottom) c.notes.add('less exact: so thin a cutter bends, and the hole gets narrower towards its bottom');
    if (j.end === 'point' || j.cone) c.notes.add('an end mill leaves the drill point\'s cone uncut');
    if (j.ream) c.notes.add(j.ream.note);
    const z = floorOf(j);
    // (the pilot goes into its hole at feed too)
    const from = c.use === 'counterbore' ? metalOf(j) + c.pilotLong + GAP : j.entry < j.lt ? j.entry + 0.05 : Math.max(j.lt, j.l.top) + GAP;
    c.deep = Math.max(c.deep, from - z);
    if (c.tool && top - z > 4.5 * c.tool.diameter) c.notes.add(`reaches ${size(top - z)} down, over 4 times the tool's diameter`);
    // (hardly any end mill is sold that goes down so far; and none half as far again: there the hole waits for a drill)
    if (c.tool && top - z > THIN * c.tool.diameter + 1e-6 && !(over[c.key] || {}).tool) {
      const far = Math.floor((top - z) / c.tool.diameter + 1e-6), text = `T${c.tool.tool} has to reach ${far} times its diameter down${far >= 1.5 * THIN ? ', and breaks there' : ': so long and thin it bends, and breaks easily'}. ${j.end === 'step' ? 'A wider hole or a shorter one lets a stouter one in' : `Better put a ${drillName(j.d)} drill in the tool table`}`;
      if (far >= 1.5 * THIN) c.error ||= text; else if (!warnings.some((w) => w.startsWith(`${c.title}: T`))) warnings.push(`${c.title}: ${text}`);
    }
    // (the same bore in two walls, one under the other: once through both, from where the upper one begins)
    const same = c.kind === 'bore' && !tight && c.at.find((p) => !p.path && Math.hypot(p.x - j.at.x, p.y - j.at.y) < 1e-4);
    if (same) { const upper = same.metal >= metalOf(j) || same.z > z; Object.assign(same, { from: upper ? same.from : from, metal: Math.max(same.metal, metalOf(j)), z: Math.min(same.z, z) }); if (upper && same.metal > same.from) same.metal = same.from - 0.05; c.deep = Math.max(c.deep, same.from - same.z); continue; }
    c.at.push({ ...j.at, from, z, metal: metalOf(j), ...(tight ? { path: tightBore(j.at.x, j.at.y, from, z, j.d, c.tool.diameter, clear, passFor(c.tool, 1.5 * c.tool.diameter)) } : {}) });
  }
  /** A flat step over a drilled hole, with a counterbore cutter of its size, when that is done sooner than the way it has now,
   *  tool changes included. Its pilot has to fit the hole, which must be drilled and have room for it */
  function counterbored(c, d, jobs) {
    if (skipped(c.key)) return;
    const fits = (t) => {
      const screw = t.use === 'counterbore' && t.diameter >= d - 0.005 - 1e-9 && t.diameter <= d + 0.002 + 1e-9 ? pilotIn(t) || screwOf(t) : 0, room = pilotIn(t) ? 1e-3 : 0.003;          // (a screw's size is less exact than the pilot's own)
      return screw > 0 && jobs.every((q) => {
        if (q.end !== 'step' || !q.pilot || q.ream || q.l.thread || metalOf(q) - q.l.bottom > 1.5 * t.diameter) return false;
        const { d: hole, end, l } = q.inside, by = drillFor(hole).tool, wide = by.diameter;
        // (a drill that stops with its point on a floor hasn't its full size down there)
        const deep = q.l.bottom - l.bottom - (end === 'flat' && !l.thread ? tip(by) : 0);
        return wide >= screw + room - 1e-9 && wide <= screw + 0.045 && deep > t.diameter / 2 + 0.01;
      });
    };
    const list = table.filter(fits).sort((a, b) => Math.abs(a.diameter - d) - Math.abs(b.diameter - d)), first1 = nearest(list, list[0], (a, b) => Math.abs(a.diameter - d) <= Math.abs(b.diameter - d) + 1e-4);
    if (!list.length) return;
    c.choices = [...c.choices, ...list];                        // to be picked by hand, too
    const own = over[c.key] && over[c.key].tool, t = list.find((q) => q.tool === own) || (own ? null : first1);
    if (!t) return;
    const first = c.pilot ? cuts.get(pilotKey(c.pilot, d)) : null;             // the drill that only this one needs
    if (!own && c.tool) {
      const others = [...cuts.values()].filter((q) => q !== c && q !== first && q.tool && !skipped(q.key));
      // (it makes the hole a hair off its size, so only where it is quicker besides what fetching saves)
      for (const price of levels ? [cost, () => CHANGE] : [cost]) {
      const change = (q) => (others.some((o) => o.tool === q) ? 0 : price(q));
      let takes = change(c.tool) + (c.takes ?? jobs.reduce((n, q) => n + (Math.abs(c.tool.diameter - d) <= EXACT ? plungeMinutes : opts.quick ? boreMinutes : cycleMinutes)(c.tool, d, metalOf(q) - q.l.bottom), 0));
      if (first) takes += change(first.tool) + jobs.reduce((n, q) => n + drillMinutes(first.tool, q.lt - q.l.bottom) + (opts.spot ? 0.1 : 0), 0);
      const mine = jobs.reduce((n, q) => n + (metalOf(q) - q.l.bottom + t.diameter / 2 + GAP) / speeds(mat, 'counterbore', d, t, limit, spindle).feed + 0.01, 0);
      if (mine + change(t) >= takes) return;
      }
    }
    if (first) cuts.delete(first.key);
    delete c.pilot;
    // the pilot is taken to be half the cutter's diameter long; it hangs under the cutter's edges, and nothing may be in its way
    Object.assign(c, { tool: t, use: 'counterbore', pilotLong: t.diameter / 2, clear: clear + Math.min(0.8, t.diameter), tell: `T${t.tool} length: to its cutting edges, not to its pilot` });
    c.notes.add(`its pilot goes into the ${size(jobs[0].inner)} hole: set its length at its cutting edges, not at the pilot`);
  }
  /** the quickest safe way to make these holes, and the drill that would be quicker still */
  function quicker(c, d, jobs) {
    if (skipped(c.key)) return;
    // (an end mill that a tight size asked for is nobody's choice, part_tight.js: a hole that is held gets a drill first like any other, and then one with room to go round twice, a thinner one than was asked for only where minutes are to be had)
    const said = over[c.key] || {}, held = !!said.held && said.held === said.tool, own = held ? 0 : said.tool, now = c.tool && Math.abs(c.tool.diameter - d) > EXACT ? c.tool : null;
    const spiral = now ? jobs.reduce((n, q) => n + boreMinutes(now, d, metalOf(q) - floorOf(q)), fetch(now, c)) : Infinity;
    const way1 = own ? null : piloted(d, jobs, held && now ? [(spiral > 5 ? 0.6 : 1) * now.diameter, widestHeld(d)] : undefined), way = way1 && levels && now && now.named && !way1.tool.named ? null : way1;
    // (a counterbore whose hole is drilled already gets its own end mill, as before)
    if (way && way.minutes < spiral && !(c.tool && !now && jobs.every((q) => q.pilot))) {
      if (!way.drill || !skipped(pilotKey(way.d, d))) { c.tool = way.tool; c.pilot = way.d; c.takes = way.milling; }          // (left out by hand: its row stays, to be put back)
      if (way.drill) {
        const t = way.drill, first = cut(pilotKey(t.diameter, d), () => ({ kind: 'drill', use: 'drill', title: `PILOT DRILL ${size(t.diameter)} FOR ${size(d)}`, d: t.diameter, tool: t, choices: [t] }));
        for (const q of jobs) {
          const z = q.end === 'open' ? q.l.bottom - tip(t) - Math.max(0, Math.min(pastOf(q), roomFor(t, q) - tip(t) - 0.02)) : q.l.bottom;       // on a floor its point just reaches it
          first.at.push({ ...q.at, from: Math.max(q.lt, q.l.top) + GAP, z, top: q.lt });
        }
      }
    }
    const wide = own ? null : woundFirst(d, jobs, c.tool && Math.abs(c.tool.diameter - d) > EXACT ? c.tool : null, Math.min(spiral, way ? way.minutes : Infinity));
    if (wide) { const first = cuts.get(pilotKey(c.pilot || 0, d)); if (first) cuts.delete(first.key); c.pilot = wide.d; c.takes = wide.minutes; }
    if (jobs.some((q) => q.end === 'step' || (q.end === 'flat' && !q.l.thread)) || !c.tool || c.key.startsWith('drill ')) return;       // a drill does not make those
    const like = { diameter: d, profile: { tip_angle: 118 } }, takes = wide ? wide.minutes : c.pilot ? way.minutes : spiral;
    if (!jobs.every((q) => comesOut(like, q))) return;
    const less = takes - jobs.reduce((n, q) => n + drillMinutes(like, q.lt - q.l.bottom), 0) - CHANGE - spotting(jobs);
    if (Number.isFinite(less) && less >= 1.5 && d <= 1) warnings.push(`There is no ${drillName(d)} drill in the tool table. With one, ${jobs.length > 1 ? `the ${jobs.length} holes` : 'the hole'} of that size would take about ${Math.round(less)} minutes less, tool changes included`);
  }
  /** a wide hole cleared by a cutter with inserts first, winding down, when that is done sooner than what takes most now: {d: how wide it is clear then, minutes};
   *  mill: what makes the hole's size after it */
  function woundFirst(d, jobs, mill, most) {
    const key = 'clear ' + dia(d), deep = Math.max(...jobs.map((q) => top - q.l.bottom)), hole = d - 0.02, asked = over[key] && over[key].tool;
    const list = mill ? table.filter((t) => clears(t) && !bars.never(key, t) && limitsOf(t).hole <= hole && mill.diameter <= hole - 2 * roundOf(t) - 0.01 && 4 * t.diameter >= deep && staysOver(t, deep)) : [];
    if (!list.length || !jobs.every((q) => q.entry >= q.lt - 1e-9) || table.some((t) => t.use === 'counterbore' && Math.abs(t.diameter - d) < 0.006)) return null;
    let best = null;
    for (const t of sizesOf(asked ? list.filter((q) => q.tool === asked) : list, better(null))) {
      const p = hole - 2 * roundOf(t), layer = layerOf(t), area = slotOf(t, layer), { feed } = speeds(mat, 'mill', t.diameter, t, limit, spindle, 0, area), g = limitsOf(t);
      let paths;
      try { paths = jobs.map((q) => { const from = metalOf(q), { x, y } = q.at, path = windPath(x, y, hole, g, { against, from, z: floorOf(q), gap: GAP, clear, layer, ramp: mat.ramp }); if (!path) throw new Error('too narrow'); return looked(t, path, from, { x0: x - d, y0: y - d, x1: x + d, y1: y + d }); }); } catch { continue; }
      // then what is left on the wall and at its foot (opened() in part_post.js)
      const o = opening(mat, mill, d, p), tr = mill.diameter / 2, F = speeds(mat, 'mill', mill.diameter, mill, limit, spindle).feed, round1 = (r) => 2 * Math.PI * (r + tr) / F;
      const wall = jobs.reduce((n, q) => { const h = metalOf(q) - floorOf(q); return n + (h + GAP) / (0.4 * F) + Math.ceil(h / o.layer - 1e-6) * (o.halves / 2 * round1((o.r0 + o.rr) / 2) + round1(o.rr) + 2 * o.rr / F) + round1(o.rf); }, 0);
      const minutes = paths.reduce((n, path) => n + minutesOf(path, feed, SHARES, machine), 0) + change(t) + wall;
      if (!best || minutes < best.minutes) best = { t, d: p, paths, layer, area, minutes };
    }
    if (!best || (!asked && !best.t.named && (without('insert') || best.minutes > most - 0.2))) return null;
    // (a hair wider in the order of the cuts: before the one that makes the size)
    const c = cut(key, () => ({ kind: 'bore', use: 'mill', title: `CLEAR THE BORE ${size(d)}`, d: d + 1e-4, deep, tool: best.t, choices: list, layer: best.layer, area: best.area }));
    jobs.forEach((q, i) => c.at.push({ ...q.at, x: best.paths[i][0].x, y: best.paths[i][0].y, from: metalOf(q) + GAP, z: floorOf(q), metal: metalOf(q), path: best.paths[i] }));
    tellInsert(c, mill);
    return skipped(key) ? null : best;
  }
  function drillName(d) {
    const n = Math.round(d * 64);
    if (opts.mm || Math.abs(n / 64 - d) > 0.0006) return size(d) + (opts.mm ? ' mm' : '');
    const g = n % 64 && Math.min(64, n % 64 & -(n % 64)), whole = Math.floor(n / 64);
    return `${whole || ''}${whole && g ? ' ' : ''}${g ? `${(n % 64) / g}/${64 / g}` : ''} (${size(d)})`;
  }
  const leftOut = (j) => skipped(j.key);
  /** why this countersink can't come down there, or '' */
  const hits = ({ sink: { r, r2, top: hi, bottom: lo }, at, above, below }, t) => {
    // nor the wall of a wider hole over its own
    const slope = (r - r2) / (hi - lo), tube = above.find((q) => Math.min(t.diameter / 2, r + (q.top - hi) * slope) > q.r + 1e-3);
    if (tube) return `T${t.tool} is too wide to go down into the ${size(tube.r * 2)} hole over it`;
    // the tool is wider than what it cuts: it must not meet a pocket's wall on its way down
    if (cleared.some((q) => q.p.z >= hi - 1e-4 && q.p.cells[q.p.cellAt(at.x, at.y)] && distance(q.p.walls, at.x, at.y) < t.diameter / 2)) return `T${t.tool} is too wide to go down beside the pocket's wall`;
    return below != null && hi - (r - ((t.profile.tip_dia || 0) / 2)) / slope < below - 1e-6 ? 'The countersink\'s tip reaches the bottom of the hole' : '';
  };
  const wide = new Set();                 // cones too wide for a countersink: a pointed cutter goes round them
  for (const j of jobs.filter((q) => q.sink)) {
    const { r, r2, top: hi, bottom: lo } = j.sink;
    const angle = 2 * Math.atan((r - r2) / (hi - lo)) * 180 / Math.PI;
    const key = `sink ${dia(r * 2)} ${Math.round(angle)}`;
    const chosen = choose(key, 'chamfer', (t) => t.profile && Math.abs((t.profile.tip_angle || 0) - angle) < 1 && t.diameter >= r * 2 - SIZE && (t.profile.tip_dia || 0) < r2 * 2, (t) => t.diameter, (t) => t.use === 'spot', (t, b) => Math.abs(t.profile.tip_angle - angle) <= Math.abs(b.profile.tip_angle - angle) + 0.05 && jobs.filter((q) => q.sink && dia(q.sink.r * 2) === dia(r * 2)).every((q) => !hits(q, t) || !!hits(q, b)));
    if (!chosen.tool && opts.chamfers && j.sink.faces.some((i) => opts.chamfers.bands.some((b) => b.index === i)) && table.some((t) => pointed(t, angle / 2))) { for (const i of j.sink.faces) wide.add(i); continue; }
    const title = `COUNTERSINK ${size(r * 2)} × ${Math.round(angle)}°`, hole = jobs.find((q) => q.l && j.levels.includes(q.l));
    // it opens a hole that is there: never into full metal
    const lost = !chosen.tool ? '' : hole && !hole.drilled && leftOut(hole) ? 'its hole' : j.stays ? 'what is over it' : '';
    if (lost) { const w = `Not made: ${title}: ${lost} is left out`; if (!warnings.includes(w)) warnings.push(w); continue; }
    const c = cut(key, () => ({ kind: 'sink', use: 'chamfer', title, d: r * 2, ...chosen }));
    if (!c.tool) { c.error = `No ${Math.round(angle)}° countersink of ${size(r * 2)} or more in the tool table`; c.at.push({ ...j.at, from: top + GAP, z: lo }); continue; }
    const z = hi - (r - ((c.tool.profile.tip_dia || 0) / 2)) / tan(angle / 2);
    const hit = hits(j, c.tool);
    if (hit) c.error = hit;
    c.at.push({ ...j.at, from: Math.max(j.lt, hi) + GAP, z });
  }

  // threads: every declared one is made, or the plan has an error
  for (const j of jobs.filter((q) => q.l && q.l.thread)) {
    const { l, at, end, gap } = j, said = (opts.threads || {})[l.thread.name], t = said ? { ...l.thread, method: said } : l.thread;
    if (t.method === 'hand_tap') { handTaps.push(t); continue; }
    const lost = !j.drilled && leftOut(j) ? 'its hole' : j.stays ? 'what is over it' : '';
    if (lost) {
      // (with what can't be made left out, its thread goes with the hole)
      if (opts.partial) { warnings.push(`Not made: THREAD ${t.name}: ${lost} is left out`); continue; }
      errors.push(`${t.name}: ${lost} is skipped`);
    }
    const npt = t.kind === 'npt';
    const matches = (q) => { const s = threadIn(q.comment); return !!s && s.npt === npt && Math.abs(s.pitch - t.pitch) < 1e-4 && Math.abs(s.major - (npt ? (threadIn(t.name) || t).major : t.major)) < 2e-3; };      // (a pipe thread is known by its pipe's size)
    const keyTap = 'tap ' + t.name, keyMill = 'thread ' + t.name;
    const tap = choose(keyTap, 'tap', (q) => q.use === 'tap' && matches(q), () => 0, undefined, () => true);
    // (inside a thread the cycle, dp_thread_mill, wants it clear of the finished crests as well)
    const slim = Math.min(t.drill - 0.01, npt ? Infinity : t.major - 1.2268 * t.pitch - 0.003);
    const mill = choose(keyMill, 'threadmill', (q) => q.use === 'threadmill' && q.diameter < slim && (/single/i.test(q.comment) || !threadIn(q.comment) || Math.abs(threadIn(q.comment).pitch - t.pitch) < 1e-4), (q) => -q.diameter, undefined, () => true);
    const room = (l.top - l.bottom) - (t.depth ?? l.top - l.bottom) + gap;        // free below the thread
    const blind = t.depth != null && !(end === 'open' && l.top - t.depth <= l.bottom + 1e-6);
    const canTap = !blind || room >= t.pitch - 1e-6;
    // a tap makes a thread in seconds. A big one takes more torque than such a spindle and a floating holder have: over 1/2 in or 12 mm it is milled, where there is a cutter for that
    const big = !npt && t.major > 0.505;
    // a tap that has to be fetched, for a few threads that a thread mill at hand makes sooner, all in all
    const milledSooner = () => {
      if (!levels || !mill.tool || over[keyTap] || !fetch(tap.tool) || (mill.tool.named && !tap.tool.named)) return !!(levels && mill.tool && mill.tool.named && !tap.tool.named && !over[keyTap]);
      const n = jobs.filter((q) => q.l && q.l.thread && q.l.thread.name === t.name).length, turns = (t.depth ?? l.top - l.bottom) / t.pitch + 2;
      return n * (0.1 + mat.passes * turns * Math.PI * (t.major - mill.tool.diameter) / speeds(mat, 'threadmill', mill.tool.diameter, mill.tool, limit, spindle).feed) + (inIt(mill.tool) ? 0 : cost(mill.tool)) < 0.1 * n + cost(tap.tool);
    };
    // nor does a small motor turn every smaller one: then it is milled, or left to be tapped by hand
    const weak = !!tap.tool && !tapSpeed(mat, { ...threadIn(tap.tool.comment), major: t.major, pitch: t.pitch }, speeds(mat, 'tap', t.major, tap.tool, limit, spindle).rpm, (r) => powerAt(spindle, r), spindle.low), asked = t.method === 'machine_tap' || !!over[keyTap];
    const how = t.method === 'thread_mill' ? 'mill' : t.method === 'machine_tap' || (machine.taps !== false && tap.tool && canTap && !npt && !((big || weak) && mill.tool && !over[keyTap]) && !milledSooner()) ? 'tap' : mill.tool ? 'mill' : tap.tool ? 'tap' : '';
    if (how === 'tap' && weak && !asked) {
      const text = `${t.name}: this spindle is too weak to turn its tap. The holes are made; tap them by hand`;
      if (!warnings.includes(text)) warnings.push(text);
      handTaps.push(t);
      continue;
    }
    if (t.depth == null && end !== 'open') { errors.push(`${t.name} at ${where(t)} is declared through, but its hole is blind: give it a depth`); continue; }
    if (t.depth != null && t.depth > l.top - l.bottom + 1e-6 && end !== 'open') { errors.push(`${t.name}: the thread is deeper than its hole`); continue; }
    if (!how) {
      cut(keyTap, () => ({ kind: 'tap', use: 'tap', title: `THREAD ${t.name}`, pitch: t.pitch, tool: null, choices: [], must: true,
        error: `Nothing in the tool table makes ${t.name}: on TOOLS, add a tool with "${t.name} tap" or "thread mill" in its comment, or declare method="hand_tap"` })).at.push({ ...at, from: top + GAP, z: l.top - (t.depth ?? 0) });
      continue;
    }
    if (how === 'tap') {
      const c = cut(keyTap, () => ({ kind: 'tap', use: 'tap', title: `TAP ${t.name}`, d: t.major, pitch: t.pitch, must: true, ...tap }));
      if (!c.tool) c.error = `No ${t.name} tap in the tool table: on TOOLS, put "${t.name} tap" in its comment`;
      if (weak) c.notes.add('this spindle may be too weak to turn it: then it stands still and the tap breaks. By hand is safer');
      if (npt) { pipeTap(c, t, l, at, end, gap, Math.max(j.lt, l.top) + Math.max(0.2, 4 * t.pitch)); continue; }
      if (!canTap) c.error = 'The hole must be drilled at least one pitch deeper than the thread to tap it: give a drill_depth, or thread mill it';
      // (a pitch of the drilled hole stays under its tip, wherever that ends in metal: the block under the part, or what another side takes later)
      const room1 = j.tapped, low = room1 && !room1.free && room1.full ? l.bottom - Math.max(BREAK, room1.past) + t.pitch : -Infinity;
      const z = Math.max(low, blind ? Math.max(l.bottom - gap + t.pitch, l.top - t.depth - 1.5 * t.pitch) : l.bottom - Math.max(0, Math.min(4 * t.pitch, gap - 0.05)));
      if (room1 && room1.through) c.notes.add('its hole goes right through the block under the part: no parallel may lie there');
      else if (!blind && low > l.bottom - 3 * t.pitch) c.notes.add('a bottoming tap: under the part its hole ends in the block');
      if (blind) c.notes.add('a floating holder, and a bottoming tap for the full depth');
      else c.notes.add('a floating holder');
      c.at.push({ ...at, from: Math.max(j.lt, l.top) + Math.max(0.2, 4 * t.pitch), z: blind ? Math.min(z, l.top - t.depth) : z });
      continue;
    }
    const c = cut(keyMill, () => ({ kind: npt ? 'npt' : 'thread', use: 'threadmill', title: `THREAD MILL ${t.name}`, d: t.major, pitch: t.pitch, major: t.major, passes: mat.passes, must: true, ...mill }));
    if (tap.tool && canTap && !npt) c.tap = tap.tool.tool;              // the page says so when milling takes long
    if (!c.tool) c.error = `No thread mill under ${size(slim)} for ${t.name} in the tool table: put "thread mill" in its comment`;
    else c.notes.add(`T${c.tool.tool} must be a single-point or ${t.name.includes('x') ? (t.pitch * 25.4).toFixed(2) + ' mm' : Math.round(1 / t.pitch * 10) / 10 + ' TPI'} thread mill`);
    if (npt) {
      c.major = NPT_TOP[t.name.split('-')[0]];
      if (!c.major) c.error = `${t.name} is too small to thread mill here: tap it`;
    }
    const z = blind ? l.top - t.depth : Math.max(l.bottom - 0.5 * t.pitch, l.bottom - Math.max(0, gap - 0.05));
    if (blind && room < t.pitch / 2) c.notes.add('there is no room below the thread: the cutter must be flat right under its tooth');
    c.at.push({ ...at, from: Math.max(j.lt, l.top) + GAP, z, face: l.top });
  }
  /** a pipe tap: as deep as its size asks for, whatever the hole's depth, and never further */
  function pipeTap(c, t, l, at, end, gap, from) {
    const deep = NPT_TAP[t.name.split('-')[0]], low = end === 'open' ? l.bottom - Math.max(0, Math.min(4 * t.pitch, gap - 0.05)) : l.bottom + t.pitch;
    if (!deep) { c.error ||= `How deep a tap for ${t.name} goes is not known here: tap it by hand`; c.at.push({ ...at, from, z: l.top }); return; }
    const z = Math.max(l.top - deep, low), short = z - l.top + deep;
    c.notes.add('a floating holder');
    c.notes.add(`a pipe tap: ${size(l.top - z)} deep makes the size of the thread. Try a fitting in the first one`);
    if (short > t.pitch && end !== 'open') c.error ||= `The hole is too shallow for a pipe tap, which goes ${size(deep)} deep: drill it ${size(deep + t.pitch)} deep or more, or thread mill it`;
    else if (short > t.pitch) lacks(c, `the part is thinner than the tap's way: it stops ${size(short)} early, for what is under the part. Run it on by hand until a fitting fits`, short);
    c.at.push({ ...at, from, z });
  }
  // (one that was found by its size, with others that can be made: those are)
  for (const t of found.lost) if (!t.by_size) errors.push(`${t.name} at ${where(t)} can't be made: no open, round hole is there. It may run out of an edge or into another cut`); else warnings.push(`${t.name} at ${where(t)} is not made: its hole is not open and round from this side`);
  // those of the other sides: each side is a program of its own
  for (const side of new Set(found.missing.map((t) => t.side))) {
    const names = found.missing.filter((t) => t.side === side).map((t) => t.thread || t.name), each = [...new Set(names)].map((n) => { const k = names.filter((q) => q === n).length; return k > 1 ? `${k} \u00d7 ${n}` : n; });
    warnings.push(`${each.join(', ')}: made from the ${side || 'side'}, by a program of its own`);
  }

  // a spot first, when there is a spot drill
  const plain = (c) => (insertOf(c.tool) || {}).kind !== 'drill';          // (a drill with inserts wants a flat face to start on)
  const spot1 = opts.spot && spots[0];
  if (spot1) {
    const drilled = [...cuts.values()].filter((c) => c.kind === 'drill' && !skipped(c.key) && (!c.tool || plain(c)));
    // down in a slot or a pocket it is wider than the hole: it must not meet the walls beside it
    const spotAt = (t, q, p) => {
      const flat = (t.profile.tip_dia || 0) / 2, slope = tan((t.profile.tip_angle || 90) / 2), w = Math.min(q.d * 0.8, t.diameter * 0.8);        // smaller than the hole, so nothing of it is left
      // no deeper than the hole itself: a shallow one has a floor
      const bite = Math.max(0.02, (w / 2 - flat) / slope);
      let z = Math.max(p.z, p.top - bite);
      // on a round face that an earlier holding has cut the metal begins under the hole's upper edge: down to it, but nowhere wider than the hole
      const low = opts.empty ? opts.empty(p.x, p.y, Math.max(flat, 0.1 * q.d), p.top) : p.top;
      if (low > p.z && low < p.top - 1e-3) z = Math.min(z, Math.max(p.z, low - bite, opts.empty(p.x, p.y, Math.min(q.d, t.diameter) / 2, p.top) - (q.d / 2 - flat) / slope));
      return p.top < top - 1e-6 && topAt(p.x, p.y, Math.min(t.diameter / 2, flat + (top - z) * slope)) > p.top + 1e-6 ? null : z;
    };
    const missing = new Map(), misses = (t) => { if (!missing.has(t)) missing.set(t, drilled.reduce((n, q) => n + q.at.filter((p) => spotAt(t, q, p) === null).length, 0)); return missing.get(t); };
    // (one that makes no more than a prick for the widest of them does not lead it, nor is it taken while a wider one is there that gets to as many holes)
    const widest = Math.max(0, ...drilled.map((q) => q.d)), most = Math.max(...spots.map((t) => t.diameter)), leads = (t) => t.diameter >= Math.min(0.4 * widest, most);
    const stout = spots.filter(leads), best1 = stout.length && !leads(spot1) ? stout.find((t) => misses(t) <= misses(spot1)) || spot1 : spot1, spot = nearest(leads(best1) ? stout : spots, best1, (t, b) => misses(t) <= misses(b));
    if (drilled.length) {
      const c = cut('spot', () => ({ kind: 'spot', use: 'spot', title: 'SPOT', d: spot.diameter, tool: spot, choices: spots, like: (now) => spots.filter((t) => t === now || (misses(t) <= misses(now) && leads(t))) }));
      const own = over.spot && c.choices.find((t) => t.tool === over.spot.tool);
      if (own) Object.assign(c, { tool: own, d: own.diameter });
      let tight = 0;
      for (const q of drilled) for (const p of q.at) {
        const z = spotAt(c.tool, q, p);
        if (z === null) { tight += 1; continue; }
        // (a drill and another one's pilot in the same place: one spot)
        const there = c.at.find((e) => Math.hypot(e.x - p.x, e.y - p.y) < 1e-4);
        if (there) { there.from = Math.max(there.from, p.top + GAP); there.z = Math.min(there.z, z); continue; }
        c.at.push({ x: p.x, y: p.y, from: p.top + GAP, z });
      }
      const missed = tight === 1 ? 'a hole gets no spot' : `${tight} holes get no spot`;
      if (tight && c.at.length) c.notes.add(`${missed}: T${c.tool.tool} is too wide to go down beside the walls there`);
      else if (tight) { cuts.delete('spot'); for (const q of drilled) q.notes.add(`no spot first: T${c.tool.tool} is too wide to go down beside the walls there`); }
    }
  }

  const inPocket = (c) => ['pocket', 'rest', 'walls'].includes(c.kind);
  const byPath = (c) => inPocket(c) || ['outline', 'trim', 'edge'].includes(c.kind);
  // the outside comes last: until then the part is held by all of its stock
  const round = { state: 'none', tabbed: false, z: -Infinity, big: false, D: 0.5 };       // state: none (nothing there), earlier, cut or uncut
  const lowered = [];        // where a cutter goes further down than usual, or another one does: not with opts.plain
  const feet = [];           // where a cutter leaves its radius all along the foot of one: footOf()'s
  const rests = [];          // what its curved faces keep where a cutter may go no lower: [{by, x, y, z, w, h, tool}]
  const curved = new Set();              // the faces that a ball end mill makes
  let shaped = { partly: new Map(), hints: new Map(), tools: new Map() };      // what a corner rounding cutter leaves of them (part_forms.js)
  const lateVees = new Set();            // those of V grooves that are cut after the outline
  let done = null;                       // how high the metal stands after all but the last cut, once that is known
  say(0.3, 'Planning the way round it');
  outline();
  say(0.46, 'Planning its edges');
  chamfers();
  fillets();
  roundings();
  // a tool that is too short for its cut: another one, where there is one. First without the curved faces, which take long, and as if the top were faced
  const tooShort = (list, early) => checkReach(list, { early, bars, over, warnings, mm: opts.mm, g: { view: (opts.curves || opts.chamfers || {}).view || null, stock: early ? { min: opts.stock.min, max: [...opts.stock.max.slice(0, 2), top] } : opts.stock, jaws: opts.jaws, guard: opts.guard, clamps: opts.clamps } });
  if (tooShort([...cuts.values()], true)) return planHoles(found, tools, { ...opts, bars });
  if (opts.peek) { const all = [...cuts.values()]; for (const c of all) if (byPath(c) && c.tool) speed(c, c.use, c.tool.diameter); opts.peek(all); }
  if (!opts.flat) surfaces();
  engravings();
  face();
  breakEdges();
  // (cut free by a ring, that is the last of all. What needs the open space it makes, such as a rounded edge, comes before its last layer)
  if (round.ring) {
    const after = [...cuts.values()].filter((c) => !skipped(c.key) && c.tool && !c.before && (c.late || c.kind === 'bevel' || c.kind === 'broken')), c = cuts.get('outline');
    if (after.length && !c.error) {
      const [way, last] = splitAt(c.at[0].path, clear), start = last.find((m) => m.x !== undefined), { notes, at, tell, ...same } = c, a = cut('round', () => ({ ...same, key: 'round', kind: 'trim', title: `RING ROUND IT ${c.title.replace(/^CUT IT FREE /, '')}`, choices: [c.tool], tell }));
      a.at.push({ ...at[0], path: way, z: round.ring.low });
      Object.assign(c.at[0], { path: last, x: start.x, y: start.y });
      Object.assign(c, { freesIt: true, tell: 'Last of all it is cut free: the last layer of the ring round it' });
      a.notes.add(`all but its last layer: ${after.map((q) => q.title.toLowerCase()).join(', ')} needs the space beside the part, and the part is held by metal till then`);
      if (skipped('round')) c.error = 'The ring round it is left out: leave this one out too';
    }
  }
  const ORDER = { face: -1, pocket: 0, rest: 0.5, walls: 1, fillet: 1.5, spot: 2, drill: 3, bore: 4, plunge: 4, trough: 4.6, vee: 4.7, sink: 5, chamfer: 5, engrave: 5.1, hollow: 5.12, carve: 5.14, ream: 5.2, under: 5.25, bulk: 5.3, rounding: 5.5, surface: 5.6, tap: 6, thread: 6, npt: 6, outline: 7, trim: 7.5, edge: 8, bevel: 9, broken: 12 };
  // A chamfer beside a slope or a hollow comes after it: until that is cut the metal there stands upright, and the pointed cutter would go into it with its shank, where nothing cuts, or come down in it
  const curved1 = [...cuts.values()].filter((c) => ['hollow', 'bulk', 'surface'].includes(c.kind) && c.tool && !skipped(c.key));
  const beside1 = new Map([...cuts.values()].filter((c) => ['chamfer', 'bevel'].includes(c.kind) && c.tool && !c.before).map((c) => [c, curved1.filter((q) => goBeside(c, q))]));
  const turn = (c) => ((beside1.get(c) || []).length ? Math.max(ORDER[c.kind], ...beside1.get(c).map(turn)) + 0.05 : c.freesIt ? 20 : c.before ? 6.5 : c.wide ? (c.early ? 7.2 : 7.8) : ORDER[c.kind]) + (c.late ? 5 : c.first ? -5 : 0) + (['trough', 'vee'].includes(c.kind) ? 0.2 * c.nest : 0);        // (a V groove in the bottom of another one comes after it)
  const list = [...cuts.values()].sort((a, b) => turn(a) - turn(b) || (inPocket(a) ? a.nest - b.nest || ((a.tool || {}).tool || 0) - ((b.tool || {}).tool || 0) : a.kind === 'engrave' ? ((a.tool || {}).tool || 0) - ((b.tool || {}).tool || 0) : a.kind === 'drill' ? a.d - b.d : a.kind === 'bore' || a.kind === 'plunge' || a.kind === 'ream' ? b.d - a.d : 0));
  // pockets in an order with few tool changes: a tool does all it can, the outer pocket before the one in it
  const wait = list.filter(inPocket), order = [];
  const ready = (c) => !wait.some((q) => q !== c && ((q.of === c.of && (ORDER[q.kind] < ORDER[c.kind] || (q.kind === c.kind && q.step < c.step))) || (q.kind === c.kind && q.of === c.of.parent)));
  // (and first what the tool can do that is still in the spindle)
  for (let now = (opts.last && (wait.find((c) => c.tool && c.tool.tool === opts.last) || {}).tool) || null; wait.length;) {
    const can = wait.filter(ready);
    const c = can.find((q) => q.tool && q.tool === now) || can.sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || (b.tool ? b.tool.diameter : 0) - (a.tool ? a.tool.diameter : 0))[0];
    now = c.skip ? now : c.tool;
    order.push(...wait.splice(wait.indexOf(c), 1));
  }
  list.splice(list.findIndex(inPocket), order.length, ...order);
  if (tooShort(list)) return planHoles(found, tools, { ...opts, bars });
  let from = [0, 0];
  for (const c of list) speed(c, c.use, c.edge ? c.edge : byPath(c) || c.kind === 'face' || c.kind === 'bulk' || c.kind === 'surface' || c.kind === 'bore' || c.kind === 'thread' || c.kind === 'npt' ? (c.tool ? c.tool.diameter : 1) : c.d || 1);
  for (const c of list) {
    c.notes = [...c.notes];
    // the gear is changed by hand with the spindle at rest, so at a tool change: one tool stays in one gear
    const gear = spindle.low && c.tool && list.find((q) => q !== c && q.tool === c.tool && q.rpm && q.rpm <= spindle.low);
    if (gear && c.rpm > spindle.low) { c.feed = nice(c.feed * gear.rpm / c.rpm); c.rpm = gear.rpm; }
    if (c.tool && (c.kind === 'bore' || c.kind === 'plunge')) {
      // (where a drill went before there is little in its way down)
      const down = c.pilot ? c.feed * 0.4 : downFeed(c, mat, spindle), slower = down < c.feed * 0.4 - 1e-9;
      if (c.kind === 'plunge' && c.use === 'mill') c.feed = typed(c).feed || (slower ? niceDown : nice)(down);
      c.plunge = c.kind === 'bore' && slower ? niceDown(down) : nice(c.feed * 0.4);
      c.cycle = circleCycle(mat, c.tool.diameter);
      c.pitch = windsBy(mat, c.tool.diameter, c.d);
      c.step = boreStep(c.tool.diameter, c.d, c.deep, mat);
      c.high = 0.6 * mat.deep * c.tool.diameter ** 2 / 0.008;          // (the last way round takes 0.008 off the wall: no higher at once than is as much as a slot)
    }
    if (c.tool && c.rect) { c.down = Math.min(c.feed * 0.4, downFeed(c, mat, spindle)); c.cycle = Math.min(c.layer, pocketCycle(mat, c.tool.diameter)); }
    if (c.tool && c.kind === 'drill') { c.peck = c.tool.diameter; if (!plain(c)) { const far = Math.max(...c.at.map((p) => p.top - p.z)); c.peck = 4 * far; c.notes.push(`goes down in one stroke${far > 3 * c.d ? `, ${size(far)} deep: over 3 times its diameter its chips may jam` : ''}`); } }
    if (c.kind === 'bore' && c.pilot) c.open = opening(mat, c.tool, c.d, c.pilot);
    if (opts.tight && c.kind === 'bore' && c.tool && c.use === 'mill' && !c.error && c.tool.diameter <= c.d - 0.015 && !c.at.some((p) => p.path)) c.toSize = boreHook(c, (d) => ({ pitch: windsBy(mat, c.tool.diameter, d), ...(c.pilot ? { open: opening(mat, c.tool, d, c.pilot) } : {}) }), { clear, against });
    if (c.kind === 'plunge' && c.pilot && c.deep > 1.5 * c.d) c.peck = 0.5 * c.tool.diameter;
    // (and into full metal: out for the chips every time)
    else if (c.kind === 'plunge' && c.use === 'mill' && c.deep > 1.1 * c.d) c.peck = 0.5 * c.tool.diameter;
    // (a thread or a fit that is asked for can't be left out, but where the shop can't make it and the rest is wanted all the same)
    c.skip = skipped(c.key) && (!c.must || (!!opts.partial && !!c.error));
    if (!['bulk', 'surface', 'rounding'].includes(c.kind)) c.at = shortest(c.at, from);        // (each place of these counts on the ones before it)
    if (c.at.length && !c.skip) from = [c.at[c.at.length - 1].x, c.at[c.at.length - 1].y];
    if (c.error && !c.skip) errors.push(`${c.title}: ${c.error}`);
  }
  // (looked for all the way round: ribs or a boss may stand in some of it)
  const roundIt = [...Array(24).keys()].map((n) => [Math.cos(n * Math.PI / 12), Math.sin(n * Math.PI / 12)]);
  const odd = found.odd.filter((h) => !cleared.some((q) => Math.abs(q.p.z - h.levels[0].bottom) < 1e-3 && roundIt.some(([a, b]) => q.p.cells[q.p.cellAt(h.x + a * h.levels[0].r * 0.97, h.y + b * h.levels[0].r * 0.97)])));
  if (odd.length) warnings.push(`Not plain holes, so left to you: ${odd.map((h) => `${size(h.levels[0].r * 2)} at ${where(h)}`).join(', ')}`);
  if (off > 0.002 && !facing && !partly('face')) warnings.push(`The stock stands ${size(off)} over the part and FACE is skipped: all cuts start from the stock's top`);
  if (jobs.some((j) => j.drilled)) warnings.push('The hole of a thread is drilled in an earlier setup, from its other end');
  if (found.elsewhere.length) warnings.push(`${found.elsewhere.length} hole${found.elsewhere.length > 1 ? 's are' : ' is'} made in an earlier setup`);
  return { cuts: list, errors, warnings, handTaps, clear, top, against, margin: round.margin || 0, tabbed: round.tabbed, low: round.low, rests, feet, lowered: lowered.length > 0, ...(round.ring ? { ring: round.ring } : {}), done, floor: Math.min(...list.flatMap((c) => (c.skip ? [] : c.at.map((p) => p.z))), Infinity) };

  /** what is round the part: fills in round */
  function outline() {
    const p = opts.outline, s = opts.stock;
    if (!p) { round.state = 'earlier'; return; }
    const b = p.box;
    const over = Math.max(b.x0 - s.min[0], b.y0 - s.min[1], s.max[0] - b.x1, s.max[1] - b.y1);
    round.over = over;
    round.big = over > 1.5 * 0.5;
    if (over < 0.002 && p.bare < 1e-3) return;                        // the stock has the part's shape
    if (opts.left === 0) { round.state = 'earlier'; warnings.push('The outside is cut in an earlier setup'); return; }
    round.state = 'uncut';
    // down to just over the vise, or a little out of the bottom; from the second side only what the first left
    const [w, h] = [b.x1 - b.x0, b.y1 - b.y0];
    let z = Math.max(opts.bottom - 0.02, opts.jaws ? opts.jaws.top + 0.03 : -Infinity);
    if (opts.left != null) z = Math.max(z, opts.top - opts.left - 0.02);
    const deep = top - z, through = z < opts.bottom, notes = [];
    if (deep < 0.01) { warnings.push('The vise holds the part by all of its height: the outside can\'t be cut'); return; }
    if (!through && opts.left == null) notes.push(`the bottom ${size(z - opts.bottom)} stays, for the vise: ${opts.turned ? 'the other side cuts it' : 'cut it from the other side, in a second setup()'}`);
    if (opts.left != null && opts.top - opts.left - 0.02 < z - 1e-6) notes.push(`${size(z - (opts.top - opts.left))} in the middle stays uncut: both sides are gripped too high`);

    const long = (t) => (t.diameter * 4 < deep ? 3 : 0);
    // for sharp inside corners a small one, but no smaller than fits the part's size
    const sharp = Math.min(0.25, Math.max(0.0625, 0.12 * Math.min(w, h)));
    const wavy = (t) => t.use === 'rougher', off5 = (t) => Math.abs(t.diameter - (opts.plate ? opts.plate.cutter : 0.5));
    const canTab = through && s.min[2] > opts.bottom - 0.05;
    // A frame may only stay round the part where something holds the two together until somebody saws it out: tabs, or the clamps on the frame. Where the same program cuts the rest from the other side, that side would
    // take away the last that holds it, with the part loose in a frame that the vise holds: there all of what is round the part is cut away, from both sides
    const framable = canTab || !(opts.both || opts.left != null) || (opts.guard || []).some((g) => / clamp /.test(g.name)), frames = (D) => framable && over > 1.5 * D;
    // (whoever asks whether it would be the same with no side after this one: planned_once.js)
    if (opts.saw && opts.both && !framable && opts.left == null && table.some((t) => over > 1.5 * t.diameter)) opts.saw.after = true;
    // Cut right through out of a bigger block, the part hangs in the rim by tabs. A cutter that leaves no rim leaves nothing to hold it: so none of those as long as a stout one here leaves one
    const rims = (t) => over > 1.5 * t.diameter, own = over1.edge && table.find((t) => t.tool === over1.edge.tool), framed = !(own && !rims({ diameter: own.diameter / 1.4 })) && through && !opts.plate && opts.tabs !== false && !(opts.guard || []).length && s.min[2] > opts.bottom - 0.05 && table.some((t) => t.use === 'mill' && t.diameter > 0.374 && rims(t) && staysOver(t, deep));
    const asked = (t) => !!over1.outline && over1.outline.tool === t.tool;
    const clearT = choose('outline', 'mill', (t) => staysOver(t, deep) && (!framed || rims(t) || asked(t)), (t) => (inserted(t) || wavy(t) ? 1e3 : 0) + off5(t) + long(t), (t) => wavy(t) || (clears(t) && !opts.plate && !partly('outline')), (t, b) => t.use === b.use && long(t) <= long(b) && off5(t) <= Math.max(opts.plate ? 1e-4 : 0.26, off5(b)));
    // out of a big block a slot is cut round the part first: a wider cutter would go down in what stands beside it
    const tooWide = (t, by = clearT.tool) => !!by && frames(by.diameter) && t > 1.4 * by.diameter + 1e-6;
    const way1 = Math.min(p.narrow, bayOf(p)), gap = (t) => (t.diameter <= way1 - Math.min(0.01, 0.1 * t.diameter) ? 0 : t.diameter <= way1 + 5e-4 ? 5 : 10);
    const edgeT = choose('edge', 'mill', (t) => staysOver(t, deep), (t) => (p.corner === 0 ? Math.abs(t.diameter - sharp) : t.diameter <= 2 * p.corner + 1e-3 ? Math.abs(t.diameter - (clearT.tool ? clearT.tool.diameter : 0.5)) : 20 + t.diameter)
      + gap(t) + long(t) + (tooWide(t.diameter) ? 40 : 0), undefined, (t, b) => sharper(t, b, p.corner) && gap(t) <= gap(b) && long(t) <= long(b) && tooWide(t.diameter) <= tooWide(b.diameter), (t) => alongIt(t, 2 * (w + h), deep));
    const name = `OUTLINE ${outlineSize(b, opts.across).map(size).join(' × ')}`;
    if (opts.free && opts.left == null && through && s.min[2] > opts.bottom - 0.05 && !partly('outline') && ring()) return;
    const c = cut('outline', () => ({ kind: 'outline', use: 'mill', title: name, ...clearT }));
    c.at.push({ x: s.min[0], y: s.min[1], from: top, z });
    for (const t of notes) c.notes.add(t);
    if (skipped(c.key)) return;
    if (!c.tool) { c.error = 'No end mill in the tool table'; return; }
    const v = cut('edge', () => ({ kind: 'edge', use: 'mill', title: `FINISH THE ${name}`, ...edgeT }));
    v.at.push({ ...c.at[0] });
    v.shape = { corner: p.corner, soft: false };
    if (!v.tool && c.tool.use !== 'mill') v.error = `No end mill in the tool table cuts it to size: ${inserted(c.tool) ? 'a cutter with inserts' : 'a roughing end mill'} only clears it`;

    const stock = { x0: s.min[0], y0: s.min[1], x1: s.max[0], y1: s.max[1] }, tabTop = opts.bottom + 0.06, long1 = 2 * (w + h), known = new Map();
    // out of a big block the part would come loose in the last pass
    const q = { ...p, z };
    // a bore that a slit opens is a part of what is round the part, seen from above: where this program has bored it, there is nothing left to do in it. In it (made): the whole cutter is
    const bored = [...cuts.values()].filter((c) => ['bore', 'ream'].includes(c.kind) && c.tool && !c.error && !skipped(c.key)).flatMap((c) => c.at.filter((e) => e.z <= z + 1e-3 && p.walls.some((w) => w.r && Math.abs(w.r - c.d / 2) < 3e-4 && Math.hypot(w.cx - e.x, w.cy - e.y) < 1e-3)).map((e) => ({ x: e.x, y: e.y, r: c.d / 2 })));
    const made = bored.length ? (x, y, R) => bored.some((e) => Math.hypot(x - e.x, y - e.y) + R <= e.r + 1e-4) : null;
    // how it goes with a cutter: a slot round the part when the block is much bigger, tabs in that
    const by = (t) => {
      if (known.has(t)) return known.get(t);
      const D = t.diameter, fin = wavy(t) ? WAVY.fin : Math.min(0.01, D * 0.05), layer = wavy(t) ? WAVY.deep * mat.deep * D : layerOf(t), frame = frames(D), tabs = canTab && frame && opts.tabs !== false ? (opts.plate ? opts.plate.tabs(p, D, fin) : tabsOf(p, 0.25, tabPair(b, 0.25, D / 2))) : null, side = inserted(t) ? layer : Math.min(1, 2 * mat.deep) * D, foot = roundOf(t);           // (a roughing end mill goes deeper at a time)
      const o = { fin, from: top, gap: GAP, clear, ramp: mat.ramp, stock, frame, tabs, tabTop, against, ...(made ? { made } : {}) };
      known.set(t, { D, fin, left: fin + foot, foot, layer, frame, tabs, o, usual: { ...o, ...entersOf(t), tool: D, step: stepOf(t), deep: side, lane: layer }, area: Math.max(frame ? slotOf(t, shared(deep, layer)) : 0, stepOf(t) * shared(deep, side)) });
      return known.get(t);
    };
    const make = (cutter, key, run, first = cutter) => {
      const k = JSON.stringify([key, cutter.diameter, passFor(cutter, 1.5 * cutter.diameter), z, top, clear, stuff, stock, ...(wavy(cutter) || wavy(first) ? [wavy(cutter), wavy(first)] : []), by(first).tabs, by(first).frame, opts.guard, partly('outline'), ...(made ? [bored] : []), ...(inserted(first) ? [limitsOf(first), layerOf(first)] : [])]);
      return kept([p], k, () => {
        try {
          const got = checked(q, run, cutter.diameter, top), { path } = got;
          if (!partly('outline')) follow(path, (m) => { const g = m.z < clear - 1e-6 && inWay(m.x, m.y, cutter.diameter / 2); if (g) throw new Error(inTheWay(g)); });
          return got;
        } catch (e) { return { error: e.message }; }
      });
    };
    const set = (cutOf, r) => {
      if (r.error) { cutOf.error ||= `The outline can't be cut: ${r.error}`; return; }
      const first = r.path.find((m) => m.x !== undefined);
      if (!first) { cuts.delete(cutOf.key); return; }                 // nothing there for it
      Object.assign(cutOf.at[0], { path: r.path, x: first.x, y: first.y });
    };
    /** How high metal can still stand beside the part when it is finished: the floor that was cleared all over its box, as round a hub, else the block's top. The cutter before this one has been everywhere
     *  outside of that box, and in it only what is beside the part counts: between the teeth of a wheel. (Only in the plain case: nothing in the way, no slot in a big block, not in halves) */
    const roof = () => {
      if (round.roof !== undefined) return round.roof;
      round.roof = top;
      if (over > 0.5 || opts.half || opts.plate || (opts.guard || []).length || !cleared.length || opts.left != null || partly('outline')) return top;
      const step = Math.max(0.02, Math.min(w, h) / 200);
      // (cleared by the pocket's first cutter, whose middle can come there; or near a wall that is nowhere hollow, as a hub's, by the cutter that went all along it)
      const along = (q, x, y) => { if (q.p.corner !== Infinity || !clearedUnder(q.p, 0, x, y, q.fin)) return false; return distance(q.p.walls, x, y) < 1.9 * Math.min(q.r, q.rough); };
      const gone = (x, y) => Math.min(top, ...cleared.filter((q) => clearedUnder(q.p, Math.min(q.r, q.rough), x, y, 0) || along(q, x, y)).map((q) => q.p.z));
      let most = z;
      for (let y = b.y0 + step / 2; y < b.y1 && most < top - 1e-6; y += step) for (let x = b.x0 + step / 2; x < b.x1; x += step) if (p.outside(x, y) && !p.solid(x, y)) { const v = gone(x, y); if (v > most) { most = v; if (most >= top - 1e-6) break; } }
      if (most < top - 0.05) round.roof = Math.min(top, most + 0.01);
      return round.roof;
    };
    // the finishing cut after it: with what is left in the corners, and what it takes at once
    // (where a thin cutter's middle has to go still, when a thick one has been round it: tangent to the same wall it lies all inside of that one)
    const ways = new Map(), lefts = new Map(), leftOver = (t, wide, first) => {
      const k = `${t.diameter} ${wide.diameter} ${by(first).left}`, more = wide.diameter / 2 - t.diameter / 2 + 1e-4;
      if (!lefts.has(k)) {
        // (its last cut is a little longer than the pieces it was meant for, and goes further into a narrow place by that: all of its way counts)
        const way = goesAlong(wide, first), { path } = finish(wide, first, wide, null, way).make(), reach = path ? [...way.reach, ...wentLow(path)] : way.reach, R = wide.diameter / 2, drawn = !!(q.traced && q.traced.yes), gap = drawn ? q.near : (x, y) => distance(p.walls, x, y), hair = drawn ? 2 * DRAWN + 5e-5 : 1e-4, d = 2e-5;
        // How much stands on the wall itself beside this place. (Ways that are found place by place are drawn a hair beside where they should be, each in its own way: held against each other alone, there seemed
        // to be something left at every bend, and a thin cutter went round all the teeth of a gear for that, over what was to size. In a corner there is no one wall beside it: that is never none)
        const stands = (x, y) => { const g = gap(x, y), u = (gap(x + d, y) - gap(x - d, y)) / (2 * d), w1 = (gap(x, y + d) - gap(x, y - d)) / (2 * d), l = Math.hypot(u, w1); return l > 0.9 ? distance(reach, x - u / l * g, y - w1 / l * g) - R : Infinity; };
        lefts.set(k, Object.assign((x, y) => distance(p.walls, x, y) < R + 1e-4 && distance(reach, x, y, more + 1e-3) > more && stands(x, y) > hair, { only: { R, reach } }));
      }
      return lefts.get(k);
    };
    const inCorners = (t) => mat.step * t * shared(deep, mat.deep * t);
    // (only where there is any of the block: along the sides of one that is no bigger than the part a cutter of the bigger one's kind never went, and there is nothing)
    /** ... and in what a thick cutter leaves to a thin one: a pocket may have cut a slit there already, as far down as that goes. (Only by a cutter that leaves no more in its corners than the thin one) */
    const narrowRoof = (tool, wide, first) => {
      const R = tool.diameter / 2, mine = cleared.filter((e) => Math.min(e.r, e.rough) <= 1.02 * R && e.p.z > z), over2 = leftOver(tool, wide, first);
      if (!mine.length || opts.half || opts.plate || (opts.guard || []).length || opts.left != null) return top;
      if (over2.roof !== undefined) return over2.roof;
      const { R: W, reach } = over2.only, thick = reach.map(withBox), rim = Math.max(0.8 * R, R - 2.5 * Math.max(...mine.map((e) => e.p.cell)));           // (what lies right at a wall is no place in a pocket as its map has it)
      const disc = [0, 0.5 * R, rim].flatMap((r) => Array.from({ length: r ? 24 : 1 }, (_v, i) => [r * Math.cos(i * Math.PI / 12), r * Math.sin(i * Math.PI / 12)]));
      let most = z;
      try {
        for (const e of rings(q, fence(q, R, R), R).flat()) for (let i = 0, n = Math.ceil(lengthOf(e) / (R / 3)); i <= n && most < top - 1e-6; i++) {
          const [x, y] = along(e, i / n);
          if (!over2(x, y)) continue;
          for (const [a, b] of disc) {
            const [u, w] = [x + a, y + b];
            if (outOf(stock, u, w) > 0 || (made && made(u, w, 0)) || distance(thick, u, w, W + 1) <= W + 2e-4) continue;
            most = Math.max(most, Math.min(top, ...mine.filter((c) => clearedUnder(c.p, 0, u, w, 0)).map((c) => c.p.z)));
          }
        }
      } catch { most = top; }
      return over2.roof = most < top - 0.05 ? Math.min(top, most + 0.01) : top;
    };
    // Where a cutter that has cleared the outline may go round it for the last cut: {reach: the pieces of that way, all: is that all of it}, or null: nowhere. Not in a bore, a slit or between two
    // teeth where there is room for it but not for what stays on the walls as well: there all of the metal stands
    const goesAlong = (w, first) => {
      const fin = by(first).left, k = `${w.diameter} ${fin}`, been = (left) => leftBy(q, { tool: w.diameter / 2, fin: 0, left, rough: w.diameter, cleared: w.diameter }).reach.flat().map(withBox);
      if (!ways.has(k)) try {
        const before = been(fin), ok = (x, y) => distance(before, x, y, 3 * fin) < 1.6 * fin || (!!made && made(x, y, w.diameter / 2)), reach = [];
        let all = true;
        for (const e of been(0)) {
          const n = Math.max(1, Math.ceil(lengthOf(e) / Math.min(0.02, 0.2 * w.diameter)));
          let from = -1;
          for (let i = 0; i <= n; i++) {
            const good = i < n && [0, 0.5, 1].every((t) => ok(...along(e, (i + t) / n)));
            if (good && from < 0) from = i;
            if (i < n && !good) all = false;
            if (!good && from >= 0) { reach.push(withBox(from === 0 && i === n ? e : pieceOf(e, from / n, i / n))); from = -1; }
          }
        }
        ways.set(k, reach.length ? { reach, all } : null);
      } catch { ways.set(k, null); }
      return ways.get(k);
    };
    const inBlock = (first, t) => { const { left: fin, frame } = by(first), near = frame ? { x0: b.x0 - fin, y0: b.y0 - fin, x1: b.x1 + fin, y1: b.y1 + fin } : stock; return (x, y) => outOf(near, x, y) < t / 2 - 1e-3 && !(made && made(x, y, t / 2)); };
    const trim = (t, big, first) => make(t, `trim ${big.diameter} ${first.diameter} ${by(first).frame ? top : roof()}`, () => wallPath(q, { ...by(first).o, from: by(first).frame ? top : roof(), touches: inBlock(first, t.diameter), rest: true, left: by(first).left, tool: t.diameter, rough: widthOf(big, t), step: mat.step * t.diameter, deep: mat.deep * t.diameter }), first);
    // tool: which one, wide: the thicker one that has made the outline to size before it, wherever that one gets to: only what it left is this one's; way: goesAlong()'s of that thicker one itself
    const finish = (r, first = r, tool = v.tool, wide = null, way = null) => {
      const from = Math.min(by(first).frame ? top : roof(), wide ? narrowRoof(tool, wide, first) : top), deep = from - z;
      const t = tool.diameter, D = widthOf(r, tool), { left: fin, frame, o, foot } = by(first), near = frame ? { x0: b.x0 - fin, y0: b.y0 - fin, x1: b.x1 + fin, y1: b.y1 + fin } : stock;
      // a slot in from the side just as wide as the cutter is not cleared before: in thin layers
      const on = way && !way.all ? way : null, spare = !way && t <= p.narrow + 5e-4 ? (p.narrow - t) / 2 - 2e-4 : 1, own = spare < 5e-4 ? 0 : Math.min(foot && fin > 0.15 * t ? fin - foot : fin, spare), pass = passFor(tool, own ? 1.5 * t : mat.deep * t);
      const off = wide ? clearBy(t, (stock.x1 - stock.x0) * (stock.y1 - stock.y0)) : 1;
      const w = { ...o, aside: off < 0.02 ? off : 0, from, fin: own || fin, left: fin, tool: own ? t : Math.min(t, p.narrow) - 2e-4, rough: D, step: mat.step * t, deep: mat.deep * t, pass, near: (x, y) => outOf(near, x, y) < t / 2 - 1e-3 && !(made && made(x, y, t / 2)), touches: (x, y) => outOf(near, x, y) < t / 2 - 1e-3 && !(made && made(x, y, t / 2)) && (!wide || leftOver(tool, wide, first)(x, y)) && (!on || distance(on.reach, x, y, 0.01) < 5e-4), arcs: !!wide || !!made || !!on, only: wide ? leftOver(tool, wide, first).only : null, within: frame ? (x, y) => outOf(b, x, y) + t / 2 < fin + 1.4 * first.diameter - 2 * foot : null };
      return { pass, once: own ? atOnce(tool, deep, pass) : 0, o: w, area: Math.max(D > t + 1e-6 ? inCorners(t) : 0, (foot ? own || fin : fin) * shared(deep, pass)), make: () => make(tool, `edge ${D} ${first.diameter} ${from}${wide ? ` ${wide.diameter}` : ''}${on ? ' most' : ''}`, (more) => wallPath(q, { ...w, tool: w.tool + more }), first) };
    };
    const inLeft = (t, big, first, cut) => ({ ...by(first).o, from: by(first).frame ? top : roof(), left: by(first).left, tool: t.diameter, ...(made ? { touches: inBlock(first, t.diameter) } : {}), rough: widthOf(big, t), bite: cut.bite, layer: cut.layer, quick: cut.quick,
      usual: (near) => { const on = inBlock(first, t.diameter); return wallPath(q, { ...by(first).o, from: by(first).frame ? top : roof(), touches: (x, y) => near(x, y) && on(x, y), rest: true, left: by(first).left, tool: t.diameter, rough: widthOf(big, t), step: mat.step * t.diameter, deep: mat.deep * t.diameter }); } });
    const trims = (t, big, first) => inRest(() => trim(t, big, first), feedFor(t, deep, inCorners(t.diameter)), t, deep, deep, !mayBe(p) ? null : (cut) => make(t, `light trim ${big.diameter} ${first.diameter} ${by(first).frame ? top : roof()} ${cut.bite} ${cut.layer} ${cut.quick}`, () => lightRest(q, inLeft(t, big, first, cut)) || noWay(), first));
    // (the same whether the walls are all its own afterwards or only where a thicker one can't get: worked out once)
    const restOnce = (t, big, first, cut, from) => kept([p], JSON.stringify(['left', t.diameter, widthOf(big, t), first.diameter, by(first).left, by(first).frame, by(first).tabs, cut.bite, cut.layer, cut.quick, from, z, top, clear, stuff, stock, bored]), () => lightRest(q, { ...inLeft(t, big, first, cut), from }));
    const sides = (big, first, wide = null) => {
      const t = v.tool, f = finish(big, first, t, wide), feed = feedFor(t, deep, f.area);
      if (!(widthOf(big, t) > t.diameter + 1e-6) || Math.abs(f.o.fin - f.o.left) > 1e-6 || f.o.tool !== t.diameter) return timed(f.make(), feed, SHARES);
      return inRest(f.make, feed, t, deep, deep, !mayBe(p) ? null : (cut) => make(t, `light edge ${big.diameter} ${first.diameter} ${cut.bite} ${cut.layer} ${cut.quick} ${f.o.from}${wide ? ` ${wide.diameter}` : ''}`, (more) => [...(restOnce(t, big, first, cut, f.o.from) || noWay()), ...wallPath(q, { ...f.o, rest: false, tool: f.o.tool + more })], first), { feed: feedFor(t, deep, f.o.fin * shared(deep, f.pass)) });
    };
    /** The last cut round it with one cutter, or with two where that is done clearly sooner: the thick one that has cleared it (or the one after that) makes all that it gets to, and the walls' own,
     *  thin enough for a slit or for the inside corners, only what is too narrow for that one. {...sides()'s, wide: null or {tool, r, f}} */
    const wideKey = 'edge wide', ended = (big, first) => {
      const all = sides(big, first), mine = over1[wideKey] || {}, told = mine.tool && !mine.skip && table.find((t) => t.tool === mine.tool);
      let best = { ...all, wide: null };
      if (!all.path || partly('outline') || (mine.skip && !told)) return best;
      for (const w of told ? [told] : [...new Set([first, big])]) {
        if (w.use !== 'mill' || w.diameter < 1.25 * v.tool.diameter || w.diameter > first.diameter + 1e-6 || roundOf(first)) continue;
        const way = goesAlong(w, first);
        if (!way) continue;
        const f = finish(w === big ? big : first, first, w, null, way), a = timed(f.make(), feedFor(w, deep, f.area), SHARES);
        if (!a.path) continue;
        const b = sides(big, first, w), minutes = a.minutes + b.minutes + (w === first || w === big ? 0 : change(w, null));
        if (b.path && (told || minutes < Math.min(best.minutes, all.minutes - 0.3, 0.95 * all.minutes))) best = { ...b, minutes, wide: { tool: w, r: a, f } };
      }
      return best;
    };
    const extra = between(c.key, c, c.choices.filter((t) => t.use === 'mill' && (t.diameter <= p.narrow - 2 * 0.01 - 4e-4 || t.diameter > p.narrow + 5e-4)));
    const mine = over1[c.key] && over1[c.key].tool, stout = c.choices.filter((t) => (t.use === 'mill' || (wavy(t) && (t.named || !without('rougher')))) && t.diameter > 0.24 && t.diameter < 0.76 && 4 * t.diameter >= deep && over > 1.5 * t.diameter === over > 1.5 * c.tool.diameter && (skipped(v.key) || !v.tool || !tooWide(v.tool.diameter, t))), big = over > 0.75;
    // cutters with inserts: not where tabs stay, whose slopes are too steep for them
    const wound = mine || opts.plate || partly('outline') || skipped(v.key) || !v.tool ? [] : c.choices.filter((t) => inserted(t) && (t.named || !without('insert')) && t.diameter > v.tool.diameter - 1e-6 && 4 * t.diameter >= deep && (!canTab || over > 1.5 * t.diameter === over > 1.5 * c.tool.diameter) && !(by(t).tabs || []).length && !tooWide(v.tool.diameter, t));
    p.spaces ||= new Map();
    const area = `${big} ${JSON.stringify(bored)}`;
    if (!p.spaces.has(area)) { const at = big ? b : stock; p.spaces.set(area, spaceOf(at, (x, y) => p.outside(x, y) && !p.solid(x, y), (x, y) => x > at.x0 && x < at.x1 && y > at.y0 && y < at.y1 && !(made && made(x, y, 0)), 0.4)); }
    const pool = wound.length ? [...stout, ...wound] : stout, named = wanted(pool), find = (tools) => bestWay({ ...rough, space: p.spaces.get(area), down: deep, open: true, many: p.walls.length > 150 || p.shadow ? 1 : 2, last: skipped(v.key) ? null : v.tool,
      tools: [...(mine || opts.plate || !stout.length ? [c.tool] : [...sizesFor(tools.filter((t) => !inserted(t) && !wavy(t)), c, [c.tool, v.tool]), ...sizesFor(tools.filter(wavy), c)]), ...sizesFor(tools.filter(inserted), c)], sure: c.tool, layer: (t) => by(t).layer, wide: stepOf, apart: (t) => inserted(t) || wavy(t), change: (t) => change(t, c), lane: big ? (t) => ({ long: 2 * long1, area: 1.4 * t.diameter * long1 }) : null,
      feed: (t) => feedFor(t, deep, by(t).area), rings: (t) => timed(make(t, 'outline', () => looked(t, outlinePath(q, by(t).usual), top, stock)), feedFor(t, deep, by(t).area), SHARES), light: mayBe(p) && !partly('outline') ? (t) => (inserted(t) ? null : lightOf(t, top - (by(t).tabs ? tabTop : z), deep)) : null,
      lightly: (t, cut) => timed(make(t, `light ${cut.bite} ${cut.layer} ${cut.quick}`, () => lightOutline(q, { ...by(t).usual, bite: cut.bite, layer: cut.layer, quick: cut.quick }) || noWay()), cut.feed, cut.shares),
      ...extra, rest: trims, both: true, after: (t, first) => ended(t, first).minutes });
    let way = find(named);
    if (!way.tool && named !== pool) way = find(pool);
    if (way.tool) { c.tool = way.tool; if (way.cut) lightCuts(c, way.cut); }
    const { D, left: fin, foot, layer, frame, tabs, area: takes } = by(c.tool);
    if (wavy(c.tool)) c.notes.add(`a roughing end mill: it leaves ${size(fin)} for the last cut`);
    Object.assign(round, { tabbed: canTab && frame, big: frame, D: D - 2 * foot / 1.4, fin, z });
    round.low = Math.max(z + 0.002, opts.jaws ? opts.jaws.top + 0.02 : -Infinity, tabs ? tabTop + 0.01 : -Infinity);
    if (tabs && tabs.length) c.notes.add(`${tabs.length} tabs ${size(2 * tabs[0].half)} wide and ${size(0.06)} high hold it in the stock: saw them through`);
    else if (canTab) {
      c.notes.add('nothing holds the part when this is cut: clamp it from above, or stick it down');
      // (a block of the part's own size, trimmed at its corners, is held some way by itself)
      if (!skipped(c.key) && !opts.plate && !(opts.guard || []).length && over > 0.01) warnings.push(`Nothing holds the part at the end: all the metal round it is cut away. Stick it down flat${frame ? '' : `, or take a block of ${[w, h].map((v) => (opts.mm ? Math.ceil((v + 1.7) * 25.4) : +(Math.ceil((v + 1.7) * 8 - 1e-6) / 8).toFixed(3))).join(' × ')} ${opts.mm ? 'mm' : 'in'} or more: then tabs hold it in the rim`}`);
    }
    Object.assign(c, { fin, area: takes, step: c.light ? c.light.bite : stepOf(c.tool), layer: c.light ? c.light.layer : layer, rect: p.rect && !tabs && !(opts.guard || []).length && (frame || farthest(p, stock) <= D + fin) ? p.rect : null });
    const last = cornersBy(c, 'trim', `CORNERS OF THE ${name}`, way, extra.may, (t) => inCorners(t.diameter));
    tellInsert(c, skipped(v.key) ? null : v.tool);
    set(c, way);
    if (!skipped(v.key) && v.tool) {
      const r = lastCut(v, edgeT.choices.filter((q) => !tooWide(q.diameter, c.tool)), last, () => ended(last, c.tool)), t = v.tool.diameter, f = finish(last, c.tool, v.tool, r.wide && r.wide.tool);
      const none = !!r.wide && !!r.path && !r.path.some((m) => m.x !== undefined), e = r.wide || skipped(wideKey) ? cut(wideKey, () => ({ kind: 'edge', use: 'mill', title: v.title, wide: true, tool: r.wide ? r.wide.tool : c.tool, choices: c.choices.filter((q) => q.use === 'mill' && q.diameter >= 1.25 * t && q.diameter <= D + 1e-6) })) : null;
      if (e) e.at.push({ ...c.at[0], path: undefined });
      if (r.wide) {
        const { tool, r: way1, f: g } = r.wide;
        Object.assign(e, { layer: g.pass, rect: null, area: g.area, early: tool === c.tool });
        if (!none) e.notes.add(`all but what is too narrow for it: T${v.tool.tool} cuts that`);
        set(e, way1);
        v.title += ONLY;
        v.notes.add('only where the bigger one can\'t get');
      }
      Object.assign(v, { layer: f.pass, rect: c.rect && t >= D - 1e-6 ? p.rect : null, area: f.area });
      if (tooWide(t, c.tool)) v.error = `T${v.tool.tool} is wider than the slot that the ${size(D)} cutter makes round the part: take one of ${size(1.4 * D)} or less`;
      set(v, r);
      if (r.cut) lightCuts(v, r.cut);
      const atOnce1 = (v, f, light) => {
        if (!f.once || v.error || !mayBe(p) || partly('outline')) return;
        const tool = v.tool;
        finer(v, () => make(tool, `edge at once ${JSON.stringify([c.tool.diameter, f.o.rough, f.o.from, f.o.tool, f.o.fin, f.o.left, f.o.arcs, light ? [light.bite, light.layer, light.quick] : 0, f.o.only ? f.o.only.R : 0])}`, (more) => [...(light ? lightRest(q, { ...inLeft(tool, last, c.tool, light), from: f.o.from }) || noWay() : []), ...wallPath(q, { ...f.o, ...(light ? { rest: false } : {}), tool: f.o.tool + more, pass: f.once })], c.tool), { layer: f.once, most: plunges(v.at[0].path) });
      };
      atOnce1(v, f, r.cut);
      if (r.wide) atOnce1(e, r.wide.f, null);
      const sized = (v, f, light, t) => (s, was, pass, again = 0) => {
        const w = { ...f.o, tool: f.o.tool + 2 * s }, run = was === null ? () => [...(light ? lightRest(q, { ...inLeft(v.tool, last, c.tool, light), from: f.o.from }) || noWay() : []), ...wallPath(q, { ...w, ...(light ? { rest: false } : {}), fin: Math.max(1e-3, w.fin - s) })]
          : () => wallPath(q, { ...w, rest: false, fin: was - s, left: was, rough: t, pass }), { path } = checked(q, () => run(), t + 2 * s, top), first = path.find((m) => m.x !== undefined);
        if (!partly('outline')) follow(path, (m) => { const g = m.z < clear - 1e-6 && inWay(m.x, m.y, t / 2); if (g) throw new Error(inTheWay(g)); });
        return [{ ...v.at[0], path: Array(1 + again).fill(path).flat(), x: first.x, y: first.y }];
      };
      // (a tight size is held by the one that makes the most of the outside. The thin one goes a little along those walls at the ends of its places: it comes after that then, and leaves as much: part_tight.js)
      if (opts.tight && r.path) if (r.wide) { e.toSize = sized(e, r.wide.f, null, r.wide.tool.diameter); e.ahead = v.key; } else v.toSize = sized(v, f, r.cut, t);
      if (opts.tight && r.wide && r.path && !none) v.again = (s) => sized(v, f, r.cut, t)(s, null);
      if (p.corner === 0) v.notes.add(`its sharp inside corners keep the cutter's radius, ${size(t / 2)}`);
      else if (t / 2 > p.corner + 1e-3) lacks(v, `its inside corners of radius ${size(p.corner)} need an end mill of ${size(2 * p.corner)} or less`, t / 2 - p.corner);
      if (deep > 4.5 * t) v.notes.add(`reaches ${size(deep)} down, over 4 times the tool's diameter`);
    }
    if (deep > 4.5 * D) c.notes.add(`reaches ${size(deep)} down, over 4 times the tool's diameter`);
    if (partly('outline')) {
      const e = cutShort([...cuts.values()].filter((q) => ['outline', 'trim', 'edge'].includes(q.kind) && q.tool && !q.error).sort((p1, p2) => ({ outline: 0, trim: 1, edge: 2 })[p1.kind] - ({ outline: 0, trim: 1, edge: 2 })[p2.kind]), { stock: s, from: top, clear, ramp: mat.ramp, guard: opts.half && opts.half.bridge ? bridges(opts.guard, b) : opts.guard });
      if (e) c.error ||= e;
    }
    if (!c.error && !v.error && !skipped(v.key)) round.state = 'cut';
    round.rest = !!v.tool && v.tool.diameter / 2 > p.corner + 1e-3;       // its cutter leaves its radius in the inside corners

    /** no vise holds it: only a ring round the part, last of all (part_free.js). One cutter makes all of it, as thin as the inside corners need. false: the block is too small for one */
    function ring() {
      const rim = rimIn(b, s.min, s.max), best = (fits) => choose('outline', 'mill', (t) => staysOver(t, deep) && fits(t), (t) => (p.corner === 0 ? Math.abs(t.diameter - sharp) : t.diameter <= 2 * p.corner + 1e-3 ? Math.abs(t.diameter - 0.5) : 20 + t.diameter) + gap(t) + long(t), undefined,
        (t, q) => sharper(t, q, p.corner) && gap(t) <= gap(q) && long(t) <= long(q), (t) => alongIt(t, 2 * (w + h), deep)), usual = best(() => true), list = best((t) => fitsIn(rim, t.diameter));
      if (!usual.tool) return false;
      const need = `${blockFor(b, usual.tool.diameter).map((v) => (opts.mm ? Math.ceil(v * 25.4) : +(Math.ceil(v * 8 - 1e-6) / 8).toFixed(3))).join(' × ')} ${opts.mm ? 'mm' : 'in'}`;
      if (!list.tool) { warnings.push(`The block is too small to hold the part by its rim: all the metal round it is cut away, and nothing holds it at the end. In a block of ${need} or more only a ring is cut, with clamps outside of it`); return false; }
      const c = cut('outline', () => ({ kind: 'outline', use: 'mill', title: `CUT IT FREE ${outlineSize(b, opts.across).map(size).join(' × ')}`, last: true, ...list })), t = c.tool, D = t.diameter, lane = layerOf(t);
      c.at.push({ x: s.min[0], y: s.min[1], from: top, z });
      round.free = true;
      if (skipped('outline')) return true;
      const said = { ...opts.free, held: undefined }, how = { tool: D, fin: Math.min(0.01, 0.05 * D), lane, pass: passFor(t, 1.5 * D), ramp: mat.ramp, from: top, gap: GAP, clear, against, bottom: opts.bottom, size };
      const r = kept([p], JSON.stringify(['ring', said, D, how.lane, how.pass, top, clear, stuff, opts.bottom, opts.guard]), () => { try { const plan = planRing(p, opts.free, how), { path } = checked({ ...p, z: plan.z }, (more) => (more ? planRing(p, opts.free, { ...how, tool: D + more }) : plan).path, D, top); return { ...plan, path }; } catch (e) { return { error: e.message }; } });
      Object.assign(round, { D, fin: 0, big: true, rest: D / 2 > p.corner + 1e-3 });
      if (r.error) { c.error = `The ring round it can't be cut: ${r.error}`; return true; }
      follow(r.path, (m) => { const g = m.z < clear - 1e-6 && inWay(m.x, m.y, D / 2); if (g) c.error ||= inTheWay(g); });
      /** what a block with room for the usual cutter saves, where only a much thinner one goes round in this one */
      function saves(r) {
        if (!(usual.tool.diameter > 1.4 * D) || r.error) return '';
        const by = (tool, path) => timed({ path }, feedFor(tool, deep, slotOf(tool, shared(deep, layerOf(tool)))), SHARES).minutes, u = usual.tool, d = u.diameter;
        try { const n = Math.round(by(t, r.path) - by(u, planRing(p, opts.free, { ...how, tool: d, fin: Math.min(0.01, 0.05 * d), lane: layerOf(u), pass: passFor(u, 1.5 * d) }).path)); return n > 2 ? `. That takes about ${n} minutes less: here only a ${size(D)} cutter goes round it` : ''; } catch { return ''; }
      }
      const start = r.path.find((m) => m.x !== undefined);
      Object.assign(c.at[0], { path: r.path, x: start.x, y: start.y, z: r.z });
      Object.assign(c, { area: slotOf(t, shared(deep, lane)), step: 0.2 * D, layer: lane, fin: 0, tell: r.tell });
      for (const q of r.notes) c.notes.add(q);
      if (r.warning) warnings.push(r.warning);
      if (!(opts.free.held || []).length && !clampsFit(rim, D)) warnings.push(`There is no room for clamps outside of the ring: stick the block down, or take one of ${need} or more${saves(r)}`);
      if (p.corner === 0) c.notes.add(`its sharp inside corners keep the cutter's radius, ${size(D / 2)}`);
      else if (D / 2 > p.corner + 1e-3) lacks(c, `its inside corners of radius ${size(p.corner)} need an end mill of ${size(2 * p.corner)} or less`, D / 2 - p.corner);
      if (deep > 4.5 * D) c.notes.add(`reaches ${size(deep)} down, over 4 times the tool's diameter`);
      if (!c.error) Object.assign(round, { state: 'cut', tabbed: r.hold === 'tabs', z: r.z, low: r.low + 0.01, ring: { hold: r.hold, low: r.low, tabs: r.tabs.length, high: r.high, wide: r.wide, z: r.z, box: b, out: (x, y) => p.outside(x, y) && !p.blocked(x, y) && distance(p.walls, x, y) > 0.01, far: (x, y) => p.outside(x, y) && !p.blocked(x, y) && distance(p.walls, x, y) > (r.hold === 'through' ? D : ringWide(D)) - 0.012 } });
      if (r.tabs.length) round.low = opts.bottom + r.high + 0.01;
      return true;
    }
  }

  /** after the ring round the part: is there room in that for a cutter at this place? */
  function inRing(x, y, t) { return distance(opts.outline.walls, x, y) + t.diameter / 2 <= ringWide(round.D) - 0.005; }

  /** as near to this angle */
  function upright(half) { const off = (t) => Math.abs((t.profile.tip_angle || 0) - 2 * half); return (t, b) => off(t) <= off(b) + 0.05; }

  /** a pointed cutter with this slope: half its point angle, in degrees */
  function pointed(t, half) { return (t.use === 'chamfer' || t.use === 'spot') && !!t.profile && Math.abs((t.profile.tip_angle || 0) - 2 * half) < 1; }

  /** the sharp edges broken, last of all: nothing stands beside them any more */
  function breakEdges() {
    const wide = opts.broken || 0, q = opts.curves, v = opts.chamfers && opts.chamfers.view;
    if (!wide || !v || !q || skipped('face') && off > 0.002) return;
    const metal = !!round.free && round.state === 'cut' && table.some((t) => pointed(t, 45) && cutsInMetal(t) && (t.diameter - (t.profile.tip_dia || 0)) / 2 > wide + 0.02);          // (before the ring, in full metal)
    const list = choose('broken', 'chamfer', (t) => pointed(t, 45) && (!metal || cutsInMetal(t)) && (t.diameter - (t.profile.tip_dia || 0)) / 2 > wide + 0.02, (t) => (t.use === 'chamfer' ? 0 : 0.2) + Math.abs(t.diameter - 0.375), (t) => t.use === 'spot', upright(45));
    v.sharp ||= new Map();
    if (!v.sharp.has(wide)) v.sharp.set(wide, alone(q.drop, () => sharpEdges(v, wide, (x, y) => q.drop(x, y, 1e-4).z)));
    // where the stock still stands round the part its outside waits for the other side, or for the saw
    const beside = (b) => { const [x, y] = along(b.edge, 0.37), u = b.up(x, y), e = Math.max(0.03, 2 * opts.chamfers.cell); return opts.chamfers.outside(x - u[0] * e, y - u[1] * e); };
    const all = v.sharp.get(wide).map((b) => ({ ...b, outer: beside(b) })), waits = round.state === 'uncut' && round.over > 0.002, here = all.filter((b) => !(b.outer && waits)), thin = v.sharp.get(wide).thin;
    if (!here.length) return;
    // and an edge is none yet where what is beside it is left out, or can't be cut
    const before = [...cuts.values()].filter((c) => c.tool && !c.error && (c.must || !skipped(c.key))), s = opts.stock, out = (x, y) => opts.chamfers.outside(x, y);
    const reach = 0.2 + Math.max(1, ...list.choices.map((t) => t.diameter)) / 2, key1 = JSON.stringify([top, s, round.state, reach, before.map((c) => [c.key, c.tool.tool, c.tool.diameter, c.fin, c.step, c.layer, c.at.map((p) => (p.path ? [p.x, p.y, String(new Sum().path(p.path))] : [p.x, p.y, p.z]))])]);
    if (!v.still || v.still.key !== key1 || v.still.by !== opts.stands || v.still.had !== opts.gone) {
      const mine = [...found.elsewhere, ...found.holes].map((h) => ({ x: h.x, y: h.y, r: Math.max(0, ...(found.elsewhere.includes(h) ? h.levels : h.cut || []).map((l) => l.r || 0)) })).filter((h) => h.r);
      // what an earlier side was to cut is gone, unless it is known to stand
      // (a hole that no tool here makes is none: its edge would be cut into full metal, and the cutter comes down to it quickly)
      const full = (x, y, z) => (opts.stands ? opts.stands(x, y) : !!opts.metal && opts.metal(x, y, -0.75 * opts.chamfers.cell) > z + 0.004);          // (as it really was left: just there, not what is beside it)
      const gone = (x, y, z) => (!!(opts.gone && opts.gone(x, y, z)) || (mine.some((h) => Math.hypot(h.x - x, h.y - y) < h.r) || (out(x, y) ? round.state === 'earlier' : !!opts.later && opts.chamfers.through(x, y)))) && !full(x, y, z);
      v.still = { top, keys: new Set(before.map((c) => c.key)), key: key1, by: opts.stands, had: opts.gone, id: ((v.still || {}).id || 0) + 1, ...standing(v, { stock: { x0: s.min[0], y0: s.min[1], x1: s.max[0], y1: s.max[1] }, top, cuts: before, gone, wide: reach }) };
    }
    done = v.still;
    const { still } = v, dry = (b) => [0.1, 0.3, 0.5, 0.7, 0.9].every((t) => { const [x, y] = along(b.edge, t), u = b.up(x, y), e = Math.min(Math.max(0.03, 2 * opts.chamfers.cell), b.hole ? b.hole.r : Infinity); return still.solid(x - u[0] * e, y - u[1] * e, b.lo - 0.004); });
    const bands = here.filter((b) => !dry(b)), uncut = here.length > bands.length;
    if (!bands.length) { warnings.push('The sharp edges stay: what is beside them is not cut'); return; }
    const c = cut('broken', () => ({ kind: 'broken', use: 'mill', title: `BREAK SHARP EDGES ${size(wide)}`, ...list, ...(metal ? { before: true } : {}) }));
    const nowhere = () => c.at.push({ x: along(bands[0].edge, 0)[0], y: along(bands[0].edge, 0)[1], from: bands[0].hi + GAP, z: bands[0].lo });
    if (!c.tool) { c.error = 'No 90° chamfer tool or spot drill in the tool table: put [CHAMFER 90] in its comment'; nowhere(); return; }
    if (skipped(c.key)) { nowhere(); return; }
    const low = Math.max(round.state === 'cut' ? round.low : opts.bottom - 0.5, opts.jaws ? opts.jaws.top + 0.02 : -Infinity), b = opts.outline && opts.outline.box;
    // (a small cutter is short: deep beside what stands its holder would hit that, and no broken edge is worth it)
    const holders = new Map(), holds = (t) => { if (!holders.has(t)) holders.set(t, { most: canStick(t).most, rings: ringsOf(holderOf(t)) }); return holders.get(t); };
    const staysClear = (t, x, y, z) => { const { most, rings } = holds(t), end = z + most; return end >= s.max[2] || !rings.some((q) => end + q.up < s.max[2] && Array.from({ length: 16 }, (_v, i) => i * Math.PI / 8).some((a) => still.high(x + q.r * Math.cos(a), y + q.r * Math.sin(a)) > end + q.up + 0.005)); };
    const ways = (t, held = true) => {
      const room = round.state === 'cut' && round.big && !round.free ? 1.4 * round.D : Infinity, key = JSON.stringify(['broken', ...(round.free ? [metal, round.D] : []), wide, t.diameter, t.profile.tip_dia || 0, clear, low, room, waits, held && opts.guard, still.id]);
      if (!opts.chamfers.paths.has(key)) {
        let r;
        try { r = edgeRuns(v, bands, { d: t.diameter, tip: t.profile.tip_dia || 0, slope: 1, against }, { clear, top, low, left: still.at({ d: t.diameter, tip: t.profile.tip_dia || 0, slope: 1 }), ...(metal ? { metal: opts.chamfers.outside } : {}), free: (x, y, z) => staysClear(t, x, y, z) && (room === Infinity || !b || outOf(b, x, y) + t.diameter / 2 <= room) && (!round.free || metal || !opts.chamfers.outside(x, y) || inRing(x, y, t)) && !(held && inWay(x, y, t.diameter / 2)) }); } catch (e) { r = { at: [], missed: 0, all: 0, error: `It can't be worked out: ${e.message}` }; }
        opts.chamfers.paths.set(key, r);
      }
      return opts.chamfers.paths.get(key);
    };
    // the first of them that gets nearly everywhere, else the one that gets furthest
    let best = null;
    const own = over[c.key] && over[c.key].tool;
    const others = c.choices.filter((o) => o !== c.tool && (o.use === 'chamfer' || o.use === 'spot')).sort((p, r) => (p.profile.tip_dia || 0) - (r.profile.tip_dia || 0) || p.diameter - r.diameter);
    // (with tools that have to be fetched the first three of those at hand, of the reserve and of the rest: the ones that would be tried without that are among them)
    const some = levels ? byOrder(others).filter((t, i, all) => all.slice(0, i).filter((o) => orderOf(o, inIt(o)) === orderOf(t, inIt(t))).length < 3) : others.slice(0, 2);
    for (const t of own ? [c.tool] : [c.tool, ...some]) {
      const r = ways(t);
      if (!best || (best.r.error && !r.error) || (!r.error && r.missed < best.r.missed - 0.02 * r.all)) best = { t, r };
      if (!best.r.error && best.r.missed < 0.02 * best.r.all + 0.01) break;
    }
    c.tool = best.t;
    if (best.r.error || !best.r.at.length) { cuts.delete(c.key); warnings.push(`The sharp edges stay: ${best.r.error || 'no chamfer tool gets to them'}`); return; }
    c.at.push(...best.r.at);
    c.edge = best.r.edge;
    if ((opts.guard || []).length && best.r.missed > 0.05) { const more = best.r.missed - ways(best.t, false).missed; if (more > 0.05) warnings.push(`${edgeLong(more)} of the sharp edges stays sharp, beside the clamps`); }
    if (best.r.missed > 0.05) c.notes.add(`${edgeLong(best.r.missed)} of their length stays sharp: there is no room for this cutter`);
    if (all.length > here.length) c.notes.add('the outside\'s edges stay sharp: its stock is still there');
    if (uncut) c.notes.add('some stay sharp: what is beside them is not cut');
    if (thin > 0.05) c.notes.add(`${edgeLong(thin)} of edge on thin walls stays sharp: there would be nothing flat left between the two sides`);
  }

  /** the slanted bands along the edges */
  function chamfers() {
    const all = opts.chamfers;
    if (!all) return;
    const s = opts.stock, v = all.view;
    // (a hole that a clamp is over is made in the other half: its wall is no curved face to go over)
    const inHole = new Set([...found.holes, ...found.elsewhere, ...((opts.half && opts.lost) || [])].flatMap((h) => [...h.levels, ...(h.cut || []), { faces: h.tip || [] }]).flatMap((l) => l.faces));
    const other = all.other.filter((i) => !inHole.has(i) && !(vees && vees.has(i)));
    for (const i of other) curved.add(i);
    // (cut free by a ring, last of all: a pointed cutter makes the edges round the outside before that, in full metal)
    const inMetal = (angle) => !!round.free && table.some((t) => pointed(t, angle) && cutsInMetal(t));
    const groups = new Map(), OVER = 'Something over it is not cut', aside = Math.max(0.03, 2 * all.cell);
    const stands = (b) => !!opts.stands && [0.1, 0.3, 0.5, 0.7, 0.9].some((t) => { const [x, y] = along(b.edge, t), u = b.up(x, y); return opts.stands(x - u[0] * aside, y - u[1] * aside); });
    if (vees) grooves();
    for (const b of all.bands.filter((q) => (!inHole.has(q.index) || wide.has(q.index)) && !(vees && vees.has(q.index)))) {
      // what is beside its lower edge, and over its upper one
      const m = along(b.edge, b.edge.sw > 6 ? 0.13 : 0.5), u = b.up(...m), e = Math.max(0.03, 2 * all.cell);
      const [x, y] = [m[0] - u[0] * e, m[1] - u[1] * e], [ox, oy] = [m[0] + u[0] * (b.wide + 1e-3), m[1] + u[1] * (b.wide + 1e-3)];
      const outer = all.outside(x, y);
      const covered = b.hi < top - 1e-3 && !(opts.gone && opts.gone(ox, oy, b.hi)) && !cleared.some((q) => q.p.cells[q.p.cellAt(ox, oy)] && q.p.z <= b.hi + 1e-3);
      const hole = found.holes.find((h) => Math.hypot(h.x - x, h.y - y) < h.levels[0].r);
      const free = outer ? (round.state === 'earlier' ? !stands(b) : round.state !== 'uncut') || (round.over < 0.002 && outOf(opts.outline.box, x, y) > 0) : hole ? !jobs.some((j) => j.l && hole.levels.includes(j.l) && skipped(j.key))
        : cleared.some((q) => q.p.cells[q.p.cellAt(x, y)] && q.p.z < b.lo + 2e-4) || (all.through(x, y) && opts.later && !stands(b)) || !!(opts.gone && opts.gone(x, y, b.lo));
      // (with clamps: what is beside it was left out, and is said)
      if (opts.blocked && (covered || !free || (opts.lost || []).some((h) => Math.hypot(m[0] - h.x, m[1] - h.y) < h.levels[0].r + b.wide + 0.01))) continue;
      const late = outer && round.state === 'cut' && !inMetal(b.angle), key = `${late ? 'bevel' : 'chamfer'} ${dia(b.wide)} ${Math.round(b.angle)}`;
      if (!groups.has(key)) groups.set(key, { key, late, angle: b.angle, wide: b.wide, bands: [], why: '' });
      const g = groups.get(key);
      // (how much room there is under its lower edge: none where it begins right on a floor)
      const under = b.lo - v.height[v.cellAt(x, y)];
      g.bands.push({ ...b, outer, under: under > -2e-4 && under < 0.012 ? Math.max(0, under) : null });
      const last = g.bands[g.bands.length - 1];
      if (opts.top !== undefined && top > opts.top + 0.002 && b.hi > opts.top - 1e-3) last.why = 'The stock still stands over it: FACE the top';
      else if (covered) last.why = OVER;
      else if (!free) last.why = outer ? 'The stock is still round it: cut the OUTLINE' : 'What is beside it is not cut';
    }

    // one of them that has to wait keeps none of the others from being cut
    for (const g of [...groups.values()]) {
      const bad = g.bands.filter((b) => b.why);
      if (bad.length && bad.length < g.bands.length) { groups.set(`${g.key} left`, { ...g, key: `${g.key} left`, bands: bad, why: bad[0].why }); g.bands = g.bands.filter((b) => !b.why); } else if (bad.length) g.why = bad[0].why;
    }
    for (const g of groups.values()) {
      const slope = tan(g.angle), high = g.wide / slope;
      const fits = (t) => pointed(t, g.angle) && (t.diameter - (t.profile.tip_dia || 0)) / 2 / slope >= high + 0.01;
      // of the same shape rather a chamfer tool than a spot drill, and no bigger than need be
      const list = choose(g.key, 'chamfer', fits, (t) => (t.use === 'chamfer' ? 0 : 0.2) + Math.abs(t.diameter - 0.5), (t) => t.use === 'spot', upright(g.angle));
      // without a cutter of its shape, or under metal that has to go first, a ball end mill makes it too
      if ((!list.tool || g.why === OVER) && !skipped(g.key) && opts.curves && table.some((t) => t.use === 'ball')) { for (const b of g.bands) curved.add(b.index); continue; }
      const c = cut(g.key, () => ({ kind: g.late ? 'bevel' : 'chamfer', use: 'mill', title: `CHAMFER ${size(g.wide)} × ${Math.round(g.angle)}°`, ...list }));
      const height = (b) => `${Math.round(b.lo * 5e3) + 0} ${b.under !== null}`, levels = [...new Set(g.bands.map(height))].map((k) => g.bands.filter((b) => height(b) === k));
      const nowhere = () => { for (const l of levels) { const [x, y] = along(l[0].edge, 0); c.at.push({ x, y, from: l[0].hi + GAP, z: l[0].lo }); } };
      if (!c.tool) { c.error = `No ${Math.round(2 * g.angle)}° chamfer tool or spot drill for it in the tool table: put [CHAMFER ${Math.round(2 * g.angle)}] in its comment`; nowhere(); continue; }
      if (g.why) { c.error = g.why + ', or skip this too'; c.leave = true; nowhere(); continue; }
      const own = over[g.key] && c.tool.tool === over[g.key].tool;
      let best = null;
      for (const t of own ? [c.tool] : [c.tool, ...byOrder(c.choices.filter((q) => q !== c.tool && (q.use === 'chamfer' || q.use === 'spot')))]) {
        const r = levels.map((l) => bevel(l, t, slope, high));
        const missed = r.reduce((n, q) => n + q.missed, 0), error = (r.find((q) => q.error) || {}).error || '';
        if (!best || (best.error && !error) || (!error && missed < best.missed - 0.01)) best = { t, r, missed, error };
        if (!best.error && best.missed < 0.01) break;
      }
      c.tool = best.t;
      c.at.push(...best.r.flatMap((q) => q.at));
      if (!c.at.length) nowhere();
      if (best.error) { c.error = best.error; c.leave = true; } else if (best.missed > 0.01) c.notes.add(`${size(best.missed)} of its length is out of this cutter's reach: blue in COMPARE`);
      if (c.at.some((p) => p.passes > 1)) c.notes.add(`in ${Math.max(...c.at.map((p) => p.passes))} passes`);
      c.flush = g.bands.some((b) => b.under !== null);         // (it ends on a floor: part_check.js)
      c.edge = Math.max(...best.r.map((q) => q.edge || 0.1));          // how wide the cutter is where it cuts
    }

    /** the V grooves: their slopes are not cut before what is over them, and beside their bottom, is */
    function grooves() {
      for (const i of vees.ball.keys()) curved.add(i);
      for (const { notes, grooves: all, ...c } of vees.cuts) {
        const at = (g) => g.xy((g.from + g.to) / 2, g.c), open = (x, y, z) => (opts.gone && opts.gone(x, y, z)) || cleared.some((q) => q.p.cells[q.p.cellAt(x, y)] && q.p.z <= z + 1e-3) || c.after.some((key) => { const q = cuts.get(key); return q && q.tool && !q.error && !skipped(key); });
        // where the block stands higher round the part it waits for the outline, as the chamfers outside do
        if (c.aside && round.state === 'uncut' && round.over > 0.002) c.error ||= 'The stock is still round it: cut the OUTLINE';
        if (c.aside && round.state === 'cut') {
          if (round.big && c.tool && c.tool.diameter / 2 + 0.03 > 1.4 * round.D) c.error ||= `T${c.tool.tool} is too wide for the slot round the part: it would run into what stands beside that`;
          c.late = true; for (const g of all) for (const i of g.faces) lateVees.add(i);
        }
        for (const g of all) c.error ||= opts.top !== undefined && top > opts.top + 0.002 && g.hi > opts.top - 1e-3 ? 'The stock still stands over it: FACE the top, or skip this too' : g.hi < top - 1e-3 && !openAbove(g, open) ? `${OVER}, or skip this too`
          : g.kind !== 'sharp' && c.kind === 'vee' && !c.first && !c.floor && (opts.pockets || []).some((p) => p.vee && !vees.floors.has(p) && p.cells[p.cellAt(...at(g))] && p.z < g.lo + 1e-3) && !open(...at(g), g.lo) ? 'Its bottom is not cut, or skip this too' : '';
        Object.assign(cut(c.key, () => c), { notes: new Set(notes) });
      }
    }

    /** a group's bands at one height with one tool: {at, missed, error, edge} */
    function bevel(bands, t, slope, high) {
      const tip = t.profile.tip_dia || 0, { lo, hi } = bands[0], outer = bands.some((b) => b.outer), metal = outer && inMetal(bands[0].angle);
      if (metal && !cutsInMetal(t)) return { at: [], missed: 0, error: 'Its flat end is too wide to cut in full metal' };
      // (lower than the way round it goes from here the side before this one has been round it: down there nothing is in the way but the jaws)
      const reach = t.diameter / 2 + 0.03, gone = outer && opts.later && opts.left > 0 && round.state === 'cut' && !round.tabbed && !round.big
        && (!opts.below || bands.every((q) => [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1].every((n) => { const [x, y] = along(q.edge, n), u = q.up(x, y); return [0.02, 0.33 * reach, 0.66 * reach, reach].every((d) => opts.below(x - u[0] * d, y - u[1] * d) > round.z - 0.003); })));
      const low = outer ? Math.max(gone ? -Infinity : round.low ?? -Infinity, opts.jaws ? opts.jaws.top + 0.02 : -Infinity) : -Infinity;
      const passes = Math.max(1, Math.ceil((metal ? (high + 0.02) * ((high + 0.02) * slope + tip) : high * high * slope / 2) / (mat.deep * 0.008) - 1e-6));
      // in a slot round the part there is only so much room
      const room = outer && round.big && !round.free ? 1.4 * round.D + (round.fin || 0) : Infinity, b = opts.outline && opts.outline.box;
      // where a round cutter has left metal in a corner, higher than this edge, it comes down at feed from the top
      const stays = metal ? true : outer ? round.state === 'cut' && round.rest : hi < top - 1e-3 && cleared.some((q) => q.p.z > hi - 1e-3 && q.p.corner < q.r - 1e-3);
      const key = JSON.stringify([bands.map((q) => q.index), t.diameter, tip, clear, low, room, passes, top, round.state, stays, opts.guard, ...(round.free ? [metal, round.D] : [])]);
      if (!all.paths.has(key)) all.paths.set(key, work());
      const r = all.paths.get(key);
      let hit = null;
      if ((opts.guard || []).length) for (const p of r.at) follow(p.path, (m) => { if (m.z < clear - 1e-6) hit ||= inWay(m.x, m.y, t.diameter / 2); });
      return hit ? { ...r, error: inTheWay(hit) } : r;

      function work() {
        const most = (t.diameter - tip) / 2 / slope - high - 0.005;
        const long = bands.reduce((n, q) => n + lengthOf(q.edge), 0);
        let good = null;
        // right over a floor the cutter's tip goes along on that: there is no room for it to go deeper
        const under = Math.min(...bands.map((q) => q.under ?? Infinity));
        for (const deep of [...new Set([...(metal ? [0.02] : [0.06, 0.04, 0.025]), 0.012, ...(under < 0.012 ? [under] : [])].map((q) => Math.min(q, most)))]) {
          if (lo - deep < low - 1e-9 || (deep < 0.004 && deep !== under)) continue;
          const free = (x, y) => (room === Infinity || !b || outOf(b, x, y) + t.diameter / 2 <= room) && (!round.free || metal || !outer || inRing(x, y, t)) && !inWay(x, y, t.diameter / 2);
          let q;
          try { q = { deep, ...chamferRuns(v, bands, { d: t.diameter, tip, slope, against }, deep, free) }; } catch (e) { return { at: [], missed: 0, error: `It can't be worked out: ${e.message}` }; }
          // a cutter let down less gets further into corners, but cuts with its slow tip: only for a good part of the length
          if (!good || q.missed < good.missed - 0.1 * long) good = q;
          if (good.missed < 0.005) break;
        }
        if (!good) return { at: [], missed: 0, error: opts.jaws && low > opts.bottom ? 'It is too near the vise jaws' : 'There is no room under it for the cutter\'s tip' };
        if (!good.runs.length) { const g = bands.map((q) => inWay(...along(q.edge, 0.5), t.diameter / 2)).find(Boolean); return { at: [], missed: 0, error: g ? inTheWay(g) : 'The cutter can\'t get to it' }; }
        try {
          // before the outline is cut, the stock round the part is in the way of what runs out over its edge
          const o = { lo, hi, deep: good.deep, passes, clear, top, solid: stays ? () => true : !outer && round.state === 'cut' ? all.outside : null, slow: !outer, wide: high * slope, reach: tip / 2 + (good.deep + high) * slope };
          const at = good.runs.map((run) => { const path = metal ? slower(chamferPath(run, good.ok, o), 0.6) : chamferPath(run, good.ok, o); return { x: path[0].x, y: path[0].y, from: hi + GAP, z: lo - good.deep, path, passes }; });
          return { at, missed: good.missed, error: '', edge: tip + 2 * (good.deep + high) * slope };
        } catch (e) { return { at: [], missed: 0, error: `It can't be worked out: ${e.message}` }; }
      }
    }
  }

  /** Where the walls of a pocket meet its floor in a fillet: a corner-radius end mill of that radius goes round once. Only with
   *  both pockets cut to size, where it is exact, and sooner done than the ball's many passes; the others are left to the ball */
  function fillets() {
    const q = opts.curves, cusp = FINISH[opts.finish] || FINISH.normal, bulls = table.filter((t) => t.use === 'bull' && t.profile && t.profile.corner_radius > 0);
    if (!q || !curved.size || !bulls.length || (opts.top !== undefined && top > opts.top + 0.002)) return;
    const wallsOf = (p) => [...cuts.values()].find((c) => c.kind === 'walls' && c.of === p);
    // its walls are cut to size, and their cutter got everywhere: else metal still stands where this one goes
    const done = (p) => { const w = wallsOf(p); return !w || (!w.error && !skipped(w.key) && w.tool.diameter <= p.narrow + 5e-4); }, corners = (p) => { const w = wallsOf(p); return !w || w.tool.diameter / 2 <= p.corner + 1e-3; };
    for (const { p: low, r: clearedFor } of cleared) {
      const up = low.parent, over1 = up && cleared.find((c) => c.p === up);
      if (!over1 || !done(up) || !corners(up) || !done(low)) continue;
      const f = kept([up, low], low, () => alone(q.drop, () => floorFillet(up, low, q.view.faces, q.drop)));
      if (!f || ![...f.faces].some((i) => curved.has(i))) continue;
      const fits = (t) => t.use === 'bull' && Math.abs(t.profile.corner_radius - f.r) <= 0.002 && t.diameter / 2 > t.profile.corner_radius && t.diameter / 2 <= up.corner + 1e-3 && t.diameter <= up.narrow - 0.01, deep = top - low.z;
      const [w, h] = [up.box.x1 - up.box.x0, up.box.y1 - up.box.y0], key = `fillet ${dia((up.box.x0 + up.box.x1) / 2)} ${dia((up.box.y0 + up.box.y1) / 2)} ${dia(-low.z)}`;
      if (cuts.has(key)) continue;
      const list = choose(key, 'bull', fits, (t) => (t.diameter * 4 < deep ? 3 : 0) - t.diameter), own = over[key] && over[key].tool;
      // the biggest that can come down beside the wall
      const pathOf = (t) => {
        const k = JSON.stringify(['fillet', t.diameter, t.profile.corner_radius, low.z, low.box, top, clear, clearedFor]);
        return kept([up, low], k, () => { try { return alone(q.drop, () => filletPath(up, low, { tool: t.diameter, round: t.profile.corner_radius, from: top, clear, cleared: clearedFor, drop: q.drop, against })); } catch { return null; } });
      };
      const can = list.choices.filter((t) => t.use === 'bull' && pathOf(t)).sort((a, b) => (b.diameter * 4 >= deep) - (a.diameter * 4 >= deep) || b.diameter - a.diameter), off = (t) => Math.abs(t.profile.corner_radius - f.r), tool = can.find((t) => t.tool === own) || nearest(can, can[0], (t, b) => off(t) <= off(b) + 5e-5 && t.diameter * 4 >= deep >= (b.diameter * 4 >= deep));
      if (!tool) continue;
      const path = pathOf(tool), first = path.find((m) => m.x !== undefined);
      // the ball that would make it otherwise, and how long that takes it
      const ball = table.filter((t) => t.use === 'ball' && t.diameter / 2 <= f.r + 1e-4).sort((a, b) => b.diameter - a.diameter)[0], used = (t) => [...cuts.values()].some((c) => c.tool === t && !skipped(c.key));
      if (ball && !own) {
        const rest = [...curved].some((i) => !f.faces.has(i)), area = Math.PI / 2 * f.r * f.long, passes = area / Math.sqrt(4 * ball.diameter * cusp) / speeds(mat, 'ball', ball.diameter, ball, limit, spindle).feed;
        if (f.long / speeds(mat, 'mill', tool.diameter, tool, limit, spindle, deep).feed + (used(tool) ? 0 : CHANGE) >= passes + (rest ? 0 : CHANGE) && !(levels && f.long / speeds(mat, 'mill', tool.diameter, tool, limit, spindle, deep).feed + (used(tool) ? 0 : cost(tool)) < passes + (rest ? 0 : cost(ball)))) continue;          // (never the ball for being nearer: it leaves ridges, this one doesn't)
      }
      const c = cut(key, () => ({ kind: 'fillet', use: 'mill', title: `FILLET R${size(f.r)} ROUND POCKET ${size(w)} × ${size(h)}`, of: low, d: tool.diameter, tool, choices: can }));
      c.at.push({ x: first.x, y: first.y, from: top, z: low.z, path });
      if (skipped(key)) continue;                               // left out by hand: the ball makes it
      for (const i of f.faces) curved.delete(i);
      const v = wallsOf(low);
      if (v && v.notes.delete('the ball end mill goes into its corners')) v.notes.add('the corner-radius end mill goes into its corners');
      if (deep > 4.5 * tool.diameter) c.notes.add(`reaches ${size(deep)} down, over 4 times the tool's diameter`);
    }
  }

  /** rounded edges with a cutter of their radius (part_forms.js): what it makes is no work for the ball any more */
  function roundings() {
    const q = opts.curves, s = opts.stock, all = opts.chamfers, cusp = FINISH[opts.finish] || FINISH.normal;
    if (!q || !all || !curved.size || opts.half || (opts.top !== undefined && top > opts.top + 0.002) || !table.some((t) => t.use === 'round')) return;
    const stands = (b) => !!opts.stands && [0.1, 0.5, 0.9].some((t) => { const [x, y] = along(b.edge, t), u = b.up(x, y); return opts.stands(x - u[0] * 0.03, y - u[1] * 0.03); }), hole = (x, y) => [...found.holes, ...found.elsewhere].find((h) => Math.hypot(h.x - x, h.y - y) < h.levels[0].r);
    const later = (x, y) => (all.outside(x, y) ? round.state === 'earlier' : !!opts.later && all.through(x, y)) && !(opts.stands && opts.stands(x, y)), balls = table.filter((t) => t.use === 'ball' && t.diameter < 0.51), maps = new Map();
    const before = (late) => [...cuts.values()].filter((c) => c.tool && !c.error && !skipped(c.key) && (late || !(c.late || ['outline', 'trim', 'edge', 'bevel'].includes(c.kind))));
    shaped = roundCuts({ against, order: (t) => (levels ? orderOf(t, inIt(t)) : 0), none: without('round'), curves: q, chamfers: all, curved, table, over, skipped, choose, size, top, clear, round, most: 0.04 * mat.deep, change: (t) => change(t, null), changeBall: balls.some((t) => !change(t, null)) ? 0 : CHANGE,
      key: JSON.stringify([top, round.state, s, opts.guard, !!opts.later]),
      low: (outer) => (outer ? Math.max(round.low ?? -Infinity, opts.jaws ? opts.jaws.top + 0.02 : -Infinity) : -Infinity),
      metal: (late, far) => { const k = `${late} ${far}`, v = q.view; if (!maps.has(k)) maps.set(k, metalMap(v, { x0: v.X0 - far, y0: v.Y0 - far, x1: v.X1 + far, y1: v.Y1 + far }, { x0: s.min[0], y0: s.min[1], x1: s.max[0], y1: s.max[1] }, top, before(late), q.shelf)); const m = maps.get(k); m.said ||= `${m.id} ${new Sum().map(m.metal)}`; return m; },
      gone: (x, y, z) => !!(opts.gone && opts.gone(x, y, z)) || later(x, y) || found.elsewhere.some((h) => Math.hypot(h.x - x, h.y - y) < h.levels[0].r),
      beside: (b, [x, y], outer) => (outer ? (round.state === 'earlier' ? !stands(b) : round.state !== 'uncut' || round.over < 0.002) : !!hole(x, y) || cleared.some((c) => c.p.cells[c.p.cellAt(x, y)] && c.p.z < b.lo + 1e-3 && !(c.left > 1e-3)) || later(x, y) || !!(opts.gone && opts.gone(x, y, b.lo))),
      free: (x, y, t) => !inWay(x, y, t.diameter / 2), minutes: (t, d, area, path) => minutesOf(path, speeds(mat, 'round', d, t, limit, spindle, 0, area).feed, SHARES, machine),
      // (its passes from the top down to the side, one more at each end, and the ways between them)
      ball: (r, long) => Math.min(...balls.map((t) => 1.2 * long * (2 + Math.ceil(Math.PI / 2 * r / Math.sqrt(4 * t.diameter * cusp))) / speeds(mat, 'ball', t.diameter, t, limit, spindle).feed)) });
    for (const { notes, ...c } of shaped.cuts) Object.assign(cut(c.key, () => ({ ...c, use: 'round' })), { notes: new Set(notes) });
  }

  /** the curved faces with a ball end mill, what stands far over them cleared before */
  function surfaces() {
    const q = opts.curves;
    if (!q || !curved.size) return;
    const s = opts.stock, stock = { x0: s.min[0], y0: s.min[1], x1: s.max[0], y1: s.max[1] }, isBall = (t) => t.use === 'ball';
    const cusp = FINISH[opts.finish] || FINISH.normal, keyOf = (t, late) => `${t && !isBall(t) ? 'bull' : 'ball'} ${late ? 'late ' : ''}${t ? dia(t.diameter) : ''}${t && !isBall(t) ? ` r${dia(cornerOf(t))}` : ''}`, short = (t) => [true, false].some((late) => bars.never(keyOf(t, late), t));
    const regions = q.regions(curved, opts.chamfers.outside), balls = table.filter((t) => isBall(t) && !short(t)).sort((a, b) => b.diameter - a.diameter || (levels ? orderOf(a, inIt(a)) - orderOf(b, inIt(b)) : 0) || longer(a, b));
    const bulls = without('bull') ? [] : bullsOf(table.filter((t) => t.use === 'bull' && !short(t))), feedOf = (t) => speeds(mat, isBall(t) ? 'ball' : 'mill', t.diameter, t, limit, spindle).feed, reachKey = (t) => (isBall(t) ? t.diameter : `${t.diameter} ${cornerOf(t)}`);
    for (const r of regions) r.first = null;
    // V grooves that a ball makes, or only the ends of after a pointed cutter
    const veeOf = (r) => { const all = r.faces.map((f) => vees && vees.ball.get(f.index)); return all.every(Boolean) && all.every((q) => q.title === all[0].title) ? all[0] : null; }, onlyEnds = (r) => !!vees && r.faces.every((f) => vees.rest.has(f.index));
    const cover = (t) => Math.sqrt(8 * cornerOf(t) * cusp) * feedOf(t);      // of its area in a minute
    const earlier = (late) => [...cuts.values()].filter((c) => c.kind !== 'surface' && c.kind !== 'bulk' && !skipped(c.key) && (late || (!c.late && !['outline', 'trim', 'edge', 'bevel'].includes(c.kind))));
    const phases = [{ late: false, groups: new Map() }, { late: true, groups: new Map() }], CURVED = 'Planning its curved faces';
    const AS_WELL = 0.15;         // of a curved face a stouter ball may miss so much more than one that is too thin for the depth
    const STEP = 0.002;           // so much of a step beside the jaws is seen and felt in a rounded edge
    const lower = { deep: new Set(), strip: new Map() };          // regions a cutter goes further down on, and those with another cutter for the strip that the usual one leaves: region -> {tool, from: under this}
    const nameOf = (t) => (isBall(t) ? `${t.diameter}` : `${t.diameter} ${cornerOf(t)}`), passes = Math.min(0.005, Math.max(0.003, 2 * Math.max(stock.x1 - stock.x0, stock.y1 - stock.y0) / 1024));
    /** what stays on a region when this is its last cutter and goes no lower than that: {end: how low its last pass is, rest: heldUp()'s, or null} */
    function restOn(r, t, low) {
      const k = `${nameOf(t)} ${low}`;
      if (low < r.lo - t.diameter / 2) return { end: low, rest: null };
      r.rests ||= new Map();
      if (!r.rests.has(k)) {
        let end = Infinity;
        for (const p of waysOver(r, t, null, low)) for (const q of p.pts) if (q[2] < end) end = q[2];
        r.rests.set(k, { end, rest: end < Infinity ? alone(q.drop, () => heldUp(r, dropOf(q.drop, t), t.diameter / 2, flatOf(t), Math.max(low, end), r.outer && round.state === 'uncut' && round.over > 0.002 ? null : q.drop)) : null });
      }
      return r.rests.get(k);
    }
    /** is it more than COMPARE lets pass: 0.005 in, on a small part, whose cells are finer, less. close: where a strip is cut anyway it is cut closer than that */
    function counts(o, close = false) { return !!o && (close || o.by > passes); }
    /** Where the usual cutter leaves a strip because it may go no lower: further down where the first side has made room, or another cutter that gets further down, over that strip only. Where neither takes the strip away, nor the
     *  most of it, all stays as it is: so is no time spent for nothing */
    function lowerOn(r, usual) {
      const low0 = lowest();
      if (opts.plain || !usual || low0 < r.lo - usual.diameter / 2) return;
      const was = restOn(r, usual, low0);
      // (more than 0.1 in is no strip but metal that nobody has cleared there: a ball would go through it for a long time, and the plan says that it stays)
      // (none: all of it lies lower than that, as the hollow under an arm)
      const none = was.end === Infinity;
      if (!none && !counts(was.rest)) return;
      const deep = opts.below && opts.left != null && round.state === 'cut' && !round.tabbed && !round.big ? Math.max(opts.bottom - 0.02, opts.jaws ? opts.jaws.top + 0.02 : -Infinity) : low0;
      if (none || was.rest.by > 0.1) {
        // (but a shaft that lies, between its flanges, or a lever that gets thinner: it is as wide as this only somewhere else, and what stands beside it is cleared first, as it is over it, when nothing is outside of that)
        const u = deep < low0 - 0.1 ? restOn(r, usual, deep) : null;
        if (u && u.end < Infinity && !(u.rest && u.rest.by > (none ? 0.05 : 0.25 * was.rest.by))) { lower.deep.add(r); lowered.push(r.name); }
        return;
      }
      const long = (list) => list.reduce((n, p) => { for (let i = 1; i < p.pts.length; i++) n += Math.hypot(...[0, 1, 2].map((a) => p.pts[i][a] - p.pts[i - 1][a])); return n; }, 0), first = long(waysOver(r, usual, null, low0));
      const price = (t) => ([...cuts.values(), ...phases.flatMap((p) => [...p.groups.values()].map((g) => ({ tool: g.best })))].some((q) => q.tool === t) ? 0 : CHANGE + (levels ? cost(t) - CHANGE : 0)), seen = new Set();
      const others = [...balls, ...(onlyBalls(r) || !levelAll(r) ? [] : bulls)].filter((t) => 1.1 * cornerOf(t) < cornerOf(usual)).map((t) => [t, price(t)]).sort((a, b) => a[1] - b[1] || cornerOf(b[0]) - cornerOf(a[0])).filter(([t]) => !seen.has(nameOf(t)) && seen.add(nameOf(t)) && clearOf(q.view, r, t) && stout(r, t)).filter((_t, i, l) => i < 6 || i > l.length - 7);
      let best = null;
      const look = (o) => { const by = counts(o.rest, true) ? o.rest.by : 0; if (by > 0.25 * was.rest.by) return; if (!best || by < best.by - 0.002 || (by < best.by + 0.002 && o.time < best.time)) best = { ...o, by }; };
      // (further down with the cutter that is in is the least there is to do: looked at first, it spares the look at all of the others, as none is fetched in less time)
      const downs = [...new Set([low0, deep])].map((low) => ({ low, u: low === low0 ? was : restOn(r, usual, low), more: low === low0 ? 0 : (long(waysOver(r, usual, null, low)) - first) / feedOf(usual) }));
      for (const { low, u, more } of downs) if (low !== low0) look({ low, rest: u.rest, time: more });
      for (const { low, u, more } of downs) {
        if (!counts(u.rest, true)) continue;
        // (one that takes all of it is there: what costs as much to fetch and goes over it slower can't be done sooner)
        for (const [t, p] of others) { if (best && best.by < 0.002 && (more + p >= best.time || (best.strip && more + p >= best.fixed && cover(t) <= cover(best.strip.tool)))) continue; const from = u.end + 0.01, way = long(waysOver(r, t, usual, low, from)); if (way) look({ low, rest: restOn(r, t, low).rest, time: more + p + way / feedOf(t), fixed: more + p, strip: { tool: t, from } }); }
      }
      if (!best) return;
      if (best.low < low0 - 1e-6) lower.deep.add(r);
      lowered.push(r.name);
      if (best.strip) lower.strip.set(r, best.strip);
    }
    /** Where the only cutter of a region leaves less than that beside the jaws, a step in a rounded edge all the same: a ball in its stead that is a little smaller, when all of the region is done with it then, just as
     *  well, and hardly later. No strip, no other cutter: its passes only lie a little closer together */
    function insteadOf(r, usual) {
      const low = lowest();
      if (opts.plain || !usual || !isBall(usual) || usual.named || low < r.lo - usual.diameter / 2) return null;
      const was = restOn(r, usual, low).rest, left = leftIn(r);
      if (!was || counts(was) || was.by < STEP) return null;
      const long = (t) => waysOver(r, t, null, low).reduce((n, p) => { for (let i = 1; i < p.pts.length; i++) n += Math.hypot(...[0, 1, 2].map((a) => p.pts[i][a] - p.pts[i - 1][a])); return n; }, 0) / feedOf(t), most = 1.35 * long(usual) + 0.1, seen = new Set();
      for (const t of balls) {
        if (t.diameter >= usual.diameter || t.diameter < 0.6 * usual.diameter || seen.has(t.diameter) || (levels && !inIt(t)) || !clearOf(q.view, r, t) || !stout(r, t)) continue;
        seen.add(t.diameter);
        const now = restOn(r, t, low).rest;
        if ((!now || now.by < STEP) && left(t) <= left(usual) + 1e-9 && long(t) <= most) return t;
      }
      return null;
    }
    /** what a ball of this size can't get to, as a share of a region */
    function leftIn(r) { r.left ||= new Map(); return (t) => { const k = reachKey(t); if (!r.left.has(k)) r.left.set(k, alone(q.drop, () => outOfBall(r, dropOf(q.drop, t), t.diameter / 2, flatOf(t)))); return r.left.get(k); }; }
    /** how far down it has to get beside what stands there, when that is more than such a cutter is stout enough for; else 0 */
    function tooFar(r, t) {
      const most = THIN * t.diameter + 1e-6;
      if ((r.tall ??= mostOf(r.view.faces.map((f) => f.hi))) - r.lo <= most) return 0;
      r.downs ||= new Map();
      const k = reachKey(t);
      if (!r.downs.has(k)) r.downs.set(k, alone(q.drop, () => downBeside(r, dropOf(q.drop, t), t.diameter / 2, flatOf(t), (x, y, by) => standsBeside(r.view, x, y, by))));
      const deep = r.downs.get(k);
      return deep > most ? deep : 0;
    }
    function stout(r, t) { return !!t.named || !tooFar(r, t); }
    /** The same choice once more without the cutters that are too long and thin there: rather a bigger radius stays in the corners. pick(may) -> {ways}: may(t): is it one to choose from.
     *  A stouter one has to get to about as much of it: in a groove or on a fillet that none goes into it is no choice. Then the ones that only bend; those that would break never
     *  -> {ways, long: {tool, deep}: the one that is too thin and how far down it would have to get, bends: one that bends is in it} */
    function sturdy(r, pick) {
      const first = pick(() => true), long = first.ways.find((t) => t && !stout(r, t));
      if (!long) return first;
      const left = leftIn(r), missed = (w) => (w.ways[0] ? left(w.ways[w.ways.length - 1]) : 2), least = missed(first), o = { tool: long, deep: tooFar(r, long) };
      const again = pick((t) => stout(r, t));
      if (missed(again) <= least + AS_WELL) return { ...again, long: o };
      const bends = pick((t) => stout(r, t) || tooFar(r, t) < 1.5 * THIN * t.diameter), thin = missed(bends) < missed(again) - 0.03 ? bends : again;
      // (nothing gets as far that doesn't break: what gets to most of it)
      return missed(thin) <= Math.max(least + AS_WELL, 0.5) ? { ...thin, long: o, ...(thin === bends ? { bends: true } : {}) } : { ways: [null], time: 0, far: Infinity, long: o };
    }
    /** how low a cutter may go */
    // (round a part that is turned over the first side has cut all that is under this side's way round it: a cutter goes on down there, as far as the jaws let it)
    function lowest(r = null) { return Math.max(round.state === 'cut' && !lower.deep.has(r) ? round.low : opts.bottom - 0.02, opts.jaws ? opts.jaws.top + 0.02 : -Infinity); }
    /** a map of the metal without what the first side has cut away under it */
    function under(m, list) {
      if (!list.some((r) => lower.deep.has(r))) return m;
      for (let j = 0, c = 0; j < m.ny; j++) for (let i = 0; i < m.nx; i++, c++) if (m.part[c] === -Infinity && m.metal[c] > -Infinity && m.metal[c] < opts.below(m.X0 + (i + 0.5) * m.cell, m.Y0 + (j + 0.5) * m.cell) + 0.003) { m.metal[c] = -Infinity; if (m.most[c] < round.z + 0.003) m.most[c] = -Infinity; }
      return m;
    }
    /** a cutter's passes over a region; big: the bigger one before it: what that has done is done, only its corners are left */
    function waysOver(r, t, big, low, from = null) {
      const R = t.diameter / 2, flat = flatOf(t), drop = dropOf(q.drop, t), k = JSON.stringify([t.diameter, flat, low, cusp, big && big.diameter, big && flatOf(big), ...(from === null ? [] : [from])]);
      r.passes ||= new Map();
      if (!r.passes.has(k)) r.passes.set(k, alone(q.drop, () => { const all = big ? waysOver(r, t, null, low) : passesOf(r, drop, R, low, cusp, flat); return big ? afterBall(all, drop, R, big.diameter / 2, from ?? low, flat, { flat: flatOf(big), drop: dropOf(q.drop, big) }, from !== null) : all; }));
      return r.passes.get(k);
    }
    /** the metal that the cuts before the curved faces leave over a region. Null: not known, as one of them can't be made */
    function metalOver(r) {
      const late = (r.outer || r.faces.some((f) => lateVees.has(f.index))) && round.state === 'cut', cutsNow = earlier(late);
      if (cutsNow.some((c) => c.error || !c.tool)) return null;
      const pts = r.faces.flatMap((f) => f.pts), box = { x0: leastOf(pts.map((p) => p[0])) - 0.3, x1: mostOf(pts.map((p) => p[0])) + 0.3, y0: leastOf(pts.map((p) => p[1])) - 0.3, y1: mostOf(pts.map((p) => p[1])) + 0.3 }, m = metalMap(q.view, box, stock, top, cutsNow, q.shelf), id = `${m.id} ${new Sum().map(m.metal)}`;
      if (r.standsFor !== id) { r.standsFor = id; r.stands = new Map(); }
      return m;
    }
    /** V grooves, and edges that a corner rounding cutter has made in part, are the ball's */
    function onlyBalls(r) { return !!veeOf(r) || r.faces.some((f) => shaped.partly.has(f.index)); }
    /** the balls that go over a region, the biggest first: {ways, time}. last: the one that gets everywhere, list: those that may go before it, price(t): minutes to have it */
    function before(r, last, list, price) {
      const left = leftIn(r), bigger = list.filter((t, k) => t.diameter < 0.51 && t.diameter > 1.3 * last.diameter && list.findIndex((o) => o.diameter === t.diameter) === k && left(t) < 0.7);
      // what the end mill or the bigger ball leaves over it comes off in layers. A thin ball takes very many: for one it is looked at place by place how much metal the cuts before leave there
      const m = last.diameter < 0.1 ? metalOver(r) : null, places = (t) => { const k = `over ${reachKey(t)}`; if (!r.stands.has(k)) r.stands.set(k, alone(q.drop, () => overBall(r, dropOf(q.drop, t), t.diameter / 2, flatOf(t), m))); return r.stands.get(k); };
      const layered = (t, prev, long) => { const had = prev && places(prev), low1 = 0.14 * (prev ? cornerOf(prev) : 0), R1 = mat.deep * t.diameter / 2; return long * places(t).reduce((n, [a, h], i) => (h < 0 ? n : n + a * (had && had[i][1] >= 0 ? 0.06 * (1 + Math.min(low1, h) / R1) : (had ? 1.2 : 1) * (1 + Math.max(0.025, h) / R1))), 0) / cover(t) + price(t); };
      const inside = (t, prev, long = 1) => (m ? layered(t, prev, long) : long * (prev ? Math.min(1, 1.4 * left(prev) + 0.06) : 1) * r.area / cover(t) * (1 + (prev ? 0.14 * cornerOf(prev) : 0.025) / (mat.deep * t.diameter / 2)) + price(t));
      let least = { ways: [last], time: inside(last, null) };
      const all = [least], look = (ways, time) => { all.push({ ways, time }); if (time < 0.9 * least.time || (ways.length > least.ways.length && time < least.time - CHANGE)) least = { ways, time }; };
      for (const a of bigger) {
        look([a, last], inside(a, null) + inside(last, a));
        for (const b of bigger) if (b.diameter > 1.3 * a.diameter) look([b, a, last], inside(b, null) + inside(a, b) + inside(last, a));
      }
      const exactly = (t) => { const k = `all ${reachKey(t)}`; if (!r.left.has(k)) r.left.set(k, alone(q.drop, () => outOfBall(r, dropOf(q.drop, t), t.diameter / 2, flatOf(t), 6000))); return r.left.get(k); }, ofBulls = [];
      least = onlyBalls(r) ? least : withBull(r, least, bulls.filter((t) => !levels || inIt(t) || price(t) < least.time), [...new Set([...list, last])].filter((t) => t.diameter < 0.51), { left, exactly, inside, clear: (t) => clearOf(q.view, r, t) && stout(r, t), seen: (ways, time) => ofBulls.push({ ways, time }) });
      // where a thin ball has minutes to do the best few are looked at pass by pass
      if (m && least.time > 4 && !onlyBalls(r)) {
        const low = lowest(), takes = (w) => w.ways.reduce((n, t, k) => { const { long, pieces } = longOf(waysOver(r, t, k ? w.ways[k - 1] : null, low), m, t.diameter / 2, mat.deep * t.diameter / 2); return n + long / feedOf(t) + 0.01 * pieces + price(t); }, 0);
        const soon = (list, n) => [...list].sort((a, b) => a.time - b.time || a.ways.length - b.ways.length).slice(0, n), some = new Set([least, ...soon(all, 2), ...soon(all.filter((w) => w.ways.length < 3), 1), ...soon(ofBulls.filter((w) => w.ways[w.ways.length - 1] === last || exactly(w.ways[w.ways.length - 1]) <= exactly(last) + 1e-9), 2)]);
        for (const w of some) w.looked = takes(w);
        const best = [...some].sort((a, b) => a.looked - b.looked)[0];
        least = { ways: best.ways, time: best.looked };
      }
      return { ...least, time: least.time - least.ways.reduce((n, t) => n + price(t), 0) };
    }
    /** only the ends of a V groove: a bigger small ball goes before the one that gets into its bottom */
    function endsOf(list, last) { return [...list.filter((t) => t.diameter > 2.2 * last.diameter && t.diameter < 0.26).slice(0, 1), last]; }
    function isLate(r) { return (r.outer || r.faces.some((f) => lateVees.has(f.index))) && round.state === 'cut'; }
    /** its cutters, one after the other, where nothing has to be fetched */
    function chainOf(r) { const w = ways ? ways.get(r) : sturdy(r, (may) => ({ ways: chainWith(r, may) })); r.long = w.long || null; return w.ways; }
    function chainWith(r, may) {
      // the biggest ball that gets everywhere, and no bigger than half an inch; else the one that leaves least
      // (what is left beside a sharp inside corner is left by any of them)
      const late = isLate(r), groups = phases[+late].groups, left = leftIn(r);
      let best = null, list = [];
      const clears = balls.filter((b) => clearOf(q.view, r, b)), able = (clears.length ? clears : balls).filter(may);
      list = [...able.filter((b) => b.diameter < 0.51), ...able.filter((b) => b.diameter >= 0.51).reverse()];
      r.thick = clears.length < balls.length;
      best = list.find((t) => left(t) < 0.01) || null;
      if (!best && list.length) { const least = Math.min(...list.map(left)); best = list.find((t) => left(t) < least + 0.03); }
      // a small one only for the corners: one or two bigger balls go over the faces first, where that is done sooner
      return best ? onlyEnds(r) ? endsOf(list, best) : before(r, best, list, (t) => (groups.has(keyOf(t, late)) ? 0 : CHANGE)).ways : [null];
    }
    /** The same for all regions together where some balls have to be fetched: Map(region -> its balls). Of all that get as far those that are done first, all in all, or one that is named for this job.
     *  First each region pays its share of a ball's cost; then each that has to be fetched is tried without, for all that it does. One is looked at after the other, the soonest first: a list has thousands */
    function ballsFor() {
      const all = regions.filter((r) => !(opts.blocked && r.outer && round.state === 'uncut' && round.over > 0.002)), area = all.reduce((n, r) => n + r.area, 0) || 1, gone = new Set(), clear = new Map();
      const kinds = new Map();
      for (const t of balls) { const k = `${t.diameter} ${inIt(t) ? 0 : cost(t)}`; if (!kinds.has(k)) kinds.set(k, []); kinds.get(k).push(t); }
      const heads = thin([...kinds.values()].map((of) => of[0]), (t) => fetch(t) > 0), ofHead = new Map([...kinds.values()].map((of) => [of[0], of]));
      // the first of a size and price whose shank stays clear of the part there
      const clearIn = (r, head) => { if (!clear.has(r)) clear.set(r, new Map()); const known = clear.get(r); if (!known.has(head)) known.set(head, ofHead.get(head).find((t) => clearOf(q.view, r, t)) || null); r.thick ||= known.get(head) !== head; return known.get(head); };
      const wayOf = (r) => sturdy(r, (may) => wayWith(r, may)), wayWith = (r, may) => {
        const left = leftIn(r), price = (t) => (inIt(t) ? 0 : CHANGE + fetch(t) * r.area / area), whole = (t) => (t.named ? 0 : 1e6) + (t.diameter < 0.51 ? 0 : 1e4) + r.area / cover(t) + price(t);
        const sooner = heads.filter((t) => (!gone.has(t.diameter) || !fetch(t)) && may(t)).map((t) => [t, whole(t)]).sort((a, b) => a[1] - b[1]).map(([t]) => t);
        let best = null, far = 0.01;
        for (const h of sooner) { const t = clearIn(r, h); if (t && left(t) < 0.01) { best = t; break; } }
        if (!best) {
          const can = sooner.map((h) => clearIn(r, h)).filter(Boolean), able = can.length ? can : sooner;
          far = Math.min(Infinity, ...able.map(left)) + 0.03;
          best = able.find((t) => left(t) < far) || null;
        }
        if (!best) return { ways: [null], time: 0, far: Infinity };
        const long = 1.5 * r.area / cover(best) * (1 + 0.025 / (mat.deep * best.diameter / 2)) + 1;
        const list = sooner.filter((t) => t.diameter > 1.3 * best.diameter && t.diameter < 0.51 && price(t) < long).map((h) => clearIn(r, h)).filter(Boolean).sort((a, b) => b.diameter - a.diameter || price(a) - price(b));
        if (onlyEnds(r)) return { ways: endsOf(list, best), time: r.area / cover(best), far: left(best) };
        return { ...before(r, best, list, price), far: left(best) };
      };
      const plan = () => new Map(all.map((r) => [r, wayOf(r)])), used = (p) => new Set([...p.values()].flatMap((w) => w.ways).filter(Boolean)), total = (p) => [...p.values()].reduce((n, w) => n + w.time, 0) + [...used(p)].reduce((n, t) => n + (inIt(t) ? 0 : cost(t)), 0);
      let now = plan();
      for (let more = true; more;) {
        more = false;
        for (const t of [...used(now)].filter((t) => fetch(t) > 0 && !t.named).sort((a, b) => a.diameter - b.diameter || a.tool - b.tool)) {
          gone.add(t.diameter);
          const next = plan();
          // (as exact as before, in every region, and with none that bends where there was a stouter one)
          if ([...next].every(([r, w]) => w.ways[0] && (!w.bends || now.get(r).bends) && (w.far < 0.01 || w.far <= now.get(r).far + 1e-9)) && total(next) < total(now) - 0.05) { now = next; more = true; break; }
          gone.delete(t.diameter);
        }
      }
      return now;
    }
    const ways = levels ? ballsFor() : null, chained = new Map(), timesDown = (o) => Math.floor(o.deep / o.tool.diameter + 0.01);
    for (const [i, r] of regions.entries()) {
      say(0.48 + 0.1 * i / regions.length, CURVED);
      if (opts.blocked && r.outer && round.state === 'uncut' && round.over > 0.002) continue;
      const late = isLate(r), groups = phases[+late].groups, chain = [...chainOf(r)];
      chained.set(r, [...chain]);
      if (chain.length === 1) { const t = insteadOf(r, chain[0]); if (t) chain[0] = t; }
      lowerOn(r, chain[chain.length - 1]);
      if (lower.strip.has(r)) chain.push(lower.strip.get(r).tool);
      chain.forEach((t, k) => {
        const key = keyOf(t, late);
        if (!groups.has(key)) groups.set(key, { key, best: t, regions: [], after: new Map(), why: '' });
        const g = groups.get(key);
        g.regions.push(r);
        if (k) g.after.set(r, keyOf(chain[k - 1], late));
        if (k < chain.length - 1) (r.first ||= new Set()).add(key);
        // (faced only in part: its map of the metal has what is left)
        if (opts.top !== undefined && top > opts.top + 0.002 && !partly('face')) g.why ||= 'The stock still stands over it: FACE the top';
        else if (r.outer && round.state === 'uncut' && round.over > 0.002) g.why ||= 'The stock is still round it: cut the OUTLINE';
      });
    }
    // Where the chamfers of three edges meet a tiny slanted facet is left: no ball is fetched and measured for that alone, a file does it. (One that is asked for by hand, or in the spindle anyway, makes them)
    const facet = (r) => r.name === 'SLOPE' && r.area < 0.002 && r.hi - r.lo < 0.05 && r.faces.length === 1 && !veeOf(r), every = phases.flatMap((p) => [...p.groups.values()]);
    if (every.length && every.every((g) => g.regions.every(facet) && !over[g.key])) {
      const n = every.reduce((k, g) => k + g.regions.length, 0);
      warnings.push(n > 1 ? `The ${n} small corners where chamfers meet stay as the chamfer leaves them: a touch with a file does it` : 'The small corner where chamfers meet stays as the chamfer leaves it: a touch with a file does it');
      for (const p of phases) p.groups.clear();
    }
    for (const { late, groups } of phases) {
      const jobs = [];
      // the bigger ones first
      for (const g of [...groups.values()].sort((a, b) => (b.best ? cornerOf(b.best) : 0) - (a.best ? cornerOf(a.best) : 0))) {
        const names = new Set(g.regions.map((r) => r.name)), n = g.regions.reduce((k, r) => k + r.faces.length, 0), many = n > 1 ? 'S' : '';
        const name = names.size > 1 || names.has('CURVE') ? `${n} CURVED FACE${many}` : names.has('ROUND') ? `${g.regions.every((r) => r.bevel) ? 'BEVELLED' : 'ROUNDED'} EDGES, ${n} FACE${many}` : names.has('HOLLOW') ? `${n} HOLLOW${many}` : `${n} SLOPE${many}`, vs = g.regions.map(veeOf), vee = vs.every((q) => q && q.title === vs[0].title) ? `${vs[0].title}${vs.length > 1 ? `, ${vs.length} TIMES` : ''}` : '';
        const bull = g.best && !isBall(g.best), c = cut(g.key, () => ({ kind: 'surface', late, use: bull ? 'mill' : 'ball', title: `${bull ? 'CORNER-RADIUS' : 'BALL'} MILL ${vee || name}`, ...choose(g.key, bull ? 'bull' : 'ball', bull ? (t) => bulls.includes(t) : isBall, (t) => (t === g.best ? 0 : 1)) }));
        for (const f of g.regions.flatMap((r) => r.faces)) { if (shaped.hints.has(f.index)) c.notes.add(shaped.hints.get(f.index)); for (const t of shaped.tools.get(f.index) || []) if (!c.choices.includes(t)) c.choices.push(t); }
        const nowhere = () => { for (const r of g.regions) { const [x, y] = r.faces[0].pts[0]; c.at.push({ x, y, from: r.hi + GAP, z: r.lo }); } };
        const long = (g.regions.find((r) => !chained.get(r)[0] && r.long) || {}).long;
        if (long && (!c.tool || !(over[g.key] || {}).tool)) { c.tool = null; c.error = `T${long.tool.tool} has to reach ${timesDown(long)} times its diameter down beside a wall, and breaks there${g.regions.some((r) => r.long && balls.some((t) => stout(r, t))) ? '. A stouter ball end mill doesn\'t get into it: a bigger radius in the part, or a place that is wider or less deep, lets one in' : ': a stouter ball end mill is needed'}`; nowhere(); continue; }
        if (!c.tool) { c.error = 'No ball end mill in the tool table: put [BALL] in its comment on TOOLS'; nowhere(); continue; }
        if (g.why) { c.error = g.why + ', or skip this too'; nowhere(); continue; }
        if (skipped(c.key)) { nowhere(); continue; }
        jobs.push({ g, c });
      }
      if (!jobs.length) continue;
      const before = earlier(late);
      // what is done before must be known to know what still stands here
      if (before.some((c) => c.error || !c.tool)) { for (const { c, g } of jobs) for (const r of g.regions) c.at.push({ x: r.faces[0].pts[0][0], y: r.faces[0].pts[0][1], from: r.hi + GAP, z: r.lo }); continue; }
      const mine = jobs.flatMap(({ g }) => g.regions), low = Math.min(...mine.map((r) => lowest(r)));
      const key = JSON.stringify([late, low, mine.map((r) => [lowest(r), (lower.strip.get(r) || {}).from ?? 0]), clear, top, CHANGE, lightly && machine, machine.rapid, stuff, stock, opts.guard, [...curved], shaped.partly.size ? [...shaped.partly] : 0, jobs.map(({ c, g }) => [c.key, c.tool.diameter, cornerOf(c.tool), feedOf(c.tool), passFor(c.tool, Infinity), g.regions.map((r) => regions.indexOf(r)), g.regions.map((r) => [g.after.get(r), !!(r.first && r.first.has(c.key)), !!r.thick])]), cusp, over['bulk' + +late], skipped('bulk' + +late), mat.deep, mat.step, mat.ramp, table.filter((t) => t.use === 'mill' && t.diameter < 0.76).map((t) => [t.tool, t.use, t.diameter, t.comment, levels ? orderOf(t, inIt(t)) : 0, bars.never('bulk' + +late, t), bars.rather('bulk' + +late, t)])]);
      // (the metal that the cuts before them leave there is all they have to do with those: when it is the same, so are their ways)
      const wide = Math.max(...jobs.map(({ c }) => c.tool.diameter)) + 0.8, pts = jobs.flatMap(({ g }) => g.regions).flatMap((r) => r.faces.flatMap((f) => f.pts)), box = { x0: leastOf(pts.map((p) => p[0])) - wide, x1: mostOf(pts.map((p) => p[0])) + wide, y0: leastOf(pts.map((p) => p[1])) - wide, y1: mostOf(pts.map((p) => p[1])) + wide };
      // what is cut only after them: the other cuts, and the curved faces that wait for the outline
      const then = [...cuts.values()].filter((c) => !before.includes(c) && c.kind !== 'surface' && c.kind !== 'bulk' && !skipped(c.key) && c.tool && !c.error && c.at.length), waits = late ? [] : [...phases[1].groups.values()].flatMap((g) => (skipped(g.key) || !g.best ? [] : g.regions));
      const m = under(metalMap(q.view, box, stock, top, before, q.shelf), jobs.flatMap(({ g }) => g.regions)), id = `${key} ${m.id} ${new Sum().map(m.metal).map(m.most)} ${JSON.stringify([then.map((c) => [c.key, c.tool.diameter, c.at.map((p) => (p.path ? String(new Sum().path(p.path)) : [p.x, p.y, p.z]))]), waits.map((r) => regions.indexOf(r))])}`;
      if (!q.paths.has(id)) { if (q.paths.size > 40) q.paths.clear(); q.paths.set(id, alone(q.drop, work)); }
      const made = q.paths.get(id);
      // (one that finds nothing to do after the bigger one before it, as with too big a tool, is no cut: what stays is that one's then)
      made.at.forEach((r, i) => { const { g } = jobs[i]; if (!r.at.length && !r.error) for (const p of g.regions) if (p.first) p.first.delete(g.after.get(p)); });
      made.at.forEach((r, i) => {
        const { c, g } = jobs[i];
        if (!r.at.length && !r.error) { cuts.delete(c.key); return; }
        for (const q of new Set(g.regions.map(veeOf))) if (q) { const t = typeof q.note === 'function' ? q.note(c.tool.diameter) : q.note; if (t) c.notes.add(t); }
        c.curves = g.regions;
        c.at.push(...r.at);
        if (r.error) c.error = r.error;
        const last = g.regions.filter((p) => !p.first || !p.first.has(c.key)), no = last.length ? last.reduce((n, p) => n + p.area * (table.exact ? leftIn(p)(c.tool) : p.left.get(reachKey(c.tool)) ?? 0), 0) / last.reduce((n, p) => n + p.area, 0) : 0;
        c.ends = last;
        if (!c.skip) for (const p of last) { const o = restOn(p, c.tool, lowest(p)).rest; if (counts(o)) rests.push({ ...o, tool: c.tool.tool }); const foot = leftIn(p)(c.tool) > 0 && alone(q.drop, () => footOf(p, dropOf(q.drop, c.tool), c.tool.diameter / 2, flatOf(c.tool))); if (foot) feet.push(foot); }
        const long = last.map((p) => p.long).filter((o) => o && cornerOf(o.tool) < cornerOf(c.tool) - 1e-6).sort((a, b) => cornerOf(a.tool) - cornerOf(b.tool))[0];
        c.rather = !!long;          // (what its radius leaves there stays on purpose: uncut() in part_check.js)
        if (long) c.notes.add(`a radius of ${size(cornerOf(c.tool))} stays in the deep inside corners: a ball of ${size(long.tool.diameter)} would have to reach ${timesDown(long)} times its diameter down there`);
        c.misses = last.map((p) => [p.faces[0].index, leftIn(p)(c.tool)]);          // (the share of each that nothing gets to)
        if (g.regions.some((p) => lower.strip.has(p) && last.includes(p))) c.notes.add('a strip near the jaws, where the bigger cutter can go no lower');
        else if (g.regions.every((p) => jobs.some((j) => j.c.key === g.after.get(p) && cornerOf(j.c.tool) > 1.1 * cornerOf(c.tool)))) c.notes.add('only the corners that the bigger ball leaves');
        if (no > 0.01) c.notes.add(`${isBall(c.tool) ? 'the ball' : 'it'} doesn't get to ${Math.max(1, Math.round(100 * no))} % of it, in the inside corners: blue in COMPARE`);
        if (top - Math.min(...c.at.map((p) => p.z)) > 4.5 * c.tool.diameter) c.notes.add(`reaches ${size(top - Math.min(...c.at.map((p) => p.z)))} down, over 4 times the tool's diameter`);
        c.notes.add(`ridges under ${opts.mm ? (cusp * 25.4).toFixed(3) : dia(cusp)}`);
      });
      if (made.bulk) {
        // (the tool as this plan has it: what was kept may have it from another list)
        const { pick } = made.bulk, byT = new Map(table.map((t) => [t.tool, t])), mine = (t) => t && byT.get(t.tool);
        const b = cut('bulk' + +late, () => ({ kind: 'bulk', late, use: 'mill', title: 'CLEAR OVER THE CURVES', tool: mine(pick.tool), choices: pick.choices.map(mine) }));
        b.at.push(...made.bulk.at);
        if (made.bulk.error) b.error = made.bulk.error;
        b.layer = made.bulk.layer;
        if (made.bulk.cut) lightCuts(b, made.bulk.cut);
        b.area = slotOf(b.tool, Math.min(b.layer, made.bulk.high));
      }

      /** of the ball's ways over edges that a corner rounding cutter has made: only where that didn't get */
      function leftOver(r, ways, c) { const some = r.faces.map((f) => shaped.partly.get(f.index)); return some.every(Boolean) ? nearOnly(ways, some.flatMap((p) => p.spots), some[0].r + c.tool.diameter / 2 + 0.03) : ways; }
      function work() {
        const out = { at: [], bulk: null }, all = jobs.flatMap(({ g }) => g.regions);
        let done = 0;
        say(0.6, CURVED);
        const okay = (R) => (x, y) => !inWay(x, y, R), why = (R) => (x, y) => inTheWay(inWay(x, y, R)), round1 = (list, R) => ((opts.guard || []).length ? clipped(list, okay(R)) : list);
        const ways = jobs.map(({ g, c }) => g.regions.map((r) => {
          // what a bigger ball has done is done: only its corners are left
          const one = jobs.find((j) => j.c.key === g.after.get(r)), big = one && cornerOf(one.c.tool) > 1.1 * cornerOf(c.tool) ? one.c.tool : null;
          say(0.6 + 0.12 * (done += 1) / all.length, CURVED);
          // (the cutter for a strip has become the one before it, or a bigger one: that has been there)
          if (one && !big && lower.strip.has(r) && !(r.first && r.first.has(c.key))) return [];
          const raw = leftOver(r, onlyEnds(r) ? alone(q.drop, () => restOf(r, m, q.drop, c.tool.diameter / 2, low, cusp)) : waysOver(r, c.tool, big, lowest(r), big && !(r.first && r.first.has(c.key)) && lower.strip.has(r) ? lower.strip.get(r).from : null), c), w = round1(raw, c.tool.diameter / 2);
          if (raw.length && !w.length) w.by = raw.flatMap((p) => p.pts).map((p) => inWay(p[0], p[1], c.tool.diameter / 2)).find(Boolean);
          return w;
        }));
        const least = Math.min(...jobs.map(({ c }) => c.tool.diameter)) / 2, deep = Math.max(...jobs.map(({ c }) => c.tool.diameter)) / 2;
        say(0.72, CURVED);
        done = 0;
        const heap = skipped('bulk' + +late) ? null : bulkOver(ways.flat(2), m, deep, 1.5 * mat.deep * least);
        if (heap) {
          // the biggest cutter that gets nearly all that the smallest one gets: a bigger one never gets more
          const got = new Map(), gets = (t) => { if (!got.has(t.diameter)) got.set(t.diameter, getsOf(heap, m, t.diameter)); return got.get(t.diameter); };
          const fits = (t) => t.diameter < 0.76, sizes = table.filter((t) => t.use === 'mill' && fits(t)).sort((p, r) => p.diameter - r.diameter || (levels ? orderOf(p, inIt(p)) - orderOf(r, inIt(r)) : 0)).filter((t, i, l) => !i || t.diameter > l[i - 1].diameter + 1e-6);
          let most = 0, at = 0, over1 = sizes.length;
          for (; at < sizes.length && !(most = gets(sizes[at])); at++);        // (one too small for the map gets nothing)
          while (over1 - at > 1) { const i = (at + over1) >> 1, n = gets(sizes[i]); if (n > 0.85 * most) { at = i; most = Math.max(most, n); } else over1 = i; }
          const size1 = most ? sizes[at].diameter : 0, pick = choose('bulk' + +late, 'mill', fits, (t) => Math.abs(t.diameter - size1), undefined, (t) => t.diameter <= size1 + 1e-6 && gets(t) > 0.85 * most);
          if (pick.tool && most) {
            const D = pick.tool.diameter;
            out.bulk = { pick, at: [], error: '', layer: mat.deep * D, high: heap.hi - heap.lo };
            try {
              const o = { tool: D, step: mat.step * D, layer: mat.deep * D, stair: Math.max(0.03, mat.deep * least), clear, ramp: mat.ramp, ok: okay(D / 2), why: why(D / 2), low, against }, high = heap.hi - Math.max(heap.lo, low), was = m.metal.slice(), most = m.most.slice();
              const feed = feedFor(pick.tool, top - heap.lo, slotOf(pick.tool, Math.min(o.layer, high))), time = (path) => timed({ path }, feed, SHARES).minutes;
              // what is left over the curves the ball takes in layers
              const ball = jobs[0].c.tool, after = (metal) => { let n = 0; for (let c = 0; c < metal.length; c++) if (heap.mark[c]) n += Math.max(0, metal[c] - heap.keep[c]); return n * m.cell * m.cell / (mat.deep * ball.diameter / 2) / cover(ball); };
              const slow = timed({ path: slowDown(bulkPath(heap, m, o), m, D) }, feed, SHARES), cut = lightly && slow.path && lightOf(pick.tool, high, top - heap.lo);
              let path = slow.path;
              if (cut) {
                const quick = { ...m, metal: was, most };
                let r = null;
                try { r = timed({ path: slowDown(lightBulk(heap, quick, { ...o, ...cut, ring: o.layer, time, after }), quick, D) }, cut.feed, cut.shares); } catch { r = null; }
                if (r && r.path && rough.margin(pick.tool) * r.minutes + after(quick.metal) < slow.minutes + after(m.metal) - 0.05) { path = r.path; m.metal = was; m.most = most; out.bulk.cut = cut; }
              }
              if (path) { const first = path.find((p) => p.x !== undefined); out.bulk.at.push({ x: first.x, y: first.y, from: heap.hi, z: leastOf(path.map((p) => p.z ?? Infinity)), path }); } else out.bulk = null;
            } catch (e) { out.bulk.error = `It can't be worked out: ${e.message}`; out.bulk.at.push({ x: pts[0][0], y: pts[0][1], from: heap.hi, z: heap.lo }); }
          }
        }
        // is what stands in a square of the map taken by what comes after the k-th region of the i-th of them?
        const squares = new Map(), onIt = (p, s) => { if (!squares.has(p)) squares.set(p, squaresOf(p, m)); return squares.get(p)[s] === 1; };
        let gone = null;
        const taken = (i, k) => { const next = [...new Set([...jobs[i].g.regions.slice(k + 1), ...jobs.slice(i + 1).flatMap(({ g }) => g.regions), ...waits])].filter((p) => p !== jobs[i].g.regions[k]); return (s) => next.some((p) => onIt(p, s)) || (gone ||= metalMap(q.view, box, stock, top, [...before, ...then], q.shelf).metal)[s] < m.part[s] + 0.003; };
        jobs.forEach(({ g, c }, i) => {
          const R = c.tool.diameter / 2, r = { at: [], error: '' }, some = ways[i].some((w) => w.length);
          g.regions.forEach((p, k) => {
            const spot = { x: p.faces[0].pts[0][0], y: p.faces[0].pts[0][1], from: p.hi + GAP, z: p.lo };
            say(0.8 + 0.12 * (done += 1) / all.length, CURVED);
            if (onlyEnds(p)) ways[i][k] = round1(restOf(p, m, q.drop, R, low, cusp, R, taken(i, k)), R);          // (after the bigger ball)
            // (the bigger ball got everywhere: this one, the last, still takes what stands all the same, as beside a wall where no pass goes)
            const nothing = !ways[i][k].length && g.after.has(p) && !onlyEnds(p) && !(p.first && p.first.has(c.key));
            if (!nothing && !ways[i][k].length && (g.after.has(p) || onlyEnds(p) || p.faces.every((f) => shaped.partly.has(f.index)))) return;               // the bigger ball, or the pointed cutter, got everywhere
            if (!nothing && !ways[i][k].length) { const { by } = ways[i][k]; if (!by || !some) { r.at.push(spot); r.error ||= by ? inTheWay(by) : `No ball end mill gets to it from here${p.thick ? ': the shank of a thin enough one would hit the part' : ': the part is over it, or it lies lower than a cutter may go'}`; } return; }
            try {
              const o = { R, deep: mat.deep * R, edge: passFor(c.tool, Infinity), clear, ramp: isBall(c.tool) ? 3 * mat.ramp : mat.ramp, drop: dropOf(q.drop, c.tool), flat: flatOf(c.tool), ok: okay(R), why: why(R), low, cusp, against, feed: feedOf(c.tool), rapid: machine && machine.rapid }, path = nothing ? [] : surfacePath(ways[i][k], m, o), rest = (p.first && p.first.has(c.key)) ? [] : round1(leftOver(p, restOf(p, m, dropOf(q.drop, c.tool), R, low, cusp, cornerOf(c.tool), taken(i, k)), c), R);
              if (rest.length) path.push(...surfacePath(rest, m, o)); else if (nothing) return;
              const first = path.find((n) => n.x !== undefined);
              r.at.push({ x: first.x, y: first.y, from: p.hi + GAP, z: leastOf(path.map((n) => n.z ?? Infinity)), path });
            } catch (e) { r.at.push(spot); r.error ||= `It can't be worked out: ${e.message}`; }
          });
          out.at.push(r);
        });
        return out;
      }
    }
  }

  /** letters and lines in flat faces */
  function engravings() {
    // the metal over a pocket's floor is gone under a circle, also close to a wall, when its cutter stood somewhere so that it covered all of the
    // circle: so not in a corner too small for that cutter
    const gone = ({ p, r: R }, x, y, r) => {
      if (!clearedUnder(p, 0, x, y, r)) return false;
      const d = (a, b) => distance(p.walls, x + a, y + b), far = d(0, 0), e = 1e-4;
      if (far >= R) return true;
      const [u, v] = [d(e, 0) - d(-e, 0), d(0, e) - d(0, -e)], k = (R - far) / (Math.hypot(u, v) || 1);
      return d(u * k, v * k) >= R - 2e-4 || [1, 0.7, 0.4].some((t) => Array.from({ length: 24 }, (_v, i) => i * Math.PI / 12).some((a) => d(t * (R - r) * Math.cos(a), t * (R - r) * Math.sin(a)) >= R - 2e-4));
    };
    // how high metal stands there: that floor, or the one of a round pocket, which is a hole
    const low = (x, y, r) => Math.min(top, ...cleared.filter((q) => gone(q, x, y, r + q.left)).map((q) => q.p.z), ...jobs.filter((j) => j.l && j.milled && !skipped(j.key) && Math.hypot(x - j.at.x, y - j.at.y) + r <= j.l.r + 1e-3).map((j) => j.l.bottom));
    const used = new Set([...cuts.values()].filter((c) => c.tool && !skipped(c.key)).map((c) => c.tool.tool));
    const marks = opts.marks || [], of = { table: table.filter((t) => t.use !== 'chamfer' || !insertOf(t) || insertOf(t).center || !insertOf(t).said), over, used, deep: mat.deep, against, near: levels ? (list, best, as) => near(list, best, as, (t) => used.has(t.tool)) : null, top, high: opts.top === undefined ? 0 : top - opts.top, clear, low, stock: opts.stock, jaws: opts.jaws, guard: opts.guard, size };
    const carved = carveCuts(marks.filter((m) => m.kind === 'carve'), { ...of, table: table.filter((t) => !bars.never('hollow', t)), mat, skipped, change: CHANGE, cost, feed: (t, d = t.diameter) => speeds(mat, 'mill', d, t, limit, spindle).feed });
    for (const { notes, ...c } of [...engraveCuts(marks.filter((m) => m.kind !== 'carve'), of), ...carved]) {
      const e = cut(c.key, () => ({ kind: 'engrave', use: 'mill', ...c }));
      e.at = c.at;
      for (const t of notes) e.notes.add(t);
    }
    // slots that are wider under their mouth (part_undercut.js): when the mouths are cut, and the holes that such a cutter goes down in
    const drilled = jobs.filter((j) => j.l && !j.milled && !j.drilled && !skipped(j.key) && drillFor(j.d).tool), lower = (x, y, r) => Math.min(low(x, y, r), ...drilled.filter((j) => Math.hypot(x - j.at.x, y - j.at.y) + r <= j.d / 2 + 1e-3).map((j) => j.l.bottom));
    for (const { notes, ...c } of opts.undercuts ? opts.undercuts({ ...of, mm: opts.mm, barred: (key, t) => bars.never(key, t) || bars.rather(key, t), low: lower, had: JSON.stringify([...cuts.values()].filter((c) => c.tool && !c.error && !skipped(c.key)).map((c) => [c.key, c.tool.tool, c.tool.diameter, ...c.at.map((p) => (p.path ? String(new Sum().path(p.path)) : [p.x, p.y, p.z]))])), round: partly('outline') ? { ...round, state: 'uncut' } : round, stands: opts.stands, skipped, where, bite: (t) => 0.3 * mat.deep * t.diameter, feed: (t, use, area) => speeds(mat, use, t.diameter, t, limit, spindle, 0, area).feed, change: (t) => (used.has(t.tool) ? 0 : cost(t)), fetch: levels ? (t) => (used.has(t.tool) ? 0 : fetchOf(t, opts.machine)) : null }) : []) Object.assign(cut(c.key, () => c), { notes: new Set(notes) });
  }

  /** the stock over the part, off first */
  function face() {
    if (!(off > 0.002)) return;
    const own1 = over.face && over.face.tool, s = opts.stock, all = opts.plate && opts.plate.settle([...cuts.values()], clear), stock = all ? all.stock : { x0: s.min[0], y0: s.min[1], x1: s.max[0], y1: s.max[1] }, box = all ? all.box : opts.outline ? opts.outline.box : stock;
    // the smallest face mill that takes it in one pass, and none over 3 in where that is not enough; else the biggest end mill
    const wide = Math.min(3, 1.3 * Math.min(stock.x1 - stock.x0, stock.y1 - stock.y0));
    const overIt = (t) => (stock.x1 - stock.x0 + t.diameter) * Math.ceil((stock.y1 - stock.y0) / (0.7 * t.diameter)) * Math.ceil(off / Math.min(0.1, 0.3 * mat.deep * t.diameter)) / speeds(mat, 'face', t.diameter, t, limit, spindle).feed;
    const least = (t) => (t.use !== 'face' ? 100 - t.diameter + (inserted(t) && opts.half ? 1e3 : 0) : t.diameter >= wide - 1e-3 ? t.diameter - wide : 10 + wide - t.diameter);
    const c = cut('face', () => ({ kind: 'face', use: 'face', ...choose('face', 'face', () => true, least, (t) => t.use === 'mill' || (clears(t) && !partly('face')), (t, b) => t.use === b.use || b.use !== 'face', (t) => overIt(t)) })), flat = (t) => t.use === 'face' || inserted(t);       // (thin layers: not the feed of a pocket)
    // round a part in a big block only as far as the other cuts reach; a face mill can't go down into the metal
    const others = [...cuts.values()].filter((q) => q !== c && q.tool && !skipped(q.key));
    // (as far as they are planned to go: the metal round that still stands as high as the stock)
    const far = () => { const b = (opts.outline || {}).box, r = b && reachOf(others, clear), n = r ? Math.max(b.x0 - r.x0, r.x1 - b.x1, b.y0 - r.y0, r.y1 - b.y1) + 0.02 : 0; return Number.isFinite(n) ? n : 0; };
    const margin = () => (all && all.margin && c.tool && !flat(c.tool) ? all.margin : round.big && round.state !== 'earlier' && c.tool && !flat(c.tool) ? Math.max(0.1, far(), ...others.map((q) => (byPath(q) ? 1.4 * q.tool.diameter + 0.03 : q.tool.diameter / 2 + 0.15))) : null);
    const guard = (all && all.guard) || opts.guard || [], mills = guard.length && !(over.face && over.face.tool && !(partly('face') && c.tool && c.tool.use !== 'mill')) && c.tool ? c.choices.filter((t) => t.use === 'mill').sort((p, r) => r.diameter - p.diameter).filter((t, i, l) => !i || t.diameter < l[i - 1].diameter - 1e-6) : [];
    if (levels) mills.splice(0, mills.length, ...byOrder(mills));
    const flatOf = (t) => ({ tool: t.diameter, ...(inserted(t) ? { flat: limitsOf(t).flat } : {}) }), share = (region, t) => (overAll(region, flatOf(t)) || { wide: 0.7 * t.diameter }).wide;
    const layer1 = () => Math.min(0.1, 0.3 * mat.deep * c.tool.diameter, inserted(c.tool) ? layerOf(c.tool) : Infinity);
    const wayOver = (region) => looked(c.tool, facePath(region, { ...flatOf(c.tool), from: s.max[2], z: opts.top, layer: layer1(), ramp: mat.ramp, clear, guard: partly('face') ? [] : guard, against }), s.max[2], stock);
    settleFace();
    // a face mill takes all of the block, and the clamps with it: then the biggest end mill that has room between them
    if (mills.length && partly('face')) c.tool = mills.find((t) => t.diameter > 0.3 && t.diameter < 1.01 && [...cuts.values()].some((q) => q !== c && q.tool === t && !skipped(q.key))) || mills.find((t) => t.diameter < 1.01) || mills[0];
    if (mills.length && facing && !partly('face')) { if (![c.tool, ...mills].some((t) => { c.tool = t; try { wayOver(faceRegion(box, stock, margin(), t.diameter)); return true; } catch { return false; } })) c.tool = mills[0]; }
    if (guard.length) round.margin = margin() || 0;
    if (c.tool && partly('face') && facing && flat(c.tool)) c.error = 'Between the clamps only an end mill has room, and there is none in the tool table';
    const q = faceRegion(box, stock, margin(), c.tool ? c.tool.diameter : 0.5);
    c.title = `FACE ${size(q.x1 - q.x0)} × ${size(q.y1 - q.y0)}, ${size(off)} OFF`;
    c.at.push({ x: q.x0, y: q.y0, from: s.max[2], z: opts.top });
    c.once = !!all;
    if (!facing && !partly('face')) return;
    if (!c.tool) { c.error = 'No end mill or face mill in the tool table'; return; }
    if (opts.jaws && opts.jaws.top > opts.top - 0.01) { c.error = 'The vise jaws stand as high as the part'; return; }
    if (round.big && round.state === 'earlier' && s.min[2] > opts.bottom - 0.05) c.notes.add('this cuts the part loose from its block: hold the part itself');
    c.notes.add(`the stock's top is at Z${size(s.max[2])} in this program: set Z by that`);
    if (inserted(c.tool)) c.notes.add('it comes in from beside the block: nothing cuts at its middle');
    c.layer = layer1();
    c.area = share(q, c.tool) * Math.min(c.layer, off);
    try {
      const path = wayOver(q);
      Object.assign(c.at[0], { path, x: path[0].x, y: path[0].y });
      if (partly('face')) c.error = c.error || cutShort([c], { stock: s, from: s.max[2], clear, ramp: mat.ramp, guard });
    } catch (e) { c.error = `The top can't be faced: ${e.message}`; }
    /** a cutter with inserts goes over all of the block, an end mill only round the part, or between the clamps: whichever is done sooner. And where no face mill takes all of it in one pass, the one
     *  that is done soonest: a big one turns slowly, and then the spindle has little strength: 0.9 hp of its 5 at 1000 a minute, and twice that with one half as wide */
    function settleFace() {
      const mine = c.tool, other = !own1 && mine && inserted(mine) && c.choices.filter((t) => t.use === 'mill').sort((a, b) => b.diameter - a.diameter)[0];
      if (!facing) return;
      if (!own1 && mine && mine.use === 'face' && mine.diameter < 1.3 * Math.min(stock.x1 - stock.x0, stock.y1 - stock.y0) - 1e-3 && !partly('face')) {
        const all1 = c.choices.filter((t) => t.use === 'face' && t.diameter < mine.diameter + 1e-6).map((t) => ({ t, minutes: takes(t) })), best = all1.reduce((a, b) => (b.minutes < a.minutes - 0.1 ? b : a), { t: mine, minutes: takes(mine) });
        c.tool = best.t;
        return;
      }
      if (!other) return;
      const [a, b] = without('insert') ? [1, 0] : [mine, other].map(takes);
      c.tool = a <= b && a < Infinity ? mine : other;
      function takes(t) {
        c.tool = t;
        try { return minutesOf(wayOver(faceRegion(box, stock, margin(), t.diameter)), speeds(mat, 'face', t.diameter, t, limit, spindle, off, share(faceRegion(box, stock, margin(), t.diameter), t) * Math.min(layer1(), off)).feed, SHARES, machine) + change(t, c); } catch { return Infinity; }
      }
    }
  }
}

/** a hole hardly wider than its end mill: down the middle a bite at a time, then round the wall */
function tightBore(x, y, from, z, d, tool, clear, pass) {
  const moves = [], go = pen(moves), r = (d - tool) / 2;
  go.over(x, y);
  go.up(from);
  for (let at = from; at > z + 1e-9;) {
    const to = at - 0.5 * tool < z + 0.1 * tool ? z : at - 0.5 * tool;
    if (at < from) { go.up(from); go.up(at + 0.02); }                // out for the chips
    go.down(to);
    at = to;
  }
  for (const h of layersOf(from, z, pass)) {
    if (go.z !== h) go.up(h);
    go.line(x + r, y, 'wall');
    go.along({ cx: x, cy: y, r, a0: 0, sw: 2 * Math.PI }, 'wall');
    go.line(x, y, 'wall');
  }
  go.up(clear);
  return moves;
}

/** How a hole of size d is opened from a drilled one of size p with a smaller end mill: from radius r0 out to rr in half
 *  circles, fin left for the wall, and as deep at a time (layer) that a tooth takes no more metal than in a pocket */
export function opening(mat, tool, d, p) {
  const D = tool.diameter, rf = (d - D) / 2, fin = rf > 0.03 ? 0.008 : 0, rr = rf - fin;
  const r0 = Math.max(0, Math.min(rr, (p - D) / 2 - 0.005)), halves = Math.max(1, Math.ceil(2 * (rr - r0) / (0.15 * D) - 1e-6));
  const bite = Math.min(2 * (rr - r0) / halves, (d - p) / 2);
  return { r0, rr, rf, fin, halves, layer: Math.min(passFor(tool, 1.5 * D), mat.deep * mat.step * D * D / Math.max(bite, 0.02 * D)) };
}

/** do the ways of two cuts come so near to each other that their cutters reach the same places? By squares, a little further than that */
function goBeside(a, b) {
  const wide = (a.tool.diameter + b.tool.diameter) / 2, cell = Math.max(0.05, wide / 3), near = Math.ceil(wide / cell), squares = (c, each) => { let was = NaN; for (const p of c.at) if (p.path) follow(p.path, (m) => { const i = Math.floor(m.x / cell), j = Math.floor(m.y / cell), k = i * 65536 + j; if (m.g && k !== was) { was = k; each(i, j); } }, cell); };
  const has = new Set();
  squares(b, (i, j) => has.add(i * 65536 + j));
  let found = false;
  squares(a, (i, j) => { for (let s = -near; s <= near && !found; s++) for (let t = -near; t <= near; t++) if (has.has((i + s) * 65536 + j + t)) { found = true; break; } });
  return found;
}

/** the holes in a short order: nearest first, then crossings taken out */
export function shortest(at, from = [0, 0]) {
  const left = [...at], out = [];
  let [x, y] = from;
  while (left.length) {
    let best = 0;
    for (let i = 1; i < left.length; i++) if (Math.hypot(left[i].x - x, left[i].y - y) < Math.hypot(left[best].x - x, left[best].y - y) - 1e-9) best = i;
    const [p] = left.splice(best, 1);
    out.push(p);
    [x, y] = [p.x, p.y];
  }
  const d = (a, b) => (a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0);
  const start = { x: from[0], y: from[1] };
  for (let again = out.length < 400, turns = 0; again && turns < 30; turns++) {
    again = false;
    for (let i = 0; i < out.length - 1; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const a = i ? out[i - 1] : start;
        if (d(a, out[j]) + d(out[i], out[j + 1]) < d(a, out[i]) + d(out[j], out[j + 1]) - 1e-9) {
          out.splice(i, j - i + 1, ...out.slice(i, j + 1).reverse());
          again = true;
        }
      }
    }
  }
  return out;
}
