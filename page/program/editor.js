// editor.js - PROGRAM page: the ConvoMill program as events, edited through a draft.
//
// Picking an event loads it into the form; typing changes only the draft (marked NOT APPLIED).
// APPLY sends the change to the service, which validates it, keeps an undo step and reloads the
// program into LinuxCNC when the machine is idle. REVERT drops the draft. Repeats (event 6) and
// subroutines (event 7) are drawn as brackets beside the events they cover.
//
// Keyboard entry, for an operator who knows the codes: the CODE line holds the whole event as
// text ("3 X2 Y1.5 Z-.1 R.25 F12", or "(3)X2.Y1.5..." as the control lists it). It and the form
// stay in step. Typing with nothing focused starts a new event after the selected one; Enter
// applies it and opens the next new event, so a program can be keyed in from memory.

import { fitEventColumns } from './listcols.js';
import { toolWord } from '../../planner/part_post.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const LANE_COLORS = ['#38bdf8', '#f59e0b', '#a78bfa', '#34d399'];
const TYPE_KEYS = new Set(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', 'E', 'G', 'R', 'S', 'T', 'X']);
export const CUTTING_EVENTS = new Set(['1', '2', '3', '4', '5', 'X']);

let activeController = null;
export function hasDirty() {
  return activeController ? activeController.hasDirty() : false;
}
export function mayLeave() {
  return activeController ? activeController.mayLeave() : true;
}

export function formatCtxNum(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '0';
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(4)));
}

export function feedFieldPlaceholder(eventId, fields, ctx) {
  const eid = String(eventId || '').toUpperCase();
  const isFeedCutting = CUTTING_EVENTS.has(eid)
    || eid === 'C'
    || (eid === '0' && fields && Number(fields.G) > 0 && Number(fields.G) !== 6);
  if (!isFeedCutting) return null;
  const f = ctx ? Number(ctx.feed) : 0;
  return f > 0 ? `keep (F${formatCtxNum(f)})` : 'required (no feed active)';
}

export function formatCtxSummary(ctx) {
  const c = ctx || {};
  const t = Number(c.tool || 0);
  const dia = Number(c.tool_dia || 0);
  const rpm = Number(c.rpm || 0);
  const feed = Number(c.feed || 0);
  const units = c.units === 'mm' ? 'mm' : 'inch';
  const toolLabel = t > 0 ? `T${t}${dia > 0 ? ` (Ø${formatCtxNum(dia)})` : ''}` : 'No tool';
  const rpmLabel = rpm > 0 ? `S${Math.round(rpm)}` : 'S—';
  const feedLabel = feed > 0 ? `F${formatCtxNum(feed)}` : 'F—';
  return { tool: t, toolDia: dia, rpm, feed, units, toolLabel, rpmLabel, feedLabel };
}

export function draftIsDirty(draft, baseBlock) {
  if (!draft) return false;
  if (draft.mode === 'insert') return true;
  if (!baseBlock) return false;
  if (baseBlock.event_id !== draft.event_id) return true;
  const keys = new Set([...Object.keys(baseBlock.fields || {}), ...Object.keys(draft.fields || {})]);
  for (const k of keys) if ((baseBlock.fields?.[k] || '') !== (draft.fields?.[k] || '')) return true;
  return false;
}

export function cycleGOf(fields, cycles) {
  if (!fields || !cycles || !cycles.length) return null;
  const raw = String(fields.G != null ? fields.G : '').trim();
  if (!/^\d+(?:\.0+)?$/.test(raw)) return null;
  const g = parseInt(raw, 10);
  return cycles.some((c) => c.g === g) ? g : null;
}

export function activeSpecFor(eventId, fields, events, cycles) {
  if (eventId === 'X' && cycles && cycles.length) {
    const g = cycleGOf(fields, cycles);
    if (g != null) {
      const cyc = cycles.find((c) => c.g === g);
      if (cyc) return { ...cyc, id: 'X', isCycle: true };
    }
  }
  const ev = events ? events.find((e) => e.id === eventId) : null;
  return ev ? { ...ev, isCycle: false } : null;
}

export function buildTypeMenuSections(events, cycles, cycleGroups) {
  const convomill = (events || []).filter((e) => e.id !== 'X');
  const groups = (cycleGroups || []).map((name) => ({
    name,
    items: (cycles || []).filter((c) => c.group === name),
  })).filter((g) => g.items.length > 0);
  return { convomill, groups };
}

export function blockBadgeTitle(block, cycles) {
  if (block && block.event_id === 'X') {
    const g = cycleGOf(block.fields, cycles);
    if (g != null) {
      const cyc = (cycles || []).find((c) => c.g === g);
      if (cyc) return `X${g} ${cyc.name}`;
    }
  }
  return `(${block.event_id}) ${block.title || ''}`.trim();
}

export function resolveDropRow(rowRects, clientY) {
  if (!Array.isArray(rowRects) || !rowRects.length || !Number.isFinite(clientY)) return null;
  if (clientY < rowRects[0].top) return { targetSeq: rowRects[0].seq, half: 'before' };
  const last = rowRects[rowRects.length - 1];
  if (clientY >= last.bottom) return { targetSeq: last.seq, half: 'after' };
  for (const r of rowRects) {
    if (clientY >= r.top && clientY <= r.bottom) {
      return { targetSeq: r.seq, half: clientY < (r.top + r.bottom) / 2 ? 'before' : 'after' };
    }
  }
  let best = rowRects[0];
  let bestDist = Infinity;
  for (const r of rowRects) {
    const mid = (r.top + r.bottom) / 2;
    const d = Math.abs(clientY - mid);
    if (d < bestDist) { bestDist = d; best = r; }
  }
  return { targetSeq: best.seq, half: clientY < (best.top + best.bottom) / 2 ? 'before' : 'after' };
}

export function computeMoveTarget(blocks, dragSeq, targetSeq, half) {
  if (!Array.isArray(blocks) || !dragSeq || !targetSeq || dragSeq === targetSeq) return { noop: true };
  if (half !== 'before' && half !== 'after') return { noop: true };
  const dragIdx = blocks.findIndex((b) => b && b.seq === dragSeq);
  const targetIdx = blocks.findIndex((b) => b && b.seq === targetSeq);
  if (dragIdx < 0 || targetIdx < 0) return { noop: true };
  if (half === 'before' && targetIdx === dragIdx + 1) return { noop: true };
  if (half === 'after' && targetIdx === dragIdx - 1) return { noop: true };
  const payload = half === 'before'
    ? { action: 'move', seq: dragSeq, before_seq: targetSeq }
    : { action: 'move', seq: dragSeq, after_seq: targetSeq };
  return { noop: false, payload, indicatorSeq: targetSeq, indicatorPos: half };
}

