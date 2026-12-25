// node --test tests/simulator/metal/test_stock_sim.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SOLID_STRIDE,
  MAX_IV,
  GOUGE_COLOR_TAG,
  DEFAULT_PALETTE,
  normalizeToolProfile,
  createDexelGrid,
  captureCellUndo,
  restoreCellUndo,
  sweepSegment,
  profileRadiusAt,
  meshDirtyTiles,
  meshCoarse2D,
} from '../../../simulator/metal/stock_sim.js';
import { createStockWorker } from '../../../classic/older-page/stock_worker.js';

function cellAt(grid, x, y) {
  const ix = Math.max(0, Math.min(grid.nx - 1, Math.floor((x - grid.x0) / grid.stepX)));
  const iy = Math.max(0, Math.min(grid.ny - 1, Math.floor((y - grid.y0) / grid.stepY)));
  return { ix, iy, idx: iy * grid.nx + ix };
}

function getIntervals(grid, cellIdx) {
  const cnt = grid.counts[cellIdx];
  const out = [];
  for (let k = 0; k < cnt; k++) {
    out.push({
      lo: grid.intervals[cellIdx * 6 + k * 2],
      hi: grid.intervals[cellIdx * 6 + k * 2 + 1],
      color: grid.colors[cellIdx * 3 + k],
    });
  }
  return out;
}

function assertValidMeshVerts(verts, label = 'mesh') {
  assert.ok(verts instanceof Float32Array, `${label}: expected Float32Array`);
  assert.equal(verts.length % SOLID_STRIDE, 0, `${label}: length must be a multiple of ${SOLID_STRIDE}`);
  for (let i = 0; i < verts.length; i += SOLID_STRIDE) {
    for (let j = 0; j < SOLID_STRIDE; j++) {
      assert.ok(Number.isFinite(verts[i + j]), `${label}: non-finite value at ${i + j}`);
    }
    const nx = verts[i + 3];
    const ny = verts[i + 4];
    const nz = verts[i + 5];
    const nLen = Math.hypot(nx, ny, nz);
    assert.ok(Math.abs(nLen - 1.0) < 1e-4, `${label}: normal length ${nLen} not unit at vertex ${i / SOLID_STRIDE}`);
    for (let c = 6; c < 9; c++) {
      assert.ok(verts[i + c] >= 0 && verts[i + c] <= 1, `${label}: color out of [0,1]`);
    }
  }
}

test('normalizeToolProfile handles camelCase, snake_case, defaults and clamping', () => {
  const def = normalizeToolProfile(null, 0.5);
  assert.equal(def.shape, 'flat');
  assert.equal(def.diameter, 0.5);
  assert.equal(def.radius, 0.25);
  assert.equal(def.cornerRadius, 0);

  const bull = normalizeToolProfile({ shape: 'bull', diameter: 1.0 });
  assert.equal(bull.shape, 'bull');
  assert.ok(Math.abs(bull.cornerRadius - 0.125) < 1e-9);

  const chamfer = normalizeToolProfile({ shape: 'chamfer', diameter: 0.5, tip_angle: 60, tip_dia: 0.1 });
  assert.equal(chamfer.shape, 'chamfer');
  assert.equal(chamfer.tipAngle, 60);
  assert.equal(chamfer.tipDia, 0.1);

  const drill = normalizeToolProfile({ shape: 'drill', diameter: 0.25 });
  assert.equal(drill.tipAngle, 118);

  const clamped = normalizeToolProfile({
    shape: 'tslot',
    diameter: 1.0,
    tipAngle: 5,
    tipDia: 0.99,
    cornerRadius: 2.0,
    head_height: 0.3,
    neck_dia: 0.99,
  });
  assert.equal(clamped.shape, 'tslot');
  assert.equal(clamped.tipAngle, 10);
  assert.ok(Math.abs(clamped.tipDia - 0.92) < 1e-9);
  assert.equal(clamped.cornerRadius, 0.5);
  assert.equal(clamped.headHeight, 0.3);
  assert.ok(Math.abs(clamped.neckDia - 0.95) < 1e-9);

  const tslotDef = normalizeToolProfile({ shape: 'tslot', diameter: 1.0 });
  assert.ok(Math.abs(tslotDef.headHeight - 0.35) < 1e-9);
  assert.ok(Math.abs(tslotDef.neckDia - 0.45) < 1e-9);
});

test('createDexelGrid validates bounds and initializes arrays proportionally', () => {
  assert.throws(() => createDexelGrid({ min: [0, 0, 0], max: [0, 1, 1] }));
  assert.throws(() => createDexelGrid(null));

  const g = createDexelGrid({ min: [0, 0, -1], max: [4, 2, 0] }, { maxRes: 120, tileSize: 16 });
  assert.equal(g.nx, 120);
  assert.equal(g.ny, 60);
  assert.ok(Math.abs(g.stepX - g.stepY) < 1e-9);
  assert.equal(g.tilesX, Math.ceil(120 / 16));
  assert.equal(g.tilesY, Math.ceil(60 / 16));
  assert.equal(g.counts.length, 120 * 60);
  assert.equal(g.intervals.length, 120 * 60 * 6);
  assert.equal(g.colors.length, 120 * 60 * 3);
  assert.equal(g.dirtyTiles.every((v) => v === 1), true);
  assert.equal(g.counts[0], 1);
  assert.equal(g.intervals[0], -1);
  assert.equal(g.intervals[1], 0);
  assert.equal(g.colors[0], 0);
});

