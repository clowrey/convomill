// interp.js - an RS274NGC interpreter that follows LinuxCNC 2.9's rs274ngc (interp_*.cc):
// reading, parameters, O-word control flow, the order of execution inside a block, modal state,
// offsets, tool length and radius compensation, canned cycles. It drives a Canon sink
// (canon.js) with the same canonical calls LinuxCNC's interpreter makes.

import { parseLine, peekOWord, GcodeError } from './parser.js';
import {
  MM_PER_INCH, TOLERANCE_EQUAL, TOLERANCE_INCH, TOLERANCE_MM, RADIUS_TOLERANCE_INCH, RADIUS_TOLERANCE_MM,
  CENTER_ARC_RADIUS_TOLERANCE_INCH, CENTER_ARC_RADIUS_TOLERANCE_MM, SPIRAL_RELATIVE_TOLERANCE, TINY,
  M_PI_2, rotate, findArcLength, findStraightLength, zeroPose, clonePose, AXES, fmtFixed, gName, InterpError,
} from './util.js';
import { cutcompMethods } from './cutcomp.js';
import { sinDeg, cosDeg, tanDeg, asinDeg, acosDeg, atan2Deg } from './ldtrig.js';
import { cycleMethods } from './cycles.js';

export const MAX_PARAMS = 5602; // RS274NGC_MAX_PARAMETERS: valid indices 1..5601
const SUB_LEVELS = 10;          // INTERP_SUB_ROUTINE_LEVELS

// G codes are kept as LinuxCNC does: value * 10 (G38.2 -> 382, G80 -> 800).
const GROUPS = {
  0: [40, 100, 280, 281, 300, 301, 520, 530, 920, 921, 922, 923],
  1: [0, 10, 20, 30, 330, 331, 382, 383, 384, 385, 730, 740, 760, 800, 810, 820, 830, 840, 850, 860, 870, 880, 890,
    50, 51, 52, 53],
  2: [170, 180, 190, 171, 181, 191],
  3: [900, 910],
  4: [901, 911],
  5: [930, 940, 950],
  6: [200, 210],
  7: [400, 410, 411, 420, 421],
  8: [430, 431, 432, 490],
  10: [980, 990],
  12: [540, 550, 560, 570, 580, 590, 591, 592, 593],
  13: [610, 611, 640],
  14: [960, 970],
  15: [70, 80],
};
const G_GROUP = new Map();
for (const [g, list] of Object.entries(GROUPS)) for (const c of list) G_GROUP.set(c, Number(g));
const UNSUPPORTED_G = new Set([50, 51, 52, 53, 330, 760, 70, 80, 171, 181, 191]);

const M_GROUP = new Map([
  [0, 4], [1, 4], [2, 4], [30, 4], [60, 4],
  [6, 6], [61, 6],
  [3, 7], [4, 7], [5, 7], [19, 7],
  [7, 8], [8, 8], [9, 8],
  [48, 9], [49, 9], [50, 9], [51, 9], [52, 9], [53, 9],
  [62, 5], [63, 5], [64, 5], [65, 5], [66, 5], [67, 5], [68, 5],
  [70, 10], [71, 10], [72, 10], [73, 10],
]);

const CYCLES = new Set([730, 740, 810, 820, 830, 840, 850, 860, 870, 880, 890]);
const ORIGIN_CODES = [540, 550, 560, 570, 580, 590, 591, 592, 593];

// round_to_int: nearbyint, ties to even
function roundToInt(v) {
  const r = Math.round(v);
  return r - v === 0.5 && r % 2 !== 0 ? r - 1 : r;
}

function isNearInt(v) {
  return Math.abs(v - Math.round(v)) < 0.0001;
}

export { InterpError };
const E = (msg) => new InterpError(msg);

export class Interp {
  constructor(opts, canon) {
    this.opts = opts;
    this.canon = canon;
    this.files = new Map();     // lower-case name -> {name, lines}
    this.subDefs = new Map();   // sub name -> {file, line}
    this.frames = [];
    this.skip = null;           // {label, kind: 'o' | 'sub' | 'findsub', ...} while skipping lines
    this.owords = new Map();    // o-word label table (LinuxCNC's offset_map), see controlFlow
    this.executedIf = false;
    this.doingBreak = false;
    this.doingContinue = false;
    this.blocks = 0;
    this.finished = false;
    this.queue = [];
    this.endpoint = [0, 0];
    this.endpointValid = false;
    this.meta = { n: 'N.....', line: null, file: null, sub: null };
    this.initSettings();
  }

  // ---------------------------------------------------------------- setup
  initSettings() {
    const o = this.opts;
    const params = new Float64Array(MAX_PARAMS);
    this.params = params;
    params[5599] = 1;      // (DEBUG,) enabled
    params[5220] = 1;
    for (const [k, v] of Object.entries(o.params || {})) {
      const i = Number(k);
      if (i >= 1 && i < MAX_PARAMS) params[i] = Number(v);
    }
    let originIndex = Math.round(params[5220]);
    if (originIndex < 1 || originIndex > 9) originIndex = 1;
    params[5220] = originIndex;
    this.globals = new Map();
    this.machineMmPerUnit = o.machineUnits === 'mm' ? 1 : MM_PER_INCH;
    const s = {
      units: o.initialUnits || 'mm',
      cur: zeroPose(),
      prog: { x: 0, y: 0, z: 0 },
      axisOffset: zeroPose(),
      originOffset: zeroPose(),
      originIndex,
      rotation: 0,
      toolOffset: zeroPose(),
      tloMode: 490,
      plane: 'XY',
      distance: 'abs',
      ijk: 'inc',
      feedMode: 'upm',
      feed: 0,
      speed: 0,
      spindle: 'stop',
      css: false,
      motion: 800,
      retract: 'r',
      control: 'cont',
      tolerance: 0,
      naivecam: 0,
      compSide: null,
      compRadius: 0,
      compFirst: true,
      compOrientation: 0,
      compMode: 400,
      arcNotAllowed: false,
      cycle: { cc: 0, r: 0, l: 1, p: -1, q: -1, i: 0, j: 0, k: 0, il: 0, ilFlag: false },
      currentTool: 0,
      currentPocket: 1,
      selectedTool: 0,
      // rs274 standalone starts with pocket 0 selected (M6 without T loads tool 0); LinuxCNC's
      // task starts with nothing prepared (M6 without T is an error)
      selectedPocket: this.opts.standalone ? 0 : -1,
      toolchangeFlag: false,
      mist: false,
      flood: false,
      feedOverride: true,
      speedOverride: true,
      adaptiveFeed: false,
      feedHold: true,
      probeFlag: false,
      returnValue: 0,
      valueReturned: 0,
      percent: false,
    };
    this.s = s;
    // the tool in the spindle at start
    if (o.initialTool) {
      s.currentTool = o.initialTool;
      s.currentPocket = o.initialTool;
    }
    this.loadOrigin(s.originIndex);
    if (params[5210]) {
      for (const [k, i] of [['x', 5211], ['y', 5212], ['z', 5213], ['a', 5214], ['b', 5215], ['c', 5216],
        ['u', 5217], ['v', 5218], ['w', 5219]]) {
        s.axisOffset[k] = this.userToProgLen(params[i], k);
      }
    }
    this.setToolParameters();
  }

  loadOrigin(index) {
    const s = this.s;
    const base = 5201 + index * 20;
    AXES.forEach((k, i) => { s.originOffset[k] = this.userToProgLen(this.params[base + i], k); });
    s.rotation = this.params[5210 + index * 20];
  }

  // user (machine / tool table / parameter) units <-> program units
  get progMmPerUnit() { return this.s.units === 'inch' ? MM_PER_INCH : 1; }
  userToProgLen(v, axis = 'x') {
    if (axis === 'a' || axis === 'b' || axis === 'c') return v;
    return (v * this.machineMmPerUnit) / this.progMmPerUnit;
  }
  progToUserLen(v, axis = 'x') {
    if (axis === 'a' || axis === 'b' || axis === 'c') return v;
    return (v * this.progMmPerUnit) / this.machineMmPerUnit;
  }

  toolEntry(t) {
    const tools = this.opts.toolTable;
    const e = tools.get(t);
    return e || null;
  }

  // find_tool_index: 0 = the spindle (the tool currently loaded)
  findToolIndex(t) {
    if (t === 0) return 0;
    if (!this.opts.toolTable.has(t)) throw E(`Requested tool ${t} not found in the tool table`);
    return t;
  }

  entryFor(idx) {
    const t = idx === 0 ? this.s.currentTool : idx;
    const e = this.toolEntry(t);
    return e || { diameter: 0, offset: zeroPose(), frontangle: 0, backangle: 0, orientation: 0 };
  }

  setToolParameters() {
    const p = this.params;
    const s = this.s;
    const e = this.toolEntry(s.currentTool);
    p[5400] = e ? s.currentTool : 0;
    const off = e ? e.offset : zeroPose();
    AXES.forEach((k, i) => { p[5401 + i] = off[k]; });
    p[5410] = e ? e.diameter : 0;
    p[5411] = e ? e.frontangle || 0 : 0;
    p[5412] = e ? e.backangle || 0 : 0;
    p[5413] = e ? e.orientation || 0 : 0;
  }

  // ---------------------------------------------------------------- canon plumbing
  cc(fn, ...args) {
    this.canon.meta = this.meta;
    this.canon[fn](...args);
  }

  // enqueue_* : immediate when the queue is empty, otherwise queued (interp_queue.cc)
  enq(fn, ...args) {
    if (this.queue.length === 0) this.cc(fn, ...args);
    else this.queue.push({ kind: 'call', fn, args, meta: this.meta });
  }

  enqueueStraight(kind, d1, d2, d3, p1, p2, p3, endPose) {
    // plane-ordered direction and position -> real x/y/z
    const [k1, k2, k3] = this.compAxes();
    const p = clonePose(endPose);
    p[k1] = p1;
    p[k2] = p2;
    p[k3] = p3;
    const d = { x: 0, y: 0, z: 0 };
    d[k1] = d1;
    d[k2] = d2;
    d[k3] = d3;
    this.queue.push({ kind, p, d, meta: this.meta });
  }

  enqueueArc(originalTurns, end1, end2, c1, c2, turn, end3, abc) {
    this.queue.push({ kind: 'arc', arc: { end1, end2, center1: c1, center2: c2, turn, end3, abc, originalTurns }, meta: this.meta });
  }

  dequeueCanons() {
    this.endpointValid = false;
    if (!this.queue.length) return;
    const q = this.queue;
    this.queue = [];
    const saved = this.meta;
    for (const item of q) {
      this.meta = { ...saved, line: item.meta.line, file: item.meta.file, sub: item.meta.sub, top: item.meta.top };
      if (item.kind === 'traverse') this.cc('STRAIGHT_TRAVERSE', item.p);
      else if (item.kind === 'feed') this.cc('STRAIGHT_FEED', item.p);
      else if (item.kind === 'arc') {
        const a = item.arc;
        this.cc('ARC_FEED', a.end1, a.end2, a.center1, a.center2, a.turn, a.end3, a.abc);
      } else this.cc(item.fn, ...item.args);
    }
    this.meta = saved;
  }

  setEndpoint(x, y) {
    this.endpoint = [x, y];
    this.endpointValid = true;
  }

  // ---------------------------------------------------------------- program loading
  addFile(name, text) {
    const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
    const f = { name, lines };
    this.files.set(name.toLowerCase(), f);
    return f;
  }

