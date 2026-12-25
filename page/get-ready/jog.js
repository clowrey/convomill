// jog.js - JOG page: axis step/continuous jogging, zeroing, homing, spindle and coolant controls.
//
// Continuous hold-to-jog is fail-safe: any release, cancel, leave, focus loss, visibility change,
// Escape key, or page switch sends cont_stop unconditionally (even under E-STOP or Power OFF).
// While a jog is held the page also sends cont_hold every HOLD_INTERVAL_MS; the service stops the
// axis by itself when those stop arriving (network drop, frozen tab), so a lost release can't
// leave an axis moving. Keys: arrows jog X/Y, PageUp/PageDown Z (held = CONT), Esc stops.
// This page is for testing: the machine's own panel and handwheel are the normal way to jog.

import { inPlain } from '../plain_texts.js';

export const HOLD_INTERVAL_MS = 100;

/** The axis and direction a keyboard key jogs, or null. */
export function keyJog(key) {
  switch (key) {
    case 'ArrowLeft': return { axis: 'X', dir: -1 };
    case 'ArrowRight': return { axis: 'X', dir: 1 };
    case 'ArrowUp': return { axis: 'Y', dir: 1 };
    case 'ArrowDown': return { axis: 'Y', dir: -1 };
    case 'PageUp': return { axis: 'Z', dir: 1 };
    case 'PageDown': return { axis: 'Z', dir: -1 };
    default: return null;
  }
}

/** Rate shown per minute in the machine's units, without float noise. */
export function formatRate(velPerSec) {
  const v = Number(velPerSec) * 60;
  if (!Number.isFinite(v) || v <= 0) return '';
  return String(Number(v.toFixed(v >= 10 ? 0 : 1)));
}

const $ = (id) => document.getElementById(id);

const VALID_AXES = new Set(['X', 'Y', 'Z']);
const VALID_ZERO_AXES = new Set(['X', 'Y', 'Z', 'XY', 'XYZ', 'ALL']);
const VALID_SPINDLE_DIRS = new Set(['CW', 'CCW', 'OFF', 'AUTO']);
const VALID_BRAKE_MODES = new Set(['AUTO', 'OFF']);
const VALID_COOLANT_MODES = new Set(['OFF', 'MAN', 'AUTO']);

/** Normalize an axis specifier ('x', 0, '0') to 'X' | 'Y' | 'Z', or null if invalid. */
export function normalizeAxis(raw) {
  if (typeof raw === 'boolean' || raw == null) return null;
  if (typeof raw === 'number') {
    return raw === 0 ? 'X' : raw === 1 ? 'Y' : raw === 2 ? 'Z' : null;
  }
  const s = String(raw).trim().toUpperCase();
  if (s === '0' || s === 'X') return 'X';
  if (s === '1' || s === 'Y') return 'Y';
  if (s === '2' || s === 'Z') return 'Z';
  return null;
}

/** Normalize a jog direction ('+', 1, '1', '-', -1, '-1') to 1 | -1, or null if invalid. */
export function normalizeDir(raw) {
  if (typeof raw === 'boolean' || raw == null) return null;
  if (raw === 1 || raw === '+' || raw === '1' || raw === '+1') return 1;
  if (raw === -1 || raw === '-' || raw === '-1') return -1;
  return null;
}

/** Format a step increment cleanly without float noise, or 'CONT' for continuous mode. */
export function formatStepLabel(step) {
  if (String(step).toLowerCase() === 'cont') return 'CONT';
  const n = Number(step);
  if (!Number.isFinite(n) || n <= 0) return String(step ?? '');
  return String(Number(n.toFixed(6)));
}

