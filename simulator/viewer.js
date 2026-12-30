// viewer.js - 3D toolpath viewer for the result of simulate() (classic/gcode-engine).
//
// No dependencies and no network use: it draws with WebGL, or with a canvas 2D fallback when
// WebGL is not available, so it also runs in a sandboxed iframe.
//
//   import { createViewer } from './viewer.js';
//   const v = createViewer(document.getElementById('view'));
//   v.setResult(simulate(text));
//
// Rapids are dashed and grey, feeds and arcs solid, probe moves magenta. Colour feeds by tool or
// by source line. Mouse: left drag orbits about the point of the part under the pointer, or beside the part about
// its middle, right drag (or shift + left) pans, wheel zooms at the pointer; one finger orbits and two fingers pinch, pan and twist on touch screens (a twist turns
// the view in the screen's plane, about the point between the fingers). A click on the path calls
// onPick(segment). The API is described in docs/gcode-engine.md (section Viewer).

export const PALETTE = ['#4fc3f7', '#ffb74d', '#81c784', '#e57373', '#ba68c8', '#fff176', '#4db6ac', '#f06292',
  '#aed581', '#7986cb', '#ff8a65', '#90a4ae'];
const RAPID_COLOR = '#8f9aa8';
const PROBE_COLOR = '#ff4dff';
const HIGHLIGHT_COLOR = '#ffffff';
const CLEAR = 0.2;          // how much each face of a block that is seen through takes of what is behind it
const VIEWS = {
  top: [-90, 90],
  front: [-90, 0],
  side: [0, 0],
  iso: [-45, 35.264],
  // one side of the part, seen a little askew
  'on-top': [-45, 35.264], 'on-bottom': [-45, -35.264], 'on-front': [-65, 25], 'on-back': [115, 25], 'on-left': [-155, 25], 'on-right': [-25, 25],
};

function hexRgb(h) {
  const n = parseInt(h.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
function hslRgb(h, s, l) {
  const f = (n) => {
    const k = (n + h * 12) % 12;
    const a = s * Math.min(l, 1 - l);
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0), f(8), f(4)];
}
const cssRgb = (c) => `rgb(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)})`;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
function normalize3(v) {
  const L = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / L, v[1] / L, v[2] / L];
}

