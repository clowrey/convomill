// clamp_view.js - the clamps in the 3D view: solid boxes over the stock, in a colour nothing else there has. Red: a cutter runs into it.
// Dark: where they stand in the other half of the program (part_moved.js).
const VS = `attribute vec3 aPos; attribute vec3 aNorm; uniform mat4 uMvp; uniform vec3 uOrigin, uLo, uHi; varying vec3 vN;
void main() { vN = aNorm; gl_Position = uMvp * vec4(mix(uLo, uHi, aPos) - uOrigin, 1.0); }`;
const FS = `precision mediump float; uniform vec3 uCol, uKeyDir, uFillDir; uniform float uLine; varying vec3 vN;
void main() { vec3 n = normalize(vN); float l = 0.42 + 0.55 * max(dot(n, uKeyDir), 0.0) + 0.22 * max(dot(n, uFillDir), 0.0); gl_FragColor = vec4(uLine > 0.5 ? uCol * 0.32 : uCol * l, 1.0); }`;
export const TONES = { set: [0.72, 0.50, 0.95], moved: [0.86, 0.70, 1.0], bad: [0.95, 0.25, 0.22], faint: [0.34, 0.30, 0.42], new: [0.98, 0.75, 0.14],
  // the vise (vise_view.js): muted, so that the piece in it stands out
  cast: [0.33, 0.36, 0.41], board: [0.42, 0.33, 0.22], blue: [0.17, 0.34, 0.66], foot: [0.12, 0.24, 0.48], steel: [0.60, 0.63, 0.68], rail: [0.42, 0.45, 0.50],
  jaw: [0.44, 0.47, 0.52], bed: [0.27, 0.29, 0.33], parallel: [0.58, 0.55, 0.44], stop: [0.62, 0.46, 0.30], spacer: [0.74, 0.62, 0.36], piece: [0.60, 0.64, 0.70], bars: [0.62, 0.66, 0.74] };

/** a unit box: its triangles and its edges, as position and normal */
function cube() {
  const faces = [], lines = [];
  for (let a = 0; a < 3; a++) for (const s of [0, 1]) {
    const [b, c] = [(a + 1) % 3, (a + 2) % 3], n = [0, 0, 0], at = (u, v) => { const p = [0, 0, 0]; p[a] = s; p[b] = u; p[c] = v; return p; };
    n[a] = s ? 1 : -1;
    const q = [at(0, 0), at(1, 0), at(1, 1), at(0, 1)];
    for (const i of [0, 1, 2, 0, 2, 3]) faces.push(...q[i], ...n);
    q.forEach((p, i) => lines.push(...p, ...n, ...q[(i + 1) % 4], ...n));
  }
  return { data: new Float32Array([...faces, ...lines]), faces: faces.length / 6, lines: lines.length / 6 };
}

/** {set(boxes: [{lo, hi, tone}]), draw(frame)}: frame as the viewer gives it; null without WebGL */
export function createClampView(gl) {
  if (!gl) return null;
  const sh = (type, text) => { const s = gl.createShader(type); gl.shaderSource(s, text); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  const prog = gl.createProgram();
  for (const s of [sh(gl.VERTEX_SHADER, VS), sh(gl.FRAGMENT_SHADER, FS)]) { gl.attachShader(prog, s); gl.deleteShader(s); }
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  const u = Object.fromEntries(['uMvp', 'uOrigin', 'uLo', 'uHi', 'uCol', 'uKeyDir', 'uFillDir', 'uLine'].map((n) => [n, gl.getUniformLocation(prog, n)])), at = [gl.getAttribLocation(prog, 'aPos'), gl.getAttribLocation(prog, 'aNorm')];
  const box = cube(), buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, box.data, gl.STATIC_DRAW);
  let list = [];
  // (a box with a `mesh`, triangles as position and normal, is drawn as that, moved by `by`: each has a buffer as long as it is shown)
  const own = new Map(), meshOf = (mesh) => { let q = own.get(mesh); if (!q) { own.set(mesh, q = { buffer: gl.createBuffer(), n: mesh.length / 6 }); gl.bindBuffer(gl.ARRAY_BUFFER, q.buffer); gl.bufferData(gl.ARRAY_BUFFER, mesh, gl.STATIC_DRAW); } return q; };
  return {
    /** (over: one that is seen through all that stands before it; gone: how much of it is gone, 0 to 1: the vise at the end of a program, ending.js) */
    set(boxes) { list = boxes || []; for (const [mesh, q] of own) if (!list.some((b) => b.mesh === mesh)) { gl.deleteBuffer(q.buffer); own.delete(mesh); } },
    get any() { return list.length > 0; },
    draw(f) {
      if (!list.length) return;
      gl.useProgram(prog);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.depthMask(true);
      const from = (b) => { gl.bindBuffer(gl.ARRAY_BUFFER, b); at.forEach((l, i) => { if (l >= 0) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 3, gl.FLOAT, false, 24, i * 12); } }); };
      from(buffer);
      gl.uniformMatrix4fv(u.uMvp, false, f.M);
      gl.uniform3fv(u.uOrigin, f.origin);
      gl.uniform3fv(u.uKeyDir, f.keyDir);
      gl.uniform3fv(u.uFillDir, f.fillDir);
      // (what is on its way out is let through as one: first only how near it is, so that nothing behind its own front shines through)
      const going = list.some((b) => b.gone > 0);
      for (const deep of going ? [true, false] : [false]) {
      if (going) { gl.colorMask(!deep, !deep, !deep, !deep); if (deep) gl.disable(gl.BLEND); else { gl.enable(gl.BLEND); gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA); } }
      for (const b of list) {
        if (going) gl.blendColor(0, 0, 0, 1 - (b.gone || 0));
        gl.depthFunc(b.over ? gl.ALWAYS : gl.LEQUAL);
        gl.uniform3fv(u.uLo, b.lo);
        gl.uniform3fv(u.uHi, b.hi);
        gl.uniform3fv(u.uCol, TONES[b.tone] || TONES.set);
        if (b.mesh) {
          const q = meshOf(b.mesh), by = b.by || [0, 0, 0];
          from(q.buffer);
          gl.uniform3fv(u.uLo, by);
          gl.uniform3fv(u.uHi, by.map((v) => v + 1));
          gl.uniform1f(u.uLine, 0);
          gl.drawArrays(gl.TRIANGLES, 0, q.n);
          from(buffer);
          continue;
        }
        gl.uniform1f(u.uLine, 0);
        gl.enable(gl.POLYGON_OFFSET_FILL);
        gl.polygonOffset(1, 1);
        gl.drawArrays(gl.TRIANGLES, 0, box.faces);
        gl.disable(gl.POLYGON_OFFSET_FILL);
        gl.uniform1f(u.uLine, 1);
        gl.drawArrays(gl.LINES, box.faces, box.lines);
      }
      }
      if (going) gl.disable(gl.BLEND);
      gl.depthFunc(gl.LEQUAL);
      for (const l of at) if (l >= 0) gl.disableVertexAttribArray(l);
    },
  };
}

