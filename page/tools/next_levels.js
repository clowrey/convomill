// next_levels.js - which tools are at hand, on the page: the list on the Tools page (the short list first and in full, the long one behind the
// search, with the library's tools that have no number yet), what fetching costs and which place of a changer holds what, "Tools for this
// job" on the card of a part, and "Load these tools" under Get ready. What the levels are: tool_levels.js; who keeps them: tool_levels.py.
import { FETCH, levelsIn, placeOf, cleanJob, jobNow, loadNow, loadWords } from '../../planner/tools/tool_levels.js';
import { toolUse } from '../../planner/part_cam.js';
import { CLAMP } from '../../planner/other-ways/part_cost.js';
import { parseToolCommentProfile } from '../../planner/tools/tool_comment.js';

export const ROWS = 300;            // of the long list, at a time: more than that nobody reads, and the page gets slow
export const TOOL_KINDS = [['mill', 'End mills'], ['ball', 'Ball'], ['bull', 'Corner radius'], ['rougher', 'Roughing end mills'], ['round', 'Corner rounding'], ['face', 'Face mills'], ['insert', "Can't plunge"], ['drill', 'Drills'], ['spot', 'Spot and center'], ['chamfer', 'Chamfer and countersink'], ['engrave', 'Engraving'], ['tap', 'Taps'], ['threadmill', 'Thread mills'], ['ream', 'Reamers'], ['counterbore', 'Counterbores'], ['undercut', 'Key seat, T-slot, saws'], ['other', 'Other']];
const KINDS = new Set(TOOL_KINDS.map(([k]) => k)), plural = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

