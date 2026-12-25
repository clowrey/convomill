// split.js - the divider between the left pages and the 3D view. Drag it to give one side more room;
// a double-click puts the normal split back. Pages that need similar room share a setting, and it is
// kept in this browser.
export const GROUPS = {
  run: { pages: ['auto', 'gcode'], normal: 38, min: 18, max: 70 },
  jog: { pages: ['jog'], normal: 38, min: 32, max: 70 },        // its pad must stay usable
  edit: { pages: [], normal: 58, min: 42, max: 75 },            // every other page: lists beside forms
};
export const groupOf = (page) => Object.keys(GROUPS).find((g) => GROUPS[g].pages.includes(page)) || 'edit';

/** the left side's share in percent for a saved value (anything unusable: the normal split) */
export function share(group, value) {
  const g = GROUPS[group];
  const v = value == null || value === '' ? NaN : Number(value);
  return Number.isFinite(v) ? Math.max(g.min, Math.min(g.max, v)) : g.normal;
}
/** the share for a divider dragged to x on a body from left to left + width; near normal it catches */
export function shareAt(group, x, left, width) {
  const v = share(group, (100 * (x - left)) / Math.max(1, width));
  return Math.abs(v - GROUPS[group].normal) < 1 ? GROUPS[group].normal : Math.round(v * 10) / 10;
}

const KEY = 'console.split.';
export function createSplit(body, bar, store = window.localStorage) {
  let group = 'run';
  let drag = null;
  const read = () => { try { return store.getItem(KEY + group); } catch (_e) { return null; } };
  const keep = (v) => {
    try { if (v === GROUPS[group].normal) store.removeItem(KEY + group); else store.setItem(KEY + group, String(v)); } catch (_e) { /* private window */ }
  };
  let now = share(group, read());
  const set = (v) => { now = v; body.style.setProperty('--left', String(v)); };
  const end = (ev) => {
    if (!drag || ev.pointerId !== drag.id) return;
    drag = null;
    bar.classList.remove('drag');
    keep(now);
  };
  bar.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0) return;
    ev.preventDefault();
    const r = bar.getBoundingClientRect();
    drag = { id: ev.pointerId, grab: ev.clientX - (r.left + r.width / 2) };
    bar.classList.add('drag');
    try { bar.setPointerCapture(ev.pointerId); } catch (_e) { /* the pointer is already gone */ }
  });
  bar.addEventListener('pointermove', (ev) => {
    if (!drag || ev.pointerId !== drag.id) return;
    const r = body.getBoundingClientRect();
    set(shareAt(group, ev.clientX - drag.grab, r.left, r.width));
  });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) bar.addEventListener(t, end);
  bar.addEventListener('dblclick', () => { set(GROUPS[group].normal); keep(now); });
  set(now);
  return { page(name) { group = groupOf(name); set(share(group, read())); } };
}
