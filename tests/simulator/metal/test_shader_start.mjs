// The page does not stand still for a graphics driver (simulator/metal/stock_hd.js). Direct3D takes 20 s to build the ray tracer's shader the first time a browser
// sees it, and a page that asks for the result meanwhile is frozen that long, with "No program" and an empty view. A pretend graphics card notes here
// which shaders are asked about before they are done: only short ones may be, and the ray tracer's never.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStockHd, tracer } from '../../../simulator/metal/stock_hd.js';

const SHORT = 12000;           // letters of a shader that may be waited for at the start (each took under 50 ms)

/** a WebGL2 that builds nothing: asked: shaders whose result was asked for before they were done; drew: with which shader. parallel: it can say whether it is done */
function card({ parallel = true } = {}) {
  const c = { asked: [], drew: [], done: false, built: true }, now = {};
  const long = (p) => p.src.join('').length > SHORT;
  const answers = {
    createShader: () => ({ src: [] }), createProgram: () => ({ src: [] }), shaderSource: (s, text) => { s.src = [text]; }, attachShader: (p, s) => { p.src.push(...s.src); },
    getShaderParameter: (s) => { if (!c.done) c.asked.push(s); return true; },
    getProgramParameter: (p, what) => { if (what === 'DONE') return c.done || !long(p); if (!c.done) c.asked.push(p); return c.built || !long(p); },
    getExtension: (n) => (n === 'KHR_parallel_shader_compile' && parallel ? { COMPLETION_STATUS_KHR: 'DONE' } : null),
    getParameter: () => 4096, getAttribLocation: () => 0, isContextLost: () => false, getProgramInfoLog: () => 'cannot', checkFramebufferStatus: () => 'FRAMEBUFFER_COMPLETE',
    useProgram: (p) => { now.p = p; }, drawArrays: () => c.drew.push(now.p), drawElements: () => c.drew.push(now.p), drawArraysInstanced() {},
  };
  c.gl = new Proxy({}, { get: (_, k) => answers[k] || (/^[A-Z][A-Z_0-9]+$/.test(String(k)) ? String(k) : () => ({})) });
  return c;
}
globalThis.WebGL2RenderingContext = class { static [Symbol.hasInstance]() { return true; } };
const PROGRAM = { key: 'a', bounds: { min: [0, 0, -1], max: [2, 2, 0] }, toolTable: { 1: 0.5 }, segments: [{ type: 'feed', tool: 1, start: [0, 1, -0.2], end: [2, 1, -0.2] }] };
const FRAME = { M: new Float32Array(16).fill(1), origin: [0, 0, 0], w: 100, h: 100, keyDir: [0, 0, 1], fillDir: [0, 0, 1], viewDir: [0, 0, 1] };
const isTracer = (p) => p.src.some((t) => t.includes('traceStock')), wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

test('the page does not wait for the shader of the ray tracer, and the cuts are in the view meanwhile', async () => {
  const c = card(); let told = 0;
  const hd = createStockHd(c.gl, { maxRes: 64, showRes: 16, ready: () => { told += 1; } });
  hd.setActive(true); hd.set(PROGRAM); hd.target(1, 0); hd.draw(FRAME);
  await wait(80);
  assert.deepEqual(c.asked.filter((p) => p.src.join('').length > SHORT).length, 0, 'a long shader is waited for: link it with compile(), beside the page');
  assert.deepEqual([hd.traced, hd.layered, told, c.drew.length > 0, c.drew.some(isTracer)], [false, false, 0, true, false]);
  // and once it is built the view is drawn with it
  const before = hd.version;
  c.done = true; await wait(80);
  assert.deepEqual([hd.traced, hd.layered, told], [true, true, 1]);
  assert.notEqual(hd.version, before);
  hd.draw(FRAME);
  assert.ok(isTracer(c.drew.at(-1)));
});

