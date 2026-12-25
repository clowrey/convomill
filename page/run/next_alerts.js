// next_alerts.js - "Call me": this page's part of a call to the operator. What there is to call for, and when, the service decides (alerts.py); a
// page makes itself heard and seen: a sound, a line that stays until somebody has seen it, the tab's title and icon, a notification of the
// browser, and the screen kept on during a run. Each page has its own switch for that; the minutes before and the address are the shop's.
//
// What a browser allows: sound only after the first tap on the page, notifications and a screen that stays on only at a secure address (https, or
// the machine's own computer). What is not allowed is said where it is switched on, and nothing is asked for before somebody taps for it.
const SAME_PRESS = 6000;            // ms after E-stop was pressed here in which an E-stop is no news to this page
const TRY_AGAIN = 5000;             // ms between two tries to keep the screen on

/** the notes of a call: [{at, long: seconds, hz}]. Each kind can be told from the others with the back turned */
export function notesOf(kind) {
  const beeps = (n, every, ...hz) => Array.from({ length: n }, (_x, i) => hz.map((h, j) => ({ at: i * every + j * 0.2, long: 0.18, hz: h }))).flat();
  if (kind === 'done') return [523, 659, 784, 1047].map((hz, i) => ({ at: i * 0.22, long: i === 3 ? 0.9 : 0.2, hz }));
  if (kind === 'fault' || kind === 'estop') return beeps(5, 0.5, 988, 740);
  if (kind === 'soon') return [{ at: 0, long: 0.35, hz: 660 }];
  return beeps(3, 1, 784, 988, 784);
}
/** a dot for the tab: red for a fault, green for done, amber for all that waits; grey when there is nothing */
export function iconOf(kind) {
  const c = { fault: '#dc3d43', estop: '#dc3d43', done: '#2f9e5b', '': '#565962' }[kind] || '#fbbf24';
  return `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="${kind ? 15 : 8}" fill="${c}"/>${kind ? '<path d="M16 7v11M16 23v2" stroke="#17181a" stroke-width="4" stroke-linecap="round"/>' : ''}</svg>`)}`;
}
/** what is said of this page: {says: in the line itself, notes: under it}. on: its switch; can: {touched: sound is allowed, secure, notify: what the browser says of notifications, 'never' when it has none for a page, wake: it can keep the screen on} */
export function pageWords(on, can) {
  const says = !on ? 'quiet on this page' : can.touched ? 'sound on this page' : 'tap once for sound';
  if (!on) return { says, notes: ['This page makes no sound. The line at the top and the tab still show it.'] };
  const notes = can.touched ? [] : ['Tap anywhere on this page once: until then the browser lets it make no sound.'];
  if (!can.secure) notes.push('This page was opened at a plain http address. There the browser shows no notifications and lets the screen go dark, and a phone that sleeps makes no sound. Keep its screen on, or give it an address to be called at, below.');
  else {
    if (!can.wake) notes.push('This browser can\'t keep the screen on. A phone that sleeps makes no sound.');
    if (can.notify === 'never') notes.push('This browser shows no notifications from a page.');
    if (can.notify === 'denied') notes.push('Notifications are switched off for this page in the browser\'s own settings.');
  }
  return { says, notes };
}
/** Is this call news to the page? call: the one that stands, or null; mine: {heard: the last one it knew, seen, quiet: E-stop was just pressed here, first: the page has only just opened} -> {show, ring, heard, seen}.
 *  (Another number is another call, larger or not: the clock of a machine's computer can go back) */
export function newsOf(call, mine) {
  if (!call) return { show: false, ring: false, heard: mine.heard, seen: mine.seen };
  const news = call.n !== mine.heard, own = news && call.kind === 'estop' && mine.quiet, seen = own ? call.n : mine.seen;
  return { show: call.n !== seen, ring: news && !own && !mine.first, heard: call.n, seen };
}

/**
 * bar: the line at the top; box: the <details> under Machine; ctx: {el, keep, post(url, body), get(url), say, info, may(): 'run' when this page may change
 * things, awake(): the big view is open during a run, so the screen stays on also without sound; title: the page's own; win, doc}. onState(state, live) with every state of the machine
 */
export function createAlerts(bar, box, { el, keep, post, get, say, info, may, awake = () => false, win = window, doc = document }) {
  const own = doc.title, says = el('span', 'dim'), head = el('summary'), body = el('div', 'call-me'), nav = win.navigator || {};
  let on = keep.get('call.sound', ''), mock = true, last = null, live = false, first = true, icon = null, audio = null, lock = null, asked = -Infinity, note = null, shop = null, pressed = -Infinity, drawn = '', shown = '', typed = { url: '', way: 'text' }, busy = false, tried = false, none = false;
  let mine = { heard: Number(keep.get('call.heard', 0)) || 0, seen: Number(keep.get('call.seen', 0)) || 0 };
  const now = () => win.performance.now(), isOn = () => (on === '' ? !mock : on === '1');          // (a pretend machine is quiet unless somebody says otherwise)
  head.append('Call me: ', says);
  box.replaceChildren(head, body);

  // ---------------------------------------------------------------- sound
  const allowed = () => !!audio && audio.state === 'running';
  /** made at the first tap: before that a browser gives none, or a silent one */
  function wake() {
    const A = win.AudioContext || win.webkitAudioContext;
    if (!A || allowed()) return;
    try { audio ||= new A(); const p = audio.resume(); if (p && p.then) p.then(draw, () => {}); } catch { audio = null; }
  }
  function ring(kind) {
    if (!allowed()) return false;
    for (const q of notesOf(kind)) {
      const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + 0.05 + q.at;
      o.type = 'triangle';
      o.frequency.value = q.hz;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.7, t + 0.015);
      g.gain.setValueAtTime(0.7, t + q.long * 0.6);
      g.gain.linearRampToValueAtTime(0, t + q.long);
      o.connect(g);
      g.connect(audio.destination);
      o.start(t);
      o.stop(t + q.long + 0.05);
    }
    return true;
  }
  for (const n of ['pointerdown', 'keydown']) win.addEventListener(n, wake, true);

  // ---------------------------------------------------------------- the tab, a notification, the screen
  function tab(call) {
    doc.title = call ? `(!) ${call.text}` : own;
    if (!call && !icon) return;                      // (a tab that never called keeps the icon it has)
    if (!icon) { icon = el('link'); icon.setAttribute('rel', 'icon'); doc.head.append(icon); }
    icon.setAttribute('href', iconOf(call ? call.kind : ''));
  }
  const canNotify = () => (win.isSecureContext && win.Notification ? win.Notification.permission : 'none');
  function notify(call, now1 = false) {
    if (canNotify() !== 'granted' || !(now1 || doc.hidden || (doc.hasFocus && !doc.hasFocus()))) return;
    try {
      note = new win.Notification(call.text, { tag: 'mill', requireInteraction: true, icon: iconOf(call.kind) });
      note.onclick = () => { win.focus(); seen(); };
    } catch { note = null; none = true; }            // (a phone's browser shows none from a page)
  }
  async function screen() {
    const want = ((live && isOn()) || awake()) && !doc.hidden;
    if (!want && lock) { const q = lock; lock = null; q.release().catch(() => {}); }
    if (!want || lock || !nav.wakeLock || now() - asked < TRY_AGAIN) return;
    asked = now();
    try { const q = await nav.wakeLock.request('screen'); lock = q; q.addEventListener('release', () => { if (lock === q) lock = null; }); } catch { /* the battery is low, or it is not allowed here */ }
  }
  doc.addEventListener('visibilitychange', () => { asked = -Infinity; screen(); });

  // ---------------------------------------------------------------- the line at the top
  function seen() {
    if (!last) return;
    const n = last.n;
    mine.seen = n;
    keep.set('call.seen', n);
    if (may() === 'run') post('/api/alerts', { action: 'seen', n });         // then it is gone on the other pages as well
    line();
  }
  function line() {
    const call = last && last.n !== mine.seen ? last : null, hint = !call && live && isOn() && !allowed() && !!(win.AudioContext || win.webkitAudioContext);
    const key = call ? `${call.n}` : hint ? 'hint' : '';
    if (key === shown) return;
    if (note && !call) { note.close(); note = null; }
    shown = key;
    tab(call);
    bar.hidden = !key;
    bar.className = call ? call.kind : 'hint';
    if (!key) { bar.replaceChildren(); return; }
    const b = el('button', '', call ? 'Seen' : 'Sound on');
    b.type = 'button';
    b.onclick = () => (call ? seen() : wake());
    bar.replaceChildren(el('b', '', call ? call.text : 'Tap once, so that this page can call you'), b);
  }

  // ---------------------------------------------------------------- the settings
  const button = (text, act, cls = '', title = '') => { const b = el('button', cls, text); b.type = 'button'; b.title = title; b.onclick = act; b.disabled = busy; return b; };
  const row = (name, ...x) => { const r = el('div', 'two'); r.append(el('span', 'lbl', name), ...x); return r; };
  function choice(all, now1, act) { const s = el('div', 'seg'); s.append(...all.map(([v, text]) => { const b = button(text, () => act(v), v === now1 ? 'on' : ''); b.setAttribute('aria-pressed', v === now1); return b; })); return s; }
  function select(all, now1, label, act) { const s = el('select'); s.setAttribute('aria-label', label); s.append(...all.map(([v, text]) => { const o = el('option', '', text); o.value = String(v); return o; })); s.value = String(now1); s.onchange = () => act(s.value); return s; }
  async function tell(req) {
    busy = true;
    draw();
    const r = await post('/api/alerts', req);
    busy = false;
    if (r.alerts) shop = r.alerts;
    if (r.message) (r.ok ? info : say)(r.message);
    draw();
    return r.ok;
  }
  let asRunner = null;                               // who was logged in when it was asked for
  const load = async () => { try { const got = await get('/api/alerts'); if (got && 'soon' in got) shop = got; } catch { shop = null; } draw(); };
  const stamp = (s) => new Date(s * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  function draw() {
    const can = { touched: allowed(), secure: !!win.isSecureContext, notify: none ? 'never' : canNotify(), wake: !!nav.wakeLock }, w = pageWords(isOn(), can), runs = may() === 'run', called = shop && shop.set ? shop.host || 'an address' : '';
    if (asRunner !== null && asRunner !== runs) { asRunner = runs; load(); }
    asRunner = runs;
    const words = `${w.says}${called ? `, and ${called}` : ''}`;
    if (says.textContent !== words) says.textContent = words;
    line();
    const key = box.open ? JSON.stringify([isOn(), can, shop, runs, busy, mock]) : '';
    if (key === drawn) return;                       // (what is being typed stays)
    drawn = key;
    if (!key) { body.replaceChildren(); return; }
    const p = (text, cls = 'dim') => el('p', cls, text), out = [];
    out.push(row('This page', choice([[true, 'Sound'], [false, 'Quiet']], isOn(), (v) => { on = v ? '1' : '0'; keep.set('call.sound', on); wake(); screen(); draw(); })), ...w.notes.map((t) => p(t)));
    if (isOn()) {
      const extra = el('div', 'extras');
      extra.append(button('Hear it', () => { wake(); setTimeout(() => { if (!ring('tool')) say('This browser makes no sound'); }, 150); }, 'quiet'));
      if (can.notify === 'default') extra.append(button('Notifications too', async () => { await win.Notification.requestPermission(); notify({ text: 'This is how it calls you', kind: '' }, true); draw(); }, 'quiet', 'The browser shows them over other windows'));
      out.push(extra);
    }
    if (mock) out.push(p('There is no machine here: only the pretend one can call you.'));
    if (shop && runs) {
      out.push(row('Also before', select([[0, 'No, only when it waits'], [2, '2 minutes before'], [5, '5 minutes before'], [10, '10 minutes before']], shop.soon, 'Also some minutes before it needs somebody', (v) => tell({ action: 'soon', minutes: Number(v) }))));
      out.push(el('div', 'lbl', 'Somewhere else, such as your phone'));
      if (shop.can) out.push(p(shop.can));
      else if (shop.set) {
        const bar1 = el('div', 'extras'), l = shop.last;
        bar1.append(button('Try it', () => tell({ action: 'try' }), 'solid'), button('Another address', () => { shop = { ...shop, set: false }; draw(); }, 'quiet'), button('Take it away', () => tell({ action: 'address', url: '' }), 'quiet'));
        out.push(p(`It calls ${shop.host}, ${shop.way === 'json' ? 'as JSON' : 'in plain text'}.${l && l.ok ? ` The last one got there at ${stamp(l.at)}.` : ''}`), ...(l && !l.ok ? [p(`The last one, at ${stamp(l.at)}, did not get there: ${l.why}.`, 'verdict bad')] : []), bar1);
      } else {
        const f = el('form'), url = el('input'), go = button('Keep it', null, 'solid');
        Object.assign(url, { value: typed.url, placeholder: 'https://', autocomplete: 'off', spellcheck: false, inputMode: 'url' });
        url.setAttribute('aria-label', 'The address that is called');
        url.setAttribute('autocapitalize', 'off');
        url.oninput = () => { typed.url = url.value; };
        go.type = 'submit';
        f.onsubmit = async (e) => { e.preventDefault(); if (busy || !typed.url.trim()) return; if (await tell({ action: 'address', url: typed.url.trim(), way: typed.way })) { typed = { url: '', way: 'text' }; info('Now try it'); } };
        f.append(url, select([['text', 'Plain text, as ntfy takes it'], ['json', 'JSON, for a home automation']], typed.way, 'How it is sent', (v) => { typed.way = v; }), go);
        out.push(p('An address of yours that a phone app or a home automation gave you. Only the short text goes there, such as "Put in T5, 3/8 end mill". Without an address nothing is sent.'), f);
      }
    } else if (shop && shop.set) out.push(p('It also calls an address of the shop.'));
    body.replaceChildren(...out);
  }
  box.ontoggle = () => { if (box.open) load(); else draw(); };

  for (const e of [doc.getElementById('b-estop')]) if (e) e.addEventListener('click', () => { pressed = now(); });
  load();
  return {
    onState(s, isLive) {
      mock = s.backend !== 'linuxcnc';
      live = isLive;
      const got = newsOf(s.call || null, { ...mine, quiet: now() - pressed < SAME_PRESS, first }), news = got.heard !== mine.heard;
      if (news) { mine.heard = got.heard; keep.set('call.heard', got.heard); }
      if (got.seen !== mine.seen) { mine.seen = got.seen; keep.set('call.seen', got.seen); }
      first = false;
      last = s.call || null;
      if (live && isOn() && !audio && !tried) { tried = true; wake(); }         // (a page in a window of its own may be allowed to at once)
      if (got.ring) { if (isOn()) { ring(last.kind); notify(last); } if (box.open) setTimeout(load, 1500); }          // (how it went to the address)
      draw();
      screen();
    },
  };
}
