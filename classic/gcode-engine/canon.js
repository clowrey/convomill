// canon.js - the "canonical machining functions" sink. The interpreter calls these exactly
// where LinuxCNC's interpreter calls its canon functions (STRAIGHT_FEED, ARC_FEED, ...), with
// positions in the interpreter's program coordinates. This module
//   * records every call (for toCanonText, the rs274-style listing), and
//   * plays the role of the motion controller: it applies work offsets, G92, XY rotation and
//     units to turn program coordinates into world coordinates (tool tip, in output units),
//     builds the motion segments for the viewer, tessellates arcs, simulates probing and
//     estimates the run time.

import { MM_PER_INCH, rotate, findTurn, zeroPose, clonePose, AXES, InterpError } from './util.js';

const LIN = ['x', 'y', 'z', 'u', 'v', 'w'];

export class Canon {
  constructor(opts) {
    this.opts = opts;
    this.calls = [];          // {fn, args, n, line, file, sub}
    this.segments = [];
    this.messages = [];
    this.outMm = opts.outputUnits === 'mm';
    this.progMmPerUnit = 1;   // mm per program unit (USE_LENGTH_UNITS)
    this.g5x = zeroPose();    // mm / deg
    this.g92 = zeroPose();
    this.rot = 0;             // deg
    this.tlo = zeroPose();    // mm / deg
    this.machine = zeroPose(); // "machine" position (mm): rot(p+g92)+g5x+tlo
    this.plane = 'XY';
    this.feed = 0;            // program units / min (or per rev, or inverse-time rate)
    this.feedMode = 0;        // 0 per minute, 1 per rev
    this.speed = 0;
    this.spindle = 0;         // 0 stopped, 1 cw, -1 ccw
    this.syncPitch = 0;       // START_SPEED_FEED_SYNCH pitch (program units/rev)
    this.tool = opts.initialTool || 0;
    this.selectedTool = 0;
    this.time = { total: 0, feed: 0, rapid: 0, dwell: 0, toolChange: 0 };
    this.meta = null;         // {n, line, file, sub} of the block currently emitting
    this.probeResult = null;
    this.motionCount = 0;
    // what the standalone rs274 program would report as the current position (program
    // coordinates): the end of the last move, moved with origin and unit changes, not with
    // tool length offsets (see Interp.syncAfterToolChange)
    this.sai = zeroPose();
  }

  // ---- unit helpers ----
  toMm(v) { return v * this.progMmPerUnit; }
  out(mm) { return this.outMm ? mm : mm / MM_PER_INCH; }
  poseToMm(p) {
    const r = {};
    for (const k of AXES) r[k] = LIN.includes(k) ? p[k] * this.progMmPerUnit : p[k];
    return r;
  }

  // program coordinates (current offsets) -> machine (mm)
  progToMachine(p) {
    const m = this.poseToMm(p);
    for (const k of AXES) m[k] += this.g92[k];
    [m.x, m.y] = rotate(m.x, m.y, this.rot);
    for (const k of AXES) m[k] += this.g5x[k] + this.tlo[k];
    return m;
  }

  machineToProg(m) {
    const p = {};
    for (const k of AXES) p[k] = m[k] - this.g5x[k] - this.tlo[k];
    [p.x, p.y] = rotate(p.x, p.y, -this.rot);
    for (const k of AXES) {
      p[k] -= this.g92[k];
      if (LIN.includes(k)) p[k] /= this.progMmPerUnit;
    }
    return p;
  }

  // machine (mm) -> world tool tip [x,y,z,a,b,c] in output units
  tip(m) {
    return [this.out(m.x - this.tlo.x), this.out(m.y - this.tlo.y), this.out(m.z - this.tlo.z),
      m.a - this.tlo.a, m.b - this.tlo.b, m.c - this.tlo.c];
  }

  record(fn, args) {
    const mt = this.meta || {};
    this.calls.push({ fn, args, n: mt.n || null, line: mt.line ?? null, file: mt.file ?? null, sub: mt.sub ?? null });
    if (this.calls.length > this.opts.maxCanon) {
      const e = new Error(`Output limit exceeded (${this.opts.maxCanon} canonical commands)`);
      e.limit = true;
      throw e;
    }
  }

