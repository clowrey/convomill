// Module Web Worker for incremental tiled multi-dexel material removal.
import {
  DEFAULT_PALETTE,
  SOLID_STRIDE,
  createDexelGrid,
  normalizeToolProfile,
  sweepSegment,
  captureCellUndo,
  restoreCellUndo,
  meshDirtyTiles,
  meshCoarse2D,
} from '../../simulator/metal/stock_sim.js';

function nowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function lookupToolDiameter(toolTable, toolNum) {
  if (!toolTable) return 0.25;
  let entry = null;
  if (Array.isArray(toolTable)) {
    entry = toolTable.find((t) => t && Number(t.tool) === toolNum) || null;
  } else if (toolTable instanceof Map) {
    entry = toolTable.get(toolNum);
  } else if (typeof toolTable === 'object') {
    entry = toolTable[toolNum] ?? toolTable[String(toolNum)];
  }
  const dia = typeof entry === 'number'
    ? entry
    : (entry && typeof entry === 'object' ? Number(entry.diameter) : NaN);
  return Number.isFinite(dia) && dia > 0 ? dia : 0.25;
}

function lookupRawProfile(toolProfiles, toolNum) {
  if (!toolProfiles) return null;
  if (toolProfiles instanceof Map) return toolProfiles.get(toolNum) || null;
  if (typeof toolProfiles === 'object') {
    return toolProfiles[toolNum] ?? toolProfiles[String(toolNum)] ?? null;
  }
  return null;
}

function recordGouge(map, gouge) {
  if (!gouge) return;
  const key = gouge.line ?? 0;
  const prev = map.get(key);
  if (!prev || gouge.depth > prev.depth) {
    map.set(key, gouge);
  }
}

function clampUpto(reqUpto, len) {
  if (reqUpto == null) return len;
  const n = Number(reqUpto);
  if (!Number.isFinite(n)) return len;
  const i = Math.floor(n);
  return i < 0 ? 0 : (i > len ? len : i);
}

