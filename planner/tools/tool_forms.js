// tool_forms.js - cutters that give a shape in one pass, read from their words in the tool table: a corner rounding cutter's
// radius and how wide its small end is, a roughing end mill, saws, step drills. Only words here: part_forms.js cuts with them.
// Lengths come out in inches, as the tool table has them. tool_forms.py reads the same for the service.

const NUM = String.raw`(\d+[\s-]+\d+/\d+|\d+/\d+|\d*\.\d+|\d+)`, UNIT = String.raw`\s*(mm\b|millimet(?:er|re)s?\b|in\b|inch(?:es)?\b|["\u2033])?`;
const ROUND = /corner\s*-?\s*round|(?:\brounding|\bround)\s*-?\s*over|\bedge\s*-?\s*rounding|\bconcave\b|quarter\s*-?\s*(?:round|circle)/;
const has = (...parts) => new RegExp(parts.join(''), 'i');
// "1/8 R", "R3", "3 mm radius", "radius 1/8", and last "1/8 corner rounding"
const RADIUS = [has(String.raw`(?<![\w./-])`, NUM, UNIT, String.raw`[\s-]*(?:R\b|rad(?:ius)?\b)`), has(String.raw`\bR\s*[=:]?\s*`, NUM, UNIT), has(String.raw`\brad(?:ius)?\s*(?:of|[=:])?\s*`, NUM, UNIT),
  has(String.raw`(?<![\w./-])`, NUM, UNIT, String.raw`\s*(?:corner\s*-?\s*round|(?:rounding|round)\s*-?\s*over|concave)`)];
// its narrow end, that goes beside the edge
const END = String.raw`(?:pilot|small\s+(?:end|dia(?:meter)?)|end\s+dia(?:meter)?|tip)`;
const SMALL = [has(String.raw`(?<![\w./-])`, NUM, UNIT, String.raw`\s*(?:dia(?:meter)?\s+)?`, END, String.raw`\b`), has(String.raw`\b`, END, String.raw`(?:\s+dia(?:meter)?)?\s*(?:of|[=:])?\s*[\u2300\u00d8]?\s*`, NUM, UNIT)];
const PILOT = [has(String.raw`(?<![\w./-])`, NUM, UNIT, String.raw`\s*(?:dia(?:meter)?\s+)?pilot\b`), has(String.raw`\bpilot(?:\s+dia(?:meter)?)?\s*(?:of|[=:])?\s*`, NUM, UNIT)];
// from its end up to the wide shoulder over the round: the radius, and what is straight under it
const HIGH = [has(String.raw`(?<![\w./-])`, NUM, UNIT, String.raw`\s*(?:up\s+)?to\s+(?:the\s+|its\s+)?shoulder\b`), has(String.raw`\bshoulder\s*(?:at|[=:])?\s*`, NUM, UNIT)];

const known = new Map();
const value = (n) => n.trim().split(/[\s-]+/).reduce((s, p) => { const [a, b] = p.split('/'); return s + (b ? a / b : +a); }, 0);
/** the first of these that is said, in inches, and the words without it: a number that can't be inches in a tool this wide (most) is millimetres */
function find(list, text, most) {
  for (const re of list) {
    const m = text.match(re);
    if (!m) continue;
    const v = value(m[1]), mm = m[2] ? /^m/i.test(m[2]) : !m[1].includes('/') && v > most;
    if (v > 0 && Number.isFinite(v)) return [mm ? v / 25.4 : v, `${text.slice(0, m.index)} , ${text.slice(m.index + m[0].length)}`];
  }
  return [0, text];
}

/**
 * What the words say of a corner rounding cutter: null when it is none, else {r: its radius, small: how wide its narrow end is, straight: how
 * far up from there the round begins, wide: the cutter's, said: {r, small, high: is it in the words}, back: it cuts from underneath, bad: they can't be true}
 */