  feedMmPerMin() {
    if (this.feedMode === 1) return this.toMm(this.feed) * this.speed;
    return this.toMm(this.feed);
  }

  addSegment(seg, lengthMm, rateMmPerMin, kind) {
    const dt = rateMmPerMin > 0 ? (lengthMm / rateMmPerMin) * 60 : 0;
    seg.t0 = this.time.total;
    this.time.total += dt;
    this.time[kind] += dt;
    seg.t1 = this.time.total;
    seg.length = this.out(lengthMm);
    seg.tool = this.tool;
    seg.index = this.segments.length;
    this.segments.push(seg);
    if (this.segments.length > this.opts.maxSegments) {
      const e = new Error(`Output limit exceeded (${this.opts.maxSegments} motion segments)`);
      e.limit = true;
      throw e;
    }
  }

  linearMove(type, p, extra) {
    const mt = this.meta || {};
    const m0 = this.machine;
    const m1 = this.progToMachine(p);
    const len = Math.hypot(m1.x - m0.x, m1.y - m0.y, m1.z - m0.z);
    const rot = Math.hypot(m1.a - m0.a, m1.b - m0.b, m1.c - m0.c);
    const lengthMm = len > 1e-9 ? len : rot; // rotary-only move: degrees as "length"
    const seg = {
      type, start: this.tip(m0), end: this.tip(m1),
      line: mt.qline ?? mt.line ?? null, file: mt.qfile ?? mt.file ?? null, sub: mt.qsub ?? mt.sub ?? null, top: mt.top ?? null,
      feed: type === 'rapid' ? null : this.out(this.feedMmPerMin()),
      ...extra,
    };
    const rate = type === 'rapid' ? this.opts.rapidRateMm : this.feedMmPerMin();
    this.addSegment(seg, lengthMm, rate, type === 'rapid' ? 'rapid' : 'feed');
    this.machine = m1;
    return seg;
  }

  // ---------------- canon functions ----------------
  STRAIGHT_TRAVERSE(p) {
    this.record('STRAIGHT_TRAVERSE', [p.x, p.y, p.z, p.a, p.b, p.c]);
    this.sai = clonePose(p);
    this.linearMove('rapid', p);
  }

  STRAIGHT_FEED(p) {
    this.record('STRAIGHT_FEED', [p.x, p.y, p.z, p.a, p.b, p.c]);
    this.sai = clonePose(p);
    this.linearMove('feed', p);
  }

  // plane order: first/second axes in the arc plane, third = axis
  planeAxes() {
    if (this.plane === 'XZ') return ['z', 'x', 'y'];
    if (this.plane === 'YZ') return ['y', 'z', 'x'];
    return ['x', 'y', 'z'];
  }

