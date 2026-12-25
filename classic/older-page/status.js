// status.js - STATUS page: servo drives, machine state, axis limits, CAN/PLC telemetry, and faults.

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function axisLimitSummary(lim) {
  if (lim.overtravel) return { text: 'OVERTRAVEL', cls: 'warn' };
  if (lim.near_limit) return { text: 'NEAR LIMIT', cls: 'amber' };
  if (!lim.homed) return { text: 'UNHOMED', cls: 'amber' };
  return { text: 'OK', cls: 'ok' };
}

export function formatCanSummary(can) {
  if (!can || !can.interface || can.interface === 'none') {
    return 'CAN: not attached (direct software console)';
  }
  const nodes = (can.nodes_present || []).length ? ` · nodes ${can.nodes_present.join(',')}` : '';
  return `CAN ${can.interface}: ${can.connected ? 'LINK UP' : 'IDLE'} · RX ${can.rx_frames || 0} / TX ${can.tx_frames || 0}${nodes}`;
}

const num = (v, d) => (v === null || v === undefined || Number.isNaN(Number(v)) ? '--' : Number(v).toFixed(d));

// SERVO DRIVES card. The data is /api/status "drives" (drive_status.py). mode: 'ok' drives read
// from HAL, 'demo' mock machine, 'detached' HAL cannot be read, 'absent' a config with no drives.
export function busSummary(d) {
  if (!d || d.mode !== 'ok' || !d.bus) return { text: '', cls: '' };
  const b = d.bus;
  const n = b.slaves_responding ?? '?';
  if (b.all_op) return { text: `BUS IN OP · ${n}/${b.expected} DRIVES`, cls: 'ok' };
  if (b.link_up === false) return { text: 'BUS: NO LINK', cls: 'bad' };
  return { text: `BUS NOT IN OP · ${n}/${b.expected} DRIVES`, cls: 'bad' };
}

export function driveStateSummary(a) {
  if (a.online === false) return { text: 'OFFLINE', cls: 'warn' };
  if (a.state === 6 || a.state === 7 || a.fault) return { text: 'FAULT', cls: 'warn' };
  if (a.op === false) return { text: 'NOT IN OP', cls: 'warn' };
  if (a.enabled) return { text: 'ENABLED', cls: 'ok' };
  return { text: 'OFF', cls: 'amber' };
}

// The alarm column: the drive's present code first, then what stopped the last POWER.
export function driveAlarmText(a) {
  const lim = (a.neg_limit ? ' · NEG LIMIT INPUT' : '') + (a.pos_limit ? ' · POS LIMIT INPUT' : '');
  if (a.error) return `${a.error.text} (${a.error.hex})${lim}`;
  const ev = a.last_power;
  if (ev) {
    const why = ev.error ? `${ev.error.text} (${ev.error.hex})` : 'no error code';
    return (ev.kind === 'did_not_enable' ? `did not enable at the last POWER: ${why}` : `dropped out: ${why}`) + lim;
  }
  if (a.state === 6 || a.state === 7) return `fault, no error code: read the AL number on the drive display${lim}`;
  return (a.warning ? 'warning bit set, no error code' : 'no alarm') + lim;
}

export function driveTorqueText(a) {
  return `${num(a.torque_pct, 0)} % · peak ${num(a.torque_peak_pct, 0)} %`;
}

// following error in machine units: the drive's own (60F4h) and its peak, then LinuxCNC's and its limit
export function driveFerrText(a) {
  return `${num(a.ferr_drive, 4)} · peak ${num(a.ferr_peak, 4)} · LCNC ${num(a.ferr, 4)} / ${num(a.ferr_lim, 3)}`;
}