/** Derive banner tone, short badge, and detail text from a /api/jog snapshot. */
export function formatBannerState(jogData) {
  if (!jogData) {
    return { ready: false, tone: 'warn', badge: 'NO DATA', detail: 'Reading machine jog state…' };
  }
  if (jogData.going_home) {
    return { ready: false, tone: 'warn', badge: 'GOING HOME', detail: 'Rapid to machine home: Z up first, then X and Y. STOP JOG (Esc) stops it' };
  }
  if (!jogData.can_jog) {
    const r = String(jogData.block_reason || 'Motion blocked');
    let badge = 'BLOCKED';
    if (/e-stop/i.test(r)) badge = 'E-STOP';
    else if (/power is off/i.test(r)) badge = 'POWER OFF';
    else if (/simulate/i.test(r)) badge = 'SIMULATE';
    else if (/not homed/i.test(r)) badge = 'NOT HOMED';
    else if (/while machine is|reset/i.test(r)) badge = 'NOT IDLE';
    return { ready: false, tone: badge === 'E-STOP' ? 'bad' : 'warn', badge, detail: r };
  }
  if (jogData.unreferenced) {
    // real machine, not homed: jog is allowed (slow, short steps) so the axes can reach their marks
    return {
      ready: true,
      tone: 'warn',
      badge: 'NOT REFERENCED',
      detail: jogData.unref_note || 'NOT REFERENCED — no travel limits. Jog slowly to the reference marks, then press HOME',
    };
  }
  const ov = String(jogData.overtravel || '').trim();
  if (ov) {
    return {
      ready: true,
      tone: 'warn',
      badge: `LIMIT ${ov}`,
      detail: `Overtravel active (${ov}) — jog away from the limit`,
    };
  }
  return {
    ready: true,
    tone: 'ok',
    badge: 'MOTION READY',
    detail: 'Pick a step (or CONT) and press an axis',
  };
}

function _overtravelTokens(jogData) {
  return new Set(
    String((jogData && jogData.overtravel) || '')
      .trim()
      .toUpperCase()
      .split(/\s+/)
      .filter(Boolean),
  );
}

/** Check whether jogging along an optional axis/direction is currently permitted. */
export function isMotionAllowed(jogData, axis = null, dir = 0) {
  if (!jogData) return { allowed: false, reason: 'Jog state not loaded' };
  if (!jogData.can_jog) return { allowed: false, reason: jogData.block_reason || 'Motion blocked' };
  const ax = axis != null ? normalizeAxis(axis) : null;
  const d = dir ? normalizeDir(dir) : null;
  if (ax && d) {
    const toks = _overtravelTokens(jogData);
    const dirTok = `${ax}${d > 0 ? '+' : '-'}`;
    if (toks.has(dirTok) || toks.has(ax)) {
      return {
        allowed: false,
        reason: `${ax} axis is in overtravel (${jogData.overtravel}) — jog away from limit`,
      };
    }
  }
  return { allowed: true, reason: '' };
}

/** Check whether work-offset zeroing is permitted. */
export function isZeroAllowed(jogData) {
  if (!jogData) return { allowed: false, reason: 'Jog state not loaded' };
  if (!jogData.can_jog) return { allowed: false, reason: jogData.block_reason || 'Zeroing blocked' };
  if (jogData.can_go_home === false) return { allowed: false, reason: jogData.go_home_reason || 'Zeroing blocked' };
  return { allowed: true, reason: '' };
}

/** Check whether homing is permitted. */
export function isHomeAllowed(jogData) {
  if (!jogData) return { allowed: false, reason: 'Jog state not loaded' };
  if (!jogData.can_home) return { allowed: false, reason: jogData.home_reason || jogData.block_reason || 'Homing blocked' };
  return { allowed: true, reason: '' };
}

/** GO HOME (rapid to machine zero, Z first) needs what a jog needs: power, homed axes, an idle machine. */
export function isGoHomeAllowed(jogData) {
  if (!jogData) return { allowed: false, reason: 'Jog state not loaded' };
  if (jogData.going_home) return { allowed: false, reason: 'Already going home' };
  if (!jogData.can_jog) return { allowed: false, reason: jogData.block_reason || 'Motion blocked' };
  if (jogData.can_go_home === false) return { allowed: false, reason: jogData.go_home_reason || 'Motion blocked' };
  return { allowed: true, reason: '' };
}

function _powerOrEstopReason(jogData) {
  const candidates = [jogData?.spindle_reason, jogData?.home_reason, jogData?.block_reason];
  for (const r of candidates) {
    if (r && /e-stop|power is off/i.test(r)) return r;
  }
  return '';
}

/** Check whether a spindle selector ('CW'|'CCW'|'OFF'|'AUTO') or brake ('BRAKE:AUTO'|'BRAKE:OFF') is permitted. */
export function isSpindleAllowed(jogData, action) {
  const act = String(action || '').trim().toUpperCase();
  if (act === 'OFF') return { allowed: true, reason: '' };
  if (!jogData) return { allowed: false, reason: 'Jog state not loaded' };
  if (act === 'CW' || act === 'CCW') {
    if (!jogData.can_spindle_on) {
      return { allowed: false, reason: jogData.spindle_reason || jogData.block_reason || 'Spindle blocked' };
    }
    return { allowed: true, reason: '' };
  }
  const powerErr = _powerOrEstopReason(jogData);
  if (powerErr) return { allowed: false, reason: powerErr };
  return { allowed: true, reason: '' };
}

