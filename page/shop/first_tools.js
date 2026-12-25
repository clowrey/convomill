// first_tools.js - "Which tools do you have?" in the first set-up: all of the tool table by what each tool is for, ticked right there, one by one, a kind at a
// time or all at once. The same ticks as under Tools. Tests: test_first_tools.mjs.
import { TOOL_KINDS, facts } from '../tools/next_levels.js';

/** [{id, name, tools}] of the tool table, each kind from the thinnest to the thickest, without empty kinds */
export function byKind(tools) {
  const by = new Map(TOOL_KINDS.map(([id, name]) => [id, { id, name, tools: [] }]));
  for (const t of tools) { const id = facts(typeof t.comment === 'string' && Number.isFinite(t.diameter) ? t : { ...t, comment: String(t.comment || ''), diameter: Number(t.diameter) || 0 }).kind; if (!by.has(id)) by.set(id, { id, name: 'Others', tools: [] }); by.get(id).tools.push(t); }
  return [...by.values()].filter((k) => k.tools.length).map((k) => ({ ...k, tools: k.tools.sort((a, b) => a.diameter - b.diameter || a.tool - b.tool) }));
}
const words = (t) => String(t.comment || `T${t.tool}`).replace(/\[[^\]]*\]\s*/g, '').replace(/, sim tool.*$/, '').trim();

/** ctx: {el, tools(): what /api/tools says, have(numbers, on) -> Promise: they are in the shop, or not} -> {box()}: the list, which keeps what is open */
export function createToolPick(ctx) {
  const { el } = ctx, open = new Set();
  return {
    box() {
      const box = el('div', 'first-tools'), shows = [], act = (text, title, run) => { const b = el('button', '', text); b.type = 'button'; b.title = title; b.onclick = run; return b; };
      const refresh = () => { const out = new Set(ctx.tools().out || []); for (const f of shows) f(out); };
      const say = async (some, on) => { if (some.length) await ctx.have(some, on); refresh(); };          // (what was refused jumps back)
      const both = (what, some) => { const d = el('span', 'both'); d.append(act('All', `We have all ${what}`, () => say(some(), true)), act('None', `We have no ${what}`, () => say(some(), false))); return d; };
      const all = () => ctx.tools().tools.map((t) => t.tool), head = el('div', 'kind'), sum = el('b');
      head.append(sum, both('tools of the list', all));
      shows.push((out) => { const n = all().length; sum.textContent = `${n - all().filter((t) => out.has(t)).length} of ${n} tools`; });
      box.append(head);
      for (const k of byKind(ctx.tools().tools)) {
        const mine = k.tools.map((t) => t.tool), row = el('div', 'kind'), more = act('', `Show the ${mine.length} of them`, () => { if (open.has(k.id)) open.delete(k.id); else open.add(k.id); fill(); }), count = el('small'), list = el('div', 'ticks');
        more.className = 'quiet';
        more.append(el('span', '', k.name), count);
        row.append(more, both(k.name.toLowerCase(), () => mine));
        let made = false;
        const fill = () => {
          const on = open.has(k.id);
          list.hidden = !on;
          more.setAttribute('aria-expanded', on);
          if (!on || made) return;
          made = true;
          list.append(...k.tools.map((t) => {
            const l = el('label'), q = el('input');
            q.type = 'checkbox';
            q.onchange = () => say([t.tool], q.checked);
            shows.push((out) => { q.checked = !out.has(t.tool); });
            l.append(q, el('span', '', words(t)), el('small', '', `T${t.tool}`));
            return l;
          }));
          refresh();
        };
        shows.push((out) => { const n = mine.filter((t) => !out.has(t)).length; count.textContent = `${n} of ${mine.length}`; row.classList.toggle('none', !n); });
        box.append(row, list);
        fill();
      }
      refresh();
      return box;
    },
  };
}

/** Fields that are empty and show an example number in grey: Tab takes the one somebody is in. -> those that are empty still. box: where they are */
export const EXAMPLE = /^[\d.,/ ]*\d[\d.,/ ]*$/;
export const empties = (box) => [...box.querySelectorAll('input')].filter((q) => !String(q.value || '').trim() && EXAMPLE.test(q.placeholder || ''));
export function takeExample(q) { q.value = q.placeholder; if (typeof q.oninput === 'function' && typeof Event === 'undefined') q.oninput(); else q.dispatchEvent(new Event('input', { bubbles: true })); }
export function onTab(e) { const q = e.target; if (e.key === 'Tab' && !e.shiftKey && q && q.tagName === 'INPUT' && !String(q.value || '').trim() && EXAMPLE.test(q.placeholder || '')) takeExample(q); }