test('a card that cannot say when it is done is asked after the page stands; one that cannot build it stays with the height map', async () => {
  const c = card({ parallel: false }), hd = createStockHd(c.gl, { maxRes: 64, showRes: 16 });
  await wait(50);
  assert.equal(c.asked.some(isTracer), false);
  await wait(600);
  assert.equal(hd.traced, true);
  const warn = console.warn, no = card(), said = [];
  console.warn = (...a) => said.push(a.join(' '));
  try {
    no.built = false; no.done = true;
    const it = createStockHd(no.gl, { maxRes: 64, showRes: 16 });
    await wait(80);
    it.setActive(true); it.set(PROGRAM); it.target(1, 0); it.draw(FRAME);
    assert.deepEqual([it.traced, no.drew.some(isTracer), no.drew.length > 0, said.length], [false, false, true, 1]);
  } finally { console.warn = warn; }
});

test('what is cut under the metal has a shader of its own: built for a program with such a cutter only, and until then the view says that it is missing', async () => {
  const c = card(), kinds = [], hd = createStockHd(c.gl, { maxRes: 64, showRes: 16, ready: () => kinds.push('ready') }), HEADED = { ...PROGRAM, key: 'b', toolProfiles: { 1: { shape: 'tslot', diameter: 0.5, head_height: 0.2, neck_dia: 0.2 } } };
  const last = () => c.drew.at(-1).src.join('').includes('#define HEADS');
  c.done = true;
  hd.setActive(true); hd.set(PROGRAM); hd.target(1, 0);
  await wait(80);
  assert.deepEqual([hd.ledges, kinds.length], ['', 1]);
  c.done = false; hd.set(HEADED); hd.target(1, 0); c.done = true; hd.draw(FRAME); c.done = false;
  assert.deepEqual([hd.ledges, hd.traced, last()], ['coming', true, false]);
  assert.equal(c.asked.some((p) => p.src.join('').includes('#define HEADS')), false);
  c.done = true; await wait(80);
  hd.draw(FRAME);
  assert.deepEqual([hd.ledges, kinds.length, last()], ['', 2, true]);
  // COMPARE looks from above: with the plain one, as the floor under a ledge is not too deep
  hd.setCompare({ tex: {}, out: {}, z: [0, 1], tol: 0.005 }); hd.draw(FRAME);
  assert.deepEqual([hd.ledges, last()], ['', false]);
  hd.setCompare(null); hd.set(PROGRAM); hd.draw(FRAME);
  assert.equal(last(), false);
  // the marks of the teeth: the one with the heads is another one again
  hd.set(HEADED);
  assert.equal(hd.flutesReady, false);
  await hd.prepareFlutes();
  assert.equal(hd.flutesReady, true);
  hd.set(PROGRAM);
  assert.equal(hd.flutesReady, false);
});