/** Check whether a coolant mode ('OFF'|'MAN'|'AUTO') is permitted. */
export function isCoolantAllowed(jogData, mode) {
  const m = String(mode || '').trim().toUpperCase();
  if (m === 'OFF') return { allowed: true, reason: '' };
  if (!jogData) return { allowed: false, reason: 'Jog state not loaded' };
  const powerErr = _powerOrEstopReason(jogData);
  if (powerErr) return { allowed: false, reason: powerErr };
  return { allowed: true, reason: '' };
}

/** Build and validate a POST /api/jog request payload. */
export function buildJogPayload(action, opts = {}) {
  const act = String(action || '').trim().toLowerCase();
  if (act === 'cont_stop') {
    if (opts.axis !== undefined && opts.axis !== null && String(opts.axis).trim() !== '') {
      const ax = normalizeAxis(opts.axis);
      if (!ax) return { ok: false, error: `Invalid axis '${opts.axis}'` };
      return { ok: true, payload: { action: 'cont_stop', axis: ax } };
    }
    return { ok: true, payload: { action: 'cont_stop' } };
  }
  if (act === 'cont_hold') {
    const ax = normalizeAxis(opts.axis);
    if (!ax) return { ok: false, error: 'Invalid jog axis' };
    return { ok: true, payload: { action: 'cont_hold', axis: ax } };
  }
  if (act === 'step' || act === 'cont_start') {
    const ax = normalizeAxis(opts.axis);
    if (!ax || !VALID_AXES.has(ax)) return { ok: false, error: 'Invalid jog axis' };
    const dir = normalizeDir(opts.dir);
    if (dir === null) return { ok: false, error: 'Invalid jog direction' };
    const rate = Number(opts.rate);
    if (!Number.isFinite(rate) || rate <= 0) return { ok: false, error: 'Jog rate must be > 0' };
    if (act === 'step') {
      const inc = Number(opts.inc);
      if (!Number.isFinite(inc) || inc <= 0) return { ok: false, error: 'Step increment must be > 0' };
      return { ok: true, payload: { action: 'step', axis: ax, dir, inc, rate } };
    }
    return { ok: true, payload: { action: 'cont_start', axis: ax, dir, rate } };
  }
  if (act === 'zero_axis') {
    let ax = String(opts.axis ?? '').trim().toUpperCase();
    if (ax === '0' || ax === '1' || ax === '2') ax = ['X', 'Y', 'Z'][Number(ax)];
    if (!VALID_ZERO_AXES.has(ax)) return { ok: false, error: `Invalid zero axis '${opts.axis}'` };
    return { ok: true, payload: { action: 'zero_axis', axis: ax } };
  }
  if (act === 'go_home') return { ok: true, payload: { action: 'go_home' } };
  if (act === 'home') {
    if (opts.axis !== undefined && opts.axis !== null && String(opts.axis).trim() !== '') {
      const ax = normalizeAxis(opts.axis);
      if (!ax) return { ok: false, error: `Invalid home axis '${opts.axis}'` };
      return { ok: true, payload: { action: 'home', axis: ax } };
    }
    return { ok: true, payload: { action: 'home' } };
  }
  if (act === 'spindle') {
    const payload = { action: 'spindle' };
    if (opts.dir != null) {
      const d = String(opts.dir).trim().toUpperCase();
      if (!VALID_SPINDLE_DIRS.has(d)) return { ok: false, error: `Invalid spindle dir '${opts.dir}'` };
      payload.dir = d;
    }
    if (opts.brake != null) {
      const b = String(opts.brake).trim().toUpperCase();
      if (!VALID_BRAKE_MODES.has(b)) return { ok: false, error: `Invalid spindle brake '${opts.brake}'` };
      payload.brake = b;
    }
    if (!payload.dir && !payload.brake) return { ok: false, error: 'Specify spindle dir or brake' };
    return { ok: true, payload };
  }
  if (act === 'coolant') {
    const mode = String(opts.mode ?? '').trim().toUpperCase();
    if (!VALID_COOLANT_MODES.has(mode)) return { ok: false, error: `Invalid coolant mode '${opts.mode}'` };
    return { ok: true, payload: { action: 'coolant', mode } };
  }
  return { ok: false, error: `Unknown jog action '${action}'` };
}

