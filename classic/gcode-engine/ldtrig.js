// ldtrig.js - SIN COS TAN ASIN ACOS ATAN of G-code expressions, rounded the way LinuxCNC's
// interpreter rounds them.
//
// LinuxCNC (interp_execute.cc) computes  sin((x * M_PIl) / 180.0)  with the long double (x87,
// 64-bit mantissa) value of pi, and the C++ overloads pick sinl/cosl/tanl, so the angle is never
// rounded to a double. The result is then stored as a double. Two things follow:
//   * away from the zeros of the function the result is the correctly rounded sin of x degrees
//     (JS's Math.sin(x * Math.PI / 180) is often 1 ulp off: SIN[30] = 0.49999999999999994);
//   * at the zeros (x a multiple of 90) the result is not 0 but a tiny number whose sign comes from
//     M_PIl being slightly larger than pi: COS[90] = -2.5e-20, which rs274 prints as -0.0000.
// Both are reproduced here: double-double arithmetic for the general case, exact x87 rounding
// (with BigInt) for multiples of 90 degrees.
// The inverse functions compute  (asin(v) * 180.0) / M_PIl : a double product, then a long double
// division, rounded to double.

// x87 M_PIl = 0xC90FDAA22168C235 * 2^-62 (pi rounded up to 64 bits)
const PIL_MANT = 0xC90FDAA22168C235n;
const PIL_EXP = -62;
// pi to 256 fractional bits (the Blowfish P-array words are pi's hex fraction)
const PI_FIX_BITS = 256n;
const PI_FIX = (3n << 256n) | 0x243F6A8885A308D313198A2E03707344A4093822299F31D0082EFA98EC4E6C89n;

const PI_HI = Math.PI;
const PIL_LO = 565 * 2 ** -62;            // M_PIl - Math.PI, exactly
const D2R_HI = Math.PI / 180;             // 0.017453292519943295 (nearest double to pi/180)
const D2R_LO = 2.9486522708701685e-19;    // pi/180 - D2R_HI

// error-free product (Dekker/Veltkamp; JS has no fma)
const SPLIT = 134217729; // 2^27 + 1
function twoProd(a, b) {
  const p = a * b;
  let c = SPLIT * a;
  const ah = c - (c - a);
  const al = a - ah;
  c = SPLIT * b;
  const bh = c - (c - b);
  const bl = b - bh;
  const e = ((ah * bh - p) + ah * bl + al * bh) + al * bl;
  return [p, e];
}

// ---------------------------------------------------------------- double-double sin/cos

function twoSum(a, b) {
  const s = a + b;
  const bb = s - a;
  return [s, (a - (s - bb)) + (b - bb)];
}
function quick(a, b) {
  const s = a + b;
  return [s, b - (s - a)];
}
function ddAdd(a, b) {
  const [s, e] = twoSum(a[0], b[0]);
  return quick(s, e + a[1] + b[1]);
}
function ddMul(a, b) {
  const [p, e] = twoProd(a[0], b[0]);
  return quick(p, e + a[0] * b[1] + a[1] * b[0]);
}
function ddDivN(a, n) {
  const q = a[0] / n;
  const [p, e] = twoProd(q, n);
  return quick(q, (a[0] - p - e + a[1]) / n);
}

// sin and cos of x = hi + lo (|x| <= pi/4) by their Taylor series in double-double; the high
// parts are correctly rounded except in rare near-ties
function ddSinCos(hi, lo) {
  const x = [hi, lo];
  const x2 = ddMul(x, x);
  let term = x;
  let sin = x;
  for (let n = 1; n < 40; n++) {
    term = ddDivN(ddMul(term, x2), (2 * n) * (2 * n + 1));
    if (term[0] === 0 || Math.abs(term[0]) < 1e-40) break;
    sin = ddAdd(sin, n % 2 ? [-term[0], -term[1]] : term);
  }
  term = [1, 0];
  let cos = [1, 0];
  for (let n = 1; n < 40; n++) {
    term = ddDivN(ddMul(term, x2), (2 * n - 1) * (2 * n));
    if (term[0] === 0 || Math.abs(term[0]) < 1e-40) break;
    cos = ddAdd(cos, n % 2 ? [-term[0], -term[1]] : term);
  }
  return [sin, cos];
}

// ---------------------------------------------------------------- BigInt x87 emulation

function bitLength(n) {
  return n === 0n ? 0 : n.toString(2).length;
}

// round m * 2^e (+ sticky: something nonzero below) to 64 significant bits, ties to even
function round64(m, e, sticky = false) {
  const len = bitLength(m);
  if (len <= 64) return [m, e];
  const s = BigInt(len - 64);
  const keep = m >> s;
  const rest = m - (keep << s);
  const half = 1n << (s - 1n);
  let q = keep;
  if (rest > half || (rest === half && (sticky || (keep & 1n)))) q += 1n;
  let ee = e + Number(s);
  if (bitLength(q) > 64) {
    q >>= 1n;
    ee += 1;
  }
  return [q, ee];
}

// a double that is an integer -> BigInt
function exactInt(x) {
  return BigInt(x);
}