export function createStockWorker(postFn) {
  let grid = null;
  let bounds = null;
  let segments = [];
  let toolTable = {};
  let toolProfiles = {};
  let renderer = 'webgl';
  let sweptCount = 0;
  let partialUndo = null;
  let partialGouge = null;
  const gougesByLine = new Map();
  const profileCache = new Map();

  function clearState() {
    grid = null;
    bounds = null;
    segments = [];
    toolTable = {};
    toolProfiles = {};
    renderer = 'webgl';
    sweptCount = 0;
    partialUndo = null;
    partialGouge = null;
    gougesByLine.clear();
    profileCache.clear();
  }

  function getProfile(toolNum) {
    const key = Number(toolNum) || 0;
    let prof = profileCache.get(key);
    if (!prof) {
      const fbDia = lookupToolDiameter(toolTable, key);
      const raw = lookupRawProfile(toolProfiles, key);
      prof = normalizeToolProfile(raw, fbDia);
      profileCache.set(key, prof);
    }
    return prof;
  }

  function colorIdxForSeg(seg) {
    const tNum = Math.abs(Number(seg && seg.tool) || 0);
    return (tNum % DEFAULT_PALETTE.length) + 1;
  }

  function collectGouges() {
    if (!partialGouge) {
      return Array.from(gougesByLine.values());
    }
    const merged = new Map(gougesByLine);
    recordGouge(merged, partialGouge);
    return Array.from(merged.values());
  }

  function postMesh(jobId, clear, tiles, coarseVerts, t0) {
    let vertCount = 0;
    const transferables = [];
    for (let i = 0; i < tiles.length; i++) {
      const v = tiles[i].verts;
      if (v && v.buffer) {
        vertCount += v.length / SOLID_STRIDE;
        transferables.push(v.buffer);
      }
    }
    if (coarseVerts && coarseVerts.buffer) {
      transferables.push(coarseVerts.buffer);
    }
    const stats = {
      nx: grid ? grid.nx : 0,
      ny: grid ? grid.ny : 0,
      tilesX: grid ? grid.tilesX : 0,
      tilesY: grid ? grid.tilesY : 0,
      sweptCount,
      totalSegs: segments.length,
      dirtyTiles: tiles.length,
      verts: vertCount,
      elapsedMs: nowMs() - t0,
    };
    postFn(
      {
        type: 'mesh',
        jobId,
        clear,
        tiles,
        coarseVerts,
        gouges: collectGouges(),
        stats,
      },
      transferables,
    );
  }

  function sweepPartial(upto, partialFrac) {
    if (partialFrac > 0 && partialFrac < 1 && upto < segments.length) {
      const seg = segments[upto];
      partialUndo = captureCellUndo(grid);
      const res = sweepSegment(grid, seg, getProfile(seg.tool), {
        endFrac: partialFrac,
        toolColorIdx: colorIdxForSeg(seg),
        detectRapidGouge: true,
        undo: partialUndo,
      });
      if (res.gouge) partialGouge = res.gouge;
    }
  }

  function runFullBuild(jobId, reqUpto, reqPartial) {
    const t0 = nowMs();
    sweptCount = 0;
    partialUndo = null;
    partialGouge = null;
    gougesByLine.clear();

    if (!bounds || !bounds.min || !bounds.max) {
      grid = null;
      postMesh(jobId, true, [], null, t0);
      return;
    }

    const dx = Number(bounds.max[0]) - Number(bounds.min[0]);
    const dy = Number(bounds.max[1]) - Number(bounds.min[1]);
    const dz = Number(bounds.max[2]) - Number(bounds.min[2]);
    if (!(dx > 1e-6 && dy > 1e-6 && dz > 1e-6)) {
      grid = null;
      postMesh(jobId, true, [], null, t0);
      return;
    }

    const maxRes = renderer === '2d'
      ? 140
      : (segments.length > 3500 ? 320 : (segments.length > 1500 ? 400 : 480));
    grid = createDexelGrid(bounds, { maxRes, tileSize: 16 });

    const upto = clampUpto(reqUpto, segments.length);
    const rawFrac = Number(reqPartial);
    const pFrac = Number.isFinite(rawFrac) ? rawFrac : 0;

    for (let i = 0; i < upto; i++) {
      const seg = segments[i];
      const res = sweepSegment(grid, seg, getProfile(seg.tool), {
        endFrac: 1.0,
        toolColorIdx: colorIdxForSeg(seg),
        detectRapidGouge: true,
      });
      if (res.gouge) recordGouge(gougesByLine, res.gouge);
    }
    sweptCount = upto;

    sweepPartial(upto, pFrac);

    const tiles = meshDirtyTiles(grid, { all: true });
    const coarseVerts = renderer === '2d' ? meshCoarse2D(grid) : null;
    postMesh(jobId, true, tiles, coarseVerts, t0);
  }

  function handleMessage(msg) {
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'clear') {
      clearState();
      return;
    }

    if (msg.type === 'build') {
      bounds = msg.bounds || null;
      segments = Array.isArray(msg.segments) ? msg.segments : [];
      toolTable = msg.toolTable || {};
      toolProfiles = msg.toolProfiles || {};
      renderer = msg.renderer === '2d' ? '2d' : 'webgl';
      profileCache.clear();
      runFullBuild(msg.jobId, msg.uptoSeg, msg.partialFrac);
      return;
    }

    if (msg.type === 'advance') {
      const t0 = nowMs();
      const upto = clampUpto(msg.uptoSeg, segments.length);
      const rawFrac = Number(msg.partialFrac);
      const pFrac = Number.isFinite(rawFrac) ? rawFrac : 0;

      if (partialUndo) {
        restoreCellUndo(grid, partialUndo);
        partialUndo = null;
        partialGouge = null;
      }

      if (grid == null || upto < sweptCount) {
        runFullBuild(msg.jobId, upto, pFrac);
        return;
      }

      for (let i = sweptCount; i < upto; i++) {
        const seg = segments[i];
        const res = sweepSegment(grid, seg, getProfile(seg.tool), {
          endFrac: 1.0,
          toolColorIdx: colorIdxForSeg(seg),
          detectRapidGouge: true,
        });
        if (res.gouge) recordGouge(gougesByLine, res.gouge);
      }
      sweptCount = upto;

      sweepPartial(upto, pFrac);

      const tiles = meshDirtyTiles(grid, { all: false });
      const coarseVerts = renderer === '2d' ? meshCoarse2D(grid) : null;
      postMesh(msg.jobId, false, tiles, coarseVerts, t0);
    }
  }

  return {
    handleMessage,
    getState() {
      return {
        grid,
        bounds,
        segments,
        toolTable,
        toolProfiles,
        renderer,
        sweptCount,
        partialUndo,
        gougesByLine,
      };
    },
  };
}

if (typeof self !== 'undefined' && typeof self.postMessage === 'function') {
  const worker = createStockWorker((msg, transfer) => self.postMessage(msg, transfer));
  self.onmessage = (e) => worker.handleMessage(e && e.data);
}
