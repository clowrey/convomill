// tools.js - TOOLS page: view and edit the LinuxCNC tool table, and load a tool into the spindle.
//
// Matches the PROGRAM page's draft model: picking a row (or keying its T number) loads it into
// the form; editing marks fields changed + NOT APPLIED; APPLY writes atomically through the
// service and reloads LinuxCNC when idle; REVERT drops the draft; DELETE takes two taps.

import { parseToolCommentProfile, fluteCount, nonNegNum, PROFILE_TAG_RE, FLUTES_RE } from '../../planner/tools/tool_comment.js';

export { parseToolCommentProfile, fluteCount };

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export const TOOL_SHAPES = ['flat', 'ball', 'bull', 'chamfer', 'drill', 'tslot'];

const SHAPE_BADGE = {
  ball: 'BALL',
  bull: 'BULL',
  chamfer: 'CHAMFER',
  drill: 'DRILL',
  tslot: 'T-SLOT',
};

const LEADING_TAG_STRIP_RE = /^(?:\[\s*(?:FLAT|BALL|BULL|CHAMFER|DRILL|T-?SLOT)(?:\s+[^\]]*)?\s*\]\s*)+/i;

export function withFlutes(comment, count) {
  const text = String(comment || '').replace(FLUTES_RE, '').trim();
  const shape = text.match(PROFILE_TAG_RE);
  const head = shape ? text.slice(0, text.indexOf(']') + 1) : '';
  const tag = Number.isInteger(count) && count > 0 && count <= 12 ? '[FLUTES ' + count + ']' : '';
  return [head, tag, shape ? shape[3] : text].filter(Boolean).join(' ');
}

function fmtTagNum(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return '';
  return String(Number(n.toFixed(4)));
}


export function formatToolCommentWithShape(comment, spec = {}) {
  const s = typeof spec === 'string' ? { shape: spec } : (spec || {});
  const raw = String(comment ?? '').replace(/[\r\n]+/g, ' ').trim();
  const rest = raw.replace(LEADING_TAG_STRIP_RE, '').trim();
  const rawShape = String(s.shape || 'flat').toLowerCase();
  const shape = TOOL_SHAPES.includes(rawShape) ? rawShape : 'flat';

  let tag = '';
  if (shape === 'flat') {
    if (s.explicit) tag = '[FLAT]';
  } else if (shape === 'ball') {
    tag = '[BALL]';
  } else if (shape === 'bull') {
    const cr = fmtTagNum(s.corner_radius);
    tag = cr ? `[BULL R${cr}]` : '[BULL]';
  } else if (shape === 'chamfer') {
    const parts = ['CHAMFER'];
    const ang = Number(s.tip_angle);
    if (Number.isFinite(ang) && ang >= 10 && ang <= 175) parts.push(fmtTagNum(ang));
    const td = fmtTagNum(s.tip_dia);
    if (td) parts.push('T' + td);
    tag = `[${parts.join(' ')}]`;
  } else if (shape === 'drill') {
    const parts = ['DRILL'];
    const ang = Number(s.tip_angle);
    if (Number.isFinite(ang) && ang >= 10 && ang <= 175) parts.push(fmtTagNum(ang));
    tag = `[${parts.join(' ')}]`;
  } else if (shape === 'tslot') {
    const parts = ['TSLOT'];
    const hh = fmtTagNum(s.head_height);
    const nd = fmtTagNum(s.neck_dia);
    if (hh) parts.push('H' + hh);
    if (nd) parts.push('N' + nd);
    tag = `[${parts.join(' ')}]`;
  }

  if (tag && rest) return `${tag} ${rest}`;
  return tag || rest;
}

export function formatToolVal(v, signed = false) {
  const n = Number(v || 0);
  if (!Number.isFinite(n)) return '0.0000';
  const s = Math.abs(n).toFixed(4);
  if (n < 0) return '-' + s;
  return signed ? '+' + s : s;
}

export function nextFreeToolNumber(tools) {
  const used = new Set((tools || []).map((t) => Number(t.tool)).filter((n) => Number.isInteger(n) && n >= 1));
  if (!used.size) return 1;
  let max = 0;
  for (const n of used) if (n > max) max = n;
  if (max < 999) return max + 1;
  for (let i = 1; i <= 999; i += 1) if (!used.has(i)) return i;
  return null;
}

