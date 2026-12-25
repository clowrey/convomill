// canontext.js - print recorded canonical calls the way LinuxCNC's standalone rs274
// (saicanon.cc) prints them:  "%5d " counter, the N column, then FUNC(args).
// All argument formatting lives in FORMATS below: change a line there to change the listing.

import { fmtFixed } from './util.js';

const f4 = (v) => fmtFixed(v, 4);
const f6 = (v) => fmtFixed(v, 6);
const d = (v) => String(Math.trunc(v));
const list4 = (a) => a.map(f4).join(', ');

// name -> (args) => text between the parentheses
export const FORMATS = {
  STRAIGHT_TRAVERSE: (a) => list4(a),
  STRAIGHT_FEED: (a) => list4(a),
  STRAIGHT_PROBE: (a) => list4(a),
  ARC_FEED: (a) => `${f4(a[0])}, ${f4(a[1])}, ${f4(a[2])}, ${f4(a[3])}, ${d(a[4])}, ${f4(a[5])}, ${f4(a[6])}, ${f4(a[7])}, ${f4(a[8])}`,
  RIGID_TAP: (a) => `${f4(a[0])}, ${f4(a[1])}, ${f4(a[2])}`,
  DWELL: (a) => f4(a[0]),
  SET_FEED_RATE: (a) => f4(a[0]),
  SET_FEED_MODE: (a) => `${d(a[0])}, ${d(a[1])}`,
  SET_FEED_REFERENCE: (a) => a[0],
  SET_TRAVERSE_RATE: (a) => f4(a[0]),
  USE_LENGTH_UNITS: (a) => `CANON_UNITS_${a[0]}`,
  SET_G5X_OFFSET: (a) => `${d(a[0])}, ${list4(a.slice(1))}`,
  SET_G92_OFFSET: (a) => list4(a),
  SET_XY_ROTATION: (a) => f4(a[0]),
  USE_TOOL_LENGTH_OFFSET: (a) => `${a.slice(0, 3).map(f4).join(' ')}, ${a.slice(3, 6).map(f4).join(' ')}, ${a.slice(6, 9).map(f4).join(' ')}`,
  SELECT_PLANE: (a) => `CANON_PLANE_${a[0]}`,
  SELECT_TOOL: (a) => d(a[0]),
  CHANGE_TOOL: (a) => d(a[0]),
  CHANGE_TOOL_NUMBER: (a) => d(a[0]),
  SET_SPINDLE_SPEED: (a) => `${d(a[0])}, ${f4(a[1])}`,
  START_SPINDLE_CLOCKWISE: (a) => d(a[0]),
  START_SPINDLE_COUNTERCLOCKWISE: (a) => d(a[0]),
  STOP_SPINDLE_TURNING: (a) => d(a[0]),
  SET_SPINDLE_MODE: (a) => `${d(a[0])} ${f4(a[1])}`,
  ORIENT_SPINDLE: (a) => `${d(a[0])}, ${f4(a[1])}, ${d(a[2])}`,
  WAIT_SPINDLE_ORIENT_COMPLETE: (a) => f4(a[0]),
  START_SPEED_FEED_SYNCH: (a) => `${f6(a[1])},${a[2] ? 1 : 0}`,  // printed as START_SPEED_FEED_SYNC
  COMMENT: (a) => `"${a[0]}"`,
  MESSAGE: (a) => `"${a[0]}"`,
  SET_MOTION_CONTROL_MODE: (a) => (a[0] === 'CANON_CONTINUOUS' ? `CANON_CONTINUOUS, ${f6(a[1])}` : a[0]),
  SET_NAIVECAM_TOLERANCE: (a) => f4(a[0]),
  ENABLE_SPEED_OVERRIDE: (a) => d(a[0]),
  DISABLE_SPEED_OVERRIDE: (a) => d(a[0]),
  SET_MOTION_OUTPUT_BIT: (a) => d(a[0]),
  CLEAR_MOTION_OUTPUT_BIT: (a) => d(a[0]),
  SET_AUX_OUTPUT_BIT: (a) => d(a[0]),
  CLEAR_AUX_OUTPUT_BIT: (a) => d(a[0]),
  SET_MOTION_OUTPUT_VALUE: (a) => `${d(a[0])},${f6(a[1])}`,
  SET_AUX_OUTPUT_VALUE: (a) => `${d(a[0])},${f6(a[1])}`,
  // the diameter (a[11]) is not printed
  SET_TOOL_TABLE_ENTRY: (a) => `${d(a[0])}, ${d(a[1])}, ${a.slice(2, 11).map(f4).join(' ')}, ${f4(a[12])}, ${f4(a[13])}, ${d(a[14])}`,
  WAIT: (a) => `${d(a[0])}, ${d(a[1])}, ${d(a[2])}, ${f4(a[3])}`,
};

// calls that saicanon.cc prints under another name
export const NAMES = {
  START_SPEED_FEED_SYNCH: 'START_SPEED_FEED_SYNC',
  WAIT_SPINDLE_ORIENT_COMPLETE: 'SPINDLE.0.WAIT_ORIENT_COMPLETE',
};

// recorded, but rs274's canon prints nothing for them
export const SILENT = new Set(['WAIT']);

export function formatCall(c) {
  const fmt = FORMATS[c.fn];
  const args = fmt ? fmt(c.args) : c.args.map((v) => (typeof v === 'number' ? f4(v) : String(v))).join(', ');
  return `${NAMES[c.fn] || c.fn}(${args})`;
}

// result: the object returned by simulate() (or anything with a .canon array)
// opts.lineNumbers=false drops the counter and N columns
export function toCanonText(result, opts = {}) {
  const calls = Array.isArray(result) ? result : result.canon;
  const out = [];
  let i = 1;
  for (const c of calls) {
    if (c.fn === 'PRINT') {
      // (PRINT, ...): printed as it is, between the numbered lines
      out.push(String(c.args[0]));
      continue;
    }
    if (SILENT.has(c.fn)) continue;
    const body = formatCall(c);
    if (opts.lineNumbers === false) out.push(body);
    // N column: 'N' and the line's digits padded to 7 characters, or 'N..... ' (print_nc_line_number)
    else out.push(`${String(i).padStart(5, ' ')} ${c.n && c.n.trim() !== 'N.....' ? c.n.trim().padEnd(7, ' ') : 'N..... '}${body}`);
    i++;
  }
  return out.join('\n') + (out.length ? '\n' : '');
}
