// part_view.js - draws the finished part in the 3D view, and makes the maps COMPARE needs: the part's
// height from above over the same rectangle as the cut stock's (stock_hd.js does the colouring).
import { outsideCells, threadFloors, pointTops, breakFloors, compareHeights, asideOf } from '../../planner/part_geom.js';
import { trueWalls } from './round_walls.js';
import { stillStands, fromBelow, cellsOf, afterBoth, rimsOf } from '../../planner/sides/part_piece.js';
import { seenAfter } from '../../planner/sides/part_sides.js';
import { allOf } from '../../planner/several-parts/part_copies.js';
import { engraveFloors } from '../../planner/letters/part_engrave.js';

const VS = `#version 300 es
in vec3 aP; in vec3 aN; in float aT;
uniform mat4 uMvp; uniform vec3 uOrigin; out vec3 vN; flat out float vT;
void main() { vN = aN; vT = aT; gl_Position = uMvp * vec4(aP - uOrigin, 1.0); }`;
const FS = `#version 300 es
precision highp float;
uniform vec3 uKeyDir; uniform vec3 uFillDir; uniform vec3 uViewDir; uniform bool uLine;
in vec3 vN; flat in float vT; out vec4 oCol;
void main() {
  if (uLine) { oCol = vec4(0.05, 0.08, 0.12, 1.0); return; }
  vec3 n = normalize(vN);
  if (dot(n, uViewDir) < 0.0) n = -n;
  vec3 col = vT > 0.5 ? vec3(0.35, 0.72, 0.95) : vec3(0.70, 0.75, 0.81);
  float lit = 0.26 + 0.12 * (0.5 + 0.5 * n.z) + 0.6 * max(dot(n, uKeyDir), 0.0) + 0.22 * max(dot(n, uFillDir), 0.0);
  float spec = pow(max(dot(n, normalize(uKeyDir + uViewDir)), 0.0), 30.0) * 0.18;
  oCol = vec4(min(col * lit + spec, 1.0), 1.0);
}`;
// from above: the highest surface wins; 0 is left where there is no part
const VS_MAP = `#version 300 es
in vec3 aP; uniform vec2 uLo; uniform vec2 uSpan; uniform vec2 uZ;
void main() { gl_Position = vec4((aP.xy - uLo) / uSpan * 2.0 - 1.0, 2.0 * (0.02 + 0.96 * (aP.z - uZ.x) / uZ.y) - 1.0, 1.0); }`;
const FS_MAP = `#version 300 es
precision highp float;
out vec4 oCol;
void main() {
  vec4 e = fract(min(gl_FragCoord.z, 0.99999) * vec4(1.0, 255.0, 65025.0, 16581375.0));
  oCol = e - e.yzww * vec4(1.0 / 255.0, 1.0 / 255.0, 1.0 / 255.0, 0.0);
}`;
const CELLS = 1024;

