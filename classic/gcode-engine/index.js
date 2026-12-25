// index.js - public API of the simulation engine. See README.md in this folder.

import { Interp } from './interp.js';
import { Canon } from './canon.js';
import { buildToolTable, defaultToolTable } from './tools.js';
import { MM_PER_INCH, AXES } from './util.js';
import { toCanonText, formatCall, FORMATS } from './canontext.js';

export { toCanonText, formatCall, FORMATS, defaultToolTable };

const DEFAULTS = {
  fileName: 'program.ngc',
  files: {},
  machineUnits: 'inch',
  outputUnits: null,        // default: machineUnits
  startupCode: 'G20',
  initialUnits: 'mm',       // units before the startup code runs (rs274 starts in mm)
  initialTool: 0,
  params: {},
  tools: null,
  defaultTools: true,
  blockDelete: undefined,   // skip '/' lines; default true (false with standalone, like rs274)
  task: false,              // #<_task>: 0 like the standalone interpreter
  probe: undefined,         // undefined: stock box; function; or 'rs274'
  standalone: false,        // reproduce the standalone rs274 program (linuxcnc/get-linuxcnc/rs274.sh): probe 'rs274'
                            // and its position read-back after a tool change
  stock: null,              // {min:[x,y,z], max:[x,y,z]} world, output units; default top at Z0
  rapidRate: null,          // machine units / min (default 200 in/min or 5000 mm/min)
  toolChangeTime: 0,        // seconds per M6
  arcSegments: 64,          // tessellation: segments per full circle
  maxLoopIterations: 1000000,
  maxBlocks: 5000000,
  maxSegments: 2000000,
  maxCanon: 6000000,
};

function normalizeOptions(options) {
  const o = { ...DEFAULTS, ...options };
  o.machineUnits = o.machineUnits === 'mm' ? 'mm' : 'inch';
  if (o.standalone && o.probe === undefined) o.probe = 'rs274';
  if (o.blockDelete === undefined) o.blockDelete = !o.standalone;
  o.outputUnits = (o.outputUnits || o.machineUnits) === 'mm' ? 'mm' : 'inch';
  o.toolTable = buildToolTable(o.tools, o.defaultTools);
  const machMm = o.machineUnits === 'mm' ? 1 : MM_PER_INCH;
  const rapid = o.rapidRate ?? (o.machineUnits === 'mm' ? 5000 : 200);
  o.rapidRateMm = rapid * machMm;
  // radius of a tool in output units (for the probe model)
  o.toolRadiusOut = (t) => {
    const e = o.toolTable.get(t);
    if (!e) return 0;
    const mm = (e.diameter / 2) * machMm;
    return o.outputUnits === 'mm' ? mm : mm / MM_PER_INCH;
  };
  return o;
}

function boundsOf(segments) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const add = (p) => {
    for (let i = 0; i < 3; i++) {
      if (p[i] < min[i]) min[i] = p[i];
      if (p[i] > max[i]) max[i] = p[i];
    }
  };
  for (const s of segments) {
    add(s.start);
    add(s.end);
    if (s.points) for (const p of s.points) add(p);
  }
  if (!segments.length) return null;
  return { min, max };
}

/**
 * Run a G-code program.
 * @param {string} program  main program text
 * @param {object} options  see README.md
 * @returns {object} result (see README.md)
 */
export function simulate(program, options = {}) {
  const opts = normalizeOptions(options);
  const canon = new Canon(opts);
  const interp = new Interp(opts, canon);
  const errors = [];
  let ended = 'eof';
  try {
    interp.run(String(program ?? ''));
    ended = interp.endedWithM !== undefined ? 'M' + interp.endedWithM : 'percent';
    canon.meta = interp.meta;
    canon.ON_RESET();
  } catch (e) {
    const cur = interp.cur;
    const err = {
      message: e && e.message ? e.message : String(e),
      file: cur ? cur.file.name : opts.fileName,
      line: cur ? cur.idx + 1 : null,
      text: cur ? cur.file.lines[cur.idx] : '',
      kind: e && e.name === 'InterpError' ? 'gcode' : e && e.limit ? 'limit' : 'internal',
      top: interp.meta && interp.meta.top != null ? interp.meta.top : null,   // main-program line (see segments)
    };
    if (err.kind === 'internal' && options.debug) err.stack = e.stack;
    errors.push(err);
    ended = 'error';
    try {
      canon.meta = interp.meta;
      canon.ON_RESET();
    } catch { /* output limit */ }
  }
  const s = interp.s;
  const files = {};
  for (const f of interp.files.values()) if (f.name !== '<startup>') files[f.name] = f.lines;
  const params = {};
  for (let i = 1; i < interp.params.length; i++) if (interp.params[i] !== 0) params[i] = interp.params[i];
  const named = {};
  for (const [k, v] of interp.globals) named[k] = v;
  const m = canon.machine;
  const tipOut = (k) => (opts.outputUnits === 'mm' ? m[k] - canon.tlo[k] : (m[k] - canon.tlo[k]) / MM_PER_INCH);
  return {
    ok: errors.length === 0,
    errors,
    ended,
    units: opts.outputUnits,
    segments: canon.segments,
    messages: canon.messages,
    canon: canon.calls,
    time: { ...canon.time },
    bounds: boundsOf(canon.segments),
    files,
    state: {
      gcodes: interp.activeGCodes(),
      mcodes: interp.activeMCodes(),
      units: s.units,
      position: Object.fromEntries(AXES.map((k) => [k, s.cur[k]])),        // program coordinates
      worldPosition: [tipOut('x'), tipOut('y'), tipOut('z')],               // tool tip, output units
      feed: s.feed,
      speed: s.speed,
      spindle: s.spindle,
      tool: s.currentTool,
      selectedTool: s.selectedTool,
      toolOffset: { ...s.toolOffset },
      coordSystem: s.originIndex,
      workOffset: { ...s.originOffset },
      g92Offset: { ...s.axisOffset },
      rotation: s.rotation,
      plane: s.plane,
      distance: s.distance,
      cutterComp: s.compSide,
      motionMode: s.motion,
      params,
      named,
    },
  };
}
