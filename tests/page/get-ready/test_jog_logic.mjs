// node --test tests/page/get-ready/test_jog_logic.mjs : JOG page pure helpers and hold-release safety.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildJogPayload,
  createJog,
  formatBannerState,
  formatStepLabel,
  formatRate,
  HOLD_INTERVAL_MS,
  keyJog,
  isCoolantAllowed,
  isGoHomeAllowed,
  isHomeAllowed,
  isMotionAllowed,
  isSpindleAllowed,
  isZeroAllowed,
  normalizeAxis,
  normalizeDir,
  shouldStopContOnEvent,
} from '../../../page/get-ready/jog.js';

const READY_JOG = {
  units: 'inch',
  ini_units: 'inch',
  wcs: 'G54',
  pos_work: [0, 0, 0],
  pos_mach: [0, 0, 0],
  homed: [true, true, true],
  all_homed: true,
  overtravel: '',
  can_jog: true,
  block_reason: '',
  can_home: true,
  home_reason: '',
  can_spindle_on: true,
  spindle_reason: '',
  spindle_dir: 'STOP',
  spindle_rpm: 0,
  spindle_selector: 'AUTO',
  spindle_brake: 'AUTO',
  coolant_selector: 'AUTO',
  coolant_flood: false,
  coolant_mist: false,
  steps: [0.0001, 0.001, 0.01, 0.1, 1.0],
  rates: [
    { id: 'slow', label: 'SLOW', vel_ips: 0.05 },
    { id: 'med', label: 'MED', vel_ips: 0.2 },
    { id: 'fast', label: 'FAST', vel_ips: 0.6 },
    { id: 'rapid', label: 'RAPID', vel_ips: 1.0 },
  ],
};

test('normalizeAxis and normalizeDir validate axis/direction inputs', () => {
  assert.equal(normalizeAxis('x'), 'X');
  assert.equal(normalizeAxis(' 1 '), 'Y');
  assert.equal(normalizeAxis(2), 'Z');
  assert.equal(normalizeAxis(3), null);
  assert.equal(normalizeAxis('A'), null);
  assert.equal(normalizeAxis(true), null);

  assert.equal(normalizeDir('+'), 1);
  assert.equal(normalizeDir('1'), 1);
  assert.equal(normalizeDir(1), 1);
  assert.equal(normalizeDir('-'), -1);
  assert.equal(normalizeDir(-1), -1);
  assert.equal(normalizeDir(0), null);
  assert.equal(normalizeDir('up'), null);
  assert.equal(normalizeDir(false), null);
});

test('formatStepLabel strips floating-point noise and preserves CONT', () => {
  assert.equal(formatStepLabel(0.0001), '0.0001');
  assert.equal(formatStepLabel(0.01), '0.01');
  assert.equal(formatStepLabel(1.0), '1');
  assert.equal(formatStepLabel(10.0), '10');
  assert.equal(formatStepLabel('cont'), 'CONT');
});

