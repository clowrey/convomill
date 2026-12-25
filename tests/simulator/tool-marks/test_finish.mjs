import test from 'node:test';
import assert from 'node:assert/strict';
import { cuttingData, finishData, sameSimulation, travel } from '../../../simulator/tool-marks/finish.js';
import { cutterMesh, rotationAt, spindleTurns } from '../../../simulator/metal/cutter.js';
import { buildInstances } from '../../../simulator/metal/stock_hd.js';
import { fluteProgram, faceLift, wearDepth, LIP_STEP, WEAR_BEVEL, WEAR_WIDTH } from '../../../simulator/tool-marks/flute_sweep.js';
import { fluteCount, withFlutes, formatToolCommentWithShape } from '../../../page/tools/tools.js';

const cut = { type: 'feed', tool: 3, start: [0, 0, 0], end: [1, 0, 0], feed_ipm: 12, rpm: 5000 };
const near = (a, b) => assert.ok(Math.abs(a-b) < 1e-6, a + ' != ' + b);

test('simulation reload keeps comparisons across renames but resets for changed cuts or tools', () => {
  const job = { title: 'housing', result: { segments: [cut] } };
  const copy = { title: 'short', result: { segments: [{ ...cut, line: 9, end: [...cut.end] }] } };
  assert.ok(sameSimulation(job, copy));
  assert.ok(!sameSimulation(null, copy));
  assert.ok(!sameSimulation(job, { ...copy, tool_profiles: { 3: { flutes: 4 } } }));
  for (const change of [{ end: [2,0,0] }, { rpm: 0 }, { arc: [0,0,1] }])
    assert.ok(!sameSimulation(job, { result: { segments: [{ ...cut, ...change }] } }));
});

test('feed per tooth uses the programmed cut and preview overrides only', () => {
  near(cuttingData(cut).pitch, 0.0012);
  near(cuttingData(cut, { flutes: 4 }).pitch, 0.0006);
  near(cuttingData(cut, {}, { flutes: 4, speed: 0.5, feed: 2 }).pitch, 0.0024);
  near(cuttingData({ ...cut, rpm: -5000 }).pitch, 0.0012);
  for (const change of [{ type: 'rapid' }, { rpm: 0 }, { feed_ipm: 0 }, { rpm: undefined }])
    assert.equal(cuttingData({ ...cut, ...change }), null);
  assert.equal(cuttingData(cut, { shape: 'tslot' }), null);
});

test('tooth spacing follows the full helix and phase continues across segments', () => {
  const a = [1, 0, 0], b = [0, 1, -0.5], arc = [0, 0, 1];
  const length = Math.hypot(Math.PI / 2, 0.5);
  near(travel(a, b, arc), length);
  const segments = [
    { ...cut, start: a, end: b, arc },
    { ...cut, points: [b, [0, 2, -0.5], [0, 3, -0.5]] },
    { ...cut, type: 'rapid' }, cut,
  ];
  const src = { segments }, inst = buildInstances(segments);
  const data = finishData(src, inst, new Map([[3, { flutes: 4 }]]), 25);
  near(data[1] / 100, (1 / 0.0006 / 25) / 100);
  near(data[3], 0.0006);
  near(data[4], (length / 0.0006 / 25) % 1);
  near(data[8], ((length + 1) / 0.0006 / 25) % 1);
  assert.deepEqual(Array.from(data.slice(12, 17)), [0, 0, 0, 0, 0]);
});

test('spindle direction, rewind, hold and slow motion use segment time', () => {
  const t = spindleTurns([{ tool: 3, turns: 100 }, { tool: 3, turns: -10 }, {}], new Map([[3, { speed: 1.5 }]]));
  near(rotationAt(t, 0, 0.25, 1), -37.5);
  near(rotationAt(t, 1, 1, 1), -135);
  near(rotationAt(t, 2, 0.75, 1), -135);
  near(rotationAt(t, 0, 0.25, 100), -0.375);
});

test('FLUTE 3D spindle and removal share the phase of every piece, including intervening rapids', () => {
  const arc = [0,0,1];
  const segments = [
    { ...cut, type:'rapid', turns:0.15 },
    { ...cut, start:[1,0,0], end:[0,1,0], arc },
    { ...cut, rpm:-5000, points:[[0,1,0],[1,1,0],[1,2,0]] },
    { ...cut, end:[0,0,-1] },
  ];
  const inst = buildInstances(segments);
  const settings = new Map([[3,{flutes:4}]]);
  const { data, turns } = fluteProgram({segments},inst,settings,1);
  near(turns[1],0.15);
  near(data[4],0.6);
  near(data[5]/100,1/0.0006/100);
  near(turns[2],0.15+Math.PI/2*5000/12);
  near(data[7],0);
  near(data[9]/100,-1/0.0006/100);
  const at = turns[2]-5000/12;
  near(data[12],(at-Math.floor(at))*4);
  near(rotationAt(turns,1,0.5,1),-0.15-Math.PI/4*5000/12);
  assert.equal(data[1],0);
  assert.equal(data[17],0);
  near(turns[4],turns[3]+5000/12);
});

