// FINISH is a visual comparison. These settings never go to the machine.
import { createToothView } from './tooth_view.js';

export const DEFAULT_FLUTES = 2;
export const HELIX_DEG = 30;

// Edge wear in µm for a flat tool without its own setting. The page's markup sets it (the selected
// option), so a build can start with other comparison settings (online-copy/build.py does).
let defaultWear = 0;
export const setDefaultWear = um => { defaultWear = um; };
export const wearUm = (settings, profile) =>
  (profile?.shape || 'flat') === 'flat' ? settings?.wear ?? defaultWear : 0;

// SIM START can reload the same path under a different title or source line
// numbering. Keep the camera and comparisons only for the same simulated job.
export function sameSimulation(a, b) {
  const old = a?.result?.segments, next = b?.result?.segments;
  if (!old?.length || old.length !== next?.length) return false;
  const equal = (x, y) => JSON.stringify(x) === JSON.stringify(y);
  if (!equal(a.tool_profiles, b.tool_profiles) || !equal(a.tool_table, b.tool_table) ||
      !equal(a.workpiece, b.workpiece)) return false;
  const coords = (x, y) => x === y || (x?.length === y?.length && x.every((v, j) => v === y[j]));
  return old.every((s, i) => {
    const t = next[i];
    return s.tool === t.tool && s.type === t.type && s.feed_ipm === t.feed_ipm && s.rpm === t.rpm &&
      coords(s.start, t.start) && coords(s.end, t.end) && coords(s.arc, t.arc) && equal(s.points, t.points);
  });
}

export function cuttingData(segment, profile, settings = {}) {
  const flutes = settings.flutes || profile?.flutes || DEFAULT_FLUTES;
  const feed = segment.feed_ipm * (settings.feed ?? 1);
  const rpm = segment.rpm * (settings.speed ?? 1);
  if (segment.type !== 'feed' || !(feed > 0) || !rpm || !Number.isFinite(feed + rpm)
      || !Number.isInteger(flutes) || flutes < 1 || flutes > 12 || profile?.shape === 'tslot') return null;
  return { feed, rpm, flutes, pitch: feed / (Math.abs(rpm) * flutes) };
}

// Use the length around the helix, not the length of its display chord.
export function travel(a, b, arc) {
  let xy = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (arc?.[2] > 0) {
    const [x, y, radius] = arc;
    const ax = a[0] - x, ay = a[1] - y, bx = b[0] - x, by = b[1] - y;
    xy = radius * Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by));
  }
  return Math.hypot(xy, b[2] - a[2]);
}

// One texel per swept piece. Keep fractional tooth phase in double precision
// until upload, so thousands of turns don't erase detail at the end of a job.
export function finishData(src, inst, overrides, scale) {
  const data = new Float32Array(Math.max(1, Math.ceil(inst.count / 1024)) * 1024 * 4);
  let phase = 0, previous = null;
  src.segments.forEach((s, k) => {
    if (!s || inst.first[k] === inst.first[k + 1]) { previous = null; return; }
    const cut = cuttingData(s, src.toolProfiles?.[s.tool], overrides.get(s.tool));
    if (!cut) { previous = null; return; }
    const pts = s.points?.length >= 2 ? s.points : [s.start, s.end];
    if (!previous || previous.tool !== s.tool || travel(previous.end, pts[0]) > 1e-6) phase = 0;
    const rate = Math.sign(cut.rpm) / (cut.pitch * scale);
    for (let j = 0; j < pts.length - 1; j++) {
      data.set([phase, rate, cut.flutes, cut.pitch], (inst.first[k] + j) * 4);
      phase += rate * travel(pts[j], pts[j + 1], pts.length === 2 ? s.arc : null);
      phase -= Math.floor(phase);
    }
    previous = { tool: s.tool, end: pts[pts.length - 1] };
  });
  return data;
}

