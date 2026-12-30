// pretend_gl.mjs - a pretend graphics card for tests in node: a WebGL2 context that draws nothing, but keeps the books. What was made and not given back
// (textures, buffers, framebuffers, programs, ... and their bytes), how much one draw call hands the card at once, what is used that belongs to a context that is
// gone; and it can be lost and come back as a real one: every call does nothing then, whatever is made is null, and the canvas hears of it a little later.
//   const card = pretendGl(canvas);  card.gl, card.count(), card.bytes, card.lose(), card.restore(), card.wrong (what a real one would refuse)
const BYTES = { RGBA8: 4, RG8: 2, RGBA32F: 16, RG32F: 8, RGBA32UI: 16, RG32UI: 8, DEPTH_COMPONENT24: 4, DEPTH_COMPONENT32F: 4 };
const numbers = new Map(), names = new Map();
/** every constant has a number of its own; those that are reckoned with lie in a row */
function constant(name) {
  let n = numbers.get(name);
  if (n !== undefined) return n;
  const row = /^(TEXTURE|COLOR_ATTACHMENT)(\d+)$/.exec(name), bits = { DEPTH_BUFFER_BIT: 256, STENCIL_BUFFER_BIT: 1024, COLOR_BUFFER_BIT: 16384 }[name];
  n = bits ?? (name === 'NONE' || name === 'NO_ERROR' ? 0 : row ? (row[1] === 'TEXTURE' ? 33984 : 36064) + Number(row[2]) : 100000 + numbers.size);
  numbers.set(name, n);
  names.set(n, name);
  return n;
}
if (!globalThis.WebGL2RenderingContext) globalThis.WebGL2RenderingContext = class WebGL2RenderingContext {};