  findSubFile(name) {
    const key = name.toLowerCase();
    const src = this.opts.files || {};
    for (const [k, v] of Object.entries(src)) {
      const kk = k.toLowerCase().replace(/\.ngc$/, '');
      if (kk === key) {
        const fname = key + '.ngc';
        return this.files.get(fname) || this.addFile(fname, v);
      }
    }
    return null;
  }

  // ---------------------------------------------------------------- main loop
  run(programText) {
    const canon = this.canon;
    const s = this.s;
    const main = this.addFile(this.opts.fileName || 'program.ngc', programText);
    this.main = main;
    this.frames = [this.newFrame(null, null)];
    // Interp::init canon calls
    canon.meta = this.meta;
    this.cc('USE_LENGTH_UNITS', s.units === 'inch' ? 'INCHES' : 'MM');
    this.cc('SET_G5X_OFFSET', s.originIndex, this.originPose());
    this.cc('SET_G92_OFFSET', clonePose(s.axisOffset));
    this.cc('SET_XY_ROTATION', s.rotation);
    this.cc('SET_FEED_REFERENCE', 'CANON_XYZ');
    // startup code (RS274NGC_STARTUP_CODE)
    const startup = this.opts.startupCode;
    if (startup) {
      const startFile = this.addFile('<startup>', startup);
      for (let i = 0; i < startFile.lines.length; i++) {
        this.cur = { file: startFile, idx: i };
        const b = this.parse(startFile.lines[i]);
        if (!b.empty && !b.o) this.executeBlock(b);
      }
      this.dequeueCanons();
    }
    this.meta = { n: 'N.....', line: null, file: null, sub: null };
    this.cc('ON_RESET');
    this.pc = { file: main, line: 0 };
    // a leading '%' line
    const first = main.lines.findIndex((l) => l.trim() !== '');
    if (first >= 0 && /^\s*%\s*$/.test(main.lines[first])) {
      s.percent = true;
      this.pc.line = first + 1;
    }
    while (!this.finished) this.step();
  }

  newFrame(name, returnTo) {
    return {
      name, returnTo, named: new Map(), saved: null, contextValid: false, restoreOnReturn: false,
      savedParams: null,
    };
  }

  get frame() { return this.frames[this.frames.length - 1]; }

  parse(raw) {
    try {
      return parseLine(raw);
    } catch (e) {
      if (e instanceof GcodeError) throw E(e.message);
      throw e;
    }
  }

  lineMeta(file, idx, raw) {
    let t = raw.replace(/^[\t /]+/, '');
    let n = 'N.....';
    if (t[0] === 'N' || t[0] === 'n') {
      const m = /^[Nn](\d*)/.exec(t);
      n = ('N' + m[1]).padEnd(6, ' ');
    }
    // top: the line of the main program running at the outermost level (the o-call line while
    // inside a subroutine), so moves made by a subroutine can be traced back to the call
    const top = this.frames.length > 1 ? this.frames[1].returnTo.line : idx + 1;
    return { n, line: idx + 1, file: file.name, sub: this.frame.name, top };
  }

  step() {
    const f = this.pc.file;
    const idx = this.pc.line;
    if (++this.blocks > this.opts.maxBlocks) {
      throw E(`Too many blocks executed (limit ${this.opts.maxBlocks}); endless loop?`);
    }
    if (idx >= f.lines.length) {
      const sk = this.skip;
      if (sk && sk.kind === 'findsub') {
        throw E(`EOF in file:${f.name} seeking o-word: o<${sk.label}> from line: ${sk.from}`);
      }
      // also an unfinished if, loop or sub definition: LinuxCNC skips to the end of the file
      if (this.s.percent) throw E('File ended with no percent sign (%)');
      throw E('File ended with no percent sign (%) or program end (M2)');
    }
    this.pc.line = idx + 1;
    const raw = f.lines[idx];
    this.cur = { file: f, idx };
    this.meta = this.lineMeta(f, idx, raw);
    if (this.s.probeFlag) this.setProbeData();
    if (this.s.toolchangeFlag) this.syncAfterToolChange();
    if (this.skip) {
      // skipping: only o-words with the label being looked for are read
      const sk = this.skip;
      const ow = peekOWord(raw);
      if (!ow || ow.label !== sk.label) return;
      if (sk.kind === 'sub') {
        if (ow.keyword === 'endsub') this.skip = null; // end of a definition
        return;
      }
      if (sk.kind === 'findsub') {
        if (ow.keyword !== 'sub') return;
        this.skip = null;
        this.subDefs.set(sk.label, { file: f, line: idx });
        this.enterSub(sk.call, f, idx);
        return;
      }
      if (ow.keyword === 'sub' || ow.keyword === 'endsub' || ow.keyword === 'return' || ow.keyword === 'call') return;
      this.controlFlow(this.parse(raw));
      return;
    }
    const b = this.parse(raw);
    if (b.percent) {
      if (this.s.percent) {
        // the closing '%': the program ends here
        this.dequeueCanons();
        this.cc('FINISH');
        this.finished = true;
        this.endedWithPercent = true;
      }
      return;
    }
    if (b.o) {
      this.controlFlow(b);
      return;
    }
    if (b.empty) return;
    if (b.blockDelete && this.opts.blockDelete) return;
    this.executeBlock(b);
  }

  // After M6 / M61 LinuxCNC reads the position back from the machine when it reads the next line.
  // On a real machine that is where the interpreter thinks it is. The standalone rs274 program
  // (option standalone) reports the end of its last move instead, ignoring tool length offsets
  // set since, so a G43 on the M6 line seems not to move the tool: reproduce that.
  syncAfterToolChange() {
    const s = this.s;
    s.toolchangeFlag = false;
    if (!this.opts.standalone) return;
    const p = this.canon.sai;
    for (const k of AXES) s.cur[k] = p[k];
    [s.cur.x, s.cur.y] = rotate(s.cur.x, s.cur.y, -s.rotation);
  }

  // ---------------------------------------------------------------- O-words
  // Like LinuxCNC (interp_o_word.cc), one table holds every o-word label seen in the run (its
  // offset_map). Loop and if labels are keyed with the name of the running subroutine, so each
  // label belongs to one statement per subroutine: using it again on another line is an error,
  // and a recursive call shares the entry (and a repeat count) with its caller.
  // A single "skipping" state, executedIf, doingBreak and doingContinue flag follow LinuxCNC too.

  okey(label) {
    return `${this.frame.name || ''}#${label}`;
  }

  startSkip(label, kind = 'o') {
    this.skip = { label, kind };
  }

  loopBack(e) {
    e.iters = (e.iters || 0) + 1;
    if (e.iters > this.opts.maxLoopIterations) {
      throw E(`Loop o${this.fmtLabel(e.label)} exceeded ${this.opts.maxLoopIterations} iterations (endless loop?)`);
    }
    this.pc = { file: e.file, line: e.line };
  }

  fmtLabel(label) {
    return /^\d+$/.test(label) ? label : `<${label}>`;
  }

  controlFlow(b) {
    const o = b.o;
    const label = o.label;
    const kw = o.keyword;
    const idx = this.cur.idx;
    const n = idx + 1;
    const raw = this.cur.file.lines[idx];
    switch (kw) {
      case 'sub': {
        // at call level > 0 a sub line only marks the start of the body being run
        if (this.frames.length > 1) return;
        const prev = this.subDefs.get(label);
        const fname = this.cur.file.name;
        if (prev) {
          // LinuxCNC compares line numbers only
          if (prev.line === idx) throw E(`File:${fname} line:${n} sub: o|${label}| found in illegal location`);
          throw E(`File:${fname} line:${n} redefining sub: o|${label}| already defined in file:${prev.file.name}`);
        }
        this.subDefs.set(label, { file: this.cur.file, line: idx });
        this.startSkip(label, 'sub');
        return;
      }
      case 'endsub':
      case 'return': {
        if (this.frames.length <= 1) throw E(`${n}: not in a subroutine definition: '${raw}'`);
        const v = o.expr ? this.evalExpr(o.expr) : null;
        this.doReturn(v);
        return;
      }
      case 'call': {
        const args = o.args.map((a) => this.evalExpr(a));
        this.doCall(label, args);
        return;
      }
      default:
    }
    // read-time evaluation: the condition is evaluated whenever the line is read
    const test = o.expr ? this.evalExpr(o.expr) : 0;
    const key = this.okey(label);
    const m = this.owords;
    let e = m.get(key);
    const save = (type) => {
      e = { type, label, key, file: this.cur.file, line: idx, repeatCount: -1, iters: 0 };
      m.set(key, e);
    };
    const where = () => `(found '${e.type}' in line ${e.line + 1})`;
    const undef = () => E(`${n}: undefined O-word label: '${raw}'`);
    switch (kw) {
      case 'do':
        this.skip = null;
        if (!e) save('do');
        return;
      case 'repeat':
        if (e && e.line !== idx) throw E(`${n}: duplicate O-word label: '${raw}' - defined in line ${e.line + 1}`);
        if (!e) save('repeat');
        this.skip = null;
        if (e.type === 'repeat') {
          if (e.repeatCount === -1) e.repeatCount = roundToInt(test);
          if (e.repeatCount > 0) e.repeatCount--;
          else {
            this.startSkip(label);
            e.repeatCount = -1;
          }
        }
        return;
      case 'while':
        if (e && e.type !== 'do' && e.line !== idx) {
          throw E(`${n}: duplicate O-word label: '${raw}' - defined in line ${e.line + 1}`);
        }
        if (!e) save('while');
        this.skip = null;
        if (e.type === 'while') {
          if (!test) this.startSkip(label);
        } else if (test && !this.doingBreak) {
          this.loopBack(e); // the end of a do ... while loop
        } else {
          this.doingBreak = false;
          e.iters = 0;
        }
        return;
      case 'if':
        if (e && e.line !== idx) throw E(`${n}: duplicate O-word label - already defined in line ${e.line + 1}: '${raw}'`);
        if (!e) save('if');
        if (test) {
          this.skip = null;
          this.executedIf = true;
        } else {
          this.startSkip(label);
          this.executedIf = false;
        }
        return;
      case 'elseif':
      case 'else':
        if (!e) throw undef();
        if (e.type !== 'if') throw E(`${n}: no matching 'if' label: '${raw}' ${where()}`);
        if (this.executedIf) {
          this.startSkip(label);
          return;
        }
        if (kw === 'elseif') {
          if (test) {
            this.skip = null;
            this.executedIf = true;
          }
        } else if (this.skip && this.skip.label === label) {
          this.skip = null;
          this.executedIf = true;
        }
        return;
      case 'endif':
        if (!e) throw undef();
        if (e.type !== 'if') throw E(`${n}: no matching label: '${key}' ${where()}: '${raw}'`);
        this.skip = null;
        this.executedIf = true;
        return;
      case 'break':
      case 'continue':
        if (!e) throw undef();
        if (e.type !== 'while' && e.type !== 'do') throw E(`${n}: no matching while/do label: '${raw}' ${where()}`);
        if (kw === 'break') {
          this.startSkip(label);
          this.doingBreak = true;
        } else {
          if (this.skip && this.skip.label === label) return;
          this.startSkip(label);
          this.doingContinue = true;
        }
        return;
      case 'endrepeat':
      case 'endwhile': {
        if (!e) throw undef();
        if (e.type !== (kw === 'endrepeat' ? 'repeat' : 'while')) throw E(`${n}: no matching label: '${raw}' ${where()}`);
        if (this.skip && this.skip.label === label) {
          this.skip = null;
          if (this.doingContinue) {
            this.doingContinue = false;
            this.loopBack(e);
          } else {
            e.iters = 0; // the loop is over
          }
          return;
        }
        this.loopBack(e);
        return;
      }
      default:
        throw E(`Unknown O-word statement ${kw}`);
    }
  }

