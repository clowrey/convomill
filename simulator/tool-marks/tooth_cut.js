// A magnified wall patch. Distances in inches, angles in radians. Subtract
// cutting edges in double precision BEFORE scaling the tiny residual for display.
import { normalizeToolProfile } from '../metal/stock_sim.js';

export const PASSES = 9;
const TAU = 2 * Math.PI;

// Signed path curvature in the direction of feed, positive for a left turn.
export function curvature(s) {
  if (!s.arc?.[2]) return 0;
  const [x,y,r] = s.arc, [a,b] = s.start, [c,d] = s.end;
  return Math.sign((a-x)*(d-y) - (b-y)*(c-x)) / r;
}

export function wallPasses(src, tool) {
  const list = [], seen = new Set();
  for (const s of src.segments) {
    if (s.tool !== tool || s.type !== 'feed' || !(s.feed_ipm > 0) || !s.rpm ||
        s.start[2] !== s.end[2] || s.start[2] >= src.bounds.max[2] ||
        (s.start[0] === s.end[0] && s.start[1] === s.end[1]) || s.points?.length > 2) continue;
    const key = [s.start[2], curvature(s).toPrecision(9), s.feed_ipm, s.rpm].join('/');
    if (!seen.has(key)) { seen.add(key); list.push(s); }
  }
  return list;
}

// Horizontal section of the cutting edge at h above the tip.
export function edgeRadius(profile, h) {
  const r = profile.radius;
  const c = profile.shape === 'ball' ? r : profile.shape === 'bull' ? profile.cornerRadius : 0;
  return h >= c ? r : r-c + Math.sqrt(Math.max(0, h*(2*c-h)));
}

// Follow a rotating tooth in the moving tangent frame of the centreline.
// u is angular travel relative to the radius of maximum engagement.
// Unroll an arc by its actual wall radius, subtracting the ideal cylinder
// (or rounded profile). Half-angle form avoids cancellation near contact.
export function edgePoint(row, u) {
  const { r, k, side, direction, factor, rate } = row;
  const x = side * direction * r * Math.sin(u);
  const y = side * r * Math.cos(u);
  const along = k === 0 ? x : Math.atan2(k*x, 1-k*y)/k;
  const excess = 4*r*Math.sin(0.5*u)**2 / (Math.hypot(k*x, 1-k*y) + factor);
  return { x: factor*(u/rate + along), excess };
}

