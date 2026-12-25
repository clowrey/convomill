// next_keys.js - the menu of assistants under the box, and what opens from its last line, "Keys and cost": a key of one's own for Claude or
// Gemini, which Claude makes the parts, what it has cost and a limit for the month. The keys stay in the service (ai_keys.py): what comes back is
// whether there is one and its last four characters, and the field is empty again as soon as it is sent.

const OWN = 'claude_key', KEYS = 'keys';
export const money = (usd) => (!(usd > 0) ? '$0' : usd < 0.01 ? 'under 1 cent' : `$${usd.toFixed(2)}`);
/** the lines of the menu: [[id, text]]. name(id): a model's name in plain letters */
export function menuOf(ai, name) {
  const list = (ai.providers || []).flatMap((p) => (p.id === OWN ? [[OWN, 'Claude, with your own key']]
    // without a key the first one is the built-in reader of simple commands
    : p.ok ? [[p.id, name(p.name)]] : p.id === 'gemini' ? [[p.id, 'No AI: simple commands only']] : []));
  if (!list.length) return [['', 'Not available']];
  const spent = ((ai.costs || {}).month || {}).usd;
  return ai.keys ? [...list, [KEYS, spent > 0 ? `Keys and cost: ${money(spent)} this month` : 'Keys and cost']] : list;
}
/** 'This part $0.12. Today $0.40. This month $3.10 of $20.00.' */
export function costWords(c) {
  if (!c || !(c.month.usd > 0 || c.part.usd > 0)) return 'Nothing spent this month.';
  return `${c.part.usd > 0 ? `This part ${money(c.part.usd)}. ` : ''}Today ${money(c.today.usd)}. This month ${money(c.month.usd)}${c.limit ? ` of $${c.limit.toFixed(2)}` : ''}.`;
}
export const overWords = (o) => `This month has cost ${money(o.spent)}, and the limit is $${o.limit.toFixed(2)}. Make it all the same?`;
/** a number of dollars as it is typed; null: none; NaN: it is no number */
export function dollarsOf(text) {
  const t = String(text).trim().replace(/^\$/, '').trim().replace(',', '.');
  return t === '' ? null : /^\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
}

