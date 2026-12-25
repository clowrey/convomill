// tools.js - tool table helpers.
// A tool table given to simulate() maps tool numbers to entries:
//   { 3: { diameter: 0.25, zOffset: 1.3 }, ... }   (machine units: inch unless machineUnits 'mm')
// Optional entry fields: xOffset, zOffset (or offset: {x, y, z, a, b, c, u, v, w}),
// frontangle, backangle, orientation, comment.

import { zeroPose, AXES } from './util.js';

// The default table of linuxcnc/get-linuxcnc/rs274.sh: T1-T15 D = (n+1)/16 in, T16-T20 D = 0.2 .. 1.0 in,
// T21 D = 0.3125 in (thread mill), length Z = 1 + n/10 in, pocket = tool number.
export function defaultToolTable() {
  const t = {};
  for (let n = 1; n <= 21; n++) {
    const diameter = n <= 15 ? (n + 1) / 16 : [0.2, 0.4, 0.6, 0.8, 1.0, 0.3125][n - 16];
    t[n] = { diameter, zOffset: Number((1 + n / 10).toFixed(1)) };
  }
  return t;
}

function entry(e) {
  const offset = zeroPose();
  if (e.offset) for (const k of AXES) if (e.offset[k] !== undefined) offset[k] = Number(e.offset[k]);
  for (const k of AXES) {
    const key = k + 'Offset';
    if (e[key] !== undefined) offset[k] = Number(e[key]);
  }
  return {
    diameter: Number(e.diameter ?? e.dia ?? 0),
    offset,
    frontangle: Number(e.frontangle ?? 0),
    backangle: Number(e.backangle ?? 0),
    orientation: Number(e.orientation ?? 0),
    comment: e.comment,
  };
}

function entries(src) {
  if (!src) return [];
  if (src instanceof Map) return [...src.entries()];
  if (Array.isArray(src)) return src.map((e) => [e.tool ?? e.number ?? e.t, e]);
  return Object.entries(src);
}

// -> Map<number, entry>. `tools` entries override (field by field) the defaults unless
// useDefaults is false.
export function buildToolTable(tools, useDefaults = true) {
  const merged = new Map();
  if (useDefaults) for (const [k, v] of entries(defaultToolTable())) merged.set(Number(k), { ...v });
  for (const [k, v] of entries(tools)) {
    const n = Number(k);
    if (!Number.isInteger(n) || n < 1) continue;
    if (v === null) {
      merged.delete(n);
      continue;
    }
    merged.set(n, { ...(merged.get(n) || {}), ...v });
  }
  const table = new Map();
  for (const [n, v] of merged) table.set(n, entry(v));
  return table;
}