export function roundIn(comment, diameter) {
  const text = String(comment || ''), D = Number(diameter) || 0, key = `${D}|${text}`;
  if (known.has(key)) return known.get(key);
  let q = null;
  if (ROUND.test(text.toLowerCase())) {
    const [r, rest] = find(RADIUS, text.replace(/^[;\s]*\[[^\]]*\]/, ''), D / 2), [high, words] = find(HIGH, rest, 2 * D), [small] = find(SMALL, words, D);
    const back = /\bback\s*-?\s*(?:side|corner|round|cut)|\bbottom\s+(?:edge|corner)/i.test(text), bad = (r > 0 && 2 * r > D + 0.002) || (r > 0 && small > 0 && small + 2 * r > D + 0.006) || (high > 0 && r > 0 && high < r - 0.003);
    q = { r, small, straight: high ? Math.max(0, high - r) : 0, wide: D, said: { r: r > 0, small: small > 0, high: high > 0 }, back, bad };
  }
  if (known.size > 5000) known.clear();
  known.set(key, q);
  return q;
}
/** how thick the pilot of a counterbore cutter is, when its words say it ("1/2 counterbore, 17/64 pilot"), else 0 */
export const pilotIn = (tool) => { const D = Number(tool.diameter) || 0, [v] = find(PILOT, String(tool.comment || ''), D); return v > 0.2 * D && v < D ? v : 0; };
/** for a picture of it: a small end that nobody has said is as wide as it can be */
export function roundShape(comment, diameter) {
  // (no such cutter is wider than 2.6 in: then the table is in millimetres, and so is the answer)
  if (diameter > 2.6) { const q = roundShape(comment, diameter / 25.4); return q && { r: q.r * 25.4, small: q.small * 25.4, straight: q.straight * 25.4 }; }
  const q = roundIn(comment, diameter);
  return q && q.r && !q.bad && !q.back ? { r: q.r, small: q.small || Math.max(0, q.wide - 2 * q.r), straight: q.straight } : null;
}

/** the cutter's radius so far over its end */
export function roundAt(q, h) {
  const z = h - q.straight;
  return z <= 0 ? q.small / 2 : z >= q.r ? q.wide / 2 : q.small / 2 + q.r - Math.sqrt(Math.max(0, q.r * q.r - z * z));
}
/** and how far its underside is over its end, so far from its middle */
export function roundOver(q, d) {
  const x = d - q.small / 2;
  return x <= 0 ? 0 : x >= q.r ? q.straight + q.r : q.straight + Math.sqrt(Math.max(0, q.r * q.r - (q.r - x) * (q.r - x)));
}

/** what the planner takes such a cutter for, '' for any other: 'round', 'rougher' (clears metal, finishes nothing), 'undercut' (it cuts with its rim),
 *  'step', 'annular' and 'spotface', which nothing is cut with yet. low: its words in small letters */
export function formUse(low) {
  if (/\bstep(?:ped)?\s*-?\s*(?:drill|bit)s?\b|\bcone\s*-?\s*(?:drill|bit)\b|\bsubland\b/.test(low)) return 'step';
  if (/\bannular\b|\bhole\s*-?\s*saw|\btrepan|\bcore\s*-?\s*drill/.test(low)) return 'annular';
  if (/\bspot\s*-?\s*fac/.test(low)) return 'spotface';
  if (ROUND.test(low)) return 'round';
  if (/\bthread|\btap\b/.test(low)) return '';
  if (/\bwoodruff\b|\bslit(?:ting)?\s*-?\s*saw|\bjewell?er'?s?\s+saw|\bscrew\s*-?\s*slot(?:ting)?\s+(?:saw|cutter)|\bside\s*(?:milling|and\s+face|&\s*face)\b/.test(low)) return 'undercut';
  if (/\bcorn\s*-?\s*cob|\brougher\b|\broughing\b.*\b(?:end\s*-?\s*mills?|cutter|em)\b|\b(?:end\s*-?\s*mills?|em)\b.*\b(?:roughing|serrated|wavy)\b|\b(?:serrated|wavy|hogging)\b.*\bend\s*-?\s*mills?\b/.test(low) && !/\bfinish|\bball\b|\bface\b|\bbull\b/.test(low)) return 'rougher';
  return '';
}