export function buildToolRows(tools, programTools = [], inSpindle = 0) {
  const prog = new Set((programTools || []).map((t) => Number(t)));
  const byT = new Map();
  for (const t of tools || []) {
    const num = Number(t.tool);
    const dia = Number(t.diameter || 0);
    const comment = String(t.comment || '');
    byT.set(num, {
      tool: num,
      pocket: Number(t.pocket),
      diameter: dia,
      z_offset: Number(t.z_offset || 0),
      comment,
      profile: t.profile || parseToolCommentProfile(comment, dia),
      inSpindle: num === Number(inSpindle),
      inProgram: prog.has(num),
      missing: false,
      zeroDia: prog.has(num) && dia <= 0,
    });
  }
  for (const pt of prog) {
    if (pt > 0 && !byT.has(pt)) {
      byT.set(pt, {
        tool: pt,
        pocket: pt,
        diameter: 0,
        z_offset: 0,
        comment: '',
        profile: parseToolCommentProfile('', 0),
        inSpindle: pt === Number(inSpindle),
        inProgram: true,
        missing: true,
        zeroDia: true,
      });
    }
  }
  return [...byT.values()].sort((a, b) => a.tool - b.tool);
}

export function validateToolDraft(draft, tools, mode = 'edit', origTool = null) {
  const errors = [];
  const fieldErrors = {};
  const rawT = String(draft.tool ?? '').trim();
  let tNum = null;
  if (!rawT) {
    errors.push('Tool number (T) is required');
    fieldErrors.tool = true;
  } else if (!/^[+-]?\d+$/.test(rawT) || Number(rawT) < 1 || Number(rawT) > 999) {
    errors.push('T must be a whole number 1–999');
    fieldErrors.tool = true;
  } else {
    tNum = Number(rawT);
    const dup = (tools || []).some((x) => Number(x.tool) === tNum && (mode === 'add' || tNum !== Number(origTool)));
    if (dup) {
      errors.push(`T${tNum} already exists`);
      fieldErrors.tool = true;
    }
  }

  const rawP = String(draft.pocket ?? '').trim();
  let pocket = tNum ?? 0;
  if (rawP !== '') {
    if (!/^[+-]?\d+$/.test(rawP) || Number(rawP) < 0) {
      errors.push('P must be a whole number >= 0');
      fieldErrors.pocket = true;
    } else {
      pocket = Number(rawP);
    }
  }

  const rawD = String(draft.diameter ?? '').trim();
  let dia = 0;
  if (rawD !== '') {
    const dv = Number(rawD);
    if (!Number.isFinite(dv) || dv < 0) {
      errors.push('D must be a number >= 0');
      fieldErrors.diameter = true;
    } else {
      dia = dv;
    }
  }

  const rawZ = String(draft.z_offset ?? '').trim();
  let zOff = 0;
  if (rawZ !== '') {
    const zv = Number(rawZ);
    if (!Number.isFinite(zv)) {
      errors.push('Z must be a number');
      fieldErrors.z_offset = true;
    } else {
      zOff = zv;
    }
  }

  const comment = String(draft.comment ?? '').replace(/[\r\n]+/g, ' ').trim();
  return {
    ok: errors.length === 0,
    errors,
    fieldErrors,
    normalized: errors.length === 0 ? { tool: tNum, pocket, diameter: dia, z_offset: zOff, comment } : null,
  };
}

