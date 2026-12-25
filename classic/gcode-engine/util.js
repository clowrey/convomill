// util.js - small numeric helpers shared by the engine modules.

export const MM_PER_INCH = 25.4;
export const INCH_PER_MM = 1 / 25.4;
export const TINY = 1e-12;
export const TOLERANCE_EQUAL = 1e-6;
export const TOLERANCE_CONCAVE_CORNER = 0.05;
export const TOLERANCE_INCH = 0.0005;
export const TOLERANCE_MM = 0.005;
export const RADIUS_TOLERANCE_INCH = 0.00005;
export const RADIUS_TOLERANCE_MM = RADIUS_TOLERANCE_INCH * MM_PER_INCH;
export const CENTER_ARC_RADIUS_TOLERANCE_INCH = 2 * 0.001 * Math.SQRT2;
export const CENTER_ARC_RADIUS_TOLERANCE_MM = 2 * 0.01 * Math.SQRT2;
export const SPIRAL_RELATIVE_TOLERANCE = 0.001;
export const G83_RAPID_DELTA = 0.010; // inch

const PI = Math.PI;
export const M_PI_2 = PI / 2;

// printf("%.<d>f", x) as glibc prints it: exact binary value, ties to even, "-0.0000" for -0.
export function fmtFixed(x, d) {
  if (!Number.isFinite(x)) return x > 0 ? 'inf' : x < 0 ? '-inf' : 'nan';
  if (x === 0) return (Object.is(x, -0) ? '-' : '') + (0).toFixed(d);
  const ax = Math.abs(x);
  let s;
  if (ax < 1e21) {
    // exact decimal expansion (toFixed uses the exact binary value)
    const long = ax.toFixed(Math.min(100, d + 40));
    const dot = long.indexOf('.');
    const tail = long.slice(dot + 1 + d);
    if (/^50*$/.test(tail)) {
      // exact tie: round half to even
      const kept = long.slice(0, dot + 1 + d).replace(/\.$/, '');
      const lastDigit = Number(kept[kept.length - 1]);
      if (lastDigit % 2 === 0) s = d === 0 ? long.slice(0, dot) : long.slice(0, dot + 1 + d);
      else s = ax.toFixed(d);
    } else {
      s = ax.toFixed(d);
    }
  } else {
    // an integer: its exact digits (toFixed would switch to exponent notation)
    s = BigInt(ax).toString() + (d > 0 ? '.' + '0'.repeat(d) : '');
  }
  return (x < 0 ? '-' : '') + s;
}

export function rotate(x, y, deg) {
  if (deg === 0) return [x, y];
  const t = (deg * PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  return [x * c - y * s, x * s + y * c];
}

// find_turn: signed sweep angle of an arc (radians), CCW positive, extra turns add 2*PI each.
export function findTurn(x1, y1, cx, cy, turn, x2, y2) {
  if (turn === 0) return 0;
  let alpha = Math.atan2(y1 - cy, x1 - cx);
  let beta = Math.atan2(y2 - cy, x2 - cx);
  if (turn > 0) {
    if (beta <= alpha) beta += 2 * PI;
    return beta - alpha + (turn - 1) * 2 * PI;
  }
  if (alpha <= beta) alpha += 2 * PI;
  return beta - alpha + (turn + 1) * 2 * PI;
}

export function findArcLength(x1, y1, z1, cx, cy, turn, x2, y2, z2) {
  const radius = Math.hypot(cx - x1, cy - y1);
  const theta = findTurn(x1, y1, cx, cy, turn, x2, y2);
  if (z2 === z1) return radius * Math.abs(theta);
  return Math.hypot(radius * theta, z2 - z1);
}

export function findStraightLength(a, b) {
  // a, b: {x,y,z,a,b,c,u,v,w}
  if (Math.abs(a.x - b.x) > 1e-7 || Math.abs(a.y - b.y) > 1e-7 || Math.abs(a.z - b.z) > 1e-7) {
    return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  }
  if (Math.abs(a.u - b.u) > 1e-7 || Math.abs(a.v - b.v) > 1e-7 || Math.abs(a.w - b.w) > 1e-7) {
    return Math.hypot(b.u - a.u, b.v - a.v, b.w - a.w);
  }
  return Math.hypot(b.a - a.a, b.b - a.b, b.c - a.c);
}

export const AXES = ['x', 'y', 'z', 'a', 'b', 'c', 'u', 'v', 'w'];
export const LINEAR = { x: 1, y: 1, z: 1, u: 1, v: 1, w: 1 };

export function zeroPose() {
  return { x: 0, y: 0, z: 0, a: 0, b: 0, c: 0, u: 0, v: 0, w: 0 };
}

export function clonePose(p) {
  return { x: p.x, y: p.y, z: p.z, a: p.a, b: p.b, c: p.c, u: p.u, v: p.v, w: p.w };
}

// Print a G or M code number (G-code value * 10 in LinuxCNC's internal form) as text.
export function gName(g10) {
  if (g10 % 10 === 0) return 'G' + g10 / 10;
  return 'G' + (g10 / 10).toFixed(1);
}

// An interpreter error (the program is wrong); carries no position, the caller adds it.
export class InterpError extends Error {
  constructor(message) {
    super(message);
    this.name = 'InterpError';
  }
}