// "N5 (3) X2. Y1.5$", "3X2Y1.5", "<3> x2 y1.5", "X G5 X1 Y1 L2", "(X5) X1 Y1", "X5 X2.0 Y1.0" -> {event_id, fields} | {error}
export function parseCode(text, curType, specOf, cycleOf = null) {
  let s = String(text).trim().toUpperCase().replace(/\$+\s*$/, '');
  s = s.replace(/^(?:\/\s*)?(?:N\s*\d+(?:\.\d+)?\s*)?/, '');
  let type = null;
  let presetG = null;
  let m;
  if ((m = s.match(/^[(<]\s*X\s*G?\s*(\d+)\s*[)>]\s*(?:G\s*(\d+)\b\s*)?/))) {
    type = 'X';
    presetG = m[2] || m[1];
  } else if ((m = s.match(/^[(<]\s*X\s*[)>]\s*G\s*(\d+)\b\s*/))) {
    type = 'X';
    presetG = m[1];
  } else if ((m = s.match(/^[(<]\s*([0-9A-Z])\s*[)>]\s*/))) {
    type = m[1];
  } else if ((m = s.match(/^X\s+G\s*(\d+)\b\s*/))) {
    type = 'X';
    presetG = m[1];
  } else if ((m = s.match(/^X(\d+)(?=\s|$)(.*)$/))) {
    const gNum = parseInt(m[1], 10);
    const tail = (m[2] || '').trim();
    const curSpec = curType ? specOf(curType) : null;
    const curLetters = curSpec ? new Set(curSpec.fields.map((f) => f.letter)) : new Set();
    const cyc = cycleOf ? cycleOf(gNum) : null;
    const cycLetters = cyc ? new Set(cyc.fields.map((f) => f.letter)) : null;
    const tailHasAnotherX = /(?:^|\s)X[+-]?(?:\d|\.)/.test(tail);
    const tailWordLetters = [...tail.matchAll(/(?:^|\s)([A-Z])\s*[+-]?(?:\d|\.)/g)].map((x) => x[1]);
    const tailHasNonCurCycWord = cycLetters
      ? tailWordLetters.some((ch) => cycLetters.has(ch) && !curLetters.has(ch))
      : false;
    if (
      gNum >= 1 && gNum <= 19
      && (
        curType === 'X'
        || !curLetters.has('X')
        || tailHasAnotherX
        || tailHasNonCurCycWord
      )
    ) {
      type = 'X';
      presetG = String(gNum);
      m = [m[0].slice(0, m[0].length - m[2].length)];
    } else {
      m = null;
    }
  }
  if (!m) {
    if ((m = s.match(/^([0-9])(?=[\sA-Z]|$)\s*/))) type = m[1];
    else if ((m = s.match(/^([CEGRSTX])(?=\s|$)\s*/))) type = m[1];   // a letter code needs a space after it
  }
  if (m) s = s.slice(m[0].length);
  if (type && !TYPE_KEYS.has(type)) return { error: `${type} is not an event type` };
  type = type || curType;
  const spec = specOf(type);
  if (!spec) return { error: 'Start with the event type, e.g. 3 for FRAME MILL' };
  if (type === 'T') return { event_id: 'T', fields: s.trim() ? { T: s.trim() } : {} };
  const letters = new Set(spec.fields.map((f) => f.letter));
  const fields = presetG != null ? { G: presetG } : {};
  const re = /\s*([A-Z])\s*([+-]?(?:\d+\.?\d*|\.\d+))\s*/y;
  let pos = 0;
  while (pos < s.length) {
    re.lastIndex = pos;
    const w = re.exec(s);
    if (!w) return { error: `Can't read "${s.slice(pos).trim().slice(0, 12)}": words are a letter and a number` };
    if (!letters.has(w[1])) return { error: `${w[1]} is not a word of ${spec.title} (${[...letters].join(' ')})` };
    fields[w[1]] = w[2];
    pos = re.lastIndex;
  }
  if (type === 'X' && cycleOf && fields.G != null && /^\d+(?:\.0+)?$/.test(fields.G)) {
    const cyc = cycleOf(parseInt(fields.G, 10));
    if (cyc) {
      const cycLetters = new Set(['G', ...cyc.fields.map((f) => f.letter)]);
      for (const k of Object.keys(fields)) {
        if (!cycLetters.has(k)) {
          return { error: `${k} is not a word of X${cyc.g} ${cyc.name} (${[...cycLetters].join(' ')})` };
        }
      }
    }
  }
  return { event_id: type, fields };
}

export function formatCode(eventId, fields, spec) {
  if (eventId === 'T') return `(T) ${fields.T || ''}`.trim();
  const baseOrder = spec ? spec.fields.map((f) => f.letter) : [];
  const order = eventId === 'X' && !baseOrder.includes('G') ? ['G', ...baseOrder] : baseOrder;
  const keys = [...order.filter((k) => fields[k] != null), ...Object.keys(fields).filter((k) => !order.includes(k))];
  return `(${eventId}) ` + keys.map((k) => `${k}${fields[k]}`).join(' ');
}