test('FLUTE 3D pitch enlargement and overrides change tooth spacing and displayed rotation together', () => {
  const segments = [cut], inst = buildInstances(segments);
  for (const scale of [1,5,25]) {
    const { data, turns } = fluteProgram({segments},inst,new Map([[3,{feed:2,speed:0.75,flutes:4}]]),scale);
    near(turns[1],3750/(24*scale));
    near(data[1]/100,4*turns[1]/100);
    assert.equal(data[2],4);
  }
});

test('cutter stays inside the cutting envelope, with a separate rake normal at every lip', () => {
  for (const n of [1, 2, 4, 12]) for (const tool of [[0, 0.25, 0, 0], [1, 0.25, 0, 0], [2, 0.25, 0.06, 0], [3, 0.25, 0, 1]]) {
    const { vertices: v, indices } = cutterMesh(tool, n);
    assert.ok(indices.every(i => i < v.length / 12));
    assert.ok(v.every(Number.isFinite));
    for (let i = 0; i < v.length; i += 12) {
      assert.ok(Math.hypot(v[i], v[i+1])*v[i+9] <= 0.250001);
      assert.ok(v[i+2] >= 0);
    }
    const stride = v.length / n;
    const edges = new Map();
    for (let i = 0; i < v.length; i += 12) {
      if (v[i+2] < 0.45 || v[i+2] > 0.5 || v[i+9] < 1) continue;
      const key = [v[i], v[i+1], v[i+2]].map(x => x.toFixed(5)).join(',');
      const norm = Array.from(v.slice(i+3, i+6));
      if (edges.has(key)) {
        const a = edges.get(key);
        const cosine = norm.reduce((s, x, k) => s + x*a[k], 0) / (Math.hypot(...a)*Math.hypot(...norm));
        assert.ok(cosine < 0.5, 'lip should turn sharply into rake face');
      } else edges.set(key, norm);
    }
    assert.ok(edges.size >= n && stride % 12 === 0);
  }
});

test('inspection mesh retains high indices and raises the centre of a dished flat end', () => {
  const fine = cutterMesh([1,0.25,0,0],6,0,8);
  assert.ok(fine.indices.some(i => i > 65535));
  assert.ok(fine.indices.every(i => i < fine.vertices.length/12));
  const face = cutterMesh([0,0.25,0,0],2,0.02);
  near(face.vertices[2],0.005);
  near(face.vertices[face.vertices.length/2+2],0.005);
});

test('flat-end wear stays with its tool and the same proud lip after a reverse turn', () => {
  const settings = new Map([[3,{wear:3,flutes:4}],[5,{wear:8}]]);
  const toolProfiles = {3:{shape:'flat'},5:{shape:'ball'}};
  const segments = [{...cut,type:'rapid',turns:-0.25},cut,{...cut,tool:5},{...cut,tool:7}];
  const {data} = fluteProgram({segments,toolProfiles},buildInstances(segments),settings,1);
  near(data[4],3);
  near(data[7]*25400,3);
  near(data[11],0);
  near(data[15],0);
  assert.equal(wearDepth({wear:8},{shape:'bull'}),0);
});

test('worn flat cutter has a recessed corner and unequal end lips without gouging below the tip', () => {
  const r = 0.125;
  for (const level of [1,3,8]) {
    const w = wearDepth({wear:level},{shape:'flat'});
    const land = w/WEAR_BEVEL;
    near(faceLift(land,0,w,0),0);
    near(faceLift(land,1,w,0),w*LIP_STEP);
    // at F16, 3800 RPM the lowest lip's ridges stand above the other lips, so those cut the floor too
    assert.ok(w/WEAR_WIDTH*(16/3800)/2 > 2*w*LIP_STEP);
    near(faceLift(0,0,w,0),w);
    near(faceLift(r,0,w,0),w);
    assert.ok(faceLift(land+0.001,0,w,0)>0);
    const mesh = cutterMesh([0,r,0,0],4,0,1,w);
    let min = Infinity;
    for (let i=2; i<mesh.vertices.length; i+=12) min = Math.min(min,mesh.vertices[i]);
    assert.equal(min,0);
  }
  near(faceLift(r,0,0,0),0);
  near(faceLift(r,1,0,0.02),0.02*r);
});

test('flute tags coexist with shape tags and natural descriptions', () => {
  assert.equal(fluteCount('1/4 flute length'), 0);
  assert.equal(fluteCount('1/4 ball 2-flute'), 2);
  const tag = withFlutes('[BALL] 2-flute', 4);
  assert.equal(tag, '[BALL] [FLUTES 4] 2-flute');
  assert.equal(fluteCount(formatToolCommentWithShape(tag, { shape: 'bull', corner_radius: 0.03 })), 4);
  assert.equal(withFlutes(tag, 0), '[BALL] 2-flute');
});