export function createStatus(ctx) {
  let data = null;
  let lastRefresh = 0;
  let loading = false;

  async function load() {
    if (loading) return;
    loading = true;
    lastRefresh = performance.now();
    try {
      const r = await fetch('/api/status');
      data = await r.json();
      lastRefresh = performance.now();
      render();
    } catch (_e) {
      // ignore transient abort or network hiccup on tab switch
    } finally {
      loading = false;
    }
  }

  function render() {
    if (!data) return;
    const link = $('st-link');
    link.textContent = data.connected ? `${data.backend.toUpperCase()} · ONLINE` : `${data.backend.toUpperCase()} · OFFLINE`;
    link.className = 'pill ' + (data.connected ? 'ok' : 'bad');

    renderDrives(data.drives);

    const errs = data.errors || [];
    const fp = $('st-faults-pill');
    fp.textContent = `${errs.length} FAULT${errs.length === 1 ? '' : 'S'}`;
    fp.className = 'pill ' + (errs.length ? 'bad' : 'ok');
    $('st-clear-err').disabled = !errs.length && !data.notice;

    const kv = [
      ['TASK / INTERP', `${data.task_mode} / ${data.interp_state}${data.paused ? ' (HELD)' : ''}`],
      ['SERVO RATE', `${data.servo_per_s || 0} Hz`],
      ['TEST / INHIBIT', `${data.test_mode} · ${data.prog_inhibit}`],
      ['SWITCHES', `M01 ${data.optional_stop ? 'ON' : 'OFF'} · / ${data.block_delete ? 'ON' : 'OFF'} · S.BLK ${data.single_block ? 'ON' : 'OFF'}`],
      ['SPINDLE / BRAKE', `${data.spindle_dir} ${data.spindle_rpm} RPM · SEL ${data.spindle_selector} · BRK ${data.spindle_brake}`],
      ['COOLANT', `SEL ${data.coolant_selector}${data.coolant_flood ? ' · FLOOD' : ''}${data.coolant_mist ? ' · MIST' : ''}`],
      ['TOOL / Z-OFF', `T${data.tool_in_spindle} · Z ${(data.tool_offset?.[2] ?? 0).toFixed(4)} (${data.units})`],
      ['WCS / PROGRAM', `${data.wcs} · ${data.program_file || '(none)'}${data.exec_line ? ` @ L${data.exec_line}` : ''}`],
    ];
    $('st-kv-machine').innerHTML = kv
      .map(([k, v]) => `<div class="kv-row"><span class="k">${esc(k)}</span><span class="v" title="${esc(v)}">${esc(v)}</span></div>`)
      .join('');

    const axBox = $('st-axes');
    axBox.innerHTML = `<div class="ax-hdr"><span>AX</span><span>MACH POS</span><span>SOFT LIMITS</span><span>STATE</span></div>`
      + (data.limits || []).map((l) => {
        const st = axisLimitSummary(l);
        return `<div class="ax-row">`
          + `<span class="ax-n">${esc(l.axis)}</span>`
          + `<span class="ax-p">${Number(l.pos).toFixed(4)}</span>`
          + `<span class="ax-r">[${Number(l.min).toFixed(2)}, ${Number(l.max).toFixed(2)}]</span>`
          + `<span class="kind st-${st.cls}">${esc(st.text)}</span>`
          + `</div>`;
      }).join('');

    $('st-modals').innerHTML = (data.modals || []).map((m) => `<span class="chip">${esc(m)}</span>`).join('')
      || '<span class="dim">No active modals</span>';
    $('st-can').textContent = formatCanSummary(data.can);

    const plc = $('st-plc-log');
    const logs = data.plc_log || [];
    $('st-clear-log').disabled = !logs.length;
    plc.innerHTML = logs.length
      ? [...logs].reverse().map((ln) => `<li>${esc(ln)}</li>`).join('')
      : '<li class="dim">PLC log is empty.</li>';

    $('st-notice').textContent = data.notice ? `Notice: ${data.notice}` : 'No active operator notice.';
    const el = $('st-err-list');
    el.innerHTML = errs.length
      ? [...errs].reverse().map((e) => `<li class="err">${esc(e)}</li>`).join('')
      : '<li class="ok">No active faults.</li>';
  }

  function renderDrives(d) {
    const card = $('st-drives-card');
    if (!card) return;
    const show = !!d && d.mode !== 'absent';
    card.hidden = !show;
    card.parentElement.classList.toggle('has-drives', show);
    if (!show) return;
    const bus = busSummary(d);
    const pill = $('st-bus');
    pill.hidden = !bus.text;
    pill.textContent = bus.text;
    pill.className = 'pill ' + bus.cls;
    const cause = $('st-estop-cause');
    const lines = d.estop_lines && d.estop_lines.length ? d.estop_lines : (d.estop_cause ? [d.estop_cause] : []);
    cause.hidden = !lines.length;
    cause.innerHTML = lines.map((ln, i) => `<div>${i ? '' : 'E-STOP: '}${esc(ln)}</div>`).join('');
    const box = $('st-drives');
    if (d.mode !== 'ok') {
      box.innerHTML = `<div class="st-drives-note ${d.mode === 'detached' ? 'bad' : 'dim'}">${esc(d.note || '')}</div>`;
      return;
    }
    box.innerHTML = '<div class="dr-hdr"><span>AX</span><span>DRIVE</span><span>CiA 402 STATE</span><span>ALARM (603Fh)</span>'
      + '<span>TORQUE</span><span>FOLLOWING ERROR</span><span>RPM</span></div>'
      + (d.axes || []).map((a) => {
        const st = driveStateSummary(a);
        const alarm = driveAlarmText(a);
        const tip = a.error && a.error.candidates && a.error.candidates.length > 1 ? `${alarm} · ${a.error.candidates.join(' ')}` : alarm;
        return '<div class="dr-row">'
          + `<span class="ax-n">${esc(a.axis)}</span>`
          + `<span class="kind st-${st.cls}">${esc(st.text)}</span>`
          + `<span class="dr-t">${esc(a.state_name || '')}${a.homed === false ? ' · NOT HOMED' : ''}</span>`
          + `<span class="dr-a${alarm === 'no alarm' ? ' dim' : ' hot'}" title="${esc(tip)}">${esc(alarm)}</span>`
          + `<span class="dr-t">${esc(driveTorqueText(a))}</span>`
          + `<span class="dr-t">${esc(driveFerrText(a))}</span>`
          + `<span class="ax-p">${num(a.rpm, 0)}</span>`
          + '</div>';
      }).join('')
      + `<div class="st-drives-note dim">${esc(d.peak_note || '')} · torque in % of rated · following error in machine units</div>`;
  }

  async function postStatus(action) {
    const r = await fetch('/api/status', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action }),
    });
    const res = await r.json();
    if (!res.ok) ctx.toast(res.message || 'Action failed');
    else ctx.info(res.message);
    if (res.status) { data = res.status; render(); }
  }

  $('st-refresh').onclick = load;
  $('st-clear-err').onclick = () => postStatus('clear_errors');
  $('st-clear-log').onclick = () => postStatus('clear_log');

  return {
    load,
    onState() {
      if (!ctx.active()) return;
      if (!data || performance.now() - lastRefresh >= 500) load();
    },
  };
}