// ---------------------------------------------------------------- finding, also in twenty thousand of them
const seen = new WeakMap();
/** what a tool is found by: {text, kind}. t: {tool, comment, diameter, profile?, lib?} */
export function facts(t) {
  let q = seen.get(t);
  if (!q) { const use = toolUse(t.profile ? t : { ...t, profile: parseToolCommentProfile(t.comment, t.diameter) }); seen.set(t, q = { text: `${t.lib ? '' : `t${t.tool} `}${t.comment.replace(/, sim tool.*$/, '')} ${+t.diameter.toFixed(4)}`.toLowerCase(), kind: KINDS.has(use) ? use : 'other' }); }
  return q;
}
/** 1/2" endmill, 6mm drill: 1/2 end mill, 6 mm drill */
export const wordsIn = (text) => String(text).trim().toLowerCase().replace(/(\d)\s*(?:"|\u2033|in\.?(?![a-z])|inch(?:es)?\b)/g, '$1').replace(/(\d)mm\b/g, '$1 mm').replace(/\bendmill/g, 'end mill').split(/\s+/).filter(Boolean);
/** is it of the size that is typed? "1/16 end mill" is in "11/16 end mill" as well, and "1/4 drill" in "#7 drill (1/4-20 tap drill)". 2: its words begin with all that is typed, 0: no */
export function sizeFits(t, words) {
  const size = words.find((w) => /^[#.\d]/.test(w)), name = t.comment.toLowerCase().replace(/\[[^\]]*\]\s*/g, ''), begins = (w) => name.startsWith(w) && !/^[\d./]/.test(name.slice(w.length));
  if (begins(words.join(' '))) return 2;
  return !size || begins(size) || (/^\d*\.\d+$/.test(size) && Math.abs(Number(size) - t.diameter) < 5e-4) ? 1 : 0;
}
const RANK = { here: 0, reserve: 1, rest: 2 };
/** those that have all the words, what is at hand first, each kind of place in the order of the numbers. kind: '', one of TOOL_KINDS, '#reserve' or '#library' */
export function toolsFound(tools, books, words, kind, level) {
  const has = (t) => { const f = facts(t); return (!kind || kind[0] === '#' || f.kind === kind) && words.every((w) => f.text.includes(w)); }, by = [[], [], []];
  if (kind !== '#library') for (const t of tools) { const l = level(t.tool); if ((kind !== '#reserve' || l === 'reserve') && has(t)) by[RANK[l]].push(t); }
  return [...by[0], ...by[1], ...by[2], ...(kind === '#reserve' ? [] : books.filter(has))];
}
/** the best few for what is typed under Tools for this job: a number is that tool */
export function suggest(tools, books, text, level, most = 8) {
  const words = wordsIn(text), one = numbered(tools, words), rank = (t) => (t.lib ? RANK.rest : RANK[level(t.tool)]);
  if (!words.length) return [];
  // the size that is typed first; among those what is at hand, then what is called just so
  const some = toolsFound(tools, books, words, '', level).filter((t) => t !== one).map((t) => [t, sizeFits(t, words)]).sort(([a, x], [b, y]) => !x - !y || rank(a) - rank(b) || y - x);
  return [...(one ? [one] : []), ...some.map(([t]) => t)].slice(0, most);
}
const numbered = (tools, words) => { const n = /^t?(\d{1,3})$/.exec(words.length === 1 ? words[0] : ''); return n && tools.find((t) => t.tool === Number(n[1])); };
/** the one that Enter takes: never one of another size than was typed */
export const meant = (list, text) => (list.length && (numbered(list, wordsIn(text)) || (sizeFits(list[0], wordsIn(text)) ? list[0] : null))) || null;
/** the library as the list shows it: the same objects as long as it is the same library */
let shelf = { of: null, tools: [] };
export function shelfOf(lib) { if (lib && shelf.of !== lib) shelf = { of: lib, tools: lib.tools.map(([id, diameter, comment]) => ({ lib: id, tool: 0, diameter, comment })) }; return lib ? shelf.tools : []; }

/**
 * The list of the Tools page. at: {find, kinds, info, list, all, none}: its elements. ctx: {el, tools(): what /api/tools says, books(): shelfOf() of the library,
 *  name(t), made(t): ', carbide', send(body): Promise(ok), have(numbers, on), ask, open(n): its form is opened or closed, form(t): the open form or null, wear(t): rows}
 */
export function createToolList(at, ctx) {
  const { el } = ctx;
  let kind = '', drawn = null, more = '';         // more: the id of the library's tool that is open
  const unit = () => (ctx.tools().units === 'mm' ? ' mm' : ' in'), button = (cls, text, title, act) => { const b = el('button', cls, text); b.type = 'button'; b.title = title; b.onclick = act; return b; };
  const words = () => wordsIn(at.find.value), found = () => toolsFound(ctx.tools().tools, ctx.books(), words(), kind, levelsIn(ctx.tools()));
  /** the reserve is only talked about where somebody has begun with lists */
  const begun = () => { const t = ctx.tools(); return !!t.levels || !!(t.places || {}).count || !!(t.library || {}).count; };
  const put = (t, level) => ctx.send({ action: 'level', tools: [t.lib || t.tool], level });
  function marks(t, level) {
    const on = level === 'here' && ((ctx.tools().levels || {}).here || []).includes(t.tool), star = button(`star${on ? ' on' : ''}`, on ? '\u2605' : '\u2606', on ? 'On the short list. Press to take it off' : 'Put it on the short list: at hand, programs take these first', () => put(t, on ? 'rest' : 'here')), out = [star];
    star.setAttribute('aria-label', `${t.lib ? t.comment : `T${t.tool}`}, on the short list`);
    star.setAttribute('aria-pressed', on);
    if (begun() && !on) {
      const held = level === 'reserve' && !t.lib, b = button(`res${held ? ' on' : ''}`, 'Reserve', held ? 'In reserve. Press to take that back' : 'In the shop, but it has to be fetched and set up', () => put(t, held ? 'rest' : 'reserve'));
      b.setAttribute('aria-pressed', held);
      out.unshift(b);
    }
    return out;
  }
  function row(t, level) {
    const no = (ctx.tools().out || []).includes(t.tool), d = el('div', `row${no ? ' no' : ''}`), has = el('label'), b = button('', '', t.lib ? '' : 'Change what it is, or its diameter', () => { if (t.lib) { more = more === t.lib ? '' : t.lib; draw(); } else ctx.open(t.tool); });
    if (t.lib) { has.append(el('b', 'dim', '\u2013')); has.title = 'It has no number yet: it gets one when a program takes it, or when you put it on a list'; } else {
      const box = el('input');
      box.type = 'checkbox';
      box.checked = !no;
      box.setAttribute('aria-label', `T${t.tool} is in the shop`);
      box.onchange = () => ctx.have([t.tool], box.checked);
      has.append(box, el('b', '', `T${t.tool}`));
    }
    b.append(el('span', '', ctx.name(t)), ...(ctx.made(t) ? [el('em', '', 'carbide')] : []), el('span', 'dim', `${+Number(t.diameter).toFixed(4)}${unit()}`));
    d.append(has, b, ...marks(t, level));
    if (t.lib && more === t.lib) {
      const bar = el('div', 'extras');
      bar.append(el('p', 'dim', t.comment), button('quiet', 'Take it out of the library', '', async () => { more = ''; await ctx.send({ action: 'library', drop: [t.lib] }); }));
      return [d, bar];
    }
    return [d, ...(t.lib ? [] : [...ctx.wear(t), ...[ctx.form(t)].filter(Boolean)])];
  }
  function kinds(all, level) {
    const count = new Map();
    for (const t of all) count.set(facts(t).kind, (count.get(facts(t).kind) || 0) + 1);
    const held = ctx.tools().tools.filter((t) => level(t.tool) === 'reserve').length, chips = [['', 'All', all.length], ['#reserve', 'Reserve', held], ['#library', 'Library', ctx.books().length], ...TOOL_KINDS.map(([k, name]) => [k, name, count.get(k) || 0])];
    if (kind && !(chips.find(([k]) => k === kind) || [])[2]) kind = '';
    at.kinds.replaceChildren(...chips.map(([k, name, n]) => {
      const b = button(kind === k ? 'on' : '', name, k === '#library' ? 'Tools without a number in LinuxCNC\'s table' : '', () => { kind = k; draw(); });
      b.hidden = !n;
      b.append(el('span', 'dim', String(n)));
      return b;
    }));
  }
  function draw() {
    const t = ctx.tools(), books = ctx.books(), level = levelsIn(t), out = new Set(t.out || []), list = new Set((t.levels || {}).here || []), short = t.tools.filter((q) => list.has(q.tool));
    kinds(books.length ? [...t.tools, ...books] : t.tools, level);         // (one that has none any more is not asked for)
    const asked = words().length > 0 || !!kind;
    const all = asked || !short.length ? found() : [], rest = t.tools.length + books.length - short.length;
    const info = `${t.tools.length - t.tools.filter((q) => out.has(q.tool)).length} of ${t.tools.length} are in the shop${books.length ? `, ${books.length} more in the library` : ''}`;
    if (at.info.textContent !== info) at.info.textContent = info;
    const rows = [], some = all.slice(0, ROWS);
    // the short list is never cut short: with something typed it stands above in a line, else tool by tool
    if (short.length && asked) { const p = el('p', 'dim short', 'Short list: '); p.append(...short.map((q) => button('quiet', `T${q.tool}`, ctx.name(q), () => { at.find.value = `T${q.tool}`; kind = ''; draw(); }))); rows.push(p); }
    else if (short.length) rows.push(el('h3', '', `Short list, ${plural(short.length, 'tool')}`), ...short.flatMap((q) => row(q, 'here')));
    else if (rest > 30) rows.push(el('p', 'dim', 'The star puts a tool on the short list: the few that are at hand. Programs take those first.'));
    rows.push(...some.flatMap((q) => row(q, q.lib ? 'rest' : level(q.tool))));
    if (all.length > some.length) rows.push(el('p', 'dim', `and ${all.length - some.length} more: type what you look for, or pick a kind above`));
    else if (!asked && short.length && rest) rows.push(el('p', 'dim', `${plural(rest, 'other tool')}: find one above, or pick a kind`));
    else if (asked && !all.length) rows.push(el('p', 'dim', 'No such tool'));
    if (kind === '#library' && all.length) rows.unshift(button('quiet', words().length ? `Take these ${all.length} out of the library` : 'Empty the library', 'The tools that programs have taken stay in the table', async () => { if (await ctx.ask(`Take ${plural(all.length, 'tool')} out of the library? The tool table stays as it is`, 'Take them out')) await ctx.send({ action: 'library', drop: all.map((q) => q.lib) }); }));
    at.all.hidden = at.none.hidden = !all.some((q) => !q.lib);          // (for those that are shown, not for those behind the search)
    at.list.replaceChildren(...rows);
    drawn = all;
  }
  return {
    draw,
    /** the numbers in the table of all that is asked for, also of those there was no room for */
    asked: () => found().filter((t) => !t.lib).map((t) => t.tool),
    clear() { kind = ''; more = ''; at.find.value = ''; },
    get kind() { return kind; }, set kind(v) { kind = v; },
    get found() { return drawn; },
  };
}

/**
 * What fetching and one more clamping cost, how many tools the changer holds, and which place holds which. at: {holds, fetch, clamp, places, says, into}: the label with the number of places,
 * the row with the two times, the one with what a clamping counts for, the fold with the table, what its first line says, and where its rows go. ctx: {el, tools(), send, say, name(T)}
 */
export function createPlaces(at, ctx) {
  const { el } = ctx, held = at.holds.querySelector('input'), [reserve, rest] = at.fetch.querySelectorAll('input'), [again, loose] = at.clamp.querySelectorAll('input');
  let cells = [];
  const num = (v) => { const s = String(v).trim().replace(',', '.'); return s && Number.isFinite(Number(s)) ? Number(s) : NaN; }, put = (q, v) => { if (q !== q.ownerDocument.activeElement && q.value !== String(v)) q.value = String(v); };
  held.onchange = async () => { const n = held.value.trim() ? num(held.value) : 0; if (!Number.isInteger(n) || n < 0) { ctx.say('How many tools the changer holds: type a number, such as 21'); return; } await ctx.send({ action: 'places', count: n }); };
  for (const [q, k] of [[reserve, 'reserve'], [rest, 'rest']]) q.onchange = async () => { const n = num(q.value); if (!(n >= 0)) { ctx.say('How long fetching a tool takes: type minutes, such as 5'); return; } await ctx.send({ action: 'fetch', [k]: n }); };
  for (const [q, k] of [[again, 'again'], [loose, 'loose']]) q.onchange = async () => { const n = q.value.trim() ? num(q.value) : CLAMP[k]; if (!(n >= 0)) { ctx.say('What one more clamping counts as: type minutes, such as 10'); return; } await ctx.send({ action: 'clamp', [k]: n }); };
  async function typed(place) {
    const cell = cells[place - 1], text = cell.input.value.trim(), m = /^t?\s*(\d{1,3})$/i.exec(text), t = ctx.tools(), n = m ? Number(m[1]) : 0;
    cell.input.classList.toggle('bad', !!text && !t.tools.some((q) => q.tool === n));
    if (text && !t.tools.some((q) => q.tool === n)) { ctx.say(m ? `T${n} is not in the tool table` : 'Type the number of the tool, such as T5'); return; }
    // (a tool is in one place: typed into another one it has moved)
    const now = Object.fromEntries(Object.entries(t.places.in).filter(([k, q]) => q !== n && k !== String(place)));
    if (await ctx.send({ action: 'places', in: { ...now, ...(n ? { [place]: n } : {}) } })) cell.input.value = n ? `T${n}` : '';
  }
  return {
    draw() {
      const t = ctx.tools(), m = t.machine || {}, { count = 0, in: now = {} } = t.places || {}, changer = count > 0 || (m.change ?? 2) < 0.5, fetch = m.fetch || FETCH;
      at.holds.hidden = !changer;
      put(held, count || '');
      at.fetch.hidden = !(t.levels || count || (t.library || {}).count);
      put(reserve, fetch.reserve);
      put(rest, fetch.rest);
      { const clamp = m.clamp || CLAMP; put(again, clamp.again); put(loose, clamp.loose); }
      at.places.hidden = !count;
      if (!count) { cells = []; at.into.replaceChildren(); return; }
      if (cells.length !== count) {
        cells = [...Array(count).keys()].map((i) => { const row = el('label', 'place'), input = el('input'), name = el('span', 'dim'); input.setAttribute('aria-label', `The tool in place ${i + 1}`); input.autocomplete = 'off'; input.placeholder = 'empty'; input.onchange = () => typed(i + 1); row.append(el('b', '', String(i + 1)), input, name); return { row, input, name }; });
        at.into.replaceChildren(...cells.map((c) => c.row));
      }
      cells.forEach((c, i) => { const n = now[i + 1]; put(c.input, n ? `T${n}` : ''); if (c.input !== c.input.ownerDocument.activeElement) c.input.classList.remove('bad'); const text = n ? ctx.name(n) : ''; if (c.name.textContent !== text) c.name.textContent = text; });
      const list = ((t.levels || {}).here || []).filter((n) => !placeOf(t, n)).length, says = `${Object.keys(now).length} of ${count} places filled${list ? `, ${list} of the short list ${list === 1 ? 'is' : 'are'} in none` : ''}`;
      if (at.says.textContent !== says) at.says.textContent = says;
    },
    /** what the head of the shop's settings says of it */
    words() { const t = ctx.tools(), n = (t.places || {}).count || 0, f = (t.machine || {}).fetch || FETCH, c = (t.machine || {}).clamp; return [n ? `${n} places` : '', at.fetch.hidden ? '' : `fetching ${f.reserve} or ${f.rest} min`, c && c.again !== CLAMP.again ? `a clamping counts as ${c.again} min` : ''].filter(Boolean); },
  };
}

/**
 * "Tools for this job" on the card. ctx: {el, now(): {key: which program or drawing it is for, job: what is kept with it, made: it is a program already} or null,
 *  drawing(job): it is for a drawing that is made later, tools(), books(): shelfOf(), ready(): Promise, once the library is here, taken(): {id: the number that one of it has got}, name(t), busy(), make(), changed()}
 */
export function createJob(box, ctx) {
  const { el } = ctx;
  let open = false, mine = { key: '', job: undefined }, drawn = '', field = null, hits = null;         // mine: what was changed for this one and is not made yet
  const taken = () => (ctx.taken ? ctx.taken() : null), asKept = () => jobNow((ctx.now() || {}).job, taken()), text = (j) => JSON.stringify(cleanJob(j));
  const job = () => { const q = ctx.now(); return q ? of(q) : null; };
  /** the tools named for q ({key, job: what is kept with it}): as changed here and not made yet, else as they are kept */
  const of = (q) => jobNow(mine.key === q.key && mine.job !== undefined ? mine.job : q.job, taken());
  const dirty = () => { const q = ctx.now(); return !!q && q.made && text(job()) !== text(asKept()); };
  /** the library is not here yet: it is only asked for when somebody wants to see something of it */
  const waits = () => !ctx.books().length && !!(ctx.tools().library || {}).count;
  const nameOf = (id) => { const t = typeof id === 'string' ? ctx.books().find((q) => q.lib === id) : ctx.tools().tools.find((q) => q.tool === id); return t ? `${t.lib ? '' : `T${t.tool} `}${ctx.name(t)}` : typeof id === 'string' ? (waits() ? 'a tool of the library' : 'A tool that is not in the library any more') : `T${id}, not in the shop`; };
  function set(next) {
    const q = ctx.now();
    if (!q) return;
    mine = { key: q.key, job: cleanJob(next) };
    if (!q.made) ctx.drawing(mine.job);
    render();
    ctx.changed();
  }
  const add = (t) => { const j = job() || { first: [], only: false }; field.value = ''; set({ ...j, first: [...j.first, t.lib || t.tool] }); field.focus(); };
  function look() {
    const t = ctx.tools(), out = new Set(t.out || []), have = new Set((job() || { first: [] }).first), list = suggest(t.tools.filter((q) => !out.has(q.tool)), ctx.books(), field.value, levelsIn(t), 8 + have.size).filter((q) => !have.has(q.lib || q.tool)).slice(0, 8);
    hits.replaceChildren(...list.map((q) => { const b = el('button', '', `${q.lib ? '' : `T${q.tool} `}${ctx.name(q)}`); b.type = 'button'; b.title = q.comment; b.onclick = () => add(q); return b; }), ...(field.value.trim() && !list.length ? [el('p', 'dim', 'No such tool in the shop')] : []));
    return list;
  }
  function render() {
    const q = ctx.now();
    box.hidden = !q;
    if (!q) { drawn = ''; box.replaceChildren(); return; }
    const j = job(), off = ctx.busy(), t = ctx.tools(), key = JSON.stringify([q.key, q.made, j, off, dirty(), t.version, ctx.books().length]);
    if (key === drawn) return;                    // (somebody may be typing in it)
    drawn = key;
    if (j && waits() && j.first.some((id) => typeof id === 'string')) ctx.ready().then(() => { if (ctx.books().length) render(); });
    const typing = field && field === box.ownerDocument.activeElement ? field.value : null, d = el('details', 'lie job'), head = el('summary', '', 'Tools for this job');
    d.open = open;
    d.ontoggle = () => { open = d.open; if (open) ctx.ready().then(() => { drawn = ''; render(); }); };
    if (j) head.append(el('span', '', `: ${j.first.length > 2 ? `${j.first.length} tools` : j.first.map((id) => (typeof id === 'string' ? nameOf(id) : `T${id}`)).join(', ')}${j.only ? ', nothing else' : ''}`));
    d.append(head);
    if (j) for (const id of j.first) {
      const r = el('div', 'tool'), b = el('button', 'quiet', 'Remove');
      b.type = 'button';
      b.onclick = () => set({ ...j, first: j.first.filter((x) => x !== id) });
      r.append(el('span', '', nameOf(id)), b);
      d.append(r);
    }
    field = el('input');
    Object.assign(field, { autocomplete: 'off', spellcheck: false, placeholder: 'T5, or 1/2 end mill', value: typing || '', oninput: look });
    field.setAttribute('aria-label', 'A tool to use for this job');
    field.onkeydown = (e) => { if (e.key !== 'Enter') return; e.preventDefault(); const first = meant(look(), field.value); if (first) add(first); };
    hits = el('div', 'extras');
    d.append(field, hits);
    if (j) {
      const l = el('label', 'keep'), c = el('input');
      c.type = 'checkbox';
      c.checked = j.only;
      c.onchange = () => set({ ...j, only: c.checked });
      l.append(c, el('span', '', 'Nothing but these. What they can\'t cut is left out and named'));
      d.append(l);
    }
    if (dirty()) { const bar = el('div', 'extras'), b = el('button', 'solid', 'Make it again'); b.type = 'button'; b.disabled = off; b.onclick = () => ctx.make(); bar.append(b); d.append(bar); }
    box.replaceChildren(d);
    if (typing !== null) { look(); field.focus(); }
  }
  /** the tools named and not made with yet, or null (next_waiting.js) */
  const waiting = { get: () => (dirty() ? { job: job() } : null), put(v) { const q = ctx.now(); if (!q || !q.made) return !v; mine = v ? { key: q.key, job: cleanJob(v.job) } : { key: '', job: undefined }; render(); ctx.changed(); return true; } };
  return { render, of, waiting, get job() { return job(); }, get dirty() { return dirty(); }, /** it is made with them now */ made() { mine = { key: '', job: undefined }; } };
}

/** the step under Get ready to cut: [] when there is nothing to load, else [it]. ctx: {load: the planner's, tools, name(T), ticked: what it was ticked for, tick(words), send, info} */
export function loadStep({ load, tools, name, ticked, tick, send }) {
  const plan = loadNow(load, tools), lines = loadWords(plan, name);
  if (!lines.length) return [];
  const changer = plan.rows.some((r) => r.place), tell = lines.join('\n');
  return [{ id: 'load', name: 'Load these tools', done: ticked === tell, tell, act: [changer ? 'They are in' : 'They are here', async () => {
    // (which tool is in which place now: the next program counts on it. The short list stays what it was)
    if (changer && !await send({ action: 'places', in: plan.in, loaded: true })) return;
    tick(changer ? loadWords(loadNow(load, { ...tools, places: { ...tools.places, in: plan.in } }), name).join('\n') : tell);
  }] }];
}
