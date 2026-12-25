// setup.js - SET UP page: test modes (TM0-TM5), units, program inhibit, switches, and work offsets.
//
// Follows the editor draft model for WCS origins / touch-offs (NOT APPLIED marker, leave guard,
// Enter applies, Esc drops). Zeroing buttons require two taps for safety.

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function parseSetupCode(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (!s) return { error: 'Enter a setup code (TM0–TM5, PI0/PI1, SM0/SM1, E1–E9)' };
  if (/^TM[0-5]$/.test(s)) return { action: 'test_mode', value: s };
  if (/^PI[01]$/.test(s)) return { action: 'prog_inhibit', value: s };
  if (/^SM[01]$/.test(s)) return { action: 'units', value: s === 'SM0' ? 'inch' : 'mm' };
  if (/^E?[1-9]$/.test(s)) return { action: 'select_wcs', value: Number(s.slice(-1)) };
  return { error: `Unknown setup code "${s}" (use TM0–TM5, PI0/PI1, SM0/SM1, E1–E9)` };
}

export function validateOffsetDraft(draft) {
  const out = {};
  const fieldErrors = {};
  const errors = [];
  let hasAny = false;
  for (const ax of ['x', 'y', 'z']) {
    const raw = String(draft[ax] ?? '').trim();
    if (raw === '') continue;
    const v = Number(raw);
    if (!Number.isFinite(v)) {
      fieldErrors[ax] = true;
      errors.push(`${ax.toUpperCase()} must be a number`);
    } else {
      out[ax] = v;
      hasAny = true;
    }
  }
  if (!hasAny && !errors.length) errors.push('Enter at least one X, Y, or Z coordinate');
  return { ok: errors.length === 0, errors, fieldErrors, values: out };
}

function fmtCoord(v) {
  const n = Number(v || 0);
  const s = Math.abs(n).toFixed(4);
  return n < 0 ? '-' + s : ' ' + s;
}

export function shouldResetSetupDraft(wasInitialized, currentDraft, prevBaseDraft) {
  if (!wasInitialized || !prevBaseDraft) return true;
  return !['x', 'y', 'z'].some((k) => String(currentDraft?.[k] ?? '') !== String(prevBaseDraft?.[k] ?? ''));
}

