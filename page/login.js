// login.js - who may only look and who may run the machine (login.py), for every page: a small sign that says it, and a small
// panel to log in when something was tried that takes the password.
//
// The service decides: a request that takes the password is answered 401, and this sees that go by, for whatever part of the page
// sent it. The panel opens by itself only after somebody did something, never for what a page asks for on its own. Nothing is sent
// a second time after logging in: what moves a machine is pressed again. The panel covers no E-stop, it has one of its own. What is typed in
// it is seen by nothing else on the page (Classic takes every key for the control's).
// Where nothing is asked, in the simulator and in the online copy, there is no sign and no panel.
import { seen } from './link.js';

const JUST_NOW = 5000;       // ms after a touch or a key that a refusal belongs to
const STOP = /"(?:cmd":"(?:estop|motion_stop)|action":"cont_stop)"/;

const CSS = `
#who { display: inline-flex; align-items: center; gap: 8px; color: #9b9da5; font-size: 13px; white-space: nowrap; }
#who i { font-style: normal; }
#login { position: fixed; z-index: 900; top: 68px; right: 12px; width: min(340px, calc(100vw - 24px)); padding: 16px; display: grid; gap: 10px; color: #ecebe6; background: #232529; border: 1px solid #565962; border-radius: 12px; box-shadow: 0 12px 40px #000a; font: 15px/1.45 "Segoe UI", Roboto, "DejaVu Sans", sans-serif; }
#login[hidden] { display: none; }
#login h2, #login p { margin: 0; } #login h2 { font-size: 17px; } #login p { color: #c3c4c9; } #login p.bad { color: #ff9a94; } #login p:empty { display: none; }
#login form { display: grid; gap: 10px; margin: 0; }
#login input { width: 100%; box-sizing: border-box; min-height: 46px; padding: 0 12px; font-size: 16px; color: #ecebe6; background: #0f1012; border: 1px solid #565962; border-radius: 8px; }
#login .user { position: absolute; width: 1px; height: 1px; min-height: 0; padding: 0; border: 0; opacity: 0; pointer-events: none; }
#login button, #login a.go { min-height: 46px; padding: 0 14px; font: 600 14px "Segoe UI", Roboto, "DejaVu Sans", sans-serif; color: #ecebe6; background: none; border: 1px solid #565962; border-radius: 8px; cursor: pointer; }
#login a.go { display: flex; align-items: center; justify-content: center; text-decoration: none; }
#login .go { color: #17181a !important; background: #ecebe6 !important; }
#login .stop { color: #fff; background: #dc3d43; border-color: #dc3d43; }
#login .row { display: flex; gap: 8px; } #login .row > * { flex: 1; }
@media (max-width: 760px) { #who i { display: none; } }
`;

