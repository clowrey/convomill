// record.mjs - records the walkthrough video of the new interface (page/page.html) by using it: a
// sentence in, the part, its check, getting ready, the cut. It fails when a step does not lead where
// it should, so it is also a test of the whole flow.
//
//   node record.mjs URL OUT_DIR [CHROME]
//
// URL: a demo mill (run-web.sh --demo) of its own, with CONVOMILL_VOICE_CONFIG_DIR set to an empty folder:
// no AI key, so nothing is sent anywhere, and nobody's chats or programs are touched. Its program is cleared.
// Writes OUT_DIR/frames/*.jpg, frames.txt (ffmpeg concat list) and captions.srt; make_video.sh joins them.
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const [url, outArg, chrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe'] = process.argv.slice(2);
const out = resolve(outArg);
const W = 1600, H = 900, SCALE = 1.2;           // drawn at 1600 x 900, recorded at 1920 x 1080
const PORT = 9333;
const PART = 'A 3 by 2 aluminum plate 0.25 thick with a 1 inch center bore';
rmSync(join(out, 'frames'), { recursive: true, force: true });
mkdirSync(join(out, 'frames'), { recursive: true });

const browser = spawn(chrome, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${join(out, 'profile')}`,
  `--window-size=${W},${H}`, '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--ignore-gpu-blocklist', 'about:blank'], { stdio: 'ignore' });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0;
const calls = new Map();
async function connect() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const tabs = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
      const tab = tabs.find((t) => t.type === 'page');
      if (tab) { ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; }); return; }
    } catch { /* not up yet */ }
    await wait(250);
  }
  throw new Error('Chrome did not start');
}
const cdp = (method, params = {}) => new Promise((ok, no) => { id += 1; calls.set(id, { ok, no }); ws.send(JSON.stringify({ id, method, params })); });
async function js(expr) {
  const r = await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(`${expr}: ${r.exceptionDetails.exception?.description || r.exceptionDetails.text}`);
  return r.result.value;
}
async function until(expr, what, ms = 30000) {
  for (const t0 = Date.now(); Date.now() - t0 < ms;) { if (await js(expr)) return; await wait(80); }
  throw new Error('Waited too long for: ' + what);
}

// ---- the film: frames as they change, on a clock that can run faster (a cut is long)
const frames = [];
const captions = [];
let film = 0, last = 0, rate = 1, rolling = false;
const tick = () => { const now = performance.now(); film += (now - last) / 1000 / rate; last = now; return film; };
function speed(x) { tick(); rate = x; }
function say(text) { tick(); if (captions.length) captions.at(-1).to ??= film - 0.05; captions.push({ from: film, text }); }
function onMessage(e) {
  const m = JSON.parse(e.data);
  if (m.id) { const c = calls.get(m.id); calls.delete(m.id); if (m.error) c.no(new Error(m.error.message)); else c.ok(m.result); return; }
  if (m.method !== 'Page.screencastFrame') return;
  ws.send(JSON.stringify({ id: (id += 1), method: 'Page.screencastFrameAck', params: { sessionId: m.params.sessionId } }));
  calls.set(id, { ok() {}, no() {} });
  if (!rolling) return;
  const at = tick();
  if (frames.length && at - frames.at(-1).at < 1 / 40) return;
  const name = String(frames.length).padStart(5, '0') + '.jpg';
  writeFileSync(join(out, 'frames', name), Buffer.from(m.params.data, 'base64'));
  frames.push({ name, at });
}

// ---- the hand: headless pages have no pointer, so one is drawn
const POINTER = `addEventListener('DOMContentLoaded', () => {
  const c = document.createElement('div');
  c.style.cssText = 'position:fixed;left:0;top:0;z-index:99999;pointer-events:none;width:24px;height:24px;transform:translate(-100px,-100px)';
  c.innerHTML = '<svg viewBox="0 0 24 24" width="28" height="28"><path d="M4 2l15 11-7 1.2 4 7.3-3 1.5-3.9-7.4L4 20z" fill="#fff" stroke="#111" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  document.body.append(c);
  addEventListener('mousemove', (e) => { c.style.transform = 'translate(' + (e.clientX - 4) + 'px,' + (e.clientY - 2) + 'px)'; }, true);
  addEventListener('pointerdown', () => { c.firstChild.style.transform = 'scale(.82)'; }, true);
  addEventListener('pointerup', () => { c.firstChild.style.transform = ''; }, true);
});`;
const mouse = { x: W / 2, y: H / 2, down: false };
const send = (type, extra = {}) => cdp('Input.dispatchMouseEvent', { type, x: mouse.x, y: mouse.y, button: type === 'mouseMoved' && !mouse.down ? 'none' : 'left', buttons: mouse.down ? 1 : 0, clickCount: type === 'mouseMoved' ? 0 : 1, ...extra });
async function moveTo(x, y, ms = 450) {
  const [x0, y0] = [mouse.x, mouse.y];
  const n = Math.max(2, Math.round(ms / 16));
  for (let i = 1; i <= n; i += 1) { const f = i / n; const e = f * f * (3 - 2 * f); mouse.x = x0 + (x - x0) * e; mouse.y = y0 + (y - y0) * e; await send('mouseMoved'); await wait(10); }
}
async function press() { mouse.down = true; await send('mousePressed'); }
async function release() { mouse.down = false; await send('mouseReleased'); }
async function to(sel) {
  const r = await js(`(() => { const e = [...document.querySelectorAll(${JSON.stringify(sel)})].find((x) => x.offsetParent && !x.disabled); if (!e) return null; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
  if (!r) throw new Error('Nothing to press at ' + sel);
  await moveTo(r[0], r[1]);
  await wait(180);
}
async function click(sel) { await to(sel); await press(); await wait(70); await release(); await wait(260); }
const main = () => js("document.querySelector('#b-main span').textContent");
async function tapMain(want) {
  await until(`document.querySelector('#b-main span').textContent === ${JSON.stringify(want)}`, `the button to say "${want}" (it says "${await main()}")`);
  await click('#b-main');
}
async function holdMain(want) {
  await until(`document.querySelector('#b-main span').textContent === ${JSON.stringify(want)}`, `the button to say "${want}" (it says "${await main()}")`);
  await to('#b-main'); await press(); await wait(850); await release();
}
async function type(text) { for (const ch of text) { await cdp('Input.insertText', { text: ch }); await wait(28); } }

async function walk() {
  await wait(1200);
  say('Say what you want, in your own words.');
  await click('#new [data-way=idea]');
  await click('#ai-text');
  await type(PART);
  await wait(500);
  await click('#ai-send');
  await until("!document.getElementById('card').hidden", 'the part');
  say('That is all. The part, its program and a check of the cut against the part follow by themselves.');
  await until("document.querySelector('#card .verdict.ok')", 'the check to pass');
  await moveTo(1000, 560); await wait(1800);
  say('Play shows the cut. Nothing moves on the machine.');
  await click('#b-play');
  await wait(1500);
  await moveTo(1150, 520); await press(); await moveTo(1010, 540, 1600); await release();
  await until("!document.getElementById('b-play').classList.contains('playing')", 'the end of playing');
  await wait(700);
  say('One button holds the next thing to do. It asks only for what is missing.');
  await tapMain('Get ready to cut');
  await wait(1500);
  await tapMain('Stock is clamped');
  say('Jog the tool to the corner it names, and set zero there.');
  await wait(900);
  await click('#jog-steps [data-inc="1"]');
  await click('.jog-btn.xp'); await wait(1300);
  await click('.jog-btn.yp'); await wait(1300);
  await click('[data-zero-axis="XY"]');
  await until("document.querySelector('#b-main span').textContent === 'Z is already set'", 'X and Y to count as set'); await wait(500);
  await click('#jog-steps [data-inc="0.1"]');
  await click('.jog-btn.zm'); await wait(700);
  await click('[data-zero-axis="Z"]'); await wait(900);
  say('Everything is set. Cutting needs the button held, so a slip never starts the machine.');
  await holdMain('Hold to cut');
  await until("nextApp.getState().interp !== 'IDLE'", 'the cut to start');
  await wait(4500);
  say('One touch stops it. Hold again to go on.');
  await tapStop();
  await wait(1200);
  await holdMain('Hold to continue');
  await until("document.querySelector('#b-main span').textContent === 'Stop'", 'the cut to go on');
  await wait(600);
  say('The rest of the cut, sped up.');
  await moveTo(1050, 600);
  speed(14);
  await until("nextApp.getState().interp === 'IDLE'", 'the end of the cut', 200000);
  speed(1);
  await until("document.querySelector('#said.done')", 'the done message');
  say('Done. "Cut another" asks for the stock and nothing else.');
  await wait(1600);
  await tapMain('Cut another');
  await wait(1600);
  await click('#ready-back');
  say('The Python and the G-code are there when you want them, and out of the way when you do not.');
  await click('[data-lines="cuts"]'); await wait(900);
  await click('.step:not(.minor) > button'); await wait(2200);
  await click('[data-level="idea"]'); await wait(900);
  await click('#b-python'); await wait(2000);
}
async function tapStop() { await to('#b-main'); await press(); await wait(70); await release(); await until("nextApp.getState().paused", 'the stop'); }

let failed = null;
try {
  await connect();
  ws.onmessage = onMessage;
  await cdp('Page.enable');
  await cdp('Runtime.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: SCALE, mobile: false });
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: POINTER });
  await cdp('Page.navigate', { url });
  await until("window.nextApp && nextApp.getState()", 'the page');
  if (await js("!nextApp.stage.canCompare")) throw new Error('No WebGL2 in this Chrome');
  // Python is in the browser before the film starts, as on the second day of use (64 MB the first time)
  await js("import('./page/part-engine/part_engine.js').then((m) => { const e = m.createPartEngine(); return e.start().then(() => e.stop()); })");
  for (const [to, action] of [['edit', 'new'], ['ai', 'new_session']]) await js(`fetch('/api/${to}', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: '${action}' }) }).then((r) => r.json())`);
  await cdp('Page.reload');
  await wait(1000);
  await until("window.nextApp && nextApp.getState() && document.querySelector('#new [data-way=idea]')", 'the empty start');
  await wait(9000);                                              // Python starts in the background
  await moveTo(900, 500, 100);
  last = performance.now();
  rolling = true;
  await cdp('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: W * SCALE, maxHeight: H * SCALE, everyNthFrame: 1 });
  await walk();
} catch (e) { failed = e; } finally {
  rolling = false;
  tick();
  if (captions.length) captions.at(-1).to = film;
  try { await cdp('Browser.close'); } catch { browser.kill(); }
}
const list = ['ffconcat version 1.0'];
frames.forEach((f, i) => list.push(`file frames/${f.name}`, `duration ${((i + 1 < frames.length ? frames[i + 1].at : film) - f.at).toFixed(4)}`));
if (frames.length) list.push(`file frames/${frames.at(-1).name}`);
writeFileSync(join(out, 'frames.txt'), list.join('\n') + '\n');
const stamp = (s) => { const ms = Math.round(s * 1000); const p = (v, n = 2) => String(v).padStart(n, '0'); return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`; };
writeFileSync(join(out, 'captions.srt'), captions.map((c, i) => `${i + 1}\n${stamp(c.from)} --> ${stamp(c.to)}\n${c.text}\n`).join('\n'));
console.log(`${frames.length} frames, ${film.toFixed(1)} s, ${captions.length} captions`);
if (failed) { console.error('STOPPED: ' + failed.message); process.exit(1); }
