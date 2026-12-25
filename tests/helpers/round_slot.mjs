// round_slot.mjs - what test_round_slot.py draws without a page: a slot with round ends, its wall cut in pieces of a way (lines, and round the ends little pieces of a tight circle, as LinuxCNC's own reading of the program gives them) by a cutter whose teeth
// are told by feed and speed, drawn by the ray tracer of Surface finish (simulator/metal/stock_hd.js, FLUTE_MODE). node tests/helpers/round_slot.mjs FOLDER writes scenes.json and data.bin there, as under_metal.mjs does
import fs from 'node:fs';
import path from 'node:path';
import { buildInstances, cutBins, pieceRows, traceTarget, tracerOf, PIECE } from '../../simulator/metal/stock_hd.js';
import { fluteProgram } from '../../simulator/tool-marks/flute_sweep.js';

const N = 256, HALF = 0.75, DEEP = 4, folder = process.argv[2], BLOCK = { min: [-1, -0.6, -0.5], max: [1, 0.6, 0] }, TOOLS = { 1: { shape: 'flat', diameter: 0.5, flutes: 2 } }, MID = [0, 0, -0.1];
const cuts = [], go = (end, arc) => { const was = cuts.length ? cuts.at(-1).end : [-0.5, 0, -0.2]; cuts.push({ type: 'feed', tool: 1, start: was, end, line: cuts.length + 1, rpm: 3750, turns: 1, feed_ipm: 37.5, ...(arc ? { arc } : {}) }); };
// (the slot is 0.53 wide, hardly wider than the cutter)
for (const z of [-0.05, -0.2]) for (const r of [0.0156]) {
  go([-0.5, -r, z]); go([0.5, -r, z]);
  for (const [cx, turn] of [[0.5, -90], [-0.5, 90]]) {
    for (let k = 1; k <= 38; k += 1) { const w = (turn + 180 / 38 * k) * Math.PI / 180; go([cx + r * Math.cos(w), r * Math.sin(w), z], [cx, 0, r]); }
    if (cx > 0) go([-0.5, r, z]);
  }
}
const e = 40 * Math.PI / 180, a = 200 * Math.PI / 180, f = [-Math.cos(e) * Math.cos(a), -Math.cos(e) * Math.sin(a), -Math.sin(e)], r = [-Math.sin(a), Math.cos(a), 0], u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
const inst = buildInstances(cuts, {}, TOOLS), bins = cutBins(inst, inst.count, BLOCK), rows = pieceRows(inst), teeth = fluteProgram({ segments: cuts, toolTable: { 1: 0.25 }, toolProfiles: TOOLS }, inst, new Map(), 1).data, parts = [];
let at = 0;
const put = (w, h, kind, data) => { const b = Buffer.from(data.buffer, data.byteOffset, data.byteLength); parts.push(b); at += b.length; return { w, h, kind, from: at - b.length, size: b.length }; };
const textures = { uPieces: put(4096, rows.rows, 'float', rows.data), uBins: put(bins.nx, bins.ny, 'uint4', bins.data), uList: put(4096, bins.rows, 'uint2', bins.list), uFinish: put(1024, teeth.length / 4096, 'float', teeth) };
const values = { uMvp: ['m4', [0, 1, 2].flatMap((k) => [r[k] / HALF, u[k] / HALF, f[k] / DEEP, 0]).concat([0, 0, 0, 1])], uOrigin: ['3f', MID], uLo: ['3f', BLOCK.min], uSpan: ['3f', BLOCK.max.map((v, k) => v - BLOCK.min[k])], uZ0: ['1f', [BLOCK.min[2]]], uZ1: ['1f', [0]],
  // (lit from straight above and from nowhere else: whatever faces up is bright, and no wall is)
  uKeyDir: ['3f', [0, 0, 1]], uFillDir: ['3f', [0, 0, 1]], uViewDir: ['3f', f.map((v) => -v)], uPal: ['3f', new Array(36).fill(0.5)], uBinSize: ['1f', [bins.size]], uUpto: ['1i', [traceTarget(inst, cuts.length, 0).whole]], uPartOn: ['1i', [0]], uRays: ['1i', [1]],
  uPixel: ['1f', [2 * HALF / N]], uRefine: ['1i', [24]], uLipGroups: ['1i', [2]], uDish: ['1f', [Math.tan(Math.PI / 180)]], uRelief: ['1f', [3]] };
fs.writeFileSync(path.join(folder, 'data.bin'), Buffer.concat(parts));
fs.writeFileSync(path.join(folder, 'scenes.json'), JSON.stringify({ n: N, piece: PIECE, half: HALF, deep: DEEP, mid: MID, eye: { r, u, f }, shaders: { teeth: tracerOf('teeth', true) }, scenes: [{ name: 'slot', view: 'corner', kind: 'teeth', textures, values }] }));
