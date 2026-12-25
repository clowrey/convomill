// next_own.js - somebody's own building blocks on the page (what they are: own_blocks.js; where they are kept: own_kept.js): marking several shapes in the big window, the box that asks for a name, the group
// "Mine" of the ready-made shapes, and what the list at the left has for a block. The big window (next_build_big.js), its panel (next_ready.js) and the list (next_build.js) call it in a few places.
import { look, shown, typed } from './build_design.js';
import { figuresOf, rims, toolFor } from './build_hands.js';
import { SIGNS } from './build_picture.js';
import { asksIn, cleanName, copiedTo, flatOf, formIn, freeName, isOwn, keepOf, nameFor, pictureOwn, rowOf, saysOfBlock } from './own_blocks.js';
import { createKept, fileOf, inFile } from './own_kept.js';
import { flatSides, sideName, sideOf } from './build_sides.js';

const HOLD = 480;                            // ms: a finger that stays so long on a shape marks it
export const canKeep = (s) => !/^(step|tee|vee)$/.test(s.kind);
const button = (el, text, act, cls = '', title = '') => { const b = el('button', cls, text); b.type = 'button'; b.onclick = act; if (title) { b.title = title; b.setAttribute('aria-label', title); } return b; };
const fileName = (name) => `${name.replace(/[^\p{L}\p{N} ._-]+/gu, '').replace(/\s+/g, ' ').trim() || 'blocks'}.blocks.json`;

