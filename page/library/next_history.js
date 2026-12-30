// next_history.js - the earlier states of the open part, on the page of the open project (its name leads there): one entry for a part, however often it was made or changed. A press on one looks at it, in the view and beside
// the present one; from there it is taken back, kept with a name, or copied as a new part. Numbered copies from before are offered to be put together. Also tells the service
// what only a page can work out about a new state: what was changed in words, its time, its tools, a small picture. What is kept, and how long: part_history.py.
import { whatChanged, besides, rowWords } from './history_words.js';
import { longTime } from '../../planner/read-program/next_steps.js';
import { dayWords, stamp } from '../run/next_runs.js';
import { shownName } from './program_list.js';

const FEW = 4;               // states that are shown before "All ..."
const WIDE = 320;            // pixels of a small picture
/** a picture of the view, small: a data URL, or '' */
export async function smallPicture(url, doc = document) {
  if (!url) return '';
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const c = doc.createElement('canvas'), k = WIDE / Math.max(1, img.width);
    [c.width, c.height] = [WIDE, Math.max(1, Math.round(img.height * k))];
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const small = c.toDataURL('image/jpeg', 0.7);
    return small.length < 50000 ? small : c.toDataURL('image/jpeg', 0.35);
  } catch { return ''; }
}
const when = (at, now) => { const d = dayWords(at, now).replace(/^on /, ''), t = stamp(at).slice(11); return `${d}, ${t}`; }, up = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const nameOf = (file) => String(file || '').replace(/\.[^.]*$/, '');
const minutes = (m) => (m > 0 ? longTime(m) : '');

/**
 * ctx: {el, get(url), post(url, body), ask(text, yes), say(text), info(text), title(): the open program's file, or '', may(): this page may change something, idle(), showing(): the program list is in front,
 *   leave(): what is typed is safe, or somebody said so, planned(): {minutes, tools: [[number, words]]} of the open program, picture(): of it as cut, '' when it can't be drawn now,
 *   look(program, name): in the view (null: the open one again), open(file), changed(): the program list is another one, later(f, ms), now(): ms, small(url)}
 */