  ARC_FEED(first, second, c1, c2, turn, axisEnd, abc) {
    this.record('ARC_FEED', [first, second, c1, c2, turn, axisEnd, abc.a, abc.b, abc.c]);
    const mt = this.meta || {};
    const [k1, k2, k3] = this.planeAxes();
    this.sai = { ...this.sai, [k1]: first, [k2]: second, [k3]: axisEnd, a: abc.a, b: abc.b, c: abc.c };
    const start = this.machineToProg(this.machine);
    const end = { ...start, a: abc.a, b: abc.b, c: abc.c, u: abc.u ?? start.u, v: abc.v ?? start.v, w: abc.w ?? start.w };
    end[k1] = first;
    end[k2] = second;
    end[k3] = axisEnd;
    const s1 = start[k1];
    const s2 = start[k2];
    const sweep = findTurn(s1, s2, c1, c2, turn, first, second);
    const r0 = Math.hypot(s1 - c1, s2 - c2);
    const r1 = Math.hypot(first - c1, second - c2);
    const a0 = Math.atan2(s2 - c2, s1 - c1);
    const segsPerTurn = this.opts.arcSegments;
    const n = Math.max(2, Math.ceil((Math.abs(sweep) / (2 * Math.PI)) * segsPerTurn));
    const pts = [];
    let lengthMm = 0;
    let prev = null;
    let mEnd = null;
    for (let i = 0; i <= n; i++) {
      const f = i / n;
      let q;
      if (i === n) q = end;
      else {
        const ang = a0 + sweep * f;
        const r = r0 + (r1 - r0) * f;
        q = { ...start };
        q[k1] = c1 + r * Math.cos(ang);
        q[k2] = c2 + r * Math.sin(ang);
        q[k3] = start[k3] + (axisEnd - start[k3]) * f;
        for (const k of ['a', 'b', 'c']) q[k] = start[k] + (end[k] - start[k]) * f;
      }
      const m = this.progToMachine(q);
      const t = this.tip(m);
      pts.push([t[0], t[1], t[2]]);
      if (prev) lengthMm += Math.hypot(m.x - prev.x, m.y - prev.y, m.z - prev.z);
      prev = m;
      if (i === n) mEnd = m;
    }
    // exact helix length (find_arc_length) in program units -> mm
    const exact = Math.hypot(((r0 + r1) / 2) * sweep, axisEnd - start[k3]);
    lengthMm = this.toMm(exact);
    const cprog = { ...start };
    cprog[k1] = c1;
    cprog[k2] = c2;
    cprog[k3] = start[k3];
    const cm = this.progToMachine(cprog);
    const ct = this.tip(cm);
    const nrm = { x: 0, y: 0, z: 0 };
    nrm[k3] = turn > 0 ? 1 : -1;
    const [nx, ny] = rotate(nrm.x, nrm.y, this.rot);
    const seg = {
      type: 'arc', start: this.tip(this.machine), end: this.tip(mEnd),
      line: mt.qline ?? mt.line ?? null, file: mt.qfile ?? mt.file ?? null, sub: mt.qsub ?? mt.sub ?? null, top: mt.top ?? null,
      feed: this.out(this.feedMmPerMin()),
      center: [ct[0], ct[1], ct[2]], normal: [nx, ny, nrm.z], dir: turn > 0 ? 1 : -1,
      turns: turn, plane: this.plane, radius: this.out(this.toMm(r1)), sweep, points: pts,
    };
    this.addSegment(seg, lengthMm, this.feedMmPerMin(), 'feed');
    this.machine = mEnd;
  }