/** one request to the login: its answer, or why there is none */
export async function askLogin(body, fetch_ = fetch) {
  try {
    const r = await fetch_('/api/login', body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
    if (r.status === 404) return null;                     // a copy without a login
    return await r.json();
  } catch { return { ok: false, message: 'No connection to the machine service' }; }
}

/** where a login leads: a page of this console, never anywhere else */
export const pageAfter = (search) => { const to = new URLSearchParams(search).get('then') || '/'; return /^\/(?:[\w-]+\.html|run)?$/.test(to) && to !== '/login.html' ? to : '/'; };

/** the words of the sign: [text, button], or null where nothing is asked */
export function signOf(who) {
  if (!who || (!who.set && who.may === 'run')) return null;
  if (who.may === 'run') return ['', 'Log out'];
  return [who.may === 'look' ? 'Looking only' : 'Logged out', 'Log in'];
}

/** at: the element the sign goes into, before: the one it goes in front of; runs: where Log out goes instead for who may run the machine; dress: a class for its button. changed(who): it is somebody else now */
export function startLogin({ at, before = null, runs = null, dress = '', changed = () => {}, win = window, doc = document }) {
  const plain = win.fetch;
  const post = (body) => askLogin(body, (...a) => plain.call(win, ...a));
  const el = (tag, cls = '', text = '') => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  let who = null, box = null, acted = -Infinity;
  const now = () => performance.now();

  const css = () => { if (!doc.getElementById('login-css')) { const s = el('style', '', CSS); s.setAttribute('id', 'login-css'); doc.head.append(s); } };
  function sign() {
    const say = signOf(who);
    let s = doc.getElementById('who');
    if (!say) { if (s) s.remove(); return; }
    if (!s) { css(); s = el('span'); s.setAttribute('id', 'who'); }
    if (s.dataset.says === say.join()) return;
    if (runs && who.may === 'run') runs.append(s); else if (before) before.before(s); else at.append(s);
    s.dataset.says = say.join();
    s.className = who.may || 'out';
    const b = el('button', dress || (who.may === 'run' ? 'top-btn' : ''), say[1]);
    b.type = 'button';
    b.onclick = async () => { if (who.may === 'run') { leave(); return; } await look(); if (who.may !== 'run') open(); };      // (perhaps in another tab, meanwhile)
    s.replaceChildren(...(say[0] ? [el('i', '', say[0])] : []), b);
  }
  function isNow(next) {
    if (!next || !('may' in next)) return;
    const was = who && who.may;
    who = next;
    sign();
    if (who.may === 'run') close();
    else if (!who.may && was !== '') open();                       // (once: "Later" is taken for an answer)
    if (was !== null && was !== who.may) changed(who);
  }
  const look = async () => { isNow(await post(null)); return who; };

  function build() {
    css();
    box = el('div');
    box.setAttribute('id', 'login');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Log in');
    doc.body.append(box);
  }
  function draw() {
    const title = el('h2', '', who.set || !who.real ? 'Log in' : 'No password yet'), says = el('p'), note = el('p', 'bad');
    note.setAttribute('role', 'alert');
    const stop = el('button', 'stop', 'E-STOP'), later = el('button', '', who.may ? 'Only look' : 'Later');
    stop.type = later.type = 'button';
    stop.onclick = async () => { const r = await win.fetch('/api/cmd', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"cmd":"estop"}' }).then((q) => q.json()).catch(() => null); note.textContent = r && r.ok ? 'E-stop is on' : 'The E-stop did not get through: use the one on the machine'; };
    later.onclick = close;
    const row = el('div', 'row');
    row.append(later, stop);
    if (!who.set || who.broken) {
      says.textContent = who.broken ? 'The file with the password can\'t be used. Set a new one on the machine\'s computer: python3 server/server.py --set-password'
        : who.here ? 'This machine can be watched and stopped, nothing else, until a password is set.'
          : 'This machine can be watched and stopped, nothing else, until a password is set. That is done at the machine: open this page on its own screen, or type python3 server/server.py --set-password there.';
      const go = el('a', 'go', 'Set a password');
      go.href = '/login.html';
      box.replaceChildren(title, says, ...(who.here && !who.broken ? [go] : []), note, row);
      return;
    }
    says.textContent = who.may ? 'Running the machine and changing things takes the password.' : 'This page needs the password again. A cut that runs goes on.';
    const form = el('form'), user = el('input', 'user'), word = el('input'), go = el('button', 'go', 'Log in');
    Object.assign(user, { type: 'text', name: 'username', autocomplete: 'username', value: 'mill', tabIndex: -1, readOnly: true });
    user.setAttribute('aria-hidden', 'true');
    Object.assign(word, { type: 'password', name: 'password', autocomplete: 'current-password', enterKeyHint: 'go' });
    word.setAttribute('id', 'login-word');
    word.setAttribute('aria-label', 'Password');
    word.setAttribute('autocapitalize', 'off');
    go.type = 'submit';
    form.append(user, word, go);
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (go.disabled || !word.value) return;
      go.disabled = true;
      note.textContent = '';
      const r = await post({ action: 'login', password: word.value });
      go.disabled = false;
      word.value = '';
      if (r && r.ok) {
        isNow(r);
        win.dispatchEvent(new CustomEvent('login-new'));           // the stream of states is asked for anew (link.js)
        if (who.may === 'run') return;
        close();
      } else { note.textContent = (r && r.message) || 'That did not work'; word.focus(); }
    };
    box.replaceChildren(title, says, form, note, row);
  }
  const shown = () => !!box && !box.hidden;
  function open() {
    if (!who || shown()) return;
    if (!box) build();
    draw();
    box.hidden = false;
    const f = doc.activeElement, types = f && /^(input|textarea|select)$/i.test(f.tagName);
    const word = doc.getElementById('login-word');
    if (word && !types) word.focus();                              // nobody is interrupted in the middle of a word
  }
  function close() { if (box) { box.hidden = true; box.replaceChildren(); } }
  async function leave() {
    const r = await post({ action: 'logout' });
    isNow(r);
    win.dispatchEvent(new CustomEvent('login-new'));
  }

  // what is typed in the panel is for the panel
  for (const n of ['keydown', 'keyup', 'keypress', 'paste']) win.addEventListener(n, (e) => {
    if (shown() && box.contains(e.target)) {
      e.stopImmediatePropagation();
      // Esc ends a jog and GO HOME on the other pages, and the panel may have opened by itself a moment ago: it does so from here too
      if (n === 'keydown' && e.key === 'Escape') { close(); win.fetch('/api/jog', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"action":"cont_stop"}' }).catch(() => {}); }
      return;
    }
    if (n === 'keydown') acted = now();
  }, true);
  for (const n of ['pointerdown', 'pointerup', 'change', 'drop']) win.addEventListener(n, () => { acted = now(); }, true);
  win.addEventListener('login', (e) => isNow(e.detail));           // the service says it in the stream of states
  win.fetch = async (...a) => {
    const from = now();
    // (when this page last heard of the machine: an order to move that comes too late is refused)
    if (seen() && a[1] && a[1].method === 'POST' && typeof a[0] === 'string' && a[0].startsWith('/api/')) a[1] = { ...a[1], headers: { ...a[1].headers, 'X-Seen': seen() } };
    // the service ends a connection that was quiet for a minute. A stop that is sent at that very moment is lost, so it goes out once more, at once
    const r = await plain.call(win, ...a).catch((err) => { if (a[1] && STOP.test(String(a[1].body)) && now() - from < 1000) return plain.call(win, ...a); throw err; });
    if (r.status === 401) {
      // (what is only looked through or checked while typing asks for nothing by itself)
      const mine = now() - acted < JUST_NOW && a[1] && a[1].method === 'POST' && !/"action":"(preview|check_\w+)"/.test(String(a[1].body).slice(0, 200));
      if (mine || !who || who.may) look().then(() => { if (mine && who && who.may !== 'run') open(); });
    }
    return r;
  };
  const ready = look();
  return { ready, open, may: () => (who ? who.may : 'run'), who: () => who };
}
