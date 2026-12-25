// FLUTE 3D. Keep the cumulative angle in double precision on the host.
// The GPU gets a fractional phase and a signed rate for each individual
// line / arc. No per-revolution geometry or time stepping is required.
import { cuttingData, travel, wearUm, HELIX_DEG } from './finish.js';

// Illustrative flat end with a worn corner and uneven axial lip heights.
// The lowest point is just inboard of the OD. Keep all wear *above* the
// nominal tip. The first flute sets the reference for the tool length.
export const WEAR_BEVEL = 0.25;
export const WEAR_WIDTH = 0.2/25.4;  // 0.2 mm from the lowest point to the recessed face
// How far the other lips sit above the first, as a part of the wear. Small enough that at ordinary
// feeds every lip still reaches the floor: the flute count then shows there as well as on the walls,
// with the lowest lip's line the deepest of each turn. (At 0.5 it alone marked the floor.)
export const LIP_STEP = 0.1;
export function wearDepth(settings, profile) {
  return wearUm(settings, profile)/25400;
}

export function faceLift(inset, tooth, wear, dish) {
  const x = inset - wear/WEAR_BEVEL;
  return (tooth ? wear*LIP_STEP : 0) +
    (x < 0 ? -x*WEAR_BEVEL : x*dish + wear*Math.min(1,x/WEAR_WIDTH));
}

export function fluteProgram(src, inst, overrides, pitchScale) {
  const turns = new Float64Array(src.segments.length+1);
  const data = new Float32Array(Math.max(1, Math.ceil(inst.count/1024))*4096);
  src.segments.forEach((s,k) => {
    const settings = overrides.get(s?.tool);
    const cut = s && cuttingData(s, src.toolProfiles?.[s.tool], settings);
    let angle = turns[k];
    if (cut && inst.first[k+1] > inst.first[k]) {
      const pts = s.points?.length >= 2 ? s.points : [s.start,s.end];
      const rate = Math.sign(cut.rpm)/(cut.pitch*pitchScale);
      for (let j = 0; j+1 < pts.length; j++) {
        const a = pts[j], b = pts[j+1];
        const len = travel(a,b,pts.length === 2 ? s.arc : null);
        // Retain the tooth number as well as the fractional phase so the
        // same physical lip leaves the deepest trace across move boundaries.
        const phase = (angle-Math.floor(angle))*cut.flutes;
        // A ramp or plunge still advances the spindle for the following pass.
        if (a[2] === b[2] && len > 1e-7) {
          data.set([phase, rate, cut.flutes, wearDepth(settings,src.toolProfiles?.[s.tool])],4*(inst.first[k]+j));
        }
        angle += rate*len/cut.flutes;
      }
    } else {
      angle += (s?.turns || 0)*(settings?.speed ?? 1)/pitchScale;
    }
    turns[k+1] = angle;
  });
  return { data, turns };
}