  STRAIGHT_PROBE(p, type) {
    this.record('STRAIGHT_PROBE', [p.x, p.y, p.z, p.a, p.b, p.c]);
    const m0 = this.machine;
    const m1 = this.progToMachine(p);
    const startTip = this.tip(m0);
    const endTip = this.tip(m1);
    const names = ['G38.2', 'G38.3', 'G38.4', 'G38.5'];
    const gname = names[type] || 'G38.2';
    const model = this.opts.probe;
    let contact = null;  // fraction along the move
    let tripped = 0;
    let rs274 = false;
    if (model === 'rs274') {
      rs274 = true;
    } else {
      const radius = this.opts.toolRadiusOut ? this.opts.toolRadiusOut(this.tool) : 0;
      let res;
      if (typeof model === 'function') {
        const r = model({ start: startTip.slice(0, 3), end: endTip.slice(0, 3), type: gname, toolRadius: radius,
          units: this.outMm ? 'mm' : 'inch' });
        if (r && r.error) throw new InterpError(r.error);
        if (r && r.contact) {
          const d = [endTip[0] - startTip[0], endTip[1] - startTip[1], endTip[2] - startTip[2]];
          const L2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
          const f = L2 > 0 ? ((r.contact[0] - startTip[0]) * d[0] + (r.contact[1] - startTip[1]) * d[1]
            + (r.contact[2] - startTip[2]) * d[2]) / L2 : 0;
          res = { f: Math.min(1, Math.max(0, f)) };
        } else res = { f: null };
      } else {
        res = stockContact(this.opts.stock, startTip, endTip, radius, type >= 2);
        if (res.startInside) {
          if (type < 2) throw new InterpError('Probe is already tripped when starting G38.2 or G38.3 move');
        } else if (res.startInside === false && type >= 2) {
          throw new InterpError('Probe is already clear when starting G38.4 or G38.5 move');
        }
      }
      contact = res.f;
      if (contact === null) {
        if (type === 0) throw new InterpError('G38.2 move finished without making contact.');
        if (type === 2) throw new InterpError('G38.4 move finished without breaking contact.');
      } else tripped = 1;
    }
    let mStop;
    let probeProg;
    if (rs274) {
      // rs274 standalone: probe position = target; position backed off 0.01 in / 0.254 mm
      probeProg = { ...p };
      const back = this.progMmPerUnit === 1 ? 0.254 : 0.01;
      const p0 = this.machineToProg(m0);
      const L = Math.hypot(p.x - p0.x, p.y - p0.y, p.z - p0.z);
      const stop = { ...p };
      if (L > 0) {
        stop.x -= ((p.x - p0.x) / L) * back;
        stop.y -= ((p.y - p0.y) / L) * back;
        stop.z -= ((p.z - p0.z) / L) * back;
      }
      mStop = this.progToMachine(stop);
    } else {
      const f = contact === null ? 1 : contact;
      mStop = {};
      for (const k of AXES) mStop[k] = m0[k] + (m1[k] - m0[k]) * f;
      probeProg = this.machineToProg(mStop);
    }
    const mt = this.meta || {};
    const seg = {
      type: 'probe', start: startTip, end: this.tip(mStop),
      line: mt.line ?? null, file: mt.file ?? null, sub: mt.sub ?? null, top: mt.top ?? null,
      feed: this.out(this.feedMmPerMin()), target: endTip, tripped: !!tripped,
    };
    const len = Math.hypot(mStop.x - m0.x, mStop.y - m0.y, mStop.z - m0.z);
    this.addSegment(seg, len, this.feedMmPerMin(), 'feed');
    this.machine = mStop;
    this.sai = this.machineToProg(mStop);
    this.probeResult = { tripped, probe: probeProg, position: this.machineToProg(mStop) };
  }

  RIGID_TAP(p, scale) {
    this.record('RIGID_TAP', [p.x, p.y, p.z, scale]);
    const m0 = this.machine;
    const start = this.machineToProg(m0);
    const pitch = this.syncPitch;
    const rate = this.toMm(pitch) * this.speed;
    const savedFeed = this.feed;
    const savedMode = this.feedMode;
    // feed in for the viewer: report the synchronised rate
    const down = { ...start, x: p.x, y: p.y, z: p.z };
    const mt = this.meta || {};
    const mk = (type, a, b) => ({
      type, start: this.tip(a), end: this.tip(b), line: mt.line ?? null, file: mt.file ?? null,
      sub: mt.sub ?? null, top: mt.top ?? null, feed: this.out(rate), tap: true,
    });
    const m1 = this.progToMachine(down);
    const seg1 = mk('feed', m0, m1);
    this.addSegment(seg1, Math.hypot(m1.x - m0.x, m1.y - m0.y, m1.z - m0.z), rate, 'feed');
    const seg2 = mk('feed', m1, m0);
    this.addSegment(seg2, Math.hypot(m1.x - m0.x, m1.y - m0.y, m1.z - m0.z), rate * (scale || 1), 'feed');
    this.machine = m0;
    this.feed = savedFeed;
    this.feedMode = savedMode;
  }

  DWELL(sec) {
    this.record('DWELL', [sec]);
    if (sec > 0) {
      this.time.total += sec;
      this.time.dwell += sec;
    }
  }

  SET_FEED_RATE(f) { this.record('SET_FEED_RATE', [f]); this.feed = f; }
  SET_FEED_MODE(spindle, mode) { this.record('SET_FEED_MODE', [spindle, mode]); this.feedMode = mode; }
  SET_FEED_REFERENCE(ref) { this.record('SET_FEED_REFERENCE', [ref]); }
  SET_TRAVERSE_RATE(r) { this.record('SET_TRAVERSE_RATE', [r]); }