  // o<name> call: a sub seen before, else <name>.ngc on the subroutine path, else further down
  // the current file (LinuxCNC's control_back_to)
  doCall(label, args) {
    if (this.frames.length >= SUB_LEVELS) throw E('Too many subroutine levels');
    const call = { label, args, returnTo: { file: this.pc.file, line: this.pc.line } };
    const def = this.subDefs.get(label);
    if (def) {
      this.enterSub(call, def.file, def.line);
      return;
    }
    const sf = this.findSubFile(label);
    if (sf) {
      this.pc = { file: sf, line: 0 };
      this.skip = { label, kind: 'findsub', call, from: 0 };
      return;
    }
    this.skip = { label, kind: 'findsub', call, from: this.cur.idx + 1 };
  }

  enterSub(call, file, line) {
    const fr = this.newFrame(call.label, call.returnTo);
    fr.savedParams = this.params.slice(1, 31);
    for (let i = 0; i < 30; i++) this.params[i + 1] = i < call.args.length ? call.args[i] : 0;
    this.frames.push(fr);
    this.pc = { file, line: line + 1 };
  }

  doReturn(value) {
    const fr = this.frames.pop();
    if (value === null) {
      this.s.returnValue = 0;
      this.s.valueReturned = 0;
    } else {
      this.s.returnValue = value;
      this.s.valueReturned = 1;
    }
    for (let i = 0; i < 30; i++) this.params[i + 1] = fr.savedParams[i];
    if (fr.restoreOnReturn && fr.contextValid && fr.saved) this.restoreSettings(fr.saved);
    this.pc = { file: fr.returnTo.file, line: fr.returnTo.line };
  }

  // ---------------------------------------------------------------- parameters & expressions
  paramIndex(v) {
    if (!isNearInt(v)) throw E('Non integer value for integer');
    const i = Math.round(v);
    if (i < 1 || i >= MAX_PARAMS) throw E('Parameter number out of range');
    return i;
  }

  readParam(i) {
    if (i >= 5420 && i <= 5428) {
      const k = AXES[i - 5420];
      return this.s.cur[k];
    }
    return this.params[i];
  }

  predefined(name) {
    const s = this.s;
    switch (name) {
      case '_vmajor': return 2.9;
      case '_vminor': return 0.4;
      case '_line': return this.cur ? this.cur.idx + 1 : 0;
      case '_motion_mode': return s.motion;
      case '_plane': return s.plane === 'XY' ? 170 : s.plane === 'XZ' ? 180 : 190;
      case '_ccomp': return s.compMode;
      case '_metric': return s.units === 'mm' ? 1 : 0;
      case '_metric_machine': return this.machineMmPerUnit === 1 ? 1 : 0;
      case '_imperial': return s.units === 'inch' ? 1 : 0;
      case '_absolute': return s.distance === 'abs' ? 1 : 0;
      case '_incremental': return s.distance === 'inc' ? 1 : 0;
      case '_inverse_time': return s.feedMode === 'inv' ? 1 : 0;
      case '_units_per_minute': return s.feedMode === 'upm' ? 1 : 0;
      case '_units_per_rev': return s.feedMode === 'upr' ? 1 : 0;
      case '_coord_system': return ORIGIN_CODES[s.originIndex - 1];
      case '_tool_offset': return s.tloMode !== 490 ? 1 : 0;
      case '_retract_r_plane': return s.retract === 'r' ? 1 : 0;
      case '_retract_old_z': return s.retract === 'oldz' ? 1 : 0;
      case '_spindle_rpm_mode': return s.css ? 0 : 1;
      case '_spindle_css_mode': return s.css ? 1 : 0;
      case '_ijk_absolute_mode': return s.ijk === 'abs' ? 1 : 0;
      case '_lathe_diameter_mode': return 0;
      case '_lathe_radius_mode': return 0;
      case '_spindle_on': return s.spindle !== 'stop' ? 1 : 0;
      case '_spindle_cw': return s.spindle === 'cw' ? 1 : 0;
      case '_mist': return s.mist ? 1 : 0;
      case '_flood': return s.flood ? 1 : 0;
      case '_speed_override': return s.speedOverride ? 1 : 0;
      case '_feed_override': return s.feedOverride ? 1 : 0;
      case '_adaptive_feed': return s.adaptiveFeed ? 1 : 0;
      case '_feed_hold': return s.feedHold ? 1 : 0;
      case '_feed': return s.feed;
      case '_rpm': return s.speed;
      case '_x': case '_y': case '_z': case '_a': case '_b': case '_c': case '_u': case '_v': case '_w':
        return s.cur[name[1]];
      case '_current_tool': return s.currentTool;
      case '_current_pocket': return s.currentPocket;
      case '_selected_tool': return s.selectedTool;
      case '_selected_pocket': return s.selectedPocket;
      case '_value': return s.returnValue;
      case '_value_returned': return s.valueReturned;
      case '_call_level': return this.frames.length - 1;
      case '_remap_level': return 0;
      case '_task': return this.opts.task ? 1 : 0;
      default: return undefined;
    }
  }

  namedExists(name) {
    if (name[0] === '_') return this.predefined(name) !== undefined || this.globals.has(name);
    return this.frame.named.has(name);
  }

  getNamed(name) {
    if (name[0] === '_') {
      const v = this.predefined(name);
      if (v !== undefined) return v;
      if (this.globals.has(name)) return this.globals.get(name);
    } else if (this.frame.named.has(name)) {
      return this.frame.named.get(name);
    }
    throw E(`Named parameter #<${name}> not defined`);
  }

  setNamed(name, v) {
    if (name[0] === '_') {
      if (this.predefined(name) !== undefined) throw E(`Cannot assign to read-only parameter #<${name}>`);
      this.globals.set(name, v);
    } else {
      this.frame.named.set(name, v);
    }
  }

  evalExpr(n) {
    switch (n.t) {
      case 'num': return n.v;
      case 'neg': return -this.evalExpr(n.arg);
      case 'param': return this.readParam(this.paramIndex(this.evalExpr(n.index)));
      case 'named': return this.getNamed(n.name);
      case 'exists': return this.namedExists(n.name) ? 1 : 0;
      case 'atan': {
        const y = this.evalExpr(n.y);
        const x = this.evalExpr(n.x);
        return atan2Deg(y, x);
      }
      case 'fn': return this.unary(n.name, this.evalExpr(n.arg));
      case 'bin': return this.binary(n.op, this.evalExpr(n.left), this.evalExpr(n.right));
      default: throw E('Bad expression');
    }
  }

  unary(name, v) {
    switch (name) {
      case 'abs': return v < 0 ? -v : v;
      case 'acos':
        if (v < -1 || v > 1) throw E('Argument to acos out of range');
        return acosDeg(v);
      case 'asin':
        if (v < -1 || v > 1) throw E('Argument to asin out of range');
        return asinDeg(v);
      case 'cos': return cosDeg(v);
      case 'sin': return sinDeg(v);
      case 'tan': return tanDeg(v);
      case 'exp': return Math.exp(v);
      case 'fix': return Math.floor(v);
      case 'fup': return Math.ceil(v);
      case 'ln':
        if (v <= 0) throw E('Zero or negative argument to ln');
        return Math.log(v);
      case 'round': return Math.trunc(v + (v < 0 ? -0.5 : 0.5));
      case 'sqrt':
        if (v < 0) throw E('Negative argument to sqrt');
        return Math.sqrt(v);
      default: throw E(`Unknown function ${name}`);
    }
  }

  binary(op, l, r) {
    switch (op) {
      case 'pow':
        if (l < 0 && Math.floor(r) !== r) throw E('Attempt to raise negative to non integer power');
        return Math.pow(l, r);
      case 'mul': return l * r;
      case 'div':
        if (r === 0) throw E('Attempt to divide by zero');
        return l / r;
      case 'mod': {
        let v = l % r;
        if (v < 0) v += Math.abs(r);
        return v;
      }
      case 'add': return l + r;
      case 'sub': return l - r;
      case 'eq': return Math.abs(l - r) < TOLERANCE_EQUAL ? 1 : 0;
      case 'ne': return Math.abs(l - r) >= TOLERANCE_EQUAL ? 1 : 0;
      case 'le': return Math.abs(l - r) < TOLERANCE_EQUAL || l <= r ? 1 : 0;
      case 'ge': return Math.abs(l - r) < TOLERANCE_EQUAL || l >= r ? 1 : 0;
      case 'lt': return l < r ? 1 : 0;
      case 'gt': return l > r ? 1 : 0;
      case 'and': return l === 0 || r === 0 ? 0 : 1;
      case 'or': return l !== 0 || r !== 0 ? 1 : 0;
      case 'xor': return (l !== 0) !== (r !== 0) ? 1 : 0;
      default: throw E(`Unknown operator ${op}`);
    }
  }

  // convert_param_comment: (DEBUG,) / (PRINT,) / (ABORT,) text expansion
  expandComment(text) {
    let out = '';
    let digits = 6;
    let i = 0;
    while (i < text.length) {
      const c = text[i];
      if (c === '%') {
        if (text[i + 1] === 'd') { digits = 0; i += 2; continue; }
        if (text[i + 1] === 'f') { digits = 4; i += 2; continue; }
        if (text[i + 1] === '.' && /[0-9]/.test(text[i + 2] || '') && text[i + 3] === 'f') {
          digits = Number(text[i + 2]);
          i += 4;
          continue;
        }
        out += '%';
        i++;
        continue;
      }
      if (c === '#') {
        let v;
        let ok = false;
        if (text[i + 1] === '<') {
          const end = text.indexOf('>', i + 2);
          if (end < 0) { out += c; i++; continue; }
          const name = text.slice(i + 2, end).toLowerCase().replace(/\s+/g, '');
          i = end + 1;
          try {
            v = this.getNamed(name);
            ok = true;
          } catch { ok = false; }
        } else if (/[0-9]/.test(text[i + 1] || '')) {
          let j = i + 1;
          while (j < text.length && /[0-9]/.test(text[j])) j++;
          const n = Number(text.slice(i + 1, j));
          i = j;
          if (n >= 1 && n < MAX_PARAMS) {
            v = this.readParam(n);
            ok = true;
          }
        } else {
          out += c;
          i++;
          continue;
        }
        if (ok) {
          if (v === 0) v = 0; // -0 -> 0
          const sv = fmtFixed(v, digits);
          out += sv.length >= 30 ? '######' : sv; // snprintf into char[30]
        } else out += '######';
        continue;
      }
      out += c;
      i++;
    }
    return out;
  }

  convertComment(text) {
    const t = text.replace(/^[ \t]+/, '');
    const low = t.toLowerCase();
    if (low.startsWith('msg,')) { this.cc('MESSAGE', t.slice(4)); return; }
    if (low.startsWith('debug,')) {
      if (this.params[5599] > 0) this.cc('MESSAGE', this.expandComment(t.slice(6)), 'debug');
      return;
    }
    if (low.startsWith('print,')) { this.cc('PRINT', this.expandComment(t.slice(6))); return; }
    if (low.startsWith('abort,')) throw E(this.expandComment(t.slice(6)));
    if (low.startsWith('log,') || low.startsWith('logopen,') || low.startsWith('logappend,')
      || low.startsWith('logclose') || low.startsWith('py,') || low.startsWith('pyrun,') || low.startsWith('pyreload')) {
      return;
    }
    this.enq('COMMENT', text);
  }

