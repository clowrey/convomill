// holder_view.js - the holder and the spindle's nose over the cutter in the 3D view: turned shapes, see-through so that the cut behind them stays visible, red where they hit something.
// Drawn after everything solid, so what stands before them hides them. ringMesh() is pure (node --test test_holder.mjs).
const AROUND = 40;
const VS = `attribute vec3 aPos; attribute vec3 aNorm; uniform mat4 uMvp; uniform vec3 uOrigin, uAt; varying vec3 vN;
void main() { vN = aNorm; gl_Position = uMvp * vec4(aPos + uAt - uOrigin, 1.0); }`;
const FS = `precision mediump float; uniform vec4 uCol; uniform vec3 uKeyDir, uFillDir; varying vec3 vN;
void main() { vec3 n = normalize(vN); float l = 0.5 + 0.5 * abs(dot(n, uKeyDir)) + 0.2 * abs(dot(n, uFillDir)); gl_FragColor = vec4(uCol.rgb * l, uCol.a); }`;
const QUIET = [0.62, 0.67, 0.74, 0.26], BAD = [0.95, 0.22, 0.18, 0.6];

/** rows of [wide below, wide above, high] standing on each other from `up` over the tip -> triangles, as position and normal: their sides, and the flat rings where the width changes */
export function ringMesh(rows, up) {
  const out = [], at = (r, a, z) => [r * Math.cos(a), r * Math.sin(a), z];
  const band = (r0, z0, r1, z1) => {
    const l = Math.hypot(r1 - r0, z1 - z0) || 1, [nr, nz] = [(z1 - z0) / l, -(r1 - r0) / l];
    for (let i = 0; i < AROUND; i++) {
      const [a, b] = [i, i + 1].map((k) => k * 2 * Math.PI / AROUND), [na, nb] = [a, b].map((t) => [nr * Math.cos(t), nr * Math.sin(t), nz]), q = [[at(r0, a, z0), na], [at(r0, b, z0), nb], [at(r1, b, z1), nb], [at(r1, a, z1), na]];
      for (const k of [0, 1, 2, 0, 2, 3]) out.push(...q[k][0], ...q[k][1]);
    }
  };
  let z = up, was = 0;
  for (const [a, b, high] of rows) { if (Math.abs(a / 2 - was) > 1e-6) band(was, z, a / 2, z); band(a / 2, z, b / 2, z + high); z += high; was = b / 2; }
  band(was, z, 0, z);
  return new Float32Array(out);
}

/** {set(rows, up): what is drawn, from so far over the tip on; null: nothing, at(p): where the tip is, or null, bad(on), fade(how much of it is gone, 0 to 1), draw(frame)}; null without WebGL */
export function createHolderView(gl) {
  if (!gl) return null;
  const sh = (type, text) => { const s = gl.createShader(type); gl.shaderSource(s, text); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; }, prog = gl.createProgram();
  for (const s of [sh(gl.VERTEX_SHADER, VS), sh(gl.FRAGMENT_SHADER, FS)]) { gl.attachShader(prog, s); gl.deleteShader(s); }
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  const u = Object.fromEntries(['uMvp', 'uOrigin', 'uAt', 'uCol', 'uKeyDir', 'uFillDir'].map((n) => [n, gl.getUniformLocation(prog, n)])), where = [gl.getAttribLocation(prog, 'aPos'), gl.getAttribLocation(prog, 'aNorm')], buffer = gl.createBuffer();
  let count = 0, tip = null, red = false, gone = 0;
  return {
    set(rows, up = 0) { count = 0; if (!rows) return; const data = ringMesh(rows, up); gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); count = data.length / 6; },
    at(p) { tip = p; },
    bad(on) { red = on; },
    fade(v) { gone = v; },
    get any() { return count > 0 && !!tip; },
    draw(f) {
      if (!count || !tip) return;
      gl.useProgram(prog);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      where.forEach((l, i) => { if (l >= 0) { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 3, gl.FLOAT, false, 24, i * 12); } });
      gl.uniformMatrix4fv(u.uMvp, false, f.M);
      for (const [n, v] of [['uOrigin', f.origin], ['uAt', tip], ['uKeyDir', f.keyDir], ['uFillDir', f.fillDir]]) gl.uniform3fv(u[n], v);
      gl.uniform4fv(u.uCol, (red ? BAD : QUIET).map((v, i) => (i === 3 ? v * (1 - gone) : v)));
      // (only the sides that look this way, and nothing is hidden by them: what is behind stays to be seen)
      const mixes = gl.isEnabled(gl.BLEND), culls = gl.isEnabled(gl.CULL_FACE);
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArrays(gl.TRIANGLES, 0, count);
      gl.depthMask(true);
      if (!mixes) gl.disable(gl.BLEND);
      if (!culls) gl.disable(gl.CULL_FACE);
      for (const l of where) if (l >= 0) gl.disableVertexAttribArray(l);
    },
  };
}
