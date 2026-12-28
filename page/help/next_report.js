// next_report.js - "Report a problem" in the menu: a small sheet beside the panel, where the handbook opens, with two fields: what went wrong, and what goes with it (the version, the browser,
// the open part's name and the first lines of its program). All that would go out stands there to read and to change. Nothing is sent from here: "Copy" copies it, "Open a report on GitHub" opens
// GitHub's own form with it filled in (.github/ISSUE_TEMPLATE/wrong.yml), and only the person sends that. Fetched when somebody opens it (later.js). Looks: next_help.css. Tests: test_next_report.mjs.
import { versionIn } from './version.js';

const FORM = 'https://github.com/clowrey/convomill/issues/new';
/** letters in an address, as it is when it is packed once more: that is what GitHub does for someone who is not signed in yet, and from some 7000 on its page to sign in fails (tried 2026-12-27) */
export const MOST = 6000;
export const longOf = (url) => encodeURIComponent(url).length;
const LINES = 12, WIDE = 110;                // of the program's beginning

/** 'Mozilla/5.0 (...) Chrome/143...' -> 'Chrome 143, Windows': no more than that is needed */
export function browserOf(agent = '') {
  const of = [[/\bEdg(?:e|A|iOS)?\/(\d+)/, 'Edge'], [/\b(?:Firefox|FxiOS)\/(\d+)/, 'Firefox'], [/\bOPR\/(\d+)/, 'Opera'], [/(?:Chrome|CriOS)\/(\d+)/, 'Chrome'], [/\bVersion\/(\d+)[\d.]*.*Safari/, 'Safari']];
  const on = [[/Android/, 'Android'], [/iPhone|iPad/, 'iPhone or iPad'], [/Windows/, 'Windows'], [/Mac OS X/, 'Mac'], [/Linux|X11/, 'Linux']];
  const b = of.find(([is]) => is.test(agent)), s = on.find(([is]) => is.test(agent));
  return [b ? `${b[1]} ${b[0].exec(agent)[1]}` : 'another browser', s ? s[1] : ''].filter(Boolean).join(', ');
}
/** without what is nobody's business: addresses, paths on somebody's computer, prices */
export const cleaned = (text) => String(text)
  .replace(/\b\w+:\/\/[^\s)]+/g, '...').replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '...')
  .replace(/\b[A-Za-z]:\\[^\s)]*|\\\\[\w.-]+\\[^\s)]*/g, '...').replace(/(^|[\s("'=:])(?:~|\.{1,2})?\/[A-Za-z][\w.-]*\/[^\s)]*/g, '$1...')
  .replace(/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g, '...').replace(/\b[\w-]+\.(?:local|lan)\b/gi, '...')
  .replace(/[$€£]\s?\d[\d.,]*|\b\d[\d.,]*\s?(?:[$€£]|(?:USD|EUR|GBP|DOLLARS?)\b)/gi, '...');
/** the comments that a program begins with */
export function headOf(gcode) {
  const out = [];
  for (const q of String(gcode || '').split('\n', 400)) {
    const line = q.trim();
    if (!line || line === '%') continue;
    if (!/^[(;]/.test(line)) break;
    out.push(line.length > WIDE ? `${line.slice(0, WIDE)}...` : line);
  }
  return out.length > LINES ? [...out.slice(0, LINES), `(and ${out.length - LINES} lines more)`] : out;
}
/** where: 'online' | 'demo' | 'pretended' | 'mill' */
const WHERE = { online: 'the online copy', demo: 'the demo on an own computer, without LinuxCNC', pretended: 'on an own computer, with a simulated LinuxCNC', mill: 'on an own computer, with the LinuxCNC of a mill' };
/** what goes with it: {version, where, agent, name, kind, gcode} -> text */
export function aboutIt({ version, where, agent, name, kind, gcode }) {
  const head = headOf(gcode);
  return cleaned([`ConvoMill ${version}, ${WHERE[where] || WHERE.demo}`, `Browser: ${browserOf(agent)}`, name ? `Part: ${name}${kind ? ` (${kind})` : ''}` : 'Part: none is open', ...(head.length ? ['Its program begins with:', ...head] : [])].join('\n'));
}
const at = (form, title, what, about) => `${FORM}?${new URLSearchParams({ template: form, title, ...(what ? { what } : {}), with: about })}`;
/** GitHub's form filled in: {url, all: everything is in it}. An address has only so much room: the program's lines go first, from the end, then the words, which are to be pasted there */
export function addressOf({ what = '', about = '', title = '', form = 'wrong.yml' }, most = MOST) {
  title = title.slice(0, 80);
  const lines = about.split('\n');
  let url = at(form, title, what, about), all = true;
  while (longOf(url) > most && lines.length > 3) { all = false; lines.pop(); url = at(form, title, what, `${lines.join('\n')}\n...`); }
  if (longOf(url) > most) { all = false; url = at(form, title, 'It was too long to come along: it is copied, so paste it here.', lines.join('\n').slice(0, 300)); }
  return { url, all };
}
/** all of it as one text */
export const wholeText = ({ what = '', about = '' }) => `${what.trim() ? `${what.trim()}\n\n` : ''}${about.trim()}\n`;

/** ctx: {el, keep, main: where it opens, agent, now(): {where, name, kind, gcode, file: 'part' | 'program' | '' what can be saved of it to attach}, save(kind): saves that file, close(): another sheet there is shut} */
export function createReport(ctx, doc = document, win = window) {
  const { el, keep } = ctx, version = versionIn(doc);
  let box = null, what = null, about = null, told = null, line = null, part = null, link = null, cut = null, given = '', of = null;
  const isOpen = () => !!box && !box.hidden;
  const button = (text, act, cls = '') => { const b = el('button', cls, text); b.type = 'button'; b.onclick = act; return b; };
  const all = () => wholeText({ what: what.value, about: about.value });
  const say = (text) => { told.textContent = text; };
  async function copied() {
    try { await win.navigator.clipboard.writeText(all()); return true; } catch { /* (a page that came over plain HTTP from another computer has no clipboard: the old way) */ }
    const t = el('textarea'), was = doc.activeElement;
    t.value = all();
    box.append(t);
    t.focus({ preventScroll: true });
    t.select();
    let ok = false;
    try { ok = doc.execCommand('copy'); } catch { /* it is said */ }
    t.remove();
    if (was && was.focus) was.focus({ preventScroll: true });
    return ok;
  }
  const titleNow = () => { const w = what.value.trim().split('\n')[0]; return w ? (w.length > 70 ? `${w.slice(0, 67)}...` : w) : ctx.now().name ? `Something is wrong with ${ctx.now().name}` : ''; };
  function address() {
    link.href = addressOf({ what: what.value.trim(), about: about.value.trim(), title: titleNow() }).url;
    cut.href = addressOf({ about: about.value.trim(), title: ctx.now().name ? `Cut: ${ctx.now().name}` : 'Cut: ', form: 'cut.yml' }).url;
  }
  function make() {
    box = el('section');
    box.setAttribute('id', 'report');
    box.setAttribute('aria-labelledby', 'report-title');
    const title = el('h2', '', 'Report a problem'), bar = el('div', 'bar'), body = el('div', 'scroll');
    title.setAttribute('id', 'report-title');
    bar.append(title, el('span', 'grow'), button('Close', close, 'out'));
    what = el('textarea'); about = el('textarea', 'mono');
    Object.assign(what, { rows: 5, placeholder: 'I pressed ... and then ...', value: keep.get('report', '') });
    Object.assign(about, { rows: 11, spellcheck: false });
    what.oninput = () => { keep.set('report', what.value); address(); };
    about.oninput = address;
    const field = (text, of) => { const l = el('label'); l.append(el('span', 'lbl', text), of); return l; };
    // (an anchor and not a button: the browser opens it in a tab of its own, and says where it leads. noreferrer: GitHub is not told the address of this page)
    const leads = (text, cls) => { const a = el('a', cls, text); Object.assign(a, { target: '_blank', rel: 'noopener noreferrer' }); return a; };
    link = leads('Open a report on GitHub', 'go'); cut = leads('It went well, or you measured it? Tell how the cut went', 'other');
    link.onclick = () => {
      const whole = addressOf({ what: what.value.trim(), about: about.value.trim(), title: titleNow() }).all;
      keep.set('report', '');
      if (whole) say('It opens in a new tab. It is sent when you press Create there.');
      else copied().then((ok) => say(ok ? 'It was too long for the address. All of it is copied: paste it there.' : 'It was too long for the address: copy it from here and paste it there.'));
    };
    const row = el('div', 'report-row');
    row.append(link, button('Copy', async () => { const ok = await copied(); if (ok) keep.set('report', ''); say(ok ? 'Copied' : 'It could not be copied: mark it and copy it by hand'); }));
    told = el('p', 'told');
    told.setAttribute('role', 'status');
    part = el('div', 'report-part');
    line = el('p', 'dim', 'Nothing is sent before you press a button, and only what stands here. GitHub opens with it filled in; you need an account there, which is free. What you send there can be read by everybody.');
    body.append(field('What went wrong, and what did you expect?', what), field('This goes with it. Change it, or take out what you like', about), row, told, line, part, cut);
    box.append(bar, body);
    ctx.main.append(box);
    for (const n of ['pointerenter', 'focusin']) box.addEventListener(n, follow);
    // (on a phone it lies over all: when the page goes somewhere else, that is to be seen)
    if (win.MutationObserver) new win.MutationObserver(() => { if (win.innerWidth <= 760) close(); }).observe(ctx.main, { attributes: true, attributeFilter: ['data-view', 'data-section'] });
    doc.addEventListener('keydown', (e) => { if (e.key === 'Escape' && isOpen() && !e.defaultPrevented) close(); });
  }
  /** what stands in it is about the part that is open now: another one can be opened beside it */
  function follow() {
    const now = ctx.now(), text = aboutIt({ version, agent: ctx.agent, ...now }), key = `${now.file}\n${text}`;
    if (key === of) return;
    of = key;
    if (!about.value.trim() || about.value === given) about.value = given = text;          // (what somebody changed in it stays)
    part.replaceChildren(...(now.file ? [el('p', '', now.file === 'part' ? 'Is it about this part? Then its file helps most. Save it, and drag it into the report on GitHub.' : 'Is it about this program? Save it, and drag it into the report on GitHub.'),
      button(now.file === 'part' ? 'Save the part to attach it' : 'Save the program to attach it', () => ctx.save(now.file)),
      el('p', 'dim', now.file === 'part' ? 'All of the part is in that file, with its drawing and its program. Attach it only if anybody may see it.' : 'Attach it only if anybody may see it.')] : []),
    el('p', 'dim', 'A drawing or a STEP file that would not come in: put it into a ZIP file and attach that.'));
    address();
  }
  function open() {
    if (ctx.close) ctx.close();
    if (!box) make();
    say('');
    follow();
    box.hidden = false;
    what.focus({ preventScroll: true });
  }
  function close() { if (box) box.hidden = true; }
  return { open, close, isOpen };
}
