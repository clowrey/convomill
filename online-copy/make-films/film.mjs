// film.mjs - takes a film of the page a picture at a time, by using it: 3840 x 2160, 60 a second, every picture finished before it is taken, however long that takes. README.md beside it.
//
//   node film.mjs FILM.mjs OUT --url http://127.0.0.1:PORT/ [--chrome FILE] [--gpu intel|software|as-is] [--draft 30] [--last 90] [--profile DIR]
//
// FILM.mjs: one of films/. URL: a demo service of its own in empty folders: what is made is saved there. OUT/frames/000000.png ... , OUT/film.srt, OUT/film.json (chapters, the picture for the
// thumbnail), OUT/state.json (how far it is). Started again it goes through the film without taking pictures up to where it stopped, and on from there.
// --draft N: only every Nth picture, small, into OUT/draft: to look at the film in a minute. (Of a cut every 45th at most: 1 is for flashes.mjs.) --last N: ends after so many new pictures; --first N: begins
// at that one, for a try.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url';
import { installClock, installPointer } from './clock.js';
import { FPS, frames as count, largest, looks, reach, soft, swell, typing, way } from './ease.mjs';
import { paceOf } from './pace.mjs';

export const PAGE = { w: 1600, h: 900, scale: 2.4 };        // laid out as on a 1600 x 900 screen, so that its words can be read in a small window; drawn at 3840 x 2160
const HERE = path.dirname(fileURLToPath(import.meta.url)), sleep = (ms) => new Promise((ok) => setTimeout(ok, ms)), name = (n) => `${String(n).padStart(6, '0')}.png`;
const loud = (text) => console.log(`!!! ${text}`);