  // ---------------------------------------------------------------- block reading
  // Evaluate words (read time), check codes, then apply parameter settings.
  readBlock(b) {
    const blk = {
      g: [], m: [], gModes: new Map(), mModes: new Map(), comment: b.comments.length ? b.comments[b.comments.length - 1] : null,
      flags: {},
    };
    for (const { letter, expr } of b.words) {
      const v = this.evalExpr(expr);
      if (letter === 'g') {
        const t = v * 10;
        let g = Math.floor(t);
        const frac = t - g;
        if (frac > 0.999) g += 1;
        else if (frac > 0.001) throw E('G code out of range');
        if (g < 0) throw E('Negative g code used');
        if (g > 999 * 10) throw E('G code out of range');
        if (!G_GROUP.has(g)) throw E('Unknown g code used');
        if (UNSUPPORTED_G.has(g)) throw E(`${gName(g)} is not supported by the simulator`);
        const grp = G_GROUP.get(g);
        if (blk.gModes.has(grp)) throw E('Two g codes used from same modal group');
        blk.gModes.set(grp, g);
        blk.g.push(g);
      } else if (letter === 'm') {
        if (!isNearInt(v)) throw E('Non integer value for integer');
        const m = Math.round(v);
        if (m < 0) throw E('Negative m code used');
        let grp = M_GROUP.get(m);
        if (grp === undefined) {
          if (m >= 100 && m <= 199) throw E(`Unknown m code used: M${m}`);
          if (m === 98 || m === 99) throw E(`M${m} is not supported by the simulator (use O-word subroutines)`);
          throw E(`Unknown m code used: M${m}`);
        }
        if (blk.mModes.has(grp)) throw E('Two m codes used from same modal group');
        blk.mModes.set(grp, m);
        blk.m.push(m);
        if (blk.m.length > 4) throw E('Too many m codes on line');
      } else {
        const key = letter === '$' ? 'dollar' : letter === '@' ? 'radius' : letter === '^' ? 'theta' : letter;
        blk[key] = v;
        blk.flags[key] = true;
        if (['h', 't', 'l'].includes(letter)) {
          if (!isNearInt(v)) throw E('Non integer value for integer');
          if (v < 0) {
            throw E(letter === 't' ? 'Negative tool id (tool not found)' : letter === 'h' ? 'Negative h word used' : 'Negative l word used');
          }
        }
      }
    }
    // parameter settings: values are read now, stored after the whole line is read
    const numbered = [];
    const named = [];
    for (const a of b.assigns) {
      const v = this.evalExpr(a.expr);
      if (a.target.kind === 'num') {
        const i = this.paramIndex(this.evalExpr(a.target.index));
        if (i >= 5400 && i <= 5428) throw E('Parameter is readonly');
        numbered.push([i, v]);
      } else {
        named.push([a.target.name, v]);
      }
    }
    blk.numbered = numbered;
    blk.named = named;
    return blk;
  }

  checkBlock(blk) {
    const f = blk.flags;
    const g0 = blk.gModes.get(0);
    const motion = blk.gModes.get(1);
    const has = (codes) => blk.g.some((g) => codes.includes(g));
    const hasM = (codes) => blk.m.some((m) => codes.includes(m));
    if (g0 === 40 && (!f.p || blk.p < 0)) throw E('Dwell time missing with g4');
    if (g0 === 40 && (motion === 20 || motion === 30)) throw E('G4 not allowed with G2 or G3 because they both use P');
    if (g0 === 100) {
      const l = blk.l;
      if (!f.l || ![1, 2, 10, 11, 20].includes(l)) throw E('Line with G10 does not have L0, L1, L10, L11, L2, or L20');
      if (f.p && !isNearInt(blk.p)) throw E('P value not an integer with G10');
      const p = f.p ? Math.round(blk.p) : -1;
      if ((l === 2 || l === 20) && (p < 0 || p > 9)) throw E(`P value out of range (0-9) with G10 L${l}`);
      if ((l === 1 || l === 10 || l === 11) && p < 1) throw E(`P value out of range with G10 L${l}`);
    }
    if (g0 === 530) {
      if (motion !== undefined && motion !== 0 && motion !== 10) throw E('Must use g0 or g1 with g53');
      if (motion === undefined && this.s.motion !== 0 && this.s.motion !== 10) throw E('Must use g0 or g1 with g53');
      if (blk.gModes.get(3) === 910 || (blk.gModes.get(3) !== 900 && this.s.distance === 'inc')) {
        throw E('Cannot use g53 incremental');
      }
    }
    const cycle = motion !== undefined ? CYCLES.has(motion) : false;
    const contCycle = motion === undefined && CYCLES.has(this.s.motion);
    if (cycle || contCycle) {
      if (f.a) throw E('Cannot put an a in canned cycle');
      if (f.b) throw E('Cannot put a b in canned cycle');
      if (f.c) throw E('Cannot put a c in canned cycle');
    }
    if (f.d && !has([410, 411, 420, 421])) throw E('D word with no G41, G41.1, G42, G42.1, G71, G71.1, G71.2 or G96 to use it');
    if (f.h && !has([430, 432])) throw E('H word with no G43 or G76 to use it');
    if (f.i && !has([20, 30, 100, 870, 331])) throw E('I word with no G2, G3, G5, G5.1, G10, G33.1, G76, or G87 to use it');
    if (f.j && !has([20, 30, 100, 870])) throw E('J word with no G2, G3, G5, G5.1, G10, G76 or G87 to use it');
    if (f.k && !has([20, 30, 331, 870])) throw E('K word with no G2, G3, G33, G33.1, G76, or G87 to use it');
    if (f.l && !(g0 === 100 || cycle || contCycle || has([410, 420, 411, 421]) || hasM([66]))) {
      throw E('L word with no G10, cutter compensation, canned cycle, digital/analog input, M98 or NURBS code');
    }
    if (f.p && !(has([20, 30, 40, 100, 640, 820, 860, 880, 890, 740, 840]) || hasM([50, 51, 52, 53, 62, 63, 64, 65, 66, 19])
      || (contCycle && [820, 860, 880, 890, 740, 840].includes(this.s.motion)))) {
      throw E('P word with no G2 G3 G4 G10 G64 G5 G5.2 G76 G82 G86 G88 G89 or M50 M51 M52 M53 M62 M63 M64 M65 M66 M98 or user M code to use it');
    }
    if ((motion === 20 || motion === 30) && f.p) {
      if (!isNearInt(blk.p)) throw E('P value not an integer with M19 G2 or G3');
      if (blk.p < 1) throw E('P value should be 1 or greater with G2 or G3');
    }
    if (f.q && !(has([100, 640, 730, 830]) || hasM([66, 67, 68, 19]) || (contCycle && [730, 830].includes(this.s.motion)))) {
      throw E('Q word with no G5, G10, G64, G73, G76, G83, M19, M66, M67, M68 or user M code that uses it');
    }
    if (f.r && !(has([20, 30, 100]) || cycle || contCycle || hasM([19]))) {
      throw E('R word with no g code that uses it');
    }
    if (f.e && !hasM([66, 67, 68])) throw E('E word with no G70, G76, M66, M67 or M68 to use it');
    if (motion === 331) {
      if (!f.k) throw E('K word missing with g33/g33.1');
      if (f.f) throw E('F word used with a g33/g33.1');
    }
    if (blk.gModes.get(14) === 960 && !f.s) throw E('S word missing with G96');
  }

  // enhance_block: decide the motion of the block
  enhanceBlock(blk) {
    const f = blk.flags;
    const axisFlag = AXES.some((k) => f[k]);
    const polarFlag = !!(f.radius || f.theta);
    const g0 = blk.gModes.get(0);
    const modeZeroCovets = (g0 === 100 && (blk.l === 2 || blk.l === 20 || blk.l === 1 || blk.l === 10 || blk.l === 11))
      || g0 === 280 || g0 === 300 || g0 === 520 || g0 === 920;
    const motion = blk.gModes.get(1);
    blk.motionToBe = -1;
    if (motion !== undefined) {
      if (motion === 800) {
        if ((axisFlag || polarFlag) && !modeZeroCovets) throw E('Cannot use axis values with g80');
        if (!axisFlag && !polarFlag && (g0 === 520 || g0 === 920)) throw E('All axes missing with g52 or g92');
      } else {
        if (modeZeroCovets) throw E('Cannot use two g codes that both use axis values');
        if (!axisFlag && !polarFlag && ![0, 10, 20, 30].includes(motion)) throw E('All axes missing with motion code');
      }
      blk.motionToBe = motion;
    } else if (modeZeroCovets) {
      if (!axisFlag && !polarFlag && (g0 === 520 || g0 === 920)) throw E('All axes missing with g52 or g92');
    } else if (axisFlag || polarFlag) {
      if (this.s.motion === 800 || this.s.motion === -1) throw E('Cannot use axis values without a g code that uses them');
      blk.motionToBe = this.s.motion;
    }
  }

  executeBlock(b) {
    const blk = this.readBlock(b);
    this.checkBlock(blk);
    this.enhanceBlock(blk);
    // parameter settings happen after reading, before execution
    for (const [i, v] of blk.numbered) this.params[i] = v;
    for (const [n, v] of blk.named) this.setNamed(n, v);
    this.blk = blk;
    const s = this.s;
    // 1 comment
    if (blk.comment !== null) this.convertComment(blk.comment);
    // 2 spindle mode
    if (blk.gModes.has(14)) this.convertSpindleMode(blk);
    // 3 feed mode
    if (blk.gModes.has(5)) this.convertFeedMode(blk.gModes.get(5));
    // 4 feed rate
    if (blk.flags.f && s.feedMode !== 'inv') {
      if (blk.f < 0) throw E('Negative f word used');
      s.feed = blk.f;
      this.enq('SET_FEED_RATE', blk.f);
    }
    // 5 spindle speed
    if (blk.flags.s) {
      if (blk.s < 0) throw E('Negative spindle speed used');
      s.speed = blk.s;
      this.enq('SET_SPINDLE_SPEED', 0, blk.s);
    }
    // 6 tool select
    if (blk.flags.t) this.convertToolSelect(blk);
    // 7 M codes
    this.convertM(blk);
    // 8 G codes
    this.convertG(blk);
    // 9 stop
    if (blk.mModes.has(4)) this.convertStop(blk.mModes.get(4));
  }

  // ---------------------------------------------------------------- execute steps
  convertSpindleMode(blk) {
    const g = blk.gModes.get(14);
    if (g === 970) {
      this.s.css = false;
      this.enq('SET_SPINDLE_MODE', 0, 0);
    } else {
      this.s.css = true;
      this.enq('SET_SPINDLE_MODE', 0, blk.flags.d ? blk.d : 1e30);
    }
  }

  convertFeedMode(g) {
    const s = this.s;
    if (g === 930) {
      this.enq('COMMENT', 'interpreter: feed mode set to inverse time');
      s.feedMode = 'inv';
      this.enq('SET_FEED_MODE', 0, 0);
    } else if (g === 940) {
      this.enq('COMMENT', 'interpreter: feed mode set to units per minute');
      s.feedMode = 'upm';
      this.enq('SET_FEED_MODE', 0, 0);
      s.feed = 0;
      this.enq('SET_FEED_RATE', 0);
    } else {
      this.enq('COMMENT', 'interpreter: feed mode set to units per revolution');
      s.feedMode = 'upr';
      this.enq('SET_FEED_MODE', 0, 1);
      s.feed = 0;
      this.enq('SET_FEED_RATE', 0);
    }
  }

  convertToolSelect(blk) {
    const t = Math.round(blk.t);
    const idx = this.findToolIndex(t);
    this.cc('SELECT_TOOL', t);
    this.s.selectedPocket = idx;
    this.s.selectedTool = t;
  }