/** For the big window. host: it is laid over that; service: {get, post}; ctx(): the part that is in it; redraw(); letGo(): nothing is being put any more */
export function createOwn(el, { host, say, undo, save, service, store, ctx, redraw }) {
  const kept = createKept(service, store), bar = el('div', 'bo-bar'), box = el('div', 'bo-ask');
  let some = new Set(), of = 0, frame = null, timer = 0, asked = null;
  bar.hidden = box.hidden = true;
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', 'Keep as my own');
  host.append(bar, box);

  // ------------------------------------------------------------------ several are marked
  const words = el('span', 'bo-many'), keepThem = button(el, 'Keep as my own', () => ask([...some]), 'solid', 'Keep them under a name, for the next part'), out = button(el, 'Remove', () => { const list = [...some]; clear(); ctx().removeAll(list); }, '', 'Remove them all (Delete)'), no = button(el, '\u00d7', () => clear(), 'x', 'None of them (Esc)');
  // (the same on another side of the part)
  const copies = Object.assign(el('select', 'bo-to'), { title: 'The same on another side of the part' });
  copies.setAttribute('aria-label', 'Copy them to another side');
  copies.onchange = () => { const on = copies.value, c = ctx(), list = on ? copiedTo(c.form, [...some], on) : [], n = c.form.shapes.length; copies.value = ''; if (!list.length) return; c.turnTo(on); c.addAll(list); mark(list.map((_s, i) => n + i)); };
  bar.append(words, keepThem, copies, out, no);
  function clear(quiet = false) { if (!some.size && !frame) return false; some = new Set(); frame = null; tell(); if (!quiet) redraw(); return true; }
  const fits = (i) => { const { form } = ctx(); return [...some].every((j) => sideOf(form.shapes[j]) === sideOf(form.shapes[i])); };
  function tell() { bar.hidden = !some.size || !box.hidden; words.replaceChildren(some.size > 1 ? `${some.size} shapes` : '1 shape', el('em', '', 'press others, too')); keepThem.disabled = ![...some].some((i) => canKeep(ctx().form.shapes[i]));
    if (bar.hidden) return;
    const { form } = ctx(), its = [...some].map((i) => form.shapes[i]).filter(Boolean), sides = its.some((s) => s.kind !== 'pad') ? flatSides(form).filter((on) => on !== sideOf(its[0])) : [];
    copies.hidden = !sides.length;
    copies.replaceChildren(...[['', 'Copy to'], ...sides.map((on) => [on, sideName(on)])].map(([v, text]) => { const o = el('option', '', text); o.value = v; return o; }));
    copies.value = '';
  }
  function mark(list) { some = new Set(list); of = ctx().form.shapes.length; tell(); redraw(); }
  /** one more, or one less; first: the one that was picked before */
  function toggle(i, first = -1) {
    const list = new Set(some);
    // (one side at a time)
    if (!list.size && first >= 0 && first !== i && sideOf(ctx().form.shapes[first]) === sideOf(ctx().form.shapes[i])) list.add(first);
    if (list.has(i)) list.delete(i); else list.add(i);
    mark([...list].sort((a, b) => a - b));
  }

  // ------------------------------------------------------------------ the name
  /** which: numbers in the list; all: the whole part, with its plate */
  function ask(which, all = false) {
    const c = ctx(), { form } = c, tight = c.tight ? c.tight() : [], part = all && c.name && c.name() !== 'Plate' ? cleanName(c.name()) : '', name = part ? freeName(part, kept.names()) : nameFor(form, which, kept.names()), got = keepOf(form, which, { name, tight, all });
    if (!got) { const bad = look(form).wrong.find((q) => which.includes(q.i) && !q.warn); say(bad ? `Put this right first: ${bad.text}` : 'Steps, T-slots and V grooves belong to the edge of their plate: they can only be kept with the whole part'); return; }
    const pic = el('span', 'rd-sign'), input = Object.assign(el('input'), { value: name, maxLength: 40, autocomplete: 'off', spellcheck: false }), text = el('p'), yes = button(el, 'Keep', () => done(), 'solid'), row = el('div', 'bo-row'), lab = el('label');
    pic.innerHTML = pictureOwn(got.block);
    lab.append(el('span', '', all ? 'Keep this part as' : 'Keep as'), input);
    row.append(pic, lab, yes, button(el, '\u00d7', () => shut(), 'x', 'Not now (Esc)'));
    const stay = (list, why) => (list.length ? `${list.join(', ')} ${list.length > 1 ? 'stay' : 'stays'} behind: ${why}. ` : ''), left = stay(got.left, 'what lies at the edge belongs to its plate') + stay(got.bad, 'it can\u2019t be made as it is now') + stay(got.other, 'a block is for one side of a part');
    const twin = () => kept.called(input.value), follow = () => { const t = twin(); yes.textContent = t ? 'Change it' : 'Keep'; text.textContent = left + (t ? `There is one with this name: it becomes this. Parts that have it stay as they are.` : ''); text.hidden = !text.textContent; yes.disabled = !cleanName(input.value); };
    async function done() {
      if (!cleanName(input.value) || asked !== input) return;
      const t = twin();
      yes.disabled = true;
      const r = await kept.keep({ ...got.block, name: cleanName(input.value), ...(t ? { id: t.id } : {}) });
      if (!r.ok) { say(r.message); yes.disabled = false; return; }
      shut();
      clear();
      const said = `\u201c${cleanName(input.value)}\u201d`;
      if (t && undo) undo(`${said} is changed`, async () => { const w = await r.back(); say(w.ok ? `${said} is as it was` : w.message, 'info'); }); else say(`${said} ${t ? 'is changed' : 'is kept'}. It stands in Ready-made, under Mine`, 'info');
    }
    input.oninput = follow;
    input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); done(); } };
    box.replaceChildren(row, text);
    box.hidden = false;
    asked = input;
    follow();
    tell();
    // (those that are kept already may not have come yet)
    if (!kept.here) kept.load().then(() => { if (asked !== input) return; if (input.value === name) input.value = part || !isOwn(form.shapes[which[0]]) || which.length > 1 ? freeName(name, kept.names()) : name; follow(); });
    input.focus({ preventScroll: true });
    input.select();
  }
  function shut() { if (box.hidden) return false; asked = null; box.hidden = true; box.replaceChildren(); tell(); if (host.focus) host.focus({ preventScroll: true }); return true; }

  // ------------------------------------------------------------------ the group "Mine" of the panel
  let open = '', note = null, busy = false;       // open: the one whose buttons are seen, and 'name ID' while it gets another name
  const mine = {
    find: (text) => { const want = text.toLowerCase().split(/\s+/).filter(Boolean); return kept.list().filter((b) => want.every((w) => b.name.toLowerCase().includes(w))); },
    /** the panel is opened: anew from where they are kept. again(): draws it once more */
    begin(again) { open = ''; if (!note || !note.undo || Date.now() - note.at > 3e5) note = null; kept.load().then((wrong) => { if (wrong) note = { text: wrong }; again(); }); },
    /** a card, with the ones buttons for this one; signed(): the panel's way to make one */
    card(b, { signed, take, again }) {
      const e = el('div', 'rd-own'), main = signed(pictureOwn(b), b.name, saysOfBlock(b), (q) => take(rowOf(b), !q.detail), 'rd-one'), dots = button(el, '\u22ef', () => { open = open === b.id ? '' : b.id; again(); }, 'quiet', `Rename, save or delete ${b.name}`);
      dots.setAttribute('aria-expanded', String(open === b.id));
      main.dataset.id = b.id;
      e.append(main, dots);
      if (open === `name ${b.id}`) {
        const input = Object.assign(el('input'), { value: b.name, maxLength: 40, autocomplete: 'off', spellcheck: false }), ok = async () => { const name = cleanName(input.value); open = ''; if (name && name !== b.name) { const r = await kept.keep({ ...b, name: freeName(name, kept.names().filter((q) => q !== b.name)) }); note = r.ok ? null : { text: r.message }; } again(); };
        input.setAttribute('aria-label', 'Its name');
        input.onkeydown = (q) => { if (q.key === 'Enter') { q.preventDefault(); q.stopPropagation(); ok(); } else if (q.key === 'Escape') { q.preventDefault(); q.stopPropagation(); open = ''; again(); } else if (/^Arrow/.test(q.key)) q.stopPropagation(); };
        const r = el('div', 'rd-acts');
        r.append(input, button(el, 'Rename', ok, 'solid'));
        e.append(r);
        setTimeout(() => { input.focus({ preventScroll: true }); input.select(); });
      } else if (open === b.id) {
        const r = el('div', 'rd-acts');
        r.append(button(el, 'Rename', () => { open = `name ${b.id}`; again(); }), button(el, 'Save to a file (.json)', () => save(fileName(b.name), fileOf([b]), 'application/json'), '', 'To give it to somebody else'), button(el, 'Delete', async () => { open = ''; const got = await kept.drop(b.id); note = got.ok ? { text: `\u201c${b.name}\u201d is deleted. Parts that have it stay as they are.`, at: Date.now(), undo: async () => { const w = await got.back(); note = w.ok ? null : { text: w.message }; again(); } } : { text: got.message }; again(); }));
        e.append(r);
      }
      return e;
    },
    /** what stands in the panel under Mine */
    draw(how) {
      const { again, close } = how, top = el('div', 'rd-acts rd-top'), cards = el('div', 'rd-cards'), c = ctx(), says = el('p', 'dim'), n = c ? c.form.shapes.length : 0;
      if (n) top.append(button(el, 'Keep this whole part', () => { close(); ask(c.form.shapes.map((_s, i) => i), true); }, '', 'All that is on the plate, as one block'));
      top.append(button(el, 'Bring in from a file', () => { const file = Object.assign(el('input'), { type: 'file', accept: '.json' }); file.onchange = () => { if (file.files && file.files[0]) file.files[0].text().then(bring, () => bring('')); }; mine.file = file; file.click(); }, '', 'Blocks that somebody has saved to a file'));
      if (kept.list().length > 1) top.append(button(el, 'Save all to a file (.json)', () => save('my blocks.blocks.json', fileOf(kept.list()), 'application/json'), 'quiet'));
      async function bring(text) {
        if (busy) return;
        busy = true;
        try {
          const got = inFile(text), names = [];
          let wrong = '';
          for (const b of [...got.blocks].reverse()) { const name = freeName(b.name, kept.names()), r = await kept.keep({ ...b, name }); if (r.ok) names.push(name); else { wrong = r.message; break; } }
          note = { text: [names.length ? `${names.length > 1 ? `${names.length} blocks are` : `\u201c${names[0]}\u201d is`} here now.` : '', got.lost ? `${got.lost} could not be read.` : '', wrong].filter(Boolean).join(' ') };
        } catch (e) { note = { text: e.message }; }
        busy = false;
        again();
      }
      mine.bring = bring;
      says.textContent = 'Shapes that you have put together once, for the next part. Mark some with Shift, or hold a finger on one, and press Keep as my own.';
      cards.append(...kept.list().map((b) => mine.card(b, how)));
      const list = [top];
      if (note) { const p = el('p', 'rd-note', note.text); if (note.undo) p.append(button(el, 'Undo', note.undo)); list.push(p); }
      return [...list, cards, says];
    },
  };

  return {
    mine, ask, shut, clear, toggle, fits, kept,
    get some() { return some.size; },
    get marked() { return [...some]; },
    /** whether shape i is one of several that are marked */
    holds: (i) => some.size > 1 && some.has(i),
    /** shape i is moved: the others that are marked go along. -> go(set): it is there now; null: all are back */
    along(i) {
      const { form } = ctx(), at = (s) => ['x', 'y'].map((q) => typed(s[q], form.units)), from = at(form.shapes[i]), list = some.size > 1 && some.has(i) ? [...some].filter((j) => j !== i).map((j) => [form.shapes[j], { x: form.shapes[j].x, y: form.shapes[j].y }]) : [];
      return (set) => { for (const [s, was] of list) { const to = set && at({ ...form.shapes[i], ...set }), p = at(was); Object.assign(s, to && [...to, ...from, ...p].every((v) => v !== null) ? { x: shown(p[0] + to[0] - from[0], form), y: shown(p[1] + to[1] - from[1], form) } : was); } };
    },
    /** Delete was pressed. true: it was for them */
    removed() { if (some.size < 2) return false; const list = [...some]; clear(); ctx().removeAll(list); return true; },
    /** Esc. true: it was for this */
    escape: () => shut() || clear(),
    /** a finger is on shape i: it is marked when it stays there. still(): it is there and has not moved; then(): it is no pull any more */
    wait(i, still, then) { clearTimeout(timer); timer = setTimeout(() => { if (!still()) return; then(); toggle(i); }, HOLD); },
    /** a frame is pulled from a to b (null: it is let go of): all that lie in it, whole */
    frame(r, a, b, last = false) {
      const [lo, hi] = [[Math.min(a[0], b[0]), Math.min(a[1], b[1])], [Math.max(a[0], b[0]), Math.max(a[1], b[1])]];
      frame = last ? null : [lo, hi];
      if (!last) return;
      const more = r.shapes.filter((q) => { const all = figuresOf(q); return canKeep(q.s) && all.length && rims(q).flat().every((p) => p[0] >= lo[0] && p[0] <= hi[0] && p[1] >= lo[1] && p[1] <= hi[1]); }).map((q) => q.i);
      mark([...new Set([...some, ...more])].sort((a1, b1) => a1 - b1));
      if (!more.length) say('Pull the frame round all of a shape', 'info');
    },
    /** what is drawn over the picture for them; place: where a place of the plate is on the screen */
    nodes(r, place, down) {
      if (some.size && (of !== r.shapes.length || [...some].some((i) => i >= of))) { some = new Set(); tell(); }
      const line = (list, cls) => ['path', { class: cls, d: `M${list.map((p) => p.map((v) => +v.toFixed(1)).join(' ')).join('L')}Z` }], [lo, hi] = frame || [];
      return [...flatOf(r).filter((q) => some.has(q.i)).flatMap((q) => rims(q).map((rim) => line(rim.map((p) => place(p, down(q))), 'rim marked'))), ...(frame ? [line([[lo[0], lo[1]], [hi[0], lo[1]], [hi[0], hi[1]], [lo[0], hi[1]]].map((p) => place(p)), 'frame')] : [])];
    },
  };
}

