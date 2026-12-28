// gcode_text.js - the G-code as one listing: every line, its number beside it. Plain G-code is typed over right here
// and saved as a whole; what was made from a conversational program can only be read. A long listing is drawn only
// where it is looked at, so half a million lines scroll like twenty.
const ROW = 26;                       // the height of a line, as in page.css
export const EDIT_MOST = 40000;       // lines a text box still takes without a wait at each key

const tidy = (t) => String(t || '').replace(/\r\n/g, '\n').replace(/\s+$/, '');
/** the first line in which two texts differ, 1-based; 0: they are the same */
export function firstChange(a, b) {
  const [p, q] = [tidy(a).split('\n'), tidy(b).split('\n')];
  for (let i = 0; i < Math.max(p.length, q.length); i++) if (p[i] !== q[i]) return i + 1;
  return 0;
}
/** which lines a window of a listing shows: [from, to), a few more on both sides */
export const windowOf = (top, height, count, row = ROW, more = 12) => [Math.max(0, Math.floor(top / row) - more), Math.min(count, Math.ceil((top + height) / row) + more)];

/**
 * ctx: {post(url, body), say, info, onPick(line): a line was tapped, onChange(): typed, saved or put back, onCopy(): text was copied from here}
 */
export function createGcodeText(ctx) {
  const $ = (id) => document.getElementById(id);
  const ta = $('ng-text'), view = $('ng-view'), gutter = $('ng-gutter'), rows = $('ng-rows'), marks = $('ng-marks');
  let title = '';                     // the program it is
  let base = '';                      // its text, as the service has it
  let lines = [''];
  let edit = false;                   // typed over here, or only read
  let shown = false;
  let found = [];                     // what can't be read: [{line, level, text}]
  let fault = null;                   // why it was not saved: {line, text}
  let elsewhere = false;              // the program was changed by somebody else while text was typed here
  let picked = 0, now = 0;
  let saving = null, checkTid = 0, checkNo = 0;
  const drafts = new Map();           // what was typed and not saved when another program came: title -> {base, text}

  const dirty = () => edit && tidy(ta.value) !== base;
  const box = () => (edit ? ta : view);
  const caret = () => ta.value.slice(0, ta.selectionStart).split('\n').length;

  /** the program that is open now; made: from what its G-code is made, '' when it is the program itself; locked: nothing may be typed */
  function load({ title: name, gcode, made = '', locked = false }) {
    const text = tidy(gcode);
    if (dirty() && name === title && text !== base) { elsewhere = text !== tidy(ta.value); if (!elsewhere) base = text; render(); return; }
    if (dirty() && name !== title) { drafts.set(title, { base, text: ta.value }); ctx.say(`Another program was opened. What was typed in ${title} is not saved: open it again to go on`); }
    const other = name !== title || text !== base;
    [title, elsewhere, fault] = [name, false, other ? null : fault];
    const count = text.split('\n').length;
    const was = edit;
    edit = !made && !!text && count <= EDIT_MOST;
    ta.readOnly = locked;
    if (other || was !== edit) {
      const keepTyped = dirty() && !other;
      base = text;
      if (edit && !keepTyped && tidy(ta.value) !== text) { const top = ta.scrollTop; ta.value = text; ta.setSelectionRange(0, 0); ta.scrollTop = top; }
      if (!edit) ta.value = '';
      found = [];
      picked = now = 0;
    }
    const draft = edit && drafts.get(name);
    if (draft) {
      drafts.delete(name);
      ta.value = draft.text;
      elsewhere = draft.base !== base;                       // it was changed meanwhile: Save does not go over that
      if (elsewhere) base = draft.base;
    }
    lines = edit ? tidy(ta.value).split('\n') : text.split('\n');
    $('ng-why').textContent = made ? `Made from ${made}: change it there` : !edit && text ? 'Too long to change here: change the file, and open it again' : locked ? 'Program input is inhibited (PI1)' : text ? 'Type over it, then save' : '';
    if (shown) { sizeUp(); render(); }
  }
  function sizeUp() {
    ta.hidden = !edit;
    view.hidden = edit;
    if (edit) return;
    const widest = lines.reduce((n, l) => Math.max(n, l.length), 0);
    rows.style.height = `${lines.length * ROW + 40}px`;
    rows.style.width = `max(100%, ${widest + 3}ch)`;
  }
  // only what is in the window is there: numbers, lines, and the marks behind them
  function draw() {
    const b = box(), [from, to] = windowOf(b.scrollTop, b.clientHeight || 600, lines.length);
    gutter.firstElementChild.style.transform = `translateY(${from * ROW - b.scrollTop}px)`;
    gutter.firstElementChild.textContent = Array.from({ length: to - from }, (_v, i) => from + i + 1).join('\n');
    const bars = [[now, 'now'], [picked, 'sel'], ...found.filter((f) => f.line).map((f) => [f.line, f.level]), ...(fault && fault.line ? [[fault.line, 'error']] : [])].filter(([n]) => n > from && n <= to);
    marks.replaceChildren(...bars.map(([n, kind]) => { const d = document.createElement('div'); d.className = kind; d.style.top = `${(n - 1) * ROW + 6 - b.scrollTop}px`; return d; }));
    if (edit) return;
    rows.firstElementChild.style.top = `${from * ROW}px`;
    rows.firstElementChild.textContent = lines.slice(from, to).join('\n');
  }
  function render() {
    const d = dirty(), bad = fault || found.find((f) => f.level === 'error') || null, warn = bad || found[0] || null;
    $('ng-dirty').hidden = !d;
    $('ng-why').hidden = d;
    $('ng-save').hidden = $('ng-back').hidden = !d;
    $('ng-save').disabled = !!saving;
    const text = elsewhere ? 'This program was changed somewhere else meanwhile, and Save does not write over that. Put back shows it as it is now' : warn ? `${warn.line && !/^Line /.test(warn.text) ? `Line ${warn.line}: ` : ''}${warn.text}` : '';
    $('ng-note').hidden = !text || !edit;
    $('ng-note').textContent = text;
    $('ng-note').classList.toggle('bad', !!bad || elsewhere);
    draw();
    ctx.onChange();
  }
  function goTo(n, middle = true) {
    if (!n) return;
    const b = box(), y = (n - 1) * ROW;
    if (middle || y < b.scrollTop || y > b.scrollTop + b.clientHeight - 2 * ROW) b.scrollTop = Math.max(0, y - b.clientHeight / 2 + ROW);
    draw();
  }

  async function check() {
    const no = (checkNo += 1), text = ta.value;
    try {
      const r = await ctx.post('/api/edit', { action: 'check_gcode', text });
      if (no !== checkNo || text !== ta.value) return;
      found = r.messages || [];
      render();
    } catch { /* offline for a moment: the next key asks again */ }
  }
  ta.addEventListener('input', () => {
    lines = ta.value.split('\n');
    fault = null;
    picked = 0;
    clearTimeout(checkTid);
    checkTid = setTimeout(check, 400);
    render();
  });
  ta.addEventListener('scroll', draw);
  view.addEventListener('scroll', draw);
  for (const b of [ta, view]) b.addEventListener('copy', () => { if (ctx.onCopy) ctx.onCopy(); });
  new ResizeObserver(() => { if (shown) draw(); }).observe(view.parentElement);
  // a tap on a line shows its cut. While text is typed the numbers are not the program's any more
  const pick = (n) => {
    if (n < 1 || n > lines.length || dirty()) { if (dirty()) { picked = 0; draw(); } return; }
    picked = n;
    draw();
    ctx.onPick(n);
  };
  const at = (e) => { const b = box(); return Math.floor((e.clientY - b.getBoundingClientRect().top - 6 + b.scrollTop) / ROW) + 1; };
  view.addEventListener('click', (e) => { if (!String(getSelection())) pick(at(e)); });
  ta.addEventListener('click', () => { if (ta.selectionStart === ta.selectionEnd) pick(caret()); });
  gutter.addEventListener('click', (e) => { const n = at(e); if (edit && n <= lines.length) { const a = lines.slice(0, n - 1).join('\n').length + (n > 1 ? 1 : 0); ta.setSelectionRange(a, a); } pick(n); });
  gutter.addEventListener('wheel', (e) => { box().scrollTop += e.deltaY; }, { passive: true });
  ta.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); put(); } });

  /** the typed text into the program: checked, written and loaded, or true at once when there is none */
  function put() {
    if (saving) return saving;
    if (!dirty()) return Promise.resolve(true);
    const text = ta.value;
    saving = (async () => {
      try {
        ctx.info('Checking and saving');
        const r = await ctx.post('/api/edit', { action: 'set_gcode', title, base, text });
        if (r.messages) found = r.messages;
        if (!r.ok) {
          fault = r.changed ? null : { line: r.line || null, text: r.message || 'It was not saved' };
          elsewhere = elsewhere || !!r.changed;
          ctx.say(r.message || 'It was not saved');
          if (shown && r.line) goTo(r.line);
          return false;
        }
        [base, title, fault, elsewhere] = [tidy(text), r.name || title, null, false];
        ctx.info(r.message);
        return !dirty();
      } catch {
        ctx.say('No connection to the machine service: it is not saved yet');
        return false;
      } finally {
        saving = null;
        render();
      }
    })();
    render();
    return saving;
  }
  $('ng-save').onclick = put;
  async function putBack() {
    if (elsewhere) { const p = await ctx.latest(); title = p.title; base = tidy(p.gcode); }
    const n = firstChange(ta.value, base);
    ta.value = base;
    lines = base.split('\n');
    [found, fault, elsewhere] = [[], null, false];
    render();
    goTo(Math.min(n, lines.length), false);
  }
  $('ng-back').onclick = putBack;

  return {
    load, put, dirty,
    /** what is typed and not saved goes */
    drop: async () => { if (dirty()) await putBack(); },
    unsaved: () => !!saving || dirty(),
    /** text typed for a program that is not open now */
    left: () => drafts.size > 0,
    show(on) { shown = on; if (on) { sizeUp(); render(); } else { picked = 0; } },
    /** the line that is being cut, 0: none */
    now(n) { if (n === now) return; now = n; if (shown && n && !dirty()) goTo(n, false); else if (shown) draw(); },
    goTo,
  };
}
