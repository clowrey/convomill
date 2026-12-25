import test from 'node:test';
import assert from 'node:assert/strict';
import { cuttingData } from '../../../simulator/tool-marks/finish.js';
import { PASSES, curvature, edgeRadius, wallPasses, wallModel } from '../../../simulator/tool-marks/tooth_cut.js';

const line = { tool: 3, type: 'feed', start: [0,0,-0.14], end: [1,0,-0.14], feed_ipm: 12, rpm: 5000 };
const arc = { ...line, start: [0.9,0,-0.14], end: [0,0.9,-0.14], arc: [0,0,0.9] };
const src = { bounds: { min:[-1,-1,-1], max:[1,1,0] }, toolProfiles: {3:{shape:'ball', diameter:0.25}} };
const model = (s, side, flutes=4, h=0.5) =>
  wallModel(src,s,cuttingData(s,{}, {flutes}),side,h,30,321,11);
const close = (x,y,tol) => assert.ok(Math.abs(x-y)<tol, x+' != '+y);

test('only distinct level cutting conditions below stock are offered', () => {
  const plunge = { ...line, start:[1,0,0] };
  const list = wallPasses({ ...src, segments: [line,arc,plunge,{ ...arc },{ ...arc, tool:5 },
    { ...line, rpm:0 },{ ...line, type:'rapid' }, { ...line, end:[0,0,-0.14] }] },3);
  assert.deepEqual(list,[line,arc]);
  close(curvature(arc),1/0.9,1e-12);
  assert.equal(curvature(line),0);
  assert.equal(edgeRadius({shape:'bull',radius:1,cornerRadius:0.2},0),0.8);
  assert.equal(edgeRadius({shape:'flat',radius:1},0.1),1);
  assert.equal(model({...line,feed_ipm:2000},1),null);
  assert.equal(model({...arc,arc:[0,0,0.1]},1),null);
  assert.equal(model({...line,rpm:0},1),null);
});

test('straight pitch, cusp scaling, direction and height along a ball', () => {
  const a = model(line,1), b = model(line,1,2);
  close(a.pitch,0.0006,1e-14);
  close(b.pitch,2*a.pitch,1e-14);
  close(b.crest/a.crest,4,0.001);
  close(model({...line,rpm:-5000},1).crest,model(line,-1).crest,1e-14);
  assert.ok(a.crest < model(line,-1).crest);
  assert.ok(model(line,1,4,0.25).crest > a.crest);
  const tip = model(line,1,4,0.95);
  close(tip.crest,tip.pitch**2/(8*0.125),3e-9);
});

test('arc scallops match teeth rotated in machine coordinates, on both walls and spindle directions', () => {
  // Independent forward sweep. For each tooth advance the centre on the
  // path circle and rotate the lip in XY. Interpolate its crossing of
  // each fixed radial probe, keeping the deepest cut across all teeth.
  for (const side of [-1,1]) for (const sign of [-1,1]) {
    const m = model({...arc,rpm:sign*5000},side);
    const {stock} = m.sample(PASSES);
    const r = Math.sqrt(0.125**2-(0.125-m.height)**2), rho = 0.9;
    const wall = rho-side*r;
    const omega = 2*Math.PI*sign*5000/12;
    const points = new Float64Array(m.columns).fill(Infinity);
    for (let tooth=0; tooth<PASSES; tooth++) {
      let prevX, prevY;
      for (let j=-1000; j<=1000; j++) {
        const dist = 0.0006*tooth + j*0.000000008;
        const rot = Math.PI + sign*tooth*Math.PI/2-omega*dist;
        const x = rho*Math.cos(dist/rho)+side*r*Math.cos(rot);
        const y = rho*Math.sin(dist/rho)+side*r*Math.sin(rot);
        const along = wall*Math.atan2(y,x)/m.width*(m.columns-1);
        const remaining = side*(Math.hypot(x,y)-wall);
        const a = Math.max(0,Math.ceil(Math.min(prevX,along)));
        const b = Math.min(m.columns-1,Math.floor(Math.max(prevX,along)));
        for (let i=a; i<=b; i++)
          points[i] = Math.min(points[i],prevY+(remaining-prevY)*(i-prevX)/(along-prevX));
        prevX = along;
        prevY = remaining;
      }
    }
    for (let i=0; i<m.columns; i++) close(points[i],stock[(m.rows-1)/2*m.columns+i],5e-11);
    close(Math.max(...points),m.crest,5e-11);
  }
});

test('each cutting edge only removes stock, with reproducible seek and axial delay', () => {
  const m = model(arc,1);
  const start = m.sample(0).stock.slice();
  assert.ok(start.every(h => h === m.allowance));
  const middle = m.sample(4.5).stock.slice();
  assert.ok(middle.some((h,i) => h < start[i]));
  assert.ok(middle.some(h => h === m.allowance));
  assert.notDeepEqual(middle.slice(0,m.columns),middle.slice(-m.columns));
  const end = m.sample(PASSES).stock;
  assert.ok(end.every((h,i) => h>=0 && h<=middle[i] && h<m.allowance));
  assert.deepEqual(m.sample(4.5).stock,middle);
});