/** how many pictures of a film are there without a gap; whatever comes after a gap or was left half written is taken anew */
export function have(folder) { let n = 0; while (fs.existsSync(path.join(folder, name(n))) && fs.statSync(path.join(folder, name(n))).size > 0) n += 1; return n; }
/** the captions as a file for beside the film */
export function srt(says, end) {
  const at = (f) => { const ms = Math.round(f / FPS * 1000), p = (v, n = 2) => String(v).padStart(n, '0'); return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`; };
  return says.map((s, i) => `${i + 1}\n${at(s.at)} --> ${at(Math.min(s.at + 6 * FPS, (says[i + 1] ? says[i + 1].at : end) - 3))}\n${s.text}\n`).join('\n');
}

async function open({ chrome, gpu, profile, draft }) {
  fs.mkdirSync(profile, { recursive: true });
  for (const f of ['DevToolsActivePort', 'SingletonLock', 'SingletonCookie', 'SingletonSocket']) fs.rmSync(path.join(profile, f), { force: true });
  const kinds = { intel: ['--use-gl=angle', '--use-angle=gl-egl', '--ignore-gpu-blocklist'], vulkan: ['--use-gl=angle', '--use-angle=vulkan', '--enable-features=Vulkan', '--ignore-gpu-blocklist'], software: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'], 'as-is': ['--ignore-gpu-blocklist'] };
  const p = spawn(chrome, [`--user-data-dir=${profile}`, '--remote-debugging-port=0', '--headless=new', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--disable-sync', '--disable-background-networking', '--disable-component-update', '--mute-audio', '--lang=en-US',
    '--disable-gpu-watchdog', '--force-color-profile=srgb', '--font-render-hinting=none', '--disable-lcd-text', `--window-size=${PAGE.w},${PAGE.h}`, ...(process.platform === 'linux' ? ['--no-sandbox', '--disable-dev-shm-usage'] : []), ...kinds[gpu], 'about:blank'], { stdio: ['ignore', 'ignore', process.env.CHROME_LOG ? 'inherit' : 'ignore'] });
  let port; for (let i = 0; i < 300 && !port; i += 1) { await sleep(100); try { port = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch { /* not yet */ } }
  if (!port) throw new Error('the browser did not start');
  let t; for (let i = 0; i < 100 && !t; i += 1) { t = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).then((l) => l.find((q) => q.type === 'page')).catch(() => null); if (!t) await sleep(100); }
  if (!t) throw new Error('the browser has no page');
  const s = new WebSocket(t.webSocketDebuggerUrl), calls = new Map(), faults = [], on = new Map();
  await new Promise((ok, no) => { s.onopen = ok; s.onerror = no; });
  let id = 0;
  s.onclose = () => { for (const c of calls.values()) c.no(new Error('the browser is gone')); };
  s.onmessage = (m) => { const q = JSON.parse(m.data); if (q.id) { const c = calls.get(q.id); calls.delete(q.id); if (c) { if (q.error) c.no(new Error(q.error.message)); else c.ok(q.result); } } else if (on.has(q.method)) on.get(q.method)(q.params); else if (q.method === 'Runtime.exceptionThrown') faults.push(String(q.params.exceptionDetails.exception?.description || q.params.exceptionDetails.text).slice(0, 300)); else if (q.method === 'Inspector.targetCrashed') { faults.push('the page crashed'); s.close(); } };
  const send = (method, params = {}) => new Promise((ok, no) => { id += 1; const tid = setTimeout(() => { calls.delete(id); no(new Error(`${method}: no answer in 5 minutes`)); }, 300000); calls.set(id, { ok: (v) => { clearTimeout(tid); ok(v); }, no: (e) => { clearTimeout(tid); no(e); } }); s.send(JSON.stringify({ id, method, params })); });
  const run = async (expression) => { const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(`${r.exceptionDetails.exception?.description || r.exceptionDetails.text} in ${expression.slice(0, 160)}`); return r.result.value; };
  await send('Page.enable'); await send('Runtime.enable'); await send('Inspector.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: PAGE.w, height: PAGE.h, deviceScaleFactor: draft ? 1 : PAGE.scale, mobile: false });
  await send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' }).catch(() => {});
  return { send, run, faults, on, async shut() { try { await Promise.race([send('Browser.close'), sleep(4000)]); } catch { /* gone */ } try { p.kill('SIGKILL'); } catch { /* gone */ } } };
}

/** what a film's script is given */
function stagehand(b, o) {
  const { send, run } = b, say = [], chapters = [], J = JSON.stringify;
  let n = 0, best = -1, rolling = false, cutting = false, was = '', moving = false, fresh = 0;
  const lately = [];
  const mouse = { x: PAGE.w * 0.62, y: PAGE.h * 0.62, press: 0, wave: 0, down: false };
  const point = () => run(`convomillFilm.pointer(${mouse.x},${mouse.y},${mouse.press.toFixed(3)},${mouse.wave.toFixed(3)})`);
  const skipping = () => (o.draft ? n % (cutting ? Math.max(o.draft, 45) : o.draft) !== 0 : n < o.from);
  const took = { page: 0, view: 0, asked: 0, shot: 0, n: 0 }, times = () => ['page', 'view', 'asked', 'shot'].map((k) => `${k} ${Math.round(took[k] / Math.max(1, took.n))}`).join(', ');
  /** the clock goes on by one picture, and it is taken. (The view is drawn once, when all has moved: not in between by the page itself. After
   *  that it draws again what it is asked for: the page takes small pictures of it, as for a quote.) more: what else happens in the page before it, as text */
  async function frame(more = '') {
    if (!rolling) throw new Error('the film has not begun');
    const skip = skipping();
    if (mouse.wave > 0 && mouse.wave < 1) mouse.wave = Math.min(1, mouse.wave + 1 / 24);
    mouse.press += ((mouse.down ? 1 : 0) - mouse.press) * 0.35;
    const t0 = performance.now(), q = await run(`(async () => { const F = convomillFilm, now = F.clock.real.now, t0 = now(); F.skip = true; ${more}; F.pointer(${mouse.x.toFixed(2)},${mouse.y.toFixed(2)},${mouse.press.toFixed(3)},${mouse.wave.toFixed(3)}); await F.clock.step(); const quiet = await F.clock.quiet(), t1 = now(), v = window.nextApp && nextApp.stage.viewer; F.skip = false; ${skip ? '' : 'if (v) v.redraw(true);'} return { page: t1 - t0, view: now() - t1, quiet, sharp: !v || v.filmed, faults: F.clock.faults(), lost: !!(v && v.gl && v.gl.isContextLost()) }; })()`);
    if (q.lost) throw new Error('the graphics gave up (its context is lost)');
    for (const f of q.faults) loud(`picture ${n}: ${f.slice(0, 300)}`);
    if (!q.quiet) loud(`picture ${n}: the service has not answered in time`);
    if (!skip && !q.sharp && !frame.soft) { frame.soft = true; loud(`picture ${n}: the 3D view is not at its sharpest`); } else if (q.sharp) frame.soft = false;
    const t1 = performance.now();
    if (!skip) { await take(); took.page += q.page; took.view += q.view; took.asked += t1 - t0 - q.page - q.view; took.shot += performance.now() - t1; took.n += 1; }
    n += 1;
    if (!skip && !o.draft && (fresh += 1) >= o.last) throw Object.assign(new Error('enough'), { enough: true });
  }
  async function take() {
    const r = await send('Page.captureScreenshot', o.draft ? { format: 'jpeg', quality: 80 } : { format: 'png', optimizeForSpeed: true }), file = path.join(o.out, o.draft ? 'draft' : 'frames', o.draft ? name(n).replace('png', 'jpg') : name(n)), data = Buffer.from(r.data, 'base64');
    if (!o.draft && (data.readUInt32BE(16) !== PAGE.w * PAGE.scale || data.readUInt32BE(20) !== PAGE.h * PAGE.scale)) throw new Error(`picture ${n} is ${data.readUInt32BE(16)} x ${data.readUInt32BE(20)}`);
    const sum = createHash('md5').update(data).digest('hex');
    if (sum === was && moving) loud(`picture ${n} is the same as the one before, while something moves`);
    was = sum;
    fs.writeFileSync(`${file}.part`, data);
    fs.renameSync(`${file}.part`, file);
    if (n % 20 === 0 && !o.draft) state({});
  }
  function state(more) {
    // (as the last few hundred went: some of a film takes much longer than the rest)
    lately.push([fresh, Date.now()]);
    if (lately.length > 20) lately.shift();
    const each = fresh - lately[0][0] > 5 ? (Date.now() - lately[0][1]) / 1000 / (fresh - lately[0][0]) : 0;
    fs.writeFileSync(path.join(o.out, 'state.json'), J({ film: o.film.name, picture: n, of: o.pictures || 0, seconds_each: +each.toFixed(2), hours_left: o.pictures && each ? +((o.pictures - n) * each / 3600).toFixed(2) : null, at: new Date().toISOString(), ...more }));
  }
  const event = (type, extra = {}) => send('Input.dispatchMouseEvent', { type, x: mouse.x, y: mouse.y, button: type === 'mouseMoved' && !mouse.down ? 'none' : 'left', buttons: mouse.down ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1, ...extra });
  async function along(list) { const was1 = moving; moving = list.length > 1 && !o.draft; for (const [x, y] of list) { mouse.x = x; mouse.y = y; await event('mouseMoved'); await frame(); } moving = was1; }
  // ---- finding things as a person does: by what is written there, or by a selector
  const FIND = `(what, within) => { const seen = (e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden', root = [...document.querySelectorAll(within || 'body')].find(seen) || document.body; if (/^[#.\\[]/.test(what)) return [...root.querySelectorAll(what)].concat(root.matches(what) ? [root] : []).find((e) => seen(e) && !e.disabled) || null;
    const all = [...root.querySelectorAll('button,a,summary,label,[role=button],[role=option]')].filter((e) => seen(e) && !e.disabled), text = (e) => e.innerText.replace(/\\s+/g, ' ').trim(); return all.find((e) => text(e) === what) || all.filter((e) => text(e).startsWith(what)).sort((a, c) => text(a).length - text(c).length)[0] || null; }`;
  const box = (what, within = '') => run(`(() => { const e = (${FIND})(${J(what)}, ${J(within)}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
  /** scrolls softly until it is well in the view of what it lies in */
  async function reveal(what, within = '', seconds = 0.7) {
    const by = await run(`(() => { const e = (${FIND})(${J(what)}, ${J(within)}); if (!e) return null; let s = e.parentElement; while (s && !(s.scrollHeight > s.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(s).overflowY))) s = s.parentElement; if (!s) return 0; const a = e.getBoundingClientRect(), c = s.getBoundingClientRect(), room = Math.min(60, c.height / 6); let d = 0; if (a.bottom > c.bottom - room) d = a.bottom - c.bottom + room; if (a.top - d < c.top + 8) d = a.top - c.top - room; const from = s.scrollTop; d = Math.max(-from, Math.min(s.scrollHeight - s.clientHeight - from, d)); window.filmScroll = { s, from, d }; return Math.abs(d) < 1 ? 0 : d; })()`);
    if (by === null) throw new Error(`there is no "${what}" on the page`);
    if (by) { const m = count(Math.min(1.2, seconds * (0.6 + Math.abs(by) / 900))); for (let i = 1; i <= m; i += 1) await frame(`filmScroll.s.scrollTop = filmScroll.from + filmScroll.d * ${soft(i / m)}`); }
  }
  /** while nothing is taken the page goes by itself, and draws as it always does: some of what it makes ready begins only with a picture */
  const wait = (on) => run(on ? '(convomillFilm.free = true, convomillFilm.clock.gate(false), convomillFilm.clock.live(true), 0)' : '(async () => { await convomillFilm.clock.live(false); convomillFilm.free = false; convomillFilm.skip = false; })()');
  const f = {
    run, mouse, J,
    get picture() { return n; }, get seconds() { return n / FPS; },
    /** nothing is asked of the hand for so long */
    async hold(seconds) { for (let i = count(seconds); i > 0; i -= 1) await frame(); },
    /** words for the file beside the film */
    say(text) { say.push({ at: n, text }); }, chapter(title) { chapters.push({ at: n, title }); },
    /** this is the picture for the film's cover: taken once more, without the pointer */
    async best() {
      best = n;
      if (skipping() || o.draft) return;
      await run('convomillFilm.pointer(-100, -100)');
      fs.writeFileSync(path.join(o.out, 'cover.png'), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
      await point();
    },
    async move(x, y, seconds) { await along(way([mouse.x, mouse.y], [x, y], seconds ?? reach([mouse.x, mouse.y], [x, y]))); },
    /** the pointer goes to something; dx, dy: where in it, 0 to 1 */
    async to(what, { within = '', dx = 0.5, dy = 0.5 } = {}) { await reveal(what, within); const r = await box(what, within); if (!r) throw new Error(`there is no "${what}" on the page`); await f.move(r.x + r.w * dx, r.y + r.h * dy); },
    async down() { mouse.down = true; mouse.wave = 0.01; await event('mousePressed'); await f.hold(0.09); },
    async up(gate = false) { mouse.down = false; if (gate) await run('convomillFilm.clock.gate(true)'); await event('mouseReleased'); if (gate !== 'now') await f.hold(0.07); },
    async press(gate) { await f.hold(0.1); await f.down(); await f.up(gate); },
    /** loads: something comes from outside for it (after: 0: and no picture is taken before it is there). That waits until the next until(), work(), rest() or ways(), so that it is there at once and whole */
    async click(what, q = {}) { await f.to(what, q); await f.press(q.loads && q.after === 0 ? 'now' : q.loads); if (q.after !== 0) await f.hold(q.after ?? 0.3); },
    /** a pull with the button held */
    async drag(from, to, seconds = 0.9) { await f.move(...from); await f.hold(0.12); await f.down(); await along(way(from, to, seconds, 0.02)); await f.hold(0.12); await f.up(); await f.hold(0.25); },
    async type(text, cps = 11) { let k = 0; const at = typing(text, cps), letters = [...text]; for (let i = 0; i <= at.at(-1); i += 1) { while (at[k] <= i) { await send('Input.insertText', { text: letters[k] }); k += 1; } await frame(); } },
    /** something that opens the computer's window to choose a file is pressed, and this file is chosen there */
    async file(what, from, q = {}) { await send('Page.setInterceptFileChooserDialog', { enabled: true }); const came = new Promise((ok) => { b.on.set('Page.fileChooserOpened', ok); }); await f.click(what, q); const c = await Promise.race([came, sleep(8000)]); if (!c) throw new Error(`"${what}" asks for no file`); await run('convomillFilm.clock.gate(true)'); await send('DOM.setFileInputFiles', { files: [path.resolve(HERE, from)], backendNodeId: c.backendNodeId }); await send('Page.setInterceptFileChooserDialog', { enabled: false }); },
    async key(key, vk, modifiers = 0) { for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: vk, modifiers }); await f.hold(0.1); },
    /** the field beside these words is typed anew */
    async field(words, value, { within = '#panel', enter = false, cps = 8 } = {}) {
      const ok = await run(`(() => { const t = ${J(words)}, root = [...document.querySelectorAll(${J(within)})].find((q) => q.getClientRects().length); for (const e of document.querySelectorAll('[data-film]')) e.removeAttribute('data-film'); const e = [...root.querySelectorAll('input')].find((q) => q.getClientRects().length && ((q.getAttribute('aria-label') || '').includes(t) || (q.closest('label') || q.parentElement).innerText.trim().startsWith(t) || ((q.previousElementSibling && q.previousElementSibling.innerText) || '').trim().startsWith(t))); if (e) e.dataset.film = '1'; return !!e; })()`);
      if (!ok) throw new Error(`there is no field "${words}"`);
      await f.to('[data-film]'); await f.press(); await run(`document.querySelector('[data-film]').focus(); document.querySelector('[data-film]').select()`); await f.hold(0.25);
      await f.type(String(value), cps); await f.hold(0.2);
      if (enter) await f.key('Enter', 13);
    },
    /** one of a list that folds out: the pointer goes there and it is chosen. (What folds out is the browser's own and in no picture) */
    async choose(what, option, q = {}) { await f.to(what, q); await f.press(q.loads); const ok = await run(`(() => { const e = (${FIND})(${J(what)}, ${J(q.within || '')}), o = [...e.options].find((x) => x.text.trim() === ${J(option)}) || [...e.options].find((x) => x.text.includes(${J(option)})); if (!o) return [...e.options].map((x) => x.text).join(' | '); e.value = o.value; for (const t of ['input', 'change']) e.dispatchEvent(new Event(t, { bubbles: true })); return ''; })()`); if (ok) throw new Error(`no "${option}" among: ${ok.slice(0, 600)}`); await f.hold(q.after ?? 0.4); },
    /** softly to another place of what scrolls; to: pixels from its top */
    async scroll(what, to, seconds = 1) { await run(`(() => { const s = document.querySelector(${J(what)}); window.filmScroll = { s, from: s.scrollTop, d: Math.min(${to}, s.scrollHeight - s.clientHeight) - s.scrollTop }; })()`); const m = count(seconds); for (let i = 1; i <= m; i += 1) await frame(`filmScroll.s.scrollTop = filmScroll.from + filmScroll.d * ${soft(i / m)}`); },
    look: () => run('nextApp.stage.viewer.looking'),
    /** the camera goes there: {az, el, half, p}, or by: {az, el, zoom} from where it is */
    async turn({ by = null, ...to }, seconds = 1.6) { const a = await f.look(), c = { ...a, ...to, ...(by ? { az: a.az + (by.az || 0), el: a.el + (by.el || 0), half: a.half / (by.zoom || 1) } : {}) }; moving = !o.draft; for (const q of looks(a, c, seconds)) await frame(`nextApp.stage.viewer.lookAt(${J(q.p)}, ${J({ az: q.az, el: q.el, half: q.half })})`); moving = false; },
    /** goes on without being filmed until it is so. The clock runs by itself meanwhile */
    async until(what, most = 240, why = what) {
      const t0 = Date.now();
      await wait(true);
      try { for (;;) { if (await run(`!!(${what})`).catch(() => false)) return; if (Date.now() - t0 > most * 1000) throw new Error(`waited ${most} s in vain for: ${why}`); await sleep(120); } } finally { await wait(false).catch(() => {}); }
    },
    /** something is being made: a moment of that is filmed, the rest of the wait is cut out */
    async work(done, { show = 1.4, most = 400, settle = 0.6 } = {}) { await f.hold(show); await f.until(done, most); if (settle) await f.rest(settle); },
    /** the same, by time, and until the page has done what it does by itself: the check of the cut. (It would come at another picture each time, and be seen as a jump where a film was taken up again) */
    async rest(seconds) {
      await wait(true);
      await sleep(seconds * 1000);
      const busy = "document.getElementById('doing').hidden && !/Checking the cut/.test(document.getElementById('card').innerText) && !/in a moment/.test(document.getElementById('hud-text').textContent)", t0 = Date.now();
      for (let calm = 0; calm < 3; calm = await run(busy) ? calm + 1 : 0) { if (Date.now() - t0 > 150000) { loud(`picture ${n}: the page is still busy with something`); break; } await sleep(200); }
      await wait(false);
    },
    /** until all ways to make it are found: they come one after the other, and the last of them quite late */
    async ways() {
      await wait(true);
      const t0 = Date.now(); let was1 = null, since = t0;
      while (Date.now() - since < 20000 && Date.now() - t0 < 300000) { const now = await run("(document.querySelector('.ways') || { innerText: '' }).innerText"); if (now !== was1) { was1 = now; since = Date.now(); } await sleep(400); }
      await wait(false);
    },
    /** the cut, from the press on Simulate to the finished part. az: how far the camera goes round meanwhile; to: how steeply it looks down; zoom: how much nearer it comes;
     *  chapters: {turn1: 'its name', T147: 'another'}: where one begins, with a turn in the vise or with a tool */
    async cut({  seconds = 20, most = 34, az = 40, to = 42, zoom = 1.12, step, chapters: marks = {}, aside = [PAGE.w * 0.93, PAGE.h * 0.8] } = {}) {
      const q = await run(`(async () => { const { programOf } = await import('/page/program/moves.js'), p = programOf(await (await fetch('/api/program?short=1')).json()), s = nextApp.stage, w = p.workpiece || (p.result.bounds), long = (g) => { const a = g.points && g.points.length > 1 ? g.points : [g.start, g.end]; let l = 0; for (let i = 1; i < a.length; i += 1) l += Math.hypot(a[i][0] - a[i - 1][0], a[i][1] - a[i - 1][1], a[i][2] - a[i - 1][2]); return l; };
        return { moves: p.result.segments.map((g) => [+long(g).toFixed(5), +Math.max(0, g.start[2] - g.end[2]).toFixed(5), g.type === 'rapid' ? 1 : 0, g.tool]), at: [...s.line.at], stations: s.stations.map((t) => ({ from: t.from, to: t.to })), diag: Math.hypot(...w.max.map((v, i) => v - w.min[i])) }; })()`);
      const got = paceOf({ ...q, moves: q.moves.map(([len, dz, rapid, tool]) => ({ len, dz, rapid: !!rapid, tool })) }, { seconds, most, ...(step ? { step } : {}) }), m = got.share.length;
      console.log(`the cut: ${q.at.at(-1).toFixed(1)} minutes in ${got.seconds.toFixed(1)} s, the tool goes ${(100 * got.step).toFixed(1)} % of the block at most between two pictures`);
      if (got.step > 0.1) loud('the tool jumps: choose a shorter program or more seconds');
      await run(`(() => { const shares = ${J(got.share.map((v) => +v.toFixed(9)))}, turns = ${J(got.turn.map((v) => (v ? [v.k, +v.s.toFixed(5)] : 0)))}, show = nextApp.stage.shown; convomillFilm.pace = (s) => { const i = Math.round(s * ${FPS}) - 1; const past = i - shares.length + 1; if (past >= 0) return show.end ? Math.min(1, show.end.at + past / ${FPS} / show.seconds) : 1; if (i < 0) return 0; const t = turns[i], k = t && show.marks.find((q) => q.k === t[0]); return k ? k.at + (k.to - k.at) * Math.min(0.9999, t[1]) : Math.min(0.99999, show.to(shares[i], !!turns.slice(0, i).some((v) => v && Math.abs((show.marks.find((q) => q.k === v[0]) || { share: -1 }).share - shares[i]) < 1e-9))); }; })()`);
      await f.click('#b-play', { after: 0 });
      // (the piece goes up and over on its way into the next holding: the view goes back for that, and up a little)
      const wide = swell(got.turn.map((t) => !!t));
      const park = way([mouse.x, mouse.y], aside, 1), from = await f.look(), first = count(1.6), up = to - from.el;
      moving = !o.draft;
      cutting = true;
      for (let i = 0, done = 0; i < m - 6; i += 1) {
        for (const [k, title] of Object.entries(marks)) if (k.startsWith('turn') ? got.turn[i] && got.turn[i].k === Number(k.slice(4)) : q.moves[got.move[i]][3] === Number(k.slice(1))) { f.chapter(title); delete marks[k]; }
        const s = (i + 1) / m < 0.5 ? 0.5 * (2 * (i + 1) / m) ** 1.3 : 1 - 0.5 * (2 - 2 * (i + 1) / m) ** 1.3, e = soft((i + 1) / first) - soft(i / first), rise = 0.28 * (wide[i] - (wide[i - 1] || 0));
        if (park[i]) { [mouse.x, mouse.y] = park[i]; await event('mouseMoved'); }
        await frame(`{ const v = nextApp.stage.viewer, a = v.looking; v.lookAt([a.p[0], a.p[1], a.p[2] + ${rise * q.diag}], { az: a.az + ${az} * ${s - done}, el: Math.min(80, a.el + ${up * e}), half: a.half / ${zoom ** e} * ${1.6 ** (wide[i] - (wide[i - 1] || 0))} }); }`);
        done = s;
      }
      moving = false;
      cutting = false;
      await run('convomillFilm.pace = null');
      return { ...got, from };
    },
    /** the end of a cut: the finished part, out of its vise, as it was seen before the cut and slowly turning. cut: what cut() gave */
    async finish({ from }, { az = 45, seconds = 3.2 } = {}) {
      for (let i = 0; i < 4 * FPS && !(await run('nextApp.stage.home')); i += 1) await frame();
      const a = await f.look();
      await f.turn({ p: from.p, half: from.half, el: 33, az: a.az + az }, seconds);
      await f.best();
      await f.hold(0.9);
    },
  };
  return { f, say, chapters, state, times, begin: async () => { rolling = true; await wait(false); await event('mouseMoved'); await point(); }, get n() { return n; }, get best() { return best; } };
}

/** one film: its pictures. true: all of them are there */
export async function shoot({ script, out, url, chrome, gpu = 'as-is', draft = 0, last = Infinity, first = 0, profile }) {
  const film = (await import(pathToFileURL(path.resolve(script)).href)).default, key = createHash('md5').update([script, ...['film.mjs', 'clock.js', 'ease.mjs', 'pace.mjs', '../../page/page.js', '../../page/page.css', '../../simulator/next_stage.js', '../../simulator/metal/stock_hd.js', '../../simulator/viewer.js'].map((q) => path.join(HERE, q))].map((q) => fs.readFileSync(q)).join()).digest('hex');
  const into = path.join(out, 'frames'), keyFile = path.join(out, 'key.txt');
  if (draft) fs.rmSync(out, { recursive: true, force: true });
  else if (!fs.existsSync(keyFile) || fs.readFileSync(keyFile, 'utf8') !== key) { fs.rmSync(into, { recursive: true, force: true }); fs.rmSync(path.join(out, 'film.json'), { force: true }); }
  fs.mkdirSync(draft ? path.join(out, 'draft') : into, { recursive: true });
  if (!draft) fs.writeFileSync(keyFile, key);
  const from = draft ? 0 : first || have(into), planned = path.join(out, 'length.txt');
  if (!draft) for (const q of fs.readdirSync(into)) if (Number(q.slice(0, 6)) >= from) fs.rmSync(path.join(into, q));
  const b = await open({ chrome, gpu, profile, draft }), o = { out, draft, from, last, film, pictures: fs.existsSync(planned) ? Number(fs.readFileSync(planned, 'utf8')) : (film.seconds || 0) * FPS };
  const s = stagehand(b, o);
  try {
    const page = async (address) => { await b.send('Page.navigate', { url: address }); await sleep(700); };
    // the page as somebody finds it who has been here before: nothing kept, no welcome. What builds a part stays in the browser's store
    await page(new URL('handbook.html', url).href);
    await b.send('Storage.clearDataForOrigin', { origin: new URL(url).origin, storageTypes: 'local_storage,indexeddb' });
    await b.run(`localStorage.setItem('next.welcome', 'done')`);
    for (const [to, body] of [['shop', { action: 'first', done: true }], ...(film.service || [])]) { const r = await b.run(`fetch('/api/${to}', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: ${JSON.stringify(JSON.stringify(body))} }).then((r) => r.json())`); if (r && r.ok === false) throw new Error(`${to}: ${r.message}`); }
    await b.send('Page.addScriptToEvaluateOnNewDocument', { source: `if (window.top === window && /^https?:/.test(location.href)) { window.convomillFilm = { free: true, skip: true, pace: null, rows: 180, clock: (${installClock})(window, { dateless: true }) }; convomillFilm.clock.live(true); addEventListener('DOMContentLoaded', () => { convomillFilm.pointer = (${installPointer})(window); convomillFilm.pointer(-100, -100); }); }` });
    await page(url);
    await s.f.until(`window.nextApp && nextApp.stage.line && nextApp.getState()`, 90, 'the page');
    await b.run(`(() => { const x = document.querySelector('#welcome button.quiet'); if (x) x.click(); })()`);
    if (film.before) await film.before(s.f);
    if (film.engine !== false) await s.f.until(`(async () => { window.filmEngine ??= import('/page/part-engine/part_engine.js').then((m) => { const e = m.createPartEngine(); return e.start().then(() => { e.stop(); window.filmReady = true; }); }); return window.filmReady; })().then ? window.filmReady : false`, 400, 'what builds a part');
    await s.f.until('nextApp.stage.viewer.gl', 30, 'a 3D view');
    await s.f.rest(9);              // (the exact picture's program for the display, and Python)
    // (without the lines of the tool's way one sees the metal)
    await b.run(`(() => { const w = document.getElementById('path'); if (w && w.classList.contains('on') && !${!!film.path}) w.click(); })()`);
    await s.f.rest(1);
    console.log(`${film.name}: ${draft ? 'a draft' : from ? `goes on at picture ${from}` : 'from the beginning'}; drawn by ${await b.run(`(() => { const g = nextApp.stage.viewer.gl, e = g.getExtension('WEBGL_debug_renderer_info'); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : '?'; })()`)}`);
    await s.begin();
    await film.play(s.f);
    fs.writeFileSync(path.join(out, 'film.srt'), srt(s.say, s.n));
    fs.writeFileSync(path.join(out, 'film.json'), JSON.stringify({ name: film.name, title: film.title, about: film.about, pictures: s.n, seconds: s.n / FPS, best: s.best, chapters: s.chapters.map((c) => ({ at: c.at / FPS, title: c.title })) }, null, 1));
    fs.writeFileSync(planned, String(s.n));
    if (!draft) { const n = have(into); if (n !== s.n) throw new Error(`${s.n - n} pictures are missing, from ${n} on`); s.state({ done: true }); }
    console.log(`${film.name}: ${s.n} pictures, ${(s.n / FPS).toFixed(1)} s. Milliseconds a picture: ${s.times()}`);
    for (const q of [...new Set(b.faults)].slice(0, 5)) loud(q);
    return true;
  } catch (e) {
    if (e.enough) { console.log(`${film.name}: stopped as asked at picture ${s.n}. Milliseconds a picture: ${s.times()}`); return false; }
    try { const r = await b.send('Page.captureScreenshot', { format: 'jpeg', quality: 70 }); fs.writeFileSync(path.join(out, 'fault.jpg'), Buffer.from(r.data, 'base64')); } catch { /* it is gone */ }
    s.state({ fault: e.message });
    throw Object.assign(e, { message: `${film.name}, picture ${s.n}: ${e.message}` });
  } finally { await b.shut(); }
}
export { largest };

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf(`--${k}`); return i < 0 ? d : a.splice(i, 2)[1]; };
  const o = { url: opt('url'), chrome: opt('chrome', process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : 'chromium'), gpu: opt('gpu', 'as-is'), draft: Number(opt('draft', 0)), last: Number(opt('last', Infinity)), first: Number(opt('first', 0)), profile: opt('profile', path.join(os.tmpdir(), 'film-profile')) };
  try { await shoot({ script: a[0], out: a[1], ...o }); process.exit(0); } catch (e) { loud(e.message); process.exit(1); }
}
