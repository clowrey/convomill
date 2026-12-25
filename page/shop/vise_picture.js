// vise_picture.js - the vise as a small drawing beside its form: from above the jaws, the piece between them and the stop, and from the end how high the jaws and the parallels
// are. It is drawn from what the form says, so that somebody sees what each field means. No page here but a text of SVG (test_next_first.mjs).
import { cleanVise } from '../../planner/holding/part_hold.js';
import { viseForm, saidLength } from '../part/next_whole.js';
import { typedLength } from '../../planner/read-program/next_steps.js';

const rect = (cls, x, y, w, h) => `<rect class="${cls}" x="${x}" y="${y}" width="${w}" height="${h}"/>`, words = (x, y, t, at = 'middle') => `<text x="${x}" y="${y}" text-anchor="${at}">${t}</text>`;
/** a line with an arrow at both ends */
const span = (x1, y1, x2, y2) => { const [u, w] = x1 === x2 ? [3, 0] : [0, 3], s = x1 === x2 ? [0, 4] : [4, 0]; return `<path class="span" d="M${x1} ${y1}L${x2} ${y2}M${x1 + s[0] - u} ${y1 + s[1] - w}L${x1} ${y1}L${x1 + s[0] + u} ${y1 + s[1] + w}M${x2 - s[0] - u} ${y2 - s[1] - w}L${x2} ${y2}L${x2 - s[0] + u} ${y2 - s[1] + w}"/>`; };
/** vise: cleanVise()'s; mm: lengths are said in millimetres */
export function visePicture(vise, mm) {
  const v = cleanVise(vise), back = v.fixed === 'back', left = v.stop === 'left', unit = mm ? ' mm' : ' in', p = v.parallels.length ? v.parallels[v.parallels.length - 1] : null;
  // from above: the back is at the top
  const jaw = (top) => rect(top === back ? 'still' : 'moves', 20, top ? 22 : 100, 130, 18), stop = left ? rect('stop', 26, 66, 12, 8) : rect('stop', 132, 66, 12, 8);
  const above = words(85, 12, 'From above') + jaw(true) + jaw(false) + rect('block', left ? 38 : 52, 40, 80, 60) + stop + words(85, 35, back ? 'stands still' : 'moves') + words(85, 113, back ? 'moves' : 'stands still')
    + words(left ? 36 : 134, 62, 'stop', left ? 'end' : 'start') + span(160, 40, 160, 100) + words(166, 74, `${saidLength(v.open, mm)}${unit}`, 'start');
  // from the end where the stop is: the front is on that side which is nearer to whoever looks at it from the left
  const X = 246, high = 62, on = p ? high * Math.min(0.92, p / v.high) : high * 0.8, front = left ? X + 78 : X, rear = left ? X : X + 78, bed = 112;
  const side = words(X + 50, 12, 'From the end') + rect('bed', X - 4, bed, 108, 10) + rect(back ? 'moves' : 'still', front, bed - high, 22, high) + rect(back ? 'still' : 'moves', rear, bed - high, 22, high)
    + rect('parallel', X + 26, bed - on, 8, on) + rect('parallel', X + 66, bed - on, 8, on) + rect('block', X + 22, bed - on - 34, 56, 34) + words(X + 50, bed - 8, 'parallels') + span(X + 112, bed - high, X + 112, bed) + words(X + 118, bed - high / 2 + 4, `${saidLength(v.high, mm)}${unit}`, 'start');
  return `<svg viewBox="0 0 424 128" role="img" aria-label="The vise: its stop on the ${v.stop}, the ${back ? 'back' : 'front'} jaw stands still">${above}${side}</svg>`;
}

/** the form of next_whole.js with the drawing over it, which follows what is typed. ctx, done: viseForm()'s */
export function viseWithPicture(ctx, done) {
  const form = viseForm(ctx, done), fig = ctx.el('div', 'vise-picture'), { fields } = form, k = ctx.mm() ? 25.4 : 1;
  const inches = (text) => { const v = typedLength(text); return v > 0 ? v / k : NaN; };
  const draw = () => { fig.innerHTML = visePicture({ stop: fields.stop.value, fixed: fields.fixed.value, open: inches(fields.open.value), high: inches(fields.high.value), parallels: String(fields.parallels.value).split(/[,;]/).map(inches).filter((v) => v > 0) }, ctx.mm()); };
  for (const e of ['input', 'change']) form.addEventListener(e, draw);
  form.prepend(fig);
  draw();
  return form;
}
