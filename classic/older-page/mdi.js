// mdi.js - MDI page: type one G-code line or ConvoMill event block and execute it safely.
//
// Keyboard-first: typing with nothing focused starts the CMD input, Enter runs (when powered,
// homed, and idle), Esc clears, ArrowUp/ArrowDown recall previous commands from the log.
// Quick chips and clicking past log lines fill CMD without moving the machine until Enter/RUN.

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const _OPT_PREFIX_RE = /^\s*(?:\/\s*)?(?:N\s*(?:\d+(?:\.\d*)?|\.\d+)\s*)?/i;

function _splitLinePrefix(raw) {
  const s = String(raw || '').trim();
  const m = s.match(/^\s*(\/\s*)?(N\s*(?:\d+(?:\.\d*)?|\.\d+)\s*)?(.*)$/i);
  if (!m) return { prefix: '', body: s };
  let prefix = '';
  if (m[1]) prefix += '/ ';
  if (m[2]) prefix += m[2].trim().toUpperCase() + ' ';
  return { prefix, body: (m[3] || '').trim() };
}

function _isUnambiguousXShort(body) {
  const mx = body.match(/^X(\d+)\s+(.+)$/i);
  if (!mx) return null;
  const gNum = parseInt(mx[1], 10);
  const tail = mx[2].trim();
  const tailU = tail.toUpperCase();
  if (gNum < 1 || gNum > 19 || /^[GM]\d/.test(tailU)) return null;
  const hasEvidence = /[$#]$/.test(tailU)
    || /(?:^|\s)X[+-]?(?:\d|\.)/.test(tailU)
    || (!/\bM0*6\b/.test(tailU) && /(?:^|\s)[LHWUVDKQBT][+-]?(?:\d|\.)/.test(tailU))
    || /(?:^|\s)[NS]\d{1,2}(?!\d)/.test(tailU);
  if (!hasEvidence) return null;
  return { g: String(gNum), tail };
}

export function isConvoMillInput(raw) {
  const lines = String(raw || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return false;
  for (const ln of lines) {
    const { body } = _splitLinePrefix(ln);
    if (!body) continue;
    if (/^\(\s*X\s*(?:G?\s*\d+)?\s*\)/i.test(body)) return true;
    if (/^\(\s*[0-9CESPRTM]\s*\/?\s*\)/i.test(body)) return true;
    if (/^X\s+G\s*\d+\b/i.test(body)) return true;
    if (_isUnambiguousXShort(body)) return true;
    if (/^[0-9]\s*[A-Za-z]/.test(body) || /^[0-9]\s+\S/.test(body)) return true;
    if (/^C(?:\s+[GRDLISJTKABCZF].*|\s*$)/i.test(body)) return true;
    if (/^S\s+[PABIJX][+-]?(?:\d|\.)/i.test(body)) return true;
    if (/^R\s+[CXYZGRWSTPD]\S*/i.test(body)) return true;
    if (/^E\s+[GMXYZFST]\S*/i.test(body)) return true;
  }
  return false;
}

export function normalizeMdiText(raw) {
  const lines = String(raw || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return '';
  const normOne = (ln) => {
    const { prefix, body } = _splitLinePrefix(ln);
    if (!body) return '';
    const cleanTail = (t) => t.replace(/[$#]+\s*$/, '').trim();
    const mxP = body.match(/^\(\s*X\s*(?:G?\s*(\d+))?\s*\)\s*(?:G\s*(\d+)\b)?(.*)$/i);
    if (mxP) {
      const g = mxP[1] || mxP[2];
      const tail = cleanTail(mxP[3] || '').toUpperCase();
      const head = g ? `(X)G${g}` : '(X)';
      return `${prefix}${head}${tail ? ' ' + tail : ''}`.trim();
    }
    const mp = body.match(/^(\(\s*[0-9CESPRTM]\s*\/?\s*\))(.*)$/i);
    if (mp) {
      const code = mp[1].toUpperCase();
      const tail = cleanTail(mp[2] || '');
      const isText = /^\(\s*T\s*\)/i.test(code);
      return `${prefix}${code}${tail ? (isText ? '' : ' ') + (isText ? tail : tail.toUpperCase()) : ''}`.trim();
    }
    const mxG = body.match(/^X\s+G\s*(\d+)\b(.*)$/i);
    if (mxG) {
      const tail = cleanTail(mxG[2] || '').toUpperCase();
      return `${prefix}(X)G${mxG[1]}${tail ? ' ' + tail : ''}`.trim();
    }
    const mxS = _isUnambiguousXShort(body);
    if (mxS) {
      const tail = cleanTail(mxS.tail).toUpperCase();
      return `${prefix}(X)G${mxS.g}${tail ? ' ' + tail : ''}`.trim();
    }
    const mNum = body.match(/^([0-9])(?:\s+(.*)|\s*([A-Za-z].*))$/);
    if (mNum) {
      const rest = cleanTail(mNum[2] || mNum[3] || '').toUpperCase();
      if (rest) return `${prefix}(${mNum[1]}) ${rest}`.trim();
    }
    const mC = body.match(/^C(?:\s+([GRDLISJTKABCZF].*)|\s*$)/i);
    if (mC) {
      const tail = cleanTail(mC[1] || '').toUpperCase();
      return `${prefix}(C)${tail ? ' ' + tail : ''}`.trim();
    }
    const mS = body.match(/^S\s+([PABIJX][+-]?(?:\d|\.).*)$/i);
    if (mS) return `${prefix}(S) ${cleanTail(mS[1]).toUpperCase()}`.trim();
    const mR = body.match(/^R\s+([CXYZGRWSTPD]\S*.*)$/i);
    if (mR) return `${prefix}(R) ${cleanTail(mR[1]).toUpperCase()}`.trim();
    const mE = body.match(/^E\s+([GMXYZFST]\S*.*)$/i);
    if (mE) return `${prefix}(E) ${cleanTail(mE[1]).toUpperCase()}`.trim();
    return `${prefix}${body}`.replace(/[$#]+\s*$/, '').trim().toUpperCase();
  };
  return lines.map(normOne).filter(Boolean).join('\n');
}

export function formatModalCodes(modals, units, wcs, tool) {
  const out = [];
  const seen = new Set();
  for (const m of modals || []) {
    const tok = String(m || '').trim().toUpperCase();
    if (tok && !seen.has(tok)) { seen.add(tok); out.push(tok); }
  }
  if (wcs && !seen.has(wcs)) { out.unshift(wcs); seen.add(wcs); }
  const uCode = units === 'mm' ? 'G21' : 'G20';
  if (!seen.has(uCode)) out.push(uCode);
  if (tool > 0) out.push(`T${tool}`);
  return out;
}

export function formatMdiReadyBadge(data) {
  if (!data) return { text: '—', cls: 'pill', title: '' };
  if (data.can_run) return { text: 'READY', cls: 'pill ok', title: '' };
  const r = String(data.block_reason || 'BLOCKED');
  let text = 'BLOCKED';
  if (/e-stop/i.test(r)) text = 'E-STOP';
  else if (/power is off/i.test(r)) text = 'POWER OFF';
  else if (/not homed/i.test(r)) text = 'NOT HOMED';
  else if (/simulate|dry run|tm3/i.test(r)) text = 'SIMULATE';
  else if (/while machine is|reset|running|busy|paused/i.test(r)) text = 'NOT IDLE';
  return { text, cls: 'pill amber', title: r };
}

export function createMdi(ctx) {
  let data = null;
  let busy = false;
  let histIdx = -1;
  let pvTid = 0;
  let pvGen = 0;
  let armedClear = null;
  const inp = $('mdi-input');

  function ensureMdiDom() {
    if (typeof document === 'undefined') return;
    if (!$('mdi-style')) {
      const st = document.createElement('style');
      st.id = 'mdi-style';
      st.textContent = `
        :where(#mdi-ngc) {
          margin: 0; padding: 6px 10px; border-radius: 6px;
          background: #0a0f14; border: 1px solid #254666; color: #cbd5e1;
          font: 12px/1.35 var(--mono, monospace); max-height: 92px; overflow-y: auto;
          white-space: pre-wrap; word-break: break-word;
        }
        :where(#mdi-ngc.warn) { border-color: #b45309; color: #fde68a; }
      `;
      document.head.appendChild(st);
    }
    const pvEl = $('mdi-preview');
    if (pvEl && !$('mdi-ngc')) {
      const pre = document.createElement('pre');
      pre.id = 'mdi-ngc';
      pre.className = 'mdi-ngc';
      pre.hidden = true;
      pvEl.after(pre);
    }
    const actions = document.querySelector('.mdi-actions');
    const runBtn = $('mdi-run');
    if (actions && !$('mdi-preview-btn')) {
      const b = document.createElement('button');
      b.id = 'mdi-preview-btn';
      b.type = 'button';
      b.textContent = 'PREVIEW';
      if (runBtn && runBtn.parentElement === actions) actions.insertBefore(b, runBtn);
      else actions.appendChild(b);
    }
    const quick = $('mdi-quick');
    if (quick) {
      const extras = [
        { cmd: '(3) X1 Y1 Z-.1 W.1 R0 F12', label: '(3) FRAME' },
        { cmd: '(X5) X0 Y0 L1.5 H.5 Z-.1 F10', label: '(X5) SLOT' },
      ];
      for (const ex of extras) {
        if (!quick.querySelector(`button[data-cmd="${CSS.escape(ex.cmd)}"]`)) {
          const bt = document.createElement('button');
          bt.type = 'button';
          bt.dataset.cmd = ex.cmd;
          bt.textContent = ex.label;
          quick.appendChild(bt);
        }
      }
    }
  }
  ensureMdiDom();

  function emitPreview(pv) {
    const hasSegs = !!(pv && pv.ok && pv.result && pv.result.segments && pv.result.segments.length);
    if (typeof ctx.onPreview === 'function') ctx.onPreview(hasSegs ? pv : null);
    else if (typeof ctx.showPreview === 'function') ctx.showPreview(hasSegs ? pv.result : null, 'MDI', null);
    else if (typeof window !== 'undefined' && window.dpApp && typeof window.dpApp.showPreview === 'function') {
      window.dpApp.showPreview(hasSegs ? pv.result : null, 'MDI', null);
    }
  }

  function primeReadyFromState() {
    const st = ctx.getState && ctx.getState();
    const ready = $('mdi-ready');
    if (!st || !ready) return;
    let fake = null;
    if (st.estop) fake = { can_run: false, block_reason: 'E-STOP is active — release E-STOP and click POWER' };
    else if (!st.machine_on) fake = { can_run: false, block_reason: 'Machine power is OFF — click POWER first' };
    else if (!st.all_homed) fake = { can_run: false, block_reason: 'Axes not homed — click HOME first' };
    else if (st.interp && st.interp !== 'IDLE') fake = { can_run: false, block_reason: `Machine is ${st.interp}` };
    else fake = { can_run: true, block_reason: '' };
    const b = formatMdiReadyBadge(fake);
    ready.textContent = b.text;
    ready.className = b.cls;
    ready.title = b.title;
  }

  async function load() {
    if (!data) primeReadyFromState();
    const r = await fetch('/api/mdi');
    applySnapshot(await r.json());
  }

  function applySnapshot(snapshot) {
    data = snapshot;
    renderTop();
    renderLog();
  }

  function renderTop() {
    if (!data) return;
    const modBox = $('mdi-modals');
    const chips = formatModalCodes(data.modals, data.units, data.wcs, data.tool);
    modBox.innerHTML = chips.map((c) => `<span class="chip">${esc(c)}</span>`).join('');
    const ready = $('mdi-ready');
    const badge = formatMdiReadyBadge(data);
    ready.textContent = badge.text;
    ready.className = badge.cls;
    ready.title = badge.title;
    $('mdi-run').disabled = busy;
    if ($('mdi-preview-btn')) $('mdi-preview-btn').disabled = busy;
    $('mdi-clear-log').disabled = busy || !(data.history && data.history.length);
  }

  function renderLog() {
    const ol = $('mdi-log');
    ol.textContent = '';
    const hist = data ? data.history || [] : [];
    if (!hist.length) {
      ol.innerHTML = '<li class="empty dim">No MDI commands executed in this session yet.</li>';
      return;
    }
    for (let i = hist.length - 1; i >= 0; i -= 1) {
      const h = hist[i];
      const li = document.createElement('li');
      if (!h.ok) li.classList.add('err');
      li.innerHTML = `<span class="ts">${esc(h.ts || '')}</span>`
        + `<span class="kind ${h.kind === 'dp' ? 'dp' : 'ngc'}">${h.kind === 'dp' ? 'CONVOMILL' : 'G-CODE'}</span>`
        + `<span class="cmd" title="${esc(h.normalized || h.cmd || '')}">${esc(h.normalized || h.cmd || '')}</span>`
        + `<span class="res" title="${esc(h.message || '')}">${esc(h.message || '')}</span>`;
      li.onclick = () => {
        inp.value = h.cmd || h.normalized || '';
        histIdx = -1;
        inp.focus();
        schedulePreview(true);
      };
      ol.appendChild(li);
    }
  }

  function setPreviewText(text, warn = false) {
    const el = $('mdi-preview');
    el.textContent = text;
    el.className = 'mdi-preview ' + (warn ? 'warn' : (text.startsWith('Type a G-code') ? 'dim' : 'ok'));
  }

  function setNgcText(lines, warnings = []) {
    const el = $('mdi-ngc');
    if (!el) return;
    const ngc = Array.isArray(lines) ? lines.filter(Boolean) : [];
    const warns = Array.isArray(warnings) ? warnings.filter(Boolean) : [];
    if (!ngc.length && !warns.length) {
      el.hidden = true;
      el.textContent = '';
      el.className = 'mdi-ngc';
      return;
    }
    const parts = [];
    if (ngc.length) parts.push(ngc.join('\n'));
    if (warns.length) parts.push('! ' + warns.join(' | '));
    el.textContent = parts.join('\n');
    el.className = 'mdi-ngc' + (warns.length ? ' warn' : '');
    el.hidden = false;
  }

  async function runPreview(explicit = false) {
    clearTimeout(pvTid);
    const val = inp.value.trim();
    if (!val) {
      pvGen += 1;
      setPreviewText('Type a G-code line or ConvoMill block; Enter or RUN MDI executes when powered, homed and idle.');
      setNgcText([]);
      emitPreview(null);
      if (explicit) {
        ctx.toast('Enter a G-code or ConvoMill command first');
        inp.focus();
      }
      return;
    }
    const myGen = ++pvGen;
    try {
      const r = await fetch('/api/mdi', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'preview', cmd: val }),
      });
      const pv = await r.json();
      if (myGen !== pvGen || inp.value.trim() !== val) return;
      const ngc = pv.translated_ngc || pv.gcode_lines || [];
      const warns = pv.geometry_issues || pv.warnings || [];
      if (!pv.ok) {
        setPreviewText(pv.message || 'Invalid MDI command', true);
        setNgcText([], warns);
        emitPreview(null);
        if (explicit) ctx.toast(pv.message || 'Invalid MDI command');
        return;
      }
      const head = pv.cycle_label ? `${pv.cycle_label} (${pv.normalized})` : (pv.normalized || val.toUpperCase());
      const kindLbl = (pv.block_kind || pv.kind) === 'dp' ? 'DP' : 'G-CODE';
      const warnSuffix = warns.length ? ` · ⚠ ${warns[0]}` : '';
      setPreviewText(`${kindLbl}: ${head}  ->  ${ngc.join(' ; ') || '(no motion)'}${warnSuffix}`, warns.length > 0);
      setNgcText(ngc, warns);
      emitPreview(pv);
    } catch (_e) {
      if (explicit) ctx.toast('No connection to the machine service');
    }
  }

  function schedulePreview(immediate = false) {
    clearTimeout(pvTid);
    const val = inp.value.trim();
    if (!val) {
      pvGen += 1;
      setPreviewText('Type a G-code line or ConvoMill block; Enter or RUN MDI executes when powered, homed and idle.');
      setNgcText([]);
      emitPreview(null);
      return;
    }
    if (immediate) runPreview(false);
    else pvTid = setTimeout(() => runPreview(false), 120);
  }

  async function runMdi() {
    if (busy) return;
    const raw = inp.value.trim();
    if (!raw) {
      ctx.toast('Enter a G-code or ConvoMill command first');
      inp.focus();
      return;
    }
    busy = true;
    renderTop();
    try {
      const r = await fetch('/api/mdi', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'run', cmd: raw }),
      });
      const res = await r.json();
      if (!res.ok) ctx.toast(res.message || 'Cannot run MDI');
      else ctx.info(res.message || `Ran ${normalizeMdiText(raw)}`);
      if (res.mdi) applySnapshot(res.mdi);
      if (res.ok) {
        inp.value = '';
        histIdx = -1;
        schedulePreview();
      }
    } catch (_e) {
      ctx.toast('No connection to the machine service');
    } finally {
      busy = false;
      renderTop();
    }
  }

  inp.oninput = () => { histIdx = -1; schedulePreview(); };
  inp.onkeydown = (ev) => {
    const hist = data ? data.history || [] : [];
    if (ev.key === 'Enter') { ev.preventDefault(); runMdi(); }
    else if (ev.key === 'Escape') { ev.preventDefault(); inp.value = ''; histIdx = -1; schedulePreview(); }
    else if (ev.key === 'ArrowUp' && hist.length) {
      ev.preventDefault();
      histIdx = histIdx < 0 ? hist.length - 1 : Math.max(0, histIdx - 1);
      inp.value = hist[histIdx].cmd || hist[histIdx].normalized || '';
      schedulePreview(true);
    } else if (ev.key === 'ArrowDown' && histIdx >= 0) {
      ev.preventDefault();
      if (histIdx + 1 >= hist.length) { histIdx = -1; inp.value = ''; }
      else { histIdx += 1; inp.value = hist[histIdx].cmd || hist[histIdx].normalized || ''; }
      schedulePreview(true);
    }
  };

  $('mdi-run').onclick = runMdi;
  if ($('mdi-preview-btn')) $('mdi-preview-btn').onclick = () => runPreview(true);
  $('mdi-clear').onclick = () => { inp.value = ''; histIdx = -1; schedulePreview(); inp.focus(); };
  for (const b of document.querySelectorAll('#mdi-quick button[data-cmd]')) {
    b.onclick = () => {
      inp.value = b.dataset.cmd;
      histIdx = -1;
      schedulePreview(true);
      inp.focus();
    };
  }
  $('mdi-clear-log').onclick = async () => {
    const b = $('mdi-clear-log');
    if (armedClear) {
      clearTimeout(armedClear.t);
      b.textContent = armedClear.label;
      b.classList.remove('armed');
      armedClear = null;
      const r = await fetch('/api/mdi', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'clear' }),
      });
      const res = await r.json();
      if (res.ok) ctx.info(res.message);
      if (res.mdi) applySnapshot(res.mdi);
      return;
    }
    const lbl = b.textContent;
    armedClear = { label: lbl, t: setTimeout(() => { armedClear = null; b.textContent = lbl; b.classList.remove('armed'); }, 3000) };
    b.textContent = 'CONFIRM CLEAR?';
    b.classList.add('armed');
  };

  // Typing with nothing focused feeds CMD input on the MDI page.
  document.addEventListener('keydown', (ev) => {
    if (!ctx.active() || ev.ctrlKey || ev.altKey || ev.metaKey) return;
    if (document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) return;
    if (ev.key.length === 1 && /[0-9A-Za-z(.+\/-]/.test(ev.key)) {
      ev.preventDefault();
      inp.focus();
      inp.value += ev.key;
      histIdx = -1;
      schedulePreview();
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      inp.focus();
    }
  });

  return {
    load,
    preview: () => runPreview(true),
    clearPreview: () => emitPreview(null),
    onState(st) {
      if (!ctx.active() || !data) return;
      const wantBlock = st.estop ? 'E-STOP active' : (!st.machine_on ? 'Power OFF' : (!st.all_homed ? 'Not homed' : (st.interp !== 'IDLE' ? 'Machine busy' : '')));
      const changed = data.wcs !== st.wcs || data.units !== st.units || data.tool !== st.tool || data.can_run !== !wantBlock;
      if (changed) load();
    },
  };
}