  USE_LENGTH_UNITS(u) {
    this.record('USE_LENGTH_UNITS', [u]);
    const newF = u === 'INCHES' ? MM_PER_INCH : 1;
    if (newF !== this.progMmPerUnit) {
      for (const k of LIN) this.sai[k] = (this.sai[k] * this.progMmPerUnit) / newF;
      // the stored feed is in program units: convert it, like emccanon does
      this.feed = (this.feed * this.progMmPerUnit) / newF;
      this.syncPitch = (this.syncPitch * this.progMmPerUnit) / newF;
    }
    this.progMmPerUnit = newF;
  }

  SET_G5X_OFFSET(index, p) {
    this.record('SET_G5X_OFFSET', [index, p.x, p.y, p.z, p.a, p.b, p.c]);
    const nw = this.poseToMm(p);
    for (const k of AXES) this.sai[k] += (this.g5x[k] - nw[k]) / (LIN.includes(k) ? this.progMmPerUnit : 1);
    this.g5x = nw;
  }

  SET_G92_OFFSET(p) {
    this.record('SET_G92_OFFSET', [p.x, p.y, p.z, p.a, p.b, p.c]);
    const nw = this.poseToMm(p);
    for (const k of AXES) this.sai[k] += (this.g92[k] - nw[k]) / (LIN.includes(k) ? this.progMmPerUnit : 1);
    this.g92 = nw;
  }

  SET_XY_ROTATION(deg) {
    this.record('SET_XY_ROTATION', [deg]);
    this.rot = deg;
  }

  USE_TOOL_LENGTH_OFFSET(p) {
    this.record('USE_TOOL_LENGTH_OFFSET', [p.x, p.y, p.z, p.a, p.b, p.c, p.u, p.v, p.w]);
    this.tlo = this.poseToMm(p);
  }

  SELECT_PLANE(pl) { this.record('SELECT_PLANE', [pl]); this.plane = pl; }
  SELECT_TOOL(t) { this.record('SELECT_TOOL', [t]); this.selectedTool = t; }
  START_CHANGE() { this.record('START_CHANGE', []); }
  CHANGE_TOOL(pocket, toolNumber) {
    this.record('CHANGE_TOOL', [pocket]);
    this.tool = toolNumber;
    const tc = this.opts.toolChangeTime || 0;
    this.time.total += tc;
    this.time.toolChange += tc;
  }
  CHANGE_TOOL_NUMBER(n, toolNumber) { this.record('CHANGE_TOOL_NUMBER', [n]); this.tool = toolNumber; }

  SET_SPINDLE_SPEED(s, rpm) { this.record('SET_SPINDLE_SPEED', [s, rpm]); this.speed = rpm; }
  START_SPINDLE_CLOCKWISE(s) { this.record('START_SPINDLE_CLOCKWISE', [s]); this.spindle = 1; }
  START_SPINDLE_COUNTERCLOCKWISE(s) { this.record('START_SPINDLE_COUNTERCLOCKWISE', [s]); this.spindle = -1; }
  STOP_SPINDLE_TURNING(s) { this.record('STOP_SPINDLE_TURNING', [s]); this.spindle = 0; }
  SET_SPINDLE_MODE(s, css) { this.record('SET_SPINDLE_MODE', [s, css]); }
  ORIENT_SPINDLE(s, angle, dir) { this.record('ORIENT_SPINDLE', [s, angle, dir]); }
  WAIT_SPINDLE_ORIENT_COMPLETE(t) { this.record('WAIT_SPINDLE_ORIENT_COMPLETE', [t]); }
  START_SPEED_FEED_SYNCH(s, pitch, vel) { this.record('START_SPEED_FEED_SYNCH', [s, pitch, vel]); this.syncPitch = pitch; }
  STOP_SPEED_FEED_SYNCH() { this.record('STOP_SPEED_FEED_SYNCH', []); }