test('flat endmill pocket and through-hole produce expected heights and side walls', () => {
  const g = createDexelGrid({ min: [-1, -1, -0.5], max: [1, 1, 0] }, { maxRes: 80, tileSize: 16 });
  // Clear initial dirty flags to verify sweep marks only affected tiles dirty.
  meshDirtyTiles(g, { all: true });
  assert.equal(g.dirtyTiles.every((v) => v === 0), true);

  // Pocket at Z = -0.25 from (-0.3, 0) to (0.3, 0) with Ø0.5 flat tool
  const res1 = sweepSegment(
    g,
    { type: 'feed', start: [-0.3, 0, -0.25], end: [0.3, 0, -0.25], line: 10 },
    { shape: 'flat', diameter: 0.5 },
    { toolColorIdx: 2 },
  );
  assert.equal(res1.modified, true);
  assert.equal(res1.gouge, null);

  const cPocket = cellAt(g, 0, 0);
  const ivPocket = getIntervals(g, cPocket.idx);
  assert.equal(ivPocket.length, 1);
  assert.ok(Math.abs(ivPocket[0].lo - (-0.5)) < 1e-5);
  assert.ok(Math.abs(ivPocket[0].hi - (-0.25)) < 1e-5);
  assert.equal(ivPocket[0].color, 2);

  // Through-hole at (0, 0) down to Z = -0.5 with Ø0.3 flat tool
  const res2 = sweepSegment(
    g,
    { type: 'feed', start: [0, 0, -0.25], end: [0, 0, -0.5], line: 20 },
    { shape: 'flat', diameter: 0.3 },
    { toolColorIdx: 3 },
  );
  assert.equal(res2.modified, true);
  assert.equal(g.counts[cPocket.idx], 0);

  const tiles = meshDirtyTiles(g);
  assert.ok(tiles.length > 0);
  let hasWallNormal = false;
  for (const t of tiles) {
    assertValidMeshVerts(t.verts, `tile-${t.key}`);
    for (let i = 0; i < t.verts.length; i += SOLID_STRIDE) {
      if (Math.abs(Math.abs(t.verts[i + 3]) - 1) < 1e-5 || Math.abs(Math.abs(t.verts[i + 4]) - 1) < 1e-5) {
        hasWallNormal = true;
      }
    }
  }
  assert.equal(hasWallNormal, true, 'expected vertical side walls around pocket and through-hole');
  assert.equal(g.dirtyTiles.every((v) => v === 0), true);
});

test('ball endmill creates hemisphere profile and smooth angled normals', () => {
  const g = createDexelGrid({ min: [-1, -1, -1], max: [1, 1, 0] }, { maxRes: 100, tileSize: 16 });
  meshDirtyTiles(g, { all: true });

  const dia = 1.0; // R = 0.5
  const R = 0.5;
  const zTip = -0.6;
  const res = sweepSegment(
    g,
    { type: 'feed', start: [-0.4, 0, zTip], end: [0.4, 0, zTip], line: 30 },
    { shape: 'ball', diameter: dia },
    { toolColorIdx: 1 },
  );
  assert.equal(res.modified, true);

  const cCenter = cellAt(g, 0, 0);
  const cMid = cellAt(g, 0, 0.6 * R);
  const zCenter = getIntervals(g, cCenter.idx)[0].hi;
  const zMid = getIntervals(g, cMid.idx)[0].hi;

  assert.ok(zCenter < zMid - 0.05, `center (${zCenter}) should be deeper than r=0.6R (${zMid})`);
  assert.ok(Math.abs(zCenter - zTip) < g.stepY, `center height ${zCenter} should match zTip ${zTip}`);
  // Theoretical at r = 0.6*R: zTip + R - sqrt(R^2 - (0.6R)^2) = zTip + 0.2*R = -0.5
  assert.ok(Math.abs(zMid - (zTip + 0.2 * R)) < g.stepY, `r=0.6R height ${zMid} near ${zTip + 0.2 * R}`);

  const tiles = meshDirtyTiles(g);
  let angledNormals = 0;
  for (const t of tiles) {
    assertValidMeshVerts(t.verts);
    for (let i = 0; i < t.verts.length; i += SOLID_STRIDE) {
      const ny = t.verts[i + 4];
      const nz = t.verts[i + 5];
      if (nz > 0.1 && nz < 0.99 && Math.abs(ny) > 0.1) angledNormals++;
    }
  }
  assert.ok(angledNormals > 0, 'ball bowl should emit smooth angled normals');
});

test('chamfer mill produces 45-deg sloped walls and smooth normals', () => {
  const g = createDexelGrid({ min: [-1, -1, -1], max: [1, 1, 0] }, { maxRes: 100, tileSize: 16 });
  meshDirtyTiles(g, { all: true });

  sweepSegment(
    g,
    { type: 'feed', start: [-0.5, 0, -0.4], end: [0.5, 0, -0.4], line: 40 },
    { shape: 'chamfer', diameter: 1.0, tip_angle: 90, tip_dia: 0 },
    { toolColorIdx: 4 },
  );

  const c0 = cellAt(g, 0, 0);
  const c1 = cellAt(g, 0, 0.2);
  const z0 = getIntervals(g, c0.idx)[0].hi;
  const z1 = getIntervals(g, c1.idx)[0].hi;
  assert.ok(Math.abs(z0 - (-0.4)) < g.stepY);
  assert.ok(Math.abs(z1 - (-0.2)) < g.stepY);

  const tiles = meshDirtyTiles(g);
  let found45 = false;
  for (const t of tiles) {
    assertValidMeshVerts(t.verts);
    for (let i = 0; i < t.verts.length; i += SOLID_STRIDE) {
      const ny = Math.abs(t.verts[i + 4]);
      const nz = t.verts[i + 5];
      if (Math.abs(ny - Math.SQRT1_2) < 0.15 && Math.abs(nz - Math.SQRT1_2) < 0.15) {
        found45 = true;
      }
    }
  }
  assert.equal(found45, true, 'expected ~45-deg normals on 90-deg chamfer wall');
});

