// build_window.mjs - the big window of Build (page/build-by-hand/next_build_big.js) on the page made of nothing (fake_page.mjs): 800 by 600 pixels at 500, 100, and a 3D view that looks straight down, 100 pixels an inch.
import { Element0 } from './fake_page.mjs';

const own = Element0.prototype.getBoundingClientRect, RECT = { left: 500, top: 100, width: 800, height: 600, right: 1300, bottom: 700 };
/** the window has a size from now on, wherever it is on a page */
export function sized() { Element0.prototype.getBoundingClientRect = function getBoundingClientRect() { return this.classList.contains('bb-win') || /^canvas$/i.test(this.tagName) ? RECT : own.call(this); }; }
/** what buildBox() is given as `win`, with the hands on it: at(x, y) is where a place of the plate is on the screen, from its left front corner */
export function windowOf(document) {
  sized();
  const host = document.createElement('div'), view = document.createElement('div'), canvas = document.createElement('canvas'), said = [];
  host.setAttribute('id', 'big');
  view.append(canvas);
  document.body.append(view, host);
  Object.defineProperty(canvas, 'tagName', { value: 'CANVAS' });
  const viewer = { canvas, placeOf: ([x, y]) => [200 + 100 * x, 500 - 100 * y], rayAt: (px, py) => ({ o: [(px - 200) / 100, (500 - py) / 100, 10], dir: [0, 0, -1] }) };
  const win = { host, view, viewer, fits: 0, fit: () => { win.fits += 1; }, say: (t) => said.push(t), said };
  return win;
}
/** the hands: {tool(id), at(x, y), press(x, y), pull([x, y], [x, y], more, hold), key(k, more), tag(), wrong()} in the units of a plate that is `long` along its longer side */
export function hands(document, win, long = 4) {
  const $ = (sel) => win.host.querySelector(sel);
  const at = (x, y, solid = !win.host.classList.contains('plan')) => { if (solid) return { clientX: 700 + 100 * x, clientY: 600 - 100 * y }; const [bx, by, bw] = $('.base').getAttribute('viewBox').split(' ').map(Number), k = 1000 / long, s = 800 / bw; return { clientX: 500 + (x * k - bx) * s, clientY: 100 + (-y * k - by) * s }; };
  const target = () => (win.host.classList.contains('plan') ? $('.bb-win') : win.viewer.canvas), fire = (name, p, more) => target().fire(name, { pointerId: 1, pointerType: 'mouse', button: 0, buttons: name === 'pointermove' ? 1 : 0, shiftKey: false, ...p, ...more });
  const pull = (a, b, more = {}, hold = false) => { const [p, q] = [at(...a), at(...b)]; fire('pointerdown', p, more); fire('pointermove', { clientX: (p.clientX + q.clientX) / 2, clientY: (p.clientY + q.clientY) / 2 }, more); fire('pointermove', q, more); if (!hold) fire('pointerup', q, more); return q; };
  return { $, at, fire, pull, press: (x, y, more) => { const p = at(x, y); fire('pointerdown', p, more); fire('pointerup', p, more); },
    tool: (id, keys = false) => { const all = () => win.host.querySelectorAll(`[data-tool="${id}"]`); if (!all().length) for (const b of win.host.querySelectorAll('.bb-tools [aria-expanded]')) { b.fire('click', { detail: 1 }); if (all().length) break; } all()[0].fire('click', { detail: keys ? 0 : 1 }); },
    key: (key, more = {}) => (document.activeElement || document.body).fire('keydown', { key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...more }),
    tag: () => ($('.bb-tag').hidden ? '' : $('.bb-tag').textContent), wrong: () => ($('.bb-say').hidden ? '' : $('.bb-say').textContent), sizes: () => win.host.querySelectorAll('.over .num').map((q) => [q.dataset.k, q.textContent]), grips: () => win.host.querySelectorAll('.over .grip').map((q) => q.dataset.g) };
}
