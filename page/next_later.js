// next_later.js - what page.js uses of seven parts that come after the first picture (later.js): flat drawings (next_dxf.js), Build (next_build.js), sheet metal
// (next_sheet.js), the dimensioned drawing (next_drawing.js), the common sets of tools (next_sets.js) and the small pictures of the parts (next_small.js). The same names as in those modules. What makes a drawing or a form waits for its module;
// what is asked about one can then answer at once, as nobody has one before.
import { later } from './later.js';

const flat = later(new URL('./new-part/next_dxf.js', import.meta.url).href), build = later(new URL('./build-by-hand/next_build.js', import.meta.url).href), sheet = later(new URL('./sheet-metal/next_sheet.js', import.meta.url).href), some = later(new URL('./tools/next_sets.js', import.meta.url).href), pics = later(new URL('./library/next_small.js', import.meta.url).href), paper = later(new URL('./drawing/next_drawing.js', import.meta.url).href);
const report = later(new URL('./help/next_report.js', import.meta.url).href);

// ------------------------------------------------------------------ flat drawings
export const readDxf = async (bytes) => (await flat.need()).readDxf(bytes);
export const dxfBehind = async (bytes, script) => (await flat.need()).dxfBehind(bytes, script);
export const scriptOf = (...a) => flat.now.scriptOf(...a);
export const saidOf = (d) => flat.now.saidOf(d);
export const lacking = (d) => flat.now.lacking(d);
export const askRows = (...a) => flat.now.askRows(...a);
export const readRows = (...a) => flat.now.readRows(...a);

// ------------------------------------------------------------------ Build
/** null when it is there, else the promise of it */
export const waitBuild = () => (build.now ? null : build.need());
export const newBuild = (units) => build.now.newBuild(units);
export const isBegun = (d) => build.now.isBegun(d);
export const pythonOf = (...a) => build.now.pythonOf(...a);
export const plateSize = (d) => build.now.plateSize(d);
export const linesInBlock = (d) => build.now.linesInBlock(d);
export const stopping = (d) => build.now.stopping(d);
export const warnings = (d) => build.now.warnings(d);
export const buildBox = (...a) => build.now.buildBox(...a);
export const sendAlong = (...a) => build.now.sendAlong(...a);
export const writtenAnew = async (script) => (await build.need()).writtenAnew(script);
/** the small picture of a part that is no program yet */
export const pictureOf = async (...a) => (await pics.need()).pictureOf(...a);
/** then(): the module has come since it was asked for a form behind a script: ask again */
export function buildBehind(script, then = () => {}) {
  if (build.now) return build.now.buildBehind(script);
  build.need().then(then, () => {});
  return null;
}
export function createDraft(keep) {
  let it = null;
  const real = () => (it ||= build.now && build.now.createDraft(keep));
  return {
    /** something is kept: the form that was not finished */
    get any() { return !!keep.get('build', ''); },
    save: (...a) => real().save(...a),
    drop() { keep.set('build', ''); },
    load: () => (real() ? it.load() : null),
  };
}

// ------------------------------------------------------------------ sheet metal, and the sets
export function createSheet(card, ctx) {
  let it = null;
  const real = () => (it ||= sheet.now && sheet.now.createSheet(card, ctx)), then = (act) => { if (real()) return act(it); return sheet.need().then(() => act(real()), (e) => ctx.say(e.message)); };
  return { render: () => { then((q) => q.render()); }, open: () => then((q) => q.open()), close: () => { if (it) it.close(); }, get shown() { return !!it && it.shown; } };
}
export function createSets(ctx) {
  let it = null, wanted = null;
  const real = () => (it ||= some.now && some.now.createSets(ctx));
  return {
    render(box) {
      wanted = box;
      if (real()) { it.render(box); return; }
      some.need().then(() => { if (wanted === box && !box.hidden) real().render(box); }, (e) => ctx.say(e.message));
    },
  };
}

// ------------------------------------------------------------------ the dimensioned drawing. Whoever has closed it, or opened something else, before its module was there does not get it any more
export function createDrawing(ctx) {
  let it = null, wanted = false;
  const real = () => (it ||= paper.now && paper.now.createDrawing(ctx));
  return {
    async open() {
      const title = () => (ctx.source() || {}).title, of = title();
      wanted = true;
      if (!real()) { try { await paper.need(); } catch (e) { ctx.say(e.message); return; } }
      if (wanted && title() === of) await real().open();
    },
    /** its module has come: its style sheet is fetched too, before anybody opens it */
    ready() { real(); },
    close() { wanted = false; if (it) it.close(); },
    follow() { if (it) it.follow(); },
    get shown() { return !!it && it.shown; },
  };
}

// ------------------------------------------------------------------ the small pictures. changed() waits for nobody: page.js calls it once more when all has come
export function createSmall(button, ctx) {
  let it = null;
  const real = () => (it ||= pics.now && pics.now.createSmall(button, ctx));
  return { changed() { if (real()) it.changed(); }, row(tile, f) { if (real()) it.row(tile, f); else if (f.small) pics.need().then(() => real().row(tile, f), () => {}); } };
}

// ------------------------------------------------------------------ "Report a problem"
export function createReport(ctx) {
  let it = null;
  return { async open() { if (!it) { try { it = (await report.need()).createReport(ctx); } catch (e) { ctx.say(e.message); return; } } it.open(); }, close() { if (it) it.close(); }, get shown() { return !!it && it.isOpen(); } };
}