test('tslot cutter splits columns into 2 intervals with preserved top overhang', () => {
  const g = createDexelGrid({ min: [-1, -1, -1], max: [1, 1, 0] }, { maxRes: 100, tileSize: 16 });
  meshDirtyTiles(g, { all: true });

  // T-slot: D=1.0 (R=0.5), headHeight=0.25, neckDia=0.4 (rNeck=0.2) at Z=-0.65
  const res = sweepSegment(
    g,
    { type: 'feed', start: [-0.8, 0, -0.65], end: [0.8, 0, -0.65], line: 50 },
    { shape: 'tslot', diameter: 1.0, head_height: 0.25, neck_dia: 0.4 },
    { toolColorIdx: 5 },
  );
  assert.equal(res.modified, true);

  // Under neck (r = 0 <= 0.2): cleared down to -0.65 -> 1 interval [-1, -0.65]
  const cNeck = cellAt(g, 0, 0);
  const ivNeck = getIntervals(g, cNeck.idx);
  assert.equal(ivNeck.length, 1);
  assert.ok(Math.abs(ivNeck[0].hi - (-0.65)) < 1e-5);
  assert.equal(ivNeck[0].color, 5);

  // Under overhanging lip (0.2 < r <= 0.5, e.g. y = 0.35): 2 intervals [-1, -0.65] and [-0.40, 0]
  const cLip = cellAt(g, 0, 0.35);
  const ivLip = getIntervals(g, cLip.idx);
  assert.equal(ivLip.length, 2);
  assert.ok(Math.abs(ivLip[0].lo - (-1.0)) < 1e-5);
  assert.ok(Math.abs(ivLip[0].hi - (-0.65)) < 1e-5);
  assert.equal(ivLip[0].color, 5);
  assert.ok(Math.abs(ivLip[1].lo - (-0.40)) < 1e-5);
  assert.ok(Math.abs(ivLip[1].hi - 0.0) < 1e-5);
  assert.equal(ivLip[1].color, 0, 'upper overhanging lip should retain uncut top color 0');

  // Outside cutter (y = 0.7): 1 uncut interval [-1, 0]
  const cOut = cellAt(g, 0, 0.7);
  const ivOut = getIntervals(g, cOut.idx);
  assert.equal(ivOut.length, 1);
  assert.equal(ivOut[0].color, 0);

  // Mesh should include downward-facing ceiling faces (nz = -1) at z = -0.40
  const tiles = meshDirtyTiles(g);
  let hasCeiling = false;
  for (const t of tiles) {
    assertValidMeshVerts(t.verts);
    for (let i = 0; i < t.verts.length; i += SOLID_STRIDE) {
      if (Math.abs(t.verts[i + 2] - (-0.40)) < 1e-4 && t.verts[i + 5] < -0.99) {
        hasCeiling = true;
      }
    }
  }
  assert.equal(hasCeiling, true, 'expected underside ceiling face on overhanging T-slot lip');
});

test('G0 rapid gouge detection vs safe above-stock rapid', () => {
  const g = createDexelGrid({ min: [-1, -1, -1], max: [1, 1, 0] }, { maxRes: 60, tileSize: 16 });
  meshDirtyTiles(g, { all: true });

  // Safe rapid above stock
  const safe = sweepSegment(
    g,
    { type: 'rapid', start: [-1, 0, 0.25], end: [1, 0, 0.1], line: 10 },
    { shape: 'flat', diameter: 0.25 },
  );
  assert.equal(safe.modified, false);
  assert.equal(safe.gouge, null);

  // Rapid crash into uncut stock
  const crash = sweepSegment(
    g,
    { type: 'rapid', start: [-0.5, 0, -0.2], end: [0.5, 0, -0.2], line: 15 },
    { shape: 'flat', diameter: 0.25 },
    { toolColorIdx: 1, detectRapidGouge: true },
  );
  assert.equal(crash.modified, true);
  assert.ok(crash.gouge !== null);
  assert.equal(crash.gouge.line, 15);
  assert.ok(Math.abs(crash.gouge.depth - 0.2) < 1e-4);
  assert.equal(crash.gouge.pos.length, 3);

  const c = cellAt(g, 0, 0);
  assert.equal(g.colors[c.idx * 3], GOUGE_COLOR_TAG);

  const tiles = meshDirtyTiles(g);
  let foundRed = false;
  for (const t of tiles) {
    assertValidMeshVerts(t.verts);
    for (let i = 0; i < t.verts.length; i += SOLID_STRIDE) {
      if (Math.abs(t.verts[i + 6] - 0.95) < 1e-3 && Math.abs(t.verts[i + 7] - 0.20) < 1e-3) {
        foundRed = true;
      }
    }
  }
  assert.equal(foundRed, true, 'gouged region should emit red RGB [0.95, 0.20, 0.20]');
});

test('partial sweep + restoreCellUndo + full sweep matches direct full sweep identically', () => {
  const bounds = { min: [-1, -1, -1], max: [1, 1, 0] };
  const seg = {
    type: 'arc',
    points: [
      [-0.6, 0, -0.1],
      [-0.3, 0.5, -0.2],
      [0.3, 0.5, -0.3],
      [0.6, 0, -0.4],
    ],
    line: 77,
  };
  const prof = { shape: 'ball', diameter: 0.5 };

  const ref = createDexelGrid(bounds, { maxRes: 80, tileSize: 16 });
  sweepSegment(ref, seg, prof, { endFrac: 1.0, toolColorIdx: 3 });

  const g = createDexelGrid(bounds, { maxRes: 80, tileSize: 16 });
  meshDirtyTiles(g, { all: true });

  const undo = captureCellUndo(g);
  const pRes = sweepSegment(g, seg, prof, { endFrac: 0.45, toolColorIdx: 3, undo });
  assert.equal(pRes.modified, true);
  assert.ok(undo.map.size > 0);
  // End of segment shouldn't be cut yet at 45%
  const cEnd = cellAt(g, 0.6, 0);
  assert.equal(g.intervals[cEnd.idx * 6 + 1], 0);

  const timed = (u) => { const t0 = performance.now(); restoreCellUndo(g, u); return performance.now() - t0; };
  let restoreMs = timed(undo);
  // a busy computer can hold up one try: the best of several counts
  for (let i = 0; i < 20 && restoreMs >= 5; i++) {
    const again = captureCellUndo(g);
    sweepSegment(g, seg, prof, { endFrac: 0.45, toolColorIdx: 3, undo: again });
    restoreMs = Math.min(restoreMs, timed(again));
  }
  assert.ok(restoreMs < 5, `restoreCellUndo took ${restoreMs.toFixed(3)} ms`);

  // Verify every cell matches clean uncut stock
  for (let i = 0; i < g.counts.length; i++) {
    assert.equal(g.counts[i], 1);
    assert.equal(g.intervals[i * 6], -1);
    assert.equal(g.intervals[i * 6 + 1], 0);
    assert.equal(g.colors[i * 3], 0);
  }

  // Now sweep full segment
  sweepSegment(g, seg, prof, { endFrac: 1.0, toolColorIdx: 3 });
  assert.deepEqual(g.counts, ref.counts);
  assert.deepEqual(g.intervals, ref.intervals);
  assert.deepEqual(g.colors, ref.colors);
});