  MIST_ON() { this.record('MIST_ON', []); }
  MIST_OFF() { this.record('MIST_OFF', []); }
  FLOOD_ON() { this.record('FLOOD_ON', []); }
  FLOOD_OFF() { this.record('FLOOD_OFF', []); }

  COMMENT(text) { this.record('COMMENT', [text]); }
  MESSAGE(text, kind = 'message') {
    this.record('MESSAGE', [text]);
    const mt = this.meta || {};
    this.messages.push({ type: kind, text, line: mt.line ?? null, file: mt.file ?? null });
  }
  // a message from the interpreter itself (a warning), not a canon call
  note(kind, text) {
    const mt = this.meta || {};
    this.messages.push({ type: kind, text, line: mt.line ?? null, file: mt.file ?? null });
  }
  // (PRINT, ...) is a plain printf in LinuxCNC, not a canon call. It is recorded (fn 'PRINT') so
  // that toCanonText can reproduce rs274's output, where it appears as a line without a counter.
  PRINT(text) {
    const mt = this.meta || {};
    this.record('PRINT', [text]);
    this.messages.push({ type: 'print', text, line: mt.line ?? null, file: mt.file ?? null });
  }

  SET_MOTION_CONTROL_MODE(mode, tol) { this.record('SET_MOTION_CONTROL_MODE', [mode, tol]); }
  SET_NAIVECAM_TOLERANCE(t) { this.record('SET_NAIVECAM_TOLERANCE', [t]); }

  PROGRAM_STOP() { this.record('PROGRAM_STOP', []); this.pause('M0'); }
  OPTIONAL_PROGRAM_STOP() { this.record('OPTIONAL_PROGRAM_STOP', []); this.pause('M1'); }
  PALLET_SHUTTLE() { this.record('PALLET_SHUTTLE', []); }
  PROGRAM_END() { this.record('PROGRAM_END', []); }
  ON_RESET() { this.record('ON_RESET', []); }
  FINISH() { this.record('FINISH', []); }
  pause(code) {
    const mt = this.meta || {};
    this.messages.push({ type: 'pause', text: code, line: mt.line ?? null, file: mt.file ?? null,
      time: this.time.total, segment: this.segments.length });
  }

  ENABLE_FEED_OVERRIDE() { this.record('ENABLE_FEED_OVERRIDE', []); }
  DISABLE_FEED_OVERRIDE() { this.record('DISABLE_FEED_OVERRIDE', []); }
  ENABLE_SPEED_OVERRIDE(s) { this.record('ENABLE_SPEED_OVERRIDE', [s]); }
  DISABLE_SPEED_OVERRIDE(s) { this.record('DISABLE_SPEED_OVERRIDE', [s]); }
  ENABLE_ADAPTIVE_FEED() { this.record('ENABLE_ADAPTIVE_FEED', []); }
  DISABLE_ADAPTIVE_FEED() { this.record('DISABLE_ADAPTIVE_FEED', []); }
  ENABLE_FEED_HOLD() { this.record('ENABLE_FEED_HOLD', []); }
  DISABLE_FEED_HOLD() { this.record('DISABLE_FEED_HOLD', []); }

  TURN_PROBE_ON() { this.record('TURN_PROBE_ON', []); }
  TURN_PROBE_OFF() { this.record('TURN_PROBE_OFF', []); }

  SET_MOTION_OUTPUT_BIT(i) { this.record('SET_MOTION_OUTPUT_BIT', [i]); }
  CLEAR_MOTION_OUTPUT_BIT(i) { this.record('CLEAR_MOTION_OUTPUT_BIT', [i]); }
  SET_AUX_OUTPUT_BIT(i) { this.record('SET_AUX_OUTPUT_BIT', [i]); }
  CLEAR_AUX_OUTPUT_BIT(i) { this.record('CLEAR_AUX_OUTPUT_BIT', [i]); }
  SET_MOTION_OUTPUT_VALUE(i, v) { this.record('SET_MOTION_OUTPUT_VALUE', [i, v]); }
  SET_AUX_OUTPUT_VALUE(i, v) { this.record('SET_AUX_OUTPUT_VALUE', [i, v]); }
  SET_TOOL_TABLE_ENTRY(idx, toolno, off, diameter, frontangle, backangle, orientation) {
    this.record('SET_TOOL_TABLE_ENTRY', [idx, toolno, off.x, off.y, off.z, off.a, off.b, off.c, off.u, off.v, off.w, diameter, frontangle, backangle, orientation]);
  }
  WAIT(index, inputType, waitType, timeout) { this.record('WAIT', [index, inputType, waitType, timeout]); }
}