// The long double angle (x * M_PIl) / 180.0 for an integer x, minus k * pi/2 (k = x / 90),
// as a double: the tiny offset of the x87 angle from the exact multiple of pi/2.
function offsetFromQuarterTurns(xInt) {
  const neg = xInt < 0n;
  const X = neg ? -xInt : xInt;
  // x * M_PIl, rounded to 64 bits
  let [m, e] = round64(X * PIL_MANT, PIL_EXP);
  // / 180, rounded to 64 bits: shift left so the quotient has > 64 bits, keep the remainder as sticky
  const sh = 80n;
  const num = m << sh;
  const q = num / 180n;
  const r = num % 180n;
  [m, e] = round64(q, e - Number(sh), r !== 0n);
  // angle - k*pi/2 in 2^-256 fixed point
  const k = X / 90n;
  const angleFix = e + 256 >= 0 ? m << BigInt(e + 256) : m >> BigInt(-(e + 256));
  const diff = angleFix - ((k * PI_FIX) >> 1n);
  let d = Number(diff) * 2 ** -256;
  if (!Number.isFinite(d)) d = 0;
  return neg ? -d : d; // the angle of -x is exactly -(angle of x)
}

// ---------------------------------------------------------------- forward functions

// x degrees -> [q, sin(r), cos(r)] with x = 90 q + r, |r| <= 45, sin/cos to ~correct rounding
function reduce(x) {
  const xr = x % 360; // exact
  const q = Math.round(xr / 90);
  const r = xr - 90 * q; // exact
  if (r === 0) return null;
  const [p, e] = twoProd(r, D2R_HI);
  const [hi, lo] = quick(p, e + r * D2R_LO);
  const [sn, cs] = ddSinCos(hi, lo);
  return [((q % 4) + 4) % 4, sn, cs];
}

export function sinDeg(x) {
  if (!Number.isFinite(x)) return NaN;
  if (x === 0) return x;
  const red = reduce(x);
  if (red) {
    const [q, s, c] = red;
    return q === 0 ? s[0] : q === 1 ? c[0] : q === 2 ? -s[0] : -c[0];
  }
  // x is a multiple of 90
  const d = offsetFromQuarterTurns(exactInt(x));
  const k = Math.round(x / 90);
  const q = ((k % 4) + 4) % 4;
  return q === 0 ? Math.sin(d) : q === 1 ? Math.cos(d) : q === 2 ? -Math.sin(d) : -Math.cos(d);
}

export function cosDeg(x) {
  if (!Number.isFinite(x)) return NaN;
  if (x === 0) return 1;
  const red = reduce(x);
  if (red) {
    const [q, s, c] = red;
    return q === 0 ? c[0] : q === 1 ? -s[0] : q === 2 ? -c[0] : s[0];
  }
  const d = offsetFromQuarterTurns(exactInt(x));
  const k = Math.round(x / 90);
  const q = ((k % 4) + 4) % 4;
  return q === 0 ? Math.cos(d) : q === 1 ? -Math.sin(d) : q === 2 ? -Math.cos(d) : Math.sin(d);
}

export function tanDeg(x) {
  if (!Number.isFinite(x)) return NaN;
  if (x === 0) return x;
  const red = reduce(x);
  if (red) {
    const [q, s, c] = red;
    // s/c in double-double, then rounded
    const t = s[0] / c[0];
    const [p, e] = twoProd(t, c[0]);
    const tr = t + ((s[0] - p - e + s[1]) - t * c[1]) / c[0];
    if (q % 2 === 0) return tr;
    const u = c[0] / s[0];
    const [p2, e2] = twoProd(u, s[0]);
    return -(u + ((c[0] - p2 - e2 + c[1]) - u * s[1]) / s[0]);
  }
  const d = offsetFromQuarterTurns(exactInt(x));
  const k = Math.round(x / 90);
  return k % 2 === 0 ? Math.tan(d) : -1 / Math.tan(d);
}

// ---------------------------------------------------------------- inverse functions

// (rad * 180.0) / M_PIl: double product, long double quotient, rounded to double
export function radToDegL(rad) {
  const t = rad * 180;
  if (!Number.isFinite(t) || t === 0) return t / Math.PI;
  const q0 = t / PI_HI;
  const [p, e] = twoProd(q0, PI_HI);
  const res = ((t - p) - e) - q0 * PIL_LO;
  return q0 + res / PI_HI;
}

// glibc's asin/acos/atan2 are (nearly always) correctly rounded; Math.* are often 1 ulp off.
// One Newton step in double-double from the Math.* value gives the correctly rounded double.
function ddScale(a, k) {
  const [p, e] = twoProd(a[0], k);
  return quick(p, e + a[1] * k);
}

export function asinR(v) {
  const y0 = Math.asin(v);
  if (!Number.isFinite(y0) || v === 0 || v === 1 || v === -1) return y0;
  const [sn, cs] = ddSinCos(y0, 0);
  if (cs[0] === 0) return y0;
  const f = ddAdd(sn, [-v, 0]);
  return y0 - (f[0] + f[1]) / cs[0];
}

export function acosR(v) {
  const y0 = Math.acos(v);
  if (!Number.isFinite(y0) || v === 1 || v === -1) return y0;
  const [sn, cs] = ddSinCos(y0, 0);
  if (sn[0] === 0) return y0;
  const f = ddAdd(cs, [-v, 0]);
  return y0 + (f[0] + f[1]) / sn[0];
}

export function atan2R(a, b) {
  const t0 = Math.atan2(a, b);
  if (!Number.isFinite(t0) || !Number.isFinite(a) || !Number.isFinite(b) || (a === 0 && b === 0)) return t0;
  const [sn, cs] = ddSinCos(t0, 0);
  // f = b sin t - a cos t, f' = b cos t + a sin t
  const f = ddAdd(ddScale(sn, b), ddScale(cs, -a));
  const fp = b * cs[0] + a * sn[0];
  if (fp === 0) return t0;
  return t0 - (f[0] + f[1]) / fp;
}

export const asinDeg = (v) => radToDegL(asinR(v));
export const acosDeg = (v) => radToDegL(acosR(v));
export const atan2Deg = (y, x) => radToDegL(atan2R(y, x));