test('meshCoarse2D outputs valid unit-normal triangles', () => {
  const g = createDexelGrid({ min: [0, 0, -1], max: [4, 4, 0] }, { maxRes: 140, tileSize: 16 });
  sweepSegment(
    g,
    { type: 'feed', start: [1, 2, -0.5], end: [3, 2, -0.5], line: 5 },
    { shape: 'ball', diameter: 1.0 },
    { toolColorIdx: 2 },
  );
  const coarse = meshCoarse2D(g, { targetCells: 40 });
  assert.ok(coarse.length > 0);
  assertValidMeshVerts(coarse, 'coarse2D');
});

test('stock_worker handles build, incremental advance with partialUndo, backward scrub, 2d mode, and clear', () => {
  const posted = [];
  const worker = createStockWorker((msg, transfer) => {
    posted.push({ msg, transfer });
  });

  const bounds = { min: [-1, -1, -1], max: [1, 1, 0] };
  const segments = [
    { type: 'rapid', start: [-0.8, 0, 0.2], end: [-0.8, 0, 0.05], line: 1, tool: 1 },
    { type: 'feed', start: [-0.8, 0, -0.3], end: [0.0, 0, -0.3], line: 2, tool: 1 },
    { type: 'feed', start: [0.0, 0, -0.3], end: [0.8, 0, -0.3], line: 3, tool: 2 },
    { type: 'rapid', start: [0.8, 0, -0.3], end: [0.8, 0.5, -0.3], line: 4, tool: 2 },
  ];
  const toolTable = { 1: 0.4, 2: { diameter: 0.5 } };
  const toolProfiles = { 1: { shape: 'flat' }, 2: { shape: 'ball' } };

  // Build up to seg 1 with partialFrac 0.5
  worker.handleMessage({
    type: 'build',
    jobId: 1,
    bounds,
    segments,
    toolTable,
    toolProfiles,
    renderer: 'webgl',
    uptoSeg: 1,
    partialFrac: 0.5,
  });
  assert.equal(posted.length, 1);
  const m1 = posted[0].msg;
  assert.equal(m1.type, 'mesh');
  assert.equal(m1.jobId, 1);
  assert.equal(m1.clear, true);
  assert.equal(m1.coarseVerts, null);
  assert.equal(m1.gouges.length, 0);
  assert.ok(m1.tiles.length > 0);
  assert.equal(posted[0].transfer.length, m1.tiles.length);
  for (const t of m1.tiles) assertValidMeshVerts(t.verts);

  // Advance incrementally to seg 2 with partialFrac 0.5
  worker.handleMessage({ type: 'advance', jobId: 2, uptoSeg: 2, partialFrac: 0.5 });
  const m2 = posted[1].msg;
  assert.equal(m2.clear, false);
  assert.equal(m2.coarseVerts, null);
  assert.ok(m2.tiles.length > 0 && m2.tiles.length < m1.tiles.length);
  assert.equal(m2.stats.sweptCount, 2);

  // Advance through gouging segment 3
  worker.handleMessage({ type: 'advance', jobId: 3, uptoSeg: 4, partialFrac: 0 });
  const m3 = posted[2].msg;
  assert.equal(m3.clear, false);
  assert.equal(m3.gouges.length, 1);
  assert.equal(m3.gouges[0].line, 4);

  // Scrub backward (uptoSeg < sweptCount) triggers clean rebuild
  worker.handleMessage({ type: 'advance', jobId: 4, uptoSeg: 2, partialFrac: 0 });
  const m4 = posted[3].msg;
  assert.equal(m4.clear, true);
  assert.equal(m4.gouges.length, 0);
  assert.equal(m4.stats.sweptCount, 2);

  // 2d renderer returns coarseVerts and maxRes <= 140
  worker.handleMessage({
    type: 'build',
    jobId: 5,
    bounds,
    segments,
    toolTable,
    toolProfiles,
    renderer: '2d',
    uptoSeg: 4,
    partialFrac: 0,
  });
  const m5 = posted[4].msg;
  assert.ok(m5.coarseVerts instanceof Float32Array && m5.coarseVerts.length > 0);
  assertValidMeshVerts(m5.coarseVerts, 'worker-2d');
  assert.ok(m5.stats.nx <= 140 && m5.stats.ny <= 140);
  assert.equal(posted[4].transfer.includes(m5.coarseVerts.buffer), true);

  worker.handleMessage({ type: 'clear' });
  assert.equal(worker.getState().grid, null);
  assert.equal(worker.getState().segments.length, 0);
});

test('stock_worker attaches self.onmessage when running in a Worker global scope', async () => {
  const prevSelf = globalThis.self;
  const msgs = [];
  const fakeSelf = {
    postMessage(msg, transfer) {
      msgs.push({ msg, transfer });
    },
    onmessage: null,
  };
  globalThis.self = fakeSelf;
  try {
    await import(`../../../classic/older-page/stock_worker.js?selfTest=${Date.now()}`);
    assert.equal(typeof fakeSelf.onmessage, 'function');
    fakeSelf.onmessage({
      data: {
        type: 'build',
        jobId: 99,
        bounds: { min: [0, 0, -1], max: [1, 1, 0] },
        segments: [{ type: 'feed', start: [0.5, 0.5, -0.2], end: [0.5, 0.5, -0.2], line: 1, tool: 1 }],
        toolTable: { 1: 0.25 },
        renderer: 'webgl',
      },
    });
    assert.equal(msgs.length, 1);
    assert.equal(msgs[0].msg.jobId, 99);
    assert.equal(msgs[0].msg.clear, true);
  } finally {
    if (prevSelf === undefined) delete globalThis.self;
    else globalThis.self = prevSelf;
  }
});