// ---- probe contact with a stock box (world coordinates, output units) ----
// The probe is a cylinder of radius r whose bottom is the controlled point: it touches the
// box when the tip is within r of the box in XY and at or below the box top.
// Returns {f: fraction along the move or null, startInside}
export function stockContact(stock, s, e, r, leaving) {
  const st = stock || {};
  const min = st.min || [-Infinity, -Infinity, -Infinity];
  const max = st.max || [Infinity, Infinity, 0];
  const iv = intervalInRegion(min, max, r, s, e);
  const startInside = iv !== null && iv[0] <= 1e-12;
  if (!leaving) {
    if (startInside) return { f: 0, startInside: true };
    if (iv === null || iv[0] > 1) return { f: null, startInside: false };
    return { f: Math.max(0, iv[0]), startInside: false };
  }
  if (!startInside) return { f: null, startInside: false };
  if (iv[1] >= 1) return { f: null, startInside: true };
  return { f: iv[1], startInside: true };
}

function slab(s, d, lo, hi) {
  // t-interval where lo <= s + t d <= hi
  if (Math.abs(d) < 1e-15) return s >= lo && s <= hi ? [-Infinity, Infinity] : null;
  let a = (lo - s) / d;
  let b = (hi - s) / d;
  if (a > b) [a, b] = [b, a];
  if (Number.isNaN(a)) a = -Infinity;
  if (Number.isNaN(b)) b = Infinity;
  return [a, b];
}

function intersect(a, b) {
  if (!a || !b) return null;
  const lo = Math.max(a[0], b[0]);
  const hi = Math.min(a[1], b[1]);
  return lo <= hi ? [lo, hi] : null;
}

function discInterval(cx, cy, r, s, d) {
  if (!Number.isFinite(cx) || !Number.isFinite(cy) || r <= 0) return null;
  const fx = s[0] - cx;
  const fy = s[1] - cy;
  const A = d[0] * d[0] + d[1] * d[1];
  const B = 2 * (fx * d[0] + fy * d[1]);
  const C = fx * fx + fy * fy - r * r;
  if (A < 1e-30) return C <= 0 ? [-Infinity, Infinity] : null;
  const disc = B * B - 4 * A * C;
  if (disc < 0) return null;
  const q = Math.sqrt(disc);
  return [(-B - q) / (2 * A), (-B + q) / (2 * A)];
}

function intervalInRegion(min, max, r, s, e) {
  const d = [e[0] - s[0], e[1] - s[1], e[2] - s[2]];
  const zi = slab(s[2], d[2], -Infinity, max[2]);
  if (!zi) return null;
  const parts = [
    intersect(slab(s[0], d[0], min[0] - r, max[0] + r), slab(s[1], d[1], min[1], max[1])),
    intersect(slab(s[0], d[0], min[0], max[0]), slab(s[1], d[1], min[1] - r, max[1] + r)),
    discInterval(min[0], min[1], r, s, d), discInterval(max[0], min[1], r, s, d),
    discInterval(min[0], max[1], r, s, d), discInterval(max[0], max[1], r, s, d),
  ].filter(Boolean);
  if (!parts.length) return null;
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of parts) {
    lo = Math.min(lo, p[0]);
    hi = Math.max(hi, p[1]);
  }
  const res = intersect([lo, hi], zi);
  if (!res) return null;
  const clipped = intersect(res, [0, Infinity]);
  return clipped;
}
