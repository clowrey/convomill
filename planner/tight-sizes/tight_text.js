// tight_text.js - what sizes may be off, as somebody types it, as it stands in the part's Python (tolerance(), hold_size() in mill.py), and the size report to print
// with the job. Pure functions: no page here (test_next_tight.mjs). How it is cut: part_tight.js.
import { placeFor, startOf } from '../read-program/part_cuts.js';

const HOLD = /^hold_size\("(hole|pocket|slot|boss|outside)", ([\d.]+), (.+?)\)[ \t]*(?:#.*)?$/, ALL = /^tolerance\((.+?)\)[ \t]*(?:#.*)?$/;
const num = (t) => { const s = String(t).replace(',', '.'); return /^[-+]?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN; };

/** "H7", "0.001", "+0.001 0" or "+0.001/-0.0005" as it goes into the Python: {code: 'tol(0, 0.001)', said: what the field shows}; null: nothing typed; {wrong}: what is the matter */
export function typedWithin(text, fits = true) {
  const t = String(text || '').trim().replace(/^(±|\+\/?-(?=\s*[\d.]))\s*/, '');
  if (!t) return null;
  const f = /^(js|[hgf])\s?(\d{1,2})$/i.exec(t);
  if (f) return fits ? (+f[2] >= 5 && +f[2] <= 11 ? { code: `"${f[1].length > 1 && f[1] !== 'js' ? 'JS' : f[1]}${f[2]}"`, said: `${f[1]}${f[2]}` } : { wrong: 'Fits are known here from 5 to 11, as H7' }) : { wrong: 'A fit such as H7 goes with one size' };
  if (fits && /^[kmn]\s?7$/i.test(t)) return { code: `"${t[0].toUpperCase()}7"`, said: `${t[0].toUpperCase()}7` };          // (holes to press something in)
  const all = t.split(/\s*[/;]\s*|\s+/).map(num);
  if (!all.length || all.length > 2 || all.some((v) => !Number.isFinite(v))) return { wrong: 'Type 0.001 for either way, +0.001 0 for two limits, or a fit such as H7' };
  if (all.length === 1) return all[0] ? { code: `tol(${Math.abs(all[0])})`, said: String(Math.abs(all[0])) } : { wrong: 'Nothing is ever exact: how much may it be off?' };
  const [a, b] = all.sort((p, q) => p - q);
  return b > a ? { code: `tol(${a}, ${b})`, said: `${b > 0 ? '+' : ''}${b} ${a > 0 ? '+' : ''}${a}` } : { wrong: 'The two limits are the same' };
}
/** what a line of the Python has there, as the field shows it */
function saidIn(code) {
  const s = code.trim(), f = /^(?:fit\()?"(\w+)"\)?$/.exec(s), t = /^tol\(([^,()]+)(?:, ?([^,()]+))?\)$/.exec(s);
  if (f) return f[1];
  if (t) { const r = typedWithin([t[2], t[1]].filter((q) => q !== undefined).join(' ')); return r && r.said ? r.said : s; }
  return s;
}
const key = (what, size) => `${what} ${Number(size)}`;
/** -> {all: 'text', sizes: Map('hole 0.5' -> 'H7')} of a script, in its own units */
export function tightSaid(script) {
  const rows = String(script || '').split('\n'), out = { all: '', sizes: new Map() };
  for (const row of rows.slice(startOf(rows))) { const h = HOLD.exec(row), a = ALL.exec(row); if (h) out.sizes.set(key(h[1], h[2]), saidIn(h[3])); else if (a) out.all = saidIn(a[1]); }
  return out;
}
/** the script with another say about one size, or about all of them (what: 'all'). text: as it was typed, '' for no more */
export function sayTight(script, what, size, text) {
  const all = String(script).split('\n'), from = startOf(all), mine = (row) => { const h = HOLD.exec(row); return what === 'all' ? ALL.test(row) : !!h && key(h[1], h[2]) === key(what, size); };
  const at = all.findIndex((row, i) => i >= from && mine(row)), rows = all.filter((row, i) => i < from || !mine(row)), q = typedWithin(text, what !== 'all');
  if (!q || q.wrong) return rows.join('\n');
  // (in its own place, or the general one before the others)
  const first = rows.findIndex((row, i) => i >= from && HOLD.test(row)), last = rows.findLastIndex((row, i) => i >= from && (HOLD.test(row) || ALL.test(row)));
  rows.splice(at >= 0 ? at : what === 'all' && first >= 0 ? first : last >= 0 ? last + 1 : placeFor(rows), 0, what === 'all' ? `tolerance(${q.code})` : `hold_size("${what}", ${Number(size)}, ${q.code})`);
  return rows.join('\n');
}

/** the lines of a script that say what sizes may be off, and the script without them; and with them again: a drawing's card writes its script anew (dressed() in step_design.js) */
export function tightLines(script) { const rows = String(script).split('\n'), from = startOf(rows), mine = (row, i) => i >= from && (HOLD.test(row) || ALL.test(row)); return { lines: rows.filter(mine), bare: rows.filter((row, i) => !mine(row, i)).join('\n') }; }
export function withLines(script, lines) { if (!lines || !lines.length) return script; const rows = String(script).split('\n'); rows.splice(placeFor(rows), 0, ...lines); return rows.join('\n'); }

/** a line hold_size("hole", 40, tol(-0.033, -0.008)) in numbers: {what, size, lo, hi}; null: another line, or a fit by its name */
export function heldIn(row) {
  const h = HOLD.exec(row), t = h && /^tol\(([-\d.]+)(?:, ?([-\d.]+))?\)$/.exec(h[3].trim());
  return t ? { what: h[1], size: Number(h[2]), lo: t[2] === undefined ? -Number(t[1]) : Number(t[1]), hi: Number(t[2] ?? t[1]) } : null;
}
/** the same line in the other unit, k: how many of the new one the old one is. A fit by its name stays */
export function tightIn(row, k) {
  const n = (v) => String(+(v * k).toFixed(6) + 0), all = /^tolerance\(tol\(([-\d.]+)(?:, ?([-\d.]+))?\)\)/.exec(row), h = HOLD.exec(row), q = heldIn(row);
  if (all) return `tolerance(tol(${n(all[1])}${all[2] === undefined ? '' : `, ${n(all[2])}`}))`;
  return h ? `hold_size("${h[1]}", ${n(h[2])}, ${q ? `tol(${n(q.lo)}, ${n(q.hi)})` : h[3]})` : row;
}

const NAME = { hole: 'Hole', pocket: 'Pocket', slot: 'Slot', boss: 'Boss', outside: 'Outside' };
/** the sizes of a program that somebody may want to hold: [{what, size: in the part's unit, n, words}]. list: {cuts, holes, tight} as part_make.js gives them, box: the part's {min, max} in inches */
export function sizesOfList(list, box, mm) {
  const k = mm ? 25.4 : 1, out = [], put = (what, inches, n = 1) => { const size = +(inches * k).toFixed(mm ? 3 : 4), was = out.find((q) => q.what === what && Math.abs(q.size - size) < 0.0006 * k); if (was) was.n += n; else if (size > 0) out.push({ what, size, n, words: `${NAME[what]} ${size}` }); }, cuts = ((list && list.cuts) || []).filter((c) => !c.skip);
  for (const h of (list && list.holes) || []) if (!h.thread) put('hole', h.d, h.n);
  for (const c of cuts) {
    const m = c.kind === 'pocket' && /^(ROUND POCKET|POCKET|WINDOW|SLOT) ([\d.]+)(?: × ([\d.]+))?$/.exec(c.title);
    if (m) for (const v of new Set([m[2], m[3] || m[2]])) put(m[1] === 'SLOT' ? 'slot' : 'pocket', Number(v) / k);
  }
  for (const f of ((list || {}).tight || {}).sizes || []) for (const s of f.sizes) if (s.what === 'boss' && !out.some((q) => q.what === 'boss' && Math.abs(q.size - s.size * k) < 0.0006 * k)) put('boss', s.size);
  if (box && cuts.some((c) => c.kind === 'edge' || c.kind === 'outline')) for (const i of [0, 1]) put('outside', box.max[i] - box.min[i]);
  return out;
}

/** One line for each size that has a tolerance: [{id, i, what: words, n, size, lo, hi, said, want, first: what it should measure at the stop, own, tight, why, at}], inches */
export const rowsOf = (tight) => ((tight && tight.sizes) || []).flatMap((f) => f.sizes.map((s, i) => ({ ...s, id: f.id, i, key: `${f.holding ? `${f.holding} ` : ''}${f.id} ${i}`, what: `${s.what === 'boss' ? 'Boss' : f.name}${s.axis ? `, ${s.axis}` : ''}`, kind: s.what, axis: s.axis, n: f.n, at: f.at, tool: f.tool, how: f.how, why: f.why || '' })).filter((s) => s.said));
/** is a measured size good? */
export const isGood = (r, got) => got >= r.size + r.lo - 5e-6 && got <= r.size + r.hi + 5e-6;

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
/** the size report: name, date: in words, rows: rowsOf()'s with got: what was measured, or null, first1: what was measured at the stop; by: how it was measured */
export function reportHtml({ name, date, rows, mm, notes = [] }) {
  const n = (v) => (v === null || v === undefined || !Number.isFinite(v) ? '' : (v * (mm ? 25.4 : 1)).toFixed(mm ? 3 : 4)), unit = mm ? 'mm' : 'in', all = rows.filter((r) => Number.isFinite(r.got)), bad = all.filter((r) => !isGood(r, r.got)), none = rows.length - all.length;
  const row = (r) => `<tr><td>${esc(r.what)}${r.n > 1 ? `, one of ${r.n}` : ''}</td><td>${n(r.size)}</td><td>${esc(r.said)}</td><td>${n(r.size + r.lo)} to ${n(r.size + r.hi)}</td><td>${n(r.got) || '&nbsp;'}</td><td>${Number.isFinite(r.got) ? (isGood(r, r.got) ? 'good' : '<b>not good</b>') : '&nbsp;'}</td></tr>`;
  const say = !all.length ? 'Nothing was measured yet: write it in by hand.' : bad.length ? `${bad.length} of ${all.length} measured size${all.length === 1 ? '' : 's'} not good.` : `${all.length === 1 ? 'The measured size is' : `All ${all.length} measured sizes are`} good.`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(name)}: size report</title><style>
body { font: 13px/1.4 "Segoe UI", system-ui, sans-serif; color: #111; background: #fff; max-width: 820px; margin: 20px auto; padding: 0 16px; } h1 { font-size: 22px; margin: 0; } p { margin: 4px 0 12px; }
table { width: 100%; border-collapse: collapse; } th { text-align: left; font-size: 11px; color: #555; } th, td { padding: 7px 10px 7px 0; border-bottom: 1px solid #ccc; } td:nth-child(5) { min-width: 90px; } @media print { body { margin: 0; } tr { break-inside: avoid; } }
</style></head><body><h1>${esc(name)}: size report</h1><p>${esc(date)}. Sizes in ${unit === 'mm' ? 'millimetres' : 'inches'}. ${say}${all.length && none ? ` ${none} not measured.` : ''}</p>
<table><thead><tr><th>Size</th><th>Drawn</th><th>May be off</th><th>Wanted</th><th>Measured</th><th></th></tr></thead><tbody>${rows.map(row).join('\n')}</tbody></table>${notes.map((t) => `<p>${esc(t)}</p>`).join('')}
</body></html>`;
}

/** what the probe has measured (resultRows() in part_measures.js), for the lines it belongs to: Map(key -> inches) */
export function fromProbe(rows, got, mm) {
  const out = new Map(), k = mm ? 25.4 : 1;
  for (const g of got) {
    const t = g.what, kind = /hole/i.test(t) ? 'hole' : /^Pocket/.test(t) ? 'pocket' : /^Slot/.test(t) ? 'slot' : /oss/.test(t) ? 'boss' : /^(Length|Width|Outside)/.test(t) ? 'outside' : '', axis = (/, ([XY])\b/.exec(t) || [])[1] || '';
    const like = (r) => r.kind === kind || (kind === 'pocket' && r.kind === 'slot') || (kind === 'slot' && r.kind === 'pocket');
    const mine = rows.filter((r) => like(r) && Math.abs(r.size - g.want) < 1e-3 && (!axis || !r.axis || r.axis === axis)), p = /X(-?[\d.]+) Y(-?[\d.]+)/.exec(g.where || '');
    // (of several alike the one that is nearest to where it was measured)
    const off = (r) => (p && r.at ? Math.min(...r.at.map(([x, y]) => Math.hypot(x - p[1] / k, y - p[2] / k))) : 0), one = mine.sort((a, b) => off(a) - off(b))[0];
    if (one && !out.has(one.key)) out.set(one.key, g.got);
  }
  return out;
}