test('bull, drill, sloped 3D ramp, MAX_IV=3 cap, and emptied tile reporting', () => {
  const g = createDexelGrid({ min: [-1, -1, -1], max: [1, 1, 0] }, { maxRes: 64, tileSize: 16 });
  meshDirtyTiles(g, { all: true });

  // Bull nose: flat bottom inside R - cr, rounded outer edge
  sweepSegment(
    g,
    { type: 'feed', start: [-0.5, 0, -0.3], end: [0.5, 0, -0.3], line: 1 },
    { shape: 'bull', diameter: 1.0, corner_radius: 0.2 },
    { toolColorIdx: 6 },
  );
  assert.ok(Math.abs(getIntervals(g, cellAt(g, 0, 0).idx)[0].hi - (-0.3)) < 1e-5);
  assert.ok(Math.abs(getIntervals(g, cellAt(g, 0, 0.25).idx)[0].hi - (-0.3)) < 1e-5);
  assert.ok(getIntervals(g, cellAt(g, 0, 0.45).idx)[0].hi > -0.25);

  // Drill conical point on uncut stock
  const gd = createDexelGrid({ min: [-1, -1, -1], max: [1, 1, 0] }, { maxRes: 80, tileSize: 16 });
  sweepSegment(
    gd,
    { type: 'feed', start: [0, 0, 0], end: [0, 0, -0.6], line: 2 },
    { shape: 'drill', diameter: 0.8 },
    { toolColorIdx: 7 },
  );
  const zTip = getIntervals(gd, cellAt(gd, 0, 0).idx)[0].hi;
  const zShoulder = getIntervals(gd, cellAt(gd, 0, 0.3).idx)[0].hi;
  assert.ok(zTip < zShoulder - 0.1, `drill tip ${zTip} should be deeper than shoulder ${zShoulder}`);

  // Sloped 3D ramp cuts progressively deeper
  const gr = createDexelGrid({ min: [-1, -1, -1], max: [1, 1, 0] }, { maxRes: 80, tileSize: 16 });
  sweepSegment(
    gr,
    { type: 'feed', start: [-0.6, 0, -0.1], end: [0.6, 0, -0.5], line: 3 },
    { shape: 'ball', diameter: 0.4 },
    { toolColorIdx: 8 },
  );
  const zLeft = getIntervals(gr, cellAt(gr, -0.5, 0).idx)[0].hi;
  const zRight = getIntervals(gr, cellAt(gr, 0.5, 0).idx)[0].hi;
  assert.ok(zRight < zLeft - 0.25, `ramp end (${zRight}) should be deeper than ramp start (${zLeft})`);

  // MAX_IV = 3 cap when 3 undercut cuts split a column into 4 pieces
  const gt = createDexelGrid({ min: [-1, -1, -1], max: [1, 1, 0] }, { maxRes: 48, tileSize: 16 });
  for (const z of [-0.25, -0.50, -0.75]) {
    sweepSegment(
      gt,
      { type: 'feed', start: [-0.8, 0, z], end: [0.8, 0, z], line: 4 },
      { shape: 'tslot', diameter: 1.0, head_height: 0.08, neck_dia: 0.2 },
      { toolColorIdx: 9 },
    );
  }
  const cUndercut = cellAt(gt, 0, 0.3);
  assert.equal(gt.counts[cUndercut.idx], MAX_IV);

  // Emptied dirty tile emits { key, verts: Float32Array(0) } so consumers clear old GPU mesh
  const ge = createDexelGrid({ min: [0, 0, -0.5], max: [2, 2, 0] }, { maxRes: 32, tileSize: 16 });
  meshDirtyTiles(ge, { all: true });
  sweepSegment(
    ge,
    { type: 'feed', start: [-0.5, -0.5, -0.5], end: [2.5, 2.5, -0.5], line: 5 },
    { shape: 'flat', diameter: 4.0 },
  );
  const clearedTiles = meshDirtyTiles(ge);
  assert.equal(clearedTiles.length, ge.tilesX * ge.tilesY);
  assert.equal(clearedTiles.every((t) => t.verts.length === 0), true);
});

test('performance sanity: 500-segment sweep and full mesh complete rapidly', () => {
  const g = createDexelGrid({ min: [-2, -2, -1], max: [2, 2, 0] }, { maxRes: 280, tileSize: 16 });
  const prof = normalizeToolProfile({ shape: 'ball', diameter: 0.25 });
  const segs = [];
  for (let i = 0; i < 500; i++) {
    const a0 = (i / 500) * Math.PI * 10;
    const a1 = ((i + 1) / 500) * Math.PI * 10;
    const r0 = 0.2 + (i / 500) * 1.4;
    const r1 = 0.2 + ((i + 1) / 500) * 1.4;
    segs.push({
      type: 'feed',
      start: [r0 * Math.cos(a0), r0 * Math.sin(a0), -0.15 - (i / 500) * 0.3],
      end: [r1 * Math.cos(a1), r1 * Math.sin(a1), -0.15 - ((i + 1) / 500) * 0.3],
      line: i + 1,
    });
  }

  const tSweep0 = performance.now();
  for (const s of segs) {
    sweepSegment(g, s, prof, { toolColorIdx: 1 });
  }
  const sweepMs = performance.now() - tSweep0;

  const tMesh0 = performance.now();
  const tiles = meshDirtyTiles(g, { all: true });
  const meshMs = performance.now() - tMesh0;

  const totalVerts = tiles.reduce((acc, t) => acc + t.verts.length / SOLID_STRIDE, 0);
  console.log(
    `[perf] grid=${g.nx}x${g.ny}, 500 segs sweep=${sweepMs.toFixed(1)}ms, full mesh=${meshMs.toFixed(1)}ms, tiles=${tiles.length}, verts=${totalVerts}`,
  );
  assert.ok(sweepMs + meshMs < 2000, `expected <2000ms, got ${(sweepMs + meshMs).toFixed(1)}ms`);
  assert.ok(totalVerts > 0);
});