// GPU predicate for material removal at a world point, evaluated inside
// the HD broad phase. At this height the cutter intersects the point for
// a finite interval of tool travel. An edge crossed it iff the unwrapped
// relative phase passed an integer in that interval. Splitting at the
// inner radius of a dished end leaves the actual feed scallops on floors.
export const FLUTE_SWEEP = `
uniform float uDish;
uniform int uLipGroups;
const float tau = 6.28318530718;
const float helix = ${Math.tan(HELIX_DEG * Math.PI/180)};
const float bevel = ${WEAR_BEVEL}, wearWidth = ${WEAR_WIDTH}, lipStep = ${LIP_STEP};
vec2 perp(vec2 a) { return vec2(-a.y,a.x); }
vec4 fluteAt(int i) { return texelFetch(uFinish,ivec2(i%1024,i/1024),0); }

struct Path {
  vec2 tangent;
  vec2 offset;
  float k;
  float along;
  float len;
  float gap;
  float radialRatio;
};
Path pathAt(Move m, vec2 p) {
  vec2 d = m.b.xy-m.a.xy;
  vec2 w = p-m.a.xy;
  float len = length(d);
  vec2 u = d/max(len,1e-12);
  if (m.arc.z > 0.0) {
    vec2 a = m.a.xy-m.arc.xy, b = m.b.xy-m.arc.xy, v = p-m.arc.xy;
    float turn = atan(cross2(a,b),dot(a,b));
    float r = length(v);
    if (abs(turn)>1e-7 && r>1e-8) {
      float k = sign(turn)/m.arc.z;
      float along = atan(cross2(a,v),dot(a,v))/k;
      float gap = r-m.arc.z;
      return Path(sign(turn)*perp(v/r),gap*(v/r),k,along,turn/k,abs(gap),r/m.arc.z);
    }
  }
  float gap = cross2(u,w);
  return Path(u,perp(u)*gap,0.0,dot(w,u),len,abs(gap),1.0);
}
float windowHalf(Path path, float radius) {
  float v = max(0.0,(radius-path.gap)*(radius+path.gap));
  if (path.k == 0.0) return sqrt(v);
  float a = 0.5*abs(path.k)*sqrt(v/path.radialRatio);
  return 2.0*asin(min(1.0,a))/abs(path.k);
}
// Vector from the tool centre at s to the query point. Evaluate relative
// to the foot on the path to keep micrometre differences near the origin.
vec2 radialAt(Path path, float s) {
  float d = s-path.along;
  if (path.k == 0.0) return path.offset-path.tangent*d;
  float a = path.k*d, t = sin(0.5*a);
  return path.offset - (sin(a)*path.tangent+2.0*t*t*perp(path.tangent))/path.k;
}
// Optical witness of the last low lip wiping a flat floor. Evaluate its
// actual circular locus at the end of contact, once per revolution. Only
// the reflected light changes here. Material removal is solved below.
float wipeSheen(Move m, vec4 cut, vec2 p) {
  Path path = pathAt(m,p);
  float land = m.tool.y-cut.w/bevel;
  if (path.gap >= land) return 1.0;
  float reach = windowHalf(path,land);
  float s = path.along+reach;
  if (s > path.len && m.arc.z == 0.0) s = path.along-reach;
  vec2 radial = radialAt(path,s);
  float angle = atan(radial.y,radial.x);
  float phase = (cut.x+cut.y*s)/cut.z + angle/tau;
  float x = fract(phase+0.5)-0.5;
  float footprint = uPixel*abs(cut.y)/cut.z*max(1.0,land/max(reach,1e-6));
  float resolved = 1.0-smoothstep(0.11,0.43,footprint);
  float strength = min(1.0,0.38+cut.w*2600.0)*resolved;
  float width = 0.004+0.18*footprint*footprint;
  float light = exp(-x*x/width);
  float dark = exp(-(x-0.115)*(x-0.115)/(width*1.8));
  return 1.0+strength*(0.22*light-0.26*dark);
}
bool edgeCrossed(Path path, vec4 cut, float lo, float hi, float tilt, out float hit) {
  if (hi <= lo) return false;
  float teeth = cut.y*(hi-lo);
  // Well inside a pocket the tool makes many turns while covering p.
  if (abs(teeth) > cut.z+1.0) { hit = lo; return true; }
  vec2 a = radialAt(path,lo), b = radialAt(path,hi);
  float phase = fract(cut.x + cut.y*lo + (atan(a.y,a.x)-tilt)*(cut.z/tau));
  float end = phase + teeth + atan(cross2(a,b),dot(a,b))*(cut.z/tau);
  // At the transition to stock one interval endpoint touches the edge.
  hit = abs(fract(end+0.5)-0.5)<abs(fract(phase+0.5)-0.5) ? hi : lo;
  return end >= 1.0 || end <= 0.0 || phase == 0.0;
}
bool removed(Move m, vec4 cut, vec3 p, bool wantNormal, out vec3 n) {
  float h = p.z-m.a.z;
  if (h <= 0.0) return false;
  float R = m.tool.y;
  float corner = m.tool.x == 1.0 ? R : (m.tool.x == 2.0 ? m.tool.z : 0.0);
  float below = max(0.0,corner-h);
  float rim = sqrt(max(0.0,(corner-below)*(corner+below)));
  float radius = R-corner+rim;
  Path path = pathAt(m,p.xy);
  float twist = helix/R, tilt = h*twist;
  float wear = m.tool.x == 0.0 ? cut.w : 0.0;
  float s = 0.0, inner = 0.0, faceSlope = uDish;
  bool crossed = false;
  // The union of a shallow sweep by all teeth and a deeper sweep by
  // flute zero models one proud edge without looping over every flute.
  bool uneven = wear>0.0 && cut.z>1.0 && (h<(1.0+lipStep)*wear || uDish>0.0);
  float relief = wear/wearWidth;
  for (int group=0; group<(uneven ? uLipGroups : 1); ++group) {
    vec4 edges = cut;
    if (uneven && group==0) edges.xyz /= cut.z;
    if (m.tool.x == 0.0) {
      float z = h - (group==1 ? lipStep*wear : 0.0);
      if (z <= 0.0) break;
      // Invert faceLift at this height to find the annulus swept by
      // the cutting edge. Its outer bevel and inner face meet at the lip.
      radius = R-max(0.0,wear-z)/bevel;
      float land = R-wear/bevel;
      float inset;
      if (z >= wear + uDish*wearWidth) {
        faceSlope = uDish;
        inset = uDish>0.0 ? (z-wear)/uDish : R;
      } else {
        faceSlope = uDish+relief;
        inset = z/faceSlope;
      }
      inner = max(0.0,land-inset);
    }
    if (path.gap >= radius) break;
    float halfSpan = windowHalf(path,radius);
    float lo = max(0.0,path.along-halfSpan);
    float hi = min(path.len,path.along+halfSpan);
    if (lo >= hi) break;
    if (inner > path.gap) {
      float hole = windowHalf(path,inner);
      crossed = edgeCrossed(path,edges,lo,min(hi,path.along-hole),tilt,s);
      if (!crossed) crossed = edgeCrossed(path,edges,max(lo,path.along+hole),hi,tilt,s);
    } else crossed = edgeCrossed(path,edges,lo,hi,tilt,s);
    if (crossed) break;
  }
  if (!crossed) return false;
  if (wantNormal) {
    // Near a shallow cusp the two ends of a chord can be separated by
    // several pixels even when the radial error is one float ULP. Recover
    // the nearest tooth from its phase at the foot of the path instead.
    if (wear == 0.0 && inner == 0.0 && path.gap>1e-6 &&
        path.along>=0.0 && path.along<=path.len) {
      float theta = atan(path.offset.y,path.offset.x)-tilt;
      float phase = fract(0.5 + cut.x + path.along*cut.y + theta*(cut.z/tau))-0.5;
      float rate = cut.y + (cut.z/tau)*cross2(path.tangent,path.offset)/dot(path.offset,path.offset);
      float aligned = path.along-phase/rate;
      if (aligned>=0.0 && aligned<=path.len && abs(rate)>abs(cut.y)*0.25) s = aligned;
    }
    vec2 r = radialAt(path,s);
    vec2 unit = r/max(length(r),1e-10);
    vec2 feed = rot2(path.tangent,path.k*(s-path.along));
    vec2 velocity = feed-(tau*cut.y/cut.z)*perp(r);
    bool inside = inner>0.0 && length(r)<0.5*(inner+radius);
    float slope = inside ? -1.0/max(faceSlope,1e-10) :
      (radius<R && wear>0.0 ? 1.0/bevel : below/max(rim,1e-10));
    vec2 normal = normalize(perp(velocity));
    if ((dot(normal,unit)>0.0) != inside) normal = -normal;
    n = normalize(vec3(normal,-dot(normal,unit*slope+twist*perp(r))));
  }
  return true;
}
`;