export function createSetup(ctx) {
  let data = null;
  let initialized = false;
  let selWcs = 1;
  let offMode = 'origin'; // 'origin' (G10 L2) | 'touch_off' (G10 L20)
  let draft = { x: '', y: '', z: '' };
  let busy = false;
  let leaveArmed = -Infinity;
  const zeroArmed = {};

  const fCode = $('su-code');
  const fX = $('su-ox');
  const fY = $('su-oy');
  const fZ = $('su-oz');
  const fields = [['x', fX], ['y', fY], ['z', fZ]];

  const wcsRow = (idx) => (data ? (data.wcs_table || []).find((w) => Number(w.index) === Number(idx)) : null);

  function fmtNum(v) {
    const n = Number(v || 0);
    return Number.isFinite(n) ? String(Number(n.toFixed(4))) : '0';
  }

  function baseDraft() {
    if (offMode === 'touch_off') return { x: '', y: '', z: '' };
    const r = wcsRow(selWcs);
    return r ? { x: fmtNum(r.x), y: fmtNum(r.y), z: fmtNum(r.z) } : { x: '0', y: '0', z: '0' };
  }

  function isDirty() {
    if (!data) return false;
    const base = baseDraft();
    return ['x', 'y', 'z'].some((k) => String(draft[k] ?? '') !== String(base[k] ?? ''));
  }

  function mayLeave() {
    if (!isDirty()) return true;
    if (performance.now() - leaveArmed < 4000) return true;
    leaveArmed = performance.now();
    const r = wcsRow(selWcs);
    ctx.toast(`${r ? r.name : 'Offset'} has changes that are not applied: tap again to discard, or APPLY OFFSET`);
    return false;
  }

  async function load(keepSel = true) {
    const r = await fetch('/api/setup');
    applySnapshot(await r.json(), keepSel);
  }

  function applySnapshot(snapshot, keepSel = true) {
    const prevBase = initialized ? baseDraft() : null;
    const shouldReset = shouldResetSetupDraft(initialized, draft, prevBase);
    data = snapshot;
    initialized = true;
    if (!keepSel || !wcsRow(selWcs)) selWcs = Number(data.wcs_active || 1);
    if (shouldReset) resetDraft();
    renderControls();
    renderWcsList();
    renderForm();
  }

  function resetDraft() {
    draft = baseDraft();
    leaveArmed = -Infinity;
  }

  function renderControls() {
    if (!data) return;
    $('su-active-wcs').textContent = `${data.wcs_name} (E${data.wcs_active})`;
    $('su-inhibit-pill').hidden = data.prog_inhibit !== 'PI1';

    const tmGrid = $('su-tm-grid');
    tmGrid.textContent = '';
    for (const tm of data.test_modes || []) {
      const b = document.createElement('button');
      b.className = 'su-tm' + (data.test_mode === tm.code ? ' on' : '') + (tm.available === false ? ' na' : '');
      b.title = tm.desc;
      if (tm.available === false) b.disabled = true;
      b.innerHTML = `<b>${esc(tm.code)}</b><span>${esc(tm.label)}</span>`;
      b.onclick = () => postSetup({ action: 'test_mode', mode: tm.code });
      tmGrid.appendChild(b);
    }

    for (const b of document.querySelectorAll('#su-units button')) {
      b.classList.toggle('on', b.dataset.u === data.units);
    }
    for (const b of document.querySelectorAll('#su-pi button')) {
      b.classList.toggle('on', b.dataset.pi === data.prog_inhibit);
    }
    const opt = $('su-opt-stop');
    opt.textContent = `M01 OPT STOP: ${data.optional_stop ? 'ON' : 'OFF'}`;
    opt.classList.toggle('on', !!data.optional_stop);
    const blk = $('su-blk-del');
    blk.textContent = `/ BLK DELETE: ${data.block_delete ? 'ON' : 'OFF'}`;
    blk.classList.toggle('on', !!data.block_delete);
  }

  function renderWcsList() {
    const ol = $('su-wcs-list');
    ol.textContent = '';
    for (const r of (data ? data.wcs_table || [] : [])) {
      const li = document.createElement('li');
      li.dataset.wcs = String(r.index);
      if (r.index === selWcs) li.classList.add('sel');
      if (r.active) li.classList.add('active');
      if (r.index === selWcs && isDirty()) li.classList.add('dirty');
      li.innerHTML = `<span class="ename">${esc(r.e_code)}</span>`
        + `<span class="gname">${esc(r.name)}${r.active ? ' <span class="kind loaded">ACTIVE</span>' : ''}</span>`
        + `<span class="coord">${esc(fmtCoord(r.x))}</span>`
        + `<span class="coord">${esc(fmtCoord(r.y))}</span>`
        + `<span class="coord">${esc(fmtCoord(r.z))}</span>`;
      li.onclick = () => {
        if (r.index !== selWcs && !mayLeave()) return;
        selWcs = r.index;
        resetDraft();
        renderWcsList();
        renderForm();
      };
      li.ondblclick = () => postSetup({ action: 'select_wcs', index: r.index });
      ol.appendChild(li);
    }
  }

  function renderForm() {
    const r = wcsRow(selWcs);
    $('su-off-title').textContent = r ? `${r.name} (${r.e_code})` : 'WCS';
    for (const b of document.querySelectorAll('#su-off-mode button')) {
      b.classList.toggle('on', b.dataset.om === offMode);
    }
    const lblText = offMode === 'touch_off' ? 'work coord now' : 'origin offset';
    $('su-dx-lbl').textContent = lblText;
    $('su-dy-lbl').textContent = lblText;
    $('su-dz-lbl').textContent = lblText;
    for (const [ax, inp] of fields) {
      inp.value = draft[ax] ?? '';
      inp.placeholder = offMode === 'touch_off' ? 'keep' : '';
    }
    updateDirty();
  }

  function setMsg(text, warn) {
    const el = $('su-msg');
    el.textContent = text;
    el.className = 'ed-msg' + (warn ? ' warn' : '');
  }

  function updateDirty() {
    const d = isDirty();
    const base = baseDraft();
    const val = d ? validateOffsetDraft(draft) : { ok: true, errors: [], fieldErrors: {} };
    for (const [ax, inp] of fields) {
      const row = inp.closest('.fld');
      row.classList.toggle('chg', String(draft[ax] ?? '') !== String(base[ax] ?? ''));
      row.classList.toggle('bad', !!val.fieldErrors[ax]);
    }
    $('su-dirty').hidden = !d;
    $('su-apply').disabled = !d || busy;
    $('su-revert').disabled = !d || busy;
    $('su-wcs-act').disabled = busy || (data && Number(data.wcs_active) === Number(selWcs));

    if (!d) setMsg(offMode === 'touch_off' ? 'Type X/Y/Z work position at the current tool location, then APPLY' : '', false);
    else if (!val.ok) setMsg(val.errors.join(' · '), true);
    else setMsg('Enter or APPLY OFFSET to write · Esc or REVERT to drop', false);
    const activeLi = $('su-wcs-list').querySelector(`li[data-wcs="${selWcs}"]`);
    if (activeLi) activeLi.classList.toggle('dirty', d);
  }

  async function postSetup(body) {
    busy = true;
    updateDirty();
    try {
      const r = await fetch('/api/setup', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      const res = await r.json();
      if (!res.ok) ctx.toast(res.message || 'Not possible now');
      else if (res.message) ctx.info(res.message);
      if (res.setup) {
        data = res.setup;
        if (body.action === 'set_offset' && res.ok) resetDraft();
        else if (!isDirty()) resetDraft();
        renderControls();
        renderWcsList();
        renderForm();
      }
      return res;
    } catch (_e) {
      ctx.toast('No connection to the machine service');
      return { ok: false };
    } finally {
      busy = false;
      updateDirty();
    }
  }

  async function applyOffset() {
    if (!isDirty() || busy) return;
    const chk = validateOffsetDraft(draft);
    if (!chk.ok) {
      ctx.toast(chk.errors[0]);
      setMsg(chk.errors.join(' · '), true);
      return;
    }
    const payload = { action: 'set_offset', index: selWcs, mode: offMode };
    for (const ax of ['x', 'y', 'z']) if (chk.values[ax] != null) payload[ax] = chk.values[ax];
    await postSetup(payload);
  }

  for (const [ax, inp] of fields) {
    inp.oninput = () => { draft[ax] = inp.value; updateDirty(); };
    inp.onkeydown = (ev) => {
      if (ev.key === 'Enter') { ev.preventDefault(); applyOffset(); }
      else if (ev.key === 'Escape') { ev.preventDefault(); resetDraft(); renderWcsList(); renderForm(); inp.blur(); }
    };
  }

  for (const b of document.querySelectorAll('#su-off-mode button')) {
    b.onclick = () => {
      if (b.dataset.om === offMode) return;
      if (!mayLeave()) return;
      offMode = b.dataset.om;
      resetDraft();
      renderWcsList();
      renderForm();
    };
  }
  $('su-apply').onclick = applyOffset;
  $('su-revert').onclick = () => { resetDraft(); renderWcsList(); renderForm(); };
  $('su-wcs-act').onclick = () => postSetup({ action: 'select_wcs', index: selWcs });
  for (const b of document.querySelectorAll('#su-units button')) b.onclick = () => postSetup({ action: 'units', units: b.dataset.u });
  for (const b of document.querySelectorAll('#su-pi button')) b.onclick = () => postSetup({ action: 'prog_inhibit', inhibit: b.dataset.pi });
  $('su-opt-stop').onclick = () => postSetup({ action: 'optional_stop', on: !(data && data.optional_stop) });
  $('su-blk-del').onclick = () => postSetup({ action: 'block_delete', on: !(data && data.block_delete) });

  for (const b of document.querySelectorAll('[data-zero]')) {
    const ax = b.dataset.zero;
    b.onclick = () => {
      if (zeroArmed[ax]) {
        clearTimeout(zeroArmed[ax].t);
        b.textContent = zeroArmed[ax].label;
        b.classList.remove('armed');
        delete zeroArmed[ax];
        postSetup({ action: 'zero_axis', axis: ax, index: selWcs });
        return;
      }
      const lbl = b.textContent;
      zeroArmed[ax] = { label: lbl, t: setTimeout(() => { b.textContent = lbl; b.classList.remove('armed'); delete zeroArmed[ax]; }, 3000) };
      b.textContent = `ZERO ${ax}?`;
      b.classList.add('armed');
    };
  }

  fCode.onkeydown = async (ev) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      const raw = fCode.value.trim();
      const parsed = parseSetupCode(raw);
      if (parsed.error) { ctx.toast(parsed.error); return; }
      const res = await postSetup({ action: 'code', code: raw });
      if (res.ok) fCode.value = '';
    } else if (ev.key === 'Escape') {
      ev.preventDefault();
      fCode.value = '';
      fCode.blur();
    }
  };

  document.addEventListener('keydown', (ev) => {
    if (!ctx.active() || !data || ev.ctrlKey || ev.altKey || ev.metaKey) return;
    if (document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) return;
    if (ev.key.length === 1 && /[0-9A-Za-z]/.test(ev.key)) {
      ev.preventDefault();
      fCode.focus();
      fCode.value += ev.key.toUpperCase();
    }
  });

  return {
    load,
    onState(st) {
      if (!ctx.active() || !data) return;
      const changed = data.test_mode !== st.test_mode || data.prog_inhibit !== st.prog_inhibit
        || data.units !== st.units || data.wcs_name !== st.wcs
        || data.optional_stop !== st.optional_stop || data.block_delete !== st.block_delete;
      if (changed && !busy) load(true);
    },
    hasDraft: () => isDirty(),
    mayLeave,
  };
}