test('circular bore emits sub-cell accurate cylindrical walls and smooth radial normals', () => {
  const g = createDexelGrid({ min: [-1, -1, -0.5], max: [1, 1, 0] }, { maxRes: 100, tileSize: 16 });
  meshDirtyTiles(g, { all: true });

  const R = 0.4;
  sweepSegment(
    g,
    { type: 'feed', start: [0, 0, 0], end: [0, 0, -0.5], line: 10 },
    { shape: 'flat', diameter: R * 2 },
    { toolColorIdx: 1 },
  );

  const tiles = meshDirtyTiles(g);
  let wallVertCount = 0;
  let maxRadialErr = 0;
  let smoothDiagNormals = 0;
  let inwardDotOk = 0;
  const step = Math.max(g.stepX, g.stepY);

  for (const t of tiles) {
    assertValidMeshVerts(t.verts, `circ-${t.key}`);
    for (let i = 0; i < t.verts.length; i += SOLID_STRIDE) {
      const vx = t.verts[i];
      const vy = t.verts[i + 1];
      const nx = t.verts[i + 3];
      const ny = t.verts[i + 4];
      const nz = t.verts[i + 5];
      // Interior vertical wall vertices around the bore (away from outer stock boundary +-1)
      if (Math.abs(nz) < 1e-4 && Math.abs(vx) < 0.9 && Math.abs(vy) < 0.9) {
        wallVertCount++;
        const r = Math.hypot(vx, vy);
        const err = Math.abs(r - R);
        if (err > maxRadialErr) maxRadialErr = err;
        if (Math.abs(nx) > 0.2 && Math.abs(nx) < 0.9 && Math.abs(ny) > 0.2 && Math.abs(ny) < 0.9) {
          smoothDiagNormals++;
        }
        // Solid wall facing inward toward (0,0) has normal dot (-vx, -vy) > 0
        if (nx * (-vx) + ny * (-vy) > 0) inwardDotOk++;
      }
    }
  }

  assert.ok(wallVertCount > 100, `expected bore wall verts, got ${wallVertCount}`);
  assert.ok(maxRadialErr < 0.35 * step, `max radial error ${maxRadialErr.toFixed(5)} exceeds 0.35*step (${(0.35 * step).toFixed(5)})`);
  assert.ok(smoothDiagNormals > 40, `expected smooth non-axis-aligned radial normals, got ${smoothDiagNormals}`);
  assert.equal(inwardDotOk, wallVertCount, 'all bore wall normals should point radially inward toward bore center');
});

test('ball-endmill 3D dish shares continuous corner Z with zero interior vertical step walls', () => {
  const g = createDexelGrid({ min: [-1, -1, -0.5], max: [1, 1, 0] }, { maxRes: 80, tileSize: 16 });
  meshDirtyTiles(g, { all: true });

  // Shallow spherical dish centered at (0,0), Ztip = -0.25 with Ø1.2 ball endmill (R = 0.6)
  sweepSegment(
    g,
    { type: 'feed', start: [0, 0, -0.25], end: [0, 0, -0.25], line: 20 },
    { shape: 'ball', diameter: 1.2 },
    { toolColorIdx: 2 },
  );

  const tiles = meshDirtyTiles(g);
  let interiorVertWalls = 0;
  let curvedTopVerts = 0;
  for (const t of tiles) {
    assertValidMeshVerts(t.verts, `dish-${t.key}`);
    for (let i = 0; i < t.verts.length; i += SOLID_STRIDE) {
      const vx = t.verts[i];
      const vy = t.verts[i + 1];
      const nz = t.verts[i + 5];
      const r = Math.hypot(vx, vy);
      if (r < 0.45 && Math.abs(nz) < 1e-4) {
        interiorVertWalls++;
      }
      if (r < 0.45 && nz > 0.2 && nz < 0.999) {
        curvedTopVerts++;
      }
    }
  }
  assert.equal(interiorVertWalls, 0, `expected zero vertical step walls inside smooth ball dish, got ${interiorVertWalls}`);
  assert.ok(curvedTopVerts > 100, `expected curved dish surface vertices, got ${curvedTopVerts}`);
});

test('2-depth counterbore meshes cleanly and restoreCellUndo restores distance fields identically', () => {
  const bounds = { min: [-1, -1, -0.6], max: [1, 1, 0] };
  const g = createDexelGrid(bounds, { maxRes: 80, tileSize: 16 });
  meshDirtyTiles(g, { all: true });

  // Outer Ø1.0 shallow pocket to Z = -0.2
  sweepSegment(
    g,
    { type: 'feed', start: [0, 0, 0], end: [0, 0, -0.2], line: 10 },
    { shape: 'flat', diameter: 1.0 },
    { toolColorIdx: 1 },
  );

  // Snapshot before inner Ø0.3 through-hole
  const snapIn = new Float32Array(g.cutInDist);
  const snapOut = new Float32Array(g.outerDist);
  const snapZ = new Float32Array(g.outerCutZ);
  const undo = captureCellUndo(g);

  sweepSegment(
    g,
    { type: 'feed', start: [0, 0, -0.2], end: [0, 0, -0.6], line: 20 },
    { shape: 'flat', diameter: 0.3 },
    { toolColorIdx: 2, undo },
  );

  const tiles = meshDirtyTiles(g, { all: true });
  let innerWallVerts = 0;
  let outerWallVerts = 0;
  for (const t of tiles) {
    assertValidMeshVerts(t.verts, `cbore-${t.key}`);
    for (let i = 0; i < t.verts.length; i += SOLID_STRIDE) {
      const vx = t.verts[i];
      const vy = t.verts[i + 1];
      const nz = t.verts[i + 5];
      if (Math.abs(nz) < 1e-4 && Math.abs(vx) < 0.9 && Math.abs(vy) < 0.9) {
        const r = Math.hypot(vx, vy);
        if (Math.abs(r - 0.15) < 0.03) innerWallVerts++;
        if (Math.abs(r - 0.5) < 0.03) outerWallVerts++;
      }
    }
  }
  assert.ok(innerWallVerts > 20, `expected inner Ø0.3 bore wall verts, got ${innerWallVerts}`);
  assert.ok(outerWallVerts > 40, `expected outer Ø1.0 pocket wall verts, got ${outerWallVerts}`);

  restoreCellUndo(g, undo);
  assert.deepEqual(g.cutInDist, snapIn);
  assert.deepEqual(g.outerDist, snapOut);
  assert.deepEqual(g.outerCutZ, snapZ);
});