test('buildJogPayload validates step, cont_start, cont_stop, zero, home, spindle, coolant', () => {
  assert.deepEqual(
    buildJogPayload('step', { axis: 'x', dir: '+', inc: 0.01, rate: 0.2 }),
    { ok: true, payload: { action: 'step', axis: 'X', dir: 1, inc: 0.01, rate: 0.2 } },
  );
  assert.equal(buildJogPayload('step', { axis: 'X', dir: 1, inc: 0, rate: 0.2 }).ok, false);
  assert.equal(buildJogPayload('step', { axis: 'X', dir: 1, inc: 0.01, rate: 0 }).ok, false);
  assert.equal(buildJogPayload('step', { axis: 'W', dir: 1, inc: 0.01, rate: 0.2 }).ok, false);
  assert.equal(buildJogPayload('step', { axis: 'X', dir: 0, inc: 0.01, rate: 0.2 }).ok, false);

  assert.deepEqual(
    buildJogPayload('cont_start', { axis: 2, dir: -1, rate: 0.6 }),
    { ok: true, payload: { action: 'cont_start', axis: 'Z', dir: -1, rate: 0.6 } },
  );
  assert.equal(buildJogPayload('cont_start', { axis: 'Z', dir: -1, rate: -0.5 }).ok, false);

  // cont_stop never requires rate/inc or axis
  assert.deepEqual(buildJogPayload('cont_stop'), { ok: true, payload: { action: 'cont_stop' } });
  assert.deepEqual(buildJogPayload('cont_stop', { axis: 'y' }), { ok: true, payload: { action: 'cont_stop', axis: 'Y' } });
  assert.equal(buildJogPayload('cont_stop', { axis: 'Q' }).ok, false);

  assert.deepEqual(buildJogPayload('zero_axis', { axis: 'xy' }), { ok: true, payload: { action: 'zero_axis', axis: 'XY' } });
  assert.equal(buildJogPayload('zero_axis', { axis: 'W' }).ok, false);

  assert.deepEqual(buildJogPayload('home'), { ok: true, payload: { action: 'home' } });
  assert.deepEqual(buildJogPayload('spindle', { dir: 'cw' }), { ok: true, payload: { action: 'spindle', dir: 'CW' } });
  assert.deepEqual(buildJogPayload('spindle', { brake: 'off' }), { ok: true, payload: { action: 'spindle', brake: 'OFF' } });
  assert.equal(buildJogPayload('spindle', {}).ok, false);
  assert.deepEqual(buildJogPayload('coolant', { mode: 'man' }), { ok: true, payload: { action: 'coolant', mode: 'MAN' } });
  assert.equal(buildJogPayload('coolant', { mode: 'FLOOD' }).ok, false);
});

test('formatBannerState and gating helpers enforce safety rules across jog, zero, home, spindle and coolant', () => {
  assert.equal(formatBannerState(READY_JOG).badge, 'MOTION READY');
  assert.equal(isMotionAllowed(READY_JOG, 'X', 1).allowed, true);
  assert.equal(isZeroAllowed(READY_JOG).allowed, true);
  assert.equal(isHomeAllowed(READY_JOG).allowed, true);
  assert.equal(isSpindleAllowed(READY_JOG, 'CW').allowed, true);
  assert.equal(isCoolantAllowed(READY_JOG, 'MAN').allowed, true);

  const estopJog = {
    ...READY_JOG,
    can_jog: false,
    block_reason: 'E-STOP is active — release E-STOP and click POWER',
    can_home: false,
    home_reason: 'E-STOP is active — release E-STOP and click POWER',
    can_spindle_on: false,
    spindle_reason: 'E-STOP is active — release E-STOP and click POWER',
  };
  assert.equal(formatBannerState(estopJog).badge, 'E-STOP');
  assert.equal(isMotionAllowed(estopJog, 'X', 1).allowed, false);
  assert.equal(isZeroAllowed(estopJog).allowed, false);
  assert.equal(isHomeAllowed(estopJog).allowed, false);
  assert.equal(isSpindleAllowed(estopJog, 'CW').allowed, false);
  assert.equal(isSpindleAllowed(estopJog, 'OFF').allowed, true);
  assert.equal(isCoolantAllowed(estopJog, 'MAN').allowed, false);
  assert.equal(isCoolantAllowed(estopJog, 'OFF').allowed, true);

  const unhomedJog = {
    ...READY_JOG,
    all_homed: false,
    homed: [false, false, false],
    can_jog: false,
    block_reason: 'Axes not homed (X, Y, Z) — click HOME first',
    can_home: true,
    home_reason: '',
    can_spindle_on: true,
    spindle_reason: '',
  };
  assert.equal(formatBannerState(unhomedJog).badge, 'NOT HOMED');
  assert.equal(isMotionAllowed(unhomedJog, 'X', 1).allowed, false);
  assert.equal(isZeroAllowed(unhomedJog).allowed, false);
  assert.equal(isHomeAllowed(unhomedJog).allowed, true);
  assert.equal(isSpindleAllowed(unhomedJog, 'CCW').allowed, true);

  const overtravelJog = { ...READY_JOG, overtravel: 'X+' };
  assert.equal(formatBannerState(overtravelJog).badge, 'LIMIT X+');
  assert.equal(isMotionAllowed(overtravelJog, 'X', 1).allowed, false);
  assert.equal(isMotionAllowed(overtravelJog, 'X', -1).allowed, true);
  assert.equal(isMotionAllowed(overtravelJog, 'Y', 1).allowed, true);
});