  convertM(blk) {
    const s = this.s;
    const mm = blk.mModes;
    const m5 = mm.get(5);
    if (m5 !== undefined) {
      const p = blk.flags.p ? Math.round(blk.p) : -1;
      if (m5 >= 62 && m5 <= 65 && p < 0) throw E(`No valid P word with M${m5}`);
      if (m5 === 62) this.cc('SET_MOTION_OUTPUT_BIT', p);
      else if (m5 === 63) this.cc('CLEAR_MOTION_OUTPUT_BIT', p);
      else if (m5 === 64) this.cc('SET_AUX_OUTPUT_BIT', p);
      else if (m5 === 65) this.cc('CLEAR_AUX_OUTPUT_BIT', p);
      else if (m5 === 66) {
        if (blk.flags.p && blk.flags.e) throw E('Invalid to select both a digital and an analog input with M66');
        const timeout = blk.flags.q ? blk.q : 0;
        const type = blk.flags.l ? Math.round(blk.l) : 0;
        if (type !== 0 && timeout === 0) throw E('Zero timeout with wait type != immediate return');
        if (blk.flags.e && type !== 0) throw E("Can't select analog input with wait type != immediate return");
        if (!blk.flags.p && !blk.flags.e) throw E('Need to have either a valid P or a valid E word with M66');
        if (blk.flags.p) this.cc('WAIT', p, 0, type, timeout);
        else this.cc('WAIT', Math.round(blk.e), 1, 0, 0);
        this.params[5399] = this.opts.m66Result ?? 0;
      } else if (m5 === 67 || m5 === 68) {
        const idx = blk.flags.e ? Math.round(blk.e) : -1;
        if (idx < 0) throw E(`Invalid analog index with M${m5}`);
        this.cc(m5 === 67 ? 'SET_MOTION_OUTPUT_VALUE' : 'SET_AUX_OUTPUT_VALUE', idx, blk.flags.q ? blk.q : -1);
      }
    }
    const m6 = mm.get(6);
    if (m6 === 6) this.convertToolChange();
    else if (m6 === 61) {
      if (!blk.flags.q || blk.q < 0 || !isNearInt(blk.q)) throw E('Need non-negative Q-word to specify tool number with M61');
      const t = Math.round(blk.q);
      if (t !== 0) this.findToolIndex(t);
      s.currentTool = t;
      s.currentPocket = t;
      this.cc('CHANGE_TOOL_NUMBER', t, t);
      s.toolchangeFlag = true;
      this.setToolParameters();
    }
    const m7 = mm.get(7);
    if (m7 === 3) { this.enq('START_SPINDLE_CLOCKWISE', 0); s.spindle = 'cw'; }
    else if (m7 === 4) { this.enq('START_SPINDLE_COUNTERCLOCKWISE', 0); s.spindle = 'ccw'; }
    else if (m7 === 5) { this.enq('STOP_SPINDLE_TURNING', 0); s.spindle = 'stop'; }
    else if (m7 === 19) {
      const r = blk.flags.r ? blk.r : 0;
      const p = blk.flags.p ? Math.round(blk.p) : 0;
      if (r < 0 || r > 360) throw E('R value must be within 0..360 with M19');
      if (p < 0 || p > 2) throw E('P value must be 0,1,or 2 with M19');
      this.enq('ORIENT_SPINDLE', 0, r, p);
      if (blk.flags.q) {
        if (blk.q <= 0) throw E('Q word with M19 requires a value > 0');
        this.enq('WAIT_SPINDLE_ORIENT_COMPLETE', blk.q);
      }
      s.spindle = 'stop';
    }
    const m10 = mm.get(10);
    if (m10 !== undefined) this.convertContext(m10);
    const m8 = mm.get(8);
    if (m8 === 7) { this.enq('MIST_ON'); s.mist = true; }
    else if (m8 === 8) { this.enq('FLOOD_ON'); s.flood = true; }
    else if (m8 === 9) { this.enq('MIST_OFF'); s.mist = false; this.enq('FLOOD_OFF'); s.flood = false; }
    const m9 = mm.get(9);
    if (m9 === 48) {
      this.cc('ENABLE_FEED_OVERRIDE'); this.cc('ENABLE_SPEED_OVERRIDE', 0);
      s.feedOverride = true; s.speedOverride = true;
    } else if (m9 === 49) {
      this.cc('DISABLE_FEED_OVERRIDE'); this.cc('DISABLE_SPEED_OVERRIDE', 0);
      s.feedOverride = false; s.speedOverride = false;
    } else if (m9 === 50) {
      const on = !blk.flags.p || blk.p !== 0;
      this.cc(on ? 'ENABLE_FEED_OVERRIDE' : 'DISABLE_FEED_OVERRIDE');
      s.feedOverride = on;
    } else if (m9 === 51) {
      const on = !blk.flags.p || blk.p !== 0;
      this.cc(on ? 'ENABLE_SPEED_OVERRIDE' : 'DISABLE_SPEED_OVERRIDE', 0);
      s.speedOverride = on;
    } else if (m9 === 52) {
      const on = !blk.flags.p || blk.p !== 0;
      this.cc(on ? 'ENABLE_ADAPTIVE_FEED' : 'DISABLE_ADAPTIVE_FEED');
      s.adaptiveFeed = on;
    } else if (m9 === 53) {
      const on = !blk.flags.p || blk.p !== 0;
      this.cc(on ? 'ENABLE_FEED_HOLD' : 'DISABLE_FEED_HOLD');
      s.feedHold = on;
    }
  }

  convertToolChange() {
    const s = this.s;
    if (s.selectedPocket < 0) throw E('Need tool prepared -Txx- for toolchange');
    if (s.compSide) throw E('Cannot change tools with cutter radius compensation on');
    this.cc('START_CHANGE');
    this.cc('STOP_SPINDLE_TURNING', 0);
    s.spindle = 'stop';
    this.cc('CHANGE_TOOL', s.selectedPocket === 0 ? 0 : s.selectedTool, s.selectedTool);
    s.currentPocket = s.selectedPocket;
    s.currentTool = s.selectedTool;
    s.toolchangeFlag = true;
    this.setToolParameters();
  }

  // M70-M73 (saved modal state)
  saveSettings() {
    const s = this.s;
    return {
      units: s.units, plane: s.plane, compMode: s.compMode, distance: s.distance, feedMode: s.feedMode, ijk: s.ijk,
      originIndex: s.originIndex, tloMode: s.tloMode, retract: s.retract, control: s.control,
      tolerance: s.tolerance, naivecam: s.naivecam, feed: s.feed, speed: s.speed, spindle: s.spindle,
      mist: s.mist, flood: s.flood, css: s.css,
    };
  }

  convertContext(m) {
    const fr = this.frame;
    if (m === 70 || m === 73) {
      fr.saved = this.saveSettings();
      fr.contextValid = true;
      if (m === 73) {
        // at the top level LinuxCNC only logs a warning (nothing to return to) and stores the context
        if (this.frames.length <= 1) this.canon.note('warning', 'Warning - M73 at top level: nothing to return to; storing context anyway');
        else fr.restoreOnReturn = true;
      }
    } else if (m === 71) {
      fr.contextValid = false;
    } else if (m === 72) {
      if (!fr.contextValid || !fr.saved) throw E('Cannot restore context from invalid stack frame - missing M70/M73?');
      this.restoreSettings(fr.saved);
    }
  }

  // restore_settings (M72, or the return from a sub that ran M73), as LinuxCNC 2.9 does it, seen
  // in rs274's output: units first if they changed; then one block with F and S (always), the
  // spindle direction, plane, coordinate system, distance, IJK and retract modes if they changed,
  // and the path control mode (always); then coolant if it changed.
  restoreSettings(st) {
    const s = this.s;
    const num = (v) => (Number.isInteger(v) ? String(v) : v.toFixed(10).replace(/0+$/, ''));
    const blocks = [];
    if (st.units !== s.units) blocks.push(st.units === 'inch' ? 'G20' : 'G21');
    const a = [];
    if (st.feedMode !== s.feedMode) a.push(st.feedMode === 'inv' ? 'G93' : st.feedMode === 'upr' ? 'G95' : 'G94');
    a.push(`F${num(st.feed)}`, `S${num(st.speed)}`);
    if (st.spindle !== s.spindle) a.push(st.spindle === 'cw' ? 'M3' : st.spindle === 'ccw' ? 'M4' : 'M5');
    if (st.plane !== s.plane) a.push(st.plane === 'XY' ? 'G17' : st.plane === 'XZ' ? 'G18' : 'G19');
    if (st.originIndex !== s.originIndex) a.push(gName(ORIGIN_CODES[st.originIndex - 1]));
    a.push(st.control === 'path' ? 'G61' : st.control === 'stop' ? 'G61.1' : `G64 P${num(st.tolerance)} Q${num(st.naivecam)}`);
    if (st.distance !== s.distance) a.push(st.distance === 'abs' ? 'G90' : 'G91');
    if (st.ijk !== s.ijk) a.push(st.ijk === 'abs' ? 'G90.1' : 'G91.1');
    if (st.retract !== s.retract) a.push(st.retract === 'r' ? 'G99' : 'G98');
    blocks.push(a.join(' '));
    if (st.mist !== s.mist || st.flood !== s.flood) {
      if (!st.mist && !st.flood) blocks.push('M9');
      else {
        if (!st.mist && s.mist) blocks.push('M9');
        if (st.mist) blocks.push('M7');
        if (st.flood) blocks.push('M8');
      }
    }
    const savedBlk = this.blk;
    for (const text of blocks) this.executeBlock(this.parse(text));
    this.blk = savedBlk;
  }

  convertG(blk) {
    const gm = blk.gModes;
    if (gm.get(0) === 40) this.convertDwell(blk.p);
    if (gm.has(2)) this.convertSetPlane(gm.get(2));
    if (gm.has(6)) this.convertLengthUnits(gm.get(6));
    if (gm.has(7)) this.convertCutterCompensation(gm.get(7), blk);
    if (gm.has(8)) this.convertToolLengthOffset(gm.get(8), blk);
    if (gm.has(12)) this.convertCoordinateSystem(gm.get(12));
    if (gm.has(13)) this.convertControlMode(gm.get(13), blk);
    if (gm.has(3)) this.convertDistanceMode(gm.get(3));
    if (gm.has(4)) this.convertIjkDistanceMode(gm.get(4));
    if (gm.has(10)) this.convertRetractMode(gm.get(10));
    const g0 = gm.get(0);
    if (g0 !== undefined && g0 !== 40 && g0 !== 530) this.convertModal0(g0, blk);
    if (blk.motionToBe !== -1) this.convertMotion(blk.motionToBe, blk);
  }

  convertDwell(p) {
    this.enq('DWELL', p);
  }

  convertSetPlane(g) {
    const s = this.s;
    const pl = g === 170 ? 'XY' : g === 180 ? 'XZ' : 'YZ';
    if (s.compSide && pl !== s.plane) throw E('Cannot change planes with cutter radius compensation on');
    s.plane = pl;
    this.cc('SELECT_PLANE', pl);
  }

  convertLengthUnits(g) {
    const s = this.s;
    const want = g === 200 ? 'inch' : 'mm';
    if (s.units !== want) {
      const k = want === 'inch' ? 1 / MM_PER_INCH : MM_PER_INCH;
      for (const ax of ['x', 'y', 'z', 'u', 'v', 'w']) {
        s.cur[ax] *= k;
        s.axisOffset[ax] *= k;
        s.originOffset[ax] *= k;
        s.toolOffset[ax] *= k;
      }
      for (const ax of ['x', 'y', 'z']) s.prog[ax] *= k;
      s.compRadius *= k;
      // the feed number is not converted (LinuxCNC: #<_feed> keeps it; canon keeps the real rate)
      this.qcScale(k);
      s.units = want;
    }
    this.cc('USE_LENGTH_UNITS', want === 'inch' ? 'INCHES' : 'MM');
  }