export function createHistory(box, ctx) {
  const { el } = ctx, later = ctx.later || ((f, ms) => setTimeout(f, ms)), small = ctx.small || smallPicture, clockNow = ctx.now || (() => Date.now());
  let v = null, open = 0, more = false, all1 = false, beside = null, form = '', wrong = '', busy = false, no = 0, seen = null, factsNo = 0;
  const cores = new Map(), url = (id, look) => `/api/history/state?name=${encodeURIComponent(v ? v.file : '')}&id=${id}${look ? '&look=1' : ''}`;
  const row = (id) => (v ? v.states.find((s) => s.id === id) : null), date = (id) => { const s = row(id); return s ? when(s.at, clockNow()) : ''; };
  const button = (cls, text, act, title = '') => { const b = el('button', cls, text); b.type = 'button'; if (title) b.title = title; b.disabled = busy; b.onclick = act; return b; };

  async function load() {
    const mine = (no += 1), got = await ctx.get('/api/history?pics=1');
    if (mine !== no) return;
    if (!v || v.file !== got.file) { [open, more, all1, beside, form, wrong] = [0, false, false, null, '', '']; cores.clear(); }
    v = got;
    if (open && !row(open)) open = 0;
    render();
  }
  /** what one is made of */
  async function core(id) {
    const s = row(id), key = `${v.file} ${id}`;
    if (!cores.has(key)) { const got = await ctx.get(url(id, false)); if (!got.ok) return null; cores.set(key, { ...got, mark: (s || {}).mark, how: (s || {}).how }); }
    return cores.get(key);
  }
  async function look(id) {
    if (open === id) { shut(); return; }
    [open, beside, form, wrong] = [id, null, '', ''];
    render();
    const of = v, now = v.now;
    if (id === now) { ctx.look(null); return; }
    const [got, mine] = await Promise.all([ctx.get(url(id, true)), now ? core(now) : null]);
    if (open !== id || v.file !== of.file) return;
    if (!got.ok) { wrong = got.error; render(); return; }
    const s = row(id), n = row(now);
    if (mine && s) beside = besides({ ...got, mark: s.mark }, mine, s.tools, n && n.tools);
    if (got.look && got.look.ok) ctx.look(got.look, `${v.name}, ${date(id)}`); else wrong = 'This one can\'t be shown in the view';
    render();
  }
  function shut() { if (!open) return; [open, beside, form, wrong] = [0, null, '', '']; ctx.look(null); render(); }
  async function send(body, done) {
    if (busy) return;
    busy = true;
    wrong = '';
    render();
    const r = await ctx.post('/api/history', { name: v.file, ...body });
    busy = false;
    if (!r.ok) { wrong = r.message || 'That did not work'; render(); return; }
    form = '';
    if (r.message) ctx.info(r.message);
    if (done) await done(r);
    await load();
    if (ctx.changed) ctx.changed();
  }
  async function back(id) {
    if (!ctx.idle()) { wrong = 'A program is running: do this when it has ended'; render(); return; }
    if (!await ctx.leave()) return;
    shut();
    await send({ action: 'back', id });
  }
  /** one line to type in: a name to keep it by, or that of the new part */
  function line(label, value, yes, act) {
    const f = el('form', 'bar'), q = el('input'), b = el('button', 'solid', yes);
    Object.assign(q, { value, autocomplete: 'off', spellcheck: false, maxLength: 60 });
    q.setAttribute('aria-label', label);
    b.disabled = busy;
    f.append(q, b);
    f.onsubmit = (e) => { e.preventDefault(); act(q.value.trim()); };
    b.type = 'submit';
    q.onkeydown = (e) => { if (e.key === 'Escape') { e.stopPropagation(); form = ''; render(); } };
    later(() => { if (q.isConnected !== false) { q.focus(); q.select(); } }, 0);
    return f;
  }
  const picture = (s, name) => { const d = el('div', 'st-pic'); if (s && s.pic) { const i = el('img'); i.src = s.pic; i.alt = ''; d.append(i); } if (name) d.append(el('span', '', name)); return d; };
  const facts = (s) => [minutes(s.minutes), s.tools ? `${s.tools.length} tool${s.tools.length === 1 ? '' : 's'}` : ''].filter(Boolean).join(', ');
  function opened(s) {
    const d = el('div', 'st-open'), n = row(v.now), mine = s.id === v.now;
    if (!mine) {
      const pair = el('div', 'st-pair');
      pair.append(picture(s, ['Then', facts(s)].filter(Boolean).join(': ')), picture(n, ['Now', n ? facts(n) : ''].filter(Boolean).join(': ')));
      d.append(pair);
      if (beside) {
        const p = (head, list) => { if (list.length) { const q = el('p'); q.append(el('b', '', `${head} `), list.join(', ')); d.append(q); } };
        p('Changed since then:', beside.words);
        p('Tools only then:', beside.tools.then); p('Tools only now:', beside.tools.now);
        p('Cuts only then:', beside.cuts.then); p('Cuts only now:', beside.cuts.now);
      } else if (!wrong) d.append(el('p', 'dim', 'Looking at it'));
    }
    if (wrong) d.append(el('p', 'verdict bad', wrong));
    if (!ctx.may()) return d;
    if (form === 'keep') d.append(line('What it is called', s.called || 'Cut, and good', 'Keep it', (t) => send({ action: 'keep', id: s.id, called: t })));
    else if (form === 'copy') d.append(line('The name of the new part', `${v.name.slice(0, 36)}_NEW`, 'Copy it', (t) => send({ action: 'copy', id: s.id, as: t.replace(/[^A-Za-z0-9_-]+/g, '_') }, (r) => ctx.open(r.name))));
    else {
      const bar = el('div', 'extras');
      if (!mine) bar.append(button('solid', 'Go back to this one', () => back(s.id), 'It is the program again. How it is now stays in this list'));
      bar.append(s.lock ? button('quiet', 'Unlock', () => send({ action: 'let', id: s.id }), 'It may be let go when there is no more room') : button(mine ? '' : 'quiet', 'Keep it', () => { form = 'keep'; render(); }, 'With a name, and never let go'),
        button('quiet', 'Copy as a new part', () => { form = 'copy'; render(); }));
      d.append(bar);
    }
    return d;
  }
  function render() {
    box.hidden = !v || !v.on || !v.name || (!v.states.length && !v.copies.length && !v.waits);
    if (box.hidden) { box.replaceChildren(); return; }
    const out = [], head = el('div', 'st-head'), n = v.states.length;
    head.append(el('b', '', shownName(v.name)), el('span', 'dim', n ? `${n} state${n === 1 ? '' : 's'}, the newest first` : ''));
    out.push(head);
    if (v.waits) out.push(el('p', 'verdict bad', 'Changes are set up for it and not made yet'));
    // (on a phone, and with only the state that is open, the list of programs is what somebody came for)
    if (!all1 && !open && n && ctx.brief && ctx.brief(n)) { head.lastChild.replaceWith(button('quiet', n > 1 ? `${n} earlier states` : 'Keep or copy it', () => { all1 = true; render(); })); if (!v.copies.length) { box.replaceChildren(...out); return; } }
    if (v.copies.length && ctx.may()) {
      const names = v.copies.map((c) => c.name), d = el('div', 'st-copies');
      d.append(el('p', '', `${names.length > 3 ? `${names.length} numbered copies` : names.join(', ')} ${names.length > 1 ? 'are copies' : 'is a copy'} of this part from before.`), button('', 'Put together', async () => {
        if (await ctx.ask(`${names.join(', ')}: ${names.length > 1 ? 'they become' : 'it becomes'} earlier states of ${v.name} and ${names.length > 1 ? 'leave' : 'leaves'} the library. ${v.name} stays as it is now`, 'Put together')) await send({ action: 'together', with: v.copies.map((c) => c.file) });
      }));
      if (wrong && !open) d.append(el('p', 'verdict bad', wrong));
      out.push(d);
    }
    const some = more ? v.states : v.states.filter((s, i) => i < FEW || s.id === v.now || s.id === open || (s.lock && i < FEW + 2));
    for (const s of some) {
      const b = el('button', `file st${s.id === open ? ' sel' : ''}`), words = el('div', 'st-words'), first = el('div', 'row'), tags = [s.id === v.now ? 'now' : '', s.ran ? (s.sim ? 'run on the simulator' : 'cut') : '', s.lock ? 'kept' : ''].filter(Boolean).join(', ');
      b.type = 'button';
      first.append(el('div', '', s.called || up(when(s.at, clockNow()))), el('em', '', tags));
      words.append(first, el('span', 'st-what', rowWords(s, date)), el('span', '', [s.called ? up(when(s.at, clockNow())) : '', facts(s)].filter(Boolean).join(', ')));
      b.append(picture(s), words);
      b.setAttribute('aria-expanded', String(s.id === open));
      b.onclick = () => look(s.id);
      out.push(b);
      if (s.id === open) out.push(opened(s));
    }
    if (some.length < n) out.push(button('quiet', `All ${n} states`, () => { more = true; render(); })); else if (more && n > FEW) out.push(button('quiet', 'Fewer', () => { more = false; render(); }));
    if (v.gone) out.push(el('p', 'dim', `${v.gone} older one${v.gone === 1 ? ' was' : 's were'} let go to make room. Kept ones never are`));
    if (v.room && v.room.used > v.room.most) out.push(el('p', 'verdict bad', 'There is no more room for earlier states: unlock some that are kept'));
    box.replaceChildren(...out);
  }

  /** The open program has arrived: what is new about it is worked out once and told to the service */
  async function arrived() {
    const mine = (factsNo += 1), title = ctx.title();
    if (!title || !ctx.may()) return;
    const got = await ctx.get(`/api/history?name=${encodeURIComponent(title)}`), s = got.on && got.states.find((q) => q.id === got.now), live = () => mine === factsNo && ctx.title() === title;
    if (!s || !live()) return;
    const state = async (id) => { const c = await ctx.get(`/api/history/state?name=${encodeURIComponent(title)}&id=${id}`), r = got.states.find((q) => q.id === id); return c.ok ? { ...c, mark: r.mark, how: r.how } : null; };
    const body = {}, prev = got.states.find((q) => q.id === s.after);
    if (!s.what && prev && s.how !== 'back') { const [a, b] = [await state(prev.id), await state(s.id)]; if (a && b) body.what = whatChanged(a, b); }
    const plan = ctx.planned();
    if (s.minutes === undefined && plan.minutes > 0) body.minutes = plan.minutes;
    if (!s.tools && plan.tools.length) body.tools = plan.tools;
    if (!live()) return;
    if (Object.keys(body).length) await ctx.post('/api/history', { action: 'facts', name: title, id: s.id, ...body });
    // (the cut has to be worked out before it can be drawn)
    const draw = async (left) => {
      if (!live()) return;
      const pic = await small(await ctx.picture());
      if (!live()) return;
      if (pic) await ctx.post('/api/history', { action: 'facts', name: title, id: s.id, pic }); else if (left) later(() => draw(left - 1), 2500);
    };
    if (!s.seen) later(() => draw(24), 1500);
  }
  return {
    load, render, arrived, shut,
    /** version: of all that is kept */
    onVersion(version) { if (version === seen) return; const first = seen === null; seen = version; if (!first && ctx.showing() && !busy) load(); },
    /** what a row of the program list says of earlier states */
    said: (f) => { const h = f.history || {}; return [h.waits ? 'changes not made yet' : '', h.states > 1 ? `${h.states} states` : ''].filter(Boolean).join(', '); },
    get open() { return !!open; },
  };
}
