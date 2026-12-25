// FINISH cutter in tool coordinates, with its tip at Z0. The flute section
// is illustrative. Diameter, tip and corner geometry use the stock cutter.
import { DEFAULT_FLUTES, HELIX_DEG } from '../tool-marks/finish.js';
import { faceLift, LIP_STEP, WEAR_BEVEL, WEAR_WIDTH } from '../tool-marks/flute_sweep.js';

export function spindleTurns(segments, overrides) {
  const turns = new Float64Array(segments.length + 1);
  segments.forEach((s, i) => {
    const speed = overrides.get(s?.tool)?.speed ?? 1;
    turns[i + 1] = turns[i] + (s?.turns || 0) * speed;
  });
  return turns;
}

export function rotationAt(turns, i, fraction, divisor) {
  // M3 is clockwise when looking down the spindle from above.
  return -(turns[i] + (turns[i + 1] - turns[i]) * fraction) / divisor;
}

// One pitch from the cutting edge through primary and secondary clearance
// into the chip gullet. Repeated stations split the normals at ground facets.
// The final stations turn back towards the lip for a positive radial rake.
const section = [
  [0, 1, 1.34], [0.012, 0.998, 1.34], [0.012, 0.998, 0.98],
  [0.075, 0.968, 0.98], [0.075, 0.968, 0.73],
  [0.135, 0.902, 0.73], [0.19, 0.84, 0.73], [0.19, 0.84, 0.54],
  [0.25, 0.733, 0.54], [0.31, 0.651, 0.49], [0.37, 0.592, 0.46],
  [0.43, 0.553, 0.43], [0.49, 0.522, 0.40], [0.55, 0.50, 0.36],
  [0.61, 0.479, 0.34], [0.67, 0.46, 0.32], [0.73, 0.445, 0.31],
  [0.79, 0.441, 0.33], [0.85, 0.45, 0.4], [0.90, 0.477, 0.48],
  [0.93, 0.52, 0.60, 0.964], [0.95, 0.586, 0.74, 0.999],
  [0.964, 0.66, 0.78, 1.013], [0.975, 0.74, 0.81, 1.018],
  [0.975, 0.74, 1.02, 1.018], [0.99, 0.86, 1.02, 1.008], [1, 1, 1.02],
];