const KINDS = ['Texture', 'Buffer', 'Framebuffer', 'Renderbuffer', 'Program', 'Shader', 'VertexArray', 'Sync'];
/** parallel: it says when a shader is done; slowBuild(): is a long shader still being built?; refuses(): can't it be built at all?; gpuMs({pixels, rays, verts, heavy}): what one draw call takes; now(): its clock; refuse: no context can be had */
export function pretendGl(canvas, { parallel = true, slowBuild = () => false, refuses = () => false, gpuMs = () => 0, now = () => performance.now(), loser = true } = {}) {
  let age = 0, lost = false, busyUntil = 0;
  const live = new Set(), wrong = [], draws = [], bound = {}, on = new Set();
  const card = { live, wrong, draws, made: {}, most: 0, bytes: 0, given: 0, sent: 0, flushes: 0, links: [], building: 0, mostBuilding: 0, afterCall: null };
  const take = (o, n) => { card.bytes += n - (o.bytes || 0); if (n > (o.bytes || 0)) card.given += n - (o.bytes || 0); o.bytes = n; card.most = Math.max(card.most, card.bytes); };
  const make = (kind) => { if (lost) return null; const o = { kind, age, bytes: 0, src: [] }; live.add(o); card.made[kind] = (card.made[kind] || 0) + 1; return o; };
  const drop = (o) => { if (!o || lost || o.age !== age || !live.has(o)) return; take(o, 0); live.delete(o); if (o.kind === 'Program') for (const s of o.shaders || []) if (s.flagged) live.delete(s); };
  const good = (o, call) => { if (o && !lost && (o.age !== age || !live.has(o))) wrong.push(`${call}: a ${o.kind} ${o.age !== age ? 'of a context that is gone' : 'that was given back'}`); return o; };
  const long = (p) => p.src.join('').length > 12000;
  let box = [0, 0, 1, 1], cut = [0, 0, 1, 1], program = null, set = new Map(), fb = null, vao = null;
  const plain = { elements: null };
  const values = (name) => { for (const [u, v] of set) if (u.program === program && u.name === name) return v; return null; };
  function drew(verts, many = 1) {
    if (lost) return;
    if (!program) { wrong.push('draw without a program'); return; }
    const w = on.has(constant('SCISSOR_TEST')) ? [Math.min(cut[2], box[2]), Math.min(cut[3], box[3])] : [box[2], box[3]], heavy = program.src.join('').includes('traceStock');
    const d = { program, heavy, pixels: heavy ? w[0] * w[1] : 0, rays: heavy ? values('uRays') || 1 : 0, verts: verts * many, flush: card.flushes, off: !!fb };
    d.ms = gpuMs(d);
    busyUntil = Math.max(busyUntil, now()) + d.ms;
    draws.push(d);
  }
  const f = {
    canvas,
    isContextLost: () => lost,
    getContextAttributes: () => ({ antialias: true }),
    getExtension: (n) => (lost ? null : n === 'WEBGL_lose_context' && loser ? { loseContext: () => card.lose(true), restoreContext: () => card.restore() } : n === 'KHR_parallel_shader_compile' && parallel ? { COMPLETION_STATUS_KHR: constant('DONE') } : n === 'EXT_color_buffer_float' ? {} : null),
    getParameter: (p) => (lost ? null : /MAX_/.test(names.get(p)) ? 16384 : 0),
    getError: () => (lost ? constant('CONTEXT_LOST_WEBGL') : 0),
    shaderSource: (s, t) => { good(s, 'shaderSource'); if (s) s.src = [t]; },
    getShaderParameter: () => (lost ? null : true), getShaderInfoLog: () => (lost ? null : ''), getProgramInfoLog: () => (lost ? null : ''),
    attachShader: (p, s) => { good(p, 'attachShader'); good(s, 'attachShader'); if (p && s) { p.src.push(...s.src); (p.shaders ||= []).push(s); } },
    deleteShader: (s) => { if (s && live.has(s)) { s.flagged = true; if (![...live].some((p) => p.kind === 'Program' && (p.shaders || []).includes(s))) live.delete(s); } },
    linkProgram: (p) => { if (lost || !p) return; good(p, 'linkProgram'); p.began = now(); if (long(p)) { card.links.push(p); p.done = false; card.building = [...live].filter((q) => q.kind === 'Program' && q.done === false).length; card.mostBuilding = Math.max(card.mostBuilding, card.building); } },
    getProgramParameter: (p, what) => { if (lost) return null; good(p, 'getProgramParameter'); if (what === constant('DONE') && long(p) && slowBuild(p)) return false; if (what === constant('LINK_STATUS') && long(p) && refuses(p)) return false; if (long(p)) p.done = true; return true; },
    getAttribLocation: (p) => (lost || !p ? -1 : 0), getUniformLocation: (p, name) => (lost || !p ? null : { program: p, name }),
    useProgram: (p) => { good(p, 'useProgram'); if (!lost) program = p; },
    bindTexture: (t, o) => { good(o, 'bindTexture'); if (!lost) bound[t] = o; },
    bindBuffer: (t, o) => { good(o, 'bindBuffer'); if (lost) return; if (o) { const index = names.get(t) === 'ELEMENT_ARRAY_BUFFER'; if (o.index !== undefined && o.index !== index) wrong.push('bindBuffer: one for indices is never one for corners'); o.index = index; } if (names.get(t) === 'ELEMENT_ARRAY_BUFFER') (vao || plain).elements = o; bound[t] = o; },
    bindFramebuffer: (_t, o) => { good(o, 'bindFramebuffer'); if (!lost) fb = o; }, bindRenderbuffer: (_t, o) => { good(o, 'bindRenderbuffer'); if (!lost) bound.rb = o; }, bindVertexArray: (o) => { good(o, 'bindVertexArray'); if (!lost) vao = o; },
    framebufferTexture2D: (_t, _a, _k, o) => { good(o, 'framebufferTexture2D'); },
    texImage2D: (t, _l, inside, w, h) => { if (!lost && bound[t]) take(bound[t], w * h * (BYTES[names.get(inside)] || 4)); },
    texStorage2D: (t, _n, inside, w, h) => { if (!lost && bound[t]) take(bound[t], w * h * (BYTES[names.get(inside)] || 4)); },
    texStorage3D: (t, _n, inside, w, h, d) => { if (!lost && bound[t]) take(bound[t], w * h * d * (BYTES[names.get(inside)] || 4)); },
    renderbufferStorage: (_t, _k, w, h) => { if (!lost && bound.rb) take(bound.rb, w * h * 4); },
    bufferData: (t, data) => { if (lost) return; const b = names.get(t) === 'ELEMENT_ARRAY_BUFFER' ? (vao || plain).elements : bound[t]; if (b) take(b, data.byteLength ?? data); else wrong.push('bufferData without a buffer'); },
    checkFramebufferStatus: () => constant(lost ? 'FRAMEBUFFER_UNSUPPORTED' : 'FRAMEBUFFER_COMPLETE'),
    viewport: (...v) => { box = v; }, scissor: (...v) => { cut = v; }, enable: (k) => on.add(k), disable: (k) => on.delete(k), isEnabled: (k) => on.has(k),
    drawArrays: (_k, _f, n) => drew(n), drawElements: (_k, n) => drew(n), drawArraysInstanced: (_k, _f, n, many) => drew(n, many),
    flush: () => { card.flushes += 1; }, finish: () => { card.flushes += 1; }, readPixels: (_x, _y, _w, _h, _f, _t, px) => { card.flushes += 1; if (!lost && card.pixels && ArrayBuffer.isView(px)) card.pixels(px); }, getBufferSubData: (_t, _from, px) => { if (!lost && card.pixels) card.pixels(px); },
    fenceSync: () => { const s = make('Sync'); if (s) s.until = busyUntil; return s; }, getSyncParameter: (s) => constant(!lost && now() >= s.until ? 'SIGNALED' : 'UNSIGNALED'),
  };
  for (const k of KINDS) { f[k === 'Sync' ? 'fence' : `create${k}`] ||= () => make(k); f[`delete${k}`] ||= drop; }
  for (const k of ['1f', '2f', '3f', '4f', '1i', '1fv', '2fv', '3fv', '4fv', '4iv']) f[`uniform${k}`] = (u, v) => { if (lost || !u) return; if (u.program !== program) wrong.push(`uniform ${u.name} of another program`); set.set(u, v); };
  const nothing = () => {};
  card.gl = new Proxy(Object.create(globalThis.WebGL2RenderingContext.prototype), {
    get(_t, k) {
      if (typeof k !== 'string') return undefined;
      if (/^[A-Z][A-Z_0-9]+$/.test(k)) return constant(k);
      const g = f[k];
      if (typeof g !== 'function') return k === 'canvas' ? canvas : g || nothing;
      // (afterCall: a test that loses it right after some call)
      return card.afterCall ? (...a) => { const r = g(...a); if (card.afterCall) card.afterCall(k, card); return r; } : g;
    },
    has: (_t, k) => k in f,
  });
  card.tell = (type) => { const e = canvas.fire ? canvas.fire(type) : { defaultPrevented: true }; card.prevented = e.defaultPrevented; };
  /** the context is lost: at once for every call, and the page hears of it later. later: how that is done */
  card.lose = () => { if (lost) return; lost = true; age += 1; live.clear(); card.bytes = 0; program = fb = vao = null; plain.elements = null; for (const k of Object.keys(bound)) delete bound[k]; setTimeout(() => card.tell('webglcontextlost'), 0); };
  card.restore = () => { if (!lost || card.never) return; lost = false; set = new Map(); on.clear(); setTimeout(() => card.tell('webglcontextrestored'), 0); };
  card.count = () => { const n = {}; for (const o of live) if (o.kind !== 'Sync') n[o.kind] = (n[o.kind] || 0) + 1; return n; };
  Object.defineProperty(card, 'lost', { get: () => lost });
  return card;
}