export function createFinishControls(painter, redraw) {
  const el = id => document.getElementById('finish-' + id);
  const tool = el('tool'), count = el('flutes'), feed = el('feed'), speed = el('rpm');
  const scale = el('scale'), spin = el('spin'), info = el('info'), clear = el('clear');
  const pitch = el('pitch'), dish = el('dish'), cutter = el('cutter');
  const wear = el('wear'), peaks = el('peaks');
  const initial = box => [...box.options].find(o => o.defaultSelected)?.value ?? box.options[0].value;
  const startWear = Number(initial(wear)), startScale = initial(scale), startSpin = initial(spin);
  setDefaultWear(startWear);
  let geometry = false;
  const overrides = new Map(), samples = new Map();
  let src = null, live = null, simActive = false, held = false;
  for (let i = 1; i <= 12; i++) count.add(new Option(String(i), String(i)));
  for (const box of [feed, speed]) {
    for (const pct of [50, 75, 100, 125, 150, 200]) box.add(new Option(pct + '%', String(pct / 100)));
  }
  const profile = t => src?.toolProfiles?.[t];
  const flutes = t => overrides.get(t)?.flutes || profile(t)?.flutes || DEFAULT_FLUTES;
  const tooth = el('tooth');
  const wall = createToothView(s => cuttingData(s, profile(s.tool), overrides.get(s.tool)), HELIX_DEG, show);
  let inspecting = false;
  function inspect(on) {
    inspecting = on;
    document.getElementById('display').classList.toggle('tooth-open', on);
    tooth.classList.toggle('on', on);
    tooth.setAttribute('aria-pressed', String(on));
    tooth.textContent = on ? 'BACK TO PART' : 'TOOTH CUT';
    document.getElementById('tooth-view').hidden = !on;
    document.getElementById('tooth-path').hidden = !on;
    scale.parentElement.hidden = spin.parentElement.hidden = on || geometry;
    if (on) {
      wall.show(src, Number(tool.value), live);
      wall.run(true);
    } else {
      wall.close();
      if (live && samples.has(live.tool)) tool.value = String(live.tool);
    }
    show();
  }
  tooth.disabled = true;
  tooth.onclick = () => inspect(!inspecting);
  function show() {
    const t = Number(tool.value), settings = overrides.get(t) || {};
    const current = inspecting ? wall.selected : live?.tool === t ? live : samples.get(t);
    const cut = current && cuttingData(current, profile(t), settings);
    count.value = String(flutes(t));
    feed.value = String(settings.feed ?? 1);
    speed.value = String(settings.speed ?? 1);
    wear.value = String(wearUm(settings, profile(t)));
    wear.disabled = !painter.exact || !samples.has(t) || (profile(t)?.shape || 'flat') !== 'flat';
    wear.classList.toggle('changed', settings.wear !== undefined);
    count.classList.toggle('changed', !!settings.flutes);
    feed.classList.toggle('changed', feed.value !== '1');
    speed.classList.toggle('changed', speed.value !== '1');
    clear.disabled = overrides.size === 0 && scale.value === startScale && spin.value === startSpin &&
      pitch.value === '1' && dish.value === '0' && cutter.value === '1' && peaks.classList.contains('on');
    const fmt = n => Number(n.toFixed(3));
    const rpm = (current?.rpm || 0) * (settings.speed ?? 1);
    const spindle = fmt(Math.abs(rpm)) + ' RPM ' + (rpm < 0 ? 'CCW' : 'CW');
    const summary = cut
      ? 'F' + fmt(cut.feed) + ' · ' + spindle + ' · ' + cut.pitch.toFixed(5) + ' in/tooth'
      : current?.type === 'rapid' ? 'RAPID · ' + (rpm ? spindle : 'Spindle stopped')
        : (profile(t)?.shape === 'tslot' ? 'Undercut finish unavailable' : 'No programmed feed or running RPM');
    const supported = cut && current.start[2] === current.end[2] &&
      !['drill','chamfer'].includes(profile(t)?.shape);
    const detail = geometry ? (!supported ? 'HD sweep · ' + summary : pitch.value !== '1'
      ? 'Enlarged · ' + (cut.pitch*Number(pitch.value)).toFixed(5) + ' in/tooth · ' + summary
      : summary) : summary;
    info.textContent = detail;
    info.title = detail + ' — ' + (inspecting ? 'selected pass' : current === live ? 'current move' : 'representative pass') +
      '. Feed in inches/min. Visual estimate only. Changes here do not affect the program.';
    count.title = (profile(t)?.flutes ? 'Tool table: ' + profile(t).flutes : 'Assumed: 2') +
      ' flutes. Set the saved value in TOOLS.';
  }
  function labels() {
    for (const option of tool.options) {
      const t = Number(option.value);
      option.text = 'T' + t + ' ' + (profile(t)?.shape || 'flat').toUpperCase() + (overrides.has(t) ? ' *' : '');
    }
  }
  function apply() {
    if (!src) return;
    if (inspecting) wall.show(src, Number(tool.value), live);
    labels();
    show();
    upload();
    redraw();
  }
  function syncSpin() { painter.spin(Number(geometry ? cutter.value : spin.value), simActive, held); }
  function setPeaks(on) {
    peaks.classList.toggle('on',on);
    peaks.setAttribute('aria-pressed',String(on));
    painter.setPeaks(on);
  }
  peaks.onclick = () => { setPeaks(!peaks.classList.contains('on')); show(); redraw(); };
  function upload() {
    pitch.classList.toggle('changed', pitch.value !== '1');
    dish.classList.toggle('changed', dish.value !== '0');
    painter.setFinish(src, overrides, Number(geometry ? pitch.value : scale.value), geometry ? +dish.value : null);
    syncSpin();
  }
  tool.onchange = () => {
    if (inspecting) wall.show(src, Number(tool.value), live);
    show();
  };
  scale.onchange = pitch.onchange = dish.onchange = apply;
  spin.onchange = cutter.onchange = () => { syncSpin(); show(); redraw(); };
  clear.onclick = () => {
    overrides.clear();
    scale.value = startScale;
    spin.value = startSpin;
    pitch.value = cutter.value = '1';
    dish.value = '0';
    setPeaks(true);
    apply();
  };
  count.onchange = feed.onchange = speed.onchange = wear.onchange = () => {
    const t = Number(tool.value), setting = {};
    if (+count.value !== (profile(t)?.flutes || DEFAULT_FLUTES)) setting.flutes = +count.value;
    if (+feed.value !== 1) setting.feed = +feed.value;
    if (+speed.value !== 1) setting.speed = +speed.value;
    if (!wear.disabled && +wear.value !== startWear) setting.wear = +wear.value;
    if (Object.keys(setting).length) overrides.set(t, setting);
    else overrides.delete(t);
    apply();
  };
  return {
    flutes,
    closeWall() { if (inspecting) inspect(false); },
    set(source, useGeometry = false) {
      geometry = useGeometry;
      el('bar').classList.toggle('flute-controls',geometry);
      peaks.hidden = !geometry;
      peaks.disabled = !painter.exact;
      for (const box of [pitch,dish,cutter,wear]) box.parentElement.hidden = !geometry;
      scale.parentElement.hidden = spin.parentElement.hidden = geometry || inspecting;
      tooth.hidden = geometry;
      if (inspecting && (source.key !== src?.key || !painter.exact)) inspect(false);
      if (source.key !== src?.key) overrides.clear();
      src = source;
      live = null;
      samples.clear();
      const previous = tool.value;
      tool.replaceChildren();
      for (const s of src.segments) {
        if (s.type !== 'feed') continue;
        const old = samples.get(s.tool);
        // Prefer a lateral pass to the initial plunge for the idle readout.
        if (!old || (!old.feed_ipm && s.feed_ipm) ||
            (old.start[0] === old.end[0] && old.start[1] === old.end[1] && s.feed_ipm)) samples.set(s.tool, s);
      }
      for (const t of samples.keys()) tool.add(new Option('', String(t)));
      if (previous && samples.has(+previous)) tool.value = previous;
      for (const box of [tool, count, feed, speed, scale, tooth, pitch, dish, cutter]) box.disabled = !samples.size || !painter.exact;
      if (inspecting) wall.show(src, Number(tool.value), live);
      labels();
      show();
      if (!painter.exact) info.textContent = 'Finish unavailable · HD map';
      else upload();
    },
    follow(index, sim, paused) {
      const spinChanged = simActive !== sim || held !== paused;
      simActive = sim;
      held = paused;
      syncSpin();
      if (spinChanged) redraw();
      const s = src?.segments[index];
      if (inspecting) { live = s; return; }
      if (s === live) return;
      if (s && s.tool !== live?.tool && samples.has(s.tool)) tool.value = String(s.tool);
      live = s;
      show();
    },
  };
}