test('shouldStopContOnEvent triggers on all release, cancel, leave, blur, visibility, and Escape events', () => {
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture', 'blur', 'pagehide', 'deactivated']) {
    assert.equal(shouldStopContOnEvent(ev, { hasActiveCont: true }), true, ev);
    assert.equal(shouldStopContOnEvent(ev, { hasActiveCont: false }), false, `${ev} idle`);
  }
  assert.equal(shouldStopContOnEvent('visibilitychange', { hasActiveCont: true, hidden: true }), true);
  assert.equal(shouldStopContOnEvent('visibilitychange', { hasActiveCont: true, hidden: false }), false);
  assert.equal(shouldStopContOnEvent('keydown', { hasActiveCont: true, key: 'Escape' }), true);
  assert.equal(shouldStopContOnEvent('keydown', { hasActiveCont: false, key: 'Escape', force: true }), true);
  assert.equal(shouldStopContOnEvent('keydown', { hasActiveCont: true, key: 'Enter' }), false);
});

function makeDomHarness() {
  const elements = new Map();
  const winListeners = {};
  const docListeners = {};

  function makeEl(tag = 'div', attrs = {}) {
    const listeners = {};
    const children = [];
    const classes = new Set();
    const el = {
      tagName: tag.toUpperCase(),
      dataset: { ...attrs },
      children,
      disabled: false,
      title: '',
      _text: '',
      className: '',
      classList: {
        add: (...cs) => cs.forEach((c) => classes.add(c)),
        remove: (...cs) => cs.forEach((c) => classes.delete(c)),
        toggle: (c, force) => {
          const on = force !== undefined ? Boolean(force) : !classes.has(c);
          if (on) classes.add(c);
          else classes.delete(c);
          return on;
        },
        contains: (c) => classes.has(c),
      },
      get textContent() { return this._text; },
      set textContent(v) {
        this._text = String(v);
        if (v === '') children.length = 0;
      },
      appendChild(c) { children.push(c); return c; },
      addEventListener(name, fn) { (listeners[name] ||= []).push(fn); },
      dispatch(name, ev = {}) {
        const event = { preventDefault() {}, ...ev, currentTarget: el };
        if (name === 'click' && typeof el.onclick === 'function') el.onclick(event);
        for (const fn of listeners[name] || []) fn(event);
      },
    };
    return el;
  }

  for (const id of [
    'jog-wcs', 'jog-units', 'jog-inc-unit', 'jog-ready', 'jog-banner',
    'jog-state-badge', 'jog-reason', 'jog-wx', 'jog-mx', 'jog-sx',
    'jog-wy', 'jog-my', 'jog-sy', 'jog-wz', 'jog-mz', 'jog-sz',
    'jog-steps', 'jog-rates', 'jog-pad-mode', 'jog-stop-btn',
    'jog-home-all', 'jog-go-home', 'jog-spdl-stat', 'jog-cool-stat',
  ]) {
    elements.set(id, makeEl(id.includes('btn') || id.includes('home') ? 'button' : 'div'));
  }

  const padBtns = [
    ['X', '-1'], ['X', '1'], ['Y', '-1'], ['Y', '1'], ['Z', '-1'], ['Z', '1'],
  ].map(([axis, dir]) => makeEl('button', { axis, dir }));
  const zeroBtns = ['X', 'Y', 'Z', 'XY'].map((zeroAxis) => makeEl('button', { zeroAxis }));
  const spdlBtns = ['CW', 'CCW', 'OFF', 'AUTO'].map((spdl) => makeEl('button', { spdl }));
  const brkBtns = ['AUTO', 'OFF'].map((brake) => makeEl('button', { brake }));
  const coolBtns = ['OFF', 'MAN', 'AUTO'].map((cool) => makeEl('button', { cool }));

  const doc = {
    hidden: false,
    getElementById: (id) => elements.get(id) || null,
    createElement: (tag) => makeEl(tag),
    querySelectorAll: (sel) => {
      if (sel === '#jog-pad .jog-btn') return padBtns;
      if (sel === '[data-zero-axis]') return zeroBtns;
      if (sel === '#jog-spdl-dir button[data-spdl]') return spdlBtns;
      if (sel === '#jog-spdl-brk button[data-brake]') return brkBtns;
      if (sel === '#jog-cool-mode button[data-cool]') return coolBtns;
      return [];
    },
    addEventListener: (name, fn) => { (docListeners[name] ||= []).push(fn); },
    dispatch: (name, ev = {}) => {
      const event = { preventDefault() {}, ...ev };
      for (const fn of docListeners[name] || []) fn(event);
    },
  };
  const win = {
    addEventListener: (name, fn) => { (winListeners[name] ||= []).push(fn); },
    dispatch: (name, ev = {}) => {
      const event = { preventDefault() {}, ...ev };
      for (const fn of winListeners[name] || []) fn(event);
    },
  };

  return { elements, padBtns, zeroBtns, spdlBtns, brkBtns, coolBtns, doc, win };
}