  qcScale(k) {
    if (!this.queue.length) return;
    for (const q of this.queue) {
      if (q.kind === 'arc') {
        q.arc.end1 *= k; q.arc.end2 *= k; q.arc.center1 *= k; q.arc.center2 *= k;
        this.endpoint[0] *= k; this.endpoint[1] *= k;
      } else if (q.kind === 'feed' || q.kind === 'traverse') {
        for (const ax of ['x', 'y', 'z', 'u', 'v', 'w']) q.p[ax] *= k;
        this.endpoint[0] *= k; this.endpoint[1] *= k;
      }
    }
  }

  convertCutterCompensation(g, blk) {
    if (g === 400) this.compOff();
    else this.compOn(g, blk);
  }

  compOff() {
    const s = this.s;
    this.enq('COMMENT', 'interpreter: cutter radius compensation off');
    if (s.compSide && s.compRadius > 0 && !s.compFirst) {
      const [cx, cy] = this.compGetCurrent();
      this.moveEndpointAndFlush(cx, cy);
      this.dequeueCanons();
      s.cur.x = s.prog.x;
      s.cur.y = s.prog.y;
      s.cur.z = s.prog.z;
      s.arcNotAllowed = true;
    }
    s.compSide = null;
    s.compFirst = true;
    s.compMode = 400;
  }

  compOn(g, blk) {
    const s = this.s;
    if (s.plane !== 'XY' && s.plane !== 'XZ') throw E('Cutter radius compensation allowed only in XY, XZ planes');
    if (s.compSide) throw E('Cannot turn cutter radius comp on when on');
    let side = g === 410 || g === 411 ? 'left' : 'right';
    let radius;
    let orientation = 0;
    if (g === 411 || g === 421) {
      if (!blk.flags.d) throw E(`G${g === 411 ? 41 : 42}.1 with no D word`);
      radius = blk.d / 2;
      if (blk.flags.l) {
        if (s.plane !== 'XZ') throw E(`G${g === 411 ? 41 : 42}.1 with L word, but plane is not G18`);
        orientation = Math.round(blk.l);
      }
    } else {
      let idx = 0;
      if (blk.flags.d) {
        if (!isNearInt(blk.d)) throw E(`G${Math.floor(g / 10)} requires D word to be a whole number`);
        const dn = Math.round(blk.d);
        if (dn < 0) throw E('Negative d word tool radius index used');
        idx = this.findToolIndex(dn);
      }
      const e = this.entryFor(idx);
      radius = this.userToProgLen(e.diameter) / 2;
      orientation = e.orientation || 0;
      if (orientation !== 0 && orientation !== 9 && s.plane !== 'XZ') {
        throw E(`G${Math.floor(g / 10)} with lathe tool, but plane is not G18`);
      }
    }
    if (radius < 0) {
      radius = -radius;
      side = side === 'left' ? 'right' : 'left';
    }
    this.enq('COMMENT', `interpreter: cutter radius compensation on ${side}`);
    s.compRadius = radius;
    s.compOrientation = orientation;
    s.compSide = side;
    s.compMode = g;
  }

  convertToolLengthOffset(g, blk) {
    const s = this.s;
    if (s.compSide) throw E('Cannot change tool offset with cutter radius compensation on');
    const old = clonePose(s.toolOffset);
    let nw;
    if (g === 490) {
      nw = zeroPose();
    } else if (g === 430) {
      let idx;
      if (blk.flags.h) idx = this.findToolIndex(Math.round(blk.h));
      else idx = s.toolchangeFlag ? s.currentPocket : 0;
      if (idx === s.currentTool) idx = 0;
      const e = this.entryFor(idx);
      nw = zeroPose();
      for (const k of AXES) nw[k] = this.userToProgLen(e.offset[k] || 0, k);
    } else if (g === 431) {
      nw = clonePose(old);
      for (const k of AXES) if (blk.flags[k]) nw[k] = blk[k];
    } else if (g === 432) {
      const anyAxis = AXES.some((k) => blk.flags[k]);
      if (blk.flags.h && anyAxis) throw E('G43.2: Can not have both H and axis words');
      if (!blk.flags.h && !anyAxis) throw E('G43.2: No axes specified and H word missing');
      nw = clonePose(old);
      if (blk.flags.h) {
        const e = this.entryFor(this.findToolIndex(Math.round(blk.h)));
        for (const k of AXES) nw[k] += this.userToProgLen(e.offset[k] || 0, k);
      } else {
        for (const k of AXES) if (blk.flags[k]) nw[k] += blk[k];
      }
    }
    this.cc('USE_TOOL_LENGTH_OFFSET', clonePose(nw));
    let dx = old.x - nw.x;
    let dy = old.y - nw.y;
    [dx, dy] = rotate(dx, dy, -s.rotation);
    s.cur.x += dx;
    s.cur.y += dy;
    for (const k of ['z', 'a', 'b', 'c', 'u', 'v', 'w']) s.cur[k] += old[k] - nw[k];
    s.toolOffset = nw;
    s.tloMode = g;
    AXES.forEach((k, i) => { this.params[5081 + i] = nw[k]; });
  }

  originPose() {
    return clonePose(this.s.originOffset);
  }

  // find_current_in_system: current point expressed in work coordinate system `sys`
  findCurrentInSystem(sys) {
    const s = this.s;
    const p = this.params;
    const r = clonePose(s.cur);
    for (const k of AXES) r[k] += s.axisOffset[k];
    [r.x, r.y] = rotate(r.x, r.y, s.rotation);
    for (const k of AXES) r[k] += s.originOffset[k];
    AXES.forEach((k, i) => { r[k] -= this.userToProgLen(p[5201 + sys * 20 + i], k); });
    [r.x, r.y] = rotate(r.x, r.y, -p[5210 + sys * 20]);
    if (p[5210]) AXES.forEach((k, i) => { r[k] -= this.userToProgLen(p[5211 + i], k); });
    return r;
  }

  convertCoordinateSystem(g) {
    const s = this.s;
    if (s.compSide) throw E('Cannot change coordinate systems with cutter radius compensation on');
    const origin = ORIGIN_CODES.indexOf(g) + 1;
    if (origin === s.originIndex) {
      this.enq('COMMENT', 'interpreter: continuing to use same coordinate system');
      return;
    }
    const c = this.findCurrentInSystem(origin);
    s.originIndex = origin;
    this.params[5220] = origin;
    s.cur = c;
    this.loadOrigin(origin);
    this.cc('SET_G5X_OFFSET', origin, this.originPose());
    this.cc('SET_G92_OFFSET', clonePose(s.axisOffset));
    this.cc('SET_XY_ROTATION', s.rotation);
  }

  convertControlMode(g, blk) {
    const s = this.s;
    if (s.compSide) throw E('Cannot change control mode with cutter radius compensation on');
    if (g === 610) {
      s.control = 'path';
      this.cc('SET_MOTION_CONTROL_MODE', 'CANON_EXACT_PATH', 0);
    } else if (g === 611) {
      s.control = 'stop';
      this.cc('SET_MOTION_CONTROL_MODE', 'CANON_EXACT_STOP', 0);
    } else {
      s.control = 'cont';
      const tol = blk.flags.p ? Math.max(0, blk.p) : 0;
      const naive = blk.flags.q ? Math.max(0, blk.q) : tol;
      s.tolerance = tol;
      s.naivecam = naive;
      this.cc('SET_MOTION_CONTROL_MODE', 'CANON_CONTINUOUS', tol);
      this.cc('SET_NAIVECAM_TOLERANCE', naive);
    }
  }

  convertDistanceMode(g) {
    const s = this.s;
    const want = g === 900 ? 'abs' : 'inc';
    if (s.distance !== want) {
      this.enq('COMMENT', `interpreter: distance mode changed to ${want === 'abs' ? 'absolute' : 'incremental'}`);
      s.distance = want;
    }
  }

  convertIjkDistanceMode(g) {
    const s = this.s;
    const want = g === 901 ? 'abs' : 'inc';
    if (s.ijk !== want) {
      this.enq('COMMENT', `interpreter: IJK distance mode changed to ${want === 'abs' ? 'absolute' : 'incremental'}`);
      s.ijk = want;
    }
  }

  convertRetractMode(g) {
    const s = this.s;
    if (s.compSide) throw E('Cannot change retract mode with cutter radius compensation on');
    if (g === 980) {
      this.enq('COMMENT', 'interpreter: retract mode set to old_z');
      s.retract = 'oldz';
    } else {
      this.enq('COMMENT', 'interpreter: retract mode set to r_plane');
      s.retract = 'r';
    }
  }

  // ---------------------------------------------------------------- modal group 0
  convertModal0(g, blk) {
    if (g === 100) this.convertSetup(blk);
    else if (g === 280 || g === 300) this.convertHome(g, blk);
    else if (g === 281 || g === 301) this.convertSaveHome(g);
    else this.convertAxisOffsets(g, blk);
  }

  convertSetup(blk) {
    const s = this.s;
    const p = this.params;
    const l = Math.round(blk.l);
    if (l === 1 || l === 10 || l === 11) {
      this.convertSetupTool(blk, l);
      return;
    }
    let pi = Math.round(blk.p);
    if (pi === 0) pi = s.originIndex;
    const base = 5201 + pi * 20;
    const val = {};
    let r;
    if (l === 2) {
      for (const [i, k] of AXES.entries()) {
        if (blk.flags[k]) {
          val[k] = blk[k];
          p[base + i] = this.progToUserLen(blk[k], k);
        } else {
          val[k] = this.userToProgLen(p[base + i], k);
        }
      }
      r = blk.flags.r ? blk.r : p[5210 + pi * 20];
      if (blk.flags.r) p[5210 + pi * 20] = blk.r;
    } else {
      // L20: the offset that makes the current position read the given values
      if (blk.flags.r) throw E('R not allowed in G10 L20');
      const c = this.findCurrentInSystem(pi);
      r = p[5210 + pi * 20];
      let ox = c.x;
      let oy = c.y;
      let tx = blk.flags.x ? blk.x : c.x;
      let ty = blk.flags.y ? blk.y : c.y;
      [ox, oy] = rotate(ox, oy, r);
      [tx, ty] = rotate(tx, ty, r);
      for (const [i, k] of AXES.entries()) {
        const old = this.userToProgLen(p[base + i], k);
        let nv;
        if (k === 'x') nv = blk.flags.x || blk.flags.y ? ox + old - tx : old;
        else if (k === 'y') nv = blk.flags.x || blk.flags.y ? oy + old - ty : old;
        else nv = blk.flags[k] ? c[k] + old - blk[k] : old;
        val[k] = nv;
        p[base + i] = this.progToUserLen(nv, k);
      }
    }
    if (pi === s.originIndex) {
      // move the current point into the new system
      [s.cur.x, s.cur.y] = rotate(s.cur.x, s.cur.y, s.rotation);
      for (const k of AXES) s.cur[k] += s.originOffset[k];
      for (const k of AXES) s.originOffset[k] = val[k];
      for (const k of AXES) s.cur[k] -= s.originOffset[k];
      this.cc('SET_G5X_OFFSET', pi, this.originPose());
      [s.cur.x, s.cur.y] = rotate(s.cur.x, s.cur.y, -r);
      s.rotation = r;
      this.cc('SET_XY_ROTATION', s.rotation);
    } else {
      this.enq('COMMENT', 'interpreter: setting coordinate system origin');
    }
  }

