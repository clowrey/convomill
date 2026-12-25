// Tiled multi-dexel material removal and meshing engine (pure ES module, no DOM/Worker globals).

export const SOLID_STRIDE = 9; // x, y, z, nx, ny, nz, r, g, b (world coordinates)
export const MAX_IV = 3;       // max solid [zLo, zHi] intervals per XY column
export const GOUGE_COLOR_TAG = 255;

export const DEFAULT_PALETTE = Object.freeze([
  '#4fc3f7', '#ffb74d', '#81c784', '#e57373',
  '#ba68c8', '#fff176', '#4db6ac', '#f06292',
  '#aed581', '#7986cb', '#ff8a65', '#90a4ae',
]);

const VALID_SHAPES = new Set(['flat', 'ball', 'bull', 'chamfer', 'drill', 'tslot', 'round']);
const UNCUT_TOP_RGB = [0.27, 0.32, 0.38];
const UNCUT_SIDE_RGB = [0.23, 0.27, 0.33];
const GOUGE_RGB = [0.95, 0.20, 0.20];
const ALUM_RGB = [0.74, 0.79, 0.85];
const FLAT_EPS = 5e-4;

// Reusable scratch buffers (safe in single-threaded JS / Web Worker).
const _outLo = new Float64Array(MAX_IV + 1);
const _outHi = new Float64Array(MAX_IV + 1);
const _outCol = new Uint8Array(MAX_IV + 1);
const _sampleTs = new Float64Array(5);

let _meshScratch = new Float32Array(32768 * SOLID_STRIDE);

function ensureScratchCapacity(neededFloats) {
  if (neededFloats <= _meshScratch.length) return;
  let cap = _meshScratch.length;
  while (cap < neededFloats) cap *= 2;
  const next = new Float32Array(cap);
  next.set(_meshScratch);
  _meshScratch = next;
}

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