export function createPartView(gl) {
  const link = (vs, fs) => {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('part_view shader: ' + gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
      gl.deleteShader(s);          // (it goes with the program)
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('part_view link: ' + gl.getProgramInfoLog(p));
    return p;
  };
  const uni = (p, names) => Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(p, n)]));
  const prog = link(VS, FS), map = link(VS_MAP, FS_MAP);
  const u = uni(prog, ['uMvp', 'uOrigin', 'uKeyDir', 'uFillDir', 'uViewDir', 'uLine']);
  const um = uni(map, ['uLo', 'uSpan', 'uZ']);
  const [vb, ib, eb] = [gl.createBuffer(), gl.createBuffer(), gl.createBuffer()];
  const vaos = {};
  const vao = (name, p, buf, stride, attrs, index) => {
    vaos[name] = gl.createVertexArray();
    gl.bindVertexArray(vaos[name]);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    for (const [a, n, off] of attrs) {
      const l = gl.getAttribLocation(p, a);
      if (l < 0) continue;
      gl.enableVertexAttribArray(l);
      gl.vertexAttribPointer(l, n, gl.FLOAT, false, stride, off);
    }
    if (index) gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bindVertexArray(null);
  };
  vao('mesh', prog, vb, 28, [['aP', 3, 0], ['aN', 3, 12], ['aT', 1, 24]], true);
  vao('edges', prog, eb, 12, [['aP', 3, 0]], false);
  vao('map', map, vb, 28, [['aP', 3, 0]], true);

  let part = null;
  let places = [[0, 0]];  // where it is, of several in one program (part_copies.js)
  let field = null;       // the part's heights for the last rectangle, read back
  let made = null;        // {key, tex, out}
  const zRange = () => [part.bounds.min[2], Math.max(part.bounds.max[2] - part.bounds.min[2], 1e-6)];
  // below: the lowest surface wins instead, as it is seen from underneath
  const zWay = (below) => { const [z, dz] = zRange(); return below ? [z + dz, -dz] : [z, dz]; };

  /** null: the display has taken the view away */
  function render(w, h, lo, span, read, below = false) {
    if (gl.isContextLost()) return null;
    const tex = gl.createTexture();
    const fb = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT32F, w, h);
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST);
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, tex, 0);
    let rb = null;
    if (read) {
      rb = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rb);
    } else {
      gl.drawBuffers([gl.NONE]);
    }
    gl.viewport(0, 0, w, h);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.depthFunc(gl.GREATER);
    gl.clearDepth(0);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.DEPTH_BUFFER_BIT | (read ? gl.COLOR_BUFFER_BIT : 0));
    gl.useProgram(map);
    gl.uniform2f(um.uSpan, span[0], span[1]);
    gl.uniform2fv(um.uZ, zWay(below));
    gl.bindVertexArray(vaos.map);
    for (const [x, y] of places) {
      gl.uniform2f(um.uLo, lo[0] - x, lo[1] - y);
      gl.drawElements(gl.TRIANGLES, part.index.length, gl.UNSIGNED_INT, 0);
    }
    gl.bindVertexArray(null);
    let px = null;
    if (read) {
      px = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fb);
    if (rb) gl.deleteRenderbuffer(rb);
    gl.clearDepth(1);
    gl.depthFunc(gl.LEQUAL);
    if (!read) return tex;
    gl.deleteTexture(tex);
    if (gl.isContextLost()) return null;            // (what was read back then is nothing, not a height)
    const z = new Float32Array(w * h), [from, way] = zWay(below), none = below ? Infinity : -Infinity;
    for (let i = 0; i < z.length; i++) {
      const o = i * 4;
      const d = px[o] / 255 + px[o + 1] / 65025 + px[o + 2] / 16581375 + px[o + 3] / 4228250625;
      z[i] = d < 0.01 ? none : from + ((d - 0.02) / 0.96) * way;
    }
    return z;
  }
  function heights(lo, span, cells = CELLS) {
    const w = cells, h = cells;
    const key = [w, h, lo[0], lo[1], span[0], span[1]].join();
    if (!field || field.key !== key) {
      const z = render(w, h, lo, span, true);
      if (!z) return null;
      field = { key, lo, span, w, h, z, outside: outsideCells(z, w, h, part.turned), floors: engraveFloors(part.engravings, lo, span, w, h, threadFloors(part.threads, lo, span, w, h)) };
      if (part.broken) breakFloors(field.floors, z, w, h, span[0] / w, span[1] / h, part.broken);
      field.tops = pointTops(part.threads, field, trueWalls(part, field, field.floors, asideOf(span, w, h), places));
    }
    return field;
  }
  function dropMade() { if (made) { gl.deleteTexture(made.tex); gl.deleteTexture(made.out); gl.flush(); made = null; } }
  function dropMaps() {
    field = null;
    dropMade();
  }

  return {
    /** the part to draw (part_geom.placePart) or null; its copies: [[x, y]], where it is drawn; its side: a function
     *  that gives what one of the other sides has to cut (sideWork() in part_sides.js) */
    set(placed) {
      dropMaps();
      places = [...new Map(((placed && placed.copies) || [[0, 0]]).map((p) => [p.join(), p])).values()];
      part = placed && { ...placed, ...allOf(placed, places) };
      if (!part) { gl.bindVertexArray(null); for (const [kind, b] of [[gl.ARRAY_BUFFER, vb], [gl.ELEMENT_ARRAY_BUFFER, ib], [gl.ARRAY_BUFFER, eb]]) { gl.bindBuffer(kind, b); gl.bufferData(kind, 0, gl.STATIC_DRAW); } gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null); return; }
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER, vb);
      gl.bufferData(gl.ARRAY_BUFFER, part.mesh, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, part.index, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);
      gl.bindBuffer(gl.ARRAY_BUFFER, eb);
      gl.bufferData(gl.ARRAY_BUFFER, part.edges, gl.STATIC_DRAW);
    },
    get bounds() { return part && part.bounds; },
    /** it is seen from one of its other sides, neither the first nor the opposite one */
    get aside() { return !!(part && part.side); },
    /** what stockHd.setCompare takes, for the stock's rectangle; piece: what a first side left (stockHd.piece), or null */
    maps({ key, lo, span, size }, piece = null) {
      const k = [key, !!piece, ...lo, ...span, ...size].join();
      if (!made || made.key !== k) {
        dropMaps();
        const f = heights(lo, span);
        if (!f) return null;
        const out = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, out);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        // red: outside the part; green: a thread or an engraved line, and its floor as a share of the part's height
        const rg = new Uint8Array(f.w * f.h * 2);
        const [z0, dz] = zRange();
        // where the part has nothing is not a second side's to look at, but for what the first one left there
        const past = part.side && seenAfter(part.side(), f, f.z).past;
        const still = piece && !past && stillStands(piece, { nx: f.w, ny: f.h, cx: f.span[0] / f.w, cy: f.span[1] / f.h, X0: f.lo[0], Y0: f.lo[1], height: f.z }, part.bounds.max[2]);
        for (let i = 0; i < f.outside.length; i++) {
          // (one of the other sides: 128 where the programs before it have been)
          rg[i * 2] = past ? past[i] && (f.z[i] === -Infinity ? 255 : 128) : still && still.under[i] < Infinity ? 0 : f.outside[i] * 255;
          if (f.floors[i] < Infinity) rg[i * 2 + 1] = 1 + Math.floor(254 * Math.max(0, Math.min(1, (f.floors[i] - z0) / dz)));
        }
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, f.w, f.h, 0, gl.RG, gl.UNSIGNED_BYTE, rg);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
        for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.NEAREST);
        for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
        gl.bindTexture(gl.TEXTURE_2D, null);
        made = { key: k, tex: render(size[0], size[1], lo, span, false), out };
      }
      return { tex: made.tex, out: made.out, z: zRange() };
    },
    /** COMPARE is over: its maps (up to 64 MB) are given back */
    rest: dropMade,
    /** the part's heights over a rectangle, and how deep it may be cut and how high it may stand beside that: {lo, span, w, h, z, floors, tops, low: its own bottom} */
    field(lo, span) { const f = heights(lo, span); return f && { ...f, low: part.bounds.min[2] }; },
    /** gouges and leftovers of a cut stock (stockHd.heightField(1024)) */
    compare(stock, tol) {
      const f = stock && heights(stock.lo, stock.span);
      if (!f || stock.w !== f.w || stock.h !== f.h) return null;
      const seen = part.side && seenAfter(part.side(), f, stock.z);
      const held = (rim) => compareHeights({ stock: seen ? seen.stock : stock.z, part: f.z, outside: seen ? seen.outside : f.outside, floors: f.floors, w: f.w, h: f.h, lo: stock.lo, span: stock.span, bottom: part.bounds.min[2], tol, turned: part.turned || !!seen, rim, tops: f.tops });
      const r = held(null);
      // left on: perhaps only under a hole that comes out in a pocket of the other side
      return r.left && !seen ? held(f.rim ||= rimsOf(render(f.w, f.h, f.lo, f.span, true, true), f.w, f.h)) : r;
    },
    /** what is left when both sides are cut (stockHd.heightField(1024) of the second, and stockHd.piece): as compare() */
    both(stock, piece, tol) {
      const { lo, span } = cellsOf(piece);
      return afterBoth({ cut: stock, piece, low: render(piece.w, piece.h, lo, span, true, true), top: part.bounds.max[2], tol });
    },
    /** what turning the piece over is good for (fromBelow() in part_piece.js); r: the smallest cutter's radius; round: also for
     *  what stands round the part */
    turnOver(stock, r, round, tol) {
      const { w, h, lo, span } = stock, z = render(w, h, lo, span, true);
      return fromBelow({ stock: stock.z, part: z, low: render(w, h, lo, span, true, true), w, h, cx: span[0] / w, cy: span[1] / h, bottom: part.bounds.min[2], r, tol, skip: round ? null : outsideCells(z, w, h) });
    },
    // ---- the viewer's solid painter
    get active() { return !!part; },
    get light() { return true; },          // triangles: every pixel, always
    heightField() {
      if (!part) return null;
      const lo = part.bounds.min;
      const span = part.bounds.max.map((v, i) => Math.max(v - lo[i], 1e-6));
      const f = made && field ? { ...field } : heights(lo, span, 512);
      if (!f) return null;
      return { lo: [f.lo[0], f.lo[1], lo[2]], span: [f.span[0], f.span[1], span[2]], w: f.w, h: f.h, z: f.z };
    },
    draw(f) {
      if (!part) return;
      gl.viewport(0, 0, f.w, f.h);
      gl.useProgram(prog);
      gl.uniformMatrix4fv(u.uMvp, false, f.M);
      gl.uniform3fv(u.uKeyDir, f.keyDir);
      gl.uniform3fv(u.uFillDir, f.fillDir);
      gl.uniform3fv(u.uViewDir, f.viewDir);
      const each = (draw) => { for (const [x, y] of places) { gl.uniform3f(u.uOrigin, f.origin[0] - x, f.origin[1] - y, f.origin[2]); draw(); } };
      gl.uniform1i(u.uLine, 0);
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1, 1);
      gl.bindVertexArray(vaos.mesh);
      each(() => gl.drawElements(gl.TRIANGLES, part.index.length, gl.UNSIGNED_INT, 0));
      gl.disable(gl.POLYGON_OFFSET_FILL);
      gl.uniform1i(u.uLine, 1);
      gl.bindVertexArray(vaos.edges);
      each(() => gl.drawArrays(gl.LINES, 0, part.edges.length / 3));
      gl.bindVertexArray(null);
    },
  };
}