test('multi-segment circular contour + finish pass achieves sub-cell radial precision and machined interior wall color', () => {
  const g = createDexelGrid({ min: [-1.5, -1.5, -0.5], max: [1.5, 1.5, 0] }, { maxRes: 160, tileSize: 16 });
  meshDirtyTiles(g, { all: true });

  const toolDia = 0.375;
  const rTool = toolDia * 0.5;
  const sweepCircle = (rOrbit, z, nChords, undo = null) => {
    for (let i = 0; i < nChords; i++) {
      const a0 = (i / nChords) * Math.PI * 2;
      const a1 = ((i + 1) / nChords) * Math.PI * 2;
      sweepSegment(
        g,
        {
          type: 'feed',
          start: [rOrbit * Math.cos(a0), rOrbit * Math.sin(a0), z],
          end: [rOrbit * Math.cos(a1), rOrbit * Math.sin(a1), z],
          line: 10 + i,
        },
        { shape: 'flat', diameter: toolDia },
        { toolColorIdx: 6, undo },
      );
    }
  };

  // Roughing orbit at R_orbit = 0.8025 (outer R = 0.99, inner boss R = 0.615), then finish pass +0.01 wider at same Z
  sweepCircle(0.8025, -0.35, 64);
  const snapIn = new Float32Array(g.cutInDist);
  const snapOut = new Float32Array(g.outerDist);
  const snapZ = new Float32Array(g.outerCutZ);
  const snapCol = new Uint8Array(g.outerColor);
  const undo = captureCellUndo(g);
  sweepCircle(0.8125, -0.35, 64, undo);

  const tiles = meshDirtyTiles(g, { all: true });
  const step = Math.max(g.stepX, g.stepY);
  let minOut = Infinity, maxOut = 0, nOut = 0;
  let minIn = Infinity, maxIn = 0, nIn = 0;
  let brightInteriorWalls = 0;
  let darkOuterSides = 0;

  for (const t of tiles) {
    assertValidMeshVerts(t.verts, `orbit-${t.key}`);
    const v = t.verts;
    for (let i = 0; i < v.length; i += SOLID_STRIDE) {
      const x = v[i], y = v[i + 1], z = v[i + 2];
      const nz = v[i + 5];
      const rCol = v[i + 6];
      if (Math.abs(nz) > 1e-4) continue;
      if (Math.abs(x) > 1.49 || Math.abs(y) > 1.49) {
        if (rCol < 0.3) darkOuterSides++;
        continue;
      }
      if (rCol > 0.5) brightInteriorWalls++;
      if (Math.abs(z) < 1e-4) {
        const rad = Math.hypot(x, y);
        if (rad > 0.85 && rad < 1.15) {
          if (rad < minOut) minOut = rad;
          if (rad > maxOut) maxOut = rad;
          nOut++;
        } else if (rad > 0.45 && rad < 0.78) {
          if (rad < minIn) minIn = rad;
          if (rad > maxIn) maxIn = rad;
          nIn++;
        }
      }
    }
  }

  assert.ok(nOut > 80 && nIn > 80, `expected bore and boss rim verts (got out=${nOut}, in=${nIn})`);
  assert.ok(maxOut - minOut < 0.15 * step, `outer radial span ${(maxOut - minOut).toFixed(5)} exceeds 0.15*step (${(0.15 * step).toFixed(5)})`);
  assert.ok(maxIn - minIn < 0.15 * step, `inner radial span ${(maxIn - minIn).toFixed(5)} exceeds 0.15*step (${(0.15 * step).toFixed(5)})`);
  assert.ok(Math.abs(0.5 * (minOut + maxOut) - (0.8125 + rTool)) < 0.1 * step, 'outer radius should match finish pass R=1.000');
  assert.ok(brightInteriorWalls > 200, `expected machined aluminum RGB on interior walls, got ${brightInteriorWalls}`);
  assert.ok(darkOuterSides > 100, `expected dark raw stock RGB on outer block sides, got ${darkOuterSides}`);

  restoreCellUndo(g, undo);
  assert.deepEqual(g.cutInDist, snapIn);
  assert.deepEqual(g.outerDist, snapOut);
  assert.deepEqual(g.outerCutZ, snapZ);
  assert.deepEqual(g.outerColor, snapCol);
});

test('shallow flat-endmill cut (|dz| < slopeMax) emits crisp vertical walls with sub-cell precision and flat floor normals', () => {
  const g = createDexelGrid({ min: [0, 0, -0.5], max: [4, 4, 0] }, { maxRes: 320, tileSize: 16 });
  const step = Math.max(g.stepX, g.stepY);
  const slopeMax = 2.6 * step;
  const zShallow = -0.025;
  assert.ok(Math.abs(zShallow) < slopeMax, `expected |zShallow|=${Math.abs(zShallow)} < slopeMax=${slopeMax}`);

  const cx = 2.0, cy = 2.0, rOrbit = 0.75, toolDia = 0.5, rTool = 0.25, nChords = 72;
  for (let i = 0; i < nChords; i++) {
    const a0 = (i / nChords) * Math.PI * 2;
    const a1 = ((i + 1) / nChords) * Math.PI * 2;
    sweepSegment(
      g,
      {
        type: 'feed',
        start: [cx + rOrbit * Math.cos(a0), cy + rOrbit * Math.sin(a0), zShallow],
        end: [cx + rOrbit * Math.cos(a1), cy + rOrbit * Math.sin(a1), zShallow],
        line: 10 + i,
      },
      { shape: 'flat', diameter: toolDia },
      { toolColorIdx: 1 },
    );
  }

  const tiles = meshDirtyTiles(g, { all: true });
  let minOut = Infinity, maxOut = -Infinity, nOut = 0;
  let tiltedFloorVerts = 0;
  for (const t of tiles) {
    assertValidMeshVerts(t.verts, `shallow-${t.key}`);
    const v = t.verts;
    for (let i = 0; i < v.length; i += SOLID_STRIDE) {
      const x = v[i], y = v[i + 1], z = v[i + 2];
      const nx = v[i + 3], ny = v[i + 4], nz = v[i + 5];
      if (x <= 0.05 || x >= 3.95 || y <= 0.05 || y >= 3.95) continue;
      if (Math.abs(nz) < 1e-4 && Math.hypot(nx, ny) > 0.5) {
        const rad = Math.hypot(x - cx, y - cy);
        if (rad > 0.85) {
          if (rad < minOut) minOut = rad;
          if (rad > maxOut) maxOut = rad;
          nOut++;
        }
      } else if (nz > 0.5 && Math.abs(z - zShallow) < 0.002 && nz < 0.999) {
        tiltedFloorVerts++;
      }
    }
  }

  assert.ok(nOut > 200, `expected crisp shallow outer rim wall verts, got ${nOut}`);
  assert.ok(maxOut - minOut < 0.12 * step, `shallow wall radial span ${(maxOut - minOut).toFixed(5)} exceeds 0.12*step (${(0.12 * step).toFixed(5)})`);
  assert.ok(Math.abs(0.5 * (minOut + maxOut) - (rOrbit + rTool)) < 0.12 * step, 'shallow wall radius should match analytical R=1.000');
  assert.equal(tiltedFloorVerts, 0, `flat floor of shallow cut should have strictly vertical normals, got ${tiltedFloorVerts} tilted`);
});