test('createJog controller: step triggers once per press and CONT stops on all safety events even under E-STOP', async () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevFetch = globalThis.fetch;

  const h = makeDomHarness();
  let curJog = { ...READY_JOG };
  const calls = [];
  let holdContStartResolve = null;

  globalThis.document = h.doc;
  globalThis.window = h.win;
  globalThis.fetch = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ url, body });
    if (body && body.action === 'cont_start' && holdContStartResolve) {
      await new Promise((resolve) => { holdContStartResolve = resolve; });
    }
    return {
      json: async () => (body ? { ok: true, message: 'ok', jog: curJog } : curJog),
    };
  };

  try {
    const toasts = [];
    const jog = createJog({
      toast: (m) => toasts.push(m),
      info: () => {},
      getState: () => null,
      active: () => true,
    });
    await jog.load();

    // 1. Step mode: pointerdown + pointerup + click on X+ must send exactly ONE step request
    const xPlus = h.padBtns.find((b) => b.dataset.axis === 'X' && b.dataset.dir === '1');
    calls.length = 0;
    xPlus.dispatch('pointerdown', { pointerType: 'mouse', button: 0 });
    xPlus.dispatch('pointerup');
    xPlus.dispatch('click');
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].body, { action: 'step', axis: 'X', dir: 1, inc: 0.01, rate: 0.2 });

    // 2. Switch to CONT mode and verify pointerdown -> cont_start, pointerleave -> cont_stop, click -> NO step
    const contBtn = h.elements.get('jog-steps').children.find((b) => b.dataset.inc === 'cont');
    contBtn.dispatch('click');
    calls.length = 0;
    xPlus.dispatch('pointerdown', { pointerType: 'mouse', button: 0 });
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].body, { action: 'cont_start', axis: 'X', dir: 1, rate: 0.2 });
    xPlus.dispatch('pointerleave');
    xPlus.dispatch('click');
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[1].body, { action: 'cont_stop', axis: 'X' });

    // 3. Window blur under E-STOP (!can_jog) MUST still send cont_stop unconditionally!
    calls.length = 0;
    xPlus.dispatch('pointerdown', { pointerType: 'mouse', button: 0 });
    await new Promise((r) => setTimeout(r, 0));
    curJog = { ...READY_JOG, can_jog: false, block_reason: 'E-STOP is active' };
    h.win.dispatch('blur');
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(calls[1].body.action, 'cont_stop');

    // 4. Visibility hidden and Escape key also trigger cont_stop
    curJog = { ...READY_JOG };
    await jog.load();
    calls.length = 0;
    xPlus.dispatch('pointerdown', { pointerType: 'mouse', button: 0 });
    await new Promise((r) => setTimeout(r, 0));
    h.doc.hidden = true;
    h.doc.dispatch('visibilitychange');
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(calls[1].body.action, 'cont_stop');
    h.doc.hidden = false;

    // 5. Release BEFORE cont_start fetch settles still fires cont_stop after cont_start resolves
    calls.length = 0;
    let releaseFetch = null;
    holdContStartResolve = () => {};
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url, init = {}) => {
      const body = init.body ? JSON.parse(init.body) : null;
      calls.push({ url, body });
      if (body && body.action === 'cont_start') {
        await new Promise((r) => { releaseFetch = r; });
      }
      return { json: async () => ({ ok: true, message: 'ok', jog: curJog }) };
    };
    xPlus.dispatch('pointerdown', { pointerType: 'mouse', button: 0 });
    h.win.dispatch('pointercancel');
    releaseFetch();
    await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(calls.map((c) => c.body.action), ['cont_start', 'cont_stop', 'cont_stop']);
    globalThis.fetch = origFetch;
    holdContStartResolve = null;

    // 6. stopAll() while activeCont is held (e.g. leaving JOG tab) sends cont_stop; stopAll(true) forces stop even when idle
    calls.length = 0;
    xPlus.dispatch('pointerdown', { pointerType: 'mouse', button: 0 });
    await new Promise((r) => setTimeout(r, 0));
    jog.stopAll();
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(calls.map((c) => c.body.action), ['cont_start', 'cont_stop']);

    calls.length = 0;
    jog.stopAll(true);
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(calls.map((c) => c.body), [{ action: 'cont_stop' }]);

    // 7. Zero, Home, Spindle, Coolant buttons send expected payloads and respect disabled gates
    calls.length = 0;
    for (const btn of [h.zeroBtns[0], h.elements.get('jog-home-all'), h.spdlBtns[0], h.brkBtns[1], h.coolBtns[1]]) {
      btn.dispatch('click');
      await new Promise((r) => setTimeout(r, 0));
    }
    assert.deepEqual(
      calls.map((c) => c.body),
      [
        { action: 'zero_axis', axis: 'X' },
        { action: 'home' },
        { action: 'spindle', dir: 'CW' },
        { action: 'spindle', brake: 'OFF' },
        { action: 'coolant', mode: 'MAN' },
      ],
    );

    // Unhomed state disables jog & zero, keeps home_all & spindle CW enabled
    curJog = {
      ...READY_JOG,
      all_homed: false,
      homed: [false, false, false],
      can_jog: false,
      block_reason: 'Axes not homed (X, Y, Z) — click HOME first',
      can_home: true,
      can_spindle_on: true,
    };
    await jog.load();
    assert.equal(xPlus.disabled, true);
    assert.equal(h.zeroBtns[0].disabled, true);
    assert.equal(h.elements.get('jog-home-all').disabled, false);
    assert.equal(h.spdlBtns[0].disabled, false);
    assert.equal(toasts.length, 0);
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.fetch = prevFetch;
  }
});

