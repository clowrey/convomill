// prog2.js - PROG 2: the program as plain text, typed like a text editor.
//
// PROG 1 (editor.js) edits one event at a time through boxes. Here the whole program is a text
// box: type a line as on the control ("3 X2 Y1.5 Z-.1 W.1 R.25 F12", or the full "N12(3)X2...$"),
// press Enter and the line is tidied (N number between its neighbours, the event in brackets,
// a $ at the end) and a new line starts. The right side explains the line the cursor is on: the
// event, each of its words with what it means, the words still needed, and the program check's
// messages for that line. A line goes into the program (the same program PROG 1 edits) when it
// is done: on Enter, or when the cursor leaves it, as long as the text checks out. A line with an
// error stays out (marked red) until it is fixed.
import { parseCode, formatCode, activeSpecFor, buildTypeMenuSections } from './editor.js';

const TAG_RE = /^\s*(\/)?\s*(?:N\s*(\d+(?:\.\d*)?|\.\d+)\s*)?\(\s*([0-9A-Z])\s*(\/)?\s*\)(.*)$/i;
const SHORT_RE = /^(?:\/\s*)?(?:N\s*(?:\d+(?:\.\d*)?|\.\d+)\s*)?(?:[0-9]|[CESPRTGM](?=\s))/i;
const EIA_RE = /^\s*\/?\s*(?:N\s*(?:\d+(?:\.\d*)?|\.\d+)\s*)?(?:(?:[A-Z]\s*[+-]?(?:\d+\.?\d*|\.\d+)|\([^)]*\))\s*)+[$#]?\s*$/i;
const END_RE = /^\s*(?:E|END|%)\s*[$#]?\s*$/i;
const WORD_RE = /([A-Z])\s*([+-]?(?:\d+\.?\d*|\.\d+))/g;

// the N number a line starts with, as a number (null: none)
export function lineSeq(line) {
  const m = String(line).match(/^\s*\/?\s*N\s*(\d+(?:\.\d*)?|\.\d+)/i);
  return m ? parseFloat(m[1]) : null;
}

// the N number for a line between prev and next (numbers or null), as an inserted event gets
export function seqBetween(prev, next) {
  const p = prev == null ? 0 : prev;
  if (next == null || next - p > 1 + 1e-6 || next <= p) return String(Math.floor(p) + 1);
  return (0.5 * (p + next)).toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
}

// the N numbers of the nearest numbered lines above and below line i
export function neighbourSeqs(lines, i) {
  let prev = null, next = null;
  for (let k = i - 1; k >= 0 && prev == null; k--) prev = lineSeq(lines[k]);
  for (let k = i + 1; k < lines.length && next == null; k++) next = lineSeq(lines[k]);
  return [prev, next];
}

// own: the program's name now. It can be one character, which by itself would look like an event
function isNameLine(lines, i, own = '') {
  const s = String(lines[i] || '').trim();
  const mine = !!own && s.replace(/[$#]$/, '').toUpperCase() === `(${own.toUpperCase()})`;
  if (!mine && (!/^\([^)]*\)\s*[$#]?$/.test(s) || TAG_RE.test(s) && /^\(\s*[0-9CESPRTGMX]\s*\/?\s*\)/i.test(s))) return false;
  for (let k = 0; k < i; k++) if (String(lines[k]).trim()) return false;
  return true;
}

// lines are compared without blank lines and outer spaces (a blank line is not a change)
export function normText(text) {
  return String(text).split('\n').map((l) => l.trim()).filter(Boolean).join('\n');
}

// the program's text after a change went in, with the blank lines the typed text had kept where
// they were (the new line the cursor is on stays). sent: the typed text; prog: the program's.
export function keepBlankLines(sent, prog) {
  const out = String(prog).split('\n');
  const res = [];
  let k = 0;
  for (const l of String(sent).split('\n')) {
    if (!l.trim()) res.push('');
    else if (k < out.length) res.push(out[k++]);
  }
  while (k < out.length) res.push(out[k++]);
  return res.join('\n');
}

// the errors that keep the text out of the program: those on lines that are new or changed
// (errors the program already had, or about the program as a whole, don't hold up an edit)
export function blockingErrors(messages, textLines, baseText) {
  const known = new Set(String(baseText).split('\n').map((l) => l.trim()));
  return (messages || []).filter((m) => m.level === 'error' && m.line != null && !known.has(String(textLines[m.line - 1] ?? '').trim()));
}

// what a line is: {kind: empty|name|end|event|eia|bad, seq, eid, fields, short, error}
export function describeLine(lines, i, specOf, cycleOf, own = '') {
  const raw = String(lines[i] ?? '');
  const s = raw.trim();
  if (!s) return { kind: 'empty' };
  if (isNameLine(lines, i, own)) return { kind: 'name', name: s.replace(/^\(\s*|\s*\)\s*[$#]?$/g, '').toUpperCase() };
  if (END_RE.test(s)) return { kind: 'end' };
  const u = s.toUpperCase();
  const t = u.match(TAG_RE);
  if (t) {
    const eid = t[3];
    const body = t[5].replace(/[$#].*$/, '');
    const fields = {};
    if (eid === 'T') fields.T = body.trim();
    else for (const w of body.matchAll(WORD_RE)) if (fields[w[1]] == null) fields[w[1]] = w[2];
    const bad = eid !== 'T' && body.replace(WORD_RE, '').trim();
    return { kind: 'event', seq: t[2] ?? null, eid, fields, short: false,
             error: !specOf(eid) ? eid + ' is not an event type' : bad ? 'Can\'t read "' + bad.slice(0, 12) + '"' : '' };
  }
  if (SHORT_RE.test(u)) {
    const r = parseCode(u, null, specOf, cycleOf);
    const seq = (u.match(/^\s*\/?\s*N\s*(\d+(?:\.\d*)?|\.\d+)/) || [])[1] ?? null;
    if (r.error) return { kind: 'bad', seq, error: r.error, short: true };
    return { kind: 'event', seq, eid: r.event_id, fields: r.fields, short: true, error: '' };
  }
  if (EIA_RE.test(u)) {
    const fields = {};
    for (const w of u.replace(/\([^)]*\)/g, '').replace(/^\s*\/?\s*N\s*[\d.]+/, '').matchAll(WORD_RE)) fields[w[1]] = (fields[w[1]] ? fields[w[1]] + ' ' : '') + w[2];
    return { kind: 'eia', seq: (u.match(/^\s*\/?\s*N\s*(\d+(?:\.\d*)?|\.\d+)/) || [])[1] ?? null, fields };
  }
  return { kind: 'bad', error: 'Start the line with the event number, e.g. 3 X2 Y1.5 (or N12(3)X2Y1.5$)' };
}

// the line as the program writes it: N number, (event), words, $. {text, error}
export function tidyLine(lines, i, specOf, cycleOf, own = '') {
  const raw = String(lines[i] ?? '');
  const d = describeLine(lines, i, specOf, cycleOf, own);
  if (d.kind === 'empty') return { text: '' };
  if (d.kind === 'bad') return { text: raw.trim().toUpperCase(), error: d.error };
  if (d.kind === 'name') return { text: '(' + d.name + ')' };
  if (d.kind === 'end') return { text: 'END' };
  if (d.kind === 'eia') return { text: raw.trim().toUpperCase() };
  const slash = /^\s*\//.test(raw) ? '/' : '';
  const [prev, next] = neighbourSeqs(lines, i);
  const seq = d.seq ?? seqBetween(prev, next);
  if (!d.short) {
    let u = raw.trim().toUpperCase().replace(/^\/\s*/, '');
    if (d.seq == null) u = 'N' + seq + u;
    if (!/[$#]/.test(u)) u += '$';
    return d.error ? { text: slash + u, error: d.error } : { text: slash + u };
  }
  const spec = activeSpecFor(d.eid, d.fields, null, null) || specOf(d.eid);
  const words = d.eid === 'T' ? (d.fields.T || '') : formatCode(d.eid, d.fields, spec).replace(/^\([^)]*\)\s*/, '').replace(/\s+/g, '');
  return { text: slash + 'N' + seq + '(' + d.eid + ')' + words + '$' };
}

// where a word's value sits in a line ([start, end), after the event tag), or null
export function wordRange(line, letter) {
  const s = String(line);
  const t = s.match(/^\s*\/?\s*(?:N\s*[\d.]+\s*)?(?:\(\s*[0-9A-Z]\s*\/?\s*\)|[0-9](?=[\sA-Z]|$)|[CESPRTGM](?=\s))/i);
  const from = t ? t[0].length : 0;
  const re = new RegExp(letter + '\\s*([+-]?(?:\\d+\\.?\\d*|\\.\\d+))', 'gi');
  re.lastIndex = from;
  const m = re.exec(s);
  if (!m) return null;
  const vStart = m.index + m[0].length - m[1].length;
  return [vStart, vStart + m[1].length];
}

const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function createProg2(ctx) {
  const $ = (id) => document.getElementById(id);
  const ta = $('p2-text');
  const gutter = $('p2-gutter');
  const cur = $('p2-curline');
  const help = $('p2-help');
  let ed = null;            // the server's editor snapshot (specs, program text)
  let base = '';            // the program's text as applied
  let check = null;         // the last check_text reply
  let checkFor = null;      // the text it is for
  let running = null;       // the commit (or UNDO, RENUMBER) that is on its way
  let next = null;          // one more after it, for whoever asked meanwhile
  let nextLoud = false;
  let rev = 0;              // goes up with every text taken from the service
  let why = '';             // why the last commit did not go in
  let sent = [];            // texts that were sent and never answered: the program may have them all the same
  let checkTid = 0, checkGen = 0;
  let curIdx = -1;
  let leaveArmed = -Infinity;

  const specOf = (id) => (ed ? ed.events.find((e) => e.id === id) : null);
  const cycleOf = (g) => (ed && ed.cycles ? ed.cycles.find((c) => c.g === g) : null);
  const lines = () => ta.value.split('\n');
  const dirty = () => !!ed && normText(ta.value) !== normText(base);
  const lineIdx = () => ta.value.slice(0, ta.selectionStart).split('\n').length - 1;
  const lineHeight = () => parseFloat(getComputedStyle(ta).lineHeight) || 26;

  function setBase(snapshot, keepText = false) {
    ed = snapshot;
    rev += 1;
    sent = [];
    base = String(ed.text || '').replace(/\n+$/, '');
    if (!keepText) {
      const pos = ta.selectionStart;
      ta.value = base;
      ta.selectionStart = ta.selectionEnd = Math.min(pos, ta.value.length);
    }
    ta.readOnly = !!ed.inhibited;
    $('p2-note').hidden = !ed.inhibited && !ed.over;
    $('p2-note').textContent = ed.inhibited ? 'Program input is inhibited (PI1): set PI0 on the SET UP page to edit.'
      : ed.over ? `${ed.over} is loaded. This is the conversational program from before it: a change here loads that again.` : '';
  }

  // what was typed goes only into the program it was typed for: when that is another one now, or was
  // changed elsewhere, the typed text is given up (and said so), never put over it
  const same = (snap) => !!ed && normText(snap.text || '') === normText(base) && (snap.over || '') === (ed.over || '');
  /** true: the program is a text of ours whose answer was lost, and what was typed since can go in after it */
  function take(snap) {
    const own = dirty() && !snap.over && sent.includes(normText(snap.text || ''));
    const keep = own || (dirty() && same(snap));
    if (dirty() && !keep) ctx.toast('The program was changed or another one opened: the text typed here was not in it, and is given up');
    setBase(snap, keep);
    render();
    runCheck(true);
    return own;
  }
  // the program as the service has it; an answer that a change of our own has overtaken is asked for again
  async function fetched() {
    for (;;) {
      if (running) await running;
      const at = rev;
      const snap = await (await fetch('/api/editor')).json();
      if (!running && at === rev) return snap;
    }
  }
  async function load() { take(await fetched()); }
  /** the program may have changed under an editor that has been opened */
  async function refresh() {
    if (!ed) return;
    const snap = await fetched();
    if (!same(snap)) take(snap);
  }

  async function post(body) {
    const r = await fetch('/api/edit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return r.json();
  }

  function runCheck(now = false) {
    clearTimeout(checkTid);
    const go = async () => {
      if (!ed) return;
      const gen = ++checkGen;
      const text = ta.value;
      try {
        const res = await post({ action: 'check_text', text });
        if (gen !== checkGen) return;
        check = res;
        checkFor = text;
        // typed text: its own drawing; the program's text: the server's (set while it differs from what LinuxCNC has loaded)
        if (typeof ctx.onPreview === 'function') ctx.onPreview(normText(text) !== normText(base) ? (res.preview || { ok: false, error: (res.messages[0] || {}).text || 'Cannot draw' }) : (ed.preview || null));
        renderGutter();
        renderHelp();
        renderBar();
        select();
      } catch (_e) { /* offline for a moment: the next keystroke tries again */ }
    };
    if (now) go(); else checkTid = setTimeout(go, 350);
  }

  function messagesFor(i) {
    return check && check.messages ? check.messages.filter((m) => m.line === i + 1) : [];
  }

  function renderGutter() {
    const n = lines().length;
    const marks = {};
    for (const m of (check && check.messages) || []) {
      if (m.line == null) continue;
      if (m.level === 'error' || !marks[m.line]) marks[m.line] = m.level;
    }
    let html = '';
    for (let k = 1; k <= n; k++) html += '<div class="' + (marks[k] || '') + '">' + k + '</div>';
    gutter.innerHTML = html + '<div class="pad"></div>';
    gutter.scrollTop = ta.scrollTop;
  }

  function renderCur() {
    const i = lineIdx();
    cur.style.top = (i * lineHeight() + parseFloat(getComputedStyle(ta).paddingTop) - ta.scrollTop) + 'px';
    $('p2-pos').textContent = 'LINE ' + (i + 1) + ' of ' + lines().length;
  }

  function renderBar() {
    const v = $('p2-valid');
    const errs = check ? check.messages.filter((m) => m.level === 'error').length : 0;
    v.textContent = !check ? '' : errs ? errs + (errs === 1 ? ' ERROR' : ' ERRORS') : 'VALID';
    v.className = 'pill ' + (!check ? '' : errs ? 'bad' : 'ok');
    $('p2-dirty').hidden = !dirty();
    if (ctx.onChange) ctx.onChange();
    $('p2-name').textContent = (check && check.name) || (ed && ed.prog_name) || '—';
  }

  function wordRow(letter, desc, value, need, hint) {
    return '<button class="p2-word' + (value != null ? ' has' : need ? ' need' : '') + '" data-letter="' + esc(letter) + '">'
      + '<b>' + esc(letter) + '</b><span class="v">' + (value != null ? esc(value) : need ? 'needed' : '') + '</span>'
      + '<span class="d">' + esc(desc || '') + (hint ? '<i>' + esc(hint) + '</i>' : '') + '</span></button>';
  }

  function renderHelp() {
    if (!ed) { help.innerHTML = ''; return; }
    const ls = lines();
    const i = Math.min(lineIdx(), ls.length - 1);
    const d = describeLine(ls, i, specOf, cycleOf, ed.prog_name);
    const msgs = messagesFor(i);
    let h = '';
    const hdr = (title, sub) => '<div class="p2-hhdr"><span class="dim">LINE ' + (i + 1) + '</span><b>' + title + '</b></div>' + (sub ? '<div class="p2-sum">' + sub + '</div>' : '');
    if (d.kind === 'empty') {
      const [p, n] = neighbourSeqs(ls, i);
      h += hdr('NEW LINE', 'Type the event number and its words, e.g. <code>3 X2 Y1.5 Z-.1 W.1 R.25 F12</code>, then Enter: it goes into the program. Or pick an event:');
      // the events, then every extended cycle by group (as PROG 1's event type menu)
      const menu = buildTypeMenuSections(ed.events, ed.cycles, ed.cycle_groups);
      h += '<div class="p2-events">' + menu.convomill.map((e) => '<button class="p2-ev" data-ev="' + esc(e.id) + '" title="' + esc(e.summary || '') + '"><b>' + esc(e.id) + '</b> ' + esc(e.title) + '</button>').join('') + '</div>';
      for (const g of menu.groups) {
        h += '<div class="p2-evgroup">EXT CYCLES · ' + esc(g.name.toUpperCase()) + '</div><div class="p2-events">'
          + g.items.map((c) => '<button class="p2-ev" data-ev="X" data-g="' + esc(c.g) + '" title="' + esc(c.summary || '') + '"><b>X' + esc(c.g) + '</b> ' + esc(c.name) + '</button>').join('') + '</div>';
      }
      h += '<div class="p2-sum dim">Enter gives the line N' + esc(seqBetween(p, n)) + ' (between its neighbours).</div>';
    } else if (d.kind === 'name') {
      h += hdr('PROGRAM NAME', 'The first line names the program: up to 8 letters, digits, - and _.');
    } else if (d.kind === 'end') {
      h += hdr('END', 'The end of the program.');
    } else if (d.kind === 'eia') {
      h += hdr('EIA LINE (G-CODE)', 'Passed to LinuxCNC as G-code words.');
      h += '<div class="p2-words">' + Object.entries(d.fields).map(([k, v]) => wordRow(k, '', v, false, '')).join('') + '</div>';
    } else if (d.kind === 'bad') {
      h += hdr('CAN\'T READ THIS LINE', esc(d.error));
    } else {
      const spec = activeSpecFor(d.eid, d.fields, ed.events, ed.cycles);
      const title = spec ? (spec.isCycle ? 'X' + spec.g + ' ' + spec.name : '(' + d.eid + ') ' + spec.title) : '(' + d.eid + ')';
      h += hdr(esc(title) + (d.seq != null ? ' <span class="dim">N' + esc(d.seq) + '</span>' : ''), spec ? esc(spec.summary || '') : '');
      if (d.short) {
        const t = tidyLine(ls, i, specOf, cycleOf, ed.prog_name);
        h += '<div class="p2-tidy">Enter writes it as <code>' + esc(t.text) + '</code></div>';
      }
      if (d.error) h += '<div class="ed-msg warn">' + esc(d.error) + '</div>';
      if (spec && d.eid === 'T') {
        h += '<div class="p2-sum">Text shown on the screen while the program runs.</div>';
      } else if (spec) {
        const req = new Set(spec.required || []);
        const fl = spec.fields || [];
        const known = new Set(fl.map((f) => f.letter));
        h += '<div class="p2-words">' + fl.map((f) => wordRow(f.letter, f.desc, d.fields[f.letter], req.has(f.letter), f.hint || '')).join('')
          + Object.keys(d.fields).filter((k) => !known.has(k) && !(spec.isCycle && k === 'G')).map((k) => wordRow(k, 'not a word of this event', d.fields[k], false, '')).join('') + '</div>';
      }
    }
    if (msgs.length) h += '<div class="p2-msgs">' + msgs.map((m) => '<div class="ed-msg ' + (m.level === 'error' ? 'warn' : 'note') + '">' + esc(m.text) + '</div>').join('') + '</div>';
    const general = check ? check.messages.filter((m) => m.line == null) : [];
    if (general.length) h += '<div class="p2-msgs"><div class="dim">PROGRAM</div>' + general.map((m) => '<div class="ed-msg ' + (m.level === 'error' ? 'warn' : 'note') + '">' + esc(m.text) + '</div>').join('') + '</div>';
    help.innerHTML = h;
  }

  // the event of the cursor's line highlighted in the drawing
  function select() {
    const i = lineIdx();
    if (i === curIdx && !check) return;
    curIdx = i;
    if (typeof ctx.onSelect === 'function') ctx.onSelect(selected());
  }
  function selected() {
    const i = lineIdx();
    if (check && check.seq_of_line && check.seq_of_line[String(i + 1)] != null) return check.seq_of_line[String(i + 1)];
    const d = ed ? describeLine(lines(), i, specOf, cycleOf, ed.prog_name) : null;
    return d && d.seq != null ? d.seq : null;
  }

  function render() {
    renderGutter();
    renderCur();
    renderHelp();
    renderBar();
  }

  // replace text [a, b) keeping the browser's undo (Ctrl+Z) working
  function replaceRange(a, b, text, caret) {
    ta.focus();
    ta.setSelectionRange(a, b);
    const ok = document.execCommand && document.execCommand('insertText', false, text);
    if (!ok) ta.setRangeText(text, a, b, 'end');
    const c = caret == null ? a + text.length : caret;
    ta.setSelectionRange(c, c);
    onEdit();
  }

  function lineBounds(i) {
    const ls = lines();
    let a = 0;
    for (let k = 0; k < i; k++) a += ls[k].length + 1;
    return [a, a + ls[i].length];
  }

  function onEdit() {
    leaveArmed = -Infinity;
    render();
    runCheck();
  }

  ta.addEventListener('input', onEdit);
  ta.addEventListener('scroll', () => { gutter.scrollTop = ta.scrollTop; renderCur(); });
  const moved = () => {
    renderCur();
    const i = lineIdx();
    if (i !== curIdx) {
      renderHelp();
      select();
      commit();            // the cursor left the line: what was typed goes into the program
    }
  };
  ta.addEventListener('keyup', moved);
  ta.addEventListener('click', moved);
  ta.addEventListener('select', moved);
  document.addEventListener('selectionchange', () => { if (document.activeElement === ta) moved(); });

  ta.addEventListener('keydown', (ev) => {
    if ((ev.ctrlKey || ev.metaKey) && (ev.key === 's' || ev.key === 'Enter')) { ev.preventDefault(); commit(true); return; }
    if (ev.key !== 'Enter' || ev.shiftKey || ev.ctrlKey || ev.metaKey || ev.altKey || ta.readOnly) return;
    ev.preventDefault();
    const ls = lines();
    const i = lineIdx();
    const [a, b] = lineBounds(i);
    const col = ta.selectionStart - a;
    if (ta.selectionStart !== ta.selectionEnd || col < ls[i].trimEnd().length) {   // in the middle: split the line
      replaceRange(ta.selectionStart, ta.selectionEnd, '\n');
      return;
    }
    const t = tidyLine(ls, i, specOf, cycleOf, ed ? ed.prog_name : '');
    if (t.error) ctx.toast('Line ' + (i + 1) + ': ' + t.error);
    replaceRange(a, b, t.text + '\n');
    commit();
  });

  help.addEventListener('pointerdown', (ev) => { if (ev.target.closest('button')) ev.preventDefault(); });   // keep the keyboard up
  help.addEventListener('click', (ev) => {
    if (ta.readOnly) return;
    const evb = ev.target.closest('.p2-ev');
    const wb = ev.target.closest('.p2-word');
    const ls = lines();
    const i = lineIdx();
    const [a, b] = lineBounds(i);
    if (evb) {
      const [p, n] = neighbourSeqs(ls, i);
      replaceRange(a, b, 'N' + seqBetween(p, n) + '(' + evb.dataset.ev + ')' + (evb.dataset.g ? 'G' + evb.dataset.g : ''));
    } else if (wb) {
      const L = wb.dataset.letter;
      const r = wordRange(ls[i], L);
      if (r) { ta.focus(); ta.setSelectionRange(a + r[0], a + r[1]); moved(); return; }
      const line = ls[i];
      const end = line.search(/\s*[$#]\s*$/);
      const at = a + (end >= 0 ? end : line.trimEnd().length);
      const sp = /\s/.test(line) && !/[$#]/.test(line) ? ' ' : '';
      replaceRange(at, at, sp + L);
    }
  });

  // the program's text came back (after a change went in): take it, keeping the blank lines and
  // the cursor where they were; text typed meanwhile stays as it is
  function adopt(snapshot, sent) {
    const typedOn = ta.value !== sent;
    setBase(snapshot, true);
    if (typedOn) return;
    const next = keepBlankLines(sent, base);
    if (next === ta.value) return;
    const i = lineIdx();
    const col = ta.selectionStart - lineBounds(i)[0];
    ta.value = next;
    const n = lines().length;
    const li = Math.min(i, n - 1);
    const [a, b] = lineBounds(li);
    const c = Math.min(a + col, b);
    ta.setSelectionRange(c, c);
  }

  // put the text into the program when it checks out (Enter, the cursor leaving a line, Ctrl+S,
  // leaving the page). loud: say why when it can't. Resolves true when the program has the text.
  // One at a time: whoever asks while one is on its way gets one more after it, with the text as it is then.
  function commit(loud = false) {
    if (running) {
      nextLoud ||= loud;
      next ||= running.then(() => { const l = nextLoud; next = null; nextLoud = false; return commit(l); });
      return next;
    }
    if (!ed || !dirty()) return Promise.resolve(true);
    // known already not to go in: no need to ask again with every line the cursor passes
    if (!loud && check && checkFor === ta.value && blockingErrors(check.messages, lines(), base).length) return Promise.resolve(false);
    return hold(putIn(loud));
  }
  function hold(work) {
    running = work.finally(() => { running = null; if (ctx.onChange) ctx.onChange(); });
    if (ctx.onChange) ctx.onChange();
    return running;
  }
  async function putIn(loud) {
    why = '';
    let going = '';
    if (ed.inhibited) { why = 'Program input is inhibited (PI1): set PI0 on the SET UP page to edit'; if (loud) ctx.toast(why); return false; }
    try {
      const text = ta.value;
      const c = await post({ action: 'check_text', text });
      if (ta.value !== text) return false;         // still typing: the next Enter or line change tries again
      check = c;
      checkFor = text;
      const bad = blockingErrors(c.messages, text.split('\n'), base);
      if (bad.length) {
        render();
        why = 'Line ' + bad[0].line + ': ' + bad[0].text;
        if (loud) ctx.toast(why + ' (not in the program yet)');
        return false;
      }
      going = c.text ? normText(c.text) : '';
      const res = await post({ action: 'set_text', text, base, over: ed.over || '' });
      going = '';
      if (res.changed) return take(res.editor) ? putIn(loud) : false;
      if (!res.ok) {
        why = res.message || 'The program did not take it';
        ctx.toast(why + ' (not in the program yet)');
        runCheck(true);
        return false;
      }
      adopt(res.editor, text);
      if (loud) ctx.info(res.message || 'In the program');
      render();
      runCheck(true);
      return !dirty();
    } catch (_e) {
      if (going) sent.push(going);
      why = 'No connection to the machine service';
      if (loud) ctx.toast(why);
      return false;
    }
  }

  function revert() {
    ta.value = base;
    leaveArmed = -Infinity;
    render();
    runCheck(true);
  }

  // UNDO and RENUMBER: nothing is typed while one is on its way, it would be lost under the answer
  async function simple(action) {
    while (running) await running;
    ta.readOnly = true;
    return hold((async () => {
      try {
        const res = await post({ action });
        if (!res.ok) ctx.toast(res.message || 'Not possible');
        else if (res.message && res.message !== 'No change') ctx.info(res.message);
        if (res.editor) setBase(res.editor); else ta.readOnly = !!ed.inhibited;
        render();
        runCheck(true);
      } catch (_e) {
        ta.readOnly = !!(ed && ed.inhibited);
        ctx.toast('No connection to the machine service');
      }
    })());
  }

  // UNDO first takes back text that is not in the program yet, then the program's last change
  $('p2-undo').onclick = async () => {
    while (running) await running;
    if (dirty()) { revert(); ctx.info('Took back the text that was not in the program yet'); return; }
    simple('undo');
  };
  $('p2-renum').onclick = async () => { if (await commit(true)) simple('renumber'); };
  let saveArmed = -Infinity;
  $('p2-save').onclick = async () => {
    if (ctx.save) { ctx.save(); return; }          // (the page has one way to save the project, and this is part of it)
    if (!(await commit(true))) return;
    const overwrite = performance.now() - saveArmed < 4000;
    try {
      const res = await post({ action: 'save', overwrite });
      if (res.exists && !overwrite) { saveArmed = performance.now(); ctx.toast((res.message || 'It exists') + ': tap SAVE again to replace it'); return; }
      saveArmed = -Infinity;
      if (!res.ok) ctx.toast(res.message || 'Not saved'); else ctx.info(res.message || 'Saved');
    } catch (_e) { ctx.toast('No connection to the machine service'); }
  };

  // the line numbers: a tap puts the cursor on that line, a drag scrolls the text (on a touch
  // screen that arrives as a mouse a drag in the text selects instead)
  let gd = null;
  gutter.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0) return;
    ev.preventDefault();
    gd = { id: ev.pointerId, y0: ev.clientY, top0: ta.scrollTop, moved: false };
    try { gutter.setPointerCapture(ev.pointerId); } catch (_e) {}
  });
  gutter.addEventListener('pointermove', (ev) => {
    if (!gd || ev.pointerId !== gd.id) return;
    const dy = ev.clientY - gd.y0;
    if (Math.abs(dy) > 5) gd.moved = true;
    if (gd.moved) ta.scrollTop = gd.top0 - dy;
  });
  gutter.addEventListener('pointerup', (ev) => {
    if (!gd || ev.pointerId !== gd.id) return;
    const was = gd;
    gd = null;
    if (was.moved) return;
    const r = gutter.getBoundingClientRect();
    const i = Math.floor((ev.clientY - r.top - parseFloat(getComputedStyle(ta).paddingTop) + ta.scrollTop) / lineHeight());
    const n = lines().length;
    const [a] = lineBounds(Math.max(0, Math.min(n - 1, i)));
    ta.focus();
    ta.setSelectionRange(a, a);
    moved();
  });
  gutter.addEventListener('pointercancel', () => { gd = null; });

  // leaving: text that checks out goes into the program on the way; text that can't asks once (a second
  // tap within 4 s drops it). Text kept back stays here for the next visit.
  const DROP = ': fix it, or tap again to drop ';
  function outside() {               // how many lines are typed and not in the program
    const had = new Set(normText(base).split('\n'));
    const n = normText(ta.value).split('\n').filter((l) => !had.has(l)).length;
    return n > 1 ? 'all ' + n + ' lines that are not in the program' : 'what is not in the program';
  }
  function mayLeave() {
    if (!dirty()) return true;
    if (performance.now() - leaveArmed < 4000) { revert(); return true; }
    const bad = check && checkFor === ta.value ? blockingErrors(check.messages, lines(), base) : [];
    if (bad.length) {
      leaveArmed = performance.now();
      ctx.toast('Line ' + bad[0].line + ' has an error and keeps the text out of the program' + DROP + outside());
      return false;
    }
    // not checked yet, or the service refuses it: known only after the page was left
    commit().then((ok) => {
      if (ok || !dirty()) return;
      leaveArmed = performance.now();
      ctx.toast((why || 'What was typed is not in the program') + DROP + outside());
      if (ctx.onKept) ctx.onKept();
    });
    return true;
  }
  /** is there typed text that the program has not got? Then nothing may be cut as if it had */
  const unsaved = () => !!running || dirty();

  return { load, refresh, mayLeave, selected, dirty, unsaved, put: () => commit(true), /** what is typed and not in the program goes */ drop: () => { if (dirty()) revert(); }, focus: () => ta.focus() };
}