test('incremental multi-peck circular contour stays smooth on every mid-run frame and undo restores rimInDist/slopedTop', () => {
  const g = createDexelGrid({ min: [0, 0, -0.6], max: [4, 4, 0] }, { maxRes: 320, tileSize: 16 });
  const step = Math.max(g.stepX, g.stepY);
  const cx = 2.0, cy = 2.0, rOrbit = 0.75, toolDia = 0.5, rTool = 0.25, nChords = 72;
  const peck1 = [];
  const peck2 = [];
  for (let i = 0; i < nChords; i++) {
    const a0 = (i / nChords) * Math.PI * 2;
    const a1 = ((i + 1) / nChords) * Math.PI * 2;
    const p0 = [cx + rOrbit * Math.cos(a0), cy + rOrbit * Math.sin(a0)];
    const p1 = [cx + rOrbit * Math.cos(a1), cy + rOrbit * Math.sin(a1)];
    peck1.push({ type: 'feed', start: [...p0, -0.20], end: [...p1, -0.20], line: 20 });
    peck2.push({ type: 'feed', start: [...p0, -0.40], end: [...p1, -0.40], line: 20 });
  }

  for (const s of peck1) {
    sweepSegment(g, s, { shape: 'flat', diameter: toolDia }, { toolColorIdx: 1 });
  }
  const snapRim = new Float32Array(g.rimInDist);
  const snapSlp = new Uint8Array(g.slopedTop);
  const snapOut = new Float32Array(g.outerDist);
  const snapOutZ = new Float32Array(g.outerCutZ);
  const undo = captureCellUndo(g);

  let worstSpan = 0;
  let worstErr = 0;
  for (let f = 0; f < 36; f++) {
    sweepSegment(g, peck2[f * 2], { shape: 'flat', diameter: toolDia }, { toolColorIdx: 1, undo });
    sweepSegment(g, peck2[f * 2 + 1], { shape: 'flat', diameter: toolDia }, { toolColorIdx: 1, undo });
    const tiles = meshDirtyTiles(g, { all: true });
    let minR = Infinity, maxR = -Infinity, maxErr = 0, count = 0;
    for (const t of tiles) {
      const v = t.verts;
      for (let i = 0; i < v.length; i += SOLID_STRIDE) {
        const x = v[i], y = v[i + 1], z = v[i + 2];
        const nx = v[i + 3], ny = v[i + 4], nz = v[i + 5];
        if (Math.abs(nz) < 1e-4 && Math.hypot(nx, ny) > 0.5 && z >= -0.01 && x > 0.1 && x < 3.9 && y > 0.1 && y < 3.9) {
          const rad = Math.hypot(x - cx, y - cy);
          if (rad > 0.85) {
            if (rad < minR) minR = rad;
            if (rad > maxR) maxR = rad;
            const err = Math.abs(rad - (rOrbit + rTool));
            if (err > maxErr) maxErr = err;
            count++;
          }
        }
      }
    }
    assert.ok(count > 200, `frame ${f}: expected outer rim wall verts, got ${count}`);
    const span = maxR - minR;
    if (span > worstSpan) worstSpan = span;
    if (maxErr > worstErr) worstErr = maxErr;
    assert.ok(span < 0.15 * step, `frame ${f}: outer rim span ${span.toFixed(5)} exceeds 0.15*step (${(0.15 * step).toFixed(5)})`);
  }
  assert.ok(worstErr < 0.15 * step, `worst mid-run rim error ${worstErr.toFixed(5)} exceeds 0.15*step`);

  restoreCellUndo(g, undo);
  assert.deepEqual(g.rimInDist, snapRim);
  assert.deepEqual(g.slopedTop, snapSlp);
  assert.deepEqual(g.outerDist, snapOut);
  assert.deepEqual(g.outerCutZ, snapOutZ);
});

test('a shaped cutter meets a surface h above its tip on a smaller circle', () => {
  const R = 0.125;
  assert.equal(profileRadiusAt('flat', 0.01, R, 0, 0, 1), R);
  assert.ok(Math.abs(profileRadiusAt('ball', 0.04, R, 0, 0, 1) - Math.sqrt(R * R - (R - 0.04) ** 2)) < 1e-12);
  assert.equal(profileRadiusAt('ball', 0.2, R, 0, 0, 1), R);
  assert.equal(profileRadiusAt('ball', 0, R, 0, 0, 1), 0);
  assert.ok(Math.abs(profileRadiusAt('chamfer', 0.05, R, 0, 0, 1) - 0.05) < 1e-12);   // 90 deg V: r = h
});

test('a shallow ball cut round a circle: its rim on the stock top is drawn on the true circle', () => {
  const g = createDexelGrid({ min: [-1, -1, -0.5], max: [1, 1, 0] }, { maxRes: 240 });
  const N = 180, Rc = 0.5, d = 0.04, R = 0.125;
  for (let k = 0; k < N; k++) {
    const a0 = 2 * Math.PI * k / N, a1 = 2 * Math.PI * (k + 1) / N;
    sweepSegment(g, { type: 'feed', start: [Rc * Math.cos(a0), Rc * Math.sin(a0), -d], end: [Rc * Math.cos(a1), Rc * Math.sin(a1), -d], tool: 1 }, { shape: 'ball', diameter: 2 * R });
  }
  // the ball is 0.04 deep: it breaks the top at sqrt(R^2 - (R - d)^2) from its path, not at R
  const want = Rc + Math.sqrt(R * R - (R - d) ** 2);
  const bins = new Array(180).fill(Infinity);
  for (const t of meshDirtyTiles(g, { all: true })) {
    const v = t.verts;
    for (let i = 0; i < v.length; i += 9) {
      const r = Math.hypot(v[i], v[i + 1]);
      if (Math.abs(v[i + 2]) > 1e-6 || r < Rc + 0.01 || r > Rc + 0.2) continue;
      const b = Math.floor((Math.atan2(v[i + 1], v[i]) + Math.PI) / (2 * Math.PI) * 180) % 180;
      bins[b] = Math.min(bins[b], r);
    }
  }
  let worst = 0;
  for (const r of bins) if (Number.isFinite(r)) worst = Math.max(worst, Math.abs(r - want));
  assert.ok(worst < 0.3 * g.stepX, 'rim off the true circle by ' + worst.toFixed(4) + ' (cell ' + g.stepX.toFixed(4) + ')');
});