function finiteOr(val, fallback) {
  if (val === undefined || val === null || val === '') return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

export function normalizeToolProfile(raw, fallbackDia = 0.25) {
  const src = typeof raw === 'number' ? { diameter: raw } : (raw && typeof raw === 'object' ? raw : {});
  const rawShape = typeof src.shape === 'string' ? src.shape.trim().toLowerCase() : 'flat';
  const shape = VALID_SHAPES.has(rawShape) ? rawShape : 'flat';

  const fbDia = Number.isFinite(Number(fallbackDia)) && Number(fallbackDia) > 0 ? Number(fallbackDia) : 0.25;
  const rawDia = Number(src.diameter);
  const diameter = Number.isFinite(rawDia) && rawDia > 0 ? rawDia : fbDia;
  const radius = diameter * 0.5;

  const defAngle = shape === 'drill' ? 118 : 90;
  const rawAngle = finiteOr(src.tipAngle ?? src.tip_angle, defAngle);
  const tipAngle = clamp(rawAngle, 10, 175);

  const rawTipDia = finiteOr(src.tipDia ?? src.tip_dia, 0);
  const tipDia = clamp(rawTipDia, 0, diameter * 0.92);

  const defCorner = shape === 'bull' ? radius * 0.25 : 0;
  const rawCorner = finiteOr(src.cornerRadius ?? src.corner_radius, defCorner);
  const cornerRadius = clamp(rawCorner, 0, radius);

  const defHeadH = diameter * 0.35;
  const rawHeadH = finiteOr(src.headHeight ?? src.head_height, defHeadH);
  const headHeight = rawHeadH > 0 ? rawHeadH : defHeadH;

  const defNeck = shape === 'tslot' ? diameter * 0.45 : 0;
  const rawNeck = finiteOr(src.neckDia ?? src.neck_dia, defNeck);
  const neckDia = clamp(rawNeck, 0, diameter * 0.95);

  return {
    shape,
    diameter,
    radius,
    tipAngle,
    tipDia,
    cornerRadius,
    headHeight,
    neckDia,
  };
}

export function createDexelGrid(bounds, { maxRes = 280, tileSize = 16 } = {}) {
  if (!bounds || !bounds.min || !bounds.max) {
    throw new Error('createDexelGrid: bounds with min and max required');
  }
  const x0 = Number(bounds.min[0]);
  const y0 = Number(bounds.min[1]);
  const z0 = Number(bounds.min[2]);
  const x1 = Number(bounds.max[0]);
  const y1 = Number(bounds.max[1]);
  const z1 = Number(bounds.max[2]);
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dz = z1 - z0;
  if (!(dx > 1e-6 && dy > 1e-6 && dz > 1e-6)) {
    throw new Error('createDexelGrid: bounds dimensions must be > 1e-6');
  }

  const hiRes = Math.max(24, Math.floor(Number(maxRes) || 280));
  const loRes = 24;
  const tSize = Math.max(1, Math.floor(Number(tileSize) || 16));

  let nx;
  let ny;
  if (dx >= dy) {
    nx = hiRes;
    ny = clamp(Math.round(hiRes * (dy / dx)), loRes, hiRes);
  } else {
    ny = hiRes;
    nx = clamp(Math.round(hiRes * (dx / dy)), loRes, hiRes);
  }

  const stepX = dx / nx;
  const stepY = dy / ny;
  const total = nx * ny;

  const counts = new Uint8Array(total);
  counts.fill(1);

  const intervals = new Float32Array(total * (MAX_IV * 2));
  for (let c = 0; c < total; c++) {
    const b = c * 6;
    intervals[b] = z0;
    intervals[b + 1] = z1;
  }

  const colors = new Uint8Array(total * MAX_IV);
  const cutInDist = new Float32Array(total);
  const rimInDist = new Float32Array(total);
  const outerDist = new Float32Array(total);
  outerDist.fill(Infinity);
  const outerCutZ = new Float32Array(total);
  outerCutZ.fill(Infinity);
  const outerColor = new Uint8Array(total);
  const slopedTop = new Uint8Array(total);
  const footZ = new Float32Array(total);
  footZ.fill(NaN);
  const tilesX = Math.ceil(nx / tSize);
  const tilesY = Math.ceil(ny / tSize);
  const dirtyTiles = new Uint8Array(tilesX * tilesY);
  dirtyTiles.fill(1);

  return {
    x0, y0, z0,
    x1, y1, z1,
    dx, dy, dz,
    nx, ny,
    stepX, stepY,
    tileSize: tSize,
    tilesX, tilesY,
    counts,
    intervals,
    colors,
    cutInDist,
    rimInDist,
    outerDist,
    outerCutZ,
    outerColor,
    slopedTop,
    footZ,
    dirtyTiles,
  };
}

function markCellAndNeighborsDirty(grid, ix, iy) {
  const { tileSize, tilesX, tilesY, dirtyTiles } = grid;
  const tx = (ix / tileSize) | 0;
  const ty = (iy / tileSize) | 0;
  const remX = ix - tx * tileSize;
  const remY = iy - ty * tileSize;

  dirtyTiles[ty * tilesX + tx] = 1;
  const touchL = remX <= 2 && tx > 0;
  const touchR = remX >= tileSize - 3 && tx + 1 < tilesX;
  const touchD = remY <= 2 && ty > 0;
  const touchU = remY >= tileSize - 3 && ty + 1 < tilesY;
  if (touchL) dirtyTiles[ty * tilesX + (tx - 1)] = 1;
  if (touchR) dirtyTiles[ty * tilesX + (tx + 1)] = 1;
  if (touchD) dirtyTiles[(ty - 1) * tilesX + tx] = 1;
  if (touchU) dirtyTiles[(ty + 1) * tilesX + tx] = 1;
  if (touchL && touchD) dirtyTiles[(ty - 1) * tilesX + (tx - 1)] = 1;
  if (touchR && touchD) dirtyTiles[(ty - 1) * tilesX + (tx + 1)] = 1;
  if (touchL && touchU) dirtyTiles[(ty + 1) * tilesX + (tx - 1)] = 1;
  if (touchR && touchU) dirtyTiles[(ty + 1) * tilesX + (tx + 1)] = 1;
}

function snapshotCell(grid, cellIdx) {
  const ivBase = cellIdx * 6;
  const cBase = cellIdx * 3;
  const { counts, intervals, colors, cutInDist, rimInDist, outerDist, outerCutZ, outerColor, slopedTop } = grid;
  return {
    cnt: counts[cellIdx],
    iv0: intervals[ivBase],
    iv1: intervals[ivBase + 1],
    iv2: intervals[ivBase + 2],
    iv3: intervals[ivBase + 3],
    iv4: intervals[ivBase + 4],
    iv5: intervals[ivBase + 5],
    c0: colors[cBase],
    c1: colors[cBase + 1],
    c2: colors[cBase + 2],
    inD: cutInDist ? cutInDist[cellIdx] : 0,
    rimD: rimInDist ? rimInDist[cellIdx] : 0,
    outD: outerDist ? outerDist[cellIdx] : Infinity,
    outZ: outerCutZ ? outerCutZ[cellIdx] : Infinity,
    outC: outerColor ? outerColor[cellIdx] : 0,
    slp: slopedTop ? slopedTop[cellIdx] : 0,
    foot: grid.footZ ? grid.footZ[cellIdx] : NaN,
  };
}

export function captureCellUndo(grid, cellIndices = null) {
  const map = new Map();
  if (grid && cellIndices) {
    const total = grid.nx * grid.ny;
    for (const c of cellIndices) {
      if (c >= 0 && c < total && !map.has(c)) {
        map.set(c, snapshotCell(grid, c));
      }
    }
  }
  return { map };
}

export function restoreCellUndo(grid, undo) {
  if (!grid || !undo || !undo.map || undo.map.size === 0) return;
  const { nx, counts, intervals, colors, cutInDist, rimInDist, outerDist, outerCutZ, outerColor, slopedTop } = grid;
  for (const [cellIdx, snap] of undo.map) {
    counts[cellIdx] = snap.cnt;
    const ivBase = cellIdx * 6;
    intervals[ivBase] = snap.iv0;
    intervals[ivBase + 1] = snap.iv1;
    intervals[ivBase + 2] = snap.iv2;
    intervals[ivBase + 3] = snap.iv3;
    intervals[ivBase + 4] = snap.iv4;
    intervals[ivBase + 5] = snap.iv5;
    const cBase = cellIdx * 3;
    colors[cBase] = snap.c0;
    colors[cBase + 1] = snap.c1;
    colors[cBase + 2] = snap.c2;
    if (cutInDist) cutInDist[cellIdx] = snap.inD;
    if (rimInDist) rimInDist[cellIdx] = snap.rimD;
    if (outerDist) outerDist[cellIdx] = snap.outD;
    if (outerCutZ) outerCutZ[cellIdx] = snap.outZ;
    if (outerColor) outerColor[cellIdx] = snap.outC;
    if (slopedTop) slopedTop[cellIdx] = snap.slp;
    if (grid.footZ) grid.footZ[cellIdx] = snap.foot;

    const ix = cellIdx % nx;
    const iy = (cellIdx / nx) | 0;
    markCellAndNeighborsDirty(grid, ix, iy);
  }
}

function evalProfileDz(shape, r, R, cr, rTip, tanHalf) {
  if (shape === 'flat') return 0;
  if (shape === 'ball') {
    const d = R * R - r * r;
    return R - (d > 0 ? Math.sqrt(d) : 0);
  }
  if (shape === 'bull') {
    const flatR = R - cr;
    if (r <= flatR) return 0;
    const dr = r - flatR;
    const d = cr * cr - dr * dr;
    return cr - (d > 0 ? Math.sqrt(d) : 0);
  }
  if (shape === 'chamfer' || shape === 'drill') {
    return r <= rTip ? 0 : (r - rTip) / tanHalf;
  }
  // a corner rounding cutter: hollow, from its small end (rTip) up to its shoulder
  if (shape === 'round') { const d = cr - (r - rTip); return r <= rTip ? 0 : d <= 0 ? cr : Math.sqrt(cr * cr - d * d); }
  return 0;
}

// the cutter's radius at height h above its tip: where a cut by this tool meets a surface h above
// the tip (a ball, bull nose or V cuts a smaller circle there than its full radius)
export function profileRadiusAt(shape, h, R, cr, rTip, tanHalf) {
  if (shape === 'flat' || shape === 'tslot') return R;
  if (!(h > 0)) return shape === 'chamfer' || shape === 'drill' || shape === 'round' ? Math.min(rTip, R) : (shape === 'bull' ? R - cr : 0);
  if (shape === 'ball') {
    if (h >= R) return R;
    const d = R * R - (R - h) * (R - h);
    return d > 0 ? Math.sqrt(d) : 0;
  }
  if (shape === 'bull') {
    if (h >= cr) return R;
    const d = cr * cr - (cr - h) * (cr - h);
    return R - cr + (d > 0 ? Math.sqrt(d) : 0);
  }
  if (shape === 'round') return h >= cr ? R : rTip + cr - Math.sqrt(Math.max(0, cr * cr - Math.max(0, h) ** 2));
  if (shape === 'chamfer' || shape === 'drill') {
    const r = rTip + h * tanHalf;
    return r < R ? r : R;
  }
  return R;
}

function subtractInterval(grid, cellIdx, ix, iy, cutLo, cutHi, colorTag, isRapid, detectRapidGouge, undo) {
  if (cutHi <= cutLo + 1e-7) return 0;
  const cnt = grid.counts[cellIdx];
  if (cnt === 0) return 0;

  const ivBase = cellIdx * 6;
  const cBase = cellIdx * 3;
  const intervals = grid.intervals;
  const colors = grid.colors;

  let outCnt = 0;
  let changed = false;
  let maxGouge = 0;

  for (let k = 0; k < cnt; k++) {
    const lo = intervals[ivBase + k * 2];
    const hi = intervals[ivBase + k * 2 + 1];
    const origColor = colors[cBase + k];

    if (cutHi <= lo + 1e-6 || cutLo >= hi - 1e-6) {
      _outLo[outCnt] = lo;
      _outHi[outCnt] = hi;
      _outCol[outCnt] = origColor;
      outCnt++;
      continue;
    }

    const ovLo = cutLo > lo ? cutLo : lo;
    const ovHi = cutHi < hi ? cutHi : hi;
    const removedDepth = ovHi > ovLo ? ovHi - ovLo : 0;
    const isGouge = isRapid && detectRapidGouge && removedDepth > 1.5e-3;
    if (isGouge && removedDepth > maxGouge) {
      maxGouge = removedDepth;
    }

    const applyColor = isGouge
      ? GOUGE_COLOR_TAG
      : (isRapid && detectRapidGouge ? origColor : colorTag);

    const keepBot = cutLo > lo + 1e-6;
    const keepTop = cutHi < hi - 1e-6;

    if (keepBot && keepTop) {
      if (cutLo > lo + 1e-5 && cutHi < hi - 1e-5) {
        // Split into lower floor interval + preserved upper overhanging lip.
        _outLo[outCnt] = lo;
        _outHi[outCnt] = cutLo;
        _outCol[outCnt] = applyColor;
        outCnt++;
        _outLo[outCnt] = cutHi;
        _outHi[outCnt] = hi;
        _outCol[outCnt] = isGouge ? GOUGE_COLOR_TAG : origColor;
        outCnt++;
        changed = true;
      } else if (cutLo - lo <= 1e-5) {
        _outLo[outCnt] = cutHi;
        _outHi[outCnt] = hi;
        _outCol[outCnt] = isGouge ? GOUGE_COLOR_TAG : origColor;
        outCnt++;
        changed = true;
      } else {
        _outLo[outCnt] = lo;
        _outHi[outCnt] = cutLo;
        _outCol[outCnt] = applyColor;
        outCnt++;
        changed = true;
      }
    } else if (keepBot) {
      _outLo[outCnt] = lo;
      _outHi[outCnt] = cutLo;
      _outCol[outCnt] = applyColor;
      outCnt++;
      changed = true;
    } else if (keepTop) {
      _outLo[outCnt] = cutHi;
      _outHi[outCnt] = hi;
      _outCol[outCnt] = isGouge ? GOUGE_COLOR_TAG : origColor;
      outCnt++;
      changed = true;
    } else {
      // Completely removed.
      changed = true;
    }
  }

  if (!changed) return 0;

  // Enforce MAX_IV by dropping the thinnest sliver if a split pushed past MAX_IV.
  while (outCnt > MAX_IV) {
    let minIdx = 0;
    let minThick = _outHi[0] - _outLo[0];
    for (let i = 1; i < outCnt; i++) {
      const th = _outHi[i] - _outLo[i];
      if (th < minThick) {
        minThick = th;
        minIdx = i;
      }
    }
    for (let i = minIdx; i + 1 < outCnt; i++) {
      _outLo[i] = _outLo[i + 1];
      _outHi[i] = _outHi[i + 1];
      _outCol[i] = _outCol[i + 1];
    }
    outCnt--;
  }

  if (undo) {
    if (!undo.map) undo.map = new Map();
    if (!undo.map.has(cellIdx)) {
      undo.map.set(cellIdx, snapshotCell(grid, cellIdx));
    }
  }

  grid.counts[cellIdx] = outCnt;
  for (let i = 0; i < MAX_IV; i++) {
    if (i < outCnt) {
      intervals[ivBase + i * 2] = _outLo[i];
      intervals[ivBase + i * 2 + 1] = _outHi[i];
      colors[cBase + i] = _outCol[i];
    } else {
      intervals[ivBase + i * 2] = 0;
      intervals[ivBase + i * 2 + 1] = 0;
      colors[cBase + i] = 0;
    }
  }
  markCellAndNeighborsDirty(grid, ix, iy);
  return maxGouge > 0 ? maxGouge : -1; // -1 signals modified without gouge; >0 signals gouge depth
}

export function sweepSegment(grid, seg, rawProfile, opts = {}) {
  if (!grid || !seg || seg.type === 'probe') {
    return { modified: false, gouge: null };
  }

  const endFrac = opts.endFrac == null ? 1.0 : Number(opts.endFrac);
  if (!(endFrac > 0)) return { modified: false, gouge: null };
  const frac = endFrac >= 1 ? 1.0 : endFrac;

  const toolColorIdx = opts.toolColorIdx == null ? 1 : (opts.toolColorIdx & 0xff);
  const detectRapidGouge = opts.detectRapidGouge !== false;
  const undo = opts.undo || null;
  const isRapid = seg.type === 'rapid';

  const pts = seg.points && seg.points.length >= 2
    ? seg.points
    : (seg.start && seg.end ? [seg.start, seg.end] : null);
  if (!pts || pts.length < 2) return { modified: false, gouge: null };

  const profile = normalizeToolProfile(rawProfile);
  const shape = profile.shape;
  const R = profile.radius;
  const cr = profile.cornerRadius;
  const rTip = profile.tipDia * 0.5;
  const tanHalf = Math.tan((profile.tipAngle * 0.5 * Math.PI) / 180);
  const headH = profile.headHeight;
  const rNeck = profile.neckDia * 0.5;
  const isTslot = shape === 'tslot';

  let subCount = pts.length - 1;
  let lastSubIdx = subCount - 1;
  let lastSubFrac = 1.0;

  if (frac < 1.0) {
    let totalLen = 0;
    for (let i = 0; i < subCount; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      totalLen += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    }
    if (totalLen <= 0) {
      subCount = 1;
      lastSubIdx = 0;
      lastSubFrac = 1.0;
    } else {
      const targetLen = totalLen * frac;
      let acc = 0;
      for (let i = 0; i < subCount; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
        if (acc + l >= targetLen || i === subCount - 1) {
          lastSubIdx = i;
          lastSubFrac = l > 0 ? clamp((targetLen - acc) / l, 0, 1) : 1.0;
          break;
        }
        acc += l;
      }
      subCount = lastSubIdx + 1;
    }
  }

  const { x0: gx0, y0: gy0, x1: gx1, y1: gy1, z1: gz1, nx, ny, stepX, stepY } = grid;
  const cutHiTop = gz1 + 1.0;
  let modified = false;
  let bestGouge = null;

  for (let si = 0; si < subCount; si++) {
    const pA = pts[si];
    const pB = pts[si + 1];
    const ax = Number(pA[0]);
    const ay = Number(pA[1]);
    const az = Number(pA[2]);
    let bx = Number(pB[0]);
    let by = Number(pB[1]);
    let bz = Number(pB[2]);

    if (si === lastSubIdx && lastSubFrac < 1.0) {
      bx = ax + (bx - ax) * lastSubFrac;
      by = ay + (by - ay) * lastSubFrac;
      bz = az + (bz - az) * lastSubFrac;
    }

    const zMin = az < bz ? az : bz;
    if (zMin >= gz1 - 1e-6) continue;

    const halo = 1.85 * (stepX > stepY ? stepX : stepY);
    const rHalo = R + halo;
    const minX = (ax < bx ? ax : bx) - rHalo;
    const maxX = (ax > bx ? ax : bx) + rHalo;
    const minY = (ay < by ? ay : by) - rHalo;
    const maxY = (ay > by ? ay : by) + rHalo;
    if (maxX < gx0 - stepX || minX > gx1 + stepX || maxY < gy0 - stepY || minY > gy1 + stepY) {
      continue;
    }

    const ix0 = Math.max(0, Math.floor((minX - gx0) / stepX - 0.5));
    const ix1 = Math.min(nx - 1, Math.ceil((maxX - gx0) / stepX - 0.5));
    const iy0 = Math.max(0, Math.floor((minY - gy0) / stepY - 0.5));
    const iy1 = Math.min(ny - 1, Math.ceil((maxY - gy0) / stepY - 0.5));
    if (ix0 > ix1 || iy0 > iy1) continue;

    const sdx = bx - ax;
    const sdy = by - ay;
    const sdz = bz - az;
    const lenXY2 = sdx * sdx + sdy * sdy;
    const lenXY = Math.sqrt(lenXY2);
    const flatOrVert = az === bz || lenXY < 1e-6;
    const isSlopedSeg = !flatOrVert && lenXY >= 1e-6;
    const zSingle = lenXY < 1e-6 ? zMin : az;
    const rimDz = isTslot ? 0 : evalProfileDz(shape, R, R, cr, rTip, tanHalf);
    const { cutInDist, rimInDist, outerDist, outerCutZ, outerColor, slopedTop, counts, intervals } = grid;

    for (let iy = iy0; iy <= iy1; iy++) {
      const cy = gy0 + (iy + 0.5) * stepY;
      const wy = cy - ay;
      const rowBase = iy * nx;

      for (let ix = ix0; ix <= ix1; ix++) {
        const cx = gx0 + (ix + 0.5) * stepX;
        const wx = cx - ax;

        let tLine = 0;
        let tProj = 0;
        let rMin = 0;
        let dLine2 = 0;

        if (lenXY < 1e-6) {
          rMin = Math.hypot(wx, wy);
          dLine2 = rMin * rMin;
        } else {
          tLine = (wx * sdx + wy * sdy) / lenXY2;
          tProj = tLine < 0 ? 0 : (tLine > 1 ? 1 : tLine);
          const px = wx - tProj * sdx;
          const py = wy - tProj * sdy;
          rMin = Math.hypot(px, py);
          const cross2 = (wx * sdy - wy * sdx) / lenXY;
          dLine2 = cross2 * cross2;
        }

        if (rMin > rHalo) continue;

        const cellIdx = rowBase + ix;

        if (rMin > R + 1e-7) {
          // Outer halo cell just outside the cutter radius: record exact positive distance
          // to the analytical curved wall for sub-cell cliff projection without widening
          // an existing tighter wall distance when deeper pecks approach.
          if (outerDist && !isTslot) {
            const curCnt = counts[cellIdx];
            if (curCnt > 0) {
              const curTop = intervals[cellIdx * 6 + (curCnt - 1) * 2 + 1];
              const zRim = (flatOrVert ? zSingle : az + sdz * tProj) + rimDz;
              if (curTop > zRim + FLAT_EPS) {
                const dOut = rMin - R;
                const prevOut = outerDist[cellIdx];
                const prevZ = outerCutZ[cellIdx];
                const tighterDist = !Number.isFinite(prevOut) || dOut < prevOut;
                const deeperZ = !Number.isFinite(prevZ) || zRim < prevZ - 1e-4;
                if (tighterDist || deeperZ) {
                  if (undo) {
                    if (!undo.map) undo.map = new Map();
                    if (!undo.map.has(cellIdx)) undo.map.set(cellIdx, snapshotCell(grid, cellIdx));
                  }
                  if (tighterDist) {
                    outerDist[cellIdx] = dOut;
                    if (outerColor && !(isRapid && detectRapidGouge)) {
                      outerColor[cellIdx] = toolColorIdx;
                    }
                    markCellAndNeighborsDirty(grid, ix, iy);
                  }
                  outerCutZ[cellIdx] = Number.isFinite(prevZ) ? Math.min(prevZ, zRim) : zRim;
                }
              }
            }
          }
          continue;
        }

        const prevCnt = counts[cellIdx];
        const prevTop = prevCnt > 0 ? intervals[cellIdx * 6 + (prevCnt - 1) * 2 + 1] : -Infinity;

        if (isTslot) {
          let headLo;
          let headHi;
          let neckActive = false;
          let neckZ = 0;

          if (flatOrVert) {
            headLo = zMin;
            headHi = (az > bz ? az : bz) + headH;
            if (rNeck > 0 && rMin <= rNeck + 1e-7) {
              neckActive = true;
              neckZ = zMin + headH;
            }
          } else {
            const hc2 = R * R - dLine2;
            const halfChord = hc2 > 0 ? Math.sqrt(hc2) / lenXY : 0;
            let tLo = tLine - halfChord;
            let tHi = tLine + halfChord;
            if (tLo < 0) tLo = 0;
            if (tHi > 1) tHi = 1;
            if (tLo > tHi) {
              tLo = tProj;
              tHi = tProj;
            }
            const zA = az + sdz * tLo;
            const zB = az + sdz * tHi;
            headLo = zA < zB ? zA : zB;
            headHi = (zA > zB ? zA : zB) + headH;

            if (rNeck > 0 && rMin <= rNeck + 1e-7) {
              const nhc2 = rNeck * rNeck - dLine2;
              const halfNeck = nhc2 > 0 ? Math.sqrt(nhc2) / lenXY : 0;
              let tnLo = tLine - halfNeck;
              let tnHi = tLine + halfNeck;
              if (tnLo < 0) tnLo = 0;
              if (tnHi > 1) tnHi = 1;
              if (tnLo > tnHi) {
                tnLo = tProj;
                tnHi = tProj;
              }
              const znA = az + sdz * tnLo;
              const znB = az + sdz * tnHi;
              neckActive = true;
              neckZ = (znA < znB ? znA : znB) + headH;
            }
          }

          const resHead = subtractInterval(grid, cellIdx, ix, iy, headLo, headHi, toolColorIdx, isRapid, detectRapidGouge, undo);
          if (resHead !== 0) {
            modified = true;
            if (resHead > 0 && (!bestGouge || resHead > bestGouge.depth)) {
              bestGouge = { line: seg.line ?? 0, depth: resHead, pos: [cx, cy, headLo] };
            }
          }

          if (neckActive) {
            const resNeck = subtractInterval(grid, cellIdx, ix, iy, neckZ, cutHiTop, toolColorIdx, isRapid, detectRapidGouge, undo);
            if (resNeck !== 0) {
              modified = true;
              if (resNeck > 0 && (!bestGouge || resNeck > bestGouge.depth)) {
                bestGouge = { line: seg.line ?? 0, depth: resNeck, pos: [cx, cy, neckZ] };
              }
            }
          }
          continue;
        }

        let zCut;
        let profDz = 0;
        if (flatOrVert) {
          const rEval = rMin > R ? R : rMin;
          profDz = evalProfileDz(shape, rEval, R, cr, rTip, tanHalf);
          zCut = zSingle + profDz;
        } else {
          const hc2 = R * R - dLine2;
          const halfChord = hc2 > 0 ? Math.sqrt(hc2) / lenXY : 0;
          let tLo = tLine - halfChord;
          let tHi = tLine + halfChord;
          if (tLo < 0) tLo = 0;
          if (tHi > 1) tHi = 1;

          if (tLo > tHi) {
            const rEval = rMin > R ? R : rMin;
            profDz = evalProfileDz(shape, rEval, R, cr, rTip, tanHalf);
            zCut = az + sdz * tProj + profDz;
          } else {
            let nSamp = 3;
            _sampleTs[0] = tLo;
            _sampleTs[1] = tProj;
            _sampleTs[2] = tHi;
            if (tHi - tLo > 0.05) {
              _sampleTs[3] = tProj - tLo > 0.015 ? (tLo + tProj) * 0.5 : tLo + (tHi - tLo) * 0.333333333333;
              _sampleTs[4] = tHi - tProj > 0.015 ? (tProj + tHi) * 0.5 : tLo + (tHi - tLo) * 0.666666666667;
              nSamp = 5;
            }
            zCut = Infinity;
            for (let s = 0; s < nSamp; s++) {
              const t = _sampleTs[s];
              const dxT = wx - t * sdx;
              const dyT = wy - t * sdy;
              let rT = Math.hypot(dxT, dyT);
              if (rT > R) rT = R;
              const pDz = evalProfileDz(shape, rT, R, cr, rTip, tanHalf);
              const zVal = az + sdz * t + pDz;
              if (zVal < zCut) {
                zCut = zVal;
                profDz = pDz;
              }
            }
          }
        }

        const cellIsSloped = isSlopedSeg || (shape !== 'flat' && shape !== 'tslot' && profDz > 1e-5);
        const res = subtractInterval(grid, cellIdx, ix, iy, zCut, cutHiTop, toolColorIdx, isRapid, detectRapidGouge, undo);
        // signed distances to where this cut's edge really is: for a shaped tool, the circle where
        // its profile meets the surface it cut from (or the stock top), not its full radius
        const zTipLoc = zCut - profDz;
        const shaped = shape !== 'flat';
        const dIn = shaped && Number.isFinite(prevTop)
          ? rMin - profileRadiusAt(shape, prevTop - zTipLoc, R, cr, rTip, tanHalf)
          : rMin - R;
        const dInRim = shaped ? rMin - profileRadiusAt(shape, gz1 - zTipLoc, R, cr, rTip, tanHalf) : dIn;
        if (res !== 0) {
          modified = true;
          const newCnt = counts[cellIdx];
          const newTop = newCnt > 0 ? intervals[cellIdx * 6 + (newCnt - 1) * 2 + 1] : -Infinity;
          const lowered = newCnt === 0 || newTop < prevTop - 1e-4;
          if (slopedTop) {
            if (lowered) slopedTop[cellIdx] = cellIsSloped ? 1 : 0;
            else if (cellIsSloped) slopedTop[cellIdx] = 1;
          }
          if (lowered) {
            // Clear stale outer-halo data that is no longer deeper than the newly lowered floor.
            if (outerDist && outerCutZ && (newCnt === 0 || outerCutZ[cellIdx] >= newTop - FLAT_EPS)) {
              outerDist[cellIdx] = Infinity;
              outerCutZ[cellIdx] = Infinity;
            }
            if (cutInDist) cutInDist[cellIdx] = dIn;
            // where this cut's surface meets a wall beside it: a shaped tool's side comes up to
            // its full radius at tip + rimDz (a ball's centre), no higher than the surface it cut
            if (grid.footZ) grid.footZ[cellIdx] = shaped ? Math.min(prevTop, zTipLoc + rimDz) : NaN;
          } else if (cutInDist && dIn < cutInDist[cellIdx]) {
            cutInDist[cellIdx] = dIn;
          }
          if (res > 0 && (!bestGouge || res > bestGouge.depth)) {
            bestGouge = { line: seg.line ?? 0, depth: res, pos: [cx, cy, zCut] };
          }
        } else if (cutInDist && !(isRapid && detectRapidGouge)) {
          // Refine inside signed distance when subsequent chords or finish passes sweep
          // across cells already at this cut depth (prevents leading-edge cap freeze).
          const curCnt = counts[cellIdx];
          const curTop = curCnt > 0 ? intervals[cellIdx * 6 + (curCnt - 1) * 2 + 1] : -Infinity;
          if ((curCnt === 0 || Math.abs(curTop - zCut) <= 1e-4) && dIn < cutInDist[cellIdx]) {
            if (undo) {
              if (!undo.map) undo.map = new Map();
              if (!undo.map.has(cellIdx)) undo.map.set(cellIdx, snapshotCell(grid, cellIdx));
            }
            cutInDist[cellIdx] = dIn;
            markCellAndNeighborsDirty(grid, ix, iy);
          }
          // a shaped tool passing inside its radius but above this cell's top (the cut's edge is
          // nearer the tool axis): record the positive distance to that edge, as the halo does
          if (shaped && outerDist && curCnt > 0 && zCut > curTop + FLAT_EPS) {
            const rE = profileRadiusAt(shape, curTop - zTipLoc, R, cr, rTip, tanHalf);
            const dOut = rMin - rE;
            if (rE > 0 && dOut > 0) {
              const prevOut = outerDist[cellIdx];
              const prevZ = outerCutZ[cellIdx];
              const tighterDist = !Number.isFinite(prevOut) || dOut < prevOut;
              const deeperZ = !Number.isFinite(prevZ) || zTipLoc < prevZ - 1e-4;
              if (tighterDist || deeperZ) {
                if (undo) {
                  if (!undo.map) undo.map = new Map();
                  if (!undo.map.has(cellIdx)) undo.map.set(cellIdx, snapshotCell(grid, cellIdx));
                }
                if (tighterDist) {
                  outerDist[cellIdx] = dOut;
                  if (outerColor) outerColor[cellIdx] = toolColorIdx;
                  markCellAndNeighborsDirty(grid, ix, iy);
                }
                outerCutZ[cellIdx] = Number.isFinite(prevZ) ? Math.min(prevZ, zTipLoc) : zTipLoc;
              }
            }
          }
        }
        if (rimInDist && !(isRapid && detectRapidGouge)) {
          const curCnt = counts[cellIdx];
          if ((curCnt === 0 || zCut < gz1 - FLAT_EPS) && dInRim < rimInDist[cellIdx]) {
            if (undo) {
              if (!undo.map) undo.map = new Map();
              if (!undo.map.has(cellIdx)) undo.map.set(cellIdx, snapshotCell(grid, cellIdx));
            }
            rimInDist[cellIdx] = dInRim;
            markCellAndNeighborsDirty(grid, ix, iy);
          }
        }
      }
    }
  }

  return { modified, gouge: bestGouge };
}

function parsePaletteRgb(palette) {
  const src = Array.isArray(palette) && palette.length > 0 ? palette : DEFAULT_PALETTE;
  const arr = new Float32Array(src.length * 3);
  for (let i = 0; i < src.length; i++) {
    const h = typeof src[i] === 'string' ? src[i].trim().replace(/^#/, '') : '';
    let r = ALUM_RGB[0];
    let g = ALUM_RGB[1];
    let b = ALUM_RGB[2];
    if (h.length === 3) {
      const rr = parseInt(h[0] + h[0], 16);
      const gg = parseInt(h[1] + h[1], 16);
      const bb = parseInt(h[2] + h[2], 16);
      if (Number.isFinite(rr) && Number.isFinite(gg) && Number.isFinite(bb)) {
        r = rr / 255; g = gg / 255; b = bb / 255;
      }
    } else if (h.length >= 6) {
      const n = parseInt(h.slice(0, 6), 16);
      if (Number.isFinite(n)) {
        r = ((n >> 16) & 255) / 255;
        g = ((n >> 8) & 255) / 255;
        b = (n & 255) / 255;
      }
    }
    arr[i * 3] = r;
    arr[i * 3 + 1] = g;
    arr[i * 3 + 2] = b;
  }
  return arr;
}

function resolveColorRgb(ctag, palArr, palCount, isOuterUncutSide) {
  if (ctag === 0) {
    return isOuterUncutSide ? UNCUT_SIDE_RGB : UNCUT_TOP_RGB;
  }
  if (ctag === GOUGE_COLOR_TAG) {
    return GOUGE_RGB;
  }
  const idx = ((ctag - 1) % palCount) * 3;
  return [
    ALUM_RGB[0] * 0.8 + palArr[idx] * 0.2,
    ALUM_RGB[1] * 0.8 + palArr[idx + 1] * 0.2,
    ALUM_RGB[2] * 0.8 + palArr[idx + 2] * 0.2,
  ];
}

function pushVert(pos, x, y, z, nxv, nyv, nzv, r, g, b) {
  ensureScratchCapacity(pos + SOLID_STRIDE);
  _meshScratch[pos] = x;
  _meshScratch[pos + 1] = y;
  _meshScratch[pos + 2] = z;
  _meshScratch[pos + 3] = nxv;
  _meshScratch[pos + 4] = nyv;
  _meshScratch[pos + 5] = nzv;
  _meshScratch[pos + 6] = r;
  _meshScratch[pos + 7] = g;
  _meshScratch[pos + 8] = b;
  return pos + SOLID_STRIDE;
}

// Per-tile corner cache scratch arrays (resized on demand for any tileSize).
let _tileCacheStride = 0;
let _cX = new Float64Array(0);
let _cY = new Float64Array(0);
let _cRawX = new Float64Array(0);
let _cRawY = new Float64Array(0);
let _cBx = new Float64Array(0);
let _cBy = new Float64Array(0);
let _cDAvg = new Float32Array(0);
let _cGxRaw = new Float32Array(0);
let _cGyRaw = new Float32Array(0);
let _cGx = new Float32Array(0);
let _cGy = new Float32Array(0);
let _cCliff = new Uint8Array(0);
let _cWnx = new Float32Array(0);
let _cWny = new Float32Array(0);
let _cHasWn = new Uint8Array(0);

function ensureTileCache(stride) {
  if (stride <= _tileCacheStride) return;
  const n = stride * stride;
  _tileCacheStride = stride;
  _cX = new Float64Array(n);
  _cY = new Float64Array(n);
  _cRawX = new Float64Array(n);
  _cRawY = new Float64Array(n);
  _cBx = new Float64Array(n);
  _cBy = new Float64Array(n);
  _cDAvg = new Float32Array(n);
  _cGxRaw = new Float32Array(n);
  _cGyRaw = new Float32Array(n);
  _cGx = new Float32Array(n);
  _cGy = new Float32Array(n);
  _cCliff = new Uint8Array(n);
  _cWnx = new Float32Array(n);
  _cWny = new Float32Array(n);
  _cHasWn = new Uint8Array(n);
}

const _czArr = new Float64Array(4);
const _ctArr = new Uint8Array(4);
const _ccArr = new Int32Array(4);
const _cornerTmp = { x: 0, y: 0, bx: 0, by: 0, dAvg: 0, gxRaw: 0, gyRaw: 0, gx: 0, gy: 0, isCliff: false };

function areTopsConnected(grid, cA, hiA, cB, hiB, slopeMax) {
  const dz = Math.abs(hiA - hiB);
  if (dz <= FLAT_EPS) return true;
  if (dz > slopeMax) return false;
  const slp = grid.slopedTop;
  if (!(slp && (slp[cA] || slp[cB]))) return false;
  // the uncut stock top meets a cut as an edge (a crisp wall placed by the sub-cell distances),
  // however shallow the cut beside it: joining some cells of a rim as a slope and others as a
  // wall drew a ball or V cut's rim as teeth
  const zTop = grid.z1 - FLAT_EPS;
  const aStock = hiA >= zTop && !slp[cA];
  const bStock = hiB >= zTop && !slp[cB];
  return aStock === bStock;
}

function evalCornerCliff(grid, vx, vy, slopeMax, out) {
  const { x0, y0, z0, z1, nx, ny, stepX, stepY, counts, intervals, cutInDist, rimInDist, outerDist, outerCutZ } = grid;
  const bx = x0 + vx * stepX;
  const by = y0 + vy * stepY;
  out.x = bx;
  out.y = by;
  out.bx = bx;
  out.by = by;
  out.dAvg = 0;
  out.gxRaw = 0;
  out.gyRaw = 0;
  out.gx = 0;
  out.gy = 0;
  out.isCliff = false;

  if (vx <= 0 || vx >= nx || vy <= 0 || vy >= ny) {
    return;
  }

  const c00 = (vy - 1) * nx + (vx - 1);
  const c10 = c00 + 1;
  const c01 = vy * nx + (vx - 1);
  const c11 = c01 + 1;

  const emptyZ = z0 - 1.0;
  const cnt00 = counts[c00];
  const cnt10 = counts[c10];
  const cnt01 = counts[c01];
  const cnt11 = counts[c11];

  if (cnt00 === 0 && cnt10 === 0 && cnt01 === 0 && cnt11 === 0) {
    return;
  }

  const z00 = cnt00 > 0 ? intervals[c00 * 6 + (cnt00 - 1) * 2 + 1] : emptyZ;
  const z10 = cnt10 > 0 ? intervals[c10 * 6 + (cnt10 - 1) * 2 + 1] : emptyZ;
  const z01 = cnt01 > 0 ? intervals[c01 * 6 + (cnt01 - 1) * 2 + 1] : emptyZ;
  const z11 = cnt11 > 0 ? intervals[c11 * 6 + (cnt11 - 1) * 2 + 1] : emptyZ;

  let zMax = z00;
  let cMax = c00;
  if (z10 > zMax) { zMax = z10; cMax = c10; }
  if (z01 > zMax) { zMax = z01; cMax = c01; }
  if (z11 > zMax) { zMax = z11; cMax = c11; }

  const high00 = cnt00 > 0 && areTopsConnected(grid, c00, z00, cMax, zMax, slopeMax);
  const high10 = cnt10 > 0 && areTopsConnected(grid, c10, z10, cMax, zMax, slopeMax);
  const high01 = cnt01 > 0 && areTopsConnected(grid, c01, z01, cMax, zMax, slopeMax);
  const high11 = cnt11 > 0 && areTopsConnected(grid, c11, z11, cMax, zMax, slopeMax);

  if (high00 && high10 && high01 && high11) {
    return;
  }

  const isTopRim = zMax >= z1 - 1e-3;
  const anyEmpty = cnt00 === 0 || cnt10 === 0 || cnt01 === 0 || cnt11 === 0;
  const minStep = stepX < stepY ? stepX : stepY;
  const maxStep = stepX > stepY ? stepX : stepY;
  const maxD = 1.8 * maxStep;

  const distOf = (cIdx, isHigh) => {
    if (!isHigh) {
      const rawIn = isTopRim && rimInDist ? rimInDist[cIdx] : (cutInDist ? cutInDist[cIdx] : 0);
      return rawIn < -1e-6 ? clamp(rawIn, -maxD, -1e-5) : -0.45 * minStep;
    }
    const rawOut = outerDist ? outerDist[cIdx] : Infinity;
    const rawZ = outerCutZ ? outerCutZ[cIdx] : Infinity;
    const match = Number.isFinite(rawOut) && (isTopRim || anyEmpty || rawZ < zMax - FLAT_EPS);
    return match ? clamp(rawOut, 1e-5, maxD) : 0.45 * minStep;
  };

  const d00 = distOf(c00, high00);
  const d10 = distOf(c10, high10);
  const d01 = distOf(c01, high01);
  const d11 = distOf(c11, high11);

  const dAvg = 0.25 * (d00 + d10 + d01 + d11);
  const gx = ((d10 + d11) - (d00 + d01)) / (2 * stepX);
  const gy = ((d01 + d11) - (d00 + d10)) / (2 * stepY);
  const g2 = gx * gx + gy * gy;

  out.isCliff = true;
  out.dAvg = dAvg;
  out.gxRaw = gx;
  out.gyRaw = gy;
  if (g2 > 1e-8) {
    let dx = (-dAvg * gx) / g2;
    let dy = (-dAvg * gy) / g2;
    const normShift = Math.hypot(dx / stepX, dy / stepY);
    if (normShift > 0.78) {
      const s = 0.78 / normShift;
      dx *= s;
      dy *= s;
    }
    const invG = 1 / Math.sqrt(g2);
    out.x = bx + dx;
    out.y = by + dy;
    out.gx = gx * invG;
    out.gy = gy * invG;
  }
}

function buildTileCornerCache(grid, ixStart, iyStart, ixEnd, iyEnd, slopeMax) {
  const padW = (ixEnd - ixStart) + 3; // covers [ixStart-1 .. ixEnd+1]
  const padH = (iyEnd - iyStart) + 3;
  const stride = padW > padH ? padW : padH;
  ensureTileCache(stride);

  const { nx, ny, stepX, stepY } = grid;
  const vxBase = ixStart - 1;
  const vyBase = iyStart - 1;

  for (let ly = 0; ly < padH; ly++) {
    const vy = vyBase + ly;
    const rowOff = ly * stride;
    for (let lx = 0; lx < padW; lx++) {
      const vx = vxBase + lx;
      const idx = rowOff + lx;
      if (vx < 0 || vx > nx || vy < 0 || vy > ny) {
        _cCliff[idx] = 0;
        _cGx[idx] = 0;
        _cGy[idx] = 0;
        _cGxRaw[idx] = 0;
        _cGyRaw[idx] = 0;
        _cDAvg[idx] = 0;
        _cHasWn[idx] = 0;
        continue;
      }
      evalCornerCliff(grid, vx, vy, slopeMax, _cornerTmp);
      _cRawX[idx] = _cornerTmp.x;
      _cRawY[idx] = _cornerTmp.y;
      _cX[idx] = _cornerTmp.x;
      _cY[idx] = _cornerTmp.y;
      _cBx[idx] = _cornerTmp.bx;
      _cBy[idx] = _cornerTmp.by;
      _cDAvg[idx] = _cornerTmp.dAvg;
      _cGxRaw[idx] = _cornerTmp.gxRaw;
      _cGyRaw[idx] = _cornerTmp.gyRaw;
      _cGx[idx] = _cornerTmp.gx;
      _cGy[idx] = _cornerTmp.gy;
      _cCliff[idx] = _cornerTmp.isCliff ? 1 : 0;
      _cHasWn[idx] = 0;
    }
  }

  // Tangential equalization + d=0 re-projection + smooth horizontal wall normals on interior corners.
  // Reads strictly from immutable _cRawX/_cRawY so shared tile borders produce identical coordinates.
  for (let ly = 1; ly < padH - 1; ly++) {
    const rowOff = ly * stride;
    for (let lx = 1; lx < padW - 1; lx++) {
      const idx = rowOff + lx;
      if (!_cCliff[idx]) continue;
      const gx = _cGx[idx];
      const gy = _cGy[idx];
      if (gx === 0 && gy === 0) continue;

      let sx = 2.0 * gx;
      let sy = 2.0 * gy;
      let nAligned = 0;
      let mx = 0;
      let my = 0;

      const n0 = idx - 1;
      if (_cCliff[n0]) {
        const dot0 = _cGx[n0] * gx + _cGy[n0] * gy;
        if (dot0 >= 0.35) { sx += _cGx[n0]; sy += _cGy[n0]; }
        if (dot0 >= 0.25) { mx += _cRawX[n0]; my += _cRawY[n0]; nAligned++; }
      }
      const n1 = idx + 1;
      if (_cCliff[n1]) {
        const dot1 = _cGx[n1] * gx + _cGy[n1] * gy;
        if (dot1 >= 0.35) { sx += _cGx[n1]; sy += _cGy[n1]; }
        if (dot1 >= 0.25) { mx += _cRawX[n1]; my += _cRawY[n1]; nAligned++; }
      }
      const n2 = idx - stride;
      if (_cCliff[n2]) {
        const dot2 = _cGx[n2] * gx + _cGy[n2] * gy;
        if (dot2 >= 0.35) { sx += _cGx[n2]; sy += _cGy[n2]; }
        if (dot2 >= 0.25) { mx += _cRawX[n2]; my += _cRawY[n2]; nAligned++; }
      }
      const n3 = idx + stride;
      if (_cCliff[n3]) {
        const dot3 = _cGx[n3] * gx + _cGy[n3] * gy;
        if (dot3 >= 0.35) { sx += _cGx[n3]; sy += _cGy[n3]; }
        if (dot3 >= 0.25) { mx += _cRawX[n3]; my += _cRawY[n3]; nAligned++; }
      }

      if (nAligned === 2) {
        const px = _cRawX[idx];
        const py = _cRawY[idx];
        const tx = -gy;
        const ty = gx;
        const tProj = (0.5 * mx - px) * tx + (0.5 * my - py) * ty;
        let px2 = px + 0.40 * tProj * tx;
        let py2 = py + 0.40 * tProj * ty;

        // Re-project back onto the local d=0 line so curves never shrink or drift off radius
        const bx = _cBx[idx];
        const by = _cBy[idx];
        const gxr = _cGxRaw[idx];
        const gyr = _cGyRaw[idx];
        const g2 = gxr * gxr + gyr * gyr;
        if (g2 > 1e-8) {
          const dAt = _cDAvg[idx] + gxr * (px2 - bx) + gyr * (py2 - by);
          px2 -= (dAt * gxr) / g2;
          py2 -= (dAt * gyr) / g2;
        }
        let dx2 = px2 - bx;
        let dy2 = py2 - by;
        const ns2 = Math.hypot(dx2 / stepX, dy2 / stepY);
        if (ns2 > 0.80) {
          const s = 0.80 / ns2;
          dx2 *= s;
          dy2 *= s;
        }
        px2 = bx + dx2;
        py2 = by + dy2;

        // Symmetric monotonicity guard against non-cliff neighbors so no cell quad can pinch
        if (!_cCliff[n0] && px2 < _cRawX[n0] + 0.08 * stepX) px2 = _cRawX[n0] + 0.08 * stepX;
        if (!_cCliff[n1] && px2 > _cRawX[n1] - 0.08 * stepX) px2 = _cRawX[n1] - 0.08 * stepX;
        if (!_cCliff[n2] && py2 < _cRawY[n2] + 0.08 * stepY) py2 = _cRawY[n2] + 0.08 * stepY;
        if (!_cCliff[n3] && py2 > _cRawY[n3] - 0.08 * stepY) py2 = _cRawY[n3] - 0.08 * stepY;
        _cX[idx] = px2;
        _cY[idx] = py2;
      }

      const len = Math.hypot(sx, sy);
      if (len > 1e-6) {
        // Outward normal from solid into cut is -grad(d)
        _cWnx[idx] = -sx / len;
        _cWny[idx] = -sy / len;
        _cHasWn[idx] = 1;
      }
    }
  }

  return stride;
}

function evalCornerTopZ(grid, vx, vy, targetHi, targetCtag, slopeMax) {
  if (targetCtag === 0) return targetHi;
  const { nx, ny, counts, intervals, colors } = grid;
  let n = 0;

  for (let dy = -1; dy <= 0; dy++) {
    const cy = vy + dy;
    if (cy < 0 || cy >= ny) continue;
    const rowBase = cy * nx;
    for (let dx = -1; dx <= 0; dx++) {
      const cx = vx + dx;
      if (cx < 0 || cx >= nx) continue;
      const cIdx = rowBase + cx;
      const cnt = counts[cIdx];
      if (cnt === 0) continue;
      const h = intervals[cIdx * 6 + (cnt - 1) * 2 + 1];
      const ct = colors[cIdx * 3 + (cnt - 1)];
      // Inline insertion sort ascending by height
      let ins = n;
      while (ins > 0 && _czArr[ins - 1] > h) {
        _czArr[ins] = _czArr[ins - 1];
        _ctArr[ins] = _ctArr[ins - 1];
        _ccArr[ins] = _ccArr[ins - 1];
        ins--;
      }
      _czArr[ins] = h;
      _ctArr[ins] = ct;
      _ccArr[ins] = cIdx;
      n++;
    }
  }

  if (n <= 1) return targetHi;

  // Locate targetHi's index in the sorted heights
  let matchIdx = 0;
  let bestDiff = Math.abs(_czArr[0] - targetHi);
  for (let i = 1; i < n; i++) {
    const d = Math.abs(_czArr[i] - targetHi);
    if (d < bestDiff) {
      bestDiff = d;
      matchIdx = i;
    }
  }

  // Expand to the contiguous slope-connected cluster around matchIdx (order-independent)
  let loI = matchIdx;
  let hiI = matchIdx;
  let expanded = true;
  while (expanded) {
    expanded = false;
    if (loI > 0) {
      const cand = loI - 1;
      for (let k = loI; k <= hiI; k++) {
        if (areTopsConnected(grid, _ccArr[k], _czArr[k], _ccArr[cand], _czArr[cand], slopeMax)) {
          loI = cand;
          expanded = true;
          break;
        }
      }
    }
    if (hiI + 1 < n) {
      const cand = hiI + 1;
      for (let k = loI; k <= hiI; k++) {
        if (areTopsConnected(grid, _ccArr[k], _czArr[k], _ccArr[cand], _czArr[cand], slopeMax)) {
          hiI = cand;
          expanded = true;
          break;
        }
      }
    }
  }

  let sum = 0;
  for (let i = loI; i <= hiI; i++) {
    if (_ctArr[i] === 0) return _czArr[i]; // snap cleanly to razor-flat uncut stock top
    sum += _czArr[i];
  }
  const avg = sum / (hiI - loI + 1);
  // a corner at the foot of a wall: where the cut surface meets the wall (for a ball, its centre
  // height; recorded per cell when cut), so the foot of a wall on a sloped surface is level
  // instead of stepping with the grid
  const foot = grid.footZ;
  if (!foot || (loI === 0 && hiI === n - 1)) return avg;
  let cap = Infinity;
  for (let i = hiI + 1; i < n; i++) if (_czArr[i] < cap) cap = _czArr[i];
  let any = false;
  let sumF = 0;
  for (let i = loI; i <= hiI; i++) {
    const h = _czArr[i];
    let f = foot[_ccArr[i]];
    if (Number.isFinite(f) && f > h + 1e-6) {
      any = true;
      if (f > cap - FLAT_EPS) f = cap - FLAT_EPS;
      sumF += f > h ? f : h;
    } else sumF += h;
  }
  return any ? sumF / (hiI - loI + 1) : avg;
}

function computeCornerTopNormal(grid, cellIdx, vx, vy, zCorner, targetCtag, slopeMax, fallbackN) {
  if (targetCtag === 0) return [0, 0, 1];
  const { nx, ny, stepX, stepY, counts, intervals } = grid;
  const tol = 1.35 * slopeMax;

  const sample = (cx, cy) => {
    if (cx < 0 || cx >= nx || cy < 0 || cy >= ny) return null;
    const cIdx = cy * nx + cx;
    const cnt = counts[cIdx];
    if (cnt === 0) return null;
    const h = intervals[cIdx * 6 + (cnt - 1) * 2 + 1];
    return areTopsConnected(grid, cellIdx, zCorner, cIdx, h, tol) ? h : null;
  };

  const z00 = sample(vx - 1, vy - 1);
  const z10 = sample(vx, vy - 1);
  const z01 = sample(vx - 1, vy);
  const z11 = sample(vx, vy);

  let dxSum = 0;
  let dxCnt = 0;
  if (z00 !== null && z10 !== null) { dxSum += (z10 - z00) / stepX; dxCnt++; }
  if (z01 !== null && z11 !== null) { dxSum += (z11 - z01) / stepX; dxCnt++; }

  let dySum = 0;
  let dyCnt = 0;
  if (z00 !== null && z01 !== null) { dySum += (z01 - z00) / stepY; dyCnt++; }
  if (z10 !== null && z11 !== null) { dySum += (z11 - z10) / stepY; dyCnt++; }

  if (dxCnt === 0 && dyCnt === 0) return fallbackN;
  const dzdx = dxCnt > 0 ? dxSum / dxCnt : -fallbackN[0] / (fallbackN[2] || 1);
  const dzdy = dyCnt > 0 ? dySum / dyCnt : -fallbackN[1] / (fallbackN[2] || 1);
  const invLen = 1 / Math.hypot(dzdx, dzdy, 1);
  return [-dzdx * invLen, -dzdy * invLen, invLen];
}

function emitTopCapQuad(
  pos,
  x00, y00, z00, n00,
  x10, y10, z10, n10,
  x11, y11, z11, n11,
  x01, y01, z01, n01,
  r, g, b,
) {
  // Split along the flatter diagonal in Z so curved bowls triangulate smoothly
  if (Math.abs(z00 - z11) <= Math.abs(z10 - z01)) {
    pos = pushVert(pos, x00, y00, z00, n00[0], n00[1], n00[2], r, g, b);
    pos = pushVert(pos, x10, y10, z10, n10[0], n10[1], n10[2], r, g, b);
    pos = pushVert(pos, x11, y11, z11, n11[0], n11[1], n11[2], r, g, b);
    pos = pushVert(pos, x00, y00, z00, n00[0], n00[1], n00[2], r, g, b);
    pos = pushVert(pos, x11, y11, z11, n11[0], n11[1], n11[2], r, g, b);
    pos = pushVert(pos, x01, y01, z01, n01[0], n01[1], n01[2], r, g, b);
  } else {
    pos = pushVert(pos, x00, y00, z00, n00[0], n00[1], n00[2], r, g, b);
    pos = pushVert(pos, x10, y10, z10, n10[0], n10[1], n10[2], r, g, b);
    pos = pushVert(pos, x01, y01, z01, n01[0], n01[1], n01[2], r, g, b);
    pos = pushVert(pos, x10, y10, z10, n10[0], n10[1], n10[2], r, g, b);
    pos = pushVert(pos, x11, y11, z11, n11[0], n11[1], n11[2], r, g, b);
    pos = pushVert(pos, x01, y01, z01, n01[0], n01[1], n01[2], r, g, b);
  }
  return pos;
}

function emitBottomCapQuad(pos, x00, y00, x10, y10, x11, y11, x01, y01, z, r, g, b) {
  // 2 CW triangles viewed from +Z (outward normal 0, 0, -1)
  pos = pushVert(pos, x00, y00, z, 0, 0, -1, r, g, b);
  pos = pushVert(pos, x11, y11, z, 0, 0, -1, r, g, b);
  pos = pushVert(pos, x10, y10, z, 0, 0, -1, r, g, b);
  pos = pushVert(pos, x00, y00, z, 0, 0, -1, r, g, b);
  pos = pushVert(pos, x01, y01, z, 0, 0, -1, r, g, b);
  pos = pushVert(pos, x11, y11, z, 0, 0, -1, r, g, b);
  return pos;
}

function emitEdgeWallQuad(
  pos,
  ax, ay, bx, by,
  zBotA, zTopA, zBotB, zTopB,
  useSmooth, wnxA, wnyA, hasWnA, wnxB, wnyB, hasWnB,
  cr, cg, cb,
) {
  const hA = zTopA - zBotA;
  const hB = zTopB - zBotB;
  if (hA <= 1e-6 && hB <= 1e-6) return pos;
  const ex = bx - ax;
  const ey = by - ay;
  const eLen = Math.hypot(ex, ey);
  if (eLen <= 1e-9) return pos;

  // Edge A->B is oriented so (ey, -ex, 0) points outward from the solid cell
  const fx = ey / eLen;
  const fy = -ex / eLen;

  let nxA = fx;
  let nyA = fy;
  let nxB = fx;
  let nyB = fy;
  if (useSmooth) {
    if (hasWnA && wnxA * fx + wnyA * fy >= 0.55) {
      nxA = wnxA;
      nyA = wnyA;
    }
    if (hasWnB && wnxB * fx + wnyB * fy >= 0.55) {
      nxB = wnxB;
      nyB = wnyB;
    }
  }

  const bA = zBotA;
  const tA = zTopA > bA ? zTopA : bA;
  const bB = zBotB;
  const tB = zTopB > bB ? zTopB : bB;

  if (hB > 1e-6) {
    pos = pushVert(pos, ax, ay, bA, nxA, nyA, 0, cr, cg, cb);
    pos = pushVert(pos, bx, by, bB, nxB, nyB, 0, cr, cg, cb);
    pos = pushVert(pos, bx, by, tB, nxB, nyB, 0, cr, cg, cb);
  }
  if (hA > 1e-6) {
    pos = pushVert(pos, ax, ay, bA, nxA, nyA, 0, cr, cg, cb);
    pos = pushVert(pos, bx, by, tB, nxB, nyB, 0, cr, cg, cb);
    pos = pushVert(pos, ax, ay, tA, nxA, nyA, 0, cr, cg, cb);
  }
  return pos;
}

function emitWallsAgainstNeighbor(
  pos, grid, cellIdx, nc,
  lo, hi, isTopInterval,
  vxA, vyA, vxB, vyB,
  ax, ay, bx, by,
  topZA, topZB,
  wnxA, wnyA, hasWnA, wnxB, wnyB, hasWnB,
  slopeMax, cr, cg, cb,
) {
  if (nc < 0) {
    return emitEdgeWallQuad(
      pos, ax, ay, bx, by,
      lo, topZA, lo, topZB,
      false, 0, 0, 0, 0, 0, 0,
      cr, cg, cb,
    );
  }
  const ncnt = grid.counts[nc];
  if (ncnt === 0) {
    return emitEdgeWallQuad(
      pos, ax, ay, bx, by,
      lo, topZA, lo, topZB,
      true, wnxA, wnyA, hasWnA, wnxB, wnyB, hasWnB,
      cr, cg, cb,
    );
  }

  const nBase = nc * 6;
  const intervals = grid.intervals;
  const nTopIdx = ncnt - 1;
  const nTopLo = intervals[nBase + nTopIdx * 2];
  const nTopHi = intervals[nBase + nTopIdx * 2 + 1];
  const nTopCtag = grid.colors[nc * 3 + nTopIdx];

  // If cell's top surface and neighbor's top surface are slope-connected, they share
  // identical corner Z heights (topZA, topZB): emit zero step wall between their tops.
  const sameTopSurface = isTopInterval && areTopsConnected(grid, cellIdx, hi, nc, nTopHi, slopeMax);
  const effHiA = sameTopSurface ? (nTopLo < topZA ? nTopLo : topZA) : topZA;
  const effHiB = sameTopSurface ? (nTopLo < topZB ? nTopLo : topZB) : topZB;
  const maxM = sameTopSurface ? nTopIdx : ncnt;

  let curA = lo;
  let curB = lo;

  for (let m = 0; m < maxM; m++) {
    const nLo = intervals[nBase + m * 2];
    const nHi = intervals[nBase + m * 2 + 1];
    let nHiA = nHi;
    let nHiB = nHi;
    if (m === nTopIdx) {
      nHiA = evalCornerTopZ(grid, vxA, vyA, nTopHi, nTopCtag, slopeMax);
      nHiB = evalCornerTopZ(grid, vxB, vyB, nTopHi, nTopCtag, slopeMax);
    }

    if (nHiA <= curA + 1e-6 && nHiB <= curB + 1e-6) continue;
    if (nLo >= effHiA - 1e-6 && nLo >= effHiB - 1e-6) break;

    const gapTopA = nLo < effHiA ? nLo : effHiA;
    const gapTopB = nLo < effHiB ? nLo : effHiB;
    if (gapTopA > curA + 1e-6 || gapTopB > curB + 1e-6) {
      pos = emitEdgeWallQuad(
        pos, ax, ay, bx, by,
        curA, gapTopA > curA ? gapTopA : curA,
        curB, gapTopB > curB ? gapTopB : curB,
        true, wnxA, wnyA, hasWnA, wnxB, wnyB, hasWnB,
        cr, cg, cb,
      );
    }

    if (nHiA > curA) curA = nHiA;
    if (nHiB > curB) curB = nHiB;
    if (curA >= effHiA - 1e-6 && curB >= effHiB - 1e-6) break;
  }

  if (effHiA - curA > 1e-6 || effHiB - curB > 1e-6) {
    pos = emitEdgeWallQuad(
      pos, ax, ay, bx, by,
      curA, effHiA > curA ? effHiA : curA,
      curB, effHiB > curB ? effHiB : curB,
      true, wnxA, wnyA, hasWnA, wnxB, wnyB, hasWnB,
      cr, cg, cb,
    );
  }
  return pos;
}

function computeTopNormal(grid, cellIdx, ix, iy, hi, stepDistX, stepDistY, stepCells) {
  const { nx, ny, counts, intervals } = grid;
  const maxDx = 2.6 * stepDistX;
  const maxDy = 2.6 * stepDistY;

  let zL = 0;
  let okL = false;
  if (ix - stepCells >= 0) {
    const cL = iy * nx + (ix - stepCells);
    const cntL = counts[cL];
    if (cntL > 0) {
      zL = intervals[cL * 6 + (cntL - 1) * 2 + 1];
      okL = areTopsConnected(grid, cellIdx, hi, cL, zL, maxDx);
    }
  }

  let zR = 0;
  let okR = false;
  if (ix + stepCells < nx) {
    const cR = iy * nx + (ix + stepCells);
    const cntR = counts[cR];
    if (cntR > 0) {
      zR = intervals[cR * 6 + (cntR - 1) * 2 + 1];
      okR = areTopsConnected(grid, cellIdx, hi, cR, zR, maxDx);
    }
  }

  let dzdx = 0;
  if (okL && okR) dzdx = (zR - zL) / (2 * stepDistX);
  else if (okR) dzdx = (zR - hi) / stepDistX;
  else if (okL) dzdx = (hi - zL) / stepDistX;

  let zD = 0;
  let okD = false;
  if (iy - stepCells >= 0) {
    const cD = (iy - stepCells) * nx + ix;
    const cntD = counts[cD];
    if (cntD > 0) {
      zD = intervals[cD * 6 + (cntD - 1) * 2 + 1];
      okD = areTopsConnected(grid, cellIdx, hi, cD, zD, maxDy);
    }
  }

  let zU = 0;
  let okU = false;
  if (iy + stepCells < ny) {
    const cU = (iy + stepCells) * nx + ix;
    const cntU = counts[cU];
    if (cntU > 0) {
      zU = intervals[cU * 6 + (cntU - 1) * 2 + 1];
      okU = areTopsConnected(grid, cellIdx, hi, cU, zU, maxDy);
    }
  }

  let dzdy = 0;
  if (okD && okU) dzdy = (zU - zD) / (2 * stepDistY);
  else if (okU) dzdy = (zU - hi) / stepDistY;
  else if (okD) dzdy = (hi - zD) / stepDistY;

  const invLen = 1 / Math.hypot(dzdx, dzdy, 1);
  return [-dzdx * invLen, -dzdy * invLen, invLen];
}

function resolveInteriorWallRgb(grid, cellIdx, ctag, rgb, nc, hi, palArr, palCount) {
  if (nc < 0) {
    return ctag === 0 ? UNCUT_SIDE_RGB : rgb;
  }
  if (ctag !== 0) {
    return rgb;
  }
  const ncnt = grid.counts[nc];
  if (ncnt > 0) {
    const nBase = nc * 6;
    const nColBase = nc * 3;
    for (let m = ncnt - 1; m >= 0; m--) {
      if (grid.intervals[nBase + m * 2 + 1] < hi - 1e-5) {
        const nTag = grid.colors[nColBase + m];
        if (nTag !== 0) return resolveColorRgb(nTag, palArr, palCount, false);
        break;
      }
    }
  }
  const oTag = grid.outerColor ? grid.outerColor[cellIdx] : 0;
  if (oTag !== 0) {
    return resolveColorRgb(oTag, palArr, palCount, false);
  }
  return ALUM_RGB;
}

export function meshDirtyTiles(grid, { all = false, palette = DEFAULT_PALETTE } = {}) {
  if (!grid) return [];
  const palArr = parsePaletteRgb(palette);
  const palCount = palArr.length / 3;
  const { nx, ny, stepX, stepY, tileSize, tilesX, tilesY, counts, intervals, colors, dirtyTiles } = grid;
  const slopeMax = 2.6 * (stepX > stepY ? stepX : stepY);
  const flatN = [0, 0, 1];
  const out = [];

  for (let ty = 0; ty < tilesY; ty++) {
    const iyStart = ty * tileSize;
    const iyEnd = Math.min(ny, iyStart + tileSize);
    for (let tx = 0; tx < tilesX; tx++) {
      const key = ty * tilesX + tx;
      if (!all && !dirtyTiles[key]) continue;
      dirtyTiles[key] = 0;

      const ixStart = tx * tileSize;
      const ixEnd = Math.min(nx, ixStart + tileSize);
      const cStride = buildTileCornerCache(grid, ixStart, iyStart, ixEnd, iyEnd, slopeMax);
      let pos = 0;

      for (let iy = iyStart; iy < iyEnd; iy++) {
        const rowBase = iy * nx;
        const ly0 = (iy - iyStart) + 1;
        const ly1 = ly0 + 1;
        const cRow0 = ly0 * cStride;
        const cRow1 = ly1 * cStride;

        for (let ix = ixStart; ix < ixEnd; ix++) {
          const cellIdx = rowBase + ix;
          const cnt = counts[cellIdx];
          if (cnt === 0) continue;

          const lx0 = (ix - ixStart) + 1;
          const lx1 = lx0 + 1;
          const k00 = cRow0 + lx0;
          const k10 = cRow0 + lx1;
          const k11 = cRow1 + lx1;
          const k01 = cRow1 + lx0;

          const x00 = _cX[k00], y00 = _cY[k00];
          const x10 = _cX[k10], y10 = _cY[k10];
          const x11 = _cX[k11], y11 = _cY[k11];
          const x01 = _cX[k01], y01 = _cY[k01];

          const ivBase = cellIdx * 6;
          const cBase = cellIdx * 3;

          const ncL = ix > 0 ? cellIdx - 1 : -1;
          const ncR = ix + 1 < nx ? cellIdx + 1 : -1;
          const ncD = iy > 0 ? cellIdx - nx : -1;
          const ncU = iy + 1 < ny ? cellIdx + nx : -1;

          for (let k = 0; k < cnt; k++) {
            const lo = intervals[ivBase + k * 2];
            const hi = intervals[ivBase + k * 2 + 1];
            if (hi - lo <= 1e-6) continue;

            const isTop = k === cnt - 1;
            const ctag = colors[cBase + k];
            const rgb = resolveColorRgb(ctag, palArr, palCount, false);
            const r = rgb[0];
            const g = rgb[1];
            const b = rgb[2];

            let z00 = hi, z10 = hi, z11 = hi, z01 = hi;
            if (isTop && ctag !== 0) {
              z00 = evalCornerTopZ(grid, ix, iy, hi, ctag, slopeMax);
              z10 = evalCornerTopZ(grid, ix + 1, iy, hi, ctag, slopeMax);
              z11 = evalCornerTopZ(grid, ix + 1, iy + 1, hi, ctag, slopeMax);
              z01 = evalCornerTopZ(grid, ix, iy + 1, hi, ctag, slopeMax);
              const fbN = computeTopNormal(grid, cellIdx, ix, iy, hi, stepX, stepY, 1);
              const n00 = computeCornerTopNormal(grid, cellIdx, ix, iy, z00, ctag, slopeMax, fbN);
              const n10 = computeCornerTopNormal(grid, cellIdx, ix + 1, iy, z10, ctag, slopeMax, fbN);
              const n11 = computeCornerTopNormal(grid, cellIdx, ix + 1, iy + 1, z11, ctag, slopeMax, fbN);
              const n01 = computeCornerTopNormal(grid, cellIdx, ix, iy + 1, z01, ctag, slopeMax, fbN);
              pos = emitTopCapQuad(
                pos,
                x00, y00, z00, n00,
                x10, y10, z10, n10,
                x11, y11, z11, n11,
                x01, y01, z01, n01,
                r, g, b,
              );
            } else {
              pos = emitTopCapQuad(
                pos,
                x00, y00, hi, flatN,
                x10, y10, hi, flatN,
                x11, y11, hi, flatN,
                x01, y01, hi, flatN,
                r, g, b,
              );
            }

            // Bottom cap
            pos = emitBottomCapQuad(pos, x00, y00, x10, y10, x11, y11, x01, y01, lo, r, g, b);

            // 4 vertical / cliff walls oriented CCW outward:
            // -X: p01 -> p00, +X: p10 -> p11, -Y: p00 -> p10, +Y: p11 -> p01
            const wL = resolveInteriorWallRgb(grid, cellIdx, ctag, rgb, ncL, hi, palArr, palCount);
            pos = emitWallsAgainstNeighbor(
              pos, grid, cellIdx, ncL, lo, hi, isTop,
              ix, iy + 1, ix, iy,
              x01, y01, x00, y00, z01, z00,
              _cWnx[k01], _cWny[k01], _cHasWn[k01], _cWnx[k00], _cWny[k00], _cHasWn[k00],
              slopeMax,
              wL[0], wL[1], wL[2],
            );
            const wR = resolveInteriorWallRgb(grid, cellIdx, ctag, rgb, ncR, hi, palArr, palCount);
            pos = emitWallsAgainstNeighbor(
              pos, grid, cellIdx, ncR, lo, hi, isTop,
              ix + 1, iy, ix + 1, iy + 1,
              x10, y10, x11, y11, z10, z11,
              _cWnx[k10], _cWny[k10], _cHasWn[k10], _cWnx[k11], _cWny[k11], _cHasWn[k11],
              slopeMax,
              wR[0], wR[1], wR[2],
            );
            const wD = resolveInteriorWallRgb(grid, cellIdx, ctag, rgb, ncD, hi, palArr, palCount);
            pos = emitWallsAgainstNeighbor(
              pos, grid, cellIdx, ncD, lo, hi, isTop,
              ix, iy, ix + 1, iy,
              x00, y00, x10, y10, z00, z10,
              _cWnx[k00], _cWny[k00], _cHasWn[k00], _cWnx[k10], _cWny[k10], _cHasWn[k10],
              slopeMax,
              wD[0], wD[1], wD[2],
            );
            const wU = resolveInteriorWallRgb(grid, cellIdx, ctag, rgb, ncU, hi, palArr, palCount);
            pos = emitWallsAgainstNeighbor(
              pos, grid, cellIdx, ncU, lo, hi, isTop,
              ix + 1, iy + 1, ix, iy + 1,
              x11, y11, x01, y01, z11, z01,
              _cWnx[k11], _cWny[k11], _cHasWn[k11], _cWnx[k01], _cWny[k01], _cHasWn[k01],
              slopeMax,
              wU[0], wU[1], wU[2],
            );
          }
        }
      }

      out.push({ key, verts: _meshScratch.slice(0, pos) });
    }
  }

  return out;
}

export function meshCoarse2D(grid, { targetCells = 84, palette = DEFAULT_PALETTE } = {}) {
  if (!grid) return new Float32Array(0);
  const palArr = parsePaletteRgb(palette);
  const palCount = palArr.length / 3;
  const { z0, nx, ny, stepX, stepY, counts, intervals, colors } = grid;
  const tc = Math.max(4, Math.floor(Number(targetCells) || 84));
  const step = Math.max(1, Math.ceil(Math.max(nx, ny) / tc));
  const coarseStepX = step * stepX;
  const coarseStepY = step * stepY;
  const slopeMax = 2.6 * (coarseStepX > coarseStepY ? coarseStepX : coarseStepY);
  const flatN = [0, 0, 1];
  const c00 = { x: 0, y: 0, gx: 0, gy: 0, isCliff: false };
  const c10 = { x: 0, y: 0, gx: 0, gy: 0, isCliff: false };
  const c11 = { x: 0, y: 0, gx: 0, gy: 0, isCliff: false };
  const c01 = { x: 0, y: 0, gx: 0, gy: 0, isCliff: false };

  let pos = 0;

  for (let iy = 0; iy < ny; iy += step) {
    const iy1 = Math.min(ny, iy + step);
    const rowBase = iy * nx;

    for (let ix = 0; ix < nx; ix += step) {
      const cellIdx = rowBase + ix;
      const cnt = counts[cellIdx];
      if (cnt === 0) continue;

      const ix1 = Math.min(nx, ix + step);
      evalCornerCliff(grid, ix, iy, slopeMax, c00);
      evalCornerCliff(grid, ix1, iy, slopeMax, c10);
      evalCornerCliff(grid, ix1, iy1, slopeMax, c11);
      evalCornerCliff(grid, ix, iy1, slopeMax, c01);

      const ivBase = cellIdx * 6;
      const cBase = cellIdx * 3;

      const ncL = ix - step >= 0 ? rowBase + (ix - step) : -1;
      const ncR = ix + step < nx ? rowBase + (ix + step) : -1;
      const ncD = iy - step >= 0 ? (iy - step) * nx + ix : -1;
      const ncU = iy + step < ny ? (iy + step) * nx + ix : -1;

      for (let k = 0; k < cnt; k++) {
        const lo = intervals[ivBase + k * 2];
        const hi = intervals[ivBase + k * 2 + 1];
        if (hi - lo <= 1e-6) continue;

        const isTop = k === cnt - 1;
        const ctag = colors[cBase + k];
        const rgb = resolveColorRgb(ctag, palArr, palCount, false);
        const r = rgb[0];
        const g = rgb[1];
        const b = rgb[2];

        let z00 = hi, z10 = hi, z11 = hi, z01 = hi;
        if (isTop && ctag !== 0) {
          z00 = evalCornerTopZ(grid, ix, iy, hi, ctag, slopeMax);
          z10 = evalCornerTopZ(grid, ix1, iy, hi, ctag, slopeMax);
          z11 = evalCornerTopZ(grid, ix1, iy1, hi, ctag, slopeMax);
          z01 = evalCornerTopZ(grid, ix, iy1, hi, ctag, slopeMax);
          const n = computeTopNormal(grid, cellIdx, ix, iy, hi, coarseStepX, coarseStepY, step);
          pos = emitTopCapQuad(
            pos,
            c00.x, c00.y, z00, n,
            c10.x, c10.y, z10, n,
            c11.x, c11.y, z11, n,
            c01.x, c01.y, z01, n,
            r, g, b,
          );
        } else {
          pos = emitTopCapQuad(
            pos,
            c00.x, c00.y, hi, flatN,
            c10.x, c10.y, hi, flatN,
            c11.x, c11.y, hi, flatN,
            c01.x, c01.y, hi, flatN,
            r, g, b,
          );
        }

        if (k > 0 || lo > z0 + 1e-6) {
          pos = emitBottomCapQuad(pos, c00.x, c00.y, c10.x, c10.y, c11.x, c11.y, c01.x, c01.y, lo, r, g, b);
        }

        const wn = (c) => (c.isCliff && (c.gx !== 0 || c.gy !== 0) ? [-c.gx, -c.gy, 1] : [0, 0, 0]);
        const w00 = wn(c00);
        const w10 = wn(c10);
        const w11 = wn(c11);
        const w01 = wn(c01);

        const cL = resolveInteriorWallRgb(grid, cellIdx, ctag, rgb, ncL, hi, palArr, palCount);
        pos = emitWallsAgainstNeighbor(
          pos, grid, cellIdx, ncL, lo, hi, isTop,
          ix, iy1, ix, iy,
          c01.x, c01.y, c00.x, c00.y, z01, z00,
          w01[0], w01[1], w01[2], w00[0], w00[1], w00[2],
          slopeMax,
          cL[0], cL[1], cL[2],
        );
        const cR = resolveInteriorWallRgb(grid, cellIdx, ctag, rgb, ncR, hi, palArr, palCount);
        pos = emitWallsAgainstNeighbor(
          pos, grid, cellIdx, ncR, lo, hi, isTop,
          ix1, iy, ix1, iy1,
          c10.x, c10.y, c11.x, c11.y, z10, z11,
          w10[0], w10[1], w10[2], w11[0], w11[1], w11[2],
          slopeMax,
          cR[0], cR[1], cR[2],
        );
        const cD = resolveInteriorWallRgb(grid, cellIdx, ctag, rgb, ncD, hi, palArr, palCount);
        pos = emitWallsAgainstNeighbor(
          pos, grid, cellIdx, ncD, lo, hi, isTop,
          ix, iy, ix1, iy,
          c00.x, c00.y, c10.x, c10.y, z00, z10,
          w00[0], w00[1], w00[2], w10[0], w10[1], w10[2],
          slopeMax,
          cD[0], cD[1], cD[2],
        );
        const cU = resolveInteriorWallRgb(grid, cellIdx, ctag, rgb, ncU, hi, palArr, palCount);
        pos = emitWallsAgainstNeighbor(
          pos, grid, cellIdx, ncU, lo, hi, isTop,
          ix1, iy1, ix, iy1,
          c11.x, c11.y, c01.x, c01.y, z11, z01,
          w11[0], w11[1], w11[2], w01[0], w01[1], w01[2],
          slopeMax,
          cU[0], cU[1], cU[2],
        );
      }
    }
  }

  return _meshScratch.slice(0, pos);
}