test('GO HOME: payload, gate and banner', () => {
  assert.deepEqual(buildJogPayload('go_home'), { ok: true, payload: { action: 'go_home' } });
  const ready = { can_jog: true, block_reason: '', going_home: false };
  assert.deepEqual(isGoHomeAllowed(ready), { allowed: true, reason: '' });
  assert.equal(isGoHomeAllowed(null).allowed, false);
  const unhomed = { can_jog: false, block_reason: 'Axes not homed (X) — click HOME first' };
  assert.deepEqual(isGoHomeAllowed(unhomed), { allowed: false, reason: unhomed.block_reason });
  const going = { can_jog: false, block_reason: 'Cannot jog while machine is reading — RESET first', going_home: true };
  assert.equal(isGoHomeAllowed(going).allowed, false);
  const b = formatBannerState(going);
  assert.equal(b.badge, 'GOING HOME');
  assert.match(b.detail, /Z up first.*STOP JOG/);
});

test('keyJog and formatRate', () => {
  assert.deepEqual(keyJog('ArrowLeft'), { axis: 'X', dir: -1 });
  assert.deepEqual(keyJog('ArrowUp'), { axis: 'Y', dir: 1 });
  assert.deepEqual(keyJog('PageDown'), { axis: 'Z', dir: -1 });
  assert.equal(keyJog('a'), null);
  assert.equal(formatRate(0.05), '3');
  assert.equal(formatRate(0.2), '12');
  assert.equal(formatRate(1.5), '90');
  assert.equal(formatRate(0), '');
  assert.deepEqual(buildJogPayload('cont_hold', { axis: 'z' }), { ok: true, payload: { action: 'cont_hold', axis: 'Z' } });
  assert.equal(buildJogPayload('cont_hold', {}).ok, false);
});