export function cutterMesh(tool, flutes, dishSlope = 0, detail = 1, wear = 0) {
  const [shape, r, p1, p2] = tool;
  const corner = shape === 1 ? r : shape === 2 ? p1 : 0;
  const tip = shape === 3 || shape === 4 ? p1 : r - corner;
  const shoulder = shape === 3 ? (r - tip) / p2 : shape === 4 ? p2 : corner;
  const twist = Math.tan(HELIX_DEG * Math.PI / 180) / r;
  const rings = [];
  // Radius, height, flute depth factor, radial/Z components of the smooth
  // swept normal and a shank flag. Duplicate corners keep the edges sharp.
  const ring = (rad, z, depth, nr, nz, steel = 0) => rings.push({ rad, z, depth, nr, nz, steel });
  const dish = shape === 0 ? dishSlope : 0;
  if (shape === 0 && wear > 0) {
    const land = r-wear/WEAR_BEVEL;
    const flat = land-WEAR_WIDTH;
    const relief = wear/WEAR_WIDTH;
    ring(0,faceLift(r,0,wear,dish),1,flat>0 ? -dish : -dish-relief,-1);
    if (flat > 0) ring(flat,faceLift(r-flat,0,wear,dish),1,-dish,-1);
    ring(land,0,1,-dish-relief,-1);
    ring(land,0,1,WEAR_BEVEL,-1);
    ring(r,wear,1,WEAR_BEVEL,-1);
  } else {
    ring(0, tip*dish, 1, -dish, -1);
    if (tip > 0) ring(tip, 0, 1, -dish, -1);
  }
  if (corner) {
    for (let j = 1; j <= 18*detail; j++) {
      const a = Math.PI * j / (36*detail);
      ring(tip + corner*Math.sin(a), corner*(1-Math.cos(a)), 1, Math.sin(a), -Math.cos(a));
    }
  } else if (shape === 4) {                       // a corner rounding cutter's hollow, and its shoulder
    for (let j = 0; j <= 18*detail; j++) { const a = Math.PI * j / (36*detail); ring(tip + p2*(1-Math.cos(a)), p2*Math.sin(a), 1, Math.cos(a), -Math.sin(a)); }
  } else if (shape === 3) {
    for (let j = 0; j <= 16*detail; j++) ring(tip + (r-tip)*j/(16*detail), shoulder*j/(16*detail), 1, 1, -p2);
  }
  const fluteEnd = Math.max(4*r, shoulder + 2*r);
  const flankStart = shape === 0 ? wear : shoulder;
  for (let j = 0; j <= 48*detail; j++) ring(r, flankStart + (fluteEnd-flankStart)*j/(48*detail), 1, 1, 0);
  for (let j = 1; j <= 10; j++) {
    const t = j/10;
    ring(r, fluteEnd + 0.65*r*t, 1 - t*t*(3-2*t), 1, 0);
  }
  const h = Math.max(6*r, fluteEnd + 1.5*r);
  const shank = fluteEnd + 0.65*r;
  for (let j = 0; j <= 16; j++) ring(r, shank + (h - 0.06*r - shank)*j/16, 0, 1, 0, 1);
  ring(r * 0.94, h, 0, 1, 1, 1);
  ring(r * 0.94, h, 0, 0, 1, 1);
  ring(0, h, 0, 0, 1, 1);
  const vertices = [], indices = [];
  const core = Math.min(1, 3 / flutes);
  for (let tooth = 0; tooth < flutes; tooth++) {
    for (let j = 0; j < rings.length; j++) {
      const { rad, z, depth, nr, nz, steel } = rings[j];
      for (let k = 0; k < section.length; k++) {
        const [, factor, brightness] = section[k];
        const pitch = 2*Math.PI/flutes;
        const angle = ([u,,, hook = u]) => pitch*(u + depth*(hook-u));
        const u = section[k][0];
        const setback = shape === 0 && (nz < 0 || z === flankStart)
          ? wear*LIP_STEP*((tooth ? 1-u : 0) + (tooth+1 < flutes ? u : 0)) : 0;
        const a = tooth*pitch + angle(section[k]) + (z+setback)*twist;
        const ca = Math.cos(a), sa = Math.sin(a);
        const ratio = 1 - depth*core*(1-factor);
        const left = section[Math.max(0,k-1)], right = section[Math.min(section.length-1,k+1)];
        // Signed angular step keeps the rake normal pointing into the
        // gullet even where the face is radial or hooks behind the lip.
        const dr = depth*core*(right[1]-left[1]);
        const arc = ratio*(angle(right)-angle(left));
        const nx = nr*(arc*ca + dr*sa), ny = nr*(arc*sa - dr*ca);
        const normalZ = nz*ratio*arc + nr*rad*ratio*dr*twist;
        // Axial relief behind the end teeth leaves only the edges at Z0.
        const lift = rad*(1-ratio)*0.55*Math.max(0, 1-z/r);
        const index = vertices.length / 12;
        vertices.push(rad*ca, rad*sa, z+lift+setback, nx, ny, normalZ, nr*ca, nr*sa, nz,
          ratio, 1-depth*(1-brightness), steel);
        if (j && k) {
          const below = index-section.length;
          indices.push(below-1, below, index, below-1, index, index-1);
        }
      }
    }
  }
  return { vertices: new Float32Array(vertices), indices: new Uint32Array(indices) };
}

const VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec3 aEnvelope;
layout(location=3) in vec3 aMaterial;
uniform mat4 uMvp;
uniform vec3 uTip;
uniform mat2 uSpin;
uniform float uBlur;
out vec3 vN, vBase;
void main() {
  vec3 pos = aPos;
  pos.xy = uSpin * pos.xy * mix(aMaterial.x, 1.0, uBlur);
  vN = mix(normalize(aNormal), normalize(aEnvelope), uBlur);
  vN.xy = uSpin * vN.xy;
  vec3 carbide = vec3(0.94,0.67,0.29) * mix(aMaterial.y, 0.74, uBlur);
  vBase = mix(carbide, vec3(0.7,0.77,0.84), aMaterial.z);
  gl_Position = uMvp * vec4(uTip + pos, 1.0);
}`;
const FS = `#version 300 es
precision highp float;
in vec3 vN, vBase;
uniform vec3 uView, uKey, uFill;
out vec4 color;
void main() {
  vec3 n = normalize(vN);
  float key = max(0.0,dot(n,uKey)), fill = max(0.0,dot(n,uFill));
  float glint = max(0.0,dot(n,normalize(uView+uKey)));
  float rim = pow(1.0-clamp(dot(n,uView),0.0,1.0),3.0);
  float strip = dot(n,normalize(uKey-uFill));
  float reflection = exp(-95.0*(strip-0.34)*(strip-0.34)) + 0.45*exp(-52.0*(strip+0.62)*(strip+0.62));
  vec3 lit = vBase*(0.22+0.7*key+0.3*fill+0.26*rim);
  color = vec4(lit+vec3(1.0,0.95,0.86)*(0.5*pow(glint,56.0)+0.16*pow(glint,9.0)+0.36*reflection),1.0);
}`;

export function createCutter(gl, link) {
  const program = link(VS, FS);
  const vao = gl.createVertexArray(), vbo = gl.createBuffer(), ibo = gl.createBuffer();
  const uniform = name => gl.getUniformLocation(program, name);
  const u = Object.fromEntries(['uMvp','uTip','uSpin','uView','uKey','uFill','uBlur'].map(k => [k, uniform(k)]));
  let key = '', count = 0, lastTurn = null, blur = 0;
  return function draw(frame, tool, tip, turns, flutes = DEFAULT_FLUTES, held = false, dish = 0, wear = 0) {
    // Refine the lip as its projected radius grows, reusing the same mesh
    // between zoom thresholds while the spindle turns.
    const radiusPx = tool[1]*frame.h*Math.hypot(frame.M[1],frame.M[5],frame.M[9])/2;
    const detail = radiusPx > 1400 ? 8 : radiusPx > 180 ? 3 : 1;
    const next = tool.join(',') + '/' + flutes + '/' + dish + '/' + detail + '/' + wear;
    gl.bindVertexArray(vao);
    if (key !== next) {
      const mesh = cutterMesh(tool, flutes, dish, detail, wear);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
      for (let i = 0; i < 4; i++) {
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 48, i*12);
      }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
      count = mesh.indices.length;
      key = next;
      lastTurn = null;
    }
    gl.useProgram(program);
    const angle = 2 * Math.PI * (turns % 1);
    const c = Math.cos(angle), s = Math.sin(angle);
    // Fade to the swept envelope above the display's sampling limit.
    if (held || lastTurn == null) blur = 0;
    else if (turns !== lastTurn) {
      const teeth = Math.abs(turns - lastTurn)*flutes;
      blur = Math.min(1, Math.max(0, (teeth-0.2)/0.3));
    }
    lastTurn = turns;
    gl.uniform1f(u.uBlur, blur);
    gl.uniformMatrix2fv(u.uSpin, false, [c,s,-s,c]);
    gl.uniformMatrix4fv(u.uMvp, false, frame.M);
    gl.uniform3fv(u.uTip, [tip[0]-frame.origin[0], tip[1]-frame.origin[1], tip[2]-frame.origin[2]]);
    gl.uniform3fv(u.uView, frame.viewDir);
    gl.uniform3fv(u.uKey, frame.keyDir);
    gl.uniform3fv(u.uFill, frame.fillDir);
    gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);
    gl.bindVertexArray(null);
  };
}