/** What the list at the left has for a block that is open: each of its shapes as a line, and the fields of the one that is opened. seen: {j: which of them}, kept while the list is drawn anew. cell(q, of, sub): a
 *  field of the list. -> {box, tell(): what they are called now, in the unit of their fields} */
export function ownFields(el, { form, s, seen, cell, again }) {
  const box = el('div', 'bo-in'), heads = [];
  s.shapes.forEach((q, j) => {
    const on = seen.j === j, b = button(el, '', () => { seen.j = on ? -1 : j; again(); }, 'bd-head'), pic = el('span', 'bd-sign'), words = el('span', 'bd-what'), title = el('b');
    pic.innerHTML = SIGNS[toolFor(q)];
    words.append(title);
    b.append(pic, words, el('i', '', on ? '\u25be' : '\u25b8'));
    b.setAttribute('aria-expanded', String(on));
    heads.push(title);
    box.append(b);
    if (!on) return;
    const g = el('div', 'bd-grid'), sub = { j, at: `${j}/`, form: formIn(form, s) };
    g.append(...asksIn(sub.form, q).filter((o) => o.kind !== 'path').map((o) => cell(o, q, sub)));
    if (s.units !== form.units) g.append(el('p', 'bd-read', `In ${s.units === 'mm' ? 'mm' : 'inches'}, as it was built. X and Y count from the middle of the block.`));
    box.append(g);
  });
  return { box, tell() { const all = look(formIn(form, s)).shapes; heads.forEach((h, j) => { h.textContent = all[j].title; }); } };
}
/** mirrored left to right, as it is seen */
export function mirrored(s) { const a = -Number(s.angle || 0); s.flip = s.flip === 'yes' ? '' : 'yes'; if (Number.isFinite(a)) s.angle = a ? String(+(((a % 360) + 360) % 360).toFixed(4)) : ''; }
