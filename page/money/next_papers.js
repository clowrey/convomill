// next_papers.js - "Quotes and invoices", from the menu and from Price: the list of them, one that is being written, and one that is finished. The service keeps them and
// works out every sum, number and date (papers.py); a part's price comes from quote_parts.js; what is printed is paper_html.js. While one is written every field is
// kept when it is left. Finished, it stays as it is, and from a quote come today's jobs and the invoice. Nothing is sent anywhere from here: it is printed or saved.
// Nothing has to be typed for that: what nobody has said stands there in grey, as it will be on the paper (usual.js), and what is typed takes its place.
import { money, numberIn, previewOf, withUsual } from './next_price.js';
import { byHand, centsIn, centsText, itemOf, madeUp, numbersIn, ownLines, partOf, priced, setupOf, withNumbers } from './quote_parts.js';
import { amount, dayWords, fileOf, listCsv, nameOf, paperCsv, paperHtml, partName, standing, taxWords, whoOf } from './paper_html.js';
import { usual } from '../../planner/usual.js';
import { askTill } from '../link.js';
import { shownName } from '../library/program_list.js';

/** a picture made smaller: a data: address -> another one, or '' */
export function shrink(url, w, h, type = 'image/jpeg') {
  return new Promise((done) => {
    const i = new Image();
    i.onload = () => {
      try {
        const iw = i.naturalWidth || w, ih = i.naturalHeight || h, k = Math.min(1, w / iw, h / ih), c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(iw * k));
        c.height = Math.max(1, Math.round(ih * k));
        c.getContext('2d').drawImage(i, 0, 0, c.width, c.height);
        done(c.toDataURL(type, 0.85));
      } catch { done(''); }
    };
    i.onerror = () => done('');
    i.src = url;
  });
}
const dayNow = () => { const d = new Date(), two = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };

/**
 * ctx: {el, get(url), post(url, body), say, info, ask(question, yes): Promise, show(): its page, price(): what the shop said of its prices, machine(): of the Tools page, real(minutes, mark), tools(work, material): as Price has them (next_price.js), ready(): Promise of all that a price goes by, false: it did not come; here(): the open program, {name: its file, size, picture()}, or
 *  null, sheet({title, file, html(inside)}): a page to look at and print, shown(that): it is still there, save(name, text, type), changed(): today's jobs are other ones, dayList: false: that list is hidden; item(): the open part as Price has it, or null; toPrice(): to where the shop says what an hour costs; today(), shrink(): only for tests}
 */