// One row of radial stock samples per axial height. The table contains
// time-of-contact and radial stock left by every crossing, including overlap.
// Playback runs only the contact windows, skipping idle rotation between teeth.
export function wallModel(src, segment, cut, side, fraction, helixDeg, columns = 641, rows = 81) {
  if (!segment || !cut) return null;
  const table = src.toolTable?.[segment.tool];
  const profile = normalizeToolProfile(src.toolProfiles?.[segment.tool], table?.diameter ?? table);
  if (!['ball','flat','bull'].includes(profile.shape)) return null;
  const k = curvature(segment), direction = Math.sign(cut.rpm);
  const step = TAU/cut.flutes, rate = step/cut.pitch + direction*k;
  const twist = Math.tan(helixDeg*Math.PI/180) / profile.radius;
  const top = Math.min(src.bounds.max[2] - segment.start[2], 4*profile.radius);
  const bottom = Math.max(0, src.bounds.min[2] - segment.start[2]);
  if (!(rate > 0 && top > bottom && fraction > 0 && fraction < 1)) return null;
  const height = bottom + fraction*(top-bottom);
  const pitch = step/rate;
  const span = Math.min(0.35*step/twist, 2*pitch, 0.5*(height-bottom), 0.5*(top-height));
  const section = h => {
    const r = edgeRadius(profile, h), factor = 1-side*k*r;
    return { r, factor, k, side, direction, rate };
  };
  const ref = section(height);
  const width = pitch*ref.factor*(PASSES-1);
  // Restrict to a regular flank with a monotone contact branch. A closed
  // inner offset, near-tip singularity or extreme chip load needs another model.
  if (!(width > 0 && pitch > 0 && span > 0 && Number.isFinite(width))) return null;
  const profiles = [];
  let window = 0, crest = 0;
  for (let j = 0; j < rows; j++) {
    const dz = span*(j/(rows-1)-0.5);
    const row = section(height + dz);
    if (row.factor < 0.1 || pitch > row.r*0.15 || rate*row.r < 3) return null;
    const lead = direction*twist*dz;
    // Solve x(u) = half a wall pitch for the intersection of two
    // successive tooth paths. In straight feed this is a trochoid.
    const dx = pitch*row.factor;
    let lo = 0, hi = 0.55;
    if (Math.abs(edgePoint(row, hi).x) < dx) return null;
    for (let i = 0; i < 42; ++i) {
      const m = (lo+hi)/2;
      if (Math.abs(edgePoint(row, m).x) < dx/2) lo = m; else hi = m;
    }
    const peak = edgePoint(row, hi).excess;
    if (j === (rows-1)/2) crest = peak;
    profiles.push({ row, lead, dx, peak });
  }
  if (!(crest > 0)) return null;
  const allowance = 3*crest;
  const hits = Array.from({length: PASSES}, () => []);
  for (let j = 0; j < rows; j++) {
    const {row, lead, dx, peak} = profiles[j];
    if (peak >= allowance) return null;
    let lo = 0, hi = 0.55;
    for (let i = 0; i < 36; ++i) {
      const m = (lo+hi)/2;
      if (edgePoint(row, m).excess < allowance) lo = m; else hi = m;
    }
    const extent = Math.abs(edgePoint(row, hi).x);
    window = Math.max(window, Math.abs(lead)+hi);
    // Tabulate the inverse of the edge trajectory once per row. Linear
    // interpolation here affects only the contact angle, never wall pitch.
    const count = 256, xs = new Float64Array(count+1);
    for (let i = 0; i <= count; i++) xs[i] = Math.abs(edgePoint(row, hi*i/count).x);
    for (let tooth = 0; tooth < PASSES; tooth++) {
      const centre = dx*(tooth + lead/step);
      const start = Math.max(0, Math.ceil((centre-extent)/dx*(columns-1)/(PASSES-1)));
      const end = Math.min(columns-1, Math.floor((centre+extent)/dx*(columns-1)/(PASSES-1)));
      for (let i = start; i <= end; i++) {
        const x = dx*((PASSES-1)*i/(columns-1))-centre;
        let a = 0, b = count;
        while (b-a > 1) {
          const m = (a+b)>>1;
          if (xs[m] < Math.abs(x)) a=m; else b=m;
        }
        const u = side*direction*Math.sign(x)*hi*(a+(Math.abs(x)-xs[a])/(xs[b]-xs[a]))/count;
        const residual = edgePoint(row, u).excess;
        hits[tooth].push(j*columns+i, lead+u, residual);
      }
    }
  }
  if (window*2 >= step) return null;
  const passes = hits.map(a => Float64Array.from(a));
  const stock = new Float64Array(columns*rows);
  const contact = new Float64Array(rows*2);
  function sample(time) {
    // Rebuild the small patch deterministically on seek, even backwards.
    stock.fill(allowance);
    contact.fill(NaN);
    const current = Math.floor(time), angle = (2*(time-current)-1)*window;
    for (let n = 0; n <= current && n < PASSES; n++) {
      const a = passes[n];
      for (let i = 0; i < a.length; i+=3) {
        if (n === current && a[i+1] > angle) continue;
        const p = a[i];
        if (a[i+2] < stock[p]) stock[p] = a[i+2];
      }
    }
    if (current < PASSES) {
      for (let j = 0; j < rows; j++) {
        const {row, lead, dx} = profiles[j];
        const point = edgePoint(row, angle-lead);
        const x = (current + lead/step + point.x/dx)/(PASSES-1);
        if (x < 0 || x > 1 || point.excess > allowance) continue;
        // The preceding tooth has already cut deeper behind the cusp.
        // Compare on the continuous trajectory, independent of grid spacing.
        if (current > 0 && point.x < -0.5*dx) continue;
        contact[j*2] = x;
        contact[j*2+1] = point.excess;
      }
    }
    return { stock, contact };
  }
  return { sample, crest, allowance, height, span, width, columns, rows, pitch: width/(PASSES-1) };
}
