// cutcomp.js - cutter radius compensation (G41/G42), following LinuxCNC 2.9's
// convert_straight_comp1/2, convert_arc_comp1/2 and the canon queue in interp_queue.cc.
// Methods are mixed into Interp. Coordinates are "plane order": (first, second, third) is
// (x, y, z) in G17 and (z, x, y) in G18.

import {
  InterpError, TOLERANCE_CONCAVE_CORNER, TOLERANCE_EQUAL, SPIRAL_RELATIVE_TOLERANCE, M_PI_2, findTurn, clonePose,
} from './util.js';

const PI = Math.PI;
const E = (m) => new InterpError(m);
const toolInsideArc = (side, turn) => (side === 'left' && turn > 0) || (side === 'right' && turn < 0);

export const cutcompMethods = {
  compAxes() {
    return this.s.plane === 'XZ' ? ['z', 'x', 'y'] : ['x', 'y', 'z'];
  },

  compGetCurrent() {
    const [a, b, c] = this.compAxes();
    const cur = this.s.cur;
    return [cur[a], cur[b], cur[c]];
  },

  compSetCurrent(x, y, z) {
    const [a, b, c] = this.compAxes();
    const cur = this.s.cur;
    cur[a] = x;
    cur[b] = y;
    cur[c] = z;
  },

  compGetProgrammed() {
    const [a, b, c] = this.compAxes();
    const p = this.s.prog;
    return [p[a], p[b], p[c]];
  },

  compSetProgrammed(x, y, z) {
    const [a, b, c] = this.compAxes();
    const p = this.s.prog;
    p[a] = x;
    p[b] = y;
    p[c] = z;
  },

  setOtherAxes(end) {
    const cur = this.s.cur;
    for (const k of ['a', 'b', 'c', 'u', 'v', 'w']) cur[k] = end[k];
  },

  // move_endpoint_and_flush
  moveEndpointAndFlush(x, y) {
    if (!this.queue.length) return;
    const [k1, k2] = this.compAxes();
    const inch = this.s.units === 'inch';
    for (const q of this.queue) {
      if (q.kind === 'arc') {
        const a = q.arc;
        const r1 = Math.hypot(a.end1 - a.center1, a.end2 - a.center2);
        const l1 = a.originalTurns;
        a.end1 = x;
        a.end2 = y;
        const r2 = Math.hypot(a.end1 - a.center1, a.end2 - a.center2);
        const l2 = findTurn(this.endpoint[0], this.endpoint[1], a.center1, a.center2, a.turn, a.end1, a.end2);
        if (Math.abs(r1 - r2) > 0.01) {
          throw E(`BUG: cutter compensation has generated an invalid arc with mismatched radii r1 ${r1.toFixed(6)} r2 ${r2.toFixed(6)}`);
        }
        if (l1 && this.endpointValid && Math.abs(l2) > Math.abs(l1) + (inch ? 0.001 : 0.0254)) {
          throw E('Arc move in concave corner cannot be reached by the tool without gouging');
        }
      } else if (q.kind === 'traverse' || q.kind === 'feed') {
        const x1 = q.d[k1];
        const y1 = q.d[k2];
        const x2 = x - this.endpoint[0];
        const y2 = y - this.endpoint[1];
        const dot = x1 * x2 + y1 * y2;
        if (this.endpointValid && dot < 0) {
          throw E(q.kind === 'traverse'
            ? 'Straight traverse in concave corner cannot be reached by the tool without gouging'
            : 'Straight feed in concave corner cannot be reached by the tool without gouging');
        }
        q.p[k1] = x;
        q.p[k2] = y;
      }
    }
    this.dequeueCanons();
    this.setEndpoint(x, y);
  },

  convertStraightComp1(move, blk, end) {
    const s = this.s;
    const [k1, k2, k3] = this.compAxes();
    const px = end[k1];
    const py = end[k2];
    const pz = end[k3];
    const radius = s.compRadius;
    const side = s.compSide;
    const [cx, cy, cz] = this.compGetCurrent();
    const distance = Math.hypot(px - cx, py - cy);
    if (distance <= radius) throw E('Length of cutter compensation entry move is not greater than the tool radius');
    const alpha = Math.atan2(py - cy, px - cx) + (side === 'left' ? PI / 2 : -PI / 2);
    const ex = px + radius * Math.cos(alpha);
    const ey = py + radius * Math.sin(alpha);
    this.setEndpoint(cx, cy);
    this.enqueueStraight(move === 0 ? 'traverse' : 'feed', px - cx, py - cy, pz - cz, ex, ey, pz, end);
    s.compFirst = false;
    this.compSetCurrent(ex, ey, pz);
    this.setOtherAxes(end);
    this.compSetProgrammed(px, py, pz);
  },

  convertStraightComp2(move, blk, end) {
    const s = this.s;
    const [k1, k2, k3] = this.compAxes();
    const px = end[k1];
    const py = end[k2];
    const pz = end[k3];
    const [opx, opy, opz] = this.compGetProgrammed();
    const [cx, cy, cz] = this.compGetCurrent();
    const radius = s.compRadius;
    const side = s.compSide;
    const small = TOLERANCE_CONCAVE_CORNER;
    const kind = move === 0 ? 'traverse' : 'feed';
    let ex;
    let ey;
    if (py === opy && px === opx) {
      // no XY motion
      ex = cx;
      ey = cy;
      this.enqueueStraight(kind, px - opx, py - opy, pz - opz, cx, cy, pz, end);
    } else {
      let theta = Math.atan2(cy - opy, cx - opx);
      let alpha = Math.atan2(py - opy, px - opx);
      let beta;
      let gamma;
      if (side === 'left') {
        if (theta < alpha) theta += 2 * PI;
        beta = theta - alpha - M_PI_2;
        gamma = M_PI_2;
      } else {
        if (alpha < theta) alpha += 2 * PI;
        beta = alpha - theta - M_PI_2;
        gamma = -M_PI_2;
      }
      ex = px + radius * Math.cos(alpha + gamma);
      ey = py + radius * Math.sin(alpha + gamma);
      let midx = opx + radius * Math.cos(alpha + gamma);
      let midy = opy + radius * Math.sin(alpha + gamma);
      const front = this.queue[0];
      let concave;
      if (beta < -small || beta > PI + small) concave = true;
      else if (beta > PI - small && front && front.kind === 'arc'
        && ((side === 'right' && front.arc.turn > 0) || (side === 'left' && front.arc.turn < 0))) {
        // "h" shape: force above and right
        concave = true;
      } else concave = false;

      if (!concave && beta > small) {
        // convex corner: an arc around it (or two traverses for G0)
        this.moveEndpointAndFlush(cx, cy);
        if (move === 10) {
          this.enqueueArc(0.0, midx, midy, opx, opy, side === 'left' ? -1 : 1, cz, clonePose(end));
        } else {
          this.enqueueStraight('traverse', 0, 0, 0, midx, midy, cz, end);
        }
        this.dequeueCanons();
        this.setEndpoint(midx, midy);
      } else if (concave) {
        if (!front || front.kind !== 'arc') {
          // line -> line
          const halfcorner = (beta + PI) / 2;
          if (halfcorner === 0) throw E('Zero degree inside corner is invalid for cutter compensation');
          const retreat = radius / Math.tan(halfcorner);
          midx = cx + retreat * Math.cos(theta + gamma);
          midy = cy + retreat * Math.sin(theta + gamma);
          this.moveEndpointAndFlush(midx, midy);
        } else {
          // arc -> line
          const prev = front.arc;
          const oldrad = Math.hypot(prev.center2 - prev.end2, prev.center1 - prev.end1);
          const baseDir = Math.atan2(py - opy, px - opx);
          const th = prev.turn > 0 ? baseDir + M_PI_2 : baseDir - M_PI_2;
          const phi = Math.atan2(prev.center2 - opy, prev.center1 - opx);
          const inside = toolInsideArc(side, prev.turn);
          const oldradUncomp = inside ? oldrad + radius : oldrad - radius;
          const al = th - phi;
          const d = oldradUncomp * Math.cos(al);
          let angle;
          if (inside) {
            const l = (d - radius) / oldrad;
            if (l > 1 || l < -1) throw E("Arc to straight motion makes a corner the compensated tool can't fit in without gouging");
            angle = prev.turn > 0 ? -Math.acos(l) + th + PI : Math.acos(l) + th + PI;
          } else {
            const l = (d + radius) / oldrad;
            if (l > 1 || l < -1) throw E("Arc to straight motion makes a corner the compensated tool can't fit in without gouging");
            angle = prev.turn > 0 ? Math.acos(l) + th + PI : -Math.acos(l) + th + PI;
          }
          midx = prev.center1 + oldrad * Math.cos(angle);
          midy = prev.center2 + oldrad * Math.sin(angle);
          this.moveEndpointAndFlush(midx, midy);
        }
      } else {
        // no arc needed, not concave (colinear lines or tangent arc -> line)
        this.dequeueCanons();
        this.setEndpoint(cx, cy);
      }
      this.enqueueStraight(kind, px - opx, py - opy, pz - opz, ex, ey, pz, end);
    }
    this.compSetCurrent(ex, ey, pz);
    this.setOtherAxes(end);
    this.compSetProgrammed(px, py, pz);
  },

  arcDataCompR(move, side, toolRadius, cx, cy, ex, ey, bigRadius, p, tol) {
    const absR = Math.abs(bigRadius);
    if (absR <= toolRadius && ((side === 'left' && move === 30) || (side === 'right' && move === 20))) {
      throw E('Tool radius not less than arc radius with comp');
    }
    return this.arcDataR(move, null, cx, cy, ex, ey, bigRadius, p, tol);
  },

  arcDataCompIjk(move, side, toolRadius, x0, y0, ex, ey, absMode, i, j, p, radiusTol, spiralAbs, spiralRel) {
    const letters = this.s.plane === 'XZ' ? ['z', 'x'] : ['x', 'y'];
    const d = this.arcDataIjk(move, letters, x0, y0, ex, ey, absMode, i, j, p, radiusTol, spiralAbs, spiralRel);
    const arcRadius = Math.hypot(d.cx - x0, d.cy - y0);
    if (arcRadius <= toolRadius && ((side === 'left' && move === 30) || (side === 'right' && move === 20))) {
      throw E('Tool radius not less than arc radius with comp');
    }
    return d;
  },

  convertArcComp1(move, blk, end, off1, off2) {
    const s = this.s;
    const [k1, k2, k3] = this.compAxes();
    let ex = end[k1];
    let ey = end[k2];
    const ez = end[k3];
    const side = s.compSide;
    const toolRadius = s.compRadius;
    const t = this.arcTolerances();
    const p = this.turnsWord(blk);
    const [cx, cy, cz] = this.compGetCurrent();
    if (Math.hypot(ex - cx, ey - cy) <= toolRadius) {
      throw E('Radius of cutter compensation entry arc is not greater than the tool radius');
    }
    let d;
    if (blk.flags.r) d = this.arcDataCompR(move, side, toolRadius, cx, cy, ex, ey, blk.r, p, t.radiusTol);
    else d = this.arcDataCompIjk(move, side, toolRadius, cx, cy, ex, ey, s.ijk === 'abs', off1, off2, p, t.radiusTol, t.spiralAbs, SPIRAL_RELATIVE_TOLERANCE);
    let centerX = d.cx;
    let centerY = d.cy;
    const turn = d.turn;
    this.inverseTimeRateArc(cx, cy, cz, centerX, centerY, turn, ex, ey, ez, blk);
    let gamma;
    if (toolInsideArc(side, turn)) gamma = Math.atan2(centerY - ey, centerX - ex);
    else gamma = Math.atan2(ey - centerY, ex - centerX);
    s.compFirst = false;
    this.compSetProgrammed(ex, ey, ez);
    ex += toolRadius * Math.cos(gamma);
    ey += toolRadius * Math.sin(gamma);
    const bLen = Math.hypot(cy - ey, cx - ex) / 2;
    const ABang = Math.atan2(centerY - ey, centerX - ex);
    const Aang = Math.atan2(cy - ey, cx - ex) - ABang;
    if (Math.abs(Math.cos(Aang)) < TOLERANCE_EQUAL) throw E('Tool radius not less than arc radius with comp');
    const cLen = bLen / Math.cos(Aang);
    centerX = ex + cLen * Math.cos(ABang);
    centerY = ey + cLen * Math.sin(ABang);
    if (Math.abs(Math.hypot(centerX - ex, centerY - ey) - Math.hypot(centerX - cx, centerY - cy)) > t.spiralAbs) {
      throw E('Bug in tool radius comp');
    }
    this.enqueueArc(findTurn(cx, cy, centerX, centerY, turn, ex, ey), ex, ey, centerX, centerY, turn, ez, clonePose(end));
    this.compSetCurrent(ex, ey, ez);
    this.setOtherAxes(end);
  },

  convertArcComp2(move, blk, end, off1, off2) {
    const s = this.s;
    const [k1, k2, k3] = this.compAxes();
    const endX = end[k1];
    const endY = end[k2];
    const endZ = end[k3];
    const t = this.arcTolerances();
    const p = this.turnsWord(blk);
    const [opx, opy, opz] = this.compGetProgrammed();
    const [cx, cy, cz] = this.compGetCurrent();
    let d;
    if (blk.flags.r) d = this.arcDataR(move, null, opx, opy, endX, endY, blk.r, p, t.radiusTol);
    else {
      const letters = s.plane === 'XZ' ? ['z', 'x'] : ['x', 'y'];
      d = this.arcDataIjk(move, letters, opx, opy, endX, endY, s.ijk === 'abs', off1, off2, p, t.radiusTol, t.spiralAbs, SPIRAL_RELATIVE_TOLERANCE);
    }
    const centerx = d.cx;
    const centery = d.cy;
    const turn = d.turn;
    this.inverseTimeRateArc(opx, opy, opz, centerx, centery, turn, endX, endY, endZ, blk);
    const side = s.compSide;
    const toolRadius = s.compRadius;
    const arcRadius = Math.hypot(centerx - endX, centery - endY);
    let theta = Math.atan2(cy - opy, cx - opx);
    theta = side === 'left' ? theta - M_PI_2 : theta + M_PI_2;
    let delta = Math.atan2(centery - opy, centerx - opx);
    const alpha = move === 30 ? delta - M_PI_2 : delta + M_PI_2;
    let beta = side === 'left' ? theta - alpha : alpha - theta;
    beta = beta > 1.5 * PI ? beta - 2 * PI : beta < -M_PI_2 ? beta + 2 * PI : beta;
    let gamma;
    if ((side === 'left' && move === 30) || (side === 'right' && move === 20)) {
      gamma = Math.atan2(centery - endY, centerx - endX);
      if (arcRadius <= toolRadius) throw E('Tool radius not less than arc radius with comp');
    } else {
      gamma = Math.atan2(endY - centery, endX - centerx);
      delta += PI;
    }
    const newEndX = endX + toolRadius * Math.cos(gamma);
    const newEndY = endY + toolRadius * Math.sin(gamma);
    const small = TOLERANCE_CONCAVE_CORNER;
    const front = this.queue[0];
    if (beta < -small || beta > PI + small || (Math.abs(beta - PI) < small && !toolInsideArc(side, turn))) {
      // concave
      let midx;
      let midy;
      if (!front || front.kind !== 'arc') {
        // line -> arc
        const cyy = arcRadius * Math.sin(beta - M_PI_2);
        let angle;
        let dist;
        if (toolInsideArc(side, turn)) {
          dist = arcRadius - toolRadius;
          const l = (cyy + toolRadius) / dist;
          if (l > 1 || l < -1) throw E('Arc move in concave corner cannot be reached by the tool without gouging');
          angle = turn > 0 ? theta + Math.asin(l) : theta - Math.asin(l);
        } else {
          dist = arcRadius + toolRadius;
          const l = (cyy - toolRadius) / dist;
          if (l > 1 || l < -1) throw E('Arc move in concave corner cannot be reached by the tool without gouging');
          angle = turn > 0 ? theta + PI - Math.asin(l) : theta + PI + Math.asin(l);
        }
        midx = centerx + dist * Math.cos(angle);
        midy = centery + dist * Math.sin(angle);
      } else {
        // arc -> arc
        const prev = front.arc;
        const oldrad = Math.hypot(prev.center2 - prev.end2, prev.center1 - prev.end1);
        const newrad = toolInsideArc(side, turn) ? arcRadius - toolRadius : arcRadius + toolRadius;
        const arcCc = Math.hypot(prev.center2 - centery, prev.center1 - centerx);
        if (oldrad === 0 || arcCc === 0) throw E('Arc to arc motion is invalid because the arcs have the same center');
        const a = (oldrad * oldrad + arcCc * arcCc - newrad * newrad) / (2 * oldrad * arcCc);
        if (a > 1 || a < -1) throw E("Arc to arc motion makes a corner the compensated tool can't fit in without gouging");
        const pullback = Math.acos(a);
        const ccDir = Math.atan2(centery - prev.center2, centerx - prev.center1);
        let dir;
        if (toolInsideArc(side, prev.turn)) dir = turn > 0 ? ccDir + pullback : ccDir - pullback;
        else dir = turn > 0 ? ccDir - pullback : ccDir + pullback;
        midx = prev.center1 + oldrad * Math.cos(dir);
        midy = prev.center2 + oldrad * Math.sin(dir);
      }
      this.moveEndpointAndFlush(midx, midy);
      this.enqueueArc(findTurn(opx, opy, centerx, centery, turn, endX, endY), newEndX, newEndY, centerx, centery, turn, endZ, clonePose(end));
    } else if (beta > small) {
      // convex, two arcs
      const midx = opx + toolRadius * Math.cos(delta);
      const midy = opy + toolRadius * Math.sin(delta);
      this.dequeueCanons();
      this.enqueueArc(0.0, midx, midy, opx, opy, side === 'left' ? -1 : 1, cz, clonePose(end));
      this.dequeueCanons();
      this.setEndpoint(midx, midy);
      this.enqueueArc(findTurn(opx, opy, centerx, centery, turn, endX, endY), newEndX, newEndY, centerx, centery, turn, endZ, clonePose(end));
    } else {
      // convex, one arc
      this.dequeueCanons();
      this.setEndpoint(cx, cy);
      this.enqueueArc(findTurn(opx, opy, centerx, centery, turn, endX, endY), newEndX, newEndY, centerx, centery, turn, endZ, clonePose(end));
    }
    this.compSetProgrammed(endX, endY, endZ);
    this.compSetCurrent(newEndX, newEndY, endZ);
    this.setOtherAxes(end);
  },
};