export function createTools(ctx) {
  let data = null;        // last GET /api/tools payload
  let rows = [];          // merged & sorted rows
  let sel = null;         // selected tool number (existing or missing placeholder)
  let draft = null;       // {mode: 'edit'|'add', origTool, tool, pocket, diameter, z_offset, comment}
  let busy = false;
  let armedDel = null;
  let leaveArmed = -Infinity;
  let jumpBuf = '';
  let jumpTid = 0;
  let lastToolsVer = -1;
  let lastSpindle = -1;
  let lastProgVer = -1;

  const fTool = $('tl-f-tool');
  const fDia = $('tl-f-dia');
  const fZ = $('tl-f-z');
  const fPocket = $('tl-f-pocket');
  const fComment = $('tl-f-comment');
  const fShape = $('tl-f-shape');
  const fFlutes = $('tl-f-flutes');
  if (fFlutes) {
    fFlutes.add(new Option('AUTO', '0'));
    for (let i = 1; i <= 12; i++) fFlutes.add(new Option(String(i), String(i)));
  }
  const shapeExtra = $('tl-shape-extra');
  const fCr = $('tl-f-cr');
  const fAngle = $('tl-f-angle');
  const fHeadH = $('tl-f-headh');
  const fNeckD = $('tl-f-neckd');
  const inputs = [
    ['tool', fTool],
    ['diameter', fDia],
    ['z_offset', fZ],
    ['pocket', fPocket],
    ['comment', fComment],
  ];

  const toolOf = (tnum) => (data ? (data.tools || []).find((t) => Number(t.tool) === Number(tnum)) : null);

  function fmtField(v) {
    const n = Number(v || 0);
    return Number.isFinite(n) ? String(Number(n.toFixed(6))) : '0';
  }

  function makeEditDraft(t) {
    return {
      mode: 'edit',
      origTool: Number(t.tool),
      tool: String(t.tool),
      diameter: fmtField(t.diameter),
      z_offset: fmtField(t.z_offset),
      pocket: String(t.pocket),
      comment: String(t.comment || ''),
    };
  }

  function baseValues() {
    if (!draft || draft.mode === 'add') return { tool: '', diameter: '', z_offset: '', pocket: '', comment: '' };
    const t = toolOf(draft.origTool);
    if (!t) return { tool: '', diameter: '', z_offset: '', pocket: '', comment: '' };
    return makeEditDraft(t);
  }

  function isDirty() {
    if (!draft) return false;
    if (draft.mode === 'add') return true;
    const base = baseValues();
    return ['tool', 'diameter', 'z_offset', 'pocket', 'comment'].some((k) => String(draft[k] ?? '') !== String(base[k] ?? ''));
  }

  function blankAdd() {
    return !!draft && draft.mode === 'add'
      && !String(draft.diameter || '').trim()
      && !String(draft.z_offset || '').trim()
      && !String(draft.comment || '').trim()
      && String(draft.tool || '') === String(draft.origTool || '');
  }

  function mayLeave() {
    if (!isDirty() || blankAdd()) return true;
    if (performance.now() - leaveArmed < 4000) return true;
    leaveArmed = performance.now();
    ctx.toast(draft.mode === 'add' ? 'The new tool is not applied: tap again to discard it, or APPLY'
      : `T${draft.origTool} has changes that are not applied: tap again to discard them, or APPLY`);
    return false;
  }

  async function load(keepSel = true) {
    const r = await fetch('/api/tools');
    applySnapshot(await r.json(), keepSel ? sel : null);
  }

  function applySnapshot(snapshot, wantSel) {
    data = snapshot;
    lastToolsVer = snapshot.version;
    lastSpindle = snapshot.in_spindle;
    const st = ctx.getState();
    lastProgVer = st ? st.prog_version : -1;
    rows = buildToolRows(data.tools, data.program_tools, data.in_spindle);
    if (wantSel == null || !rows.some((r) => r.tool === Number(wantSel))) {
      if (data.in_spindle && rows.some((r) => r.tool === Number(data.in_spindle))) wantSel = Number(data.in_spindle);
      else wantSel = rows.length ? rows[0].tool : null;
    }
    if (!draft || (draft.mode !== 'add' && !isDirty())) select(wantSel, true);
    else {
      sel = wantSel;
      updateFormStatus();
    }
    renderBar();
    renderList();
  }

  function renderBar() {
    if (!data) return;
    const u = data.units === 'mm' ? 'mm' : 'inch';
    const countEl = $('tl-count');
    countEl.textContent = `${data.tools.length} tool${data.tools.length === 1 ? '' : 's'} · ${u}`;
    countEl.className = 'pill';
    $('tl-d-lbl').textContent = `diameter (${data.units === 'mm' ? 'mm' : 'in'})`;
    $('tl-z-lbl').textContent = `length offset (${data.units === 'mm' ? 'mm' : 'in'})`;
    // the file name and its folder are what matters; the full path is in the tooltip
    $('tl-path').textContent = data.path ? '…/' + String(data.path).split('/').slice(-2).join('/') : '';
    $('tl-path').title = data.path || '';

    const warn = $('tl-warn');
    const parts = [];
    if (data.missing_tools && data.missing_tools.length) parts.push(`missing ${data.missing_tools.map((t) => 'T' + t).join(', ')}`);
    if (data.zero_dia_tools && data.zero_dia_tools.length) parts.push(`no Ø ${data.zero_dia_tools.map((t) => 'T' + t).join(', ')}`);
    if (parts.length) {
      warn.textContent = `Program needs: ${parts.join(' · ')}`;
      warn.title = warn.textContent;
      warn.hidden = false;
    } else {
      warn.hidden = true;
    }

    const note = $('tl-note');
    const st = ctx.getState();
    const pending = data.pending_reload || (st && st.pending_tool_reload);
    if (pending) {
      note.textContent = 'Tool table updated: LinuxCNC will re-read it as soon as the machine is idle.';
      note.hidden = false;
    } else {
      note.hidden = true;
    }
  }

  function buildCutterPreviewObj(diameter, comment, explicitProfile = null) {
    const dia = Number(diameter || 0);
    if (!Number.isFinite(dia) || dia <= 0) return null;
    const p = explicitProfile || parseToolCommentProfile(comment, dia);
    return {
      diameter: dia,
      shape: p.shape || 'flat',
      ...(p.flutes ? { flutes: p.flutes } : {}),
      tip_angle: Number(p.tip_angle || 0),
      tip_dia: Number(p.tip_dia || 0),
      corner_radius: Number(p.corner_radius || 0),
      head_height: Number(p.head_height || 0),
      neck_dia: Number(p.neck_dia || 0),
    };
  }

  function previewDraftCutter() {
    if (!ctx.previewCutter) return;
    if (!draft) {
      ctx.previewCutter(null);
      return;
    }
    ctx.previewCutter(buildCutterPreviewObj(draft.diameter, draft.comment));
  }

  function setSubFieldVisible(inp, show) {
    if (!inp) return;
    inp.disabled = !draft || !show || busy;
    const wrap = inp.closest('.fld') || inp.parentElement;
    if (wrap && wrap !== shapeExtra) wrap.hidden = !show;
    else inp.hidden = !show;
  }

  function syncShapeControlsFromDraft(updateValues = true) {
    if (fFlutes && updateValues) fFlutes.value = String(fluteCount(draft?.comment));
    if (!draft) {
      if (fShape) {
        fShape.value = 'flat';
        fShape.disabled = true;
      }
      for (const inp of [fCr, fAngle, fHeadH, fNeckD]) {
        if (inp) {
          inp.value = '';
          inp.disabled = true;
        }
        setSubFieldVisible(inp, false);
      }
      if (shapeExtra) shapeExtra.hidden = true;
      return;
    }
    const dia = Number(draft.diameter || 0) || 0;
    const prof = parseToolCommentProfile(draft.comment, dia);
    const shape = (!updateValues && fShape) ? fShape.value : prof.shape;
    if (fShape) {
      fShape.disabled = busy;
      if (updateValues) fShape.value = prof.shape;
    }
    const showCr = shape === 'bull';
    const showAng = shape === 'chamfer' || shape === 'drill';
    const showTslot = shape === 'tslot';
    if (shapeExtra) shapeExtra.hidden = !(showCr || showAng || showTslot);
    if (updateValues) {
      if (fCr) fCr.value = prof.corner_radius > 0 ? String(Number(prof.corner_radius.toFixed(6))) : '';
      if (fAngle) fAngle.value = (showAng && prof.tip_angle > 0) ? String(Number(prof.tip_angle.toFixed(4))) : '';
      if (fHeadH) fHeadH.value = prof.head_height > 0 ? String(Number(prof.head_height.toFixed(6))) : '';
      if (fNeckD) fNeckD.value = prof.neck_dia > 0 ? String(Number(prof.neck_dia.toFixed(6))) : '';
    }
    setSubFieldVisible(fCr, showCr);
    setSubFieldVisible(fAngle, showAng);
    setSubFieldVisible(fHeadH, showTslot);
    setSubFieldVisible(fNeckD, showTslot);
  }

  function renderList() {
    const ol = $('tl-list');
    ol.textContent = '';
    for (const r of rows) {
      const li = document.createElement('li');
      li.dataset.tool = String(r.tool);
      const isSel = r.tool === Number(sel) && !(draft && draft.mode === 'add');
      if (isSel) li.classList.add('sel');
      if (r.missing) li.classList.add('missing');
      if (r.inSpindle) li.classList.add('spindle');
      if (draft && draft.mode === 'edit' && Number(draft.origTool) === r.tool && isDirty()) li.classList.add('dirty');

      const badges = [];
      if (r.inSpindle) badges.push('<span class="kind loaded">SPINDLE</span>');
      if (r.inProgram) badges.push('<span class="kind dp">PROG</span>');
      if (r.missing) badges.push('<span class="kind warn">MISSING</span>');
      else if (r.zeroDia) badges.push('<span class="kind warn">NO Ø</span>');
      const shapeKey = r.missing ? '' : ((r.profile && r.profile.shape) || parseToolCommentProfile(r.comment, r.diameter).shape);
      const shapeTxt = r.missing ? '—' : (SHAPE_BADGE[shapeKey] || 'FLAT');

      // the [SHAPE ...] tag at the front of a comment is shown in the SHAPE column instead
      const tagM = PROFILE_TAG_RE.exec(String(r.comment || ''));
      const commentText = r.missing
        ? 'Used by program — tap to add'
        : esc(tagM ? tagM[3] : (r.comment || ''));
      li.innerHTML = `<span class="tno">T${r.tool}</span>`
        + `<span class="dia">${r.missing ? '—' : formatToolVal(r.diameter)}</span>`
        + `<span class="zoff">${r.missing ? '—' : formatToolVal(r.z_offset, true)}</span>`
        + `<span class="pkt">${r.missing ? '—' : r.pocket}</span>`
        + `<span class="shp${SHAPE_BADGE[shapeKey] ? '' : ' flat'}">${shapeTxt}</span>`
        + `<span class="stat">${badges.join('')}</span>`
        + `<span class="cmt" title="${r.missing ? 'Used by loaded program, missing from tool table' : esc(r.comment || '')}">${commentText}</span>`;
      li.onclick = () => pickRow(r);
      li.ondblclick = () => { if (pickRow(r)) fDia.focus(); };
      li.onmouseenter = () => {
        if (ctx.previewCutter && !r.missing) ctx.previewCutter(buildCutterPreviewObj(r.diameter, r.comment, r.profile));
      };
      ol.appendChild(li);
    }
    if (draft && draft.mode === 'add') {
      const li = document.createElement('li');
      li.className = 'sel dirty newrow';
      const lblT = String(draft.tool || '').trim();
      const dStr = String(draft.diameter || '').trim();
      const zStr = String(draft.z_offset || '').trim();
      const pStr = String(draft.pocket || '').trim();
      li.innerHTML = `<span class="tno">NEW${lblT ? ' T' + esc(lblT) : ''}</span>`
        + `<span class="dia">${dStr ? formatToolVal(Number(dStr) || 0) : '0.0000'}</span>`
        + `<span class="zoff">${zStr ? formatToolVal(Number(zStr) || 0, true) : '+0.0000'}</span>`
        + `<span class="pkt">${esc(pStr || lblT || '—')}</span>`
        + '<span class="shp flat"></span><span class="stat"><span class="kind warn">NEW</span></span>'
        + `<span class="cmt">${esc(draft.comment || 'applied on APPLY')}</span>`;
      ol.appendChild(li);
    }
    const active = ol.querySelector('li.sel');
    if (active) active.scrollIntoView({ block: 'nearest' });
  }

  function pickRow(r) {
    if (r.missing) return startAdd(r.tool);
    return trySelect(r.tool);
  }

  function trySelect(tnum) {
    const n = Number(tnum);
    if (isDirty() && !(draft && draft.mode === 'edit' && Number(draft.origTool) === n) && !mayLeave()) return false;
    leaveArmed = -Infinity;
    resetDelArm();
    if (draft && draft.mode === 'add') draft = null;
    select(n);
    renderList();
    return true;
  }

  function select(tnum, keepDraft = false) {
    sel = tnum != null ? Number(tnum) : null;
    const real = toolOf(sel);
    const row = rows.find((r) => r.tool === sel);
    if (!(keepDraft && isDirty())) {
      if (real) draft = makeEditDraft(real);
      else if (row && row.missing) {
        draft = { mode: 'add', origTool: row.tool, tool: String(row.tool), diameter: '', z_offset: '', pocket: String(row.tool), comment: '' };
      } else {
        draft = null;
      }
    }
    renderForm();
  }

  function startAdd(prefillTool = null) {
    if (isDirty() && !mayLeave()) return false;
    leaveArmed = -Infinity;
    resetDelArm();
    const num = prefillTool != null ? Number(prefillTool) : nextFreeToolNumber(data ? data.tools : []);
    if (num == null) {
      ctx.toast('All 999 tool numbers are in use');
      return false;
    }
    sel = prefillTool != null ? Number(prefillTool) : null;
    draft = { mode: 'add', origTool: prefillTool != null ? num : '', tool: String(num), diameter: '', z_offset: '', pocket: '', comment: '' };
    renderForm();
    renderList();
    (prefillTool != null ? fDia : fTool).focus();
    (prefillTool != null ? fDia : fTool).select();
    return true;
  }

  function renderForm() {
    if (!draft) {
      $('tl-form-title').textContent = 'No tool selected';
      $('tl-tags').innerHTML = '';
      for (const [, inp] of inputs) { inp.value = ''; inp.disabled = true; }
      fPocket.placeholder = '';
      syncShapeControlsFromDraft(true);
      updateFormStatus();
      return;
    }
    for (const [, inp] of inputs) inp.disabled = false;
    if (draft.mode === 'add') {
      const tTxt = String(draft.tool || '').trim();
      $('tl-form-title').textContent = tTxt ? `ADD T${tTxt}` : 'ADD TOOL';
    } else {
      $('tl-form-title').textContent = `T${draft.origTool}`;
    }

    const row = rows.find((r) => r.tool === Number(draft.mode === 'add' ? draft.tool : draft.origTool));
    const tags = [];
    if (row && row.inSpindle) tags.push('<span class="kind loaded">IN SPINDLE</span>');
    if (row && row.inProgram) tags.push('<span class="kind dp">USED IN PROGRAM</span>');
    if (row && row.missing) tags.push('<span class="kind warn">MISSING FROM TABLE</span>');
    else if (row && row.zeroDia) tags.push('<span class="kind warn">DIAMETER 0 (NO COMP / CUTTER)</span>');
    $('tl-tags').innerHTML = tags.join('');

    for (const [k, inp] of inputs) inp.value = draft[k] ?? '';
    syncShapeControlsFromDraft(true);
    updatePlaceholders();
    updateFormStatus();
  }

  function updatePlaceholders() {
    if (!draft) return;
    const tClean = String(draft.tool || '').trim();
    fPocket.placeholder = /^[+-]?\d+$/.test(tClean) && Number(tClean) > 0 ? `= T${tClean}` : '';
  }

  function setMsg(text, warn) {
    const el = $('tl-msg');
    el.textContent = text;
    el.className = 'ed-msg' + (warn ? ' warn' : '');
  }

  function updateFormStatus() {
    const d = isDirty();
    const val = draft && data ? validateToolDraft(draft, data.tools, draft.mode, draft.origTool) : { ok: false, errors: [], fieldErrors: {} };
    const base = baseValues();
    for (const [k, inp] of inputs) {
      const row = inp.closest('.fld');
      if (row) {
        row.classList.toggle('chg', !!draft && String(draft[k] ?? '') !== String(base[k] ?? ''));
        row.classList.toggle('bad', !!val.fieldErrors[k]);
        if (k === 'tool') row.classList.toggle('req', !!draft && !String(draft.tool || '').trim());
      }
    }
    if (fShape) {
      fShape.disabled = !draft || busy;
      const sRow = fShape.closest('.fld');
      if (sRow) {
        const curShape = draft ? parseToolCommentProfile(draft.comment).shape : 'flat';
        const baseShape = draft ? parseToolCommentProfile(base.comment).shape : 'flat';
        sRow.classList.toggle('chg', !!draft && curShape !== baseShape);
      }
    }
    for (const inp of [fCr, fAngle, fHeadH, fNeckD]) {
      if (inp) {
        const wrap = inp.closest('.fld') || inp.parentElement;
        const hidden = wrap && wrap !== shapeExtra ? wrap.hidden : inp.hidden;
        inp.disabled = !draft || busy || !!hidden;
      }
    }
    $('tl-dirty').hidden = !d;
    if (fFlutes) {
      fFlutes.disabled = !draft || busy;
      fFlutes.closest('.fld').classList.toggle('chg', !!draft && fluteCount(draft.comment) !== fluteCount(base.comment));
    }
    $('tl-apply').disabled = !draft || !d || busy;
    $('tl-revert').disabled = !draft || !d || busy;

    const real = draft && draft.mode === 'edit' ? toolOf(draft.origTool) : null;
    const loadBtn = $('tl-load');
    if (real) {
      loadBtn.textContent = data && Number(data.in_spindle) === real.tool ? `T${real.tool} IN SPINDLE (RELOAD)` : `LOAD T${real.tool}`;
      loadBtn.disabled = busy;
    } else {
      loadBtn.textContent = 'LOAD T—';
      loadBtn.disabled = true;
    }
    const delBtn = $('tl-del');
    delBtn.disabled = !real || d || busy;

    if (!draft) setMsg('', false);
    else if (!val.ok) setMsg(val.errors.join(' · '), true);
    else if (d) setMsg('Enter or APPLY to save · Esc or REVERT to drop', false);
    else setMsg('', false);

    if (draft && draft.mode === 'add') {
      const tTxt = String(draft.tool || '').trim();
      $('tl-form-title').textContent = tTxt ? `ADD T${tTxt}` : 'ADD TOOL';
    }
  }

  for (const [key, inp] of inputs) {
    inp.oninput = () => {
      if (!draft) return;
      draft[key] = inp.value;
      if (key === 'tool') updatePlaceholders();
      if (key === 'comment') syncShapeControlsFromDraft(true);
      updateFormStatus();
      renderList();
      if (key === 'comment' || key === 'diameter') previewDraftCutter();
    };
    inp.onkeydown = (ev) => {
      if (ev.key === 'Enter') { ev.preventDefault(); applyDraft(); }
      else if (ev.key === 'Escape') { ev.preventDefault(); revert(); inp.blur(); }
    };
  }

  function applyShapeInputsToComment() {
    if (!draft) return;
    const dia = Number(draft.diameter || 0) || 0;
    const curProf = parseToolCommentProfile(draft.comment, dia);
    const shape = fShape ? fShape.value : curProf.shape;
    const spec = { shape };
    if (shape === 'flat') {
      const bare = formatToolCommentWithShape(draft.comment, { shape: 'flat', explicit: false });
      if (parseToolCommentProfile(bare, dia).shape !== 'flat') spec.explicit = true;
    } else if (shape === 'bull') {
      spec.corner_radius = Number(fCr?.value || 0) || 0;
    } else if (shape === 'chamfer') {
      spec.tip_angle = Number(fAngle?.value || 0) || 0;
      spec.tip_dia = curProf.shape === 'chamfer' ? curProf.tip_dia : 0;
    } else if (shape === 'drill') {
      spec.tip_angle = Number(fAngle?.value || 0) || 0;
    } else if (shape === 'tslot') {
      spec.head_height = Number(fHeadH?.value || 0) || 0;
      spec.neck_dia = Number(fNeckD?.value || 0) || 0;
    }
    draft.comment = formatToolCommentWithShape(draft.comment, spec);
    if (fComment) fComment.value = draft.comment;
    updateFormStatus();
    renderList();
    previewDraftCutter();
  }

  if (fFlutes) fFlutes.onchange = () => {
    if (!draft) return;
    draft.comment = withFlutes(draft.comment, Number(fFlutes.value));
    fComment.value = draft.comment;
    fFlutes.value = String(fluteCount(draft.comment));
    updateFormStatus();
    renderList();
    previewDraftCutter();
  };
  if (fFlutes) fFlutes.onkeydown = ev => {
    if (ev.key === 'Enter') { ev.preventDefault(); applyDraft(); }
    else if (ev.key === 'Escape') { ev.preventDefault(); revert(); fFlutes.blur(); }
  };

  if (fShape) {
    fShape.onchange = () => {
      if (!draft) return;
      const dia = Number(draft.diameter || 0) || 0;
      const curProf = parseToolCommentProfile(draft.comment, dia);
      const shape = fShape.value;
      if (shape === 'bull') {
        if (fCr && curProf.shape !== 'bull') fCr.value = '';
      } else if (shape === 'chamfer') {
        if (fAngle) fAngle.value = curProf.shape === 'chamfer' && curProf.tip_angle > 0 ? String(curProf.tip_angle) : '90';
      } else if (shape === 'drill') {
        if (fAngle) fAngle.value = curProf.shape === 'drill' && curProf.tip_angle > 0 ? String(curProf.tip_angle) : '118';
      } else if (shape === 'tslot') {
        if (fHeadH && curProf.shape !== 'tslot') fHeadH.value = '';
        if (fNeckD && curProf.shape !== 'tslot') fNeckD.value = '';
      }
      syncShapeControlsFromDraft(false);
      applyShapeInputsToComment();
    };
    fShape.onkeydown = (ev) => {
      if (ev.key === 'Enter') { ev.preventDefault(); applyDraft(); }
      else if (ev.key === 'Escape') { ev.preventDefault(); revert(); fShape.blur(); }
    };
  }

  for (const inp of [fCr, fAngle, fHeadH, fNeckD]) {
    if (!inp) continue;
    inp.oninput = applyShapeInputsToComment;
    inp.onkeydown = (ev) => {
      if (ev.key === 'Enter') { ev.preventDefault(); applyDraft(); }
      else if (ev.key === 'Escape') { ev.preventDefault(); revert(); inp.blur(); }
    };
  }

  function revert() {
    leaveArmed = -Infinity;
    if (draft && draft.mode === 'add') draft = null;
    select(sel);
    renderList();
    if (ctx.previewCutter) ctx.previewCutter(null);
  }

  function resetDelArm() {
    if (!armedDel) return;
    clearTimeout(armedDel.t);
    $('tl-del').textContent = armedDel.label;
    $('tl-del').classList.remove('armed');
    armedDel = null;
  }

  async function applyDraft() {
    if (!draft || !isDirty() || busy) return;
    const chk = validateToolDraft(draft, data ? data.tools : [], draft.mode, draft.origTool);
    if (!chk.ok) {
      ctx.toast(chk.errors[0]);
      setMsg(chk.errors.join(' · '), true);
      return;
    }
    busy = true;
    updateFormStatus();
    try {
      const body = draft.mode === 'add'
        ? { action: 'add', ...chk.normalized }
        : { action: 'update', orig_tool: draft.origTool, ...chk.normalized };
      const r = await fetch('/api/tools', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      const res = await r.json();
      if (!res.ok) {
        ctx.toast(res.message || 'Not saved');
        if (res.tools) applySnapshot(res.tools, sel);
        return;
      }
      ctx.info(res.message);
      draft = null;
      leaveArmed = -Infinity;
      if (ctx.previewCutter) ctx.previewCutter(null);
      applySnapshot(res.tools, res.tool || chk.normalized.tool);
    } catch (e) {
      ctx.toast('No connection to the machine service');
    } finally {
      busy = false;
      updateFormStatus();
    }
  }

  async function deleteSelected() {
    if (!sel || isDirty() || busy) return;
    const real = toolOf(sel);
    if (!real) return;
    busy = true;
    updateFormStatus();
    try {
      const r = await fetch('/api/tools', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'delete', tool: real.tool }),
      });
      const res = await r.json();
      if (!res.ok) ctx.toast(res.message || 'Delete failed');
      else ctx.info(res.message);
      draft = null;
      if (res.tools) applySnapshot(res.tools, null);
    } catch (e) {
      ctx.toast('No connection to the machine service');
    } finally {
      busy = false;
      updateFormStatus();
    }
  }

  async function loadSelected() {
    if (isDirty()) {
      ctx.toast('APPLY or REVERT the open change first');
      return;
    }
    const real = draft && draft.mode === 'edit' ? toolOf(draft.origTool) : toolOf(sel);
    if (!real) {
      ctx.toast('Select a tool from the table first');
      return;
    }
    busy = true;
    updateFormStatus();
    try {
      const r = await fetch('/api/tools', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'load', tool: real.tool }),
      });
      const res = await r.json();
      if (!res.ok) ctx.toast(res.message || 'Not possible now');
      else ctx.info(res.message);
      if (res.tools) applySnapshot(res.tools, real.tool);
    } catch (e) {
      ctx.toast('No connection to the machine service');
    } finally {
      busy = false;
      updateFormStatus();
    }
  }

  $('tl-apply').onclick = applyDraft;
  $('tl-revert').onclick = revert;
  $('tl-add').onclick = () => startAdd();
  $('tl-load').onclick = loadSelected;
  $('tl-del').onclick = () => {
    const real = sel ? toolOf(sel) : null;
    if (!real || isDirty() || busy) return;
    if (armedDel) {
      resetDelArm();
      deleteSelected();
      return;
    }
    const b = $('tl-del');
    const lbl = b.textContent;
    armedDel = {
      label: lbl,
      t: setTimeout(() => { armedDel = null; b.textContent = lbl; b.classList.remove('armed'); }, 3000),
    };
    b.textContent = `DELETE T${real.tool}?`;
    b.classList.add('armed');
  };
  $('tl-list').addEventListener('mouseleave', () => { if (ctx.previewCutter) ctx.previewCutter(null); });

  function showJump() {
    const pill = $('tl-jump');
    if (!jumpBuf) { pill.hidden = true; return; }
    pill.textContent = `T${jumpBuf}`;
    pill.hidden = false;
  }
  function clearJump() {
    clearTimeout(jumpTid);
    jumpBuf = '';
    showJump();
  }
  function bumpJumpTimer() {
    clearTimeout(jumpTid);
    jumpTid = setTimeout(() => { jumpBuf = ''; showJump(); }, 2000);
  }

  // With nothing focused: digits pick/type a tool number, Enter opens or adds it, arrows step.
  document.addEventListener('keydown', (ev) => {
    if (!ctx.active() || !data || ev.ctrlKey || ev.altKey || ev.metaKey) return;
    if (document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) return;
    const k = ev.key;
    if (/^[0-9]$/.test(k)) {
      ev.preventDefault();
      if (jumpBuf.length >= 3) jumpBuf = '';
      jumpBuf += k;
      showJump();
      bumpJumpTimer();
      const n = Number(jumpBuf);
      if (n >= 1 && rows.some((r) => r.tool === n && !r.missing)) trySelect(n);
    } else if (k === 'Backspace' && jumpBuf) {
      ev.preventDefault();
      jumpBuf = jumpBuf.slice(0, -1);
      showJump();
      if (jumpBuf) bumpJumpTimer();
    } else if (k === 'Enter') {
      ev.preventDefault();
      if (jumpBuf) {
        const n = Number(jumpBuf);
        clearJump();
        if (n >= 1 && n <= 999) {
          const hit = rows.find((r) => r.tool === n);
          if (hit && !hit.missing) {
            if (trySelect(n)) { fDia.focus(); fDia.select(); }
          } else {
            startAdd(n);
          }
        }
      } else if (isDirty()) {
        applyDraft();
      } else if (draft) {
        fDia.focus();
        fDia.select();
      }
    } else if (k === 'ArrowDown' || k === 'ArrowUp') {
      ev.preventDefault();
      clearJump();
      if (!rows.length) return;
      const i = rows.findIndex((r) => r.tool === Number(sel));
      const j = i < 0 ? 0 : Math.max(0, Math.min(rows.length - 1, i + (k === 'ArrowDown' ? 1 : -1)));
      trySelect(rows[j].tool);
    } else if (k === 'Insert' || k === '+') {
      ev.preventDefault();
      clearJump();
      startAdd();
    } else if (k === 'Escape') {
      ev.preventDefault();
      if (jumpBuf) clearJump();
      else revert();
    }
  });

  return {
    load,
    onState(st) {
      if (!data) return;
      if (st.tools_version !== lastToolsVer || st.tool !== lastSpindle || st.prog_version !== lastProgVer) {
        if (!busy) load(true);
      } else {
        renderBar();
      }
    },
    hasDraft: () => isDirty(),
    mayLeave,
  };
}