/** Which box a ray meets first: {i, t}, or null. ray: {o, dir} */
export function hitBox(ray, boxes) {
  let best = null;
  boxes.forEach((b, i) => {
    let [t0, t1] = [0, Infinity];
    for (let a = 0; a < 3; a++) {
      if (Math.abs(ray.dir[a]) < 1e-12) { if (ray.o[a] < b.lo[a] || ray.o[a] > b.hi[a]) return; continue; }
      const p = (b.lo[a] - ray.o[a]) / ray.dir[a], q = (b.hi[a] - ray.o[a]) / ray.dir[a];
      [t0, t1] = [Math.max(t0, Math.min(p, q)), Math.min(t1, Math.max(p, q))];
      if (t0 > t1) return;
    }
    if (!best || t0 < best.t) best = { i, t: t0 };
  });
  return best;
}

/** A finger or the mouse on one of the boxes slides it along at its height; anywhere else the view turns as ever.
 *  box: the element the view is in (its canvas hears of nothing then), ray(x, y): through a place of the canvas,
 *  boxes(), may(), move(i, [x, y]: where its middle is to be), done(i) */
export function dragBoxes(box, { ray, boxes, may, move, done }) {
  let now = null;                       // {id, i, z, off}
  const place = (e) => { const c = box.querySelector('canvas').getBoundingClientRect(); return ray(e.clientX - c.left, e.clientY - c.top); };
  const level = (r, z) => { if (Math.abs(r.dir[2]) < 0.04) return null; const t = (z - r.o[2]) / r.dir[2]; return t > 0 ? [r.o[0] + r.dir[0] * t, r.o[1] + r.dir[1] * t] : null; };
  const end = (e) => { if (!now || e.pointerId !== now.id) return; const { i, went } = now; now = null; e.stopPropagation(); if (went) done(i); };
  box.addEventListener('pointerdown', (e) => {
    if (now) { e.stopPropagation(); return; }           // (a second finger: the clamp goes on)
    if (e.button || e.shiftKey || e.target.tagName !== 'CANVAS' || !may()) return;
    const r = place(e), all = boxes(), hit = hitBox(r, all);
    if (!hit) return;
    const b = all[hit.i], z = r.o[2] + r.dir[2] * hit.t, at = level(r, z);
    if (!at) return;
    e.stopPropagation();
    e.preventDefault();
    now = { id: e.pointerId, i: hit.i, z, went: false, off: [0, 1].map((a) => (b.lo[a] + b.hi[a]) / 2 - at[a]) };
    if (box.setPointerCapture) try { box.setPointerCapture(e.pointerId); } catch { /* it is gone already */ }
  }, true);
  box.addEventListener('pointermove', (e) => {
    if (!now) { if (e.pointerType === 'mouse' && !e.buttons && e.target.tagName === 'CANVAS') e.target.style.cursor = may() && hitBox(place(e), boxes()) ? 'move' : 'grab'; return; }
    if (e.pointerId !== now.id) return;
    e.stopPropagation();
    const at = level(place(e), now.z);
    if (at) { now.went = true; move(now.i, at.map((v, a) => v + now.off[a])); }
  }, true);
  box.addEventListener('pointerup', end, true);
  box.addEventListener('pointercancel', end, true);
}