/** ctx: {el, pick: the select, before: the element it opens above, ai(), send(body): Promise of the service's answer, say, info, name(model id), safe: nobody can listen on the way} */
export function createKeys(ctx) {
  const { el, pick } = ctx, box = el('section');
  let want = false, drawn = '', busy = '';         // want: it was opened by choosing Claude with a key, so that is what it is for
  const tried = {};                                // which -> what "Try it" said
  box.setAttribute('id', 'ai-keys');
  box.hidden = true;
  box.setAttribute('aria-label', 'Keys and cost');
  ctx.before.before(box);
  box.onkeydown = (e) => { if (e.key === 'Escape') { e.stopPropagation(); api.close(); } };

  async function tell(body, what = '') {
    busy = what;
    draw();
    const r = await ctx.send(body);
    busy = '';
    draw(true);
    return r;
  }
  const button = (text, go, cls = 'quiet') => { const b = el('button', cls, text); b.type = 'button'; b.onclick = go; b.disabled = !!busy; return b; };

  function keyRow(which, maker, where) {
    const k = ctx.ai().keys[which], row = el('form', 'key-row'), out = [row];
    row.onsubmit = (e) => { e.preventDefault(); };
    if (k.set) {
      row.append(el('span', 'grow', `A key is set${k.ends ? `, ends in ...${k.ends}` : ''}`), button(busy === which ? 'Trying it' : 'Try it', async () => { tried[which] = null; const r = await tell({ action: 'key_try', which }, which); tried[which] = { ok: r.ok, text: r.message }; draw(true); }));
      if (!k.fixed) row.append(button('Take it out', () => { tried[which] = null; tell({ action: 'key', which, key: '' }); }));
      if (k.fixed) out.push(el('p', 'dim', 'It is set where the console is started, and changed there.'));
      if (tried[which]) out.push(el('p', tried[which].ok ? 'key-ok' : 'key-bad', tried[which].text));
      return out;
    }
    const field = el('input');
    for (const [k1, v] of [['type', 'password'], ['autocomplete', 'off'], ['spellcheck', 'false'], ['placeholder', `${maker} key`], ['aria-label', `${maker} key`]]) field.setAttribute(k1, v);
    const put = async () => {
      const key = field.value.trim();
      if (!key) { field.focus(); return; }
      field.value = '';
      const r = await tell({ action: 'key', which, key }, which);
      if (r.ok && which === 'claude' && want) await tell({ action: 'provider', provider: OWN });
      if (r.ok) ctx.info(r.message);
    };
    row.onsubmit = (e) => { e.preventDefault(); put(); };
    row.append(field, button('Keep it', put, ''));
    out.push(el('p', 'dim', `${where} It stays on the console's computer.${ctx.safe ? '' : ' This page comes without HTTPS: whoever listens on your network could read the key while it is sent.'}`));
    return out;
  }

  /** drawn anew when something in it is different, and never under somebody's typing */
  function draw(always = false) {
    const ai = ctx.ai();
    if (box.hidden) return;
    if (!ai || !ai.keys) { box.hidden = true; return; }
    const now = JSON.stringify([ai.keys, ai.costs, ai.key_model, ai.state !== 'IDLE', busy]);
    const at = document.activeElement;
    if (!always && (now === drawn || (at && box.contains(at) && at.matches('input')))) return;
    drawn = now;
    const top = el('div', 'key-row');
    top.append(el('h2', 'grow', 'Keys and cost'), button('Close', () => api.close()));
    const rows = [top, el('h3', '', 'Claude'), ...keyRow('claude', 'Claude', 'You get one on platform.claude.com, under API keys. Each part is paid from the credit there.')];
    if (ai.keys.claude.set) {
      const m = el('select');
      m.setAttribute('aria-label', 'Which Claude');
      for (const { id, words } of ai.key_models) { const o = el('option', '', words); o.value = id; m.append(o); }
      m.value = ai.key_model;
      m.disabled = !!busy;
      m.onchange = () => tell({ action: 'key_model', model: m.value });
      const lim = el('form', 'key-row'), n = el('input');
      n.value = ai.costs.limit ? String(ai.costs.limit) : '';
      n.inputMode = 'decimal';
      n.placeholder = 'no limit';
      n.setAttribute('aria-label', 'Dollars a month');
      const put = () => { const usd = dollarsOf(n.value); if (Number.isNaN(usd)) { ctx.say('The limit is a number of dollars, such as 20'); return; } n.blur(); tell({ action: 'key_limit', dollars: usd }).then((r) => { if (r.ok) ctx.info(r.message); }); };
      lim.onsubmit = (e) => { e.preventDefault(); put(); };
      lim.append(el('span', 'grow', 'Ask me once a month has cost, in dollars'), n, button('Set', put));
      const c = el('p', '', costWords(ai.costs));
      c.title = `Worked out from what each answer says it used, by the prices of ${ai.costs.prices_of}. The bill itself is on platform.claude.com`;
      rows.push(m, c, lim);
    }
    rows.push(el('h3', '', 'Gemini'), ...keyRow('gemini', 'Gemini', 'You get one on aistudio.google.com. It also turns speech into words.'));
    box.replaceChildren(...rows);
  }

  pick.onchange = async () => {
    const id = pick.value, ai = ctx.ai(), own = (ai.providers || []).find((p) => p.id === OWN);
    if (id === KEYS || (id === OWN && !(own && own.ok))) { api.menu(ai, false); api.open(id === OWN); return; }
    const r = await ctx.send({ action: 'provider', provider: id });
    if (r.ok) ctx.info(r.message);
  };

  const api = {
    /** the menu, and the box if it is open; taken = the assistant is at work */
    menu(ai, taken) {
      const names = menuOf(ai, ctx.name), said = JSON.stringify(names);
      if (pick.dataset.names !== said) { pick.dataset.names = said; pick.replaceChildren(...names.map(([id, text]) => { const o = el('option', '', text); o.value = id; return o; })); }
      pick.value = names.some(([id]) => id === ai.provider) ? ai.provider : names[0][0];
      pick.disabled = names.length < 2 || taken;
      draw();
    },
    open(forClaude = false) {
      want = forClaude;
      box.hidden = false;
      drawn = '';
      draw(true);
      const f = box.querySelector('input[type=password]');
      if (f && forClaude) f.focus();
    },
    close() { box.hidden = true; box.replaceChildren(); drawn = ''; for (const k of Object.keys(tried)) delete tried[k]; pick.focus(); },
    get isOpen() { return !box.hidden; },
  };
  return api;
}
