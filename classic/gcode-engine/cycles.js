// cycles.js - canned cycles G73, G74, G81-G89 as LinuxCNC 2.9 expands them
// (interp_cycles.cc: convert_cycle, convert_cycle_xy/yz/zx, CYCLE_MACRO, convert_cycle_g8x).
// Mixed into Interp.

import { InterpError, G83_RAPID_DELTA, clonePose } from './util.js';

const E = (m) => new InterpError(m);

// plane -> [first, second, drill axis] and the name used in LinuxCNC's messages
const PLANES = {
  XY: { axes: ['x', 'y', 'z'], name: 'XY' },
  YZ: { axes: ['y', 'z', 'x'], name: 'YZ' },
  XZ: { axes: ['z', 'x', 'y'], name: 'XZ' },
};

export const cycleMethods = {
  convertCycle(motion, blk) {
    const s = this.s;
    if (s.feedMode === 'inv') throw E('Cannot use inverse time feed with canned cycles');
    if (s.compSide) throw E('Cannot use canned cycles with cutter compensation on');
    if (!blk.flags.r) {
      if (s.motion === motion) blk.r = s.cycle.r;
      else throw E('R clearance plane unspecified in cycle');
    }
    let l;
    if (blk.flags.l) {
      l = Math.round(blk.l);
      if (l === 0) throw E('Cannot do zero repeats of cycle');
    } else l = 1;
    this.cycleInPlane(motion, blk, PLANES[s.plane], l);
    s.cycle.l = l;
    s.cycle.r = blk.r;
    s.motion = motion;
  },

  cycleInPlane(motion, blk, plane, l) {
    const s = this.s;
    const f = blk.flags;
    const [ka, kb, kc] = plane.axes;
    const KC = kc.toUpperCase();
    if (s.motion !== motion && !f[kc]) throw E(`${KC} value unspecified in ${plane.name.toLowerCase()} plane canned cycle`);
    const zNum = f[kc] ? blk[kc] : s.cycle.cc;
    let currentCc = s.cur[kc];
    let oldCc;
    if (s.cycle.ilFlag) oldCc = s.cycle.il;
    else {
      oldCc = currentCc;
      s.cycle.il = currentCc;
      s.cycle.ilFlag = true;
    }
    let aa;
    let bb;
    let aaInc = 0;
    let bbInc = 0;
    let r;
    let cc;
    if (s.distance === 'abs') {
      r = blk.r;
      cc = zNum;
      if (plane.name === 'XY' && (f.radius || f.theta)) {
        const radius = f.radius ? blk.radius : Math.hypot(s.cur.y, s.cur.x);
        const theta = f.theta ? (blk.theta * Math.PI) / 180 : Math.atan2(s.cur.y, s.cur.x);
        aa = radius * Math.cos(theta);
        bb = radius * Math.sin(theta);
      } else {
        aa = f[ka] ? blk[ka] : s.cur[ka];
        bb = f[kb] ? blk[kb] : s.cur[kb];
      }
    } else {
      if (f[ka]) aaInc = blk[ka];
      if (f[kb]) bbInc = blk[kb];
      r = blk.r + oldCc;
      cc = r + zNum;
      aa = s.cur[ka];
      bb = s.cur[kb];
    }
    if (r < cc) throw E(`R less than ${kc} in cycle in ${plane.name.toLowerCase()} plane`);

    const pose = (a, b, c) => {
      const p = clonePose(s.cur);
      p[ka] = a;
      p[kb] = b;
      p[kc] = c;
      return p;
    };
    if (oldCc < r) {
      this.cc('STRAIGHT_TRAVERSE', pose(s.cur[ka], s.cur[kb], r));
      oldCc = r;
      currentCc = oldCc;
    }
    const clearCc = s.retract === 'r' ? r : oldCc;

    const saveMode = s.control;
    const saveTol = s.tolerance;
    const saveNaive = s.naivecam;
    if (saveMode !== 'path') this.cc('SET_MOTION_CONTROL_MODE', 'CANON_EXACT_PATH', 0);

    const trav = (a, b, c) => this.cc('STRAIGHT_TRAVERSE', pose(a, b, c));
    const feed = (a, b, c) => this.cc('STRAIGHT_FEED', pose(a, b, c));

    // per-cycle words (P dwell, Q peck, I J K for G87), remembered for later blocks
    const first = s.motion !== motion;
    const needP = { 820: 'g82', 860: 'g86', 880: 'g88', 890: 'g89' };
    let p = s.cycle.p;
    if (f.p) p = blk.p;
    else if (needP[motion] && first) throw E(`Dwell time p word missing with ${needP[motion]}`);
    if (needP[motion] || motion === 740 || motion === 840) s.cycle.p = p;
    let q = s.cycle.q;
    if (motion === 730 || motion === 830) {
      if (f.q) q = blk.q;
      else if (first) throw E(`Q word missing with ${motion === 730 ? 'g73' : 'g83'}`);
      if (q <= 0) throw E('Negative or zero q value used');
      s.cycle.q = q;
    }
    const dwell = (v) => this.cc('DWELL', v < 0 ? 0 : v);

    for (let repeat = l; repeat > 0; repeat--) {
      aa += aaInc;
      bb += bbInc;
      if (repeat === l && currentCc > r) {
        trav(aa, bb, currentCc);
        trav(aa, bb, r);
      } else {
        trav(aa, bb, clearCc);
        if (clearCc > r) trav(aa, bb, r);
      }
      switch (motion) {
        case 810:
          feed(aa, bb, cc);
          trav(aa, bb, clearCc);
          break;
        case 820:
          feed(aa, bb, cc);
          dwell(p);
          trav(aa, bb, clearCc);
          break;
        case 730:
        case 830: {
          const rapidDelta = s.units === 'mm' ? G83_RAPID_DELTA * 25.4 : G83_RAPID_DELTA;
          for (let d = r - q; d > cc; d -= q) {
            feed(aa, bb, d);
            if (motion === 830) trav(aa, bb, r);
            trav(aa, bb, d + rapidDelta);
          }
          feed(aa, bb, cc);
          trav(aa, bb, clearCc);
          break;
        }
        case 740:
        case 840: {
          const g84 = motion === 840;
          if (s.spindle === 'stop') throw E(`Spindle not turning in ${g84 ? 'G84' : 'G74'}`);
          if (g84 && s.spindle !== 'cw') throw E('Spindle turning counterclockwise in G84');
          if (!g84 && s.spindle !== 'ccw') throw E('Spindle turning clockwise in G74');
          const fo = s.feedOverride;
          const so = s.speedOverride;
          this.cc('DISABLE_FEED_OVERRIDE');
          this.cc('DISABLE_SPEED_OVERRIDE', 0);
          feed(aa, bb, cc);
          this.cc('STOP_SPINDLE_TURNING', 0);
          this.cc(g84 ? 'START_SPINDLE_COUNTERCLOCKWISE' : 'START_SPINDLE_CLOCKWISE', 0);
          dwell(p);
          feed(aa, bb, clearCc);
          this.cc('STOP_SPINDLE_TURNING', 0);
          this.cc(g84 ? 'START_SPINDLE_CLOCKWISE' : 'START_SPINDLE_COUNTERCLOCKWISE', 0);
          if (fo) this.cc('ENABLE_FEED_OVERRIDE');
          if (so) this.cc('ENABLE_SPEED_OVERRIDE', 0);
          break;
        }
        case 850:
          feed(aa, bb, cc);
          feed(aa, bb, r);
          trav(aa, bb, clearCc);
          break;
        case 860:
          if (s.spindle === 'stop') throw E('Spindle not turning in g86');
          feed(aa, bb, cc);
          dwell(p);
          this.cc('STOP_SPINDLE_TURNING', 0);
          trav(aa, bb, clearCc);
          this.cc(s.spindle === 'cw' ? 'START_SPINDLE_CLOCKWISE' : 'START_SPINDLE_COUNTERCLOCKWISE', 0);
          break;
        case 870: {
          if (s.spindle === 'stop') throw E('Spindle not turning in g87');
          const iw = { XY: ['i', 'j', 'k'], YZ: ['j', 'k', 'i'], XZ: ['k', 'i', 'j'] }[plane.name];
          const ci = f[iw[0]] ? blk[iw[0]] : s.cycle.i;
          const cj = f[iw[1]] ? blk[iw[1]] : s.cycle.j;
          let ck = f[iw[2]] ? blk[iw[2]] : s.cycle.k;
          s.cycle.i = ci;
          s.cycle.j = cj;
          s.cycle.k = ck;
          if (s.distance === 'inc') ck = cc + ck;
          const ox = aa + ci;
          const oy = bb + cj;
          const dir = s.spindle === 'cw' ? 2 : 3; // CANON_CLOCKWISE 2, CANON_COUNTERCLOCKWISE 3
          trav(ox, oy, r);
          this.cc('STOP_SPINDLE_TURNING', 0);
          this.cc('ORIENT_SPINDLE', 0, 0.0, dir);
          trav(ox, oy, cc);
          trav(aa, bb, cc);
          this.cc(dir === 2 ? 'START_SPINDLE_CLOCKWISE' : 'START_SPINDLE_COUNTERCLOCKWISE', 0);
          feed(aa, bb, ck);
          feed(aa, bb, cc);
          this.cc('STOP_SPINDLE_TURNING', 0);
          this.cc('ORIENT_SPINDLE', 0, 0.0, dir);
          trav(ox, oy, cc);
          trav(ox, oy, clearCc);
          trav(aa, bb, clearCc);
          this.cc(dir === 2 ? 'START_SPINDLE_CLOCKWISE' : 'START_SPINDLE_COUNTERCLOCKWISE', 0);
          break;
        }
        case 880:
          if (s.spindle === 'stop') throw E('Spindle not turning in g88');
          feed(aa, bb, cc);
          dwell(p);
          this.cc('STOP_SPINDLE_TURNING', 0);
          this.cc('PROGRAM_STOP');
          this.cc(s.spindle === 'cw' ? 'START_SPINDLE_CLOCKWISE' : 'START_SPINDLE_COUNTERCLOCKWISE', 0);
          break;
        case 890:
          feed(aa, bb, cc);
          dwell(p);
          feed(aa, bb, clearCc);
          break;
        default:
          throw E('Unknown canned cycle');
      }
    }
    s.cur[ka] = aa;
    s.cur[kb] = bb;
    s.cur[kc] = clearCc;
    s.cycle.cc = zNum;
    if (saveMode !== 'path') {
      this.cc('SET_MOTION_CONTROL_MODE', saveMode === 'stop' ? 'CANON_EXACT_STOP' : 'CANON_CONTINUOUS', saveTol);
      this.cc('SET_NAIVECAM_TOLERANCE', saveNaive);
    }
  },
};