test('held CONT jog sends cont_hold heartbeats until release; a refused heartbeat stops it; keys jog', async () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevFetch = globalThis.fetch;
  const h = makeDomHarness();
  const calls = [];
  let holdReply = { ok: true, held: true };
  globalThis.document = h.doc;
  globalThis.window = h.win;
  globalThis.fetch = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push(body);
    if (body && body.action === 'cont_hold') return { json: async () => holdReply };
    return { json: async () => (body ? { ok: true, message: 'ok', jog: READY_JOG } : READY_JOG) };
  };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    const toasts = [];
    const jog = createJog({ toast: (m) => toasts.push(m), info: () => {}, getState: () => null, active: () => true });
    await jog.load();
    h.elements.get('jog-steps').children.find((b) => b.dataset.inc === 'cont').dispatch('click');
    const zMinus = h.padBtns.find((b) => b.dataset.axis === 'Z' && b.dataset.dir === '-1');

    // 1. held: heartbeats every HOLD_INTERVAL_MS
    calls.length = 0;
    zMinus.dispatch('pointerdown', { pointerType: 'touch' });
    await wait(HOLD_INTERVAL_MS * 3.5);
    const holds = calls.filter((c) => c && c.action === 'cont_hold');
    assert.ok(holds.length >= 2, `expected heartbeats, got ${holds.length}`);
    assert.deepEqual(holds[0], { action: 'cont_hold', axis: 'Z' });
    assert.equal(h.elements.get('jog-stop-btn').classList.contains('live'), true);
    // 2. released: cont_stop, and the heartbeats stop
    zMinus.dispatch('pointerup');
    await wait(0);
    const n = calls.length;
    assert.deepEqual(calls[n - 1], { action: 'cont_stop', axis: 'Z' });
    await wait(HOLD_INTERVAL_MS * 2.5);
    assert.equal(calls.length, n);
    assert.equal(h.elements.get('jog-stop-btn').classList.contains('live'), false);

    // 3. the service says the jog is no longer running: the page stops too and says why
    holdReply = { ok: false, held: false, message: 'Jog Z is not running (stopped by the service)' };
    zMinus.dispatch('pointerdown', { pointerType: 'touch' });
    await wait(HOLD_INTERVAL_MS * 2.5);
    assert.ok(toasts.some((t) => /not running/.test(t)));
    assert.equal(zMinus.classList.contains('jog-active'), false);
    const m = calls.length;
    await wait(HOLD_INTERVAL_MS * 2.5);
    assert.equal(calls.length, m);
    holdReply = { ok: true, held: true };

    // 4. keyboard: in CONT a held arrow jogs until keyup; key repeat sends nothing new
    calls.length = 0;
    h.doc.dispatch('keydown', { key: 'ArrowRight' });
    h.doc.dispatch('keydown', { key: 'ArrowRight', repeat: true });
    await wait(0);
    assert.deepEqual(calls[0], { action: 'cont_start', axis: 'X', dir: 1, rate: 0.2 });
    h.doc.dispatch('keyup', { key: 'ArrowRight' });
    await wait(0);
    assert.deepEqual(calls.filter((c) => c.action !== 'cont_hold').map((c) => c.action), ['cont_start', 'cont_stop']);
    // in STEP mode a key press is one step; typing in a field never jogs
    h.elements.get('jog-steps').children.find((b) => b.dataset.inc === '0.1').dispatch('click');
    calls.length = 0;
    h.doc.dispatch('keydown', { key: 'PageUp' });
    await wait(0);
    assert.deepEqual(calls, [{ action: 'step', axis: 'Z', dir: 1, inc: 0.1, rate: 0.2 }]);
    calls.length = 0;
    h.doc.dispatch('keydown', { key: 'ArrowUp', target: { tagName: 'INPUT' } });
    await wait(0);
    assert.equal(calls.length, 0);
    jog.stopAll();
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.fetch = prevFetch;
  }
});
