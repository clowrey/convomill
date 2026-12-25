// next_check.js - "Check the machine", under Machine: how true the mill itself is, measured with an indicator, a block, a square, the touch
// probe. The checks, their steps, the moves and what comes of it are the service's (check_machine.py, check_sums.py); here they are shown,
// what was read is typed in, and the button is held: its word goes out ten times a second, and the machine stops when it does not.
import { typedLength } from '../../planner/read-program/next_steps.js';

const BEAT_MS = 100, SETTLE_MS = 250;            // (a tap is no hold)
const GOOD = { good: ['ok', 'Good'], ok: ['', 'Will do'], bad: ['bad', 'Look at it'], unsure: ['amber', 'Not clear'] };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const BY_HAND = 'The console does not change this file. Write it in yourself, with LinuxCNC closed. Then start it, home it, set every zero anew, and do this check once more.';

/** A button that is held for as long as something moves. ctx: {off(), go() -> did it begin, beat(), let()} */
export function createHold(b, ctx) {
  let down = false, sent = false, tid = 0;
  const beat = () => { if (down) { ctx.beat(); tid = setTimeout(beat, BEAT_MS); } };
  const let_ = () => { if (!down) return; down = false; clearTimeout(tid); b.classList.remove('stop', 'holding'); if (sent) ctx.let(); };
  const press = () => {
    if (down || b.disabled || ctx.off()) return;
    down = true;
    sent = false;
    b.classList.add('holding');
    tid = setTimeout(async () => {
      sent = true;
      const ok = await ctx.go();
      if (!ok) { sent = false; let_(); return; }
      if (!down) { ctx.let(); return; }          // let go meanwhile: said once more, now that it has begun
      b.classList.remove('holding');
      b.classList.add('stop');
      beat();
    }, SETTLE_MS);
  };
  b.addEventListener('pointerdown', (e) => { if (!e.button) press(); });
  for (const n of ['pointerup', 'pointerleave', 'pointercancel', 'blur', 'keyup']) b.addEventListener(n, let_);
  b.addEventListener('keydown', (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) press(); });
  b.addEventListener('contextmenu', (e) => e.preventDefault());
  return { let: let_, get down() { return down; } };
}

const svg = (inside) => `<svg viewBox="0 0 160 100" aria-hidden="true">${inside}</svg>`;
const dial = (x, y, way) => `<circle class="tip" cx="${x}" cy="${y}" r="9"/><path class="go" d="M${x + 9 * way} ${y}h${14 * way}M${x} ${y}l4 -5"/>`;
/** a small picture of how it is set up */
export function picture(kind, how) {
  const block = (x, y, w, h) => `<rect class="block" x="${x}" y="${y}" width="${w}" height="${h}"/>`;
  if (kind === 'ring') {
    const at = [22.5, 67.5, 112.5, 157.5].map((d, i) => { const [c, s] = [Math.cos(d * Math.PI / 180), Math.sin(d * Math.PI / 180)], p = (r) => `${(80 + r * c).toFixed(1)} ${(50 - r * s).toFixed(1)}`; return `<path class="go" d="M${p(-32)}L${p(32)}"/><text x="${(80 + 41 * c).toFixed(1)}" y="${(53 - 41 * s).toFixed(1)}">${i + 1}</text>`; }).join('');
    return svg(`<circle class="block" cx="80" cy="50" r="32"/>${at}<text x="146" y="53">X+</text>`);
  }
  if (kind === 'tram') return svg(`<ellipse class="block" cx="80" cy="66" rx="58" ry="20"/><path class="go" d="M80 10V40L128 48V58"/><circle class="tip" cx="128" cy="62" r="5"/><text x="80" y="97">front</text>`);
  if (kind === 'square') return svg(`<path class="block" d="M50 20V82H122V68H64V20Z"/>${dial(28, 44, 1)}<path class="go" d="M40 60V24M36 30L40 24L44 30"/>`);
  if (kind === 'spindle') return svg(`${block(66, 12, 28, 34)}${block(73, 46, 14, 22)}<path class="go" d="M56 74Q80 90 104 74M98 72L104 74L102 80"/>`);
  if (kind === 'scale' && how === 'rule') return svg(`${block(14, 58, 132, 20)}<path class="go" d="M40 20V56M36 50L40 56L44 50M40 30H118M112 26L118 30L112 34"/>${[24, 40, 56, 72, 88, 104, 120, 136].map((x) => `<path class="go" d="M${x} 58v8"/>`).join('')}`);
  if (kind === 'scale') return svg(`${block(128, 20, 16, 60)}<rect class="boss" x="72" y="32" width="56" height="36"/>${how === 'probe' ? '<circle class="tip" cx="44" cy="50" r="6"/><path class="go" d="M52 50H70M64 46L70 50L64 54"/>' : dial(46, 50, 1)}`);
  return svg(`${block(100, 24, 44, 52)}${how === 'probe' ? '<circle class="tip" cx="70" cy="50" r="6"/>' : dial(74, 50, 1)}<path class="go" d="M30 74H92M36 70L30 74L36 78M86 70L92 74L86 78"/>`);
}