  convertSetupTool(blk, l) {
    const s = this.s;
    const t = Math.round(blk.p);
    const tools = this.opts.toolTable;
    let e = tools.get(t);
    if (!e) {
      e = { diameter: 0, offset: zeroPose(), frontangle: 0, backangle: 0, orientation: 0 };
      tools.set(t, e);
    }
    if (l === 1) {
      for (const k of AXES) if (blk.flags[k]) e.offset[k] = this.progToUserLen(blk[k], k);
    } else {
      // L10 / L11: the offset that makes the current position read the given value
      const dest = l === 11 ? 9 : s.originIndex;
      const c = this.findCurrentInSystem(dest);
      // without tool length offset
      for (const k of AXES) c[k] += s.toolOffset[k];
      for (const k of AXES) {
        if (blk.flags[k]) e.offset[k] = this.progToUserLen(c[k] - blk[k], k);
      }
    }
    if (blk.flags.r) e.diameter = this.progToUserLen(blk.r) * 2;
    if (blk.flags.i) e.frontangle = blk.i;
    if (blk.flags.j) e.backangle = blk.j;
    if (blk.flags.q) {
      if (!isNearInt(blk.q) || blk.q > 9 || blk.q < 0) throw E('Invalid tool orientation');
      e.orientation = Math.round(blk.q);
    }
    const entry = (idx) => this.cc('SET_TOOL_TABLE_ENTRY', idx, t, clonePose(e.offset), e.diameter, e.frontangle || 0, e.backangle || 0, e.orientation || 0);
    entry(t);
    if (t === s.currentTool) {
      entry(0);
      this.setToolParameters();
    }
  }

  // find_relative: absolute machine coordinates (program units) -> program coordinates
  findRelative(m) {
    const s = this.s;
    const r = {};
    let x = m.x - s.originOffset.x - s.toolOffset.x;
    let y = m.y - s.originOffset.y - s.toolOffset.y;
    [x, y] = rotate(x, y, -s.rotation);
    r.x = x - s.axisOffset.x;
    r.y = y - s.axisOffset.y;
    for (const k of ['z', 'a', 'b', 'c', 'u', 'v', 'w']) r[k] = m[k] - s.originOffset[k] - s.axisOffset[k] - s.toolOffset[k];
    return r;
  }

  convertHome(g, blk) {
    const s = this.s;
    if (s.compSide) throw E('Cannot use g28 or g30 with cutter radius comp');
    const end = this.findEnds(blk);
    this.cc('STRAIGHT_TRAVERSE', clonePose(end));
    s.cur = clonePose(end);
    const base = g === 280 ? 5161 : 5181;
    const m = {};
    AXES.forEach((k, i) => { m[k] = this.userToProgLen(this.params[base + i], k); });
    const home = this.findRelative(m);
    const any = AXES.some((k) => this.blk.flags[k]);
    const fin = clonePose(s.cur);
    for (const k of AXES) if (!any || this.blk.flags[k]) fin[k] = home[k];
    this.cc('STRAIGHT_TRAVERSE', clonePose(fin));
    s.cur = fin;
  }

  convertSaveHome(g) {
    const s = this.s;
    const base = g === 281 ? 5161 : 5181;
    const c = clonePose(s.cur);
    for (const k of AXES) c[k] += s.axisOffset[k];
    [c.x, c.y] = rotate(c.x, c.y, s.rotation);
    for (const k of AXES) c[k] += s.originOffset[k] + s.toolOffset[k];
    AXES.forEach((k, i) => { this.params[base + i] = this.progToUserLen(c[k], k); });
  }

  convertAxisOffsets(g, blk) {
    const s = this.s;
    const p = this.params;
    if (s.compSide) throw E('Cannot change axis offsets with cutter radius comp');
    if (g === 920) {
      for (const k of AXES) {
        if (blk.flags[k]) {
          s.axisOffset[k] = s.cur[k] + s.axisOffset[k] - blk[k];
          s.cur[k] = blk[k];
        }
      }
      AXES.forEach((k, i) => { p[5211 + i] = this.progToUserLen(s.axisOffset[k], k); });
      p[5210] = 1;
    } else if (g === 520) {
      for (const k of AXES) {
        if (blk.flags[k]) {
          s.cur[k] += s.axisOffset[k] - blk[k];
          s.axisOffset[k] = blk[k];
        }
      }
    } else if (g === 921 || g === 922) {
      for (const k of AXES) {
        s.cur[k] += s.axisOffset[k];
        s.axisOffset[k] = 0;
      }
      if (g === 921) for (let i = 5211; i <= 5219; i++) p[i] = 0;
      p[5210] = 0;
    } else if (g === 923) {
      p[5210] = 1;
      AXES.forEach((k, i) => {
        const v = this.userToProgLen(p[5211 + i], k);
        s.cur[k] = s.cur[k] + s.axisOffset[k] - v;
        s.axisOffset[k] = v;
      });
    }
    this.cc('SET_G92_OFFSET', clonePose(s.axisOffset));
  }

  // ---------------------------------------------------------------- motion
  convertMotion(motion, blk) {
    const s = this.s;
    if (!CYCLES.has(motion)) s.cycle.ilFlag = false;
    if (motion === 0 || motion === 10 || motion === 331) this.convertStraight(motion, blk);
    else if (motion === 20 || motion === 30) this.convertArc(motion, blk);
    else if (motion >= 382 && motion <= 385) this.convertProbe(motion, blk);
    else if (motion === 800) {
      this.enq('COMMENT', 'interpreter: motion mode set to none');
      s.motion = 800;
    } else if (CYCLES.has(motion)) this.convertCycle(motion, blk);
    else throw E(`Motion ${gName(motion)} not supported`);
  }

  // find_ends: end point of a move in program coordinates
  findEnds(blk) {
    const s = this.s;
    const f = blk.flags;
    const comp = !!(s.compSide && s.compRadius > 0);
    const middle = !s.compFirst;
    const end = clonePose(s.cur);
    if (blk.gModes.get(0) === 530) {
      let cx = s.cur.x + s.axisOffset.x;
      let cy = s.cur.y + s.axisOffset.y;
      [cx, cy] = rotate(cx, cy, s.rotation);
      let px = f.x ? blk.x - s.originOffset.x - s.toolOffset.x : cx;
      let py = f.y ? blk.y - s.originOffset.y - s.toolOffset.y : cy;
      [px, py] = rotate(px, py, -s.rotation);
      end.x = px - s.axisOffset.x;
      end.y = py - s.axisOffset.y;
      for (const k of ['z', 'a', 'b', 'c', 'u', 'v', 'w']) {
        end[k] = f[k] ? blk[k] - s.originOffset[k] - s.axisOffset[k] - s.toolOffset[k] : s.cur[k];
      }
      return end;
    }
    const baseX = comp && middle ? s.prog.x : s.cur.x;
    const baseY = comp && middle && s.plane === 'XY' ? s.prog.y : s.cur.y;
    const baseZ = comp && middle && s.plane === 'XZ' ? s.prog.z : s.cur.z;
    const polar = f.radius || f.theta;
    if (polar && f.x) throw E('Cannot specify both polar coordinate and X word');
    if (polar && f.y) throw E('Cannot specify both polar coordinate and Y word');
    if (s.distance === 'abs') {
      if (polar) {
        let px = baseX;
        let py = baseY;
        if (f.radius && f.theta) {
          px = blk.radius * Math.cos((blk.theta * Math.PI) / 180);
          py = blk.radius * Math.sin((blk.theta * Math.PI) / 180);
        } else if (f.radius) {
          if (px === 0 && py === 0) throw E('Polar move with only a radius is indeterminate at the origin');
          const th = Math.atan2(py, px);
          px = blk.radius * Math.cos(th);
          py = blk.radius * Math.sin(th);
        } else {
          const rr = Math.hypot(py, px);
          px = rr * Math.cos((blk.theta * Math.PI) / 180);
          py = rr * Math.sin((blk.theta * Math.PI) / 180);
        }
        end.x = px;
        end.y = py;
      } else {
        end.x = f.x ? blk.x : baseX;
        end.y = f.y ? blk.y : baseY;
      }
      end.z = f.z ? blk.z : baseZ;
      for (const k of ['a', 'b', 'c', 'u', 'v', 'w']) end[k] = f[k] ? blk[k] : s.cur[k];
    } else {
      let px = baseX;
      let py = baseY;
      if (polar) {
        if (px === 0 && py === 0) throw E('Incremental motion with polar coordinates is indeterminate when at the origin');
        let th = Math.atan2(py, px);
        let rr = Math.hypot(py, px);
        if (f.radius) rr += blk.radius;
        if (f.theta) th += (blk.theta * Math.PI) / 180;
        px = rr * Math.cos(th);
        py = rr * Math.sin(th);
      } else {
        if (f.x) px += blk.x;
        if (f.y) py += blk.y;
      }
      end.x = px;
      end.y = py;
      end.z = baseZ + (f.z ? blk.z : 0);
      for (const k of ['a', 'b', 'c', 'u', 'v', 'w']) end[k] = s.cur[k] + (f[k] ? blk[k] : 0);
    }
    return end;
  }

  inverseTimeRateStraight(end, blk) {
    const s = this.s;
    if (s.feedMode !== 'inv') return;
    const length = findStraightLength(s.cur, end);
    const rate = Math.max(0.1, length * blk.f);
    s.feed = rate;
    this.enq('SET_FEED_RATE', rate);
  }

  inverseTimeRateArc(x1, y1, z1, cx, cy, turn, x2, y2, z2, blk) {
    const s = this.s;
    if (s.feedMode !== 'inv') return;
    const length = findArcLength(x1, y1, z1, cx, cy, turn, x2, y2, z2);
    const rate = Math.max(0.1, length * blk.f);
    s.feed = rate;
    this.enq('SET_FEED_RATE', rate);
  }

  convertStraight(move, blk) {
    const s = this.s;
    s.arcNotAllowed = false;
    if (move === 10) {
      if (s.feedMode === 'upm' && s.feed === 0) throw E('Cannot do g1 with zero feed rate');
      if (s.feedMode === 'upr') {
        if (s.feed === 0) throw E('Cannot do g1 with zero feed rate');
        if (s.speed === 0) throw E('Cannot feed with zero spindle speed in feed per rev mode');
      }
      if (s.feedMode === 'inv' && !blk.flags.f) throw E('F word missing with inverse time g1 move');
    }
    s.motion = move;
    const end = this.findEnds(blk);
    if (move === 10) this.inverseTimeRateStraight(end, blk);
    if (move !== 331 && s.compSide && s.compRadius > 0) {
      if (blk.gModes.get(0) === 530) throw E('Cannot use g53 with cutter radius comp');
      if (s.plane !== 'XY' && s.plane !== 'XZ') throw E('BUG: Invalid plane for cutter compensation');
      if (s.compFirst) this.convertStraightComp1(move, blk, end);
      else this.convertStraightComp2(move, blk, end);
    } else if (move === 0) {
      this.cc('STRAIGHT_TRAVERSE', clonePose(end));
      s.cur = clonePose(end);
    } else if (move === 10) {
      this.cc('STRAIGHT_FEED', clonePose(end));
      s.cur = clonePose(end);
    } else if (move === 331) {
      if (s.compSide) throw E('Cannot use G33.1 with cutter radius compensation on');
      if (s.spindle === 'stop') throw E('Spindle not turning in G33.1');
      this.cc('START_SPEED_FEED_SYNCH', 0, blk.k, 0);
      const scale = blk.flags.i ? Math.max(1, blk.i) : 1;
      this.cc('RIGID_TAP', clonePose(end), scale);
      this.cc('STOP_SPEED_FEED_SYNCH');
      // after the rigid tap cycle the tool is back where it started
      for (const k of ['a', 'b', 'c', 'u', 'v', 'w']) s.cur[k] = end[k];
    }
  }