/** Return true if a browser/input event must immediately send cont_stop. */
export function shouldStopContOnEvent(eventType, details = {}) {
  const hasActive = Boolean(details && details.hasActiveCont);
  const force = Boolean(details && details.force);
  if (!hasActive && !force) return false;
  switch (String(eventType || '').toLowerCase()) {
    case 'pointerup':
    case 'pointercancel':
    case 'pointerleave':
    case 'lostpointercapture':
    case 'blur':
    case 'pagehide':
    case 'deactivated':
      return true;
    case 'visibilitychange':
      return details.hidden !== false;
    case 'keydown':
      return details.key === 'Escape';
    case 'keyup':
      return Boolean(details.matchesKey);
    default:
      return false;
  }
}

function fmtCoord(v) {
  const n = Number(v || 0);
  const s = Math.abs(n).toFixed(4);
  return n < 0 ? '-' + s : ' ' + s;
}

/** Mount and manage the JOG page controller. */
export function createJog(ctx) {
  let data = null;
  let selectedInc = null;   // number | 'cont'
  let selectedRateId = 'med';
  let activeCont = null;    // { axis, dir, token, btn, key, timer }
  let contToken = 0;
  let loading = false;
  let busy = false;
  let lastStateKey = '';

  function currentSteps() {
    return (data && Array.isArray(data.steps) && data.steps.length)
      ? data.steps
      : [0.0001, 0.001, 0.01, 0.1, 1.0];
  }

  function currentRates() {
    return (data && Array.isArray(data.rates) && data.rates.length)
      ? data.rates
      : [
        { id: 'slow', label: 'SLOW', vel_ips: 0.05 },
        { id: 'med', label: 'MED', vel_ips: 0.2 },
        { id: 'fast', label: 'FAST', vel_ips: 0.6 },
        { id: 'rapid', label: 'RAPID', vel_ips: 1.0 },
      ];
  }

  function ensureSelections() {
    const steps = currentSteps();
    if (selectedInc !== 'cont') {
      const match = steps.find((s) => Math.abs(Number(s) - Number(selectedInc)) < 1e-9);
      if (match !== undefined) selectedInc = match;
      else selectedInc = steps[Math.min(2, steps.length - 1)];
    }
    const rates = currentRates();
    if (!rates.some((r) => r.id === selectedRateId)) {
      selectedRateId = (rates.find((r) => r.id === 'med') || rates[0]).id;
    }
  }

  function activeRateValue() {
    const rates = currentRates();
    const r = rates.find((x) => x.id === selectedRateId) || rates[0];
    return Number(r.vel_ips);
  }

  function primeReadyFromState() {
    const st = ctx.getState && ctx.getState();
    const badge = $('jog-state-badge');
    if (!st || !badge) return;
    let txt = 'MOTION READY';
    if (st.estop) txt = 'E-STOP';
    else if (!st.machine_on) txt = 'POWER OFF';
    else if (!st.all_homed) txt = st.backend === 'linuxcnc' ? 'NOT REFERENCED' : 'NOT HOMED';
    else if (st.interp && st.interp !== 'IDLE') txt = 'NOT IDLE';
    badge.textContent = txt;
  }

  async function load() {
    if (loading) return;
    if (!data) primeReadyFromState();
    loading = true;
    try {
      const r = await fetch('/api/jog');
      data = await r.json();
      ensureSelections();
      render();
    } catch (_e) {
      // keep existing UI if transient fetch failure
    } finally {
      loading = false;
    }
  }

  // HOME: a real machine asks back first ("is the axis on its mark?"); resend with confirm on yes.
  async function homeWithConfirm(payload) {
    let res = await postJog(payload, { infoOnOk: true });
    if (res && res.need_confirm) {
      const yes = ctx.confirm ? await ctx.confirm(res.message, res.yes || 'YES: SET ZERO HERE') : false;
      if (yes) res = await postJog({ ...payload, confirm: true }, { infoOnOk: true });
    }
    return res;
  }

  async function postJog(payload, { silent = false, infoOnOk = false } = {}) {
    try {
      const r = await fetch('/api/jog', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const res = await r.json();
      if (res.jog) {
        data = res.jog;
        ensureSelections();
        render();
      }
      if (!res.ok) {
        if (!silent && !res.need_confirm) ctx.toast(res.message || 'Jog command refused');
      } else if (infoOnOk && res.message) {
        ctx.info(res.message);
      }
      return res;
    } catch (_e) {
      if (!silent) ctx.toast('No connection to the machine service');
      return { ok: false };
    }
  }

  function renderSelectors() {
    const steps = currentSteps();
    const stepBox = $('jog-steps');
    stepBox.textContent = '';
    for (const s of steps) {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.inc = String(s);
      b.textContent = formatStepLabel(s);
      b.classList.toggle('on', selectedInc !== 'cont' && Math.abs(Number(s) - Number(selectedInc)) < 1e-9);
      b.onclick = () => {
        if (activeCont) stopCont();
        selectedInc = s;
        renderSelectors();
      };
      stepBox.appendChild(b);
    }
    const contBtn = document.createElement('button');
    contBtn.type = 'button';
    contBtn.dataset.inc = 'cont';
    contBtn.textContent = 'CONT';
    contBtn.classList.toggle('on', selectedInc === 'cont');
    contBtn.onclick = () => {
      selectedInc = 'cont';
      renderSelectors();
    };
    stepBox.appendChild(contBtn);

    const rates = currentRates();
    const rateBox = $('jog-rates');
    rateBox.textContent = '';
    for (const r of rates) {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.rate = r.id;
      b.textContent = r.label;
      const perMin = formatRate(r.vel_ips);
      if (perMin && typeof b.appendChild === 'function' && typeof document.createElement === 'function') {
        const sm = document.createElement('small');
        sm.textContent = perMin;
        b.appendChild(sm);
      }
      b.classList.toggle('on', r.id === selectedRateId);
      b.onclick = () => {
        selectedRateId = r.id;
        renderSelectors();
      };
      rateBox.appendChild(b);
    }

    const modeLbl = $('jog-pad-mode');
    if (modeLbl) {
      const unit = (data && data.ini_units) || 'inch';
      const cont = selectedInc === 'cont';
      modeLbl.textContent = cont ? 'HOLD' : formatStepLabel(selectedInc);
      if (typeof document.createElement === 'function') {
        const sm = document.createElement('small');
        sm.textContent = cont ? 'to jog' : `${unit === 'mm' ? 'mm' : 'in'} per press`;
        if (typeof modeLbl.appendChild === 'function') modeLbl.appendChild(sm);
      }
      modeLbl.classList.toggle('cont', cont);
    }
    const stopBtn = $('jog-stop-btn');
    if (stopBtn) stopBtn.classList.toggle('live', Boolean(activeCont || (data && data.going_home)));
  }

  function renderDro() {   // the page has no readout of its own now (the right column shows it)
    if (!data || !$('jog-wx')) return;
    const axKeys = ['x', 'y', 'z'];
    const ovToks = _overtravelTokens(data);
    axKeys.forEach((ax, idx) => {
      const upper = ax.toUpperCase();
      const wEl = $(`jog-w${ax}`);
      const mEl = $(`jog-m${ax}`);
      const sEl = $(`jog-s${ax}`);
      if (wEl) wEl.textContent = fmtCoord(data.pos_work?.[idx]);
      if (mEl) mEl.textContent = fmtCoord(data.pos_mach?.[idx]);
      if (sEl) {
        const lim = [...ovToks].filter((t) => t === upper || t.startsWith(upper));
        if (lim.length) {
          sEl.textContent = `LIMIT ${lim.join(' ')}`;
          sEl.className = 'kind st-warn';
        } else if (data.homed?.[idx]) {
          sEl.textContent = 'HOMED';
          sEl.className = 'kind st-ok';
        } else {
          sEl.textContent = 'UNHOMED';
          sEl.className = 'kind st-amber';
        }
      }
    });
  }

  function render() {
    if (!data) return;
    $('jog-wcs').textContent = data.wcs || 'G54';
    $('jog-units').textContent = (data.units || 'inch').toUpperCase();
    const iu = data.ini_units === 'mm' ? 'mm' : 'in';
    $('jog-inc-unit').textContent = iu;
    const ru = $('jog-rate-unit');
    if (ru) ru.textContent = `${iu}/min`;

    const banner = formatBannerState(data);
    const hasFault = Boolean(String(data.overtravel || '').trim());

    const box = $('jog-banner');
    box.className = `jog-banner ${hasFault ? 'bad' : (banner.tone === 'ok' ? 'ok' : 'warn')}`;
    $('jog-state-badge').textContent = inPlain(banner.badge);
    $('jog-reason').textContent = inPlain(banner.detail);
    $('jog-reason').title = $('jog-reason').textContent;

    renderDro();
    renderSelectors();

    for (const b of document.querySelectorAll('#jog-pad .jog-btn')) {
      const ax = b.dataset.axis;
      const dir = Number(b.dataset.dir);
      const chk = isMotionAllowed(data, ax, dir);
      const isLim = !chk.allowed && data.can_jog;
      b.disabled = !chk.allowed;
      b.classList.toggle('jog-limit', isLim);
      b.title = chk.allowed ? '' : chk.reason;
    }

    const zeroChk = isZeroAllowed(data);
    for (const b of document.querySelectorAll('[data-zero-axis]')) {
      b.disabled = busy || !zeroChk.allowed;
      b.title = zeroChk.allowed ? '' : zeroChk.reason;
    }
    const homeChk = isHomeAllowed(data);
    const homeBtn = $('jog-home-all');
    homeBtn.disabled = busy || !homeChk.allowed;
    homeBtn.title = homeChk.allowed ? 'So that the machine knows where it is' : homeChk.reason;
    const goChk = isGoHomeAllowed(data);
    const goBtn = $('jog-go-home');
    goBtn.disabled = busy || !goChk.allowed;
    goBtn.title = goChk.allowed ? 'Quickly to the machine\'s home: Z up first, then X and Y' : goChk.reason;

    const spDir = data.spindle_dir || 'STOP';
    const spRpm = Number(data.spindle_rpm || 0);
    const spStat = $('jog-spdl-stat');
    spStat.textContent = spDir === 'STOP' ? 'STOP · 0 RPM' : `${spDir} · ${spRpm} RPM`;
    spStat.className = `pill ${spDir === 'STOP' ? '' : 'ok'}`;

    for (const b of document.querySelectorAll('#jog-spdl-dir button[data-spdl]')) {
      const mode = b.dataset.spdl;
      const chk = isSpindleAllowed(data, mode);
      b.classList.toggle('on', (data.spindle_selector || 'AUTO').toUpperCase() === mode);
      b.disabled = busy || !chk.allowed;
      b.title = chk.allowed ? b.dataset.says || '' : chk.reason;
    }
    for (const b of document.querySelectorAll('#jog-spdl-brk button[data-brake]')) {
      const brk = b.dataset.brake;
      const chk = isSpindleAllowed(data, `BRAKE:${brk}`);
      b.classList.toggle('on', (data.spindle_brake || 'AUTO').toUpperCase() === brk);
      b.disabled = busy || !chk.allowed;
      b.title = chk.allowed ? '' : chk.reason;
    }

    const coolSel = (data.coolant_selector || 'AUTO').toUpperCase();
    const coolStat = $('jog-cool-stat');
    coolStat.textContent = data.coolant_flood ? 'FLOOD ON' : (data.coolant_mist ? 'MIST ON' : coolSel);
    coolStat.className = `pill ${data.coolant_flood || data.coolant_mist ? 'ok' : ''}`;
    for (const b of document.querySelectorAll('#jog-cool-mode button[data-cool]')) {
      const m = b.dataset.cool;
      const chk = isCoolantAllowed(data, m);
      b.classList.toggle('on', coolSel === m);
      b.disabled = busy || !chk.allowed;
      b.title = chk.allowed ? '' : chk.reason;
    }
  }

  async function stepJog(axis, dir) {
    if (busy) return;
    const chk = isMotionAllowed(data, axis, dir);
    if (!chk.allowed) {
      ctx.toast(chk.reason);
      return;
    }
    const built = buildJogPayload('step', {
      axis,
      dir,
      inc: selectedInc,
      rate: activeRateValue(),
    });
    if (!built.ok) {
      ctx.toast(built.error);
      return;
    }
    busy = true;
    try {
      await postJog(built.payload);
    } finally {
      busy = false;
      render();
    }
  }

  function startCont(axis, dir, btn, opts = {}) {
    const chk = isMotionAllowed(data, axis, dir);
    if (!chk.allowed) {
      ctx.toast(chk.reason);
      return;
    }
    const built = buildJogPayload('cont_start', {
      axis,
      dir,
      rate: activeRateValue(),
    });
    if (!built.ok) {
      ctx.toast(built.error);
      return;
    }
    if (activeCont) stopCont();
    const token = ++contToken;
    activeCont = { axis, dir, token, btn, key: opts.key || null, timer: null };
    if (btn) btn.classList.add('jog-active');
    renderStopLive();
    postJog(built.payload).then((res) => {
      // If pointer released / blurred while cont_start was in flight, send cont_stop immediately.
      if (!activeCont || activeCont.token !== token) {
        const stopBuilt = buildJogPayload('cont_stop', { axis });
        if (stopBuilt.ok) postJog(stopBuilt.payload, { silent: true });
        return;
      }
      if (!res.ok) {
        if (btn) btn.classList.remove('jog-active');
        activeCont = null;
        renderStopLive();
        return;
      }
      // keep telling the service the button is still held; it stops the axis if we go quiet
      activeCont.timer = setInterval(() => sendHold(token, axis), HOLD_INTERVAL_MS);
    });
  }

  async function sendHold(token, axis) {
    if (!activeCont || activeCont.token !== token) return;
    const built = buildJogPayload('cont_hold', { axis });
    if (!built.ok) return;
    let res = null;
    try {
      const r = await fetch('/api/jog', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(built.payload),
      });
      res = await r.json();
    } catch (_e) {
      return;   // the service stops the jog by itself if this keeps failing
    }
    if (res && res.ok === false && activeCont && activeCont.token === token) {
      stopCont(axis);
      ctx.toast(res.message || 'Jog stopped by the machine service');
    }
  }

  function renderStopLive() {
    const stopBtn = $('jog-stop-btn');
    if (stopBtn) stopBtn.classList.toggle('live', Boolean(activeCont || (data && data.going_home)));
    const reason = $('jog-reason');
    if (!reason) return;
    if (activeCont) {
      const r = currentRates().find((x) => x.id === selectedRateId);
      const unit = data && data.ini_units === 'mm' ? 'mm' : 'in';
      reason.textContent = `Jogging ${activeCont.axis}${activeCont.dir > 0 ? '+' : '−'} at ${formatRate(r && r.vel_ips)} ${unit}/min: let go to stop`;
    } else if (data) {
      reason.textContent = formatBannerState(data).detail;
    }
  }

  function stopCont(axis = null, { force = false } = {}) {
    if (!activeCont && !force) return;
    const prev = activeCont;
    activeCont = null;
    if (prev && prev.timer) clearInterval(prev.timer);
    if (prev && prev.btn) prev.btn.classList.remove('jog-active');
    renderStopLive();
    const stopAxis = axis != null ? axis : (prev ? prev.axis : null);
    const built = buildJogPayload('cont_stop', stopAxis ? { axis: stopAxis } : {});
    if (built.ok) postJog(built.payload, { silent: true });
  }

  function stopAll(force = false) {
    if (activeCont || force) stopCont(null, { force: true });
  }

  // Bind tactile axis pad buttons
  for (const b of document.querySelectorAll('#jog-pad .jog-btn')) {
    const ax = b.dataset.axis;
    const dir = Number(b.dataset.dir);
    b.addEventListener('pointerdown', (ev) => {
      if (selectedInc !== 'cont') return;
      if (ev.pointerType === 'mouse' && ev.button !== 0) return;
      ev.preventDefault();
      startCont(ax, dir, b);
    });
    for (const evName of ['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture']) {
      b.addEventListener(evName, () => {
        if (shouldStopContOnEvent(evName, { hasActiveCont: !!activeCont })) {
          stopCont(activeCont?.axis);
        }
      });
    }
    b.addEventListener('click', () => {
      if (selectedInc === 'cont') return;
      stepJog(ax, dir);
    });
  }

  $('jog-stop-btn').onclick = () => stopAll(true);

  for (const evName of ['pointerup', 'pointercancel', 'blur', 'pagehide']) {
    window.addEventListener(evName, () => {
      if (shouldStopContOnEvent(evName, { hasActiveCont: !!activeCont })) {
        stopCont();
      }
    });
  }
  document.addEventListener('visibilitychange', () => {
    if (shouldStopContOnEvent('visibilitychange', { hasActiveCont: !!activeCont, hidden: document.hidden })) {
      stopCont();
    }
  });
  document.addEventListener('keydown', (ev) => {
    if (!ctx.active()) return;
    if (shouldStopContOnEvent('keydown', { hasActiveCont: !!activeCont, key: ev.key, force: ev.key === 'Escape' })) {
      if (activeCont) ev.preventDefault();
      stopAll(true);
      return;
    }
    // keyboard jog: arrows X/Y, PageUp/PageDown Z; not while typing in a field
    const kj = keyJog(ev.key);
    const tag = String(ev.target?.tagName || '').toUpperCase();
    if (!kj || ev.ctrlKey || ev.altKey || ev.metaKey || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    ev.preventDefault();
    if (ev.repeat) return;
    const btn = padButton(kj.axis, kj.dir);
    if (selectedInc === 'cont') startCont(kj.axis, kj.dir, btn, { key: ev.key });
    else stepJog(kj.axis, kj.dir);
  });
  document.addEventListener('keyup', (ev) => {
    if (shouldStopContOnEvent('keyup', { hasActiveCont: !!activeCont, matchesKey: Boolean(activeCont && activeCont.key === ev.key) })) {
      stopCont(activeCont.axis);
    }
  });

  function padButton(axis, dir) {
    for (const b of document.querySelectorAll('#jog-pad .jog-btn')) {
      if (b.dataset.axis === axis && Number(b.dataset.dir) === dir) return b;
    }
    return null;
  }

  // Zeroing & Homing
  for (const b of document.querySelectorAll('[data-zero-axis]')) {
    b.onclick = async () => {
      if (busy) return;
      const built = buildJogPayload('zero_axis', { axis: b.dataset.zeroAxis });
      if (!built.ok) { ctx.toast(built.error); return; }
      busy = true;
      render();
      try {
        await postJog(built.payload, { infoOnOk: true });
      } finally {
        busy = false;
        render();
      }
    };
  }
  $('jog-home-all').onclick = async () => {
    if (busy) return;
    const built = buildJogPayload('home');
    if (!built.ok) { ctx.toast(built.error); return; }
    busy = true;
    render();
    try {
      await homeWithConfirm(built.payload);
    } finally {
      busy = false;
      render();
    }
  };

  $('jog-go-home').onclick = async () => {
    if (busy) return;
    const chk = isGoHomeAllowed(data);
    if (!chk.allowed) { ctx.toast(chk.reason); return; }
    busy = true;
    render();
    try {
      await postJog(buildJogPayload('go_home').payload, { infoOnOk: true });
    } finally {
      busy = false;
      render();
    }
  };

  // Spindle & Coolant
  for (const b of document.querySelectorAll('#jog-spdl-dir button[data-spdl]')) {
    b.onclick = async () => {
      if (busy) return;
      const built = buildJogPayload('spindle', { dir: b.dataset.spdl });
      if (!built.ok) { ctx.toast(built.error); return; }
      busy = true;
      render();
      try {
        await postJog(built.payload, { infoOnOk: true });
      } finally {
        busy = false;
        render();
      }
    };
  }
  for (const b of document.querySelectorAll('#jog-spdl-brk button[data-brake]')) {
    b.onclick = async () => {
      if (busy) return;
      const built = buildJogPayload('spindle', { brake: b.dataset.brake });
      if (!built.ok) { ctx.toast(built.error); return; }
      busy = true;
      render();
      try {
        await postJog(built.payload, { infoOnOk: true });
      } finally {
        busy = false;
        render();
      }
    };
  }
  for (const b of document.querySelectorAll('#jog-cool-mode button[data-cool]')) {
    b.onclick = async () => {
      if (busy) return;
      const built = buildJogPayload('coolant', { mode: b.dataset.cool });
      if (!built.ok) { ctx.toast(built.error); return; }
      busy = true;
      render();
      try {
        await postJog(built.payload, { infoOnOk: true });
      } finally {
        busy = false;
        render();
      }
    };
  }

  return {
    load,
    stopAll,
    onState(st) {
      if (!st) return;
      if (activeCont && (st.estop || !st.machine_on || st.interp !== 'IDLE')) {
        stopCont();
      }
      if (!ctx.active()) return;
      // Smooth 30Hz DRO updates while JOG tab is open
      if (Array.isArray(st.pos_work) && Array.isArray(st.pos_mach)) {
        ['x', 'y', 'z'].forEach((ax, idx) => {
          const wEl = $(`jog-w${ax}`);
          const mEl = $(`jog-m${ax}`);
          if (wEl) wEl.textContent = fmtCoord(st.pos_work[idx]);
          if (mEl) mEl.textContent = fmtCoord(st.pos_mach[idx]);
        });
      }
      const key = `${st.estop}|${st.machine_on}|${st.all_homed}|${(st.homed || []).join(',')}|${st.interp}|${st.wcs}|${st.units}|${st.spindle_dir}|${st.spindle_rpm}|${st.hint || ''}`;
      if (!data || key !== lastStateKey) {
        lastStateKey = key;
        load();
      }
    },
  };
}