export function createPapers(box, ctx) {
  const { el } = ctx, today = () => (ctx.today ? ctx.today() : dayNow()), small = ctx.shrink || shrink, doc = box.ownerDocument;
  const head0 = doc.querySelector('head');
  if (head0) { const css = el('link'); css.rel = 'stylesheet'; css.href = new URL('./next_papers.css', import.meta.url); head0.append(css); }
  let all = null, cur = null, wrong = '';                     // the service's last answer; the paper that is open; why there is none
  let coming = null, find = '', kind = '';  // a part that waits to be put on one
  let no = 0, saving = null, unsent = false, again = false, whole = false, beginning = false, look = null, programs = null, picking = false, rows = null;
  const opened = new Set();                                   // boxes that somebody has opened

  // ------------------------------------------------------------------ the service
  function took(r) {
    if (!r || !Array.isArray(r.papers)) return;
    all = r;
    wrong = '';
  }
  async function load(id = cur ? cur.id : 0) {
    if (saving) await saving;
    const mine = (no += 1), r = await ctx.get(`/api/papers?id=${id}&today=${today()}`).catch(() => ({ ok: false, message: 'Quotes and invoices are there after the login' }));
    if (mine !== no) return;
    if (r.ok) { took(r); cur = r.paper; } else { all = null; cur = null; wrong = r.message; }
    render();
  }
  /** something is done to the open paper, or a new one is made; what comes back is open */
  async function act(body) {
    if (saving && !(await saving)) return false;
    // (typed while the service could not be reached: that is kept first, or nothing is done with the paper)
    if (unsent && cur && cur.state === 'draft' && body.action !== 'drop' && !(await save())) return false;
    unsent = false;
    no += 1;
    const r = await ctx.post('/api/papers', { ...(cur && !['new', 'head'].includes(body.action) ? { id: cur.id, rev: cur.rev } : {}), today: today(), ...body });
    took(r);
    if (!r.ok) ctx.say(r.message || 'That did not work'); else if (r.message) ctx.info(r.message);
    if (saving) { whole = true; return r.ok; }                  // (something was typed meanwhile: that is kept first, and shown with it)
    if (Array.isArray(r.papers)) cur = r.paper;
    render();
    return r.ok;
  }
  /** what is written is kept: one request at a time, and the last state of it. all of it: the answer is what is shown then, not only its sums */
  function save(redraw = false) {
    again = true;
    whole ||= redraw;
    saving ||= (async () => {
      let ok = true;
      while (again && cur) {
        again = false;
        no += 1;
        const r = await ctx.post('/api/papers', { action: 'save', id: cur.id, rev: cur.rev, body: cur.body, today: today() });
        took(r);
        ok = r.ok;
        unsent = !r.paper;
        if (!r.ok) { ctx.say(r.message); again = false; if (r.paper) { cur = r.paper; whole = true; } break; }
        if (again) cur.rev = r.paper.rev; else if (whole) cur = r.paper; else { for (const k of ['rev', 'sums', 'date', 'until', 'open', 'sample', 'who']) cur[k] = r.paper[k]; }
      }
      saving = null;
      if (whole) { whole = false; render(); } else drawSums();
      return ok;
    })();
    return saving;
  }
  const change = (fn) => { fn(cur.body); return save(true); };
  /** a new one has the open program on it already, else a part to type over: so there is something to look at */
  async function begin(kind1) {
    if (beginning) return false;
    beginning = true;
    try {
      if (!(await sure())) return false;
      const h = ctx.here(), part = (h && h.name && await openPart(h)) || hand();
      return await act({ action: 'new', kind: kind1, body: { sign: (ctx.price() || {}).sign || '$', parts: [part] } });
    } finally { beginning = false; }
  }
  /** a price that is not worked out from all it takes would stay on the paper: so it is waited for */
  async function sure() {
    const slow = setTimeout(() => ctx.info('One moment: what the price goes by is on its way'), 1000), ok = !ctx.ready || await ctx.ready();
    clearTimeout(slow);
    if (!ok) ctx.say('The tools and prices of this shop have not arrived yet: try it again in a moment');
    return ok;
  }
  /** the open program, at the price that Price says */
  const openPart = async (h) => { const item = ctx.item && ctx.item(); return item ? partOf(await seen(item, h)) : partFrom(h.name); };
  const hand = () => partOf({ one: byHand(ctx.price()) });

  // ------------------------------------------------------------------ parts
  /** a program of the list as a part; null: it can't be */
  async function partFrom(name) {
    if (!(await sure())) return null;
    const got = await ctx.get(`/api/papers?program=${encodeURIComponent(name)}`).catch(() => ({ ok: false, message: 'No connection to the machine service' }));
    if (!got.ok) { ctx.say(got.message); return null; }
    const previews = [], until = Date.now() + 5000;
    // (one that is lost on its way is no program that can't be read)
    for (const q of got.sides) previews.push(await askTill(() => ctx.get(previewOf(q.file)), (r) => !!r, () => Date.now() < until));
    if (previews.includes(null)) { ctx.say('No connection to the machine service'); return null; }
    const { item, unread } = itemOf(got, previews, ctx.price(), { machine: ctx.machine(), real: ctx.real, tools: ctx.tools }), h = ctx.here();
    if (unread.length) ctx.say(`${unread.join(' and ')} can't be read: type its price`);
    return partOf(await seen(item, h && got.sides.some((q) => q.file === h.name) ? h : null));
  }
  /** with the size and the picture of the open program */
  const seen = async (own, h) => { const item = { ...own, name: shownName(own.name) }; return h ? { ...item, size: h.size || '', picture: await small(await h.picture() || '', 480, 360).catch(() => '') } : item; };
  /** from Price: the open part goes on a quote, on one that is not finished yet if there is one */
  async function add(item) {
    if (saving) await saving;
    if (!(await sure())) return;
    const part = partOf(await seen((ctx.item && ctx.item()) || item, ctx.here())), r = await ctx.get(`/api/papers?today=${today()}`).catch(() => null);
    if (!r || !r.ok) { ctx.say((r && r.message) || 'Quotes and invoices are there after the login'); return; }
    took(r);
    cur = null;
    if (r.papers.some((p) => p.state === 'draft' && p.kind === 'quote' && p.sign === item.sign)) coming = part;
    else if (!(await act({ action: 'new', kind: 'quote', body: { sign: item.sign, parts: [part] } }))) return;
    ctx.show();
  }

  // ------------------------------------------------------------------ pieces of the page
  const button = (text, on, title = '', cls = '') => { const b = el('button', cls, text); b.type = 'button'; if (title) b.title = title; b.onclick = on; return b; };
  const bar = (...some) => { const b = el('div', 'extras'); b.append(...some.filter(Boolean)); return b; };
  const say = (text, cls = 'dim') => el('p', cls, text);
  /** keep(text) false: it can't be read, and is not kept */
  function input(id, label, value, keep, { type = 'text', hint = '', rows: high = 0, dec = false, made = false } = {}) {
    const q = el(high ? 'textarea' : 'input');
    if (high) q.rows = high; else q.setAttribute('type', type);
    Object.assign(q, { value: value ?? '', autocomplete: 'off', placeholder: hint });
    if (dec) q.inputMode = 'decimal';
    if (made) { q.className = 'usual'; q.onfocus = () => { if (q.select && type === 'text') q.select(); }; q.oninput = () => q.classList.remove('usual'); }
    q.dataset.id = id;
    q.setAttribute('aria-label', label);
    q.onchange = () => { q.dataset.was = q.value; const bad = keep(q.value.trim()) === false; q.classList.toggle('bad', bad); if (bad) ctx.say(`${label}: that can't be read`); };
    q.onkeydown = (e) => { if (e.key === 'Enter' && !high) { e.preventDefault(); q.blur(); } };
    return q;
  }
  const field = (id, label, value, keep, how) => { const l = el('label', 'two'); l.append(el('span', 'lbl', label), input(id, label, value, keep, how)); return l; };
  /** a box that stays as open as somebody has left it */
  function fold(id, title, ...inside) {
    const d = el('details', 'lie'), s = el('summary', '', title);
    d.open = opened.has(id);
    d.ontoggle = () => { if (d.open) opened.add(id); else opened.delete(id); };
    d.append(s, ...inside.filter(Boolean));
    return d;
  }
  const NONE = { hint: 'none' };                              // (nothing is on the paper for it, and that is right)
  const percentIn = (t) => { const v = numberIn(t); return v === null ? null : v >= 0 && v <= 100 ? v : NaN; };
  const table = (list, cls) => { const t = el('table', cls); for (const [k, v] of list) { const r = el('tr'); r.append(el('td', '', k), el('td', '', v)); t.append(r); } return t; };

  // ------------------------------------------------------------------ one that is being written
  function partBox(p, i) {
    const b = el('div', 'paper-part'), set = (k) => (v) => { p[k] = v; save(); }, sign = cur.body.sign, top = el('div', 'paper-top'), pic = p.picture && cur.pictures[p.picture];
    if (pic) { const img = el('img'); img.src = pic; img.alt = ''; top.append(img); }
    top.append(input(`p${i}-name`, 'What it is', p.name, set('name'), { hint: partName(i) }), button('Take out', () => change((d) => d.parts.splice(i, 1)), 'Off this paper', 'quiet'));
    b.append(top, field(`p${i}-size`, 'Size', p.size, set('size'), NONE), field(`p${i}-material`, 'Material', p.material, set('material'), NONE), field(`p${i}-note`, 'Note', p.note, set('note'), { rows: 1, ...NONE }));
    b.append(field(`p${i}-many`, 'How many', p.steps.map((s) => s.many).join(', '), (t) => { const list = numbersIn(t); if (!list) return false; change(() => withNumbers(p, list)); return true; }, { hint: '1, 10, 50' }));
    const steps = el('div', 'paper-steps');
    p.steps.forEach((s, k) => {
      const r = el('label', 'paper-step');
      if (p.steps.length > 1) {
        const o = el('input');
        o.setAttribute('type', 'radio');
        o.setAttribute('name', `pick-${i}`);
        o.checked = p.pick === k;
        o.title = 'This number counts in the sum';
        o.setAttribute('aria-label', `${s.many} count in the sum`);
        o.onchange = () => change(() => { p.pick = k; });
        r.append(o);
      }
      r.append(el('span', '', `${s.many} at`), input(`p${i}-one${k}`, `What one costs, of ${s.many}`, centsText(s.one), (t) => { const c = centsIn(t); if (Number.isNaN(c)) return false; if (c === s.one) return true; Object.assign(s, { one: c, hand: c !== null }); if (c === null) { if (p.own) priced(p); else if (!p.program) s.one = byHand(ctx.price()); } return change(() => {}); }, { dec: true, hint: '0.00', made: madeUp(p, s) }), el('span', '', 'each'));
      steps.append(r);
    });
    b.append(steps);
    if (p.steps.some((s) => madeUp(p, s))) b.append(say('An hour of the shop, until you type a price.'));
    const once = p.own ? setupOf(p.own) : 0;
    if (p.own && once) {
      const l = el('label', 'keep'), q = el('input');
      q.setAttribute('type', 'checkbox');
      q.checked = p.setup > 0;
      q.dataset.id = `p${i}-apart`;
      q.onchange = () => change(() => { p.setup = p.setup > 0 ? 0 : once; priced(p); });
      l.append(q, 'Set-up once, on a line of its own');
      b.append(l);
    }
    if (p.setup > 0 || !once) b.append(field(`p${i}-setup`, 'Set-up, once', p.setup ? centsText(p.setup) : '', (t) => { const c = centsIn(t); if (Number.isNaN(c)) return false; change(() => { const was = p.setup > 0; p.setup = c || 0; if (was !== p.setup > 0) priced(p); }); return true; }, { dec: true, hint: 'none' }));
    if (p.own || p.program) b.append(ownBox(p, i, p.steps[p.pick], sign));
    return b;
  }
  /** the shop's costs on what is printed, or only here. It changes no price, so a finished one can still have it, or not */
  function breakdownBox() {
    const l = el('label', 'keep'), q = el('input'), b = cur.body, out = [l];
    q.setAttribute('type', 'checkbox');
    q.checked = !!b.breakdown;
    q.dataset.id = 'breakdown';
    // (on a finished one: until the service has answered, and it is drawn anew with what is so then)
    q.onchange = () => { if (cur.state === 'draft') { change((d) => { d.breakdown = q.checked; }); return; } q.disabled = true; act({ action: 'breakdown', on: q.checked }); };
    l.title = 'Below each part: set-up, cutting, tools, material and what is put on top';
    l.append(q, `Show the cost breakdown on the ${cur.kind}`);
    if (b.breakdown && b.parts.some((p) => !p.own)) out.push(say('A part without a program has none: only its price.'));
    return out;
  }
  /** what is made of what: only here, unless the paper is to show it */
  function ownBox(p, i, at, sign) {
    const on = !!cur.body.breakdown, shown = p.steps[p.pick], inside = [say(!on ? `This is not on the ${cur.kind}.` : at === shown ? `The ${cur.kind} shows this too.` : `The ${cur.kind} shows it for ${shown.many}, not for the ${at.many} they take.`)];
    if (p.own && at) inside.push(table(ownLines(p.own, at, p.setup, sign), 'price-of'), ...(p.own.guess ? [say(`What ${p.material || 'the material'} costs is the usual number: put in what you pay under Price.`)] : []));
    if (p.program && cur.state === 'draft') inside.push(bar(button('Reckon again', async () => {
      const id = cur.id, h = ctx.here(), n = await (h && h.name === p.program ? openPart(h) : partFrom(p.program));
      if (n && n.own && cur && cur.id === id) change(() => { p.own = n.own; for (const s of p.steps) s.hand = false; if (p.setup > 0) p.setup = setupOf(p.own) || p.setup; priced(p); });
    }, 'With the program and your prices as they are today')));
    return fold(`own${i}`, on ? 'Cost breakdown' : 'Only for the shop', ...inside);
  }
  function extraBox(x, i) {
    const r = el('div', 'paper-extra'), s = el('select');
    s.setAttribute('aria-label', 'More or less');
    for (const [v, t] of [['', 'Extra'], ['1', 'Discount']]) { const o = el('option', '', t); o.value = v; s.append(o); }
    s.value = x.less ? '1' : '';
    s.onchange = () => { x.less = s.value === '1'; save(); };
    r.append(s, input(`x${i}-text`, 'What it is for', x.text, (v) => { x.text = v; save(); }, { hint: x.less ? 'Discount' : 'Extra' }), input(`x${i}-sum`, 'How much: an amount, or 5 %', x.percent === null ? centsText(x.sum) : `${x.percent} %`, (t) => {
      const percent = /%\s*$/.test(t) ? percentIn(t) : null, sum = percent === null ? centsIn(t) : null;
      if (Number.isNaN(percent) || Number.isNaN(sum)) return false;
      Object.assign(x, { percent, sum });
      save();
      return true;
    }, { hint: '25.00 or 5 %' }), button('\u00d7', () => change((d) => d.extras.splice(i, 1)), 'Take this line out', 'quiet'));
    return r;
  }
  const sumBox = el('div', 'paper-sums');
  function drawSums() {
    if (!cur) return;
    const { sums: s, body: b } = cur, m = (c) => amount(c, b.sign);
    sumBox.replaceChildren(table([...(s.tax === null ? [] : [['Sum', m(s.net)], [taxWords(b.tax_name, b.tax_rate), m(s.tax)]]), ['Total', m(s.total)]], 'price-of'), say([dayWords(cur.date), cur.until && `${cur.kind === 'invoice' ? 'due' : 'valid until'} ${dayWords(cur.until)}`].filter(Boolean).join(', ')));
    // (the dates that nobody has typed go along with those that somebody has)
    for (const k of ['date', 'until']) { const q = [...box.querySelectorAll('[data-id]')].find((e) => e.dataset.id === k); if (q && !b[k] && doc.activeElement !== q) { q.value = cur[k]; q.dataset.was = q.value; q.classList.toggle('usual', true); } }
    drawMade();
    if (look && look.id === cur.id && ctx.shown(look.own)) show(false);
  }
  const dateIn = (k) => (v) => { cur.body[k] = v; save(); }, dated = (k) => ({ type: 'date', made: !cur.body[k] });
  function pickBox() {
    const d = el('div', 'paper-pick'), list = el('div'), draw = (t) => {
      const some = (programs || []).filter((n) => n.toLowerCase().includes(t.toLowerCase()));
      list.replaceChildren(...some.slice(0, 30).map((n) => button(shownName(n), () => addProgram(n), '', 'quiet')), ...(some.length > 30 ? [say(`and ${some.length - 30} more: type a part of the name`)] : some.length ? [] : [say('No program is called that')]));
    }, q = el('input');
    Object.assign(q, { placeholder: 'Find a program', autocomplete: 'off' });
    q.setAttribute('aria-label', 'Find a program');
    q.dataset.id = 'pick';
    q.oninput = () => draw(q.value.trim());
    draw('');
    d.append(q, list);
    return d;
  }
  const addOpen = (h) => addProgram(h.name, () => openPart(h));
  async function addProgram(name, get = () => partFrom(name)) {
    const id = cur.id, p = await get();
    picking = false;
    if (p && cur && cur.id === id) await change((d) => d.parts.push(p)); else render();
  }
  function draftBox() {
    const b = cur.body, c = b.customer, invoice = cur.kind === 'invoice', h = ctx.here(), who = (k) => (v) => { c[k] = v; save(); }, names = el('datalist');
    names.setAttribute('id', 'paper-customers');
    for (const q of all.customers) { const o = el('option'); o.value = q.name; names.append(o); }
    const name = field('c-name', 'Customer', c.name, (v) => {
      const known = all.customers.find((q) => q.name.toLowerCase() === v.toLowerCase()), was = all.customers.find((q) => q.name === c.name), own = c.address && !(was && was.address === c.address);
      c.name = v;
      if (known && !own) change((d) => { d.customer = { ...known }; }); else save();
    }, { hint: cur.who });
    name.querySelector('input').setAttribute('list', 'paper-customers');
    return [
      say(`Nothing is sent by itself. Finished, it gets its number and its date and stays as it is: then print it, or save it as a PDF.`),
      names, name, field('c-address', 'Address', c.address, who('address'), { rows: 3, ...NONE }), field('c-tax', 'Their tax number', c.tax_no, who('tax_no'), NONE), field('ref', 'Their reference', b.ref, (v) => { b.ref = v; save(); }, NONE),
      el('h3', '', 'Parts'), ...b.parts.map(partBox),
      bar(h && h.name ? button(`Add ${shownName(h.name)}`, () => addOpen(h), 'The open program, with its picture') : null, button('Add a program', async () => {
        picking = !picking;
        if (picking) programs = ((await ctx.get('/api/catalog').catch(() => ({}))).items || []).filter((f) => !(f.origin || {}).other_side).map((f) => f.name);
        render();
      }, 'Another part of the library'), button('Add by hand', () => change((d) => d.parts.push(hand())), 'Something without a program')),
      ...(picking ? [pickBox()] : []), ...(b.parts.length ? breakdownBox() : []),
      el('h3', '', 'Extras and discounts'), ...b.extras.map(extraBox), bar(button('Add a line', () => change((d) => d.extras.push({ text: '', less: false, sum: null, percent: null })), 'Shipping, deburring, a discount')),
      el('h3', '', 'Tax and dates'), field('tax-name', 'Tax is called', b.tax_name, (v) => { b.tax_name = v; save(); }, { hint: usual('paper', 'tax_name') }), field('tax-rate', 'Tax, %', b.tax_rate ?? '', (t) => { const v = percentIn(t.replace(/%$/, '')); if (Number.isNaN(v)) return false; b.tax_rate = v; save(); return true; }, { dec: true, hint: String(usual('paper', 'tax_rate')) }),
      field('sign', 'Currency', b.sign, (v) => { if (/\d/.test(v) || v.length > 6) return false; b.sign = v || '$'; return change(() => {}); }),
      field('date', 'Date', b.date || cur.date, dateIn('date'), dated('date')), field('until', invoice ? 'Due' : 'Valid until', b.until || cur.until, dateIn('until'), dated('until')),
      field('text', 'A word to them', b.text, (v) => { b.text = v; save(); }, { rows: 3, ...NONE }),
      sumBox, madeBox,
      bar(button('Finish it', finish, 'It gets its number, and can\'t be changed after that', 'solid'), button('Look at it', () => show(true), 'As it will be printed'), button('Throw it away', async () => { if (await ctx.ask('Throw this away? It has no number yet, so none will be missing.', 'THROW IT AWAY')) act({ action: 'drop' }); }, '', 'quiet')),
      shopBox(),
    ];
  }
  /** said once: what on it is made up, each with the way to the shop's own */
  const madeBox = el('div', 'paper-made');
  function drawMade() {
    const usual1 = withUsual(ctx.price()), list = [];
    if (cur.sample) list.push(sampleLine());
    if (cur.state === 'draft' && usual1.assumed.length && cur.body.parts.some((p) => p.own || p.steps.some((s) => madeUp(p, s)))) {
      const p = say(`By usual numbers: ${money(Math.round(usual1.hour * 100), cur.body.sign)} an hour. `);
      if (ctx.toPrice) p.append(button('Change', () => ctx.toPrice(), 'What an hour and the material cost here', 'quiet'));
      list.push(p);
    }
    madeBox.replaceChildren(...list);
  }
  function sampleLine() {
    const id = all.head.name ? 'c-name' : 'h-name', p = say(`${cur.sample}. `, 'dim');
    p.append(button('Do that', () => { if (id === 'h-name') { opened.add('shop'); render(); } const q = [...box.querySelectorAll('[data-id]')].find((e) => e.dataset.id === id); if (q) { q.focus(); if (q.scrollIntoView) q.scrollIntoView({ block: 'center' }); } }, '', 'quiet'));
    return p;
  }
  async function finish() {
    if (box.querySelector('input.bad')) { ctx.say('Something on it can\'t be read: it is marked'); return; }
    if (await act({ action: 'finish' })) show(true);
  }
  /** as it is printed, over the 3D view. now: also when it is not there yet */
  function show(now) {
    const p = cur;
    if (!now && !(look && ctx.shown(look.own))) return;
    look = { id: p.id, own: { title: nameOf(p), file: `${fileOf(p)}.html`, html: (inside) => paperHtml(p, inside) } };
    ctx.sheet(look.own);
  }

  // ------------------------------------------------------------------ one that is finished
  function finishedBox() {
    const b = cur.body, m = (c) => amount(c, b.sign), quote = cur.kind === 'quote', out = [], from = all.papers.find((p) => p.id === cur.from);
    out.push(say(whoOf(cur), 'paper-who'), say([dayWords(cur.date), cur.until && `${quote ? 'valid until' : 'due'} ${dayWords(cur.until)}`, b.ref].filter(Boolean).join(', ')));
    out.push(bar(button('Print or save as PDF', () => show(true), 'Opens the page. Its Print makes a PDF as well: choose that instead of a printer', 'solid'), button('CSV', () => ctx.save(`${fileOf(cur)}.csv`, paperCsv(cur), 'text/csv'), 'Its lines for a bookkeeping program'), button('Copy as a new one', () => act({ action: 'copy' }), 'The same again, not finished, to change'), cur.sample ? button('Throw it away', async () => { if (await ctx.ask('Throw this sample away? It has no number of your own row.', 'THROW IT AWAY')) act({ action: 'drop' }); }, '', 'quiet') : null), madeBox);
    b.parts.forEach((p, i) => {
      const at = p.steps[cur.chosen[i]], d = el('div', 'paper-part');
      d.append(el('b', '', p.name));
      if (quote && p.steps.length > 1 && !cur.ordered.includes(i)) {
        const l = el('label', 'two'), s = el('select');
        p.steps.forEach((q, k) => { const o = el('option', '', `${q.many} at ${money(q.one, b.sign)} each`); o.value = String(k); s.append(o); });
        s.value = String(cur.chosen[i]);
        s.dataset.id = `take${i}`;
        s.setAttribute('aria-label', `How many of ${p.name} they take`);
        s.onchange = () => act({ action: 'choose', chosen: cur.chosen.map((c, k) => (k === i ? Number(s.value) : c)) });
        l.append(el('span', 'lbl', 'They take'), s);
        d.append(l);
      } else d.append(say(`${at.many} at ${money(at.one, b.sign)} each${p.setup ? `, and ${money(p.setup, b.sign)} once for the set-up` : ''}${cur.ordered.includes(i) && ctx.dayList !== false ? '. On today\'s jobs' : ''}`));
      if (p.own) d.append(ownBox(p, i, at, b.sign));
      out.push(d);
    });
    if (b.parts.some((p) => p.own)) out.push(...breakdownBox());
    drawSums();
    out.push(sumBox);
    if (quote) {
      const seg = el('div', 'seg');
      for (const [to, text] of [['sent', 'Sent'], ['accepted', 'Accepted'], ['declined', 'Not wanted']]) { const q = button(text, () => { if (cur.state !== to) act({ action: 'state', to }); }, '', cur.state === to ? 'on' : ''); q.setAttribute('aria-pressed', String(cur.state === to)); seg.append(q); }
      const live = cur.invoices.filter((q) => q.state !== 'cancelled'), some = ctx.dayList !== false && b.parts.some((p, i) => p.program && !cur.ordered.includes(i));
      out.push(el('h3', '', 'The customer says'), seg, bar(some && button('Put it on today\u2019s jobs', async () => { if (await act({ action: 'order' })) ctx.changed(); }, 'As many as they take. Nothing starts by itself'),
        button('Make the invoice', async () => { if (!live.length || await ctx.ask('There is an invoice for it already. Make another one?', 'MAKE ANOTHER')) act({ action: 'invoice' }); }, 'With what they take. It gets its number when it is finished')));
      for (const q of cur.invoices) out.push(bar(button(q.no ? `Invoice ${q.no}` : 'Invoice, not finished', () => load(q.id), '', 'quiet')));
    } else {
      if (from) out.push(bar(button(`From quote ${from.no}`, () => load(from.id), '', 'quiet')));
      if (cur.state === 'sent') out.push(...paidBox(m));
    }
    return out;
  }
  function paidBox(m) {
    const out = [el('h3', '', cur.open > 0 ? `Still to pay: ${m(cur.open)}` : 'It is paid')];
    cur.paid.forEach((q, i) => { const r = el('p', 'paper-paid', `${m(q.sum)}, ${dayWords(q.at)} `); r.append(button('\u00d7', () => act({ action: 'unpaid', index: i }), 'That was not paid: take it off', 'quiet')); out.push(r); });
    if (cur.open > 0) {
      const f = el('form', 'paper-pay'), a = input('paid', 'What was paid', centsText(cur.open), (t) => centsIn(t) > 0, { dec: true }), d = input('paid-at', 'When', today(), () => true, { type: 'date' }), go = el('button', '', 'Was paid');
      f.onsubmit = (e) => { e.preventDefault(); const c = centsIn(a.value); if (!(c > 0)) { ctx.say('What was paid: an amount'); return; } for (const q of [a, d]) q.dataset.was = q.value; act({ action: 'paid', sum: c, at: d.value }); };
      a.onkeydown = d.onkeydown = null;                   // (Enter sends the form)
      f.append(a, d, go);
      out.push(f);
    }
    if (!cur.paid.length) out.push(bar(button('Cancel it', async () => { if (await ctx.ask(`Cancel invoice ${cur.no}? It keeps its number, and nothing is to be paid on it.`, 'CANCEL THE INVOICE')) act({ action: 'state', to: 'cancelled' }); }, 'An invoice is never deleted: its number would be missing in the row', 'quiet')));
    return out;
  }

  // ------------------------------------------------------------------ your shop
  function shopBox() {
    const h = all.head, u = all.usual, keep = (k) => (v) => { act({ action: 'head', id: cur ? cur.id : 0, head: { [k]: v } }); }, days = (k) => (t) => { const v = /^none$/i.test(t) ? 'none' : numberIn(t); if (v === 'none') { keep(k)(v); return true; } if (v !== null && !Number.isInteger(v)) return false; keep(k)(v); return true; };
    const f = el('input'), logo = el('div', 'two'), is = el('div', 'paper-logo'), row = (k, label) => field(`first-${k}`, label, all.numbers[k].next, (v) => { act({ action: 'head', id: cur ? cur.id : 0, first: { [k]: v } }); }, {});
    f.setAttribute('type', 'file');
    f.setAttribute('accept', 'image/*');
    f.hidden = true;
    f.onchange = () => { const file = f.files[0], r = new FileReader(); if (!file) return; r.onload = async () => { const url = await small(r.result, 600, 240, 'image/png'); if (url) keep('logo')(url); else ctx.say('That picture can\'t be read'); }; r.readAsDataURL(file); };
    if (h.logo) { const i = el('img'); i.src = h.logo; i.alt = 'Your logo'; is.append(i, button('Take it off', () => keep('logo')(''), '', 'quiet')); }
    is.append(button(h.logo ? 'Another one' : 'Choose a picture', () => f.click()), f);
    logo.append(el('span', 'lbl', 'Logo'), is);
    const d = fold('shop', 'Your shop', say('Typed once, and on every new quote and invoice. What is grey stands on them until you type your own; "none" leaves it out.'),
      field('h-name', 'Name', h.name, keep('name'), { hint: u.name }), field('h-address', 'Address', h.address, keep('address'), { rows: 3, ...NONE }), field('h-contact', 'Phone, e-mail', h.contact, keep('contact'), NONE), logo, field('h-tax', 'Tax number', h.tax_no, keep('tax_no'), NONE),
      field('h-terms', 'Terms', h.terms, keep('terms'), { rows: 3, hint: u.terms }), field('h-pay', 'How to pay (on invoices)', h.pay, keep('pay'), { rows: 2, hint: u.pay }),
      field('h-dq', 'Quotes are valid, days', h.days_quote ?? '', days('days_quote'), { hint: String(u.days_quote) }), field('h-di', 'Invoices are due after, days', h.days_invoice ?? '', days('days_invoice'), { hint: String(u.days_invoice) }),
      field('h-tn', 'Tax is called', h.tax_name, keep('tax_name'), { hint: usual('paper', 'tax_name') }), field('h-tr', 'Tax, %', h.tax_rate ?? '', (t) => { const v = percentIn(t.replace(/%$/, '')); if (Number.isNaN(v)) return false; keep('tax_rate')(v); return true; }, { dec: true, hint: String(usual('paper', 'tax_rate')) }),
      row('quote', 'Next quote'), row('invoice', 'Next invoice'), say('You can say where the numbers begin. Once the first one is given they go on by one, so that none is missing.'));
    return d;
  }

  // ------------------------------------------------------------------ the list
  const chosen = () => { const t = find.trim().toLowerCase(), now = today(); return all.papers.filter((p) => (!kind || p.kind === kind) && (!t || [p.no, p.customer, p.ref, ...p.parts, standing(p, now).word].some((v) => String(v).toLowerCase().includes(t)))); };
  function drawRows() {
    const list = chosen(), now = today();
    rows.replaceChildren(...(list.length ? list : []).map((p) => {
      const b = button('', () => load(p.id), '', 'paper-row'), what = el('span', 'paper-what'), s = standing(p, now), right = el('span', 'paper-right');
      what.append(el('b', '', p.customer), el('em', '', [nameOf(p), p.state === 'draft' ? '' : dayWords(p.date), p.parts.join(', ')].filter(Boolean).join(' \u00b7 ')));
      right.append(el('b', '', amount(p.total, p.sign)), el('i', `pill ${s.tone}`, s.word));
      b.append(what, right);
      return b;
    }), ...(list.length ? [] : [say(all.papers.length ? 'None is like that' : 'None yet. A quote begins here, or with a part under 3 Program, Price.', 'empty')]));
  }
  function listBox() {
    const out = [], q = el('input'), chips = el('div', 'chips');
    if (coming) {
      const d = el('div', 'paper-part');
      d.append(el('b', '', `Where does ${coming.name} go?`), bar(button('On a new quote', () => { const part = coming; coming = null; act({ action: 'new', kind: 'quote', body: { sign: (ctx.price() || {}).sign || '$', parts: [part] } }); }, '', 'solid'),
        ...all.papers.filter((p) => p.state === 'draft' && p.kind === 'quote').map((p) => button(`With ${p.parts.join(', ') || 'the empty one'}${p.customer ? `, for ${p.customer}` : ''}`, async () => { const part = coming; coming = null; await load(p.id); if (cur && cur.state === 'draft') change((b) => b.parts.push(part)); })),
        button('Not now', () => { coming = null; render(); }, '', 'quiet')));
      return [d];
    }
    out.push(bar(...[['quote', 'New quote'], ['invoice', 'New invoice']].map(([k, t]) => button(t, () => begin(k))), all.papers.length ? button('Save as CSV', () => ctx.save('quotes_and_invoices.csv', listCsv(chosen(), today()), 'text/csv'), 'These, a line each, for a bookkeeping program', 'quiet') : null));
    rows = el('div');
    if (all.papers.length) {
      Object.assign(q, { value: find, placeholder: 'Find: customer, number, part, paid', autocomplete: 'off' });
      q.setAttribute('aria-label', 'Find a quote or an invoice');
      q.dataset.id = 'find';
      q.oninput = () => { find = q.value; drawRows(); };
      for (const [k, t] of [['', 'All'], ['quote', 'Quotes'], ['invoice', 'Invoices']]) chips.append(button(t, () => { kind = k; render(); }, '', kind === k ? 'on' : ''));
      out.push(q, chips);
    }
    drawRows();
    out.push(rows, shopBox());
    return out;
  }

  /** all of it anew. The field that somebody is in stays the one, with what is typed in it */
  function render() {
    const a = doc.activeElement, id = a && a.dataset && box.contains(a) ? a.dataset.id : '', typed = id ? a.value : '', was = a && id ? a.dataset.was : undefined;
    if (!all) { box.replaceChildren(say(wrong || 'One moment', 'empty')); return; }
    if (cur) {
      const s = standing(cur, today()), top = el('div', 'paper-bar');
      top.append(button('All', async () => { if (unsent && cur.state === 'draft' && !(await save())) return; unsent = false; cur = null; picking = false; load(0); }, 'The list of quotes and invoices', 'quiet'), el('h3', '', nameOf(cur)), el('span', `pill ${s.tone}`, s.word));
      const inside = cur.state === 'draft' ? draftBox() : finishedBox();
      drawSums();
      box.replaceChildren(top, ...inside);
    } else box.replaceChildren(...listBox());
    for (const q of box.querySelectorAll('[data-id]')) if (/^(input|textarea)$/i.test(q.tagName)) q.dataset.was = q.value;
    const q = id ? [...box.querySelectorAll('[data-id]')].find((e) => e.dataset.id === id) : null;
    if (!q) return;
    q.focus();
    // (what was put there by a script is no change to the browser: it is kept when the field is left)
    if (was !== undefined && typed !== was) { q.value = typed; q.onblur = () => { q.onblur = null; if (q.onchange) q.onchange(); }; }
  }
  return { load, add, get open() { return cur; } };
}
