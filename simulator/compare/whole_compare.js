// whole_compare.js - COMPARE for a program that cuts a part from several sides, once all of them are cut: every place of the finished piece is held against the
// part as the side saw it that cut there (or that looks at it, where nothing was cut). stock_hd.js builds this into a shader of its own, made when it is first
// needed; the heights of the part from each side come from part_view.js.
export const SIDES_MOST = 6;

/** in the shader of stock_hd.js: uTurn, uShift, uBefore and under() are there */
export const WHOLE_GLSL = `
uniform highp sampler2DArray uMaps;           // layer 0: this holding's, 1 and on: those before it. red: the part's height, green: what a thread or an engraved line may go down to
uniform vec4 uRect[${SIDES_MOST}]; uniform float uLow[${SIDES_MOST}];
vec3 heldTo(int k, vec3 p, bool side) {
  ivec2 size = textureSize(uMaps, 0).xy;
  vec2 at = (p.xy - uRect[k].xy) / uRect[k].zw * vec2(size), pace = max(vec2(0.5), 0.5 * uTol / uRect[k].zw * vec2(size));
  float low = 1e9, high = -1e9;
  for (int j = -2; j <= 2; ++j) for (int i = -2; i <= 2; ++i) {
    ivec2 q = ivec2(floor(at + vec2(i, j) * pace));
    float z = any(lessThan(q, ivec2(0))) || any(greaterThanEqual(q, size)) ? -1e9 : texelFetch(uMaps, ivec3(q, k), 0).r;
    low = min(low, z); high = max(high, z);
  }
  low = min(low, texelFetch(uMaps, ivec3(clamp(ivec2(floor(at)), ivec2(0), size - 1), k), 0).g);
  if (!side && p.z < low - uTol) return vec3(0.95, 0.2, 0.2);
  if (p.z > max(high, uLow[k]) + uTol || p.z < uLow[k] - uTol) return vec3(0.22, 0.55, 1.0);
  return vec3(0.70, 0.76, 0.80);
}
// who: the side before this one that cut here, -1: this one; raw: nothing did
vec3 wholeRgb(vec3 p, vec3 n, int who, float tag, bool raw) {
  bool seen = !raw || n.z > 0.7;
  if (!seen) for (int k = 0; k < uBefore; ++k) if (dot(n, vec3(0.0, 0.0, 1.0) * uTurn[k]) > 0.7) { who = k; seen = true; break; }
  vec3 q = p, m = n;
  if (who >= 0) { q = uTurn[who] * p + uShift[who]; m = uTurn[who] * n; }
  if (!raw && m.z > 0.5) q += under(tag);
  return heldTo(who + 1, q, !seen);
}
`;

/** The maps as one texture: make(key, () => [{lo, span, z, floors, w, h, low}]) -> what stock_hd's setCompare() takes as `whole`; the same key: the same ones */
export function createWholeMaps(gl) {
  let made = null;
  const drop = () => { if (made) gl.deleteTexture(made.tex); made = null; };
  return {
    drop,
    make(key, layers) {
      if (made && made.key === key) return made;
      drop();
      const all = layers(), { w, h } = all[0], tex = gl.createTexture(), data = new Float32Array(w * h * 2);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RG32F, w, h, all.length);
      all.forEach((q, k) => {
        for (let i = 0; i < w * h; i++) { data[2 * i] = q.z[i] === -Infinity ? -1e9 : q.z[i]; data[2 * i + 1] = q.floors[i] < Infinity ? q.floors[i] : 1e9; }
        gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, k, w, h, 1, gl.RG, gl.FLOAT, data);
      });
      for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, p, gl.NEAREST);
      for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, p, gl.CLAMP_TO_EDGE);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
      made = { key, tex, rects: all.flatMap((q) => [q.lo[0], q.lo[1], q.span[0], q.span[1]]), low: all.map((q) => q.low) };
      return made;
    },
  };
}