export function createEditor(ctx) {
  let ed = null;            // last editor snapshot from the service
  let sel = null;           // selected block seq
  let draft = null;         // {mode: 'edit'|'insert', seq, after, before, insertPos, event_id, fields}
  let draftPv = null;       // latest live preview response from POST /api/edit {action: 'preview'}
  let pvTid = 0;
  let pvGen = 0;
  let keyEntry = false;     // the draft came from the CODE line: Enter continues with a new event
  const armed = {};         // two-tap confirmations: id -> {label, t}
  let busy = false;
  let dragState = null;     // active or pending pointer drag on #ed-list
  let suppressClickUntil = 0;

  const specOf = (id) => (ed ? ed.events.find((e) => e.id === id) : null);
  const cycleOf = (g) => (ed && ed.cycles ? ed.cycles.find((c) => c.g === g) : null);
  const blockOf = (seq) => (ed ? ed.blocks.find((b) => b.seq === seq) : null);
  const seqNum = (s) => parseFloat(String(s).replace(/^N/i, '')) || 0;
  const raw = $('ed-raw');

  function ensureCtxStyles() {
    if (typeof document === 'undefined' || $('ed-ctx-style')) return;
    const st = document.createElement('style');
    st.id = 'ed-ctx-style';
    st.textContent = `
      :where(#ed-ctx) {
        display: flex; flex-direction: column; gap: 4px; padding: 6px 8px;
        border-radius: 6px; border: 1px solid var(--line, #2a3444);
        background: #0d141d; font-size: 12px; min-width: 0;
      }
      :where(#ed-ctx.warn) { border-color: #b45309; background: #261a08; }
      :where(.ed-ctx-row) { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; min-width: 0; }
      :where(.ed-ctx-chips) { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; flex: 1; min-width: 0; }
      :where(.ed-ctx-chip) {
        font: 700 11px var(--mono, monospace); padding: 2px 6px; border-radius: 4px;
        background: var(--panel2, #18202c); color: var(--text, #e2e8f0);
        border: 1px solid var(--line, #2a3444); white-space: nowrap;
      }
      :where(.ed-ctx-chip.warn) { color: #fde68a; border-color: #b45309; background: #3a2404; }
      :where(#ed-insert-tool) {
        min-height: 30px; padding: 0 10px; font: 700 12px var(--sans, sans-serif);
        background: #1d4ed8; border: 1px solid #3b82f6; color: #fff; border-radius: 5px; cursor: pointer;
        white-space: nowrap;
      }
      :where(.ed-ctx-issues) {
        display: flex; flex-direction: column; gap: 2px;
        color: #fca5a5; font: 600 12px var(--sans, sans-serif);
      }
    `;
    document.head.appendChild(st);
  }

  function ensureCtxBanner() {
    if (typeof document === 'undefined') return null;
    ensureCtxStyles();
    let box = $('ed-ctx');
    if (!box) {
      const anchor = $('ed-warn') || $('ed-msg');
      const parent = $('ed-panel') || (anchor ? anchor.parentElement : document.querySelector('.ed-form'));
      if (!parent) return null;
      box = document.createElement('div');
      box.id = 'ed-ctx';
      box.className = 'ed-ctx';
      box.hidden = true;
      if (anchor && anchor.parentElement === parent) parent.insertBefore(box, anchor);
      else parent.appendChild(box);
    }
    return box;
  }

  function emitPreview(pvObj) {
    if (typeof ctx.onPreview === 'function') ctx.onPreview(pvObj);
    else if (typeof window !== 'undefined' && window.dpApp && typeof window.dpApp.showPreview === 'function') {
      window.dpApp.showPreview(pvObj && pvObj.result ? pvObj.result : null, ed ? ed.prog_name : '', null);
    }
  }

  async function load(keepSel = true) {
    const r = await fetch('/api/editor');
    apply(await r.json(), keepSel ? sel : null);
  }

  function apply(snapshot, wantSel) {
    if (!snapshot) return;              // refused before anything was looked at: not logged in
    const keepDraft = isDirty() && (!ed || snapshot.prog_name === ed.prog_name);
    ed = snapshot;
    if (!keepDraft) {
      draftPv = null;
      emitPreview(ed.preview || null);
    }
    if (wantSel == null || !blockOf(wantSel)) wantSel = ed.blocks.length ? ed.blocks[0].seq : null;
    if (!draft || draft.mode !== 'insert' || !keepDraft) select(wantSel, keepDraft);
    else {
      renderCtxBanner();
      updateFeedPlaceholder();
    }
    renderBar();
    renderList();
  }

  // ---------------------------------------------------------------- structure (repeat / sub)
  function ranges() {
    const out = [];
    ed.blocks.forEach((b, i) => {
      let lo; let hi;
      if (b.event_id === '6' && b.fields.F) { lo = seqNum(b.fields.F); hi = i > 0 ? seqNum(ed.blocks[i - 1].seq) : lo; }
      else if (b.event_id === '7' && b.fields.F) { lo = seqNum(b.fields.F); hi = seqNum(b.fields.L || b.fields.F); }
      else return;
      const members = ed.blocks.map((m, k) => k).filter((k) => {
        const n = seqNum(ed.blocks[k].seq);
        return n >= lo && n <= hi;
      });
      if (members.length) out.push({ owner: i, first: members[0], last: members[members.length - 1], kind: b.event_id });
    });
    const laneEnd = [];      // greedy lanes so overlapping brackets sit side by side
    for (const r of out) {
      const top = Math.min(r.first, r.owner);
      const bot = Math.max(r.last, r.owner);
      let lane = laneEnd.findIndex((end) => end < top);
      if (lane < 0) { lane = laneEnd.length; laneEnd.push(bot); } else laneEnd[lane] = bot;
      Object.assign(r, { lane, top, bot });
    }
    return out;
  }

  function summary(b) {
    if (b.event_id === 'T') return esc(b.fields.T || '');
    if (b.event_id === '6') return `<span class="rng">↻ repeat N${esc(b.fields.F || '?')}–N${esc(ed.blocks[b.index - 1] ? ed.blocks[b.index - 1].seq : '?')} ×${esc(b.fields.T || '?')}</span> `
      + Object.entries(b.fields).filter(([k]) => !'FT'.includes(k)).map(([k, v]) => `${k}${esc(v)}`).join(' ');
    if (b.event_id === '7') return `<span class="rng">⤷ run N${esc(b.fields.F || '?')}–N${esc(b.fields.L || '?')}</span>`;
    const cycG = b.event_id === 'X' ? cycleGOf(b.fields, ed.cycles) : null;
    return Object.entries(b.fields).filter(([k]) => !(cycG != null && k === 'G')).map(([k, v]) => `${k}${esc(v)}`).join(' ');
  }

  function renderList() {
    const ol = $('ed-list');
    const rs = ranges();
    const lanes = rs.reduce((m, r) => Math.max(m, r.lane + 1), 0);
    const si = ed.blocks.findIndex((b) => b.seq === sel);
    const hot = rs.filter((r) => si === r.owner || (si >= r.first && si <= r.last));
    ol.textContent = '';
    ol.style.setProperty('--lanes', lanes);
    let seqCh = 0;
    let evCh = 0;
    ed.blocks.forEach((b, i) => {
      const li = document.createElement('li');
      li.dataset.seq = b.seq;
      if (b.seq === sel && !(draft && draft.mode === 'insert')) li.classList.add('sel');
      if (draft && draft.mode === 'edit' && draft.seq === b.seq && isDirty()) li.classList.add('dirty');
      let gutter = '';
      for (let L = 0; L < lanes; L++) {
        const r = rs.find((x) => x.lane === L && i >= x.top && i <= x.bot);
        let cls = '';
        if (r) {
          if (i === r.owner) cls = 'own';
          else if (i >= r.first && i <= r.last) cls = i === r.first && i === r.last ? 'one' : i === r.first ? 'top' : i === r.last ? 'bot' : 'mid';
          else cls = 'pass';   // between the range and the event that calls it
        }
        const on = r && hot.includes(r) ? ' hot' : '';
        gutter += `<span class="lane ${cls}${on}" style="--c:${r ? LANE_COLORS[r.lane % LANE_COLORS.length] : 'transparent'}"></span>`;
      }
      const issues = [...(b.missing && b.missing.length ? [`Missing ${b.missing.join(', ')}`] : []), ...(b.problems || [])];
      const missing = issues.length ? `<span class="miss" title="${esc(issues.join('\n'))}">●</span>` : '';
      const evTitle = b.event_id === 'X' ? blockBadgeTitle(b, ed.cycles) : `(${b.event_id}) ${b.title}`;
      seqCh = Math.max(seqCh, String(b.seq).length + 1);
      evCh = Math.max(evCh, String(evTitle).length + (missing ? 2 : 0));
      li.innerHTML = `<span class="grip" title="Drag to reorder event" aria-hidden="true">⠿</span><span class="gut">${gutter}</span><span class="seq">N${esc(b.seq)}</span>`
        + `<span class="ev" title="${esc(evTitle)}">${esc(evTitle)}${missing}</span><span class="w">${summary(b)}</span>`;
      li.onclick = () => { if (performance.now() < suppressClickUntil) return; trySelect(b.seq); };
      li.ondblclick = () => { if (performance.now() < suppressClickUntil) return; trySelect(b.seq); raw.focus(); };
      ol.appendChild(li);
    });
    fitEventColumns(ol, seqCh, evCh);
    if (draft && draft.mode === 'insert') {
      const anchor = ol.querySelector(`li[data-seq="${CSS.escape(draft.before || draft.after || '')}"]`);
      const li = document.createElement('li');
      li.className = 'sel dirty newrow';
      const spec = activeSpecFor(draft.event_id, draft.fields, ed.events, ed.cycles) || {};
      const newBadge = spec.isCycle ? `X${spec.g} ${spec.name}` : `(${draft.event_id}) ${spec.title || ''}`;
      const posWord = draft.insertPos === 'before' ? 'before' : 'after';
      li.innerHTML = `<span class="grip" aria-hidden="true"></span><span class="gut"></span><span class="seq">NEW</span><span class="ev">${esc(newBadge)}</span>`
        + `<span class="w">${esc(Object.entries(draft.fields).filter(([k]) => !(spec.isCycle && k === 'G')).map(([k, v]) => (draft.event_id === 'T' ? v : k + v)).join(' ')) || `inserted ${posWord} N${esc(draft.before || draft.after || '')} when applied`}</span>`;
      if (anchor) {
        if (draft.insertPos === 'before') anchor.before(li);
        else anchor.after(li);
      } else ol.appendChild(li);
    }
    const s = ol.querySelector('li.sel');
    if (s) s.scrollIntoView({ block: 'nearest' });
  }

  function renderBar() {
    const name = $('ed-name');
    if (document.activeElement !== name) name.value = ed.prog_name;
    const v = $('ed-valid');
    if (ed.valid) { v.textContent = `${ed.blocks.length} events · OK`; v.className = 'pill ok'; v.title = ''; }
    else { v.textContent = `${ed.errors.length} problem${ed.errors.length === 1 ? '' : 's'}`; v.className = 'pill bad'; v.title = ed.errors.join('\n'); }
    $('ed-undo').textContent = `UNDO${ed.undo_depth ? ' (' + ed.undo_depth + ')' : ''}`;
    $('ed-undo').disabled = !ed.undo_depth;
    const st = ctx.getState();
    const note = $('ed-note');
    const running = st && (st.interp !== 'IDLE' || st.paused);
    if (ed.inhibited) { note.textContent = 'Program input is inhibited (PI1): set PI0 on the SET UP page to edit.'; note.hidden = false; }
    else if (running && st.pending_load) { note.textContent = 'Applied changes are waiting: they load into LinuxCNC as soon as the machine is idle.'; note.hidden = false; }
    else if (running) { note.textContent = 'The machine is running: applied changes load into LinuxCNC when it is idle.'; note.hidden = false; }
    else note.hidden = true;
  }

  // ---------------------------------------------------------------- selection & draft
  function isDirty() {
    return draftIsDirty(draft, draft && draft.mode === 'edit' ? blockOf(draft.seq) : null);
  }

  function currentCtx() {
    if (!draft || !ed) return null;
    if (draftPv && draftPv.block_ctx) return draftPv.block_ctx;
    if (draft.mode === 'edit') return (blockOf(draft.seq) || {}).ctx || null;
    const anchorSeq = draft.insertPos === 'before' ? draft.before : draft.after;
    const anchor = blockOf(anchorSeq);
    if (anchor) return draft.insertPos === 'before' ? (anchor.ctx || null) : (anchor.post_ctx || anchor.ctx || null);
    const last = ed.blocks && ed.blocks.length ? ed.blocks[ed.blocks.length - 1] : null;
    return last ? (last.post_ctx || last.ctx || null) : { tool: 0, tool_dia: 0, rpm: 0, feed: 0, units: ed.units || 'inch' };
  }

  function currentIssues() {
    if (!draft || !ed) return [];
    if (draftPv && Array.isArray(draftPv.geometry_issues)) {
      const merged = [...draftPv.geometry_issues];
      for (const p of draftPv.problems || []) if (!merged.includes(p)) merged.push(p);
      return merged;
    }
    if (draft.mode === 'edit') {
      const blk = blockOf(draft.seq);
      if (!blk) return [];
      const merged = [...(blk.geometry_issues || [])];
      for (const p of blk.problems || []) if (!merged.includes(p)) merged.push(p);
      return merged;
    }
    return [];
  }

  function preferredToolNum() {
    const st = ctx.getState ? ctx.getState() : null;
    if (st && Number(st.tool) > 0) return Number(st.tool);
    if (ed && Number(ed.default_tool) > 0) return Number(ed.default_tool);
    return 1;
  }

  function updateFeedPlaceholder() {
    if (!draft || !ed) return;
    const fInp = $('ed-fields')?.querySelector('input[data-letter="F"]');
    if (!fInp) return;
    const ph = feedFieldPlaceholder(draft.event_id, draft.fields, currentCtx());
    if (ph != null) fInp.placeholder = ph;
  }

  function renderCtxBanner() {
    const box = ensureCtxBanner();
    if (!box) return;
    if (!draft || !ed) {
      box.hidden = true;
      box.textContent = '';
      return;
    }
    const c = currentCtx();
    const info = formatCtxSummary(c);
    const cutting = CUTTING_EVENTS.has(draft.event_id);
    const missingTool = cutting && info.tool <= 0;
    const missingFeed = cutting && info.feed <= 0 && !(draft.fields && Number(draft.fields.F) > 0);
    const issues = currentIssues();
    box.hidden = false;
    box.className = 'ed-ctx' + (missingTool || missingFeed || issues.length ? ' warn' : '');

    const tNum = preferredToolNum();
    const row = document.createElement('div');
    row.className = 'ed-ctx-row';
    const chips = document.createElement('div');
    chips.className = 'ed-ctx-chips';
    chips.innerHTML = `<span class="ed-ctx-chip${missingTool ? ' warn' : ''}">${esc(info.toolLabel)}</span>`
      + `<span class="ed-ctx-chip">${esc(info.rpmLabel)}</span>`
      + `<span class="ed-ctx-chip${missingFeed ? ' warn' : ''}">${esc(info.feedLabel)}</span>`
      + `<span class="ed-ctx-chip">${esc(info.units)}</span>`;
    row.appendChild(chips);
    if (missingTool) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'ed-insert-tool';
      btn.className = 'ed-ins-tool';
      btn.textContent = `INSERT T${tNum} M3`;
      btn.onclick = () => insertPrepTool(tNum);
      row.appendChild(btn);
    }
    box.textContent = '';
    box.appendChild(row);
    if (issues.length) {
      const iss = document.createElement('div');
      iss.className = 'ed-ctx-issues';
      iss.innerHTML = issues.map((txt) => `<div>${esc(txt)}</div>`).join('');
      box.appendChild(iss);
    }
  }

  async function insertPrepTool(tNum) {
    if (!draft || !ed || busy) return;
    const fields = { T: String(toolWord(tNum)), S: '1200', M: '3' };
    if (draft.mode === 'edit' && !isDirty()) {
      await send({ action: 'insert', before_seq: draft.seq, event_id: '9', fields }, { keep: draft.seq });
      return;
    }
    busy = true;
    updateDirty();
    try {
      const payload = { action: 'insert', event_id: '9', fields };
      if (draft.mode === 'edit') payload.before_seq = draft.seq;
      else if (draft.insertPos === 'before') payload.before_seq = draft.before;
      else payload.after_seq = draft.after;
      const r = await fetch('/api/edit', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
      });
      const res = await r.json();
      if (!res.ok) {
        ctx.toast(res.message || 'Not possible');
        return;
      }
      ctx.info(res.message || `Added T${tNum} S1200 M3`);
      if (draft.mode === 'insert' && draft.insertPos !== 'before' && res.seq) {
        draft.after = res.seq;
      }
      draftPv = null;
      apply(res.editor, draft.mode === 'edit' ? draft.seq : sel);
      schedulePreview(true);
    } catch (_e) {
      ctx.toast('No connection to the machine service');
    } finally {
      busy = false;
      updateDirty();
    }
  }

  function schedulePreview(immediate = false) {
    clearTimeout(pvTid);
    if (!draft || !ed) return;
    if (raw.classList.contains('bad')) return;
    if (draft.mode === 'edit' && !isDirty()) {
      pvGen += 1;
      draftPv = null;
      emitPreview(ed.preview || null);
      renderCtxBanner();
      updateFeedPlaceholder();
      return;
    }
    const run = async () => {
      if (!draft || !ed || raw.classList.contains('bad')) return;
      const myGen = ++pvGen;
      const snapDraft = {
        mode: draft.mode,
        seq: draft.seq,
        after: draft.after,
        before: draft.before,
        insertPos: draft.insertPos,
        event_id: draft.event_id,
        fields: { ...draft.fields },
      };
      const anchorSeq = snapDraft.mode === 'edit' ? snapDraft.seq : (snapDraft.before || snapDraft.after);
      const idx = Math.max(0, ed.blocks.findIndex((b) => b.seq === anchorSeq));
      const body = {
        action: 'preview',
        idx,
        insert: snapDraft.mode === 'insert',
        mode: snapDraft.insertPos === 'before' ? 'before' : 'after',
        event_id: snapDraft.event_id,
        fields: snapDraft.fields,
      };
      if (snapDraft.mode === 'edit') body.seq = snapDraft.seq;
      else if (snapDraft.insertPos === 'before') body.before_seq = snapDraft.before;
      else body.after_seq = snapDraft.after;
      try {
        const r = await fetch('/api/edit', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
        });
        const pv = await r.json();
        if (myGen !== pvGen || !draft) return;
        draftPv = pv;
        renderCtxBanner();
        updateFeedPlaceholder();
        updateDirty();
        if (pv.ok && pv.result) {
          emitPreview(pv);
          if (typeof ctx.onSelect === 'function') ctx.onSelect(pv.focus_seq || sel);
        } else if (!blankInsert()) {
          emitPreview({
            ok: false,
            error: pv.message || (pv.problems || []).join('; ') || 'Cannot draw preview',
            skipped: pv.skipped || [],
          });
        }
      } catch (_e) {
        // ignore transient preview failures while editing
      }
    };
    if (immediate) run();
    else pvTid = setTimeout(run, 120);
  }

  // Leaving an unapplied change: a new event with nothing typed is simply dropped; anything else
  // asks once ("tap again to discard"), and a second tap within 4 s discards it.
  let leaveArmed = -Infinity;
  function blankInsert() {
    return !!draft && draft.mode === 'insert' && !Object.values(draft.fields).some((v) => String(v).trim());
  }
  // a line in the CODE box that can't be read: it is not in the draft, and must not be passed over
  // (the mark goes where the page writes the box itself)
  const unread = () => !!draft && raw.classList.contains('bad');
  const touched = () => isDirty() || unread();
  function mayLeave() {
    if (!unread() && (!isDirty() || blankInsert())) {
      if (blankInsert()) revert();
      return true;
    }
    if (performance.now() - leaveArmed < 4000) {
      leaveArmed = -Infinity;
      revert();
      return true;
    }
    leaveArmed = performance.now();
    ctx.toast(draft.mode === 'insert' ? 'The new event is not applied: tap again to discard it, or APPLY'
      : `N${draft.seq} has changes that are not applied: tap again to discard them, or APPLY`);
    return false;
  }
  function trySelect(seq) {
    if (unread() && draft.mode === 'edit' && draft.seq === seq) return true;        // the same line tapped: it stays as typed
    if (touched() && !(draft.mode === 'edit' && draft.seq === seq) && !mayLeave()) return false;
    leaveArmed = -Infinity;
    closeTypes();
    if (draft && draft.mode === 'insert') draft = null;
    keyEntry = false;
    raw.classList.remove('bad');
    select(seq);
    renderList();
    return true;
  }

  function select(seq, keepDraft = false) {
    sel = seq;
    const b = blockOf(seq);
    if (!(keepDraft && isDirty())) {
      draft = b ? { mode: 'edit', seq: b.seq, event_id: b.event_id, fields: { ...b.fields } } : null;
      draftPv = null;
      keyEntry = false;
      emitPreview(ed ? ed.preview || null : null);
    }
    renderForm();
    ctx.onSelect(seq);
  }

  function startInsert(firstKey = '', opts = {}) {
    if (touched() && !mayLeave()) return false;
    leaveArmed = -Infinity;
    const mode = opts.mode === 'before' ? 'before' : 'after';
    const anchor = sel || (ed.blocks.length ? ed.blocks[mode === 'before' ? 0 : ed.blocks.length - 1].seq : 'end');
    draft = {
      mode: 'insert',
      insertPos: mode,
      after: mode === 'after' ? anchor : '',
      before: mode === 'before' ? anchor : '',
      event_id: draft ? draft.event_id : '0',
      fields: {},
    };
    draftPv = null;
    keyEntry = true;
    renderForm();
    renderList();
    const openMenu = opts.openMenu !== undefined ? !!opts.openMenu : !firstKey;
    if (openMenu) {
      $('ed-types').hidden = false;
      hideTip();
    } else {
      closeTypes();
    }
    raw.value = firstKey;
    raw.focus();
    if (firstKey) onRawInput();
    else schedulePreview(true);
    return true;
  }

  function closeTypes() {
    $('ed-types').hidden = true;
    hideTip();
  }

  function hideTip() {
    const tip = $('ed-tip');
    if (tip) tip.hidden = true;
  }

  function showTip(bt, item) {
    const tip = $('ed-tip');
    const form = bt.closest('.ed-form');
    if (!tip || !form) return;
    const head = item.isCycle ? `X${item.g} · ${item.name}` : `${item.id} · ${item.title}`;
    const toolLine = item.tool ? `<div><b>Tool:</b> ${esc(item.tool)}</div>` : '';
    const reqLine = `<div><b>Required:</b> ${esc(item.req_text || 'none')}</div>`;
    tip.innerHTML = `<div class="tip-head">${esc(head)}</div><div class="tip-desc">${esc(item.summary || item.title || '')}</div><div class="tip-meta">${toolLine}${reqLine}</div>`;
    tip.hidden = false;
    const fr = form.getBoundingClientRect();
    const br = bt.getBoundingClientRect();
    const tw = tip.offsetWidth || 320;
    const th = tip.offsetHeight || 76;
    const left = Math.max(8, Math.min(fr.width - tw - 8, br.left - fr.left));
    let top = br.bottom - fr.top + 6;
    if (top + th > fr.height - 8) top = Math.max(8, br.top - fr.top - th - 6);
    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(top)}px`;
  }

  function renderTypes() {
    const box = $('ed-types');
    box.textContent = '';
    const { convomill, groups } = buildTypeMenuSections(ed.events, ed.cycles, ed.cycle_groups);
    const activeG = draft && draft.event_id === 'X' ? cycleGOf(draft.fields, ed.cycles) : null;

    const makeBtn = (item, isCycle) => {
      const bt = document.createElement('button');
      const code = isCycle ? item.code : item.id;
      const lbl = isCycle ? item.name : item.label;
      const on = isCycle ? (draft && draft.event_id === 'X' && activeG === item.g)
        : (draft && draft.event_id === item.id);
      bt.type = 'button';
      bt.className = 'type' + (on ? ' on' : '');
      bt.dataset.code = code;
      if (item.tooltip) {
        bt.dataset.tooltip = item.tooltip;
        bt.setAttribute('aria-label', item.tooltip);
      }
      bt.innerHTML = `<b>${esc(code)}</b><span>${esc(lbl)}</span>`;
      bt.onmouseenter = () => showTip(bt, { ...item, isCycle });
      bt.onfocus = () => showTip(bt, { ...item, isCycle });
      bt.onmouseleave = hideTip;
      bt.onblur = hideTip;
      bt.onclick = () => { closeTypes(); setType(isCycle ? 'X' : item.id, isCycle ? item.g : null); };
      return bt;
    };

    const evGrid = document.createElement('div');
    evGrid.className = 'ed-type-grid';
    for (const e of convomill) evGrid.appendChild(makeBtn(e, false));
    box.appendChild(evGrid);

    if (groups.length) {
      const sep = document.createElement('div');
      sep.className = 'ed-type-sep';
      sep.innerHTML = '<b>LINUXCNC CYCLES</b><span class="ed-type-warn">Won\u2019t run on original control</span>';
      box.appendChild(sep);
      for (const grp of groups) {
        const hdr = document.createElement('div');
        hdr.className = 'ed-type-grp';
        hdr.textContent = grp.name;
        box.appendChild(hdr);
        const grid = document.createElement('div');
        grid.className = 'ed-type-grid';
        for (const c of grp.items) grid.appendChild(makeBtn(c, true));
        box.appendChild(grid);
      }
    }
    box.onscroll = hideTip;
  }

  function setType(id, cycleG = null) {
    if (!draft) return;
    if (id === 'X' && cycleG != null) {
      if (draft.event_id === 'X' && cycleGOf(draft.fields, ed.cycles) === cycleG) return;
      const cyc = cycleOf(cycleG);
      if (!cyc) return;
      const keep = { G: String(cycleG) };
      for (const f of cyc.fields) if (draft.fields[f.letter] != null) keep[f.letter] = draft.fields[f.letter];
      draft.event_id = 'X';
      draft.fields = keep;
      renderForm();
      renderList();
      schedulePreview(true);
      return;
    }
    if (draft.event_id === id) return;
    const prevWasX = draft.event_id === 'X';
    const spec = specOf(id);
    const keep = {};
    for (const f of spec.fields) {
      if (prevWasX && f.letter === 'G') continue;   // do not carry X cycle number into Position/Frame/Arc G
      if (draft.fields[f.letter] != null) keep[f.letter] = draft.fields[f.letter];
    }
    draft.event_id = id;
    draft.fields = keep;
    renderForm();
    renderList();
    schedulePreview(true);
  }

  function renderForm(skipRaw = false) {
    const title = $('ed-title');
    const box = $('ed-fields');
    const psSel = $('ed-preset');
    box.textContent = '';
    if (!draft) {
      title.textContent = 'No event selected';
      $('ed-type').textContent = '—';
      if (psSel) psSel.hidden = true;
      if (!skipRaw) { raw.value = ''; raw.classList.remove('bad'); }
      renderCtxBanner();
      return;
    }
    const spec = activeSpecFor(draft.event_id, draft.fields, ed.events, ed.cycles)
      || { fields: [], required: [], title: draft.event_id, isCycle: false };
    title.textContent = draft.mode === 'insert'
      ? `NEW EVENT ${draft.insertPos === 'before' ? 'before' : 'after'} N${draft.before || draft.after}`
      : `N${draft.seq}`;
    const btnText = spec.isCycle ? `<b>X${spec.g}</b> ${esc(spec.name)}` : `<b>${esc(draft.event_id)}</b> ${esc(spec.title)}`;
    $('ed-type').innerHTML = `${btnText} <span class="caret">▾</span>`;
    if (psSel) {
      const presets = spec.isCycle && Array.isArray(spec.presets) ? spec.presets : [];
      psSel.hidden = !presets.length;
      psSel.textContent = '';
      if (presets.length) {
        const opt0 = document.createElement('option');
        opt0.value = '';
        opt0.textContent = 'PRESET…';
        psSel.appendChild(opt0);
        presets.forEach((p, idx) => {
          const opt = document.createElement('option');
          opt.value = String(idx);
          opt.textContent = p.name;
          psSel.appendChild(opt);
        });
      }
    }
    renderTypes();
    if (!skipRaw) { raw.value = formatCode(draft.event_id, draft.fields, spec); raw.classList.remove('bad'); }
    box.classList.toggle('two', spec.fields.length > 16);
    const base = draft.mode === 'edit' ? (blockOf(draft.seq) || { fields: {} }).fields : {};
    const missing = new Set(missingNow());
    const activeCtx = currentCtx();
    for (const f of spec.fields) {
      const row = document.createElement('label');
      row.className = 'fld' + (missing.has(f.letter) ? ' req' : '') + ((draft.fields[f.letter] || '') !== (base[f.letter] || '') ? ' chg' : '');
      const textual = draft.event_id === 'T' && f.letter === 'T';
      row.innerHTML = `<b>${esc(f.letter)}</b><span class="d">${esc(f.desc.toLowerCase())}</span>`;
      const inp = document.createElement('input');
      inp.value = draft.fields[f.letter] || '';
      // greyed: what a blank word really does (the translator's default), hover for details;
      // required words show nothing (except context-aware F placeholder on cutting events)
      const fPh = f.letter === 'F' ? feedFieldPlaceholder(draft.event_id, draft.fields, activeCtx) : null;
      inp.placeholder = fPh != null ? fPh : (missing.has(f.letter) ? '' : (f.hint || ''));
      if (f.hint_note) row.title = f.hint_note;
      inp.inputMode = textual ? 'text' : 'decimal';
      inp.spellcheck = false;
      inp.autocomplete = 'off';
      inp.dataset.letter = f.letter;
      inp.oninput = () => {
        const v = inp.value.trim();
        if (v) draft.fields[f.letter] = textual ? inp.value : v; else delete draft.fields[f.letter];
        row.classList.toggle('chg', (draft.fields[f.letter] || '') !== (base[f.letter] || ''));
        raw.value = formatCode(draft.event_id, draft.fields, spec);
        raw.classList.remove('bad');
        refreshMarks();
        schedulePreview(false);
      };
      inp.onchange = () => schedulePreview(true);
      inp.onkeydown = (ev) => {
        if (ev.key === 'Enter') { ev.preventDefault(); applyDraft(); }
        else if (ev.key === 'Escape') { ev.preventDefault(); revert(); }
      };
      row.appendChild(inp);
      box.appendChild(row);
    }
    renderCtxBanner();
    updateDirty();
  }

  function refreshMarks() {
    const miss = new Set(missingNow());
    for (const r of $('ed-fields').querySelectorAll('.fld')) r.classList.toggle('req', miss.has(r.querySelector('input').dataset.letter));
    renderCtxBanner();
    updateFeedPlaceholder();
    updateDirty();
    if (draft && draft.mode === 'insert') renderList();
  }

  // the CODE line: parse as the operator types; the form follows
  function onRawInput() {
    if (!draft) return;
    if ($('ed-types') && !$('ed-types').hidden) closeTypes();
    const prevG = draft.event_id === 'X' ? cycleGOf(draft.fields, ed.cycles) : null;
    const res = parseCode(raw.value, draft.event_id, specOf, cycleOf);
    raw.classList.toggle('bad', !!res.error);
    if (res.error) { setMsg(res.error, true); updateDirty(); return; }
    const nextG = res.event_id === 'X' ? cycleGOf(res.fields, ed.cycles) : null;
    const typeChanged = res.event_id !== draft.event_id || prevG !== nextG;
    draft.event_id = res.event_id;
    draft.fields = res.fields;
    if (typeChanged) { renderForm(true); renderList(); schedulePreview(false); return; }
    const base = draft.mode === 'edit' ? (blockOf(draft.seq) || { fields: {} }).fields : {};
    for (const inp of $('ed-fields').querySelectorAll('input')) {
      const L = inp.dataset.letter;
      inp.value = draft.fields[L] || '';
      inp.closest('.fld').classList.toggle('chg', (draft.fields[L] || '') !== (base[L] || ''));
    }
    refreshMarks();
    schedulePreview(false);
  }
  raw.oninput = onRawInput;
  raw.onkeydown = (ev) => {
    if (ev.key === 'Enter') { ev.preventDefault(); if (!raw.classList.contains('bad')) { keyEntry = true; applyDraft(); } }
    else if (ev.key === 'Escape') { ev.preventDefault(); revert(); raw.blur(); }
  };

  // the control's own completeness rules (same as the service)
  function missingNow() {
    if (!draft) return [];
    const f = draft.fields;
    const has = (k) => !!(f[k] && String(f[k]).trim());
    switch (draft.event_id) {
      case '3': return ['X', 'Y', 'Z', 'W', 'R'].filter((k) => !has(k));
      case '4': return ['X', 'Y', 'R', 'Z', 'W'].filter((k) => !has(k));
      case '5': return ['R', 'H', 'Z'].filter((k) => !has(k));
      case '2': return [...(has('X') || has('Y') || has('A') || has('B') ? [] : ['X']), ...(has('I') || has('J') || has('R') ? [] : ['I'])];
      case 'C': return [...(has('L') ? [] : ['L']), ...(has('R') || (has('I') && has('J')) ? [] : ['R'])];
      case 'X': return ['G', 'Z'].filter((k) => !has(k));
      default: return [];
    }
  }

  function setMsg(text, warn) {
    $('ed-msg').textContent = text;
    $('ed-msg').className = 'ed-msg' + (warn ? ' warn' : '');
  }

  function updateDirty() {
    const d = isDirty();
    $('ed-dirty').hidden = !d;
    $('ed-apply').disabled = !d || busy;
    $('ed-revert').disabled = !(d || unread()) || busy;
    if (!raw.classList.contains('bad')) {
      const miss = missingNow();
      const blk = draft && draft.mode === 'edit' ? blockOf(draft.seq) : null;
      const probs = draftPv && (d || draft?.mode === 'insert')
        ? (draftPv.problems || [])
        : (blk && !d ? blk.problems || [] : []);
      if (miss.length) setMsg(`Still needed: ${miss.join(', ')}`, true);
      else if (probs.length) setMsg(probs.join(' · '), true);
      else setMsg(d ? 'Enter or APPLY to apply · Esc or REVERT to drop' : '', false);
    }
    const li = $('ed-list').querySelector(`li[data-seq="${draft && draft.seq ? CSS.escape(draft.seq) : ''}"]`);
    if (li) li.classList.toggle('dirty', d);
  }

  function revert() {
    clearTimeout(pvTid);
    pvGen += 1;
    draftPv = null;
    closeTypes();
    if (draft && draft.mode === 'insert') draft = null;
    keyEntry = false;
    raw.classList.remove('bad');
    select(sel);
    renderList();
  }

  // ---------------------------------------------------------------- actions
  async function send(body, { keep } = {}) {
    busy = true;
    updateDirty();
    try {
      const r = await fetch('/api/edit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const res = await r.json();
      if (!res.ok) ctx.toast(res.message || 'Not possible');
      else if (res.missing_fields && res.missing_fields.length) ctx.toast(`${res.message}`);
      else if (res.message && res.message !== 'No change') ctx.info(res.message);
      if (res.ok) draft = null;
      apply(res.editor, keep !== undefined ? keep : (res.seq || sel));
      return res;
    } catch (e) {
      ctx.toast('No connection to the machine service');
      return { ok: false };
    } finally {
      busy = false;
      updateDirty();
    }
  }

  async function applyDraft() {
    if (!draft || !isDirty() || busy) return;
    clearTimeout(pvTid);
    pvGen += 1;
    const continueEntry = keyEntry && draft.mode === 'insert';
    let insBody;
    if (draft.mode === 'insert') {
      insBody = { action: 'insert', event_id: draft.event_id, fields: draft.fields };
      if (draft.insertPos === 'before') insBody.before_seq = draft.before;
      else insBody.after_seq = draft.after;
    } else {
      insBody = { action: 'update', seq: draft.seq, event_id: draft.event_id, fields: draft.fields };
    }
    const res = await send(insBody);
    if (res.ok && continueEntry) startInsert('', { openMenu: false });   // keep keying: the next event goes after this one
  }

  function armOnce(id, label, fn) {
    const b = $(id);
    if (armed[id]) {
      clearTimeout(armed[id].t);
      b.textContent = armed[id].label;
      b.classList.remove('armed');
      delete armed[id];
      fn();
      return;
    }
    armed[id] = { label: b.textContent, t: setTimeout(() => { b.textContent = armed[id].label; b.classList.remove('armed'); delete armed[id]; }, 3000) };
    b.textContent = label;
    b.classList.add('armed');
  }

  $('ed-apply').onclick = applyDraft;
  $('ed-revert').onclick = revert;
  $('ed-type').onclick = () => {
    if (!draft) return;
    const box = $('ed-types');
    box.hidden = !box.hidden;
    if (box.hidden) hideTip();
  };
  if ($('ed-preset')) {
    $('ed-preset').onchange = () => {
      const selEl = $('ed-preset');
      const idx = parseInt(selEl.value, 10);
      selEl.value = '';
      if (!draft || Number.isNaN(idx)) return;
      const spec = activeSpecFor(draft.event_id, draft.fields, ed.events, ed.cycles);
      const ps = spec && spec.isCycle && spec.presets ? spec.presets[idx] : null;
      if (!ps) return;
      // a preset is a shape: keep where the operator put it (X Y), fill the rest
      const at = {};
      for (const k of ['X', 'Y']) if (draft.fields[k] != null) at[k] = draft.fields[k];
      draft.fields = { G: String(spec.g), ...ps.fields, ...at };
      renderForm();
      renderList();
      schedulePreview(true);
    };
  }
  document.addEventListener('pointerdown', (ev) => {
    const box = $('ed-types');
    if (box && !box.hidden && !box.contains(ev.target) && !$('ed-type').contains(ev.target) && !($('ed-ins') && $('ed-ins').contains(ev.target))) {
      closeTypes();
    }
  });
  $('ed-undo').onclick = () => { if (!touched()) send({ action: 'undo' }); else ctx.toast('APPLY or REVERT the open change first'); };
  $('ed-renum').onclick = () => { if (!touched()) send({ action: 'renumber' }, { keep: null }); else ctx.toast('APPLY or REVERT the open change first'); };
  const moveStep = (dir) => {
    if (!sel || busy) return;
    if (blankInsert()) revert();
    else if (touched()) { ctx.toast('APPLY or REVERT the open change first'); return; }
    send({ action: 'move', seq: sel, dir });
  };
  $('ed-up').onclick = () => moveStep(-1);
  $('ed-down').onclick = () => moveStep(1);

  // ---------------------------------------------------------------- drag-to-reorder (#ed-list)
  const edListEl = $('ed-list');
  function clearDropIndicators() {
    if (!edListEl) return;
    for (const row of edListEl.querySelectorAll('li.drop-before, li.drop-after')) {
      row.classList.remove('drop-before', 'drop-after');
    }
  }
  function endDrag(cancel) {
    if (!dragState) return null;
    const st = dragState;
    dragState = null;
    if (st.scrollTimer) clearInterval(st.scrollTimer);
    if (st.ghost && st.ghost.parentNode) st.ghost.parentNode.removeChild(st.ghost);
    if (edListEl) {
      edListEl.classList.remove('dragging-list');
      for (const row of edListEl.querySelectorAll('li.dragging')) row.classList.remove('dragging');
      clearDropIndicators();
      if (st.captured && typeof edListEl.releasePointerCapture === 'function') {
        try { edListEl.releasePointerCapture(st.pointerId); } catch (_e) {}
      }
    }
    if (st.active) suppressClickUntil = performance.now() + 250;
    return cancel ? null : st;
  }
  function updateDragHover(clientX, clientY) {
    if (!dragState || !dragState.active || !edListEl || !ed) return;
    dragState.lastX = clientX;
    dragState.lastY = clientY;
    if (dragState.ghost) {
      const gx = Math.max(8, Math.min(window.innerWidth - 260, clientX + 14));
      const gy = Math.max(8, Math.min(window.innerHeight - 44, clientY - 18));
      dragState.ghost.style.left = `${Math.round(gx)}px`;
      dragState.ghost.style.top = `${Math.round(gy)}px`;
    }
    const or = edListEl.getBoundingClientRect();
    const outX = clientX < or.left - 140 || clientX > or.right + 140;
    clearDropIndicators();
    if (outX) {
      dragState.target = null;
      return;
    }
    const rows = [...edListEl.querySelectorAll('li[data-seq]:not(.newrow)')];
    const rects = rows.map((row) => {
      const r = row.getBoundingClientRect();
      return { seq: row.dataset.seq, top: r.top, bottom: r.bottom };
    });
    const drop = resolveDropRow(rects, clientY);
    const move = drop ? computeMoveTarget(ed.blocks, dragState.seq, drop.targetSeq, drop.half) : { noop: true };
    dragState.target = move;
    if (!move.noop) {
      const indRow = edListEl.querySelector(`li[data-seq="${CSS.escape(move.indicatorSeq)}"]`);
      if (indRow) indRow.classList.add(move.indicatorPos === 'before' ? 'drop-before' : 'drop-after');
    }
  }
  if (edListEl) {
    edListEl.addEventListener('pointerdown', (ev) => {
      if (busy || !ed || !ed.blocks || ed.blocks.length < 2) return;
      if (ev.pointerType === 'mouse' && ev.button !== 0) return;
      const li = ev.target && ev.target.closest ? ev.target.closest('li[data-seq]') : null;
      if (!li || li.classList.contains('newrow')) return;
      const fromGrip = !!(ev.target && ev.target.closest && ev.target.closest('.grip'));
      if (!fromGrip) return;   // lines move only by their handle; a drag elsewhere scrolls (dragscroll.js)
      if (fromGrip) ev.preventDefault();
      dragState = {
        seq: li.dataset.seq,
        li,
        pointerId: ev.pointerId,
        startX: ev.clientX,
        startY: ev.clientY,
        lastX: ev.clientX,
        lastY: ev.clientY,
        fromGrip,
        active: false,
        captured: false,
        target: null,
        ghost: null,
        scrollTimer: 0,
      };
    });
  }
  window.addEventListener('pointermove', (ev) => {
    if (!dragState || ev.pointerId !== dragState.pointerId) return;
    if (!dragState.active) {
      const dx = ev.clientX - dragState.startX;
      const dy = ev.clientY - dragState.startY;
      const thresh = dragState.fromGrip ? 4 : 6;
      if (!dragState.fromGrip && Math.abs(dx) > Math.abs(dy) * 1.8 && Math.abs(dx) > 10) {
        dragState = null;
        return;
      }
      if (Math.abs(dy) < thresh && !(dragState.fromGrip && Math.hypot(dx, dy) >= thresh)) return;
      if (!ed || busy) { dragState = null; return; }
      if (ed.inhibited) {
        ctx.toast('Program input is inhibited (PI1): set PI0 on the SET UP page to edit.');
        dragState = null;
        return;
      }
      if (blankInsert()) {
        revert();
        const refreshed = edListEl ? edListEl.querySelector(`li[data-seq="${CSS.escape(dragState.seq)}"]`) : null;
        if (refreshed) dragState.li = refreshed;
      } else if (touched()) {
        ctx.toast('APPLY or REVERT the open change first');
        dragState = null;
        return;
      }
      dragState.active = true;
      closeTypes();
      if (edListEl) {
        edListEl.classList.add('dragging-list');
        if (typeof edListEl.setPointerCapture === 'function') {
          try { edListEl.setPointerCapture(ev.pointerId); dragState.captured = true; } catch (_e) {}
        }
      }
      if (dragState.li) dragState.li.classList.add('dragging');
      const blk = blockOf(dragState.seq);
      const badge = blk ? (blk.event_id === 'X' ? blockBadgeTitle(blk, ed.cycles) : `(${blk.event_id}) ${blk.title}`) : '';
      const ghost = document.createElement('div');
      ghost.className = 'ed-drag-ghost';
      ghost.textContent = `N${dragState.seq}${badge ? ' · ' + badge : ''}`;
      document.body.appendChild(ghost);
      dragState.ghost = ghost;
      dragState.scrollTimer = setInterval(() => {
        if (!dragState || !dragState.active || !edListEl) return;
        const or = edListEl.getBoundingClientRect();
        const edge = 36;
        let delta = 0;
        if (dragState.lastY < or.top + edge) delta = -Math.ceil((or.top + edge - dragState.lastY) / 4);
        else if (dragState.lastY > or.bottom - edge) delta = Math.ceil((dragState.lastY - (or.bottom - edge)) / 4);
        if (delta) {
          edListEl.scrollTop += delta;
          updateDragHover(dragState.lastX, dragState.lastY);
        }
      }, 24);
    }
    ev.preventDefault();
    updateDragHover(ev.clientX, ev.clientY);
  });
  window.addEventListener('pointerup', async (ev) => {
    if (!dragState || ev.pointerId !== dragState.pointerId) return;
    if (dragState.active) updateDragHover(ev.clientX, ev.clientY);
    const done = endDrag(false);
    if (done && done.active && done.target && !done.target.noop) {
      await send(done.target.payload, { keep: done.seq });
    }
  });
  window.addEventListener('pointercancel', (ev) => {
    if (!dragState || ev.pointerId !== dragState.pointerId) return;
    endDrag(true);
  });
  window.addEventListener('blur', () => { endDrag(true); });
  window.addEventListener('pagehide', () => { endDrag(true); });
  $('ed-ins').onclick = () => startInsert('', { mode: 'after', openMenu: true });
  if ($('ed-ins-before')) $('ed-ins-before').onclick = () => startInsert('', { mode: 'before', openMenu: true });
  $('ed-del').onclick = () => {
    if (!sel || touched()) return;
    armOnce('ed-del', `DELETE N${sel}?`, () => send({ action: 'delete', seq: sel }));
  };
  $('ed-new').onclick = () => {
    if (touched()) { ctx.toast('APPLY or REVERT the open change first'); return; }
    armOnce('ed-new', 'START NEW?', () => send({ action: 'new', name: 'NEW' }, { keep: null }));
  };
  $('ed-save').onclick = async () => {
    if (touched()) { ctx.toast('APPLY or REVERT the open change first'); return; }
    if (armed['ed-save']) { armOnce('ed-save', '', () => send({ action: 'save', overwrite: true })); return; }
    const res = await send({ action: 'save' });
    if (!res.ok && res.exists) armOnce('ed-save', `OVERWRITE ${ed.prog_name}.DP?`, () => {});
  };
  const name = $('ed-name');
  const rename = () => { const v = name.value.trim().toUpperCase(); if (ed && v && v !== ed.prog_name) send({ action: 'rename', name: v }); };
  name.onchange = rename;
  name.onkeydown = (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); name.blur(); } };

  // With nothing focused: typing starts a new event after the selected one (its first key goes on
  // the CODE line); F2 edits the selected event's code; arrows move; Enter / Esc apply / revert.
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && dragState) { endDrag(true); ev.preventDefault(); return; }
    if (!ctx.active() || !ed || ev.ctrlKey || ev.altKey || ev.metaKey) return;
    if (document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) return;
    const k = ev.key;
    if (k.length === 1 && /[0-9A-Za-z(<]/.test(k)) { if (startInsert(k, { openMenu: false })) ev.preventDefault(); }
    else if (k === 'F2' || k === 'Insert') { ev.preventDefault(); if (k === 'Insert') startInsert('', { openMenu: true }); else if (draft) raw.focus(); }
    else if (k === 'ArrowDown' || k === 'ArrowUp') {
      const i = ed.blocks.findIndex((b) => b.seq === sel);
      const j = Math.max(0, Math.min(ed.blocks.length - 1, i + (k === 'ArrowDown' ? 1 : -1)));
      trySelect(ed.blocks[j].seq);
      ev.preventDefault();
    } else if (k === 'Enter') { applyDraft(); ev.preventDefault(); }
    else if (k === 'Escape') {
      if (dragState && dragState.active) { endDrag(true); ev.preventDefault(); return; }
      revert(); closeTypes(); ev.preventDefault();
    }
  });

  const controller = {
    load,
    // called on every state message: reload when the program changed elsewhere (keypad, AI)
    onState(st) {
      if (!ed) return;
      renderBar();
      if (st.edit_version !== ed.version && !busy) {
        if (isDirty()) $('ed-note').textContent = 'The program was changed elsewhere; your open change still applies to its event.';
        load(true);
      }
    },
    selected: () => sel,
    hasDraft: () => isDirty(),
    hasDirty: () => isDirty(),
    // changed and not applied; a new event nothing was typed into is not
    unapplied: () => unread() || isDirty() && !(draft.mode === 'insert' && !Object.values(draft.fields || {}).some((v) => String(v ?? '').trim())),
    mayLeave,
  };
  activeController = controller;
  return controller;
}
