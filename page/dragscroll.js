// dragscroll.js - press and drag scrolls the console's panes, also with a mouse-style pointer.
//
// The panel's touch screen can reach the browser as a mouse: a finger drag in the catalog, its file
// preview or the program listing then selected text instead of scrolling. Here a press and drag on
// any pane that scrolls (found from the pressed element up, so new panes need nothing) scrolls that
// pane, with a short fling on release; a press without a drag is still a click. Text inputs, text
// areas, selects, sliders, canvases (the 3D view) and the editor's line handles (.grip) keep their
// own drags; add class no-drag-scroll to keep any other element out. Touch pointers scroll natively.

export const THRESHOLD = 6;          // px a press must move before it scrolls (less is a click)
const SKIP = 'input, textarea, select, canvas, [contenteditable=""], [contenteditable="true"], .grip, .no-drag-scroll';

// the element whose drag stays its own (null: the press may scroll a pane)
export function ownDrag(target) {
  return target && target.closest ? target.closest(SKIP) : null;
}

// the nearest ancestor of target (itself included) that scrolls, and on which axes. A pane set to
// scroll whose content fits now (a short file in the catalog preview) still counts, with no axis:
// the drag then selects no text and moves nothing.
export function scrollablePane(target, getStyle) {
  let fits = null;
  for (let el = target; el && el.nodeType === 1; el = el.parentElement) {
    if (el.tagName === 'BODY' || el.tagName === 'HTML') break;
    const st = getStyle(el);
    const oy = /(auto|scroll)/.test(st.overflowY), ox = /(auto|scroll)/.test(st.overflowX);
    const y = oy && el.scrollHeight > el.clientHeight + 1;
    const x = ox && el.scrollWidth > el.clientWidth + 1;
    if (x || y) return { el, x, y };
    if ((ox || oy) && !fits) fits = { el, x: false, y: false };
  }
  return fits;
}

// release speed in px/ms from the last ~100 ms of {t, x, y} samples
export function releaseVelocity(samples, now) {
  const recent = samples.filter((s) => now - s.t <= 100);
  if (recent.length < 2) return { vx: 0, vy: 0 };
  const a = recent[0], b = recent[recent.length - 1];
  const dt = Math.max(1, b.t - a.t);
  return { vx: (b.x - a.x) / dt, vy: (b.y - a.y) / dt };
}

export function installDragScroll(doc = document, win = window) {
  let st = null;              // the press being tracked
  let suppressClickUntil = 0;
  let flingId = 0;
  const now = () => win.performance.now();
  const stopFling = () => { if (flingId) win.cancelAnimationFrame(flingId); flingId = 0; };

  doc.addEventListener('pointerdown', (ev) => {
    stopFling();
    st = null;
    if (ev.pointerType === 'touch' || ev.button !== 0 || ownDrag(ev.target)) return;
    const pane = scrollablePane(ev.target, (e) => win.getComputedStyle(e));
    if (!pane) return;
    st = { ...pane, id: ev.pointerId, x0: ev.clientX, y0: ev.clientY,
           top0: pane.el.scrollTop, left0: pane.el.scrollLeft, active: false,
           samples: [{ t: now(), x: ev.clientX, y: ev.clientY }] };
  }, true);

  // no text selection while a press may scroll a pane (focus and clicks are untouched)
  doc.addEventListener('selectstart', (ev) => { if (st) ev.preventDefault(); }, true);

  win.addEventListener('pointermove', (ev) => {
    if (!st || ev.pointerId !== st.id) return;
    const dx = ev.clientX - st.x0, dy = ev.clientY - st.y0;
    if (!st.active) {
      if (Math.hypot(dx, dy) < THRESHOLD) return;
      st.active = true;
      const sel = win.getSelection && win.getSelection();
      if (sel && sel.removeAllRanges) sel.removeAllRanges();
      doc.documentElement.classList.add('drag-scrolling');
    }
    if (st.y) st.el.scrollTop = st.top0 - dy;
    if (st.x) st.el.scrollLeft = st.left0 - dx;
    st.samples.push({ t: now(), x: ev.clientX, y: ev.clientY });
    if (st.samples.length > 12) st.samples.shift();
    ev.preventDefault();
  }, true);

  const end = (ev, cancel) => {
    if (!st || ev.pointerId !== st.id) return;
    const done = st;
    st = null;
    if (!done.active) return;
    doc.documentElement.classList.remove('drag-scrolling');
    suppressClickUntil = now() + 350;
    if (cancel) return;
    let { vx, vy } = releaseVelocity(done.samples, now());
    if (!done.x) vx = 0;
    if (!done.y) vy = 0;
    let last = now();
    const step = () => {
      const t = now(), dt = Math.min(48, t - last);
      last = t;
      vx *= Math.pow(0.94, dt / 16);
      vy *= Math.pow(0.94, dt / 16);
      if (Math.abs(vx) < 0.02 && Math.abs(vy) < 0.02) { flingId = 0; return; }
      done.el.scrollLeft -= vx * dt;
      done.el.scrollTop -= vy * dt;
      flingId = win.requestAnimationFrame(step);
    };
    if (Math.abs(vx) > 0.1 || Math.abs(vy) > 0.1) flingId = win.requestAnimationFrame(step);
  };
  win.addEventListener('pointerup', (ev) => end(ev, false), true);
  win.addEventListener('pointercancel', (ev) => end(ev, true), true);

  // the click that ends a drag is not a click on the row under it
  win.addEventListener('click', (ev) => {
    if (now() < suppressClickUntil) {
      suppressClickUntil = 0;
      ev.preventDefault();
      ev.stopPropagation();
    }
  }, true);
}