/** the machine's record on one page to print: the last result of each check, and what it was before. data: what /api/check says; date: today, in words */
export function recordHtml(data, date) {
  const name = Object.fromEntries(data.checks.map((c) => [c.kind, c.name])), key = (r) => `${r.kind} ${r.axis}`;
  const last = data.checks.flatMap((c) => { const seen = new Set(); return data.results.filter((r) => r.kind === c.kind && !seen.has(key(r)) && seen.add(key(r))).sort((a, b) => a.axis.localeCompare(b.axis)); });
  const none = data.checks.filter((c) => !data.results.some((r) => r.kind === c.kind));
  const row = (r) => {
    const old = data.results.filter((q) => key(q) === key(r) && q.id !== r.id).slice(0, 4), change = (r.change || []).filter((c) => c.new);
    return `<tr><td><b>${esc(name[r.kind])}</b>${r.axis ? ` ${esc(r.axis)}` : ''}<br><span>${esc(r.when)}</span></td><td>${esc(r.text)}${change.map((c) => `<br><span>To set: ${esc(c.section)} ${esc(c.what)} = ${esc(c.new)} (${c.old && c.old !== 'not there' ? `was ${esc(c.old)}` : 'a new line'})</span>`).join('')}</td><td>${esc(GOOD[r.good]?.[1])}</td><td>${old.map((q) => `${esc(q.when)}: ${esc(q.said)}`).join('<br>')}</td></tr>`;
  };
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(data.machine || 'The machine')}: record</title><style>
body { font: 13px/1.4 "Segoe UI", system-ui, sans-serif; color: #111; background: #fff; max-width: 820px; margin: 20px auto; padding: 0 16px; } h1 { font-size: 22px; margin: 0; } p { margin: 4px 0 12px; }
table { width: 100%; border-collapse: collapse; } th { text-align: left; font-size: 11px; color: #555; } th, td { padding: 6px 10px 6px 0; border-bottom: 1px solid #ccc; vertical-align: top; } span, p { color: #555; } @media print { body { margin: 0; } tr { break-inside: avoid; } }
</style></head><body><h1>${esc(data.machine || 'The machine')}</h1><p>How true it is. Printed ${esc(date)}.</p>
<table><thead><tr><th>Check</th><th>Found</th><th></th><th>Before</th></tr></thead><tbody>${last.map(row).join('\n')}</tbody></table>
${none.length ? `<p>Not checked yet: ${none.map((c) => esc(c.name)).join('; ')}</p>` : ''}</body></html>`;
}

/** box: where it goes. ctx: {el, mm(), state(), idle(), may(): may this page run the machine, post, get, say, info, ask, print(html), save(name, html), made(): a program was loaded, placeJog()} */
export function createCheck(box, ctx) {
  const { el } = ctx, k = () => (ctx.mm() ? 25.4 : 1), unit = () => (ctx.mm() ? 'mm' : 'in');
  let data = null, open = '', seen = null, shown = false, inMm = null, loading = false, busy = false, light = null, words = null, hold = null, readN = -1;
  const letGo = () => { if (hold) hold.let(); };
  addEventListener('blur', letGo);                   // the window, or this tab, is left
  document.addEventListener('visibilitychange', letGo);
  const typed = {};                          // kind -> {key: what was typed or picked}
  const send = (q) => ctx.post('/api/check', { mm: ctx.mm(), ...q });
  const act = async (q) => { if (busy) return { ok: false }; busy = true; try { const r = await send(q); if (!r.ok && r.message) ctx.say(r.message); await load(); return r; } finally { busy = false; } };
  async function load() {
    if (loading) { loading = 'again'; return; }
    loading = true;
    const had = data;
    try { data = await ctx.get(`/api/check${ctx.mm() ? '?mm=1' : ''}`); inMm = ctx.mm(); seen = data.n; if (!had && data.last) readN = data.last.id; /* what came out before this page was opened stands in the list */ } catch { /* asked again with the next state */ }
    const again = loading === 'again';
    loading = false;
    if (again) { await load(); return; }
    if (shown) draw();
  }

  // ---- the numbers and choices of a check
  const of = (c, which) => (typed[`${c.kind} ${which}`] ||= {});
  const first = (c, f) => { const s = (data.start[c.kind] || {})[f.key] ?? f.default; return f.type === 'len' ? String(ctx.mm() && f.mm ? f.mm : +(s * k()).toFixed(3)) : s ?? ''; };
  const now = (c, f, which) => of(c, which)[f.key] ?? first(c, f);
  const how = (c) => { const h = of(c, 'fields').how; return c.hows.includes(h) && (h !== 'probe' || data.probe) ? h : c.hows[0]; };
  const asked = (c, which) => (c[which] || []).filter((f) => (!f.how || f.how.includes(how(c))) && (!f.only || now(c, c[which].find((q) => q.key === f.only[0]), which) === f.only[1]));
  function opts(c, which) {
    const o = { how: how(c) };
    for (const f of asked(c, which)) {
      const v = now(c, f, which);
      if (f.pick) o[f.key] = v;
      else if (f.type === 'yes') o[f.key] = v === true;
      else { const n = typedLength(String(v)); o[f.key] = n === null ? null : f.type === 'len' ? n / k() : n; }
    }
    return o;
  }
  const seg = (list, is, set) => { const row = el('div', 'seg'); for (const [v, text] of list) { const b = el('button', '', text); b.classList.toggle('on', v === is); b.onclick = () => set(v); row.append(b); } return row; };
  function fields(c, which) {
    return asked(c, which).map((f) => {
      const put = (v) => { of(c, which)[f.key] = v; draw(); };
      if (f.pick) { const d = el('div', 'pick'), axis = now(c, c[which].find((q) => q.key === 'axis') || { key: '' }, which); d.append(el('span', 'lbl', f.label), seg(f.pick.map(([v, t]) => [v, f.axis ? `${axis}${t}` : t]), now(c, f, which), put)); return d; }
      const row = el('label', f.type === 'yes' ? 'keep' : 'two'), q = el('input');
      if (f.type === 'yes') { q.type = 'checkbox'; q.checked = now(c, f, which) === true; q.onchange = () => { of(c, which)[f.key] = q.checked; }; row.append(q, el('span', '', f.label)); return row; }
      q.inputMode = 'decimal';
      q.value = now(c, f, which);
      q.oninput = () => { of(c, which)[f.key] = q.value; };
      row.append(el('span', 'lbl', f.type === 'len' ? `${f.label}, ${unit()}` : f.label), q);
      return row;
    });
  }
  const bar = (...list) => { const d = el('div', 'extras'); d.append(...list.filter(Boolean)); return d; };
  const button = (text, go, cls = '') => { const b = el('button', cls, text); b.onclick = go; return b; };
  const pic = (kind, h) => { const d = el('div', 'pic'); d.innerHTML = picture(kind, h); return d; };

  function result(r, whole = true) {
    const [tone, name] = GOOD[r.good] || ['', ''], d = el('div', 'found'), head = el('p');
    head.append(el('span', `pill ${tone}`, name), el('span', '', ` ${r.text}`));
    d.append(head);
    for (const t of r.do || []) d.append(el('p', '', t));
    if ((r.change || []).length) {
      const t = el('div', 'change');
      for (const c of r.change) {
        const p = el('p');
        if (c.new) { p.append(el('b', '', `${c.section} ${c.what} = ${c.new}`), el('span', 'dim', `${c.old && c.old !== 'not there' ? ` instead of ${c.old}` : ', a new line'}, in ${c.file}. ${c.why}.`)); p.title = c.path; } else p.append(el('b', '', `${c.section} ${c.what}`), el('span', 'dim', ` ${c.why}.`));
        t.append(p);
      }
      t.append(el('p', 'dim', BY_HAND));
      d.append(t);
    }
    if (whole) for (const t of r.more || []) d.append(el('p', 'dim', t));
    return d;
  }
  /** what the touch probe still needs before it can be used here (the same steps as in Get ready) */
  function probeFirst() {
    const p = (ctx.state() || {}).probe || {};
    if (!p.in) return [el('p', '', `Put T${p.tool}, the probe, in the spindle and connect it.`), button(`T${p.tool}, the probe, is in the spindle`, async () => { const r = await ctx.post('/api/setup', { action: 'probe', do: 'in' }); if (!r.ok) ctx.say(r.message); })];
    if (!p.tested) { light = el('span', 'touch-light'); return [el('p', '', 'Touch the tip with a finger: the light must go on, and off again.'), light]; }
    return null;
  }

  function running(run) {
    const c = data.checks.find((q) => q.kind === run.kind), out = [], head = el('div', 'bar');
    head.append(el('b', 'grow', `${c.name}${run.opts.axis ? ` ${run.opts.axis}` : ''}`), el('span', 'dim', `${run.i + 1} of ${run.of}`));
    out.push(head);
    if (!run.i || run.pic) out.push(pic(run.kind, run.opts.how));
    out.push(el('p', 'say', run.say));
    if (run.note) out.push(el('p', 'dim', run.note));
    const needs = run.opts.how === 'probe' ? probeFirst() : null;
    if (needs) out.push(...needs);
    if (run.hold && !needs) {
      const b = el('button', 'hold-go');
      b.append(el('span', '', run.moved ? `Once more. ${run.hold}` : run.hold));
      hold = createHold(b, { off: () => !ctx.idle(), async go() { const r = await send({ do: 'go' }); if (!r.ok) ctx.say(r.message || 'Not possible now'); return r.ok; }, beat: () => send({ do: 'hold' }), let: () => send({ do: 'let' }) });
      out.push(b);
    }
    words = el('p', 'now bad', run.bad);
    if (run.hold) out.push(words);
    if (run.zero) out.push(button(run.zero, () => act({ do: 'zero' }), 'solid'));
    if ((run.moved || !run.hold) && (run.ask.length || run.then)) {
      const got = {}, form = el('form');
      for (const f of run.ask) {
        const row = el('label', 'two'), q = el('input'), d = el('div', 'pick');
        Object.assign(q, { inputMode: 'decimal', autocomplete: 'off' });
        got[f.key] = { q, sign: 0, f };
        row.append(el('span', 'lbl', f.type === 'rpm' ? f.label : `${f.label.replace(/[:?]?$/, '')}, ${unit()}`), q);
        d.append(row);
        if (f.type === 'rpm' && (ctx.state().check || {}).fed) q.value = String(ctx.state().check.fed);
        if (f.type === 'reading') {
          const s = seg([[1, 'Pushed in more'], [-1, 'Less']], 0, (v) => { got[f.key].sign = v; [...s.children].forEach((b, i) => b.classList.toggle('on', (i ? -1 : 1) === v)); });
          for (const b of s.children) b.type = 'button';
          d.append(s);
        }
        form.append(d);
      }
      const next = el('button', 'solid', run.then || 'Next');
      form.append(next);
      form.onsubmit = (e) => {
        e.preventDefault();
        const values = {};
        for (const [key, { q, sign, f }] of Object.entries(got)) {
          const v = typedLength(q.value);
          if (v === null) { ctx.say('Type the number that you read'); q.focus(); return; }
          if (f.type === 'reading' && v > 0 && !sign) { ctx.say('Is the indicator pushed in more than at 0, or less?'); return; }
          values[key] = f.type === 'rpm' ? v : f.type === 'reading' ? (v < 0 ? v : v * (sign || 1)) / k() : v / k();
        }
        act({ do: 'type', values });
      };
      out.push(form);
    }
    out.push(bar(run.i > 0 && button('One step back', () => act({ do: 'back' }), 'quiet'), button('Give up', () => act({ do: 'end' }), 'quiet')));
    if (run.jog && !needs) { const d = el('div'); d.dataset.checkJog = ''; out.push(d); }
    return out;
  }

  function card(c) {
    const mine = data.results.filter((r) => r.kind === c.kind), axes = [...new Set(mine.map((r) => r.axis))].sort(), d = el('details', 'lie check'), sum = el('summary');
    sum.append(el('b', 'grow', c.name));
    for (const a of axes) { const r = mine.find((q) => q.axis === a); sum.append(el('span', `pill ${GOOD[r.good]?.[0] ?? ''}`, a || GOOD[r.good]?.[1])); }
    d.open = open === c.kind;
    d.append(sum);
    sum.onclick = (e) => { e.preventDefault(); open = open === c.kind ? '' : c.kind; draw(); };
    if (!d.open) return d;
    d.append(el('p', '', c.why), pic(c.kind, how(c)), el('p', 'dim', `You need: ${c.need}`));
    if (data.can && ctx.may()) {
      if (c.make) {
        d.append(el('b', '', '1. Cut it'), ...fields(c, 'make'), bar(button('Make the program', async () => { const r = await act({ do: 'ring', opts: opts(c, 'make') }); if (r.ok) { ctx.info(r.message); ctx.made(); } })), el('b', '', '2. Measure it'));
      }
      const hows = c.hows.filter((h) => h !== 'probe' || data.probe);
      if (hows.length > 1) d.append(seg(hows.map((h) => [h, data.hows[h]]), how(c), (h) => { of(c, 'fields').how = h; draw(); }));
      d.append(...fields(c, 'fields'), bar(button('Start', async () => { await act({ do: 'begin', kind: c.kind, opts: opts(c, 'fields') }); }, 'solid')));
    }
    for (const a of axes) {
      const list = mine.filter((r) => r.axis === a), old = el('ul', 'dates');
      d.append(el('p', 'lbl', `${a ? `${a}: ` : ''}last on ${list[0].when}`), result(list[0], false));
      for (const r of list.slice(0, 8)) {
        const li = el('li');
        li.append(el('span', 'grow', `${r.when}: ${r.said}`));
        if (ctx.may()) li.append(button('Remove', async () => { if (await ctx.ask(`Take the result of ${r.when} out of the list?`, 'YES: REMOVE IT')) act({ do: 'forget', id: r.id }); }, 'quiet'));
        old.append(li);
      }
      d.append(old);
    }
    return d;
  }

  function draw() {
    if (!shown || !data) return;
    letGo();
    hold = light = words = null;
    const jog = document.getElementById('jogbox');
    if (jog && box.contains(jog)) document.body.append(jog);          // kept while the rest is drawn again
    if (data.run) box.replaceChildren(...running(data.run));
    else {
      const out = [];
      if (data.last && data.last.id !== readN) {
        const c = data.checks.find((q) => q.kind === data.last.kind);
        out.push(el('b', '', `${c.name}${data.last.axis ? ` ${data.last.axis}` : ''}`), result(data.last), bar(button('Back to the list', () => { readN = data.last.id; open = data.last.kind; draw(); }, 'solid')));
      } else {
        out.push(el('p', 'dim', 'A part can only be as true as the machine. Do these after putting the mill on LinuxCNC, and once a year: they are in the order that makes sense, and each can be done alone.'));
        if (!data.can) out.push(el('p', 'verdict bad', data.why_not));
        else if (!ctx.may()) out.push(el('p', 'verdict bad', 'You can look at the results. To start a check, log in.'));
        else out.push(el('p', 'dim', 'Tried in simulation only, never yet on a real machine. Keep a hand at the E-stop.'));
        out.push(...data.checks.map(card));
        if (data.results.length) out.push(bar(button('Print the record', () => ctx.print(recordHtml(data, new Date().toLocaleDateString()))), button('Save as web page', () => ctx.save('machine_record.html', recordHtml(data, new Date().toLocaleDateString())), 'quiet')));
      }
      box.replaceChildren(...out);
    }
    probed = key();
    ctx.placeJog();
    tell();
  }
  const key = () => { const p = (ctx.state() || {}).probe || {}; return JSON.stringify([p.in, p.tested, p.tool, ctx.may()]); };
  let probed = '';
  function tell() {
    const s = ctx.state() || {}, c = s.check || {}, p = s.probe || {};
    if (light) { light.classList.toggle('on', !!p.on); light.textContent = p.on ? 'touches' : 'free'; }
    if (words && data && data.run) { const t = c.busy ? c.text : data.run.bad; if (words.textContent !== t) words.textContent = t; words.className = `now${c.busy ? '' : ' bad'}`; }
  }
  return {
    show() { shown = true; load(); },
    hide() { if (!shown) return; letGo(); shown = false; },
    onState(s) {
      if (!shown || !s) return;
      const units = inMm !== null && inMm !== ctx.mm();
      if (units) for (const q of Object.values(typed)) for (const n of Object.keys(q)) if (typeof q[n] === 'string' && /\d/.test(q[n])) delete q[n];       // 3 in are no 3 mm
      if (units || (s.check && s.check.n !== seen && !s.check.busy)) { if (!busy && !loading) load(); } else if (data && key() !== probed && !(hold && hold.down)) draw();
      tell();
    },
  };
}
