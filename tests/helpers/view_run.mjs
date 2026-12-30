// view_run.mjs - the 3D view of the new page (simulator/next_stage.js with all that draws in it, nothing replaced) run in node on a pretend graphics card (pretend_gl.mjs)
// and a page made of nothing (fake_page.mjs).
//   const v = await viewRun();  v.stage, v.cards (one for each canvas that asked for one), v.frames(n), v.open(program)
import { fileNamed } from './where.mjs';
import fs from 'node:fs';
import { createPage, Element0 } from './fake_page.mjs';
import { pretendGl } from './pretend_gl.mjs';
import { movesOf } from './moves_of.mjs';

export const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });

/** wide, high: of the view; options: of each pretend card; may(n, kind): may the n-th canvas have such a WebGL context? refusal: what the browser says when not; knows: it has WebGL at all; stage: createStage()'s own */
export async function viewRun({ wide = 1200, high = 800, options = {}, may = () => true, refusal = '', knows = true, stage: own = {}, dpr = 1 } = {}) {
  const page = createPage(), { document } = page, cards = [], waiting = [];
  let now = performance.now();
  const flat = () => new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => ({})), set(t, k, v) { t[k] = v; return true; } });
  Element0.prototype.getContext = function getContext(kind) {
    if (kind === '2d') return this.card ? null : (this.flat ??= flat());
    if (this.flat) return null;
    if (!this.card && !may(cards.length, kind)) { for (const f of this.heard.get('webglcontextcreationerror') || []) f({ statusMessage: refusal }); return null; }
    if (!this.card) { this.card = pretendGl(this, { ...options }); cards.push(this.card); }
    return this.card.gl;
  };
  Element0.prototype.toDataURL = () => 'data:image/jpeg,x';
  const make = document.createElement;
  document.createElement = (t) => {
    const e = make(t);
    if (t === 'canvas') { e.width = 300; e.height = 150; const px = (k, or) => { const m = /^([\d.]+)px/.exec(e.style[k] || ''); return m ? Number(m[1]) : or; }; Object.defineProperties(e, { clientWidth: { get: () => px('width', wide) }, clientHeight: { get: () => px('height', high) } }); }
    return e;
  };
  const raf = (f) => { waiting.push(f); return waiting.length; };
  globalThis.requestAnimationFrame = raf;
  globalThis.document = document;
  document.defaultView = { requestAnimationFrame: raf, cancelAnimationFrame() {}, devicePixelRatio: dpr, matchMedia: () => ({ matches: false }), ...(knows ? { WebGLRenderingContext: class {}, WebGL2RenderingContext: class {} } : {}) };
  const box = document.createElement('div');
  document.body.append(box);
  const { createStage } = await import('../../simulator/next_stage.js'), compared = [];
  const stage = createStage(box, { onCompare: (r) => compared.push(r), ...own });
  const v = {
    page, box, stage, cards, compared,
    get card() { return cards.at(-1); },
    canvases: () => box.querySelectorAll('canvas'),
    /** as many pictures as that, with the time in between that timers need */
    async frames(n = 1, ms = 2) { for (let i = 0; i < n; i++) { now = performance.now(); for (const f of waiting.splice(0)) f(now); await pause(ms); } },
    async until(ok, ms = 4000) { const end = performance.now() + ms; while (!ok()) { if (performance.now() > end) throw new Error('it did not come'); await v.frames(1); } },
    open(p) { stage.setPart(p.placed, p.placeFor || null); stage.setSource(p.program); },
  };
  return v;
}

/** what the page opens: {placed, placeFor, program} */
export async function programsHere() {
  const { makeWhole } = await import('../../planner/sides/part_whole.js'), { keptWhole } = await import('../../planner/sides/part_whole_text.js'), { placePart } = await import('../../planner/part_geom.js'), { makeProgram } = await import('../../planner/part_make.js'), { parseToolCommentProfile } = await import('../../page/tools/tools.js'), { toolUse } = await import('../../planner/part_cam.js');
  const tool = ([tool1, diameter, comment]) => { const t = { tool: tool1, diameter, comment, profile: parseToolCommentProfile(comment, diameter) }; return { ...t, use: toolUse(t) }; };
  const TOOLS = [[1, 0.125, '1/8 end mill'], [3, 0.25, '1/4 end mill'], [5, 0.375, '3/8 end mill'], [7, 0.5, '1/2 end mill'], [22, 0.5, '[CHAMFER 90] spot drill'], [24, 0.201, '[DRILL 118] #7'], [23, 0.257, '[DRILL 118] F'], [28, 0.25, '[DRILL 118] 1/4'], [26, 0.25, '1/4-20 tap'], [27, 0.18, '[TSLOT H0.04 N0.12] single-point thread mill'], [30, 0.25, '[BALL] 1/4 ball end mill'], [71, 0.5625, '[TSLOT H0.234 N0.25] 1/4 T-slot cutter']].map(tool);
  const read = (n) => JSON.parse(fs.readFileSync(fileNamed(`part_${n}.json`), 'utf8'));
  const tables = { tool_table: Object.fromEntries(TOOLS.map((t) => [t.tool, t.diameter])), tool_profiles: Object.fromEntries(TOOLS.map((t) => [t.tool, t.profile])) };
  const finish = (title, part, text, given, whole) => { const own = given ? null : placePart(part, (part.setups || [{ name: 'A', face: 'top', origin: 'corner' }])[0], 'inch').bounds, block = given || { min: [own.min[0] - 0.05, own.min[1] - 0.05, own.min[2]], max: [own.max[0] + 0.05, own.max[1] + 0.05, own.max[2] + 0.02] }, segments = movesOf(text).map((s) => ({ ...s, feed_ipm: 10, rpm: 3000 })); return { placed: placePart(part, (part.setups || [{ name: 'A', face: 'top', origin: 'corner' }])[0], 'inch'), ...(whole ? { placeFor: (h) => placePart(part, { name: h.setup, face: h.face, origin: h.origin }, 'inch') } : {}), program: { title, gcode: text, workpiece: { min: block.min, max: block.max, edges: [] }, result: { segments, bounds: block }, ...tables, ...(whole ? { whole } : {}) } }; };
  const sides = read('sides'), under = read('undercut');
  return {
    turned(name = 'under_and_front') { const { part, options } = sides[name], w = makeWhole(part, { ...options, tools: TOOLS, partial: true }); return finish(name, part, w.program, w.block, JSON.parse(JSON.stringify(keptWhole(w).whole))); },
    /** three holdings: the part, soft jaws that are cut, and the part in them */
    jaws() { const part = read('five'), w = makeWhole(part, { tools: TOOLS, material: 'aluminum', few: false, partial: true, block: { min: [-1.3, -1.35, -0.9], max: [1.3, 1.35, 0.05] } }), q = finish('five', part, w.program, w.block, JSON.parse(JSON.stringify(keptWhole(w).whole))); return { ...q, placeFor: (h) => (h.fixture ? null : q.placeFor(h)) }; },
    slotted(name = 't14') { const m = makeProgram(under[name], { tools: TOOLS, material: 'aluminum', name, partial: true }); return finish(name, under[name], m.program, m.block); },
    plain(file) { const part = read(file), m = makeProgram(part, { tools: TOOLS, material: 'aluminum', name: file, partial: true }); return finish(file, part, m.program, m.block); },
  };
}