test('the shader that the open program needs is built first and alone, and another only when it is needed', async () => {
  const HEADED = { ...PROGRAM, key: 'b', toolProfiles: { 1: { shape: 'tslot', diameter: 0.5, head_height: 0.2, neck_dia: 0.2 } } }, BEFORE = { ...PROGRAM, rows: [[1, 0, 0], [0, -1, 0], [0, 0, -1]], shift: [0, 2, -1] };
  const all = [], begin = () => {
    const c = card(), links = [], has = (p, w) => p.src.join('').includes(`#define ${w}\n`);
    const gl = new Proxy(c.gl, { get: (t, k) => (k === 'linkProgram' ? (p) => { if (isTracer(p)) links.push(['HEADS', 'BEFORE'].filter((w) => has(p, w)).join(' ') || 'plain'); } : t[k]) });
    const q = { c, links, hd: createStockHd(gl, { maxRes: 64, showRes: 16, wait: 120 }), async set(src) { q.hd.set(src); await wait(40); return [...links]; }, async built() { c.done = true; await wait(80); c.done = false; return [q.hd.traced, q.hd.ledges]; } };
    q.hd.setActive(true); all.push(q);
    return q;
  };
  const a = begin();
  assert.deepEqual(a.links, [], 'the program says which');
  assert.deepEqual(await a.set(HEADED), ['HEADS']);
  assert.deepEqual([a.hd.traced, a.hd.ledges], [false, 'coming']);
  assert.deepEqual(await a.set(HEADED), ['HEADS'], 'once');
  assert.deepEqual([await a.built(), a.links], [[true, ''], ['HEADS']]);
  a.hd.setCompare({ tex: {}, out: {}, z: [0, 1], tol: 0.005 });
  assert.deepEqual(a.links, ['HEADS', 'plain']);
  const b = begin();
  assert.deepEqual(await b.set(PROGRAM), ['plain']);
  assert.deepEqual(await b.built(), [true, '']);
  // what other sides cut before has one of its own; until it is there the picture is not drawn as if they had cut nothing
  assert.deepEqual(await b.set({ ...PROGRAM, key: 'c', before: BEFORE }), ['plain', 'BEFORE']);
  assert.deepEqual([b.hd.traced, await b.built()], [false, [true, '']]);
  assert.deepEqual(await b.set(HEADED), ['plain', 'BEFORE', 'HEADS']);
  // that one draws the programs without sides before as well
  const two = begin();
  two.hd.set(PROGRAM);
  assert.deepEqual(await two.set({ ...HEADED, before: BEFORE }), ['HEADS BEFORE'], 'a program with turns comes in two steps: only the last one counts');
  await two.built();
  assert.deepEqual(await two.set(HEADED), ['HEADS BEFORE']);
  assert.equal(two.hd.traced, true);
  // a holding without such a cutter, of the same program: the one that is there draws it, too. It went back to the coarse picture for as long as another one took
  assert.deepEqual(await two.set({ ...PROGRAM, turns: true }), ['HEADS BEFORE']);
  assert.deepEqual([two.hd.traced, two.hd.ledges], [true, '']);
  two.hd.setCompare({ tex: {}, out: {}, z: [0, 1], tol: 0.005 });
  assert.equal(two.hd.traced, true, 'without such a cutter there is no ledge that COMPARE could take for a cut');
  assert.deepEqual(two.links, ['HEADS BEFORE', 'BEFORE'], 'but its colours are in the other one: that is built at once, not some time later');
  await two.set({ ...HEADED, before: BEFORE });
  assert.deepEqual([two.links, two.hd.traced], [['HEADS BEFORE', 'BEFORE'], false], 'with one there is: COMPARE needs its own');
  // and where that one is still being built it is waited for, and no second one is begun beside it
  const quick = begin();
  await quick.set({ ...HEADED, turns: true });
  assert.deepEqual(await quick.set({ ...PROGRAM, turns: true }), ['HEADS BEFORE']);
  assert.deepEqual(await quick.built(), [true, '']);
  const turns = begin();
  assert.deepEqual(await turns.set({ ...PROGRAM, turns: true }), ['BEFORE'], 'its holdings are on their way');
  assert.deepEqual(await turns.set({ ...PROGRAM, before: BEFORE }), ['BEFORE']);
  const none = begin();
  await wait(160);
  assert.deepEqual(none.links, ['plain'], 'no program is open: it is there when one comes');
  // where it can't be built the plain one is better than none
  const no = begin(), warn = console.warn;
  console.warn = () => {};
  try { no.c.built = false; no.c.done = true; await no.set(HEADED); await wait(80); } finally { console.warn = warn; }
  assert.deepEqual(no.links, ['HEADS', 'plain']);
  for (const q of all) q.c.done = true;           // (else they are waited for)
});

test('the search for the deepest cut stands once in each kind of the shader: twice, for this side and for those before, took a driver 48 s in place of 27', () => {
  for (const kind of [[], ['HEADS'], ['BEFORE'], ['HEADS', 'BEFORE'], ['FLUTE_MODE', 'BEFORE'], ['WHOLE_PIECE', 'BEFORE']]) {
    const { fs } = tracer(...kind), n = (t) => fs.split(t).length - 1;
    assert.equal(n('= heightAt(m, p.xy,'), 1, kind.join(' '));
    assert.equal(n('int covering('), 1);
    assert.equal(n('covering(k, q, axis)'), 1);
    assert.equal(n('covering(-1, p, axis)'), 1);          // (that, or the one above)
  }
});
