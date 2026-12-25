// build_text.js - a text on a part that is put together with Build: engraved in single lines, or in the letters of a font, carved with a
// V tool or cut out with an end mill. What is asked of it, what can't be, the room it takes, its picture, and somebody's own font in the
// part's script. The letters themselves: sign_text.js. The rest of Build: build_design.js. No page here.
import { MOST_LETTERS, SIGN_FONTS, fontCalled, isOpen, isOther, keepLetters, keptFont, pathOfLetters, placeLetters, plain } from '../../planner/letters/sign_text.js';

export const OWN = '+';                     // the choice of a font file from this computer
export const WAYS = [['line', 'Single lines, engraved'], ['carve', 'Carved with a V tool'], ['mill', 'Cut out with an end mill']];
/** is it in letters that have an outline? */
export const isSign = (s) => s.kind === 'text' && s.cut !== 'line';
export const fontList = (form) => [...SIGN_FONTS, ...Object.keys(form.fonts || {})].map((q) => [q, q]).concat([[OWN, 'Your own font\u2026']]);
const fontOf = (form, s) => fontCalled(s.font, s.text, (form.fonts || {})[s.font]);
const last = new Map();
/** the letters of a text where they stand, in the font's units (placeLetters()), with cap: how high a capital is; null: there is no such font */
function laid(form, s) {
  const known = SIGN_FONTS.includes(s.font), key = `${s.font}|${s.text}`;
  if (known && last.has(key)) return last.get(key);
  const font = fontOf(form, s), it = font && { ...placeLetters(s.text, font), cap: font.cap };
  if (known) { if (last.size > 40) last.clear(); last.set(key, it); }
  return it;
}
/** what is wrong with it: [[field, words]]. least: the smallest letters */
export function wrongWith(form, s, v, least, say) {
  const it = laid(form, s), out = [], text = plain(s.text);
  if (!it) return [['font', 'This font is not on this computer: choose its file']];
  if (!text) out.push(['text', 'Type the text, or remove it']);
  else if (isOther(text)) out.push(['text', 'This writing can\'t be laid out here: draw it in a drawing program, as paths, and take the SVG']);
  else if (it.missing.length) out.push(['text', `There is no letter for ${it.missing.slice(0, 6).join(' ')} in ${SIGN_FONTS.includes(s.font) || isOpen(s.font) ? 'this font' : 'what is kept of this font: choose its file once more'}`]);
  else if (text.length > MOST_LETTERS) out.push(['text', `That is too long: ${MOST_LETTERS} letters at most`]);
  if (!SIGN_FONTS.includes(s.font) && it.letters.reduce((n, q) => n + q.path.length, 0) > 150000) out.push(['font', 'The letters of this font are drawn with too many points: take a plainer one']);
  if (v.height < least) out.push(['height', `Too small to ${s.cut === 'mill' ? 'cut out' : 'carve'}: ${say(least)} or more`]);
  return out;
}
/** the room it takes, as a figure of build_design.js */
export function roomOf(form, s, v) {
  const { box, cap } = laid(form, s), k = v.height / cap, a = v.angle * Math.PI / 180, x = (box[0] + box[2]) / 2 * k, y = (box[1] + box[3]) / 2 * k;
  return { at: [v.x + Math.cos(a) * x - Math.sin(a) * y, v.y + Math.sin(a) * x + Math.cos(a) * y], w: (box[2] - box[0]) * k + 1e-4 * v.height, h: (box[3] - box[1]) * k + 1e-4 * v.height, r: 0, angle: v.angle };
}
/** its letters as one SVG path round 0, 0; k: a unit of the form on the picture */
export const pictureOfText = (form, s, v, k) => { const it = laid(form, s); return pathOfLetters(it, v.height / it.cap * k); };
/** sizes that go with another way to cut it; plate: look()'s; as texts */
export function sizesFor(form, s, plate) {
  const mm = form.units === 'mm', k = mm ? 25.4 : 1;
  if (!isSign(s)) return { height: mm ? '5' : '0.2', depth: mm ? '0.15' : '0.005' };
  const it = laid(form, s), step = mm ? 1 : 0.05, { L, W, T } = plate || { L: 4 * k, W: 3 * k, T: 0.5 * k }, fits = it && it.letters.length ? Math.min(0.8 * L / (it.box[2] - it.box[0]), 0.6 * W / (it.box[3] - it.box[1])) * it.cap : k;
  return { height: String(+Math.max(0.1 * k, Math.floor(Math.min(fits, k) / step) * step).toFixed(2)), depth: String(+Math.min(0.1 * k, T / 3).toFixed(mm ? 1 : 2)) };
}
/** what is said of it in the list */
export const saysOfText = (s) => (isSign(s) ? `, ${s.cut === 'mill' ? 'cut out' : 'carved'} in ${s.font}` : '');

// ------------------------------------------------------------------ somebody's own font, in the form and in the script
/** the letters that are used now are kept with the form, for the time when the font is not there any more */
export function keepUsed(form) {
  for (const name of new Set(form.shapes.filter((s) => isSign(s) && !SIGN_FONTS.includes(s.font)).map((s) => s.font))) if (isOpen(name)) (form.fonts ||= {})[name] = keepLetters(name, textsIn(form, name));
}
const textsIn = (form, name) => form.shapes.filter((s) => isSign(s) && s.font === name).map((s) => s.text);
/** the fonts of a script or of the browser's store, looked through: {name: the font} */
export const fontsOf = (raw) => Object.fromEntries(Object.values(raw && typeof raw === 'object' ? raw : {}).slice(0, 20).map(keptFont).filter((q) => q && !SIGN_FONTS.includes(q.name) && q.name !== OWN).map((q) => [q.name, q]));
/** its lines in the script: {lines, called: name -> what the font is called there} */
export function fontLines(form) {
  const names = [...new Set(form.shapes.filter(isSign).map((s) => s.font))].filter((q) => !SIGN_FONTS.includes(q)), called = new Map(names.map((q, i) => [q, `font_${i + 1}`]));
  return { called, lines: names.map((q) => `${called.get(q)} = own_font(${JSON.stringify(keepLetters(q, textsIn(form, q), (form.fonts || {})[q]))})      # the letters that are used here`) };
}
export function fontsIn(script) {
  const out = [];
  for (const [, json] of String(script).matchAll(/^font_\d+ = own_font\((\{.*\})\)/gm)) try { out.push(JSON.parse(json)); } catch { /* it is none */ }
  return fontsOf(out);
}
