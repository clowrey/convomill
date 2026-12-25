// tool_comment.js - what a tool is, from its line in the tool table: parseToolCommentProfile(comment, diameter). Its shape, point, corner radius and neck, from a tag such as
// [BALL] or [DRILL 118], or from its words. For the planner and for the Tools page (tools.js).
import { roundShape } from './tool_forms.js';

export const PROFILE_TAG_RE = /^\[\s*(FLAT|BALL|BULL|CHAMFER|DRILL|T-?SLOT)(?:\s+([^\]]*))?\s*\]\s*(.*)$/i;
const NUM_LIT_SRC = '[+-]?(?:\\d+\\.?\\d*|\\.\\d+)';
const DEG_RE = /(\d+(?:\.\d+)?)\s*(?:-?\s*deg\b|°)/i;
export const FLUTES_RE = /\[FLUTES\s+(\d{1,2})\]/i;

export function fluteCount(comment) {
  const text = String(comment || '');
  const m = text.match(FLUTES_RE) || text.match(/(?<![\d./])\b(\d{1,2})\s*-?\s*(?:flutes?|inserts?)\b/i);
  return m && +m[1] >= 1 && +m[1] <= 12 ? +m[1] : 0;
}

export function nonNegNum(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** a dovetail cutter's angle over its end, from its words; 0: they say none, or it is no such cutter */
const dovetailAngle = (raw) => { const a = /dovetail/i.test(raw) ? nonNegNum((raw.match(DEG_RE) || [])[1]) : 0; return a >= 30 && a <= 80 ? a : 0; };

export function parseToolCommentProfile(comment, diameter = 0) {
  const dia = nonNegNum(diameter);
  const raw = String(comment ?? '').trim().replace(/^;+\s*/, '');
  let shape = 'flat';
  let tip_angle = 0;
  let tip_dia = 0;
  let corner_radius = 0;
  let head_height = 0;
  let neck_dia = 0;
  let explicit = false;
  let cleanComment = raw;

  const mTag = raw.match(PROFILE_TAG_RE);
  if (mTag) {
    explicit = true;
    const tag = mTag[1].toUpperCase().replace('-', '');
    const args = String(mTag[2] || '').trim();
    cleanComment = String(mTag[3] || '').trim();
    if (tag === 'FLAT') {
      shape = 'flat';
    } else if (tag === 'BALL') {
      shape = 'ball';
    } else if (tag === 'BULL') {
      shape = 'bull';
      const mR = args.match(new RegExp(`(?:R\\s*|^\\s*)(${NUM_LIT_SRC})`, 'i'));
      if (mR) corner_radius = nonNegNum(mR[1]);
    } else if (tag === 'CHAMFER') {
      shape = 'chamfer';
      tip_angle = 90;
      const mT = args.match(new RegExp(`\\bT\\s*(${NUM_LIT_SRC})`, 'i'));
      let argsWoT = args;
      if (mT) {
        tip_dia = nonNegNum(mT[1]);
        argsWoT = args.slice(0, mT.index) + ' ' + args.slice(mT.index + mT[0].length);
      }
      const mA = argsWoT.match(new RegExp(`(?:^|\\s)(?:A\\s*)?(${NUM_LIT_SRC})(?:\\s*(?:deg|°))?(?=\\s|$)`, 'i'));
      if (mA) {
        const ang = nonNegNum(mA[1]);
        if (ang >= 10 && ang <= 175) tip_angle = ang;
      }
    } else if (tag === 'DRILL') {
      shape = 'drill';
      tip_angle = 118;
      const mA = args.match(new RegExp(`(?:^|\\s)(?:A\\s*)?(${NUM_LIT_SRC})(?:\\s*(?:deg|°))?(?=\\s|$)`, 'i'));
      if (mA) {
        const ang = nonNegNum(mA[1]);
        if (ang >= 10 && ang <= 175) tip_angle = ang;
      }
    } else if (tag === 'TSLOT') {
      shape = 'tslot';
      const mH = args.match(new RegExp(`\\bH\\s*(${NUM_LIT_SRC})`, 'i'));
      if (mH) head_height = nonNegNum(mH[1]);
      const mN = args.match(new RegExp(`\\bN\\s*(${NUM_LIT_SRC})`, 'i'));
      if (mN) neck_dia = nonNegNum(mN[1]);
      tip_angle = dovetailAngle(raw);
    }
  } else {
    const low = raw.toLowerCase(), round = roundShape(raw, dia);
    if (round) {
      shape = 'round';
      [corner_radius, tip_dia, head_height] = [round.r, round.small, round.straight];
    } else if (low.includes('ball')) {
      shape = 'ball';
    } else if (low.includes('bull') || low.includes('corner rad')) {
      shape = 'bull';
      const mR = raw.match(/(?<![a-z0-9])R\s*(\d*\.\d+|\d+\.\d*)/i)
        || raw.match(/corner\s*rad(?:ius)?\s*[:=]?\s*(\d+(?:\.\d*)?|\.\d+)/i);
      if (mR) corner_radius = nonNegNum(mR[1]);
    } else if (/\bengrav(?:er|ing)/.test(low) && (DEG_RE.test(raw) || !/end\s*-?\s*mill/.test(low))) {
      // a pointed one, 60 degrees when nothing is said; "0.005 tip" is the flat at its point
      shape = 'chamfer';
      const ang = nonNegNum((raw.match(DEG_RE) || [])[1]);
      tip_angle = ang >= 10 && ang <= 175 ? ang : 60;
      tip_dia = nonNegNum((raw.match(/(\d*\.\d+)\s*(?:in\b|")?\s*(?:flat\s*)?tip\b/i) || raw.match(/\btip\s*(\d*\.\d+)/i) || [])[1]);
    } else if (low.includes('chamfer') || low.includes('countersink') || low.includes('spot') || low.includes('v-bit')) {
      shape = 'chamfer';
      tip_angle = 90;
      const mDeg = raw.match(DEG_RE);
      if (mDeg) {
        const ang = nonNegNum(mDeg[1]);
        if (ang >= 10 && ang <= 175) tip_angle = ang;
      }
    } else if (/t-?slot|key\s?-?seat|dovetail|slitting|thread mill|woodruff/.test(low)) {
      shape = 'tslot';
      tip_angle = dovetailAngle(raw);
    } else if (low.includes('drill')) {
      shape = 'drill';
      tip_angle = 118;
      const mDeg = raw.match(DEG_RE);
      if (mDeg) {
        const ang = nonNegNum(mDeg[1]);
        if (ang >= 10 && ang <= 175) tip_angle = ang;
      }
    }
  }

  return {
    shape,
    flutes: fluteCount(raw),
    diameter: dia,
    tip_angle,
    tip_dia,
    corner_radius,
    head_height,
    neck_dia,
    explicit,
    cleanComment,
    // (a thread mill has the shape of a T-slot cutter, and cuts no ledge: also one whose head somebody has given in brackets)
    ...(shape === 'tslot' && /thread\s*-?\s*mill/i.test(raw) ? { from: 'thread' } : {}),
  };
}