  convertArc(move, blk) {
    const s = this.s;
    if (s.arcNotAllowed) throw E('The move just after exiting cutter compensation mode must be straight, not an arc');
    const f = blk.flags;
    const ijkFlag = f.i || f.j || f.k;
    if (!f.r && !ijkFlag) throw E('R i j k words all missing for arc');
    if (f.r && ijkFlag) throw E('Mixed radius ijk format for arc');
    if (s.feedMode === 'upm' && s.feed === 0) throw E('Cannot make arc with zero feed rate');
    if (s.feedMode === 'upr') {
      if (s.feed === 0) throw E('Cannot make arc with zero feed rate');
      if (s.speed === 0) throw E('Cannot feed with zero spindle speed in feed per rev mode');
    }
    if (s.feedMode === 'inv' && !f.f) throw E('F word missing with inverse time arc move');
    if (ijkFlag) {
      if (s.plane === 'XY' && f.k) throw E('K word given for arc in xy plane');
      if (s.plane === 'YZ' && f.i) throw E('I word given for arc in yz plane');
      if (s.plane === 'XZ' && f.j) throw E('J word given for arc in xz plane');
      const need = s.plane === 'XY' ? ['i', 'j'] : s.plane === 'XZ' ? ['i', 'k'] : ['j', 'k'];
      for (const k of need) {
        if (!f[k]) {
          if (s.ijk === 'abs') throw E(`${k.toUpperCase()} word missing in absolute center arc`);
          blk[k] = 0;
        }
      }
    }
    const end = this.findEnds(blk);
    s.motion = move;
    const first = s.compFirst;
    const comp = s.compSide && s.compRadius > 0;
    if (s.plane === 'XY') {
      if (!comp) this.convertArc2(move, blk, ['x', 'y', 'z'], end, blk.i, blk.j);
      else if (first) this.convertArcComp1(move, blk, end, blk.i, blk.j);
      else this.convertArcComp2(move, blk, end, blk.i, blk.j);
    } else if (s.plane === 'XZ') {
      if (!comp) this.convertArc2(move, blk, ['z', 'x', 'y'], end, blk.k, blk.i);
      else if (first) this.convertArcComp1(move, blk, end, blk.k, blk.i);
      else this.convertArcComp2(move, blk, end, blk.k, blk.i);
    } else {
      this.convertArc2(move, blk, ['y', 'z', 'x'], end, blk.j, blk.k);
    }
  }

  arcTolerances() {
    const inch = this.s.units === 'inch';
    return {
      tolerance: inch ? TOLERANCE_INCH : TOLERANCE_MM,
      radiusTol: inch ? RADIUS_TOLERANCE_INCH : RADIUS_TOLERANCE_MM,
      spiralAbs: inch ? CENTER_ARC_RADIUS_TOLERANCE_INCH : CENTER_ARC_RADIUS_TOLERANCE_MM,
    };
  }

  turnsWord(blk) {
    return blk.flags.p ? Math.round(blk.p) : 1;
  }

  // arc_data_r
  arcDataR(move, letters, cx0, cy0, ex, ey, radius, p, tolerance) {
    if (ex === cx0 && ey === cy0) throw E('Current point same as end point of arc');
    const absR = Math.abs(radius);
    const midX = (ex + cx0) / 2;
    const midY = (ey + cy0) / 2;
    let half = Math.hypot(midX - ex, midY - ey);
    if (half - absR > tolerance) throw E('Arc radius too small to reach end point');
    if (half / absR > 1 - TINY) half = absR;
    let theta;
    if ((move === 20 && radius > 0) || (move === 30 && radius < 0)) theta = Math.atan2(ey - cy0, ex - cx0) - M_PI_2;
    else theta = Math.atan2(ey - cy0, ex - cx0) + M_PI_2;
    const turn2 = Math.asin(half / absR);
    const offset = absR * Math.cos(turn2);
    return { cx: midX + offset * Math.cos(theta), cy: midY + offset * Math.sin(theta), turn: move === 20 ? -p : p };
  }

  // arc_data_ijk
  arcDataIjk(move, letters, x0, y0, ex, ey, absMode, i, j, p, radiusTol, spiralAbs, spiralRel) {
    const cx = absMode ? i : x0 + i;
    const cy = absMode ? j : y0 + j;
    const r1 = Math.hypot(cx - x0, cy - y0);
    const r2 = Math.hypot(cx - ex, cy - ey);
    const [a, b] = letters.map((l) => l.toUpperCase());
    const f4 = (v) => fmtFixed(v, 4);
    if (r1 < radiusTol || r2 < radiusTol) {
      throw E(`Zero-radius arc: start=(${a}${f4(x0)},${b}${f4(y0)}) center=(${a}${f4(cx)},${b}${f4(cy)}) end=(${a}${f4(ex)},${b}${f4(ey)}) r1=${f4(r1)} r2=${f4(r2)}`);
    }
    const absErr = Math.abs(r1 - r2);
    const relErr = absErr / Math.max(r1, r2);
    if (absErr > spiralAbs * 100 || (relErr > spiralRel && absErr > spiralAbs)) {
      throw E(`Radius to end of arc differs from radius to start: start=(${a}${f4(x0)},${b}${f4(y0)}) center=(${a}${f4(cx)},${b}${f4(cy)}) end=(${a}${f4(ex)},${b}${f4(ey)}) r1=${f4(r1)} r2=${f4(r2)} abs_err=${absErr.toPrecision(4)} rel_err=${fmtFixed(relErr * 100, 4)}%`);
    }
    return { cx, cy, turn: move === 20 ? -p : p };
  }

  // convert_arc2: arc without radius compensation, in plane order [first, second, axis]
  convertArc2(move, blk, axes, end, off1, off2) {
    const s = this.s;
    const [k1, k2, k3] = axes;
    const t = this.arcTolerances();
    const p = this.turnsWord(blk);
    const c1 = s.cur[k1];
    const c2 = s.cur[k2];
    let d;
    if (blk.flags.r) d = this.arcDataR(move, [k1, k2], c1, c2, end[k1], end[k2], blk.r, p, t.radiusTol);
    else d = this.arcDataIjk(move, [k1, k2], c1, c2, end[k1], end[k2], s.ijk === 'abs', off1, off2, p, t.radiusTol, t.spiralAbs, SPIRAL_RELATIVE_TOLERANCE);
    this.inverseTimeRateArc(c1, c2, s.cur[k3], d.cx, d.cy, d.turn, end[k1], end[k2], end[k3], blk);
    this.cc('ARC_FEED', end[k1], end[k2], d.cx, d.cy, d.turn, end[k3], clonePose(end));
    s.cur = clonePose(end);
  }

  convertProbe(g, blk) {
    const s = this.s;
    if (s.feedMode === 'upr') throw E('Cannot probe with feed per rev mode');
    if (s.compSide) throw E('Cannot probe with cutter radius comp on');
    if (s.feed === 0) throw E('Cannot probe with zero feed rate');
    const end = this.findEnds(blk);
    const type = g - 382;
    if (!(type & 1) && end.x === s.cur.x && end.y === s.cur.y && end.z === s.cur.z) {
      throw E('Start point too close to probe point');
    }
    this.dequeueCanons();
    this.cc('TURN_PROBE_ON');
    this.cc('STRAIGHT_PROBE', clonePose(end), type);
    this.cc('TURN_PROBE_OFF');
    s.motion = g;
    s.probeFlag = true;
  }

  // read_inputs -> set_probe_data at the next read
  setProbeData() {
    const s = this.s;
    s.probeFlag = false;
    const r = this.canon.probeResult;
    if (!r) return;
    s.cur = clonePose(r.position);
    AXES.forEach((k, i) => { this.params[5061 + i] = r.probe[k]; });
    this.params[5070] = r.tripped;
  }

  // ---------------------------------------------------------------- stop
  convertStop(m) {
    const s = this.s;
    if (this.queue.length) {
      const [cx, cy] = this.compGetCurrent();
      this.moveEndpointAndFlush(cx, cy);
    }
    this.dequeueCanons();
    if (m === 0) { this.cc('PROGRAM_STOP'); return; }
    if (m === 60) { this.cc('PALLET_SHUTTLE'); this.cc('PROGRAM_STOP'); return; }
    if (m === 1) { this.cc('OPTIONAL_PROGRAM_STOP'); return; }
    // M2 / M30
    for (const k of AXES) s.cur[k] += s.originOffset[k];
    s.originIndex = 1;
    this.params[5220] = 1;
    this.loadOrigin(1);
    for (const k of AXES) s.cur[k] -= s.originOffset[k];
    this.cc('SET_G5X_OFFSET', 1, this.originPose());
    this.cc('SET_XY_ROTATION', s.rotation);
    if (s.plane !== 'XY') {
      this.cc('SELECT_PLANE', 'XY');
      s.plane = 'XY';
    }
    s.distance = 'abs';
    s.feedMode = 'upm';
    this.cc('SET_FEED_MODE', 0, 0);
    s.feed = 0;
    this.cc('SET_FEED_RATE', 0);
    if (!s.feedOverride) {
      this.cc('ENABLE_FEED_OVERRIDE');
      s.feedOverride = true;
    }
    s.compSide = null;
    s.compFirst = true;
    s.compMode = 400;
    this.cc('STOP_SPINDLE_TURNING', 0);
    s.spindle = 'stop';
    s.speedOverride = true;
    this.cc('SET_SPINDLE_MODE', 0, 0);
    s.css = false;
    s.motion = 10;
    if (s.mist) { this.cc('MIST_OFF'); s.mist = false; }
    if (s.flood) { this.cc('FLOOD_OFF'); s.flood = false; }
    if (m === 30) this.cc('PALLET_SHUTTLE');
    this.cc('PROGRAM_END');
    if (s.percent) {
      // a program that starts with '%' should end with a '%' line too
      const lines = this.cur.file.lines;
      let found = false;
      for (let i = this.cur.idx + 1; i < lines.length && !found; i++) found = /^\s*%\s*$/.test(lines[i]);
      if (!found) this.cc('COMMENT', 'interpreter: percent sign missing from end of file');
    }
    this.finished = true;
    this.endedWithM = m;
  }

  // ---------------------------------------------------------------- reporting
  activeGCodes() {
    const s = this.s;
    const codes = [s.motion, s.plane === 'XY' ? 170 : s.plane === 'XZ' ? 180 : 190, s.compMode, s.tloMode,
      s.units === 'inch' ? 200 : 210, s.distance === 'abs' ? 900 : 910, s.ijk === 'abs' ? 901 : 911,
      s.feedMode === 'inv' ? 930 : s.feedMode === 'upm' ? 940 : 950, ORIGIN_CODES[s.originIndex - 1],
      s.control === 'path' ? 610 : s.control === 'stop' ? 611 : 640, s.retract === 'r' ? 990 : 980,
      s.css ? 960 : 970];
    return codes.filter((c) => c >= 0).map(gName);
  }

  activeMCodes() {
    const s = this.s;
    const m = [s.spindle === 'cw' ? 'M3' : s.spindle === 'ccw' ? 'M4' : 'M5'];
    if (s.mist) m.push('M7');
    if (s.flood) m.push('M8');
    if (!s.mist && !s.flood) m.push('M9');
    m.push(s.feedOverride && s.speedOverride ? 'M48' : 'M49');
    return m;
  }
}

Object.assign(Interp.prototype, cutcompMethods, cycleMethods);