function fmtTime(sec) {
  if (!isFinite(sec)) return '-';
  const s = Math.max(0, sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s - h * 3600 - m * 60;
  const ss = r.toFixed(1).padStart(4, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

const VS = `
attribute vec3 aPos; attribute vec3 aCol; attribute float aDist; attribute float aRapid;
uniform mat4 uMvp; uniform vec2 uShift;
varying vec3 vCol; varying float vDist; varying float vRapid;
void main() {
  vCol = aCol; vDist = aDist; vRapid = aRapid;
  gl_Position = uMvp * vec4(aPos, 1.0);
  gl_Position.xy += uShift * gl_Position.w;   // screen-space nudge (thick highlight)
}`;
const FS = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform float uDash; uniform float uDim; uniform vec4 uOverride; uniform vec3 uBg; uniform float uLets; uniform float uRapids;
varying vec3 vCol; varying float vDist; varying float vRapid;
void main() {
  if (vRapid > 0.5 && fract(vDist / uDash) > 0.55) discard;
  vec3 c = uOverride.a > 0.0 ? uOverride.rgb : vCol;
  gl_FragColor = vec4(mix(uBg, c, uDim), vRapid > 0.5 ? uLets * uRapids : uLets);
}`;

/** The matrix for corners that count from `from` in a program whose point p is at rows * p + shift in this one; origin: what M counts from */
export function movedMatrix(M, { rows, shift }, from, origin) {
  const out = new Float32Array(16), to = rows.map((r, i) => r[0] * from[0] + r[1] * from[1] + r[2] * from[2] + shift[i] - origin[i]);
  for (let i = 0; i < 4; i += 1) { for (let c = 0; c < 3; c += 1) out[c * 4 + i] = M[i] * rows[0][c] + M[4 + i] * rows[1][c] + M[8 + i] * rows[2][c]; out[12 + i] = M[i] * to[0] + M[4 + i] * to[1] + M[8 + i] * to[2] + M[12 + i]; }
  return out;
}

const STRIDE = 8; // x y z r g b dist rapid
const MOST_PIXELS = 9e6;   // of the canvas: a whole 4K display. The browser keeps about 40 bytes for each, and a picture for paper may ask for more than that


const VS_SOLID = `
attribute vec3 aPos; attribute vec3 aNorm; attribute vec3 aCol;
uniform mat4 uMvp; uniform vec3 uOrigin;
varying vec3 vNorm; varying vec3 vCol;
void main() {
  vNorm = aNorm; vCol = aCol;
  gl_Position = uMvp * vec4(aPos - uOrigin, 1.0);
}`;
const FS_SOLID = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec3 uKeyDir; uniform vec3 uFillDir; uniform vec3 uViewDir;
varying vec3 vNorm; varying vec3 vCol;
void main() {
  float nl = length(vNorm);
  vec3 n = nl > 1e-6 ? (gl_FrontFacing ? vNorm / nl : -vNorm / nl) : vec3(0.0, 0.0, 1.0);
  float key = max(dot(n, uKeyDir), 0.0) * 0.62;
  float fill = max(dot(n, uFillDir), 0.0) * 0.24;
  float amb = 0.22 + 0.14 * (0.5 + 0.5 * n.z);
  vec3 h = normalize(uKeyDir + uViewDir);
  float ndh = max(dot(n, h), 0.0);
  float spec = ndh > 0.0 ? pow(ndh, 28.0) * 0.22 : 0.0;
  vec3 lit = vCol * (amb + key) + vCol * fill * vec3(0.88, 0.94, 1.04) + mix(vec3(1.0), vCol, 0.5) * spec;
  gl_FragColor = vec4(clamp(lit, 0.0, 1.0), 1.0);
}`;
const SOLID_STRIDE = 9; // x y z nx ny nz r g b

// The stock traced into a picture of its own, put into the frame. One with fewer pixels than the frame stands as far
// back as the farthest of the four around: a path on the surface is not cut to pieces by it.
const VS_LAYER = `#version 300 es
out vec2 vUv;
void main() { vUv = vec2(gl_VertexID == 1 ? 2.0 : 0.0, gl_VertexID == 2 ? 2.0 : 0.0); gl_Position = vec4(vUv * 2.0 - 1.0, 0.0, 1.0); }`;
const FS_LAYER = `#version 300 es
precision highp float;
uniform sampler2D uCol; uniform highp sampler2D uDep; uniform bool uSame;
in vec2 vUv; out vec4 oCol;
void main() {
  oCol = texture(uCol, vUv);
  if (oCol.a < 0.004) discard;
  if (uSame) { gl_FragDepth = texelFetch(uDep, ivec2(gl_FragCoord.xy), 0).r; return; }
  ivec2 most = textureSize(uDep, 0) - 1, at = ivec2(floor(vUv * vec2(most + 1) - 0.5));
  float d = 0.0;
  for (int k = 0; k < 4; ++k) d = max(d, texelFetch(uDep, clamp(at + ivec2(k & 1, k >> 1), ivec2(0), most), 0).r);
  gl_FragDepth = d;
}`;

// Paces the per-pixel solid on slow graphics. One such frame can keep an integrated GPU busy for
// 50-100 ms, and the browser draws its own tabs and buttons on the same GPU: a new frame every
// display refresh left the whole window dead to touch and mouse while a program ran. So a frame is
// not started before the last one is finished, and after a slow one the GPU rests as long as it took.
export const PACE_FAST_MS = 30;    // frames up to this need no rest (a fast GPU's finished frame is seen 10 to 25 ms after it was sent)
export const PACE_MAX_REST_MS = 250;
export function createFramePacer(gl, now, later, onCost = () => {}) {
  if (!gl || typeof gl.fenceSync !== 'function') return { ready: () => true, drawn() {}, end() {}, costMs: 0 };
  let fence = null;
  let sent = 0;
  let seen = 0;       // when the frame was last known to be on the GPU still
  let cost = 0;
  let resume = 0;
  let polling = false;
  let rests = true;
  const poll = () => {
    polling = false;
    if (!fence) return;
    const t = now();
    // give up after 1 s (a lost context never signals)
    if (gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED && t - sent < 1000) {
      polling = true;
      seen = t;
      later(poll, 4);
      return;
    }
    gl.deleteSync(fence);
    fence = null;
    // asked late (the page was busy with something else): that is no time of the GPU's
    cost = Math.min(t - sent, seen - sent + 8);
    onCost(cost);
    resume = rests && cost > PACE_FAST_MS ? t + Math.min(cost, PACE_MAX_REST_MS) : 0;
  };
  return {
    ready: () => !fence && now() >= resume,
    /** call right after the frame's last GL command. short: a small piece of work, which needs no rest after it, however
     *  late it is seen to be done */
    drawn(short = false) {
      rests = !short;
      if (fence) gl.deleteSync(fence);
      fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      sent = seen = now();
      if (fence && !polling) { polling = true; later(poll, 4); }
    },
    /** the context is gone: what it had begun is never done */
    end() { fence = null; },
    get costMs() { return cost; },
  };
}

// ---------------------------------------------------------------- how sharp a frame may be (pure)
// Every pixel of the cut stock is traced, with four rays, so a frame costs as much as it has rays. While the view moves
// it gets as many as this computer or phone manages in time, judged by what its frames took: down at once, up slowly and
// not again and again. A GPU that keeps up never leaves 1. Rays go first: a pixel with one ray is as good as sharp, four
// rays in a pixel four times the size are not. Only the stock is drawn so (see layers below), never the lines.
export const LOOKS = [[1, 4], [1, 2], [1, 1], [0.8, 1], [0.66, 1], [0.5, 1], [0.4, 1], [0.33, 1], [0.25, 1], [0.2, 1]];   // [share of the display's pixels along each side, rays]
export const QUALITY = LOOKS.map(([q, rays]) => q * Math.sqrt(rays / 4));     // its square: the share of the work
const SLOW_MS = 20, GOAL_MS = 9, UP_MS = 12, STILL_MS = 390;     // for its pixels; what a frame takes besides (lag) comes on top
const LAG_MS = 8, LAG_MOST = 100, HOLDS_UP_MS = 33;
/** least: never less than this; start: the level to begin with (a phone is not asked for everything at once); known: {lag, full: what a picture with everything is likely to take, where that can be told beforehand};
 *  last: how much less than `least` it may be all the same while a picture takes over HOLDS_UP_MS even so: the whole page stands still that long each time */
export function createQuality(now, least = 0, start = 0, known = {}, last = least) {
  const levels = QUALITY.filter((q, i) => !i || q >= last), usual = levels.filter((q, i) => !i || q >= least).length;
  let level = Math.min(start, levels.length - 1), full = known.full || 0, slow = [], good = 0, raised = -Infinity, hold = 400, until = 0;
  let proven = 0, since = 0, seenAt = -Infinity;           // frames in time with every pixel; when the slow ones began
  let held = 0;                                          // the level it was at before it went up
  let lag = known.lag || LAG_MS, before = null, first = [];           // what fewer pixels don't make shorter: seen when the level goes down
  const cost = (q) => full * q * q;
  const fits = (most) => {
    let i = levels.findIndex((q) => cost(q) <= most);
    if (i >= 0 && i < usual) return i;
    i = usual - 1;
    while (i < levels.length - 1 && cost(levels[i]) > HOLDS_UP_MS) i += 1;
    return i;
  };
  if (full) level = Math.max(level, fits(GOAL_MS));
  /** one level's frames against those of the level before: the part that did not shrink with the pixels is lag */
  function learn(q, ms) {
    const share = (q / before.q) ** 2, was = before.ms;
    before = null;
    const fixed = Math.min(LAG_MOST, ms, (ms - share * was) / (1 - share));
    if (fixed < lag + 3) return;
    lag = fixed;
    full = Math.max(0, was - lag);
    // (step by step, and not all the way up at once: a few dots that take very long are as slow in a small picture as in a middle one, and the sharp one is slower yet by far)
    level = Math.max(level - 1, Math.min(level, fits(GOAL_MS)));
    until = now() + hold;
    slow = [];
  }
  return {
    get moving() { return Math.min(levels[level], this.still); },
    get still() { return levels[fits(STILL_MS)]; },
    /** a whole sharp frame is no trouble */
    get free() { return !level && full <= 40; },
    /** there is so many times as much to draw now as in the last picture. Up it goes only when the pictures say so; down at once: the first one that is too much holds the page up for a second */
    heavier(by) { if (!full) return; full *= by; if (by > 1 && cost(levels[level]) > SLOW_MS) level = Math.max(level, fits(GOAL_MS)); },
    /** what a frame takes besides its pixels, as far as it is known */
    get lag() { return lag; },
    get level() { return level; },
    /** a frame drawn at q took ms; moving: one of many */
    measured(ms, q, moving) {
      const at = now();
      if (ms < lag) lag = Math.max(LAG_MS, ms);
      const one = Math.max(0, ms - lag) / (q * q);
      // nothing was drawn for a while: what was slow before that is no part of what is slow now. (A very slow frame takes
      // longer than the pacer waits to see it done, and the GPU rests after it.)
      if (at - ms - seenAt > 300 + 2 * ms) slow = [];
      seenAt = at;
      // a sharp frame at rest says what sharp ones take better than any guess from small ones
      if (!moving && one < full) full = one;
      if (moving && before && q < before.q) {
        first.push(ms);
        if (first.length === 4) { learn(q, Math.min(...first)); return; }
      }
      if (ms > SLOW_MS + lag) {
        good = 0;
        if (!slow.length) since = at - ms;
        slow.push([one, ms]);
        // a late frame or two say nothing: the computer was busy with something else, or got a new program for its GPU
        if (slow.length < (slow.every((f) => f[1] > 150) ? 2 : 4)) return;
        // one that has shown it keeps up was held up by something else, or its GPU was asleep and is waking, unless it goes on
        if (proven > 20 && at - since < 2000) return;
        proven = 0;
        full = Math.min(...slow.map((f) => f[0]));
        const quickest = Math.min(...slow.map((f) => f[1]));
        slow = [];
        const again = at - raised < 4000 && held > level;
        if (again) hold = Math.min(hold * 3, 60000);         // it was too much again: back to where it was, and wait longer the next time
        const to = again ? held : Math.max(Math.min(level + (moving ? 1 : 0), Math.max(level, usual - 1)), fits(GOAL_MS));
        if (to > level) { before = { q, ms: quickest }; first = []; }
        level = to;
        until = at + hold;
        return;
      }
      slow = [];
      if (q === 1) proven += 1;
      full += (one - full) * (one > full ? 0.1 : 0.3);
      if (!moving || !level) return;
      good += 1;
      if (good < 10 || at < until) return;
      // up to what it should manage; and one level up from time to time all the same, since that is only a guess
      const was = level;
      if (fits(UP_MS) < level) level = Math.max(fits(UP_MS), level - 2);
      else if (good >= 60) level -= 1;
      else return;
      held = was;
      raised = at;
      good = 0;
    },
  };
}

// ---------------------------------------------------------------- a sharp picture strip by strip (pure)
// How many rows of it to trace at a time: about STRIP_MS of work each, so that the page can draw in between. What a strip
// takes tells how dense the picture is there, but it is seen to be done late (lag), and that is no reason for smaller
// ones; and after rows of empty background the next ones may be full, so they never grow far beyond what fits on average.
const STRIP_MS = 20;
export function createStrips() {
  let lag = Infinity, rows = 1, usual = 1, least = 1, goal = STRIP_MS, spent = 0, ref = null;
  return {
    /** h: rows in all; workMs: what all of them take; lagMs: what is known of the lag; careful: they may take far more than that, so it begins small */
    start(h, workMs, lagMs, careful = false) {
      goal = Math.max(STRIP_MS, lagMs);                       // with much lag, larger ones: most of the time is to be work
      usual = Math.max(8, Math.min(h, (h * goal) / Math.max(1, workMs)));
      rows = careful ? Math.max(4, usual / 16) : usual;
      least = careful ? 1 : usual / 2;
      if (careful) lag = Math.min(lag, lagMs);                // (what the first one takes is no lag)
      spent = 0;
      ref = null;
    },
    get rows() { return Math.round(rows); },
    /** what all of them have taken since start(), without the lag */
    get spent() { return spent; },
    took(ms) {
      lag = Math.min(lag + 0.2, ms);
      const work = Math.max(0.5, ms - lag);
      spent += work;
      // one row of a gear's teeth takes as long as ten: a few rays there are very long, and all others wait for them. Then smaller strips are only more of them
      if (!ref || rows > ref.rows || work < 0.6 * ref.work) ref = { rows, work };
      else if (rows <= ref.rows / 2 && work > goal) { goal = Math.min(80, 1.25 * work); ref = null; }
      rows = Math.max(least, Math.min(usual * 2, rows * Math.max(0.4, Math.min(2, goal / Math.max(1, ms - lag)))));
    },
  };
}

// ---------------------------------------------------------------- never too much at once (pure)
// Windows takes the graphics card away from a page whose one job takes about two seconds, and every picture of the page is gone. A
// picture that is traced takes a weak card far longer than that. So it is given to it in stripes, each a job of its own: as many as
// make each of them about PIECE_MS by what the last picture took, and many while nobody knows yet what this program takes.
export const PIECE_MS = 100, PIECES_UNKNOWN = 24, PIECES_MOST = 128;
const UNKNOWN_MS = 4000;             // what a picture with every ray is taken to need as long as nobody knows
/** workMs: what all of it takes, rows: of pixels, known: the same program was drawn before, care: how much smaller they are than usual */
export function piecesFor(workMs, rows, known = true, care = 1) {
  const n = Math.max(Math.ceil((workMs * care) / PIECE_MS), known ? 1 : PIECES_UNKNOWN);
  return Math.max(1, Math.min(PIECES_MOST, Math.floor(rows / 4), n));
}

// ---------------------------------------------------------------- when the display takes the view away (pure)
// A browser can take the graphics card away from a page at any time (its driver began anew, or ran out of memory). The view comes back by
// itself: the browser gives it back, or, when it has not after a while, it goes on in a new canvas. Taken away twice in a minute: only
// lines are drawn, until somebody asks for it again.
// And a browser can refuse one, right at the start too: when what draws in it had to begin anew (as it can while the browser itself is still
// starting), it gives a page none for a while (Chrome: two minutes), and says no word when that is over. So lines are drawn and it is asked
// again, with growing pauses (ASK_MS), and when the page comes back to the front. A display that can't draw in 3D at all refuses, too, but in
// other words: there it is over after ASKS_ELSE times.
export const GIVE_BACK_MS = 4000, AGAIN_MS = 60000, ASK_MS = [1000, 2000, 4000, 8000, 15000, 25000, 30000, 40000, 60000, 120000, 240000], ASKS_ELSE = 4;
/** are these a browser's words for "not now"? What it says when it blocks a page after a fault of the graphics; else: that it can't */
export const notNow = (words) => /block|context loss|lost/i.test(words || '');
/** forget(): nothing is drawn any more; again(): all is made anew in the same canvas; other(): in a new one; each says whether that worked;
 *  other(true): one that can do less is welcome too; lines(): the plain drawing; blocked(): the last refusal was a "not now"; hidden(): nobody sees the page: it is not asked meanwhile.
 *  tell(state, why): 'here' | 'away' | 'plain', why: 'asking' (it is asked again by itself) | 'often' | 'gone' (not to be had for now) | 'none' (this display has none) */
export function createLife({ now, later, stop, forget, again, other, lines, tell, blocked = () => false, hidden = () => false }) {
  let state = 'here', why = '', lostAt = -Infinity, timer = 0, asked = 0, ever = true;          // ever: there was one once, or the browser had promised it
  const to = (next, w = '') => { state = next; why = w; if (next === 'here') ever = true; tell(next, w); };
  const plain = (w) => { stop(timer); timer = 0; lines(); to('plain', w); };
  const elsewhere = () => { timer = 0; if (state !== 'away') return; if (other()) to('here'); else begin(); };
  /** lines, and from now on it is asked for */
  const begin = () => { asked = 0; plain('asking'); next(); };
  const next = () => {
    if (asked < (blocked() ? ASK_MS.length : ASKS_ELSE)) { timer = later(ask, ASK_MS[asked]); return; }
    timer = 0;
    to('plain', ever || blocked() ? 'gone' : 'none');
  };
  const ask = () => {
    timer = 0;
    if (state !== 'plain' || why !== 'asking' || hidden()) return;          // (nobody sees it: seen() goes on)
    asked += 1;
    if (other(asked >= ASKS_ELSE)) to('here'); else next();
  };
  return {
    get state() { return state; },
    /** why there are only lines */
    get why() { return why; },
    lost() {
      if (state !== 'here') return;
      const at = now(), often = at - lostAt < AGAIN_MS;
      lostAt = at;
      forget();
      if (often) { plain('often'); return; }
      to('away');
      timer = later(elsewhere, GIVE_BACK_MS);
    },
    restored() {
      if (state !== 'away') return;
      stop(timer);
      if (again()) { timer = 0; to('here'); } else elsewhere();
    },
    /** somebody asks for it */
    tryAgain() { if (state !== 'plain') return false; stop(timer); timer = 0; if (!other()) { begin(); return false; } to('here'); return true; },
    /** the page is looked at again: a good moment to ask. Not after 'often': that one comes back when somebody says so */
    seen() {
      if (state !== 'plain' || why === 'often') return;
      stop(timer); timer = 0;
      if (other()) to('here'); else if (why === 'asking') next();
    },
    /** there was none to be had at the start. promised: the browser gave one, and it was no good */
    begunWithout(promised = false) { ever = promised; asked = 0; to('plain', 'asking'); next(); },
    end() { stop(timer); state = 'over'; },
  };
}

// ---------------------------------------------------------------- where a picture is not even (pure)
// px: its pixels, four bytes each. -> the squares (side pixels wide) with a step in them or at their edge, those side by side as one: [[x, y, w, h], ...]. A step is more than `step` of 255 in one colour:
// a round wall that gets darker from pixel to pixel has none
export function unevenSpots(px, w, h, { side = 4, step = 3 } = {}) {
  const all = new Uint32Array(px.buffer, px.byteOffset, w * h), across = Math.ceil(w / side), marks = new Uint8Array(across * Math.ceil(h / side));
  const unlike = (a, b) => { for (let k = 0; k < 4; k += 1) { const d = px[4 * a + k] - px[4 * b + k]; if (d > step || d < -step) return true; } return false; };
  for (let y = 0, i = 0; y < h; y += 1) {
    const row = across * Math.floor(y / side), under = across * Math.floor((y - 1) / side);
    for (let x = 0; x < w; x += 1, i += 1) {
      const v = all[i];
      if (x && all[i - 1] !== v && unlike(i, i - 1)) marks[row + Math.floor(x / side)] = marks[row + Math.floor((x - 1) / side)] = 1;
      if (y && all[i - w] !== v && unlike(i, i - w)) marks[row + Math.floor(x / side)] = marks[under + Math.floor(x / side)] = 1;
    }
  }
  const out = [];
  for (let y = 0; y * side < h; y += 1) for (let x = 0; x < across; x += 1) if (marks[y * across + x]) {
    let n = 1;
    while (x + n < across && marks[y * across + x + n]) n += 1;
    out.push([x * side, y * side, Math.min(n * side, w - x * side), Math.min(side, h - y * side)]);
    x += n;
  }
  return out;
}

// ---------------------------------------------------------------- orbit pivot (pure)
// A left drag turns the view about the point under the pointer when the drag starts, so a
// zoomed-in view keeps what is under the pointer in place instead of swinging it away. A drag that
// starts beside the part turns it about its middle: about a point in the empty space the part would
// slide off to the side.

// Where a ray meets the solid of a painter's height map hf {lo, span, w, h, z} (world units; the ray
// is relative to origin), or null. bottom: the underside of what is drawn, relative to origin, or
// null for that of the map. The stock's map reaches below the stock, so a cell at or under the
// bottom is cut right through: nothing is drawn there.
export function heightFieldHit(ray, hf, origin, bottom = null) {
  const lo = hf.lo.map((v, i) => v - origin[i]);
  const hi = lo.map((v, i) => v + hf.span[i]);
  if (bottom != null) lo[2] = Math.max(lo[2], bottom);
  const inBox = rayBox(ray, lo, hi);
  if (!inBox) return null;
  const none = lo[2] + hf.span[2] * 1e-4;
  return rayHeightHit(ray, inBox[0], inBox[1], (x, y) => {
    const i = Math.floor(((x - lo[0]) / hf.span[0]) * hf.w);
    const j = Math.floor(((y - lo[1]) / hf.span[1]) * hf.h);
    if (i < 0 || j < 0 || i >= hf.w || j >= hf.h) return -Infinity;
    const z = hf.z[j * hf.w + i] - origin[2];
    return z > none ? z : -Infinity;
  });
}

// The point a drag turns the view about. surface: the point of the cut surface under the pointer
// (null: beside it, undefined: this view has no surface); block: where the pointer meets the
// workpiece (null: beside it, undefined: no workpiece); path: the point of the toolpath near the
// pointer, or null; middle: the middle of the part, or null; seen: the middle is on the screen;
// spot: the point under the pointer at the depth of the view's centre; solid: a solid view.
export function choosePivot({ surface, block, path = null, middle = null, seen = false, spot, solid = false }) {
  if (surface) return surface;
  if (surface === undefined) {
    if (path && !solid && block !== null) return path;
    if (block) return block;
  }
  // beside the part. Zoomed in with the middle off the screen, a turn about it would swing away
  // what is on the screen, so there the pointer keeps its place
  if (middle && seen) return middle;
  return path || spot;
}

// The ray through a canvas pixel, in the viewer's coordinates: points o + dir * t, t growing away
// from the eye. cam: {target, scale, persp}; b: basis() {d, r, u}; px, py, cw, ch: CSS pixels;
// far: how far in front of the target an orthographic ray starts (beyond the scene).
export function pixelRay(cam, b, px, py, cw, ch, far) {
  const s = (cam.scale * 2) / Math.max(1, ch);
  const ox = (px - cw / 2) * s;
  const oy = (ch / 2 - py) * s;
  const q = [0, 1, 2].map((i) => cam.target[i] + b.r[i] * ox + b.u[i] * oy);
  if (cam.persp) {
    const dist = cam.scale / Math.tan((35 * Math.PI) / 360);     // as matrix(): 35 degree field
    const e = [0, 1, 2].map((i) => cam.target[i] + b.d[i] * dist);
    const v = [0, 1, 2].map((i) => q[i] - e[i]);
    const L = Math.hypot(v[0], v[1], v[2]) || 1;
    return { o: e, dir: v.map((x) => x / L) };
  }
  return { o: q.map((v, i) => v + b.d[i] * far), dir: b.d.map((v) => -v) };
}

// Where a ray is inside the box lo..hi: [tIn, tOut] (tIn >= 0), or null when it misses.
export function rayBox(ray, lo, hi) {
  let t0 = 0;
  let t1 = Infinity;
  for (let i = 0; i < 3; i++) {
    const o = ray.o[i];
    const d = ray.dir[i];
    if (Math.abs(d) < 1e-12) {
      if (o < lo[i] || o > hi[i]) return null;
      continue;
    }
    let a = (lo[i] - o) / d;
    let c = (hi[i] - o) / d;
    if (a > c) [a, c] = [c, a];
    t0 = Math.max(t0, a);
    t1 = Math.min(t1, c);
    if (t0 > t1) return null;
  }
  return [t0, t1];
}

// The first t in [t0, t1] where the ray is at or below the surface heightAt(x, y) (a top-down
// height map; -Infinity where there is none), refined by bisection. null when it never is.
export function rayHeightHit(ray, t0, t1, heightAt, steps = 400) {
  const below = (t) => {
    const x = ray.o[0] + ray.dir[0] * t;
    const y = ray.o[1] + ray.dir[1] * t;
    return ray.o[2] + ray.dir[2] * t <= heightAt(x, y);
  };
  if (below(t0)) return t0;
  let prev = t0;
  for (let k = 1; k <= steps; k++) {
    const t = t0 + ((t1 - t0) * k) / steps;
    if (below(t)) {
      let a = prev;
      let b = t;
      for (let n = 0; n < 30; n++) {
        const m = (a + b) / 2;
        if (below(m)) b = m; else a = m;
      }
      return b;
    }
    prev = t;
  }
  return null;
}

// The camera target after the view turns from basis `before` to `after` about point p: the
// camera moves rigidly about p, so p stays where it was on the screen.
// The camera's axes for azimuth, elevation and roll (degrees): d points from the target to the
// eye, r is screen right and u screen up. Roll turns r and u about d, so a larger roll turns what
// is on screen clockwise.
export function viewBasis(azDeg, elDeg, rollDeg = 0) {
  const az = (azDeg * Math.PI) / 180;
  const el = (elDeg * Math.PI) / 180;
  const d = [Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)];
  const r0 = [-Math.sin(az), Math.cos(az), 0];
  const u0 = cross(d, r0);
  if (!rollDeg) return { d, r: r0, u: u0 };
  const c = Math.cos((rollDeg * Math.PI) / 180);
  const s = Math.sin((rollDeg * Math.PI) / 180);
  return {
    d,
    r: [0, 1, 2].map((i) => r0[i] * c + u0[i] * s),
    u: [0, 1, 2].map((i) => u0[i] * c - r0[i] * s),
  };
}

// The turn in degrees, wrapped to (-180, 180], of the line between two fingers from (a0, b0) to
// (a1, b1), in screen pixels (y down): positive is clockwise on screen.
export function twistDeg(a0, b0, a1, b1) {
  const t0 = Math.atan2(b0[1] - a0[1], b0[0] - a0[0]);
  const t1 = Math.atan2(b1[1] - a1[1], b1[0] - a1[0]);
  let d = ((t1 - t0) * 180) / Math.PI;
  while (d > 180) d -= 360;
  while (d <= -180) d += 360;
  return d;
}

// A twist smaller than this (degrees, since the second finger went down) is taken as part of a
// pinch or pan and leaves the roll alone; past it the view follows the fingers.
export const TWIST_START_DEG = 8;

export function orbitAbout(target, before, after, p) {
  const v = [0, 1, 2].map((i) => target[i] - p[i]);
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const a = dot(v, before.r);
  const b = dot(v, before.u);
  const c = dot(v, before.d);
  return [0, 1, 2].map((i) => p[i] + a * after.r[i] + b * after.u[i] + c * after.d[i]);
}

export function createViewer(container, options = {}) {
  const opts = { background: '#1b1f24', colorBy: 'tool', controls: true, grid: true, ...options };
  const doc = container.ownerDocument;
  const root = doc.createElement('div');
  root.className = 'ncv-root';
  root.style.cssText = 'position:relative;display:flex;flex-direction:column;width:100%;height:100%;min-height:200px;'
    + 'font:12px system-ui,sans-serif;color:#d8dee6;background:' + opts.background;
  const stage = doc.createElement('div');
  stage.style.cssText = 'position:relative;flex:1 1 auto;min-height:120px;overflow:hidden';
  let canvas = null;                  // another one when the display took this one away and does not give it back
  const blankCanvas = () => {
    const c = doc.createElement('canvas');
    c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;touch-action:none;cursor:grab;display:block';
    return c;
  };
  const newCanvas = (c = blankCanvas()) => { if (canvas) canvas.replaceWith(c); else stage.appendChild(c); canvas = c; };
  newCanvas();
  const info = doc.createElement('div');
  info.className = 'ncv-info';
  info.style.cssText = 'position:absolute;left:6px;top:4px;pointer-events:none;opacity:.8;white-space:pre';
  stage.appendChild(info);
  // one quiet line while the view is away (createLife)
  const note = doc.createElement('div');
  note.className = 'ncv-note';
  note.style.cssText = 'position:absolute;left:5%;right:5%;width:fit-content;margin:0 auto;box-sizing:border-box;flex-wrap:wrap;align-items:center;justify-content:center;gap:6px 14px;text-align:center;font-size:14px;line-height:1.4;border-radius:6px';
  note.hidden = true;
  stage.appendChild(note);
  root.appendChild(stage);
  container.appendChild(root);

  const bg = hexRgb(opts.background);
  let refusal = '';                   // what the browser said when it gave none
  // While what draws begins anew a browser can say no to WebGL 2 and yes to the one before it, in which no solid is drawn: that one is only taken from a browser that knows no other, or when it stays at that (older)
  const two = !!options.webgl2, better = two && !!(doc.defaultView && doc.defaultView.WebGL2RenderingContext);
  const contextOf = (c, older = false) => {
    if (options.renderer === '2d') return null;
    const how = { antialias: true, preserveDrawingBuffer: true }, heard = (e) => { if (!notNow(refusal)) refusal = e.statusMessage || refusal; };
    refusal = '';
    c.addEventListener('webglcontextcreationerror', heard);
    try { return (two && c.getContext('webgl2', how)) || (better && !older ? null : c.getContext('webgl', how) || c.getContext('experimental-webgl', how)); } catch { return null; } finally { c.removeEventListener('webglcontextcreationerror', heard); }
  };
  let gl = contextOf(canvas);
  const refused = !gl && options.renderer !== '2d' && !!(doc.defaultView && doc.defaultView.WebGLRenderingContext);          // (a browser that knows nothing of it is not asked twice)
  let ctx2d = gl ? null : canvas.getContext('2d');

  // ---------------------------------------------------------------- scene data
  let result = null;
  let segs = [];
  let verts = new Float32Array(0);    // line pieces, STRIDE floats per vertex, 2 vertices per piece
  let segFirst = new Int32Array(0);   // first vertex of each segment
  let segCount = new Int32Array(0);   // vertices of each segment
  let origin = [0, 0, 0];             // vertices are stored relative to this (float precision)
  let radius = 1;                     // scene size
  let helpers = new Float32Array(0);  // grid and axes
  let totalTime = 0;
  let useTime = true;
  let time = 0;
  let playing = false;
  let speed = 1;
  let highlight = null;               // {line, file}, or {set} of segment indices
  let hlRanges = [];
  let pickHandler = null;
  let clickHandler = null;
  let timeHandler = null;

  const cam = { target: [0, 0, 0], az: VIEWS.iso[0], el: VIEWS.iso[1], roll: 0, scale: 1, persp: false };

  // ---------------------------------------------------------------- WebGL setup
  let prog = null;
  let progSolid = null;
  let vbo = null;
  let hbo = null;
  let dbo = null;
  let wfbo = null;   // workpiece faces
  let wlbo = null;   // workpiece lines
  let wpFaces = new Float32Array(0);
  let wpLines = new Float32Array(0);
  const solidTiles = new Map();       // key -> { vbo, count }
  let solidCoarseVerts = null;        // Float32Array stride 9 for 2D fallback
  let solidActive = false;
  let solidShowPath = true;
  let solidRev = 0;
  let also = null;                    // draws more solid things into the scene, over the solid and under the lines
  let solidPainter = null;            // draws the solid instead of the tiles ({active, draw(frame)})
  let solidFaint = false;             // over a solid: while moves are highlighted, all others are drawn faint
  let solidFade = 0;
  let pathFade = 0;                   // over a solid: how much of the ways of the cutter alone is gone
  let pathThrough = 1;                // over a solid: how much of what the metal hides of them is seen: 1: as ever, 0: nothing
  let rapidsLeft = 1;                 // over a solid: how much is left of the rapid moves
  let linesStay = false;              // over a solid: solidFade is only for the cutter
  let others = [];                    // more ways of the cutter than the result's own, see setOthers()
  let solidShowHighlight = true;      // over a solid: the highlighted (running / selected) event's moves
  let showMarker = true;              // the cutter, or the cross where there is none
  const loc = {};
  const solidLoc = {};
  /** all that this viewer has on the graphics card, made anew */
  function setUp() {
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const link = (vs, fs) => {
      const p = gl.createProgram();
      for (const s of [sh(gl.VERTEX_SHADER, vs), sh(gl.FRAGMENT_SHADER, fs)]) { gl.attachShader(p, s); gl.deleteShader(s); }
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      return p;
    };
    prog = link(VS, FS);
    for (const a of ['aPos', 'aCol', 'aDist', 'aRapid']) loc[a] = gl.getAttribLocation(prog, a);
    for (const u of ['uMvp', 'uDash', 'uDim', 'uOverride', 'uBg', 'uShift', 'uLets', 'uRapids']) loc[u] = gl.getUniformLocation(prog, u);
    progSolid = link(VS_SOLID, FS_SOLID);
    for (const a of ['aPos', 'aNorm', 'aCol']) solidLoc[a] = gl.getAttribLocation(progSolid, a);
    for (const u of ['uMvp', 'uOrigin', 'uKeyDir', 'uFillDir', 'uViewDir']) solidLoc[u] = gl.getUniformLocation(progSolid, u);
    vbo = gl.createBuffer();
    hbo = gl.createBuffer();
    dbo = gl.createBuffer();
    others = [];
    wfbo = gl.createBuffer();
    wlbo = gl.createBuffer();
    for (const [buffer, data] of [[vbo, verts], [hbo, helpers], [wfbo, wpFaces], [wlbo, wpLines]]) { gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); }
    for (const tile of solidTiles.values()) { tile.vbo = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, tile.vbo); gl.bufferData(gl.ARRAY_BUFFER, tile.data, gl.DYNAMIC_DRAW); }
  }
  /** what is drawn with it is over: no pictures, no timers of theirs */
  function letGo() {
    quick = sharp = shown = layProg = layLoc = null;
    stripKey = '';
    stripAt = 0;
    clearTimeout(sharpen);
    pointers.clear();
    drag = pinch = null;
  }
  /** the page has a canvas and a context to draw with: the first, one that the browser gave back, or a new one; false: it has not */
  function begin() {
    if (!gl || gl.isContextLost()) return false;
    try { setUp(); } catch (e) { console.warn('the 3D view can not be made:', e); return false; }
    return true;
  }

  // (a context that was lost before it could be used: lines, until somebody asks for it again)
  const broken = !!gl && !begin();
  if (broken) { gl = null; newCanvas(); ctx2d = canvas.getContext('2d'); }

  // ---------------------------------------------------------------- building the geometry
  let toolSlot = (t) => Math.abs(t || 0);
  function segColor(s) {
    if (s.type === 'rapid') return hexRgb(RAPID_COLOR);
    if (s.type === 'probe') return hexRgb(PROBE_COLOR);
    if (opts.colorBy === 'line') {
      let h = 0;
      for (const ch of String(s.file || '')) h = (h * 31 + ch.charCodeAt(0)) % 997;
      const hue = (((s.line || 0) + h) * 0.618034) % 1;
      return hslRgb(hue, 0.75, 0.62);
    }
    return hexRgb(PALETTE[toolSlot(s.tool) % PALETTE.length]);
  }

  function polyline(s) {
    return s.points && s.points.length >= 2 ? s.points : [s.start, s.end];
  }

  // the moves in other colours than their tool's, a move in several pieces: see setPaint()
  let dyed = null, strong = [];             // strong: [first, how many] of the lines that are drawn thicker than the others
  const piecesOf = (s, k) => (dyed && s.type !== 'rapid' && polyline(s).length === 2 ? dyed.first[dyed.from + k + 1] - dyed.first[dyed.from + k] : 0);
  function build() {
    let n = 0;
    segs.forEach((s, k) => { n += (piecesOf(s, k) || polyline(s).length - 1) * 2; });
    strong = [];
    verts = new Float32Array(n * STRIDE);
    segFirst = new Int32Array(segs.length);
    segCount = new Int32Array(segs.length);
    let v = 0;
    const o = origin;
    segs.forEach((s, k) => {
      const rapid = s.type === 'rapid' ? 1 : 0, many = piecesOf(s, k);
      segFirst[k] = v;
      if (many) { paintMove(s, k, many, v); v += 2 * many; segCount[k] = 2 * many; return; }
      const pts = polyline(s);
      const c = dyed && rapid ? dyed.colours[0] : segColor(s);
      let dist = 0;
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1];
        const b = pts[i];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
        for (const [p, d] of [[a, dist], [b, dist + len]]) {
          const j = v * STRIDE;
          verts[j] = p[0] - o[0];
          verts[j + 1] = p[1] - o[1];
          verts[j + 2] = p[2] - o[2];
          verts[j + 3] = c[0];
          verts[j + 4] = c[1];
          verts[j + 5] = c[2];
          verts[j + 6] = d;
          verts[j + 7] = rapid;
          v++;
        }
        dist += len;
      }
      segCount[k] = v - segFirst[k];
    });
    if (gl) {
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
    }
  }

  function paintMove(s, k, many, v) {
    const long = Math.hypot(...s.end.map((e, a) => e - s.start[a]));
    for (let p = dyed.first[dyed.from + k], n = 0, was = 0; n < many; n += 1, p += 1) {
      const to = dyed.till[p], kind = dyed.kind[p], c = dyed.colours[kind];
      for (const t of [was, to]) {
        const j = v * STRIDE;
        for (let a = 0; a < 3; a += 1) { verts[j + a] = s.start[a] + (s.end[a] - s.start[a]) * t - origin[a]; verts[j + 3 + a] = c[a]; }
        verts[j + 6] = t * long;
        verts[j + 7] = 0;
        v += 1;
      }
      if (kind === dyed.strong) { const last = strong[strong.length - 1]; if (last && last[0] + last[1] === v - 2) last[1] += 2; else strong.push([v - 2, 2]); }
      was = to;
    }
  }

  function niceStep(span) {
    const raw = span / 10;
    const p = 10 ** Math.floor(Math.log10(raw || 1));
    for (const m of [1, 2, 5, 10]) if (raw <= m * p) return m * p;
    return 10 * p;
  }

  function buildHelpers() {
    const out = [];
    const push = (p, c) => out.push(p[0] - origin[0], p[1] - origin[1], p[2] - origin[2], c[0], c[1], c[2], 0, 0);
    const b = result && result.bounds;
    const min = b ? b.min : [-1, -1, 0];
    const max = b ? b.max : [1, 1, 0];
    if (opts.grid) {
      const span = Math.max(max[0] - min[0], max[1] - min[1], 1e-6);
      const step = niceStep(span);
      const x0 = Math.floor(Math.min(min[0], 0) / step) * step;
      const x1 = Math.ceil(Math.max(max[0], 0) / step) * step;
      const y0 = Math.floor(Math.min(min[1], 0) / step) * step;
      const y1 = Math.ceil(Math.max(max[1], 0) / step) * step;
      const gc = bg.map((v) => v + 0.09);
      if ((x1 - x0) / step <= 400 && (y1 - y0) / step <= 400) {
        for (let x = x0; x <= x1 + step / 2; x += step) { push([x, y0, 0], gc); push([x, y1, 0], gc); }
        for (let y = y0; y <= y1 + step / 2; y += step) { push([x0, y, 0], gc); push([x1, y, 0], gc); }
      }
    }
    const L = Math.max(radius * 0.15, 1e-3);
    push([0, 0, 0], [0.9, 0.3, 0.3]); push([L, 0, 0], [0.9, 0.3, 0.3]);
    push([0, 0, 0], [0.3, 0.85, 0.3]); push([0, L, 0], [0.3, 0.85, 0.3]);
    push([0, 0, 0], [0.35, 0.5, 1]); push([0, 0, L], [0.35, 0.5, 1]);
    helpers = new Float32Array(out);
    buildWorkpiece();
    if (gl) {
      gl.bindBuffer(gl.ARRAY_BUFFER, hbo);
      gl.bufferData(gl.ARRAY_BUFFER, helpers, gl.STATIC_DRAW);
    }
  }

  // ---------------------------------------------------------------- camera
  function basis() {
    return viewBasis(cam.az, cam.el, cam.roll);
  }

  const displayDpr = () => (doc.defaultView && doc.defaultView.devicePixelRatio) || 1;
  let scale = 1;           // of the display's pixels, the share the whole canvas has; only render() changes it
  function size() {
    const all = canvas.clientWidth * canvas.clientHeight * (displayDpr() * scale) ** 2, dpr = displayDpr() * scale * Math.min(1, Math.sqrt(MOST_PIXELS / Math.max(1, all)));
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    return { w, h, dpr };
  }

  // world (relative to origin) -> clip, column-major
  function matrix() {
    const { w, h } = size();
    const aspect = w / h;
    const { d, r, u } = basis();
    const t = cam.target;
    const R = radius * 8;
    let e = t;
    if (cam.persp) {
      const fov = (35 * Math.PI) / 180;
      const dist = cam.scale / Math.tan(fov / 2);
      e = [t[0] + d[0] * dist, t[1] + d[1] * dist, t[2] + d[2] * dist];
    }
    const V = [r[0], u[0], d[0], 0, r[1], u[1], d[1], 0, r[2], u[2], d[2], 0, -dot(r, e), -dot(u, e), -dot(d, e), 1];
    let P;
    if (cam.persp) {
      const fov = (35 * Math.PI) / 180;
      const f = 1 / Math.tan(fov / 2);
      const dist = cam.scale * f;
      const near = Math.max(dist * 1e-3, dist - R);
      const far = dist + R;
      P = [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0];
    } else {
      const hh = cam.scale;
      const hw = hh * aspect;
      const n = -R;
      const f = R;
      P = [1 / hw, 0, 0, 0, 0, 1 / hh, 0, 0, 0, 0, -2 / (f - n), 0, 0, 0, -(f + n) / (f - n), 1];
    }
    const M = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
      for (let row = 0; row < 4; row++) {
        let sum = 0;
        for (let k = 0; k < 4; k++) sum += P[k * 4 + row] * V[c * 4 + k];
        M[c * 4 + row] = sum;
      }
    }
    return M;
  }

  function project(M, x, y, z, w, h) {
    const cx = M[0] * x + M[4] * y + M[8] * z + M[12];
    const cy = M[1] * x + M[5] * y + M[9] * z + M[13];
    const cw = M[3] * x + M[7] * y + M[11] * z + M[15];
    return [((cx / cw) * 0.5 + 0.5) * w, (0.5 - (cy / cw) * 0.5) * h, cw];
  }

  // the camera fit() left behind: while nobody has moved it, a resize fits again
  let fitted = null;
  let whole = false;         // all that there is to be seen (result.all), or only what matters (result.fit)
  const camKey = () => [...cam.target, cam.scale, cam.az, cam.el, cam.roll, cam.persp].join();
  /** only: a box, to see no more than that */
  function fit(only = null) {
    fitTo(only);
    if (only || !eased) return;
    // (some of the way nearer, and to a view with more in it)
    const a = { target: [...cam.target], scale: cam.scale }, t = eased.near;
    if (t && eased.close) { fitTo(eased.close); cam.target = cam.target.map((v, i) => a.target[i] + (v - a.target[i]) * t); cam.scale = a.scale * (cam.scale / a.scale) ** t; } else cam.scale *= 1 - (1 - eased.nearer) * t;
    makeRoom();
    fitted = camKey();
  }
  let eased = null;          // see ease()
  let room = null;           // how the view was moved to make room (ease()): {by: so many times as much is seen, right, up: so far aside}. It is taken off again as it was put on, whatever was done to the view meanwhile
  function noRoom() {
    if (!room) return;
    const { r, u } = basis();
    cam.scale /= room.by;
    cam.target = cam.target.map((v, i) => v - r[i] * room.right - u[i] * room.up);
    room = null;
  }
  function makeRoom() {
    room = null;
    if (!eased || !(eased.out > 0) || !(eased.boxes || []).length) return;
    const { w, h } = size(), { r, u } = basis(), aspect = w / h, covered = coveredBelow(), { scale } = cam, t = eased.out;
    // what is seen now, and what has to be: across the screen, from the middle of the view
    const [r0, u0] = [dot(cam.target, r), dot(cam.target, u)], b = spread(eased.boxes, r, u), tall = scale * 2 * (1 - covered), low = -scale + scale * 2 * covered, MORE = 1.06;
    const [left, right] = [Math.min(-scale * aspect, (b.minR - r0) * MORE), Math.max(scale * aspect, (b.maxR - r0) * MORE)], [down, top] = [Math.min(low, b.minU - u0), Math.max(low + tall, b.maxU - u0 + (MORE - 1) * (b.maxU - b.minU))];
    const by = Math.max((right - left) / 2 / aspect, (top - down) / 2 / (1 - covered)) / scale;
    // (a view from near goes back evenly: as much more of it with each step)
    const now = by ** t, part = by > 1 + 1e-9 ? (now - 1) / (by - 1) : t, middle = (down + top) / 2 - by * scale * covered;
    room = { by: now, right: part * (left + right) / 2, up: part * middle };
    cam.scale *= room.by;
    cam.target = cam.target.map((v, i) => v + r[i] * room.right + u[i] * room.up);
  }
  // what the page lays over the bottom of the view (opts.bottomInset, in pixels), as a share of it
  const coveredBelow = () => Math.min(1 / 3, (Number(opts.bottomInset) || 0) / Math.max(1, canvas.clientHeight));
  /** how far the corners of some boxes reach across the screen */
  function spread(boxes, r, u) {
    let minR = Infinity, maxR = -Infinity, minU = Infinity, maxU = -Infinity;
    for (const q of boxes) for (let i = 0; i < 8; i++) {
      const p = [i & 1 ? q.max[0] : q.min[0], i & 2 ? q.max[1] : q.min[1], i & 4 ? q.max[2] : q.min[2]].map((v, k) => v - origin[k]);
      const pr = dot(p, r);
      const pu = dot(p, u);
      minR = Math.min(minR, pr); maxR = Math.max(maxR, pr);
      minU = Math.min(minU, pu); maxU = Math.max(maxU, pu);
    }
    return { minR, maxR, minU, maxU };
  }
  function fitTo(only) {
    if (!only) room = null;
    const b = result && result.bounds;
    const { w, h } = size();
    const aspect = w / h;
    if (!b) {
      cam.target = [0, 0, 0];
      cam.scale = radius;
      fitted = camKey();
      draw();
      return;
    }
    const { r, u } = basis();
    // extent of the 8 corners of the box, or of all that is to be seen (result.fit), across the screen axes
    const { minR, maxR, minU, maxU } = spread(only ? [only] : (whole && result.all) || result.fit || [b], r, u);
    const c = [(b.min[0] + b.max[0]) / 2 - origin[0], (b.min[1] + b.max[1]) / 2 - origin[1], (b.min[2] + b.max[2]) / 2 - origin[2]];
    // move the target so the box is centred on screen
    const dr = (minR + maxR) / 2 - dot(c, r);
    const du = (minU + maxU) / 2 - dot(c, u);
    cam.target = [c[0] + r[0] * dr + u[0] * du, c[1] + r[1] * dr + u[1] * du, c[2] + r[2] * dr + u[2] * du];
    // keep clear of what the page lays over the bottom of the view
    const covered = coveredBelow();
    const half = Math.max((maxU - minU) / 2 / (1 - covered), (maxR - minR) / 2 / aspect, radius * 1e-3);
    cam.scale = half * 1.12;
    for (let i = 0; i < 3; i++) cam.target[i] -= u[i] * cam.scale * covered;
    fitted = camKey();
    draw();
  }

  function setView(name) {
    const v = VIEWS[name];
    if (!v) throw new Error(`unknown view ${name}`);
    cam.az = v[0];
    cam.el = v[1];
    cam.roll = 0;
    fit();
  }

  // ---------------------------------------------------------------- playback
  function segAt(t) {
    // last segment with t0 <= t (by time) or index (no time)
    if (!segs.length) return -1;
    if (!useTime) return Math.min(segs.length - 1, Math.floor(t));
    let lo = 0;
    let hi = segs.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (segs[mid].t0 <= t) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  // the part of segment k done at time t: vertices of the partial piece and the tool position
  function partial(k, t) {
    const s = segs[k];
    let f;
    if (useTime) f = s.t1 > s.t0 ? (t - s.t0) / (s.t1 - s.t0) : 1;
    else f = t - k;
    f = Math.max(0, Math.min(1, f));
    const first = segFirst[k];
    const count = segCount[k];
    const pieces = count / 2;
    if (!pieces) return { verts: new Float32Array(0), pos: s.end };
    const lastDist = verts[(first + count - 1) * STRIDE + 6];
    const target = lastDist * f;
    const out = [];
    let pos = null;
    for (let i = 0; i < pieces; i++) {
      const a = (first + 2 * i) * STRIDE;
      const b = a + STRIDE;
      const da = verts[a + 6];
      const db = verts[b + 6];
      if (da >= target && i > 0) break;
      const g = db > da ? Math.min(1, (target - da) / (db - da)) : 1;
      const end = [];
      for (let j = 0; j < STRIDE; j++) end.push(verts[a + j] + (verts[b + j] - verts[a + j]) * (j < 3 || j === 6 ? g : 0));
      for (let j = 0; j < STRIDE; j++) out.push(verts[a + j]);
      out.push(...end);
      pos = [end[0] + origin[0], end[1] + origin[1], end[2] + origin[2]];
      if (db >= target) break;
    }
    return { verts: new Float32Array(out), pos: pos || s.start };
  }

  let liveToolPos = null;
  let workpiece = null;   // {min, max, edges?, estimated?, clear?}: stock block and part outline, world units
  let toolShape = null;   // {diameter, length, shape, ...}: cutter drawn at true size instead of the cross

  // ---------------------------------------------------------------- drawing
  let raf = 0;
  const touch = !!(doc.defaultView && doc.defaultView.matchMedia && doc.defaultView.matchMedia('(pointer: coarse)').matches);
  const newQuality = (from = 0, known = {}) => { const least = (displayDpr() >= 2 ? 1 / displayDpr() : 0.4) / 2 - 0.004; return createQuality(() => performance.now(), least, Math.max(touch ? 2 : 0, care > 1 ? 3 : 0, from), known, least / 2); };
  let care = 1;                        // after the display took the view away once, less at a time
  let quality = newQuality();
  // sentShare: the share (createQuality) the last frame was traced with; 0: it says nothing about what a trace takes
  let sentMoving = false, sentShare = 0, doneAt = -Infinity, askedAt = -Infinity, wheelAt = -Infinity, sharpen = 0;
  let sentKey = '', knownKey = '', sentPixels = 1, met = false;    // the program of the last picture, and the one that wholeMs is about; met: one was traced already
  const workKey = () => `${solidPainter.key} ${solidPainter.layered ? 'traced' : ''}`;
  let painted = 0, finished = 0;       // how many pictures were drawn, and the last one of them that the card is done with
  let took = 0, late = 0;              // what the last picture of something that moves took, ms, and how many of them in a row took very long
  // One holding of a program can take the card ten times as long as the next. So what is known of each is kept: whoever drags over the turn between them gets on either side the pictures that the card manages there,
  // and one that was never drawn begins with one ray a pixel and not with a guess that takes half a second
  const works = new Map(), WORKS_MOST = 16;
  let work = '', weight = 0;             // weight: how much there is to trace in the last picture (stock_hd.js), to be held against that of the next
  function workNow() {
    const key = workKey(), now = solidPainter.weight || 0;
    if (key !== work) {
      works.delete(work);
      if (work) works.set(work, { quality, wholeMs, wholePixels, knownKey, weight });
      if (works.size > WORKS_MOST) works.delete(works.keys().next().value);
      const was = works.get(key);
      if (was) ({ quality, wholeMs, wholePixels, knownKey, weight } = was);
      else if (work) { const told = knownKey === work && weight && now ? wholeMs * now / weight : 0; quality = newQuality(told ? 0 : Math.max(2, quality.level), { lag: quality.lag, full: told }); weight = now; }
      work = key;
    }
    // (what was only assumed of a program is no measure of anything: taken so many times it made the sharp picture take ten times as long, in very small strips)
    if (weight && now && weight !== now) { quality.heavier(now / weight); if (knownKey === key) wholeMs *= now / weight; }
    weight = now;
  }
  let patient = false;       // the picture gets sharper later
  let beat = null;           // behind()'s
  let held = false;          // somebody drags something that the view follows: the time line
  const newPacer = () => createFramePacer(gl, () => performance.now(), (fn, ms) => setTimeout(fn, ms), (ms) => {
    if (strip) { strips.took(ms); strip = false; return; }
    doneAt = performance.now();
    finished = painted;
    if (!sentShare) return;
    const all = Math.max(ms - quality.lag, ms / 4) / sentShare ** 2;
    const known = knownKey === sentKey, few = sentShare ** 2 < 0.05 && ms < 100;          // (few dots in a moment: most of that time was no work, and taken times a hundred it is no measure where there was a better one)
    wholeMs = ms >= 1000 ? Math.max(all, known ? 2 * wholeMs : 0) : known && few ? Math.min(all, wholeMs) : all;       // (it is not waited for longer than that: so long at least)
    wholePixels = sentPixels;
    knownKey = sentKey;
    if (/traced$/.test(sentKey)) met = true;
    quality.measured(ms, sentShare, sentMoving);
    if (sentMoving) { took = ms; late = ms > 160 ? late + 1 : 0; }
  });
  let pacer = newPacer();
  const paced = () => !!(gl && solidPainter && solidPainter.active);
  /** in how many stripes it is traced: share of all the work of a picture with every pixel and every ray */
  const pieces = (w, h, share, unsure = false) => { const known = knownKey === workKey(); return piecesFor(((known ? wholeMs : Math.max(wholeMs, UNKNOWN_MS)) * share ** 2 * w * h) / wholePixels, h, known && !unsure, care); };
  // a film is taken of the page, a picture at a time (online-copy/make-films/film.mjs): window.convomillFilm is there then. Every picture is drawn whole and with every pixel and
  // ray, whatever it takes, and {skip: true} draws none, and {free: true}: nothing is taken just now, all goes as always. Nobody waits for the page meanwhile
  const filming = () => { const f = doc.defaultView && doc.defaultView.convomillFilm; return f && !f.free ? f : null; };
  let whole1 = false;                  // the last picture was such a one
  // one frame soon after another: something moves
  const inMotion = () => !!(drag || pinch) || held || performance.now() - wheelAt < 200 || askedAt - doneAt < 150;
  function draw() {
    if (raf) return;
    askedAt = performance.now();
    request();
  }
  function request() {
    const w = doc.defaultView;
    if (w && w.requestAnimationFrame) raf = w.requestAnimationFrame(() => {
      raf = 0;
      if (paced() && !filming() && !pacer.ready()) request();   // the next refresh asks again, with the newest state
      else render();
    });
    else render();
  }

  function playState() {
    const end = useTime ? totalTime : segs.length;
    const full = !segs.length || time >= end;
    const k = full ? segs.length : segAt(time);
    return { full, k };
  }

  // Workpiece: the stock block as shaded faces (wpFaces, triangles; top lighter than the sides,
  // so it reads as a solid) plus its edges and the finished part's outline (wpLines). Colours are
  // pre-mixed with the background, so no blending is needed; the path is drawn over it. A block that is
  // seen through (clear) has its own colour, and drawClear() lets the rest shine through it.
  function buildWorkpiece() {
    const faces = [];
    const lines = [];
    if (workpiece) {
      const o = origin;
      const mix = (c, f) => c.map((v, i) => bg[i] + (v - bg[i]) * f);
      const base = [0.85, 0.66, 0.36];
      const k = workpiece.estimated ? 0.55 : 1;
      const [a, b2] = [workpiece.min, workpiece.max];
      const P = (i) => [((i & 1) ? b2[0] : a[0]) - o[0], ((i & 2) ? b2[1] : a[1]) - o[1], ((i & 4) ? b2[2] : a[2]) - o[2]];
      const quad = (q, f) => {
        const c = workpiece.clear ? base.map((v) => v * (0.7 + f)) : mix(base, f * k);
        for (const i of [q[0], q[1], q[2], q[0], q[2], q[3]]) { const p = P(i); faces.push(p[0], p[1], p[2], c[0], c[1], c[2], 0, 0); }
      };
      quad([4, 5, 7, 6], 0.30);   // top
      quad([0, 1, 3, 2], 0.10);   // bottom
      quad([0, 1, 5, 4], 0.20);   // -Y
      quad([2, 3, 7, 6], 0.20);   // +Y
      quad([0, 2, 6, 4], 0.15);   // -X
      quad([1, 3, 7, 5], 0.15);   // +X
      const ec = mix(base, workpiece.clear ? 1 : workpiece.estimated ? 0.5 : 0.9);
      for (const [i, j] of [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]]) {
        for (const p of [P(i), P(j)]) lines.push(p[0], p[1], p[2], ec[0], ec[1], ec[2], 0, 0);
      }
      const pc = workpiece.clear ? [0.80, 0.86, 0.93] : [0.62, 0.68, 0.76];
      for (const e of workpiece.edges || []) {
        lines.push(e[0] - o[0], e[1] - o[1], e[2] - o[2], pc[0], pc[1], pc[2], 0, 0);
        lines.push(e[3] - o[0], e[4] - o[1], e[5] - o[2], pc[0], pc[1], pc[2], 0, 0);
      }
    }
    wpFaces = new Float32Array(faces);
    wpLines = new Float32Array(lines);
    if (gl) {
      gl.bindBuffer(gl.ARRAY_BUFFER, wfbo);
      gl.bufferData(gl.ARRAY_BUFFER, wpFaces, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, wlbo);
      gl.bufferData(gl.ARRAY_BUFFER, wpLines, gl.STATIC_DRAW);
    }
  }

  /** The block as if it were of glass, over what is drawn already: a dozen triangles, so it costs nothing on a slow display. solid: the part is there as a body; else its lines, which come with the block */
  function drawClear(solid) {
    const box = Math.min(24, wpLines.length / STRIDE), all = wpLines.length / STRIDE;
    const lines = (from, n, dim) => { if (n > 0) { bindAttribs(wlbo); gl.uniform1f(loc.uDim, dim); gl.drawArrays(gl.LINES, from, n); } };
    gl.depthMask(false);
    // what of the block lies behind something, faintly
    gl.disable(gl.DEPTH_TEST);
    if (!solid) { lines(0, box, 0.5); lines(box, all - box, 0.95); }
    gl.enable(gl.DEPTH_TEST);
    if (!solid || workpiece.clear === 'around') {
      gl.enable(gl.BLEND);
      gl.blendColor(0, 0, 0, solid ? CLEAR : 0.7 * CLEAR);
      gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
      bindAttribs(wfbo);
      gl.uniform1f(loc.uDim, 1);
      gl.drawArrays(gl.TRIANGLES, 0, wpFaces.length / STRIDE);
      gl.disable(gl.BLEND);
    }
    gl.depthMask(true);
    if (!solid) {          // (which of its edges are in front)
      gl.colorMask(false, false, false, false);
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1, 1);
      bindAttribs(wfbo);
      gl.drawArrays(gl.TRIANGLES, 0, wpFaces.length / STRIDE);
      gl.disable(gl.POLYGON_OFFSET_FILL);
      gl.colorMask(true, true, true, true);
    }
    gl.depthMask(false);
    lines(0, box, solid && workpiece.clear !== 'around' ? 0.45 : 0.95);
    gl.depthMask(true);
    if (!solid) gl.clear(gl.DEPTH_BUFFER_BIT);
  }

  function toolMarker(pos) {
    if (!pos) return new Float32Array(0);
    const L = cam.scale * 0.06;
    const p = [pos[0] - origin[0], pos[1] - origin[1], pos[2] - origin[2]];
    const c = [1, 1, 1];
    const out = [];
    const push = (q) => out.push(q[0], q[1], q[2], c[0], c[1], c[2], 0, 0);
    const line = (a, b) => { push(a); push(b); };
    const circle = (rad, z, segsN = 32) => {
      if (!(rad > 0)) return;
      for (let i = 0; i < segsN; i++) {
        const a0 = (i / segsN) * Math.PI * 2;
        const a1 = ((i + 1) / segsN) * Math.PI * 2;
        line(
          [p[0] + rad * Math.cos(a0), p[1] + rad * Math.sin(a0), p[2] + z],
          [p[0] + rad * Math.cos(a1), p[1] + rad * Math.sin(a1), p[2] + z],
        );
      }
    };
    const crossAtZ = (s, z = 0) => {
      if (!(s > 0)) return;
      line([p[0] - s, p[1], p[2] + z], [p[0] + s, p[1], p[2] + z]);
      line([p[0], p[1] - s, p[2] + z], [p[0], p[1] + s, p[2] + z]);
    };
    if (toolShape) {
      const r = toolShape.diameter / 2;
      const h = toolShape.length;
      const shape = toolShape.shape || 'flat';
      if (toolShape.flutes && shape !== 'tslot') {
        // Trace each cutting edge from the centre across the tip profile
        // and up the helix. Keep the marker steady at high spindle speeds.
        const cone = shape === 'drill' || shape === 'chamfer';
        const cr = shape === 'ball' ? r : shape === 'bull' ? Math.min(r, toolShape.cornerRadius || r * 0.25) : 0;
        const tip = cone ? Math.min(r, toolShape.tipDia * 0.5) : r - cr;
        const shoulder = cone ? (r - tip) / Math.tan((toolShape.tipAngle || (shape === 'drill' ? 118 : 90)) * Math.PI / 360) : cr;
        const twist = Math.tan(toolShape.helixDeg * Math.PI / 180) / r;
        const end = Math.max(h, shoulder);
        circle(r, shoulder, 48);
        circle(r, end, 48);
        for (let i = 0; i < toolShape.flutes; i++) {
          const angle = 2 * Math.PI * i / toolShape.flutes;
          let last = p;
          const edge = (radius, z) => {
            const a = angle + z * twist;
            const q = [p[0] + radius * Math.cos(a), p[1] + radius * Math.sin(a), p[2] + z];
            line(last, q);
            last = q;
          };
          if (tip > 0) edge(tip, 0);
          for (let j = 1; j <= 12 && shoulder > 0; j++) {
            const t = j / 12, a = t * Math.PI / 2;
            if (cone) edge(tip + t * (r - tip), t * shoulder);
            else edge(tip + cr * Math.sin(a), cr * (1 - Math.cos(a)));
          }
          const steps = Math.min(128, Math.max(16, Math.ceil((end - shoulder) * twist * 9)));
          for (let j = 1; j <= steps; j++) edge(r, shoulder + (end - shoulder) * j / steps);
        }
      } else if (shape === 'ball') {
        for (const z of [0.25 * r, 0.6 * r, r]) {
          circle(Math.sqrt(Math.max(0, z * (2 * r - z))), z);
        }
        const m = 16;
        // (turned by an eighth like the others: from the usual corner the upright lines are its outline, not a thin shank inside its rings)
        for (const [ux, uy] of [[Math.SQRT1_2, Math.SQRT1_2], [Math.SQRT1_2, -Math.SQRT1_2]]) {
          for (let i = 0; i < m; i++) {
            const t0 = (i / m) * Math.PI;
            const t1 = ((i + 1) / m) * Math.PI;
            const r0 = r * Math.cos(t0), z0 = r - r * Math.sin(t0);
            const r1 = r * Math.cos(t1), z1 = r - r * Math.sin(t1);
            line([p[0] + ux * r0, p[1] + uy * r0, p[2] + z0], [p[0] + ux * r1, p[1] + uy * r1, p[2] + z1]);
          }
        }
        if (h > r) {
          circle(r, h);
          for (let i = 0; i < 4; i++) {
            const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
            line([p[0] + r * Math.cos(a), p[1] + r * Math.sin(a), p[2] + r], [p[0] + r * Math.cos(a), p[1] + r * Math.sin(a), p[2] + h]);
          }
        }
      } else if (shape === 'bull') {
        const cr = toolShape.cornerRadius > 0 ? Math.min(toolShape.cornerRadius, r * 0.99, h * 0.9) : Math.min(r * 0.25, h * 0.4);
        const rc = Math.max(0, r - cr);
        if (rc > 1e-6) circle(rc, 0);
        circle(r, cr);
        if (h > cr) circle(r, h);
        const fSegs = 4;
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
          const ca = Math.cos(a), sa = Math.sin(a);
          for (let j = 0; j < fSegs; j++) {
            const t0 = (j / fSegs) * (Math.PI / 2);
            const t1 = ((j + 1) / fSegs) * (Math.PI / 2);
            const r0 = rc + cr * Math.sin(t0), z0 = cr - cr * Math.cos(t0);
            const r1 = rc + cr * Math.sin(t1), z1 = cr - cr * Math.cos(t1);
            line([p[0] + r0 * ca, p[1] + r0 * sa, p[2] + z0], [p[0] + r1 * ca, p[1] + r1 * sa, p[2] + z1]);
          }
          if (h > cr) line([p[0] + r * ca, p[1] + r * sa, p[2] + cr], [p[0] + r * ca, p[1] + r * sa, p[2] + h]);
        }
        crossAtZ(Math.min((rc || r) * 0.5, L / 2));
      } else if (shape === 'chamfer' || shape === 'drill') {
        const rTip = toolShape.tipDia > 0 ? Math.min(toolShape.tipDia / 2, r * 0.95) : 0;
        const angle = Math.max(10, Math.min(175, toolShape.tipAngle > 0 ? toolShape.tipAngle : (shape === 'drill' ? 118 : 90)));
        const halfAngle = (angle * Math.PI) / 360;
        const coneH = Math.max(1e-6, Math.min(h * 0.6, (r - rTip) / Math.tan(halfAngle)));
        if (rTip > 0) circle(rTip, 0);
        circle(r, coneH);
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          const ca = Math.cos(a), sa = Math.sin(a);
          line([p[0] + rTip * ca, p[1] + rTip * sa, p[2]], [p[0] + r * ca, p[1] + r * sa, p[2] + coneH]);
        }
        if (h > coneH) {
          circle(r, h);
          for (let i = 0; i < 4; i++) {
            const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
            line([p[0] + r * Math.cos(a), p[1] + r * Math.sin(a), p[2] + coneH], [p[0] + r * Math.cos(a), p[1] + r * Math.sin(a), p[2] + h]);
          }
        }
        crossAtZ(Math.min((rTip || r * 0.35) * 0.5, L / 2));
      } else if (shape === 'tslot') {
        const headH = toolShape.headHeight > 0 ? Math.min(toolShape.headHeight, h * 0.85) : Math.min(r * 0.6, h * 0.35);
        const rNeck = toolShape.neckDia > 0 ? Math.min(toolShape.neckDia / 2, r * 0.95) : r * 0.45;
        circle(r, 0);
        circle(r, headH);
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          line([p[0] + r * Math.cos(a), p[1] + r * Math.sin(a), p[2]], [p[0] + r * Math.cos(a), p[1] + r * Math.sin(a), p[2] + headH]);
        }
        circle(rNeck, headH);
        if (h > headH) {
          circle(rNeck, h);
          for (let i = 0; i < 4; i++) {
            const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
            line([p[0] + rNeck * Math.cos(a), p[1] + rNeck * Math.sin(a), p[2] + headH], [p[0] + rNeck * Math.cos(a), p[1] + rNeck * Math.sin(a), p[2] + h]);
          }
        }
        crossAtZ(Math.min(r * 0.5, L / 2));
      } else {
        // flat cylinder: tip circle, top circle, four side lines, and tip cross
        circle(r, 0);
        circle(r, h);
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
          line([p[0] + r * Math.cos(a), p[1] + r * Math.sin(a), p[2]], [p[0] + r * Math.cos(a), p[1] + r * Math.sin(a), p[2] + h]);
        }
        crossAtZ(Math.min(r * 0.5, L / 2));
      }
      return new Float32Array(out);
    }
    line(p, [p[0], p[1], p[2] + L * 2]);
    crossAtZ(L / 2);
    return new Float32Array(out);
  }

  /** how: 'full' for every pixel the display has, 'still' for a view that has come to rest */
  function render(how = '') {
    if (away()) return;
    try { paint(how); } catch (e) { if (!away()) throw e; }        // (taken away in the middle of it)
  }
  function paint(how) {
    clearTimeout(sharpen);
    const film = filming();
    if (film && film.skip) return;
    if (film) how = 'full';
    sentMoving = false;
    sentShare = 0;
    scale = 1;
    let layered = false, fine = false;
    if (gl && paced() && !solidPainter.light) workNow();
    if (gl && paced() && !solidPainter.light && how !== 'full') {
      sentMoving = how !== 'still' && inMotion();
      // (the very first one with one ray for each pixel: nobody knows yet what this display can do, and the sharp one follows at once)
      const share = Math.min(met ? 1 : QUALITY[2], sentMoving ? quality.moving : quality.free ? 1 : Math.min(quality.moving, 0.999));
      layered = share < 1 && !!solidPainter.layered;
      fine = !!solidPainter.fine;
      if (!layered) {
        scale = sentShare = solidPainter.layered ? 1 : sentMoving ? quality.moving : quality.still;
        if (sentMoving && scale < quality.still) sharpen = setTimeout(rest, 220);
      }
    }
    const { w, h } = size();
    const M = matrix();
    // (what the painter only has for a view at rest is kept as long as nothing moves, also by a GPU that needs no layers)
    shown = film && gl && paced() && solidPainter.layered ? wholeLayer(M, w, h, film.rows || 240, film.rays === 4) : layered ? stockLayer(M, w, h) : fine && sharp && sharp.key === stockKey(M, w, h) ? sharp : null;
    whole1 = !!film && !!gl && (!paced() || !!(solidPainter.layered || solidPainter.light));
    if (shown && !layered) sentShare = 0;
    if (shown && shown !== sharp) sharpen = setTimeout(rest, sentMoving ? 220 : 40);
    else if (shown ? !sharp.done : fine) sharpen = setTimeout(rest, shown ? 40 : 250);
    stripes = shown || !paced() || solidPainter.light ? 1 : pieces(w, h, sentShare || scale, how === 'full');
    if (paced() && !solidPainter.light && !shown) { sentKey = workKey(); sentPixels = (w * h) / scale ** 2; }
    const { full, k } = playState();
    let part = null;
    let toolPos = null;
    if (!full && k >= 0) {
      part = partial(k, time);
      toolPos = part.pos;
    } else if (segs.length) toolPos = segs[segs.length - 1].end;
    if (liveToolPos) toolPos = liveToolPos;
    const doneVerts = full ? verts.length / STRIDE : (k >= 0 ? segFirst[k] : 0);
    const marker = !showMarker || (solidPainter?.active && solidPainter.drawsTool) ? new Float32Array(0) : toolMarker(toolPos);
    const dash = cam.scale * 0.025;
    if (gl) renderGl(M, w, h, full, doneVerts, part, marker, dash);
    else render2d(M, w, h, full, doneVerts, part, marker, dash);
    painted += 1;
    if (paced()) pacer.drawn();
    if (!paced() || typeof gl.fenceSync !== 'function') finished = painted;
    updateInfo();
  }

  // ---- the stock as a picture of its own (layer), for a GPU that can't trace all of it in time: traced with fewer rays
  // or pixels while something moves, and put under the lines, which always have every pixel. Once the view is at rest it
  // is traced again with everything, a strip at a time, so that the page never waits long; that picture stays good until
  // the view or the cut changes.
  let quick = null, sharp = null;      // {fb, tex, depth, w, h, key, share | rays, done, fine}
  let shown = null;                    // the one under the last frame; null: traced straight into it
  const strips = createStrips();
  let strip = false, stripAt = 0, stripKey = '';
  let wholeMs = UNKNOWN_MS;                  // what everything at once would take, by the last frame: for the first strip
  let wholePixels = 1e6, stripes = 1;  // of the picture it was taken from; what the next one is traced in
  let layProg = null, layLoc = null;
  function layer(old, w, h) {
    if (old && old.w === w && old.h === h) return old;
    if (old) { gl.deleteFramebuffer(old.fb); gl.deleteTexture(old.tex); gl.deleteTexture(old.depth); }
    const make = (inner, fmt, type, filter) => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, inner, w, h, 0, fmt, type, null);
      for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, filter);
      for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
      gl.bindTexture(gl.TEXTURE_2D, null);
      return t;
    };
    const tex = make(gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR);
    const depth = make(gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, gl.NEAREST);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fb, tex, depth, w, h, key: '', share: 0, rays: 0, done: false };
  }
  // rows y0..y0+rows of the stock into a layer
  // (spots: only these places of it, [x, y, w, h])
  function trace(to, M, rays, y0 = 0, rows = to.h, fine = false, cuts = 1, spots = null) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, to.fb);
    gl.enable(gl.SCISSOR_TEST);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.clearColor(0, 0, 0, 0);
    for (const q of spots || [[0, y0, to.w, rows]]) { gl.scissor(...q); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); }
    solidPainter.draw({ M, origin, w: to.w, h: to.h, ...solidLights(), rays, layer: true, fine, rows: [y0, rows], pieces: cuts, spots });
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  const stockKey = (M, w, h) => [w, h, ...origin, ...M, solidPainter.version].join();
  function stockLayer(M, w, h) {
    const key = stockKey(M, w, h);
    if (sharp && sharp.key === key) return sharp;
    const share = Math.min(quality.moving, QUALITY[1]);
    if (quick && quick.key === key && quick.share >= share) return quick;
    const [q, rays] = LOOKS[QUALITY.indexOf(share)];
    quick = layer(quick, Math.max(1, Math.round(w * q)), Math.max(1, Math.round(h * q)));
    sentKey = workKey();
    sentPixels = w * h;
    trace(quick, M, rays, 0, quick.h, false, pieces(w, h, share));
    quick.key = key;
    quick.share = sentShare = share;
    return quick;
  }
  // all of it at once, for a film. In strips all the same, each waited for: a single one over all of a large picture can take so long that the display's driver gives up.
  // First one ray for every pixel, then all four where the picture is not even: where it is, they would all say the same. (film.rays: 4: four everywhere, to hold it against)
  let pixels = null;
  function wholeLayer(M, w, h, rows, everywhere = false) {
    const key = stockKey(M, w, h);
    if (sharp && sharp.done && !sharp.fine && sharp.key === key) return sharp;
    sharp = layer(sharp, w, h);
    const read = (x, y, wide, high, to) => { gl.bindFramebuffer(gl.FRAMEBUFFER, sharp.fb); gl.readPixels(x, y, wide, high, gl.RGBA, gl.UNSIGNED_BYTE, to); gl.bindFramebuffer(gl.FRAMEBUFFER, null); };
    const dot = new Uint8Array(4);             // (reading it waits for the strip. gl.finish() alone does not in every browser)
    if (!everywhere && (!pixels || pixels.length !== 4 * w * h)) pixels = new Uint8Array(4 * w * h);
    for (let y = 0; y < h; y += rows) {
      const high = Math.min(rows, h - y);
      trace(sharp, M, everywhere ? 4 : 1, y, high);
      if (everywhere) read(0, y, 1, 1, dot); else read(0, y, w, high, pixels.subarray(4 * w * y, 4 * w * (y + high)));
    }
    if (!everywhere) {
      const most = w * rows / 4;
      let some = [], size = 0;
      const now = () => { if (some.length) { trace(sharp, M, 4, 0, h, false, 1, some); read(some[0][0], some[0][1], 1, 1, dot); } some = []; size = 0; };
      for (const q of unevenSpots(pixels, w, h)) { some.push(q); if ((size += q[2] * q[3]) > most) now(); }
      now();
    }
    stripKey = '';
    Object.assign(sharp, { key, rays: 4, done: true, fine: false });
    return sharp;
  }
  function drawLayer(from, w, h) {
    if (!layProg) {
      layProg = gl.createProgram();
      for (const [type, src] of [[gl.VERTEX_SHADER, VS_LAYER], [gl.FRAGMENT_SHADER, FS_LAYER]]) {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        gl.attachShader(layProg, s);
      }
      gl.linkProgram(layProg);
      layLoc = { col: gl.getUniformLocation(layProg, 'uCol'), dep: gl.getUniformLocation(layProg, 'uDep'), same: gl.getUniformLocation(layProg, 'uSame') };
    }
    gl.useProgram(layProg);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, from.depth);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, from.tex);
    gl.uniform1i(layLoc.col, 0);
    gl.uniform1i(layLoc.dep, 1);
    gl.uniform1i(layLoc.same, from.w === w && from.h === h ? 1 : 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
  }

  // nothing moved for a moment: the same view once more, sharp. First every pixel with one ray, then with all four. A painter
  // that has more to show of a view at rest (fine) shows it here; that may take far longer than the plain picture.
  function rest() {
    if (away()) return;
    try { sharpenNow(); } catch (e) { if (!away()) throw e; }
  }
  function sharpenNow() {
    if (raf) return;                 // a frame is on its way, and asks again
    if (patient) { sharpen = setTimeout(rest, 30); return; }
    if (!pacer.ready()) { sharpen = setTimeout(rest, 8); return; }
    if (!paced() || !solidPainter.layered) { render('still'); return; }
    const fine = !!solidPainter.fine;
    if (fine && (drag || pinch || held)) { sharpen = setTimeout(rest, 200); return; }         // held, but still in hand
    const { w, h } = size();
    const M = matrix();
    const key = stockKey(M, w, h);
    if (stripKey !== key) {
      sharp = layer(sharp, w, h);
      sharp.key = '';
      sharp.done = false;
      sharp.fine = fine;
      sharp.rays = !fine && quick && quick.key === key && quick.w === w && quick.h === h ? 4 : 1;
      stripKey = key;
      stripAt = 0;
      strips.start(h, wholeMs * (sharp.rays / 4), quality.lag, fine);
    }
    if (sharp.done) return;
    const rows = Math.min(h - stripAt, strips.rows);
    trace(sharp, M, sharp.rays, stripAt, rows, fine);
    strip = true;
    pacer.drawn(true);
    stripAt += rows;
    if (stripAt < h) { sharpen = setTimeout(rest, 4); return; }
    sharp.key = key;
    stripAt = 0;
    if (sharp.rays === 4) sharp.done = true;
    else { const first = strips.spent; sharp.rays = 4; strips.start(h, fine ? Math.min(wholeMs, 4 * first) : wholeMs, quality.lag, fine); }          // (the marks of the teeth take another time than the plain cut that wholeMs is about)
    draw();
  }

  function solidLights() {
    const { d, r, u } = basis();
    return {
      keyDir: normalize3([r[0] * 0.45 + u[0] * 0.55 + d[0] * 0.70, r[1] * 0.45 + u[1] * 0.55 + d[1] * 0.70, r[2] * 0.45 + u[2] * 0.55 + d[2] * 0.70]),
      fillDir: normalize3([-r[0] * 0.60 - u[0] * 0.25 + d[0] * 0.45, -r[1] * 0.60 - u[1] * 0.25 + d[1] * 0.45, -r[2] * 0.60 - u[2] * 0.25 + d[2] * 0.45]),
      viewDir: d,
    };
  }

  function bindAttribs(buffer) {
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    const F = 4;
    gl.vertexAttribPointer(loc.aPos, 3, gl.FLOAT, false, STRIDE * F, 0);
    gl.vertexAttribPointer(loc.aCol, 3, gl.FLOAT, false, STRIDE * F, 3 * F);
    gl.vertexAttribPointer(loc.aDist, 1, gl.FLOAT, false, STRIDE * F, 6 * F);
    gl.vertexAttribPointer(loc.aRapid, 1, gl.FLOAT, false, STRIDE * F, 7 * F);
  }

  function renderGl(M, w, h, full, doneVerts, part, marker, dash) {
    const setAttribs = (map, names, on) => {
      for (const a of names) if (map[a] >= 0) {
        if (on) gl.enableVertexAttribArray(map[a]);
        else gl.disableVertexAttribArray(map[a]);
      }
    };
    /** the coloured way, two pixels wide; what is strong is wider yet, and never hidden. Of a program that is being played only as far as it is cut. faint: every line once, as it is let through */
    const drawPainted = (bright, faint) => {
      bindAttribs(vbo);
      gl.uniform1f(loc.uDim, bright);
      const nudge = (x, y) => gl.uniform2f(loc.uShift, 2 * x / w, 2 * y / h), wide = faint ? 0 : Math.max(1, Math.round(displayDpr() * scale));
      for (let i = 0; i < 1 + wide; i += 1) for (let j = 0; j < 1 + wide; j += 1) { nudge(i, j); gl.drawArrays(gl.LINES, 0, doneVerts); }
      gl.uniform1f(loc.uDim, 1);
      gl.disable(gl.DEPTH_TEST);
      for (let i = -wide; i <= 2 * wide && strong.length && !faint; i += 1) for (let j = -wide; j <= 2 * wide; j += 1) { nudge(i, j); for (const [f, n] of strong) if (f < doneVerts) gl.drawArrays(gl.LINES, f, Math.min(n, doneVerts - f)); }
      gl.enable(gl.DEPTH_TEST);
      nudge(0, 0);
      if (!part || !part.verts.length) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, dbo);
      gl.bufferData(gl.ARRAY_BUFFER, part.verts, gl.DYNAMIC_DRAW);
      bindAttribs(dbo);
      gl.uniform1f(loc.uDim, bright);
      for (let i = 0; i < 1 + wide; i += 1) { nudge(i, i); gl.drawArrays(gl.LINES, 0, part.verts.length / STRIDE); }
      nudge(0, 0);
    };
    const drawToolpath = (nv, bright) => {
      if (dyed) { drawPainted(bright, solidFaint && hlRanges.length > 0); return; }
      if (nv) {
        bindAttribs(vbo);
        if (!full) {
          gl.uniform1f(loc.uDim, 0.22);
          gl.drawArrays(gl.LINES, 0, nv);
        }
        gl.uniform1f(loc.uDim, bright);
        if (doneVerts) gl.drawArrays(gl.LINES, 0, doneVerts);
      }
      if (part && part.verts.length) {
        gl.bindBuffer(gl.ARRAY_BUFFER, dbo);
        gl.bufferData(gl.ARRAY_BUFFER, part.verts, gl.DYNAMIC_DRAW);
        bindAttribs(dbo);
        gl.uniform1f(loc.uDim, bright);
        gl.drawArrays(gl.LINES, 0, part.verts.length / STRIDE);
      }
    };
    gl.viewport(0, 0, w, h);
    gl.clearColor(bg[0], bg[1], bg[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(prog);
    setAttribs(loc, ['aPos', 'aCol', 'aDist', 'aRapid'], true);
    gl.uniformMatrix4fv(loc.uMvp, false, M);
    gl.uniform1f(loc.uDash, dash);
    gl.uniform3f(loc.uBg, bg[0], bg[1], bg[2]);
    gl.uniform4f(loc.uOverride, 0, 0, 0, 0);
    gl.uniform2f(loc.uShift, 0, 0);
    /** what is drawn from now on is let through: v: how much of it is there, rapids: how much of that of the rapid moves. (The picture itself stays whole: the page behind it is not to shine through) */
    const lets = (v, rapids = 1) => {
      gl.uniform1f(loc.uLets, v); gl.uniform1f(loc.uRapids, rapids);
      if (v < 1 || rapids < 1) { gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE); } else gl.disable(gl.BLEND);
    };
    lets(1);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    // grid and axes: drawn first and without depth writes, so they never hide the path
    if (helpers.length) {
      bindAttribs(hbo);
      gl.uniform1f(loc.uDim, 1);
      gl.depthMask(false);
      gl.drawArrays(gl.LINES, 0, helpers.length / STRIDE);
      gl.depthMask(true);
    }
    // (setOthers()'s lie in 20 bytes a corner: x y z, how far along, and the color with "a rapid move" in the fourth byte)
    const bindOthers = (o) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, o.buffer);
      gl.vertexAttribPointer(loc.aPos, 3, gl.FLOAT, false, 20, 0);
      gl.vertexAttribPointer(loc.aDist, 1, gl.FLOAT, false, 20, 12);
      gl.vertexAttribPointer(loc.aCol, 3, gl.UNSIGNED_BYTE, true, 20, 16);
      gl.vertexAttribPointer(loc.aRapid, 1, gl.UNSIGNED_BYTE, true, 20, 19);
    };
    /** some lines of each of them where they belong: which: 'ranges', 'strong' or 'marked', from, to: nudged by so many pixels to either side */
    const drawOthers = (which, from = 0, to = 0) => {
      for (const o of others) {
        if (!o.places.some((q) => q[which].length)) continue;
        bindOthers(o);
        for (const q of o.places) {
          if (!q[which].length) continue;
          gl.uniformMatrix4fv(loc.uMvp, false, movedMatrix(M, q, o.origin, origin));
          for (let i = from; i <= to; i += 1) for (let j = from; j <= to; j += 1) { gl.uniform2f(loc.uShift, 2 * i / w, 2 * j / h); for (const [f, n] of q[which]) gl.drawArrays(gl.LINES, f, n); }
        }
      }
      gl.uniformMatrix4fv(loc.uMvp, false, M);
      gl.uniform2f(loc.uShift, 0, 0);
    };
    const nv = verts.length / STRIDE;
    const painting = !!(solidPainter && solidPainter.active);
    const drawSolid = painting || (solidActive && solidTiles.size > 0);
    if (drawSolid && painting) {
      setAttribs(loc, ['aPos', 'aCol', 'aDist', 'aRapid'], false);
      if (shown) {
        drawLayer(shown, w, h);
        if (solidPainter.drawTool) solidPainter.drawTool({ M, origin, w, h, ...solidLights() });
      } else solidPainter.draw({ M, origin, w, h, ...solidLights(), pieces: stripes });
      gl.viewport(0, 0, w, h);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.depthMask(true);
      gl.useProgram(prog);
      setAttribs(loc, ['aPos', 'aCol', 'aDist', 'aRapid'], true);
    }
    if (drawSolid && !painting) {
      setAttribs(loc, ['aPos', 'aCol', 'aDist', 'aRapid'], false);
      gl.useProgram(progSolid);
      setAttribs(solidLoc, ['aPos', 'aNorm', 'aCol'], true);
      const { keyDir, fillDir, viewDir } = solidLights();
      gl.uniformMatrix4fv(solidLoc.uMvp, false, M);
      gl.uniform3f(solidLoc.uOrigin, origin[0], origin[1], origin[2]);
      gl.uniform3f(solidLoc.uKeyDir, keyDir[0], keyDir[1], keyDir[2]);
      gl.uniform3f(solidLoc.uFillDir, fillDir[0], fillDir[1], fillDir[2]);
      gl.uniform3f(solidLoc.uViewDir, viewDir[0], viewDir[1], viewDir[2]);
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1.0, 1.0);
      const F = 4;
      for (const { vbo: tileVbo, count } of solidTiles.values()) {
        if (!count) continue;
        gl.bindBuffer(gl.ARRAY_BUFFER, tileVbo);
        if (solidLoc.aPos >= 0) gl.vertexAttribPointer(solidLoc.aPos, 3, gl.FLOAT, false, SOLID_STRIDE * F, 0);
        if (solidLoc.aNorm >= 0) gl.vertexAttribPointer(solidLoc.aNorm, 3, gl.FLOAT, false, SOLID_STRIDE * F, 3 * F);
        if (solidLoc.aCol >= 0) gl.vertexAttribPointer(solidLoc.aCol, 3, gl.FLOAT, false, SOLID_STRIDE * F, 6 * F);
        gl.drawArrays(gl.TRIANGLES, 0, count);
      }
      gl.disable(gl.POLYGON_OFFSET_FILL);
      setAttribs(solidLoc, ['aPos', 'aNorm', 'aCol'], false);
      gl.useProgram(prog);
      setAttribs(loc, ['aPos', 'aCol', 'aDist', 'aRapid'], true);
    }
    if (also) {
      setAttribs(loc, ['aPos', 'aCol', 'aDist', 'aRapid'], false);
      also({ M, origin, w, h, ...solidLights() });
      gl.useProgram(prog);
      setAttribs(loc, ['aPos', 'aCol', 'aDist', 'aRapid'], true);
    }
    // (the lines and the cutter on their way out: let through)

    const lines = drawSolid && !linesStay ? 1 - solidFade : 1, otherMarks = others.some((o) => o.places.some((q) => q.marked.length));
    lets(lines);
    if (drawSolid) {
      if (workpiece && workpiece.clear) drawClear(true);
      else if (wpLines.length) {
        gl.depthMask(false);
        bindAttribs(wlbo);
        gl.uniform1f(loc.uDim, 0.45);
        gl.drawArrays(gl.LINES, 0, wpLines.length / STRIDE);
        gl.depthMask(true);
      }
      if (solidShowPath && nv && lines * (1 - pathFade) > 0) {
        // (faint: let through, not mixed with the background, which would be dark on the metal; and what the metal hides is not drawn)
        const faint = solidFaint && (hlRanges.length > 0 || otherMarks), there = lines * (1 - pathFade);
        if (!faint && !dyed && pathThrough > 0) {          // (in the colours of setPaint() what the metal hides would be dark lines that say nothing)
          lets(there * pathThrough, rapidsLeft);
          gl.disable(gl.DEPTH_TEST);
          gl.depthMask(false);
          bindAttribs(vbo);
          gl.uniform1f(loc.uDim, 0.16);
          gl.drawArrays(gl.LINES, 0, nv);
          gl.enable(gl.DEPTH_TEST);
          gl.depthMask(true);
        }
        lets(faint ? 0.2 * there : there, rapidsLeft);
        drawToolpath(nv, 0.92);
        if (others.length) {
          gl.uniform1f(loc.uDim, 0.92);
          drawOthers('ranges', 0, dyed && !faint ? Math.max(1, Math.round(displayDpr() * scale)) : 0);
          if (dyed && !faint) { const wide = Math.max(1, Math.round(displayDpr() * scale)); gl.disable(gl.DEPTH_TEST); gl.uniform1f(loc.uDim, 1); drawOthers('strong', -wide, 2 * wide); gl.enable(gl.DEPTH_TEST); }
        }
      }
    } else {
      // workpiece: faces sorted by the depth test, then its edges; the depth is cleared afterwards so
      // the toolpath (inside the material) is never hidden by it
      if (workpiece && workpiece.clear) drawClear(false);
      else if (wpFaces.length) {
        bindAttribs(wfbo);
        gl.uniform1f(loc.uDim, 1);
        gl.drawArrays(gl.TRIANGLES, 0, wpFaces.length / STRIDE);
        gl.depthMask(false);
        bindAttribs(wlbo);
        gl.drawArrays(gl.LINES, 0, wpLines.length / STRIDE);
        gl.depthMask(true);
        gl.clear(gl.DEPTH_BUFFER_BIT);
      }
      drawToolpath(nv, 1);
    }
    // highlighted line on top
    lets(lines);
    if ((hlRanges.length || otherMarks) && nv && !(drawSolid && !solidShowHighlight)) {
      gl.disable(gl.DEPTH_TEST);
      bindAttribs(vbo);
      const c = hexRgb(opts.highlightColor || HIGHLIGHT_COLOR);
      if (!dyed) gl.uniform4f(loc.uOverride, c[0], c[1], c[2], 1);          // (the marked cut keeps the colours of setPaint(), it is only thicker)
      gl.uniform1f(loc.uDim, 1);
      // WebGL lines are 1 px: a wider highlight is drawn several times, nudged by whole pixels
      const r = dyed ? Math.max(1, Math.round(displayDpr() * scale)) : Math.max(0, Math.round((((opts.highlightWidth || 1) - 1) / 2) * scale)), upTo = dyed ? doneVerts : nv;
      for (let dx = -r; dx <= r; dx++) {
        for (let dy = -r; dy <= r; dy++) {
          gl.uniform2f(loc.uShift, (2 * dx) / w, (2 * dy) / h);
          for (const [f, n] of hlRanges) if (f < upTo) gl.drawArrays(gl.LINES, f, Math.min(n, upTo - f));
        }
      }
      gl.uniform2f(loc.uShift, 0, 0);
      if (otherMarks) drawOthers('marked', -r, r);
      gl.uniform4f(loc.uOverride, 0, 0, 0, 0);
      gl.enable(gl.DEPTH_TEST);
    }
    if (marker.length) {
      lets(drawSolid ? 1 - solidFade : 1);
      gl.disable(gl.DEPTH_TEST);
      gl.bindBuffer(gl.ARRAY_BUFFER, dbo);
      gl.bufferData(gl.ARRAY_BUFFER, marker, gl.DYNAMIC_DRAW);
      bindAttribs(dbo);
      gl.uniform1f(loc.uDim, 1);
      gl.drawArrays(gl.LINES, 0, marker.length / STRIDE);
      gl.enable(gl.DEPTH_TEST);
    }
    gl.disable(gl.BLEND);
  }

  // 2D fallback. Everything except the tool marker is drawn into an offscreen canvas and reused
  // while nothing but the marker changes, so a moving tool costs one image copy plus a few lines
  // per frame and can follow the display's frame rate even without a GPU.
  function strokeLines(c, M, w, h, dash, arr, from, to, dim, override, dashed) {
    const scalePx = h / 2 / cam.scale; // pixels per world unit (ortho)
    let style = '';
    let isDash = false;
    c.setLineDash([]);
    c.beginPath();
    for (let v = from; v + 1 < to; v += 2) {
      const a = v * STRIDE;
      const b = a + STRIDE;
      const rapid = arr[a + 7] > 0.5 && dashed;
      const col = override || [arr[a + 3], arr[a + 4], arr[a + 5]];
      const cc = cssRgb(col.map((x, i) => bg[i] + (x - bg[i]) * dim));
      if (cc !== style || rapid !== isDash) {
        c.stroke();
        c.beginPath();
        c.strokeStyle = cc;
        style = cc;
        isDash = rapid;
        c.setLineDash(rapid ? [dash * scalePx * 0.55, dash * scalePx * 0.45] : []);
      }
      const p = project(M, arr[a], arr[a + 1], arr[a + 2], w, h);
      const q = project(M, arr[b], arr[b + 1], arr[b + 2], w, h);
      c.moveTo(p[0], p[1]);
      c.lineTo(q[0], q[1]);
    }
    c.stroke();
  }

  let scene2d = null;
  let scene2dKey = '';
  let scene2dVerts = null;
  let scene2dHelpers = null;
  let scene2dWp = null;
  function render2d(M, w, h, full, doneVerts, part, marker, dash) {
    const baseWidth = Math.max(1, (doc.defaultView && doc.defaultView.devicePixelRatio) || 1);
    const key = [w, h, full ? 1 : 0, doneVerts,
      part ? `${part.verts.length}:${Array.from(part.verts.slice(-8)).join(',')}` : '',
      Array.from(M, (v) => v.toFixed(7)).join(','), hlRanges.map((r) => r.join(':')).join(';'),
      opts.highlightColor || '', opts.highlightWidth || 1, opts.colorBy, opts.background, dash.toFixed(7),
      solidActive ? 1 : 0, solidShowPath ? 1 : 0, solidShowHighlight ? 1 : 0, solidRev,
      origin[0].toFixed(7), origin[1].toFixed(7), origin[2].toFixed(7)].join('|');
    if (!scene2d || key !== scene2dKey || scene2dVerts !== verts || scene2dHelpers !== helpers || scene2dWp !== wpFaces) {
      if (!scene2d) scene2d = doc.createElement('canvas');
      if (scene2d.width !== w || scene2d.height !== h) { scene2d.width = w; scene2d.height = h; }
      const c = scene2d.getContext('2d');
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.fillStyle = opts.background;
      c.fillRect(0, 0, w, h);
      c.lineWidth = baseWidth;
      const L = (arr, from, to, dim, override, dashed) => strokeLines(c, M, w, h, dash, arr, from, to, dim, override, dashed);
      L(helpers, 0, helpers.length / STRIDE, 1, null, false);
      const drawSolid2d = solidActive && solidCoarseVerts && solidCoarseVerts.length >= SOLID_STRIDE * 3;
      if (drawSolid2d) {
        const { d } = basis();
        const { keyDir, fillDir, viewDir } = solidLights();
        const hVec = normalize3([keyDir[0] + viewDir[0], keyDir[1] + viewDir[1], keyDir[2] + viewDir[2]]);
        const tris = [];
        const len = solidCoarseVerts.length;
        for (let i = 0; i + 26 < len; i += 27) {
          const p0 = [solidCoarseVerts[i] - origin[0], solidCoarseVerts[i + 1] - origin[1], solidCoarseVerts[i + 2] - origin[2]];
          const p1 = [solidCoarseVerts[i + 9] - origin[0], solidCoarseVerts[i + 10] - origin[1], solidCoarseVerts[i + 11] - origin[2]];
          const p2 = [solidCoarseVerts[i + 18] - origin[0], solidCoarseVerts[i + 19] - origin[1], solidCoarseVerts[i + 20] - origin[2]];
          const nx = solidCoarseVerts[i + 3] + solidCoarseVerts[i + 12] + solidCoarseVerts[i + 21];
          const ny = solidCoarseVerts[i + 4] + solidCoarseVerts[i + 13] + solidCoarseVerts[i + 22];
          const nz = solidCoarseVerts[i + 5] + solidCoarseVerts[i + 14] + solidCoarseVerts[i + 23];
          const nl = Math.hypot(nx, ny, nz);
          let n;
          if (nl > 1e-6) {
            n = [nx / nl, ny / nl, nz / nl];
          } else {
            const gn = cross([p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]]);
            const gl2 = Math.hypot(gn[0], gn[1], gn[2]);
            if (gl2 <= 1e-12) continue;
            n = [gn[0] / gl2, gn[1] / gl2, gn[2] / gl2];
          }
          const nd = dot(n, d);
          if (Math.abs(nd) <= 1e-4) continue;
          if (nd < 0) n = [-n[0], -n[1], -n[2]];
          const q0 = project(M, p0[0], p0[1], p0[2], w, h);
          const q1 = project(M, p1[0], p1[1], p1[2], w, h);
          const q2 = project(M, p2[0], p2[1], p2[2], w, h);
          if (cam.persp && (q0[2] <= 1e-6 || q1[2] <= 1e-6 || q2[2] <= 1e-6)) continue;
          let depth = 0;
          for (const [p, q] of [[p0, q0], [p1, q1], [p2, q2]]) {
            const cz = M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14];
            depth += cam.persp ? cz / q[2] : cz;
          }
          const cr = (solidCoarseVerts[i + 6] + solidCoarseVerts[i + 15] + solidCoarseVerts[i + 24]) / 3;
          const cg = (solidCoarseVerts[i + 7] + solidCoarseVerts[i + 16] + solidCoarseVerts[i + 25]) / 3;
          const cb = (solidCoarseVerts[i + 8] + solidCoarseVerts[i + 17] + solidCoarseVerts[i + 26]) / 3;
          const keyL = Math.max(dot(n, keyDir), 0) * 0.62;
          const fillL = Math.max(dot(n, fillDir), 0) * 0.24;
          const amb = 0.22 + 0.14 * (0.5 + 0.5 * n[2]);
          const spec = Math.pow(Math.max(dot(n, hVec), 0), 28) * 0.22;
          const col = [
            Math.max(0, Math.min(1, cr * (amb + keyL + fillL * 0.88) + (0.5 + 0.5 * cr) * spec)),
            Math.max(0, Math.min(1, cg * (amb + keyL + fillL * 0.94) + (0.5 + 0.5 * cg) * spec)),
            Math.max(0, Math.min(1, cb * (amb + keyL + fillL * 1.04) + (0.5 + 0.5 * cb) * spec)),
          ];
          tris.push({ depth, q0, q1, q2, col });
        }
        tris.sort((x, y) => y.depth - x.depth);
        c.lineWidth = 1;
        for (const { q0, q1, q2, col } of tris) {
          c.fillStyle = cssRgb(col);
          c.beginPath();
          c.moveTo(q0[0], q0[1]);
          c.lineTo(q1[0], q1[1]);
          c.lineTo(q2[0], q2[1]);
          c.closePath();
          c.fill();
          c.strokeStyle = c.fillStyle;
          c.stroke();
        }
        c.lineWidth = baseWidth;
      } else if (wpFaces.length) {
        // faces far to near (painter's order), then the workpiece edges
        const tris = [];
        for (let t = 0; t < wpFaces.length / STRIDE; t += 3) {
          const pts = [0, 1, 2].map((j) => { const a = (t + j) * STRIDE; return [wpFaces[a], wpFaces[a + 1], wpFaces[a + 2]]; });
          const depth = pts.reduce((s, p) => s + M[2] * p[0] + M[6] * p[1] + M[10] * p[2] + M[14], 0);
          tris.push({ t, depth, pts });
        }
        tris.sort((x, y) => y.depth - x.depth);
        const clear = !!workpiece && !!workpiece.clear;
        if (clear) c.globalAlpha = 0.7 * CLEAR;
        for (const { t, pts } of tris) {
          const a = t * STRIDE;
          c.fillStyle = cssRgb([wpFaces[a + 3], wpFaces[a + 4], wpFaces[a + 5]]);
          c.beginPath();
          pts.forEach((p, j) => { const q = project(M, p[0], p[1], p[2], w, h); if (j) c.lineTo(q[0], q[1]); else c.moveTo(q[0], q[1]); });
          c.closePath();
          c.fill();
          c.strokeStyle = c.fillStyle;   // close the hairline gaps between triangles
          if (!clear) c.stroke();
        }
        c.globalAlpha = 1;
        L(wpLines, 0, wpLines.length / STRIDE, 1, null, false);
      }
      const nv = verts.length / STRIDE;
      if (!solidActive || solidShowPath) {
        if (!full && !dyed) L(verts, 0, nv, 0.22, null, true);
        if (doneVerts) L(verts, 0, doneVerts, 1, null, true);
        if (dyed && strong.length) { c.lineWidth = 3 * baseWidth; for (const [f, n] of strong) if (f < doneVerts) L(verts, f, Math.min(f + n, doneVerts), 1, null, false); c.lineWidth = baseWidth; }
        if (part && part.verts.length) L(part.verts, 0, part.verts.length / STRIDE, 1, null, true);
      }
      const hc = hexRgb(opts.highlightColor || HIGHLIGHT_COLOR);
      c.lineWidth = baseWidth * (dyed ? 3 : opts.highlightWidth || 1);
      if (!(solidActive && !solidShowHighlight)) for (const [f, n] of hlRanges) L(verts, f, dyed ? Math.min(f + n, doneVerts) : f + n, 1, dyed ? null : hc, false);
      scene2dKey = key;
      scene2dVerts = verts;
      scene2dHelpers = helpers;
      scene2dWp = wpFaces;
    }
    const c = ctx2d;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.drawImage(scene2d, 0, 0);
    c.lineWidth = baseWidth;
    if (marker.length) strokeLines(c, M, w, h, dash, marker, 0, marker.length / STRIDE, 1, null, false);
  }
  function updateInfo() {
    if (!result) {
      info.textContent = '';
      return;
    }
    const u = result.units || '';
    const b = result.bounds;
    const f = (v) => v.toFixed(u === 'mm' ? 2 : 4);
    info.textContent = b ? `${segs.length} moves  X ${f(b.min[0])}..${f(b.max[0])}  Y ${f(b.min[1])}..${f(b.max[1])}  Z ${f(b.min[2])}..${f(b.max[2])} ${u}` : 'no moves';
    if (ui) ui.sync();
  }

  // ---------------------------------------------------------------- interaction
  const pointers = new Map();
  let drag = null;
  let pinch = null;

  function worldPerPixel() {
    return (cam.scale * 2) / Math.max(1, canvas.clientHeight);
  }
  function pan(dx, dy) {
    const { r, u } = basis();
    const s = worldPerPixel();
    for (let i = 0; i < 3; i++) cam.target[i] += (-dx * r[i] + dy * u[i]) * s;
  }
  function zoomAt(factor, px, py) {
    // keep the point under the pointer still (exact in ortho)
    if (solidPainter?.inspection) {
      // Stop before adjacent pixels round to the same world point.
      const minimum = Math.max(1, radius, ...origin.map(Math.abs))*2e-7;
      factor = Math.max(factor, minimum/worldPerPixel());
    }
    const { r, u } = basis();
    const ox = px - canvas.clientWidth / 2;
    const oy = canvas.clientHeight / 2 - py;
    const s = worldPerPixel();
    const s2 = s * factor;
    for (let i = 0; i < 3; i++) cam.target[i] += (ox * r[i] + oy * u[i]) * (s - s2);
    cam.scale *= factor;
  }

  // the point a drag from (px, py) turns the view about (see choosePivot): the surface is the
  // painter's height map in the solid views
  function pivotAt(px, py) {
    const b = basis();
    const ray = pixelRay(cam, b, px, py, canvas.clientWidth, canvas.clientHeight, radius * 8);
    const at = (t) => [0, 1, 2].map((i) => ray.o[i] + ray.dir[i] * t);
    const o = origin;
    let hf = null;
    try {
      hf = solidPainter?.active && solidPainter.heightField ? solidPainter.heightField(512, true) : null;
    } catch {
      hf = null;
    }
    const wpBox = workpiece ? [workpiece.min.map((v, i) => v - o[i]), workpiece.max.map((v, i) => v - o[i])] : null;
    let surface;
    let solidBox = null;       // of what the painter draws: the stock, or the finished part
    if (hf) {
      const d = solidPainter.bounds;
      if (d) solidBox = [d.min.map((v, i) => v - o[i]), d.max.map((v, i) => v - o[i])];
      const t = heightFieldHit(ray, hf, o, solidBox ? solidBox[0][2] : null);
      surface = t == null ? null : at(t);
    }
    const inWp = wpBox ? rayBox(ray, wpBox[0], wpBox[1]) : undefined;
    // the point on the ray nearest the current centre
    const v = [0, 1, 2].map((i) => cam.target[i] - ray.o[i]);
    // vertices are stored about the middle of the toolpath, so without a workpiece that is the origin
    const box = solidBox || wpBox;
    const middle = box ? box[0].map((lo, i) => (lo + box[1][i]) / 2) : segs.length ? [0, 0, 0] : null;
    return choosePivot({
      surface,
      block: inWp && at(inWp[0]),
      path: surface ? null : pathPointNear(px, py, 24),
      middle,
      seen: !!middle && onScreen(middle),
      spot: at(v[0] * ray.dir[0] + v[1] * ray.dir[1] + v[2] * ray.dir[2]),
      solid: !!(hf || solidActive),
    });
  }
  // a point is on the canvas, and not under what the page lays over its bottom (opts.bottomInset)
  function onScreen(p) {
    const { w, h, dpr } = size();
    const [x, y, depth] = project(matrix(), p[0], p[1], p[2], w, h);
    return depth > 0 && x >= 0 && x <= w && y >= 0 && y <= h - (Number(opts.bottomInset) || 0) * dpr;
  }
  // the point of the toolpath nearest the pointer on screen, within maxPx (null if none)
  function pathPointNear(px, py, maxPx) {
    if (!segs.length || !verts.length) return null;
    const { w, h, dpr } = size();
    const M = matrix();
    const x = px * dpr;
    const y = py * dpr;
    let best = maxPx * dpr;
    let hit = null;
    for (let v = 0; v < verts.length / STRIDE; v += 2) {
      const a = v * STRIDE;
      const b = a + STRIDE;
      const p = project(M, verts[a], verts[a + 1], verts[a + 2], w, h);
      const q = project(M, verts[b], verts[b + 1], verts[b + 2], w, h);
      const ex = q[0] - p[0];
      const ey = q[1] - p[1];
      const L2 = ex * ex + ey * ey;
      const t = L2 > 0 ? Math.max(0, Math.min(1, ((x - p[0]) * ex + (y - p[1]) * ey) / L2)) : 0;
      const d = Math.hypot(p[0] + ex * t - x, p[1] + ey * t - y);
      if (d < best) {
        best = d;
        hit = [0, 1, 2].map((i) => verts[a + i] + (verts[b + i] - verts[a + i]) * t);
      }
    }
    return hit;
  }
  // turn the view by deg (clockwise on screen) about the point under pixel (px, py)
  function rollAt(deg, px, py) {
    const before = basis();
    const ray = pixelRay(cam, before, px, py, canvas.clientWidth, canvas.clientHeight, radius * 8);
    const v = [0, 1, 2].map((i) => cam.target[i] - ray.o[i]);
    const t = v[0] * ray.dir[0] + v[1] * ray.dir[1] + v[2] * ray.dir[2];
    const p = [0, 1, 2].map((i) => ray.o[i] + ray.dir[i] * t);
    cam.roll = ((((cam.roll + deg) % 360) + 540) % 360) - 180;
    cam.target = orbitAbout(cam.target, before, basis(), p);
  }
  function orbit(dx, dy, pivot) {
    const before = basis();
    if (cam.roll) {
      // the drag as it would be on the unrolled screen, so the turn still follows the pointer
      const c = Math.cos((cam.roll * Math.PI) / 180);
      const s = Math.sin((cam.roll * Math.PI) / 180);
      [dx, dy] = [dx * c + dy * s, dy * c - dx * s];
    }
    cam.az -= dx * 0.4;
    cam.el = Math.max(-90, Math.min(90, cam.el + dy * 0.4));
    if (pivot) cam.target = orbitAbout(cam.target, before, basis(), pivot);
  }

  function listen() {
  const own = canvas;
  own.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (own === canvas) life.lost(); });        // (else it is never given back)
  own.addEventListener('webglcontextrestored', () => { if (own === canvas) life.restored(); });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture && canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, [e.offsetX, e.offsetY]);
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), c: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], a, b, twist: 0, rolling: false };
      drag = null;
      return;
    }
    drag = { x: e.offsetX, y: e.offsetY, x0: e.offsetX, y0: e.offsetY, mode: e.button === 2 || e.button === 1 || e.shiftKey ? 'pan' : 'orbit', moved: false, pivot: null };
    if (drag.mode === 'orbit') {
      try {
        drag.pivot = pivotAt(e.offsetX, e.offsetY);
      } catch {
        drag.pivot = null;            // turn about the centre, as before
      }
      if (drag.pivot && !drag.pivot.every(Number.isFinite)) drag.pivot = null;
    }
    canvas.style.cursor = 'grabbing';
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, [e.offsetX, e.offsetY]);
    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      const c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      if (d > 0 && pinch.d > 0) zoomAt(pinch.d / d, c[0], c[1]);
      pan(c[0] - pinch.c[0], c[1] - pinch.c[1]);
      let turn = d > 0 && pinch.d > 0 ? twistDeg(pinch.a, pinch.b, a, b) : 0;
      let { twist, rolling } = pinch;
      if (!rolling) {
        twist += turn;
        turn = 0;
        rolling = Math.abs(twist) > TWIST_START_DEG;
      }
      if (turn) rollAt(turn, c[0], c[1]);
      pinch = { d, c, a, b, twist, rolling };
      draw();
      return;
    }
    if (!drag) return;
    const dx = e.offsetX - drag.x;
    const dy = e.offsetY - drag.y;
    drag.x = e.offsetX;
    drag.y = e.offsetY;
    if (Math.hypot(e.offsetX - drag.x0, e.offsetY - drag.y0) > 3) drag.moved = true;
    if (drag.mode === 'pan') pan(dx, dy);
    else orbit(dx, dy, drag.pivot);
    draw();
  });
  const up = (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (drag && !drag.moved && e.type === 'pointerup' && e.button === 0) { if (clickHandler) clickHandler(rayAt(e.offsetX, e.offsetY)); else pick(e.offsetX, e.offsetY); }
    drag = null;
    canvas.style.cursor = 'grab';
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  // a touch can end without either (the window loses it); a finger left in the list would turn the
  // next one-finger drag into a pinch
  canvas.addEventListener('lostpointercapture', (e) => { if (pointers.has(e.pointerId)) up(e); });
  canvas.addEventListener('dblclick', (e) => {
    if (!solidPainter?.inspection) return;
    zoomAt(0.2, e.offsetX, e.offsetY);
    draw();
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    wheelAt = performance.now();
    const f = Math.exp((e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY) * 0.0015);
    zoomAt(f, e.offsetX, e.offsetY);
    draw();
  }, { passive: false });
  }

  // ---------------------------------------------------------------- the display takes the view away, and gives it back
  let lifeHandler = null, solidLost = false;
  /** a context that begins anew: nothing is known of what it can do, but that less at a time is better */
  function anew() {
    care = Math.min(4, care * 2);
    pacer = newPacer();
    quality = newQuality();
    works.clear();
    work = '';
    wholeMs = UNKNOWN_MS;
    knownKey = '';
    met = false;
    canvas.style.visibility = '';
  }
  const life = createLife({
    now: () => performance.now(), later: (fn, ms) => setTimeout(fn, ms), stop: (t) => clearTimeout(t),
    forget() { pacer.end(); letGo(); canvas.style.visibility = 'hidden'; },
    again() { const ok = begin(); if (ok) anew(); return ok; },
    other(older = false) {
      // (asked beside the page: what is drawn stays until there is a better one)
      const old = gl, c = blankCanvas(), got = contextOf(c, older);
      if (!got || got.isContextLost()) return false;
      newCanvas(c);
      listen();
      gl = got;
      try { const q = old && old.getExtension('WEBGL_lose_context'); if (q) q.loseContext(); } catch { /* it is gone already */ }
      const ok = begin();
      if (ok) { ctx2d = null; anew(); } else if (life.state === 'plain') plainCanvas();
      return ok;
    },
    lines: plainCanvas,
    blocked: () => notNow(refusal),
    hidden: () => !!doc.hidden,
    tell,
  });
  function plainCanvas() { newCanvas(); listen(); gl = null; ctx2d = canvas.getContext('2d'); scene2d = null; scene2dKey = ''; }
  const seen = () => { if (!doc.hidden) life.seen(); };
  if (doc.addEventListener) doc.addEventListener('visibilitychange', seen);
  /** the context is lost, whether the page has heard of it yet or not */
  const away = () => life.state === 'away' || (!!gl && gl.isContextLost());
  function tell(state, why) {
    // (whoever gave the painter makes a new one; a page that does not: only lines, and it says so)
    if (state === 'away' && !lifeHandler && solidPainter) { solidPainter = also = null; solidLost = true; }
    if (state === 'away') sayNote('The 3D view comes back in a moment');
    else if (state === 'plain' && why === 'asking') sayNote('Only lines are drawn so far. The browser gives no 3D view yet: it is asked again by itself', 'Try now', () => life.tryAgain());
    else if (state === 'plain' && why === 'none') sayNote('');
    else if (state === 'plain') sayNote(why === 'often' ? 'The display stopped the 3D view twice in a minute. Only lines are drawn for now' : 'The display does not give the 3D view back. Only lines are drawn for now', 'Try again', () => life.tryAgain());
    else if (solidLost) sayNote('The display stopped the solid view. Load the page again to have it back');
    else sayNote('');
    try { if (lifeHandler) lifeHandler(state, why); } catch (e) { console.warn('the 3D view came back without all that was in it:', e); }
    draw();
  }
  function sayNote(text, button = '', act = null) {
    note.hidden = !text;
    // over lines it lies at the bottom, on a ground of its own: at the top a page has its buttons and what it says of the view
    const over = !!button || solidLost;
    note.classList.toggle('over', over);
    Object.assign(note.style, { display: text ? 'flex' : 'none' }, over ? { top: 'auto', bottom: `${(options.bottomInset || 0) + 12}px`, padding: '8px 14px', background: 'rgba(24,28,34,.95)', border: '1px solid #3a434e' } : { top: '42%', bottom: 'auto', padding: '0', background: 'none', border: '0' });
    note.replaceChildren();
    if (!text) return;
    const says = doc.createElement('span');
    says.setAttribute('role', 'status');
    says.textContent = text;
    note.appendChild(says);
    if (!button) return;
    const b = doc.createElement('button');
    b.type = 'button';
    b.textContent = button;
    b.style.cssText = 'font:inherit;padding:4px 12px;background:#2b323b;color:inherit;border:1px solid #3a434e;border-radius:4px;cursor:pointer';
    b.addEventListener('click', act);
    note.appendChild(b);
  }
  listen();

  // nearest segment to a pixel (within 8 px)
  function segmentAt(px, py) { const q = nearestTo(px, py); return q && segs[q.k]; }
  /** the same with where on it that is: {k: which move, t: 0 to 1 along it}, of the first ones only (until: how many). feeds: no rapid moves */
  function nearestTo(px, py, until = segs.length, feeds = false) {
    if (!segs.length) return null;
    const { w, h, dpr } = size();
    const M = matrix();
    const x = px * dpr;
    const y = py * dpr;
    let best = 8 * dpr;
    let bestK = -1, bestT = 0;
    let k = 0;
    for (let v = 0, end = until < segs.length ? segFirst[until] : verts.length / STRIDE; v < end; v += 2) {
      while (k + 1 < segs.length && segFirst[k + 1] <= v) k++;
      if (feeds && verts[v * STRIDE + 7] > 0.5) continue;
      const a = v * STRIDE;
      const b = a + STRIDE;
      const p = project(M, verts[a], verts[a + 1], verts[a + 2], w, h);
      const q = project(M, verts[b], verts[b + 1], verts[b + 2], w, h);
      const ex = q[0] - p[0];
      const ey = q[1] - p[1];
      const L2 = ex * ex + ey * ey;
      const t = L2 > 0 ? Math.max(0, Math.min(1, ((x - p[0]) * ex + (y - p[1]) * ey) / L2)) : 0;
      const d = Math.hypot(p[0] + ex * t - x, p[1] + ey * t - y);
      if (d < best) {
        best = d;
        bestK = k;
        if (feeds) { const s = segs[k], at = [0, 1, 2].map((i) => verts[a + i] + (verts[b + i] - verts[a + i]) * t + origin[i]), way = s.end.map((e, i) => e - s.start[i]), l = way.reduce((n, e) => n + e * e, 0); bestT = l ? Math.max(0, Math.min(1, way.reduce((n, e, i) => n + e * (at[i] - s.start[i]), 0) / l)) : 0; }
      }
    }
    return bestK >= 0 ? { k: bestK, t: bestT } : null;
  }
  /** the line of sight through a pixel, in the program's coordinates: {o, dir} */
  function rayAt(px, py) {
    const ray = pixelRay(cam, basis(), px, py, canvas.clientWidth, canvas.clientHeight, radius * 8);
    return { o: ray.o.map((v, i) => v + origin[i]), dir: ray.dir };
  }
  function pick(px, py) {
    const s = segmentAt(px, py);
    if (s && pickHandler) pickHandler(s);
  }

  // ---------------------------------------------------------------- playback loop
  let last = 0;
  function tick(now) {
    if (!playing) return;
    const dt = last ? (now - last) / 1000 : 0;
    last = now;
    const end = useTime ? totalTime : segs.length;
    // index mode (no times): about 20 moves a second at speed 1
    time = Math.min(end, time + dt * speed * (useTime ? 1 : 20));
    if (time >= end) playing = false;
    render();
    if (timeHandler) timeHandler(time);
    if (playing) doc.defaultView.requestAnimationFrame(tick);
  }

  // ---------------------------------------------------------------- controls
  let ui = null;
  if (opts.controls) ui = makeControls();

  function makeControls() {
    const bar = doc.createElement('div');
    bar.className = 'ncv-bar';
    bar.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px;align-items:center;padding:4px;background:rgba(255,255,255,.04);'
      + 'border-top:1px solid rgba(255,255,255,.08)';
    const btn = (label, title, fn) => {
      const b = doc.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.title = title;
      b.style.cssText = 'font:inherit;padding:2px 8px;background:#2b323b;color:inherit;border:1px solid #3a434e;border-radius:3px;cursor:pointer';
      b.addEventListener('click', fn);
      bar.appendChild(b);
      return b;
    };
    for (const v of ['top', 'front', 'side', 'iso']) btn(v[0].toUpperCase() + v.slice(1), `${v} view`, () => setView(v));
    btn('Fit', 'fit the toolpath in the view', () => fit());
    const sel = doc.createElement('select');
    sel.title = 'colour feeds by tool or by source line';
    sel.style.cssText = 'font:inherit;background:#2b323b;color:inherit;border:1px solid #3a434e;border-radius:3px';
    for (const [v, t] of [['tool', 'Colour: tool'], ['line', 'Colour: line']]) {
      const o = doc.createElement('option');
      o.value = v;
      o.textContent = t;
      sel.appendChild(o);
    }
    sel.value = opts.colorBy;
    sel.addEventListener('change', () => api.setColorBy(sel.value));
    bar.appendChild(sel);
    const play = btn('Play', 'play / pause', () => (playing ? api.pause() : api.play()));
    play.style.minWidth = '52px';
    const slider = doc.createElement('input');
    slider.type = 'range';
    slider.min = '0';
    slider.max = '1000';
    slider.step = '1';
    slider.value = '1000';
    slider.title = 'playback position';
    slider.style.cssText = 'flex:1 1 140px;min-width:100px';
    slider.addEventListener('input', () => {
      const end = useTime ? totalTime : segs.length;
      api.pause();
      time = (Number(slider.value) / 1000) * end;
      render();
      if (timeHandler) timeHandler(time);
    });
    bar.appendChild(slider);
    const spd = doc.createElement('select');
    spd.title = 'playback speed';
    spd.style.cssText = sel.style.cssText;
    for (const s of [1, 2, 5, 10, 50, 200]) {
      const o = doc.createElement('option');
      o.value = String(s);
      o.textContent = `${s}x`;
      spd.appendChild(o);
    }
    spd.value = '10';
    speed = 10;
    spd.addEventListener('change', () => { speed = Number(spd.value); });
    bar.appendChild(spd);
    const label = doc.createElement('span');
    label.style.cssText = 'min-width:120px;text-align:right;font-variant-numeric:tabular-nums';
    bar.appendChild(label);
    root.appendChild(bar);
    return {
      sync() {
        const end = useTime ? totalTime : segs.length;
        slider.value = String(end > 0 ? Math.round((time / end) * 1000) : 1000);
        play.textContent = playing ? 'Pause' : 'Play';
        label.textContent = useTime ? `${fmtTime(time)} / ${fmtTime(totalTime)}` : `${Math.floor(time)} / ${segs.length}`;
      },
      setColor(v) { sel.value = v; },
    };
  }

  // ---------------------------------------------------------------- resize
  let ro = null;
  if (typeof ResizeObserver !== 'undefined') {
    ro = new ResizeObserver(() => {
      if (fitted === camKey()) fit();
      else draw();
    });
    ro.observe(stage);
  }

  function computeHighlight() {
    hlRanges = [];
    if (!highlight) return;
    const look = (s, k) => {
      if (segCount[k] && !(dyed && s.type === 'rapid')) {          // (thick lines in the air would hide what it cuts)
        const last = hlRanges[hlRanges.length - 1];
        if (last && last[0] + last[1] === segFirst[k]) last[1] += segCount[k];
        else hlRanges.push([segFirst[k], segCount[k]]);
      }
    };
    if (highlight.set) { for (const k of [...highlight.set].sort((a, b) => a - b)) if (segs[k]) look(segs[k], k); } else segs.forEach((s, k) => { if (s.line === highlight.line && (highlight.file == null || s.file === highlight.file)) look(s, k); });
  }

  // ---------------------------------------------------------------- API
  const api = {
    /** Fit, pressed: back to the fitted view, and pressed again from what matters to all of it and back */
    /** how many pictures were drawn so far, and up to which one the card is done with them */
    get painted() { return painted; },
    get finished() { return finished; },
    /** the picture is as sharp as it gets */
    get sharp() { if (!paced() || !solidPainter.layered || (!shown && !raf)) return true; const { w, h } = size(); return !!sharp && sharp.done && sharp.key === stockKey(matrix(), w, h); },
    /** something comes in softly over the picture: it is made no sharper meanwhile */
    set patient(on) { patient = !!on; },
    /** asked at each picture of the browser: has the card not yet done what it had when this was asked last? Then what was drawn since is not seen */
    behind() {
      if (!gl || typeof gl.fenceSync !== 'function' || away()) return false;
      if (beat && beat.gl === gl) { if (gl.getSyncParameter(beat.done, gl.SYNC_STATUS) !== gl.SIGNALED) return true; gl.deleteSync(beat.done); }
      const done = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      beat = done && { gl, done };
      return false;
    },
    get late() { return late; },
    /** For a while: {boxes, out: 0 to 1: how far the view makes room for them, too, nearer: a share of what is seen, or close: the box that is seen then, near: 0 to 1: how much of that}, or null: as it was. A view that somebody has moved makes room as
     *  well, and comes back to what they made of it; it comes no nearer than they have it */
    ease(q) {
      if (JSON.stringify(q) === JSON.stringify(eased)) return;
      const free = fitted === camKey(), moves = !!room || !!(q && q.out > 0);
      eased = q;
      if (!result) return;
      if (free) fit(); else if (moves) { noRoom(); makeRoom(); draw(); }
    },
    /** no more than this box for one picture, from where one looks now; -> what puts the view back */
    frame(only) { const was = { target: [...cam.target], scale: cam.scale }, key = fitted; fit(only); return () => { Object.assign(cam, was); fitted = key; }; },
    fitNext() { if (fitted === camKey() && result && result.all) whole = !whole; fit(); },
    /** Show a simulate() result. Keeps the camera unless opts.fit !== false asks to fit. res.fit: [{min, max}], what is to be
     *  seen when it is fitted, instead of res.bounds */
    setResult(res, o = {}) {
      result = res;
      dyed = o.paint || null;          // (setPaint()'s, for these moves)
      segs = (res && res.segments) || [];
      const b = res && res.bounds;
      const oldOrigin = origin;
      if (b) {
        origin = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2];
        radius = Math.max(Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]) / 2, 1e-3);
      } else {
        origin = [0, 0, 0];
        radius = 1;
      }
      totalTime = res && res.time ? res.time.total : 0;
      useTime = totalTime > 0 && segs.every((s) => typeof s.t0 === 'number');
      time = useTime ? totalTime : segs.length;
      playing = false;
      if (highlight && highlight.set) highlight = null;   // indices belong to the old result
      build();
      buildHelpers();
      computeHighlight();
      if (o.fit !== false) { whole = false; fit(); }
      else {
        // keep the camera where it was in world coordinates
        const was = fitted === camKey();
        cam.target = cam.target.map((v, i) => v + oldOrigin[i] - origin[i]);
        if (was) fitted = camKey();
        draw();
      }
    },
    setColorBy(mode) {
      opts.colorBy = mode === 'line' ? 'line' : 'tool';
      if (ui) ui.setColor(opts.colorBy);
      build();
      draw();
    },
    /** The moves in other colours: {first: of each move the first of its pieces, till: how far along it each goes (0 to 1), kind: which of colours ([r, g, b], 0 to 1; the first one also for rapid moves), strong: the
     *  kind that is drawn thick, from: the number of the first move that is shown}, or null: each in its tool's */
    setPaint(p) {
      if (!p && !dyed) return;
      dyed = p;
      build();
      computeHighlight();
      draw();
    },
    /** More ways of the cutter over a solid, that lie on the graphics card already (whole_path.js): [{buffer, origin: what they count from, places: [{rows, shift: a point p of them is at rows * p + shift here,
     *  ranges, strong, marked: [[first corner, how many]]: which of them, those that are drawn thick, and the marked ones}]}] */
    setOthers(list) { others = list || []; draw(); },
    /** the color of a move: [r, g, b], 0 to 1 */
    colourOf: segColor,
    setView,
    /** One place in the middle of the view, from this side: az, el in degrees, half: how much is seen to either side of it, inches */
    lookAt(p, { az = VIEWS.iso[0], el = VIEWS.iso[1], half = 1 } = {}) {
      Object.assign(cam, { az, el, roll: 0, scale: Math.max(1e-3, half), target: p.map((v, i) => v - origin[i]) });
      makeRoom();
      draw();
    },
    /** The scene is drawn from another zero: the camera goes along by v, so that what stands still in the room stays where it is. */
    carry(v) { const was = fitted === camKey(); cam.target = cam.target.map((t, i) => t + v[i]); if (was) fitted = camKey(); draw(); },
    /** Draw the workpiece: wp = {min: [x,y,z], max: [x,y,z], edges?: [[x0,y0,z0,x1,y1,z1], ...],
     *  estimated?: bool, clear?: 'around' | 'bare'} (dimmer when estimated; clear: seen through, with the part in it. 'bare': the part fills
     *  it, and where that is drawn as a body the block has only its edges); null clears. */
    setWorkpiece(wp) {
      workpiece = wp && wp.min && wp.max ? wp : null;
      buildHelpers();
      draw();
    },
    /** Draw the cutter at true size: {diameter, length, shape?, tipAngle?, tipDia?, cornerRadius?, headHeight?, neckDia?}; null shows the cross. */
    /** fn(tool) -> its place in PALETTE, for the moves that are given from now on; else its number says it */
    setToolSlots(fn) { toolSlot = fn; },
    setTool(t) {
      if (t && t.diameter > 0) {
        const d = Number(t.diameter);
        const rawShape = String(t.shape || t.tool_shape || t.toolShape || 'flat').toLowerCase().trim();
        const shape = rawShape === 't-slot' || rawShape === 't_slot' ? 'tslot'
          : rawShape === 'ball_nose' || rawShape === 'ballnose' ? 'ball'
            : rawShape === 'bull_nose' || rawShape === 'bullnose' ? 'bull'
              : rawShape || 'flat';
        toolShape = {
          diameter: d,
          flutes: Number.isInteger(t.flutes) && t.flutes >= 1 && t.flutes <= 12 ? t.flutes : 0,
          helixDeg: Number(t.helixDeg) || 0,
          length: Number(t.length) || d * 3,
          shape,
          tipAngle: Number(t.tipAngle ?? t.tip_angle) || 0,
          tipDia: Number(t.tipDia ?? t.tip_dia ?? t.tipDiameter ?? t.tip_diameter) || 0,
          cornerRadius: Number(t.cornerRadius ?? t.corner_radius) || 0,
          headHeight: Number(t.headHeight ?? t.head_height) || 0,
          neckDia: Number(t.neckDia ?? t.neck_dia ?? t.neckDiameter ?? t.neck_diameter) || 0,
        };
      } else {
        toolShape = null;
      }
      draw();
    },
    /** Upload or replace tiled solid mesh buffers ({ key, verts } with SOLID_STRIDE=9 floats/vertex). */
    updateSolidTiles(tiles, o = {}) {
      const uOpts = o || {};
      if (uOpts.clear) {
        if (gl) for (const entry of solidTiles.values()) gl.deleteBuffer(entry.vbo);
        solidTiles.clear();
        solidCoarseVerts = null;
      }
      for (const item of tiles || []) {
        if (!item) continue;
        const { key, verts: tileVerts } = item;
        if (!tileVerts || tileVerts.length < SOLID_STRIDE) {
          if (gl) {
            const prev = solidTiles.get(key);
            if (prev) gl.deleteBuffer(prev.vbo);
          }
          solidTiles.delete(key);
        } else if (gl) {
          const data = tileVerts instanceof Float32Array ? tileVerts : new Float32Array(tileVerts);
          const prev = solidTiles.get(key);
          const tileVbo = prev ? prev.vbo : gl.createBuffer();
          gl.bindBuffer(gl.ARRAY_BUFFER, tileVbo);
          gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
          solidTiles.set(key, { vbo: tileVbo, count: Math.floor(data.length / SOLID_STRIDE), data });
        }
      }
      if ('coarseVerts' in uOpts) {
        const cv = uOpts.coarseVerts;
        solidCoarseVerts = cv && cv.length ? (cv instanceof Float32Array ? cv : new Float32Array(cv)) : null;
      }
      solidActive = (gl ? solidTiles.size > 0 : false) || !!(solidCoarseVerts && solidCoarseVerts.length);
      solidRev += 1;
      draw();
    },
    /** Remove all tiled solid meshes and restore standard workpiece box rendering. */
    clearSolid() {
      if (gl) for (const entry of solidTiles.values()) gl.deleteBuffer(entry.vbo);
      solidTiles.clear();
      solidCoarseVerts = null;
      solidActive = false;
      solidRev += 1;
      draw();
    },
    /** Draw the solid with painter ({ active, draw({M, origin, w, h, keyDir, fillDir, viewDir}) }) instead of tiles; null: tiles. */
    setSolidPainter(painter) {
      solidPainter = painter || null;
      solidRev += 1;
    },
    /** Draw more solid things than the painter's: fn({M, origin, w, h, keyDir, fillDir, viewDir}) at every frame; null: none. */
    setAlso(fn) { also = fn || null; draw(); },
    /** The ray through a place of the canvas (CSS pixels), in the scene's own coordinates: {o, dir}. */
    rayAt(px, py) { const r = pixelRay(cam, basis(), px, py, canvas.clientWidth, canvas.clientHeight, radius * 8); return { o: r.o.map((v, i) => v + origin[i]), dir: r.dir }; },
    /** Where a place of the scene is on the canvas, in CSS pixels: [x, y]. The other way round than rayAt(). */
    placeOf(p) { const q = project(matrix(), p[0] - origin[0], p[1] - origin[1], p[2] - origin[2], canvas.clientWidth, canvas.clientHeight); return [q[0], q[1]]; },
    /** the display has taken the view away: nothing can be drawn or read back until it is given back */
    get away() { return away(); },
    /** 'here', 'away', or 'plain': only lines are drawn, as it was not given back */
    get life() { return life.state; },
    /** only lines are drawn, but not because this display has nothing better */
    get linesForNow() { return life.state === 'plain' && life.why !== 'none'; },
    /** fn(state, why) is told when that changes. 'here': gl is empty or another one, and every painter has to be made anew */
    set onLife(fn) { lifeHandler = fn; },
    /** The WebGL context (null with the 2D fallback). */
    get gl() { return gl; },
    /** Configure solid rendering options ({ showPath, showHighlight, faint, showTool, fade: how much of all lines is gone, 0 to 1, linesStay: only of the cutter, pathFade: of the ways of the cutter
     *  alone, through: how much of what the metal hides of them is seen, 1: as ever, rapids: how much of the rapid ones is there }). */
    setSolidOptions(o = {}) {
      if (o && 'showPath' in o) solidShowPath = !!o.showPath;
      if (o && 'showHighlight' in o) solidShowHighlight = !!o.showHighlight;
      if (o && 'faint' in o) solidFaint = !!o.faint;
      if (o && 'showTool' in o) showMarker = !!o.showTool;
      if (o && 'fade' in o) solidFade = Number(o.fade) || 0;
      if (o && 'pathFade' in o) pathFade = Number(o.pathFade) || 0;
      if (o && 'through' in o) pathThrough = Number(o.through) || 0;
      if (o && 'rapids' in o) rapidsLeft = Number(o.rapids) || 0;
      if (o && 'linesStay' in o) linesStay = !!o.linesStay;
      solidRev += 1;
      draw();
    },
    /** Mark a live tool position (e.g. the machine's) instead of the playback position; null clears. */
    setToolPosition(pos) {
      const next = pos && pos.length >= 3 ? [Number(pos[0]), Number(pos[1]), Number(pos[2])] : null;
      if (String(next) === String(liveToolPos)) return;            // told with every refresh: it stands still most of the time
      liveToolPos = next;
      draw();
    },
    fit,
    /** Highlight the moves made by a source line; null clears. file: null matches any file. */
    highlightLine(line, file = null) {
      highlight = line == null ? null : { line, file };
      computeHighlight();
      draw();
      return hlRanges.length > 0;
    },
    /** Highlight segments by index (an array or Set of segment.index); null or empty clears. */
    highlightSegments(indices) {
      const set = indices instanceof Set ? indices : new Set(indices || []);
      highlight = set.size ? { set } : null;
      computeHighlight();
      draw();
      return hlRanges.length > 0;
    },
    /** Segments made by a source line. */
    segmentsForLine(line, file = null) {
      return segs.filter((s) => s.line === line && (file == null || s.file === file));
    },
    setTime(t) {
      const end = useTime ? totalTime : segs.length;
      time = Math.max(0, Math.min(end, t));
      draw();
    },
    getTime() { return time; },
    get duration() { return useTime ? totalTime : segs.length; },
    play() {
      const end = useTime ? totalTime : segs.length;
      if (!segs.length) return;
      if (time >= end) time = 0;
      playing = true;
      last = 0;
      doc.defaultView.requestAnimationFrame(tick);
      if (ui) ui.sync();
    },
    pause() {
      playing = false;
      if (ui) ui.sync();
    },
    get playing() { return playing; },
    setSpeed(s) { speed = Number(s) || 1; },
    setProjection(p) { cam.persp = p === 'perspective'; draw(); },
    /** The segment drawn nearest to a point in CSS pixels of the canvas, or null. */
    segmentAt,
    nearestTo,
    /** fn({o, dir}) gets a click on the view instead of onPick, as a line of sight; null: onPick again */
    set onRay(fn) { clickHandler = fn; },
    set onPick(fn) { pickHandler = fn; },
    get onPick() { return pickHandler; },
    set onTimeChange(fn) { timeHandler = fn; },
    get onTimeChange() { return timeHandler; },
    get renderer() { return gl ? 'webgl' : '2d'; },
    get canvas() { return canvas; },
    /** somebody drags what the view follows (the time line): until that is over each picture is one of many */
    hold(on) { held = !!on; if (!on) draw(); },
    /** for how many ms nothing was moved or drawn anew; 0: something is. (That the card still sharpens the picture at rest, which takes it seconds with a long program, does not count) */
    get calmFor() { return raf || drag || pinch || held ? 0 : performance.now() - Math.max(askedAt, doneAt, wheelAt); },
    /** Schedule one draw alongside any pending camera or tool updates. */
    requestRedraw: draw,
    /** Draw now. full: with every pixel the display has, whatever that takes (for a picture) */
    redraw(full = false) { render(full ? 'full' : ''); },
    /** share of the display's pixels (along each side) the stock was last drawn with */
    get sharpness() { return shown ? shown.w / canvas.width : scale; },
    /** what the painter only has for a view at rest is in the view now, over all of it */
    get fineShown() { return !!(shown && shown === sharp && sharp.fine); },
    /** the last picture was drawn whole and in full sharpness, for a film */
    get filmed() { return whole1; },
    /** from where it is seen now, as lookAt() takes it: {p, az, el, half}. (The room that is made for a while is no part of it) */
    get looking() { const { r, u } = basis(), q = room || { by: 1, right: 0, up: 0 }; return { p: cam.target.map((v, i) => v + origin[i] - r[i] * q.right - u[i] * q.up), az: cam.az, el: cam.el, half: cam.scale / q.by }; },
    /** how much of the scene one CSS pixel shows, inches */
    get perPixel() { return worldPerPixel(); },
    destroy() {
      playing = false;
      life.end();
      if (doc.removeEventListener) doc.removeEventListener('visibilitychange', seen);
      if (raf && doc.defaultView && doc.defaultView.cancelAnimationFrame) {
        doc.defaultView.cancelAnimationFrame(raf);
        raf = 0;
      }
      clearTimeout(sharpen);
      if (ro) ro.disconnect();
      if (gl) {
        for (const entry of solidTiles.values()) gl.deleteBuffer(entry.vbo);
        solidTiles.clear();
        if (progSolid) { gl.deleteProgram(progSolid); progSolid = null; }
        for (const l of [quick, sharp]) if (l) { gl.deleteFramebuffer(l.fb); gl.deleteTexture(l.tex); gl.deleteTexture(l.depth); }
      }
      solidCoarseVerts = null;
      solidActive = false;
      root.remove();
    },
  };
  buildHelpers();
  fit();
  if (broken || refused) life.begunWithout(broken);
  return api;
}
