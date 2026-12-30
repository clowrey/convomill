// next_run.js - the big view: one screen for while it cuts, read from three steps away or on the phone in the pocket. What it cuts, how long until somebody is needed
// and for what, how long until the end, feed and spindle, a small live picture, and Stop. Where somebody is needed it says that one thing, with its button.
//
// It works nothing out again: what the machine is doing is page.js's condition(), what its button does is mainNow() (held to go on, a touch to stop, as in the dock), the
// times come from the time line (run_now.js), the picture is the page's own 3D view, which moves in here and back. It opens by itself on a small screen when a run begins,
// elsewhere with a press; /run (online: #run) opens the page with it. Its looks: next_run.css.
import { needsOf, whereIs, standsAt, roughly, untilWords, needWords } from './run_now.js';
import { whereAt, doneWords, setupWords, toolWords } from '../today/next_jobs.js';
import { createCutButton } from './cut_button.js';
import { qrSvg } from './qr.js';
import { shownName } from '../library/program_list.js';

export const SMALL = '(max-width: 760px), (max-height: 480px)';
const HERE_ONLY = /^(localhost|127(\.\d+){3}|\[?::1\]?|.*\.localhost)$/i;

/** What the screen is about. q: {state, live, cutting, playing, finished, over: a run has ended while this was open} */
export function faceOf({ state: s, live, cutting, playing, finished, over }) {
  if (!s) return 'idle';
  if (s.estop) return 'estop';
  if (live) return cutting ? 'run' : s.tool_change ? 'tool' : 'wait';
  if (s.sim.on && (s.sim.active || s.sim.held)) return 'sim';
  if (finished) return 'done';
  return playing ? 'play' : over ? 'over' : 'idle';
}
/** today's jobs in two lines: {now: how many of this one are done, next: what comes after it}; '' where there is no list, or this is none of it */
export function jobLines(day, file) {
  if (!day || !day.jobs || !day.jobs.length) return { now: '', next: '' };
  const { open, next } = whereAt(day, file), more = open && open.state === 'to do' && open.goes > (open.running ? 1 : 0);
  const then = next && [setupWords(next), toolWords(next, day.places)].filter(Boolean).join(', ');
  return { now: open ? `Today: ${doneWords(open)} done` : '', next: more ? `${open.name} once more` : next ? `${next.name}${then ? `: ${then}` : ''}` : open ? 'Nothing more on today\u2019s list' : '' };
}
/** the address for a phone: {url} or {why}. here: the page's location; said: the service's answer (phone_address.py), or null */
export function phoneAddress(here, said) {
  if (said && !said.at.length && /in your browser/.test(said.can)) return { why: said.can };
  if (!HERE_ONLY.test(here.hostname)) return { url: `${here.origin}/run` };
  return said && said.at.length ? { url: `${said.at[0]}/run` } : { why: (said && said.can) || 'The address for a phone is not known' };
}

/**
 * box: the element; ctx: {el, state(), live(s), cutting(s), playing(), pause(), finished(), noLink(), condition(s) -> [name, tone, hint], button: {now, start, stop} of the dock, may(): 'run' | 'look' | '',
 *  program(), at(): where it is, 0 to 1 of the cutting time, line(), segments(), stations(), changer(), pace(): how many times as long as programmed, name(tool), out(tool): '1.65 in' or '', cut(): {title, next} the cut it is at, numbers(s): {feed, spindle},
 *  turn(k): {words, say}, turning(s): the turn it waits at, {n, words} or null, clamps(): what is to be done with them, photos: createPhotos()'s, day(): today's jobs, said(): a message or '', air(s): what is said after a
 *  run in the air, estop(), reset(), opened(on), picture: the 3D view's element, redraw(), get(url), win}
 */
export function createRun(box, ctx) {
  const { el, picture } = ctx, win = ctx.win || window, doc = box.ownerDocument || win.document, home = picture.parentElement, behind = picture.nextElementSibling;
  const small = win.matchMedia ? win.matchMedia(SMALL) : { matches: false }, here = win.location || { pathname: '/', hash: '' };
  let on = false, pinned = false, kept = { of: null, list: [] }, over = null, was = '', phone = null, boxKey = '', nextKey = '', ticks = '', wasLive = false;
  const text = (e, t) => { if (e.textContent !== t) e.textContent = t; e.hidden = !t; };
  const button = (words, act, cls = '', title = '') => { const b = el('button', cls, words); b.type = 'button'; b.title = title; b.onclick = act; return b; };

  // ---------------------------------------------------------------- the screen, built once: a button that is pressed is never drawn anew under the finger
  const top = el('header', 'run-top'), pill = el('span', 'pill'), name = el('b', 'run-name'), body = el('div', 'run-body'), foot = el('footer', 'run-foot'), qr = el('div', 'run-qr');
  const bPhone = button('On a phone', () => phoneBox(!phone), 'quiet run-far', 'The address of this view for a phone, also as a code to point its camera at'), bShut = button('Whole page', () => close(), 'quiet', 'Back to the page with all of it'), bStop = win.publicCopy ? button('STOP', () => ctx.estop(), 'run-estop', 'Stops the simulation and the practice machine on this page. It stops no mill') : button('E-STOP', () => ctx.estop(), 'run-estop', 'Stops everything at once');
  top.append(pill, name, el('span', 'grow'), bPhone, bShut, bStop);
  const about = el('p', 'run-about'), title = el('h1', 'run-title'), tell = el('p', 'run-tell'), more = el('p', 'run-more'), says = el('div', 'run-says'), photo = el('div', 'run-photo');
  says.setAttribute('role', 'status');
  says.append(about, title, tell, more);
  const time = el('div', 'run-time'), left = el('b', 'run-left'), until = el('span', 'run-until'), bar = el('div', 'run-bar'), done = el('i'), marks = el('div', 'run-marks'), end = el('p', 'run-end');
  bar.append(done, marks);
  time.append(left, until, bar, end);
  const next = el('div', 'run-next'), nums = el('div', 'run-nums'), feed = el('div'), spin = el('div'), pic = el('div', 'run-pic');
  const num = (d, words) => { const v = el('b'), o = el('span'); d.append(el('small', '', words), v, o); return [v, o]; }, [feedNow, feedOvr] = num(feed, 'Feed'), [spinNow, spinOvr] = num(spin, 'Spindle');
  nums.append(feed, spin);
  body.append(says, time, next, nums, photo, pic);
  const note = el('p', 'run-note'), go = el('button', 'run-go'), bReset = button('Reset', () => ctx.reset(), 'quiet', 'Gives up this run'), bShutBig = button('Whole page', () => close(), 'run-close');
  go.type = 'button';
  go.setAttribute('id', 'run-main');
  go.append(el('span'));
  foot.append(note, bReset, go, bShutBig);
  qr.hidden = true;
  box.replaceChildren(top, body, foot, qr);

  /** the dock's own button: what it does now is said there. Nothing begins here: a run is begun on the whole page */
  function now() {
    const s = ctx.state(), playing = s && !ctx.live(s) && !s.sim.on && ctx.playing();
    if (playing) return { kind: 'tap', text: 'Pause', act: () => ctx.pause() };
    if (!s || !ctx.live(s)) return null;
    const m = ctx.button.now();
    return m && m.kind === 'tap' && m.act ? { ...m, act: () => { close(); m.act(); } } : m;           // (such as measuring a tool: what follows is on the whole page)
  }
  const goes = createCutButton(go, { now, start: () => { const s = ctx.state(); if (s && ctx.live(s)) ctx.button.start(); }, stop: () => ctx.button.stop() });

  // ---------------------------------------------------------------- the phone's address
  async function phoneBox(show) {
    phone = show ? {} : null;
    qr.hidden = !show;
    if (!show) { qr.replaceChildren(); return; }
    const mine = phone, shut = button('Close', () => phoneBox(false)), put = (...x) => qr.replaceChildren(...x, shut);
    put(el('p', '', 'One moment'));
    const got = phoneAddress(here, await ctx.get('/api/run/address').catch(() => null));
    if (phone !== mine) return;
    if (!got.url) { put(el('h2', '', 'On a phone'), el('p', '', got.why)); return; }
    const code = el('div', 'run-code'), svg = qrSvg(got.url);
    code.innerHTML = svg;
    put(el('h2', '', 'On a phone'), ...(svg ? [code] : []), el('p', 'run-address', got.url), el('p', 'dim', 'Point the phone\'s camera at it. The phone has to be in the same network.'),
      ...(/^http:/.test(got.url) ? [el('p', 'dim', 'At an http address a phone lets its screen go dark after a while: set it to stay on longer, or let the machine call you (Machine, Call me).')] : []));
  }

  // ---------------------------------------------------------------- what it says
  function needs() {
    const p = ctx.program(), s = ctx.state(), line = ctx.line(), stations = ctx.stations(), of = [p, line, stations, !!(s && s.optional_stop), ctx.changer()];
    if (!kept.of || of.some((v, i) => v !== kept.of[i])) kept = { of, list: p ? needsOf({ line, segments: ctx.segments(), changes: p.tool_changes || [], stops: p.stops || [], stations, optional: of[3], changer: of[4] }) : [] };
    return kept.list;
  }
  const words = { name: ctx.name, out: ctx.out, turn: ctx.turn, clamps: ctx.clamps };
  /** what the one thing is, where somebody is needed: [over it, title, what, then] */
  function asks(s, face) {
    const [state, , hint] = ctx.condition(s), then = (/, then ([^]*)$/.exec(hint) || [])[1] || '';
    if (face === 'estop') return ['', 'E-stop', hint, ''];
    if (face === 'tool') { const t = s.tool_change_number, q = needWords({ kind: 'tool', tool: t }, words); return [s.tool && t && s.tool !== t ? `T${s.tool} comes out` : '', q.title, q.tell, then ? `Then ${then}` : '']; }
    const q = ctx.turning(s);
    if (q) return [`Holding ${q.n} of ${q.of}`, 'Turn the part', q.words, q.say];
    return standsAt(needs(), 0, { line: Number(s.ngc_line) }) && /^Stopped$/.test(state) ? ['', 'It waits for you', 'The program stops here', ctx.may() === 'run' ? hint : ''] : ['', state, hint, ''];
  }
  function timeOf(s, face) {
    const p = ctx.program(), line = ctx.line(), show = !!p && line.total > 0 && /^(run|sim|play|tool|wait)$/.test(face), needed = show ? needs() : [];
    time.hidden = !show;
    if (!show) return null;
    // (where it stands and waits is behind it, also when the last thousandth of the way is not told yet)
    const waits = /^(tool|wait)$/.test(face) ? standsAt(needed, ctx.at() * line.total, { tool: face === 'tool' ? s.tool_change_number : null, line: Number(s.ngc_line) }) : 0;
    const override = face === 'run' ? s.feed_override / 100 : 1, w = whereIs(needed, line.total, Math.max(ctx.at() * line.total, waits), face === 'play' || face === 'sim' ? 1 : override > 0 ? ctx.pace() / override : Infinity);
    if (!w.next) { time.hidden = true; return null; }          // (a run has begun, and where it is comes with the next picture)
    const cuts = /^(run|sim|play)$/.test(face);
    text(left, !cuts ? '' : Number.isFinite(w.left) ? roughly(w.left) : 'Feed is at 0 %');
    text(until, !cuts || !Number.isFinite(w.left) ? '' : untilWords(w.next));
    done.style.width = `${(w.share * 100).toFixed(2)}%`;
    const places = JSON.stringify(needed.filter((q) => q.kind !== 'end' && q.at > 0).map((q) => [q.kind, +(q.at / line.total * 100).toFixed(2)]));
    if (places !== ticks) { ticks = places; marks.replaceChildren(...JSON.parse(places).map(([kind, share]) => { const m = el('i', kind); m.style.left = `${share}%`; return m; })); }
    const only = w.next.kind === 'end' && cuts, many = w.changes ? `${w.changes} tool change${w.changes > 1 ? 's' : ''}` : '';
    text(end, only || !Number.isFinite(w.end) ? '' : `${roughly(w.end)} of cutting until the end${many ? `, and ${many}` : ''}`);
    return w;
  }
  function nextOf(w, face, jobs) {
    let rows = null;
    if (w) {
      const first = needWords(w.next, words);
      rows = [/^(tool|wait)$/.test(face) ? `After that, in ${roughly(w.left)}` : 'Then', first.title, ...[first.tell, ...w.also.map((q) => { const m = needWords(q, words); return `${m.title}${m.tell ? `: ${m.tell}` : ''}`; }), w.next.kind === 'end' && jobs.next ? `Next: ${jobs.next}` : ''].filter(Boolean)];
    } else if (face === 'done' && jobs.next) rows = ['Next', jobs.next];
    const key = JSON.stringify(rows);
    if (key === nextKey) return;
    nextKey = key;
    next.hidden = !rows;
    next.replaceChildren(...(rows ? [el('small', '', rows[0]), el('b', '', rows[1]), ...rows.slice(2).map((t) => el('span', '', t))] : []));
  }
  /** which holding a photo is for now, or -1: none is wanted */
  const holdingNow = (s, face) => { const q = face === 'wait' ? ctx.turning(s) : null; return q ? q.n : face === 'done' ? 0 : -1; };

  function render() {
    if (!on) return;
    const s = ctx.state(), lost = ctx.noLink();
    if (!s) { text(title, 'One moment'); return; }
    const p = ctx.program(), live = ctx.live(s);
    if (live) over = null; else if (wasLive && !ctx.finished()) over = p;
    wasLive = live;
    const face = faceOf({ state: s, live, cutting: ctx.cutting(s), playing: ctx.playing(), finished: ctx.finished(), over: !!over && over === p });
    if (box.dataset.face !== face) { box.dataset.face = face; ctx.redraw(); }
    const [state, tone] = ctx.condition(s), jobs = jobLines(ctx.day(), p ? p.file || p.title : ''), called = p && p.title ? shownName(p.file || p.title) : '', runs = ctx.may() === 'run';
    pill.className = `pill ${lost ? 'bad' : tone}`;
    text(pill, lost ? 'No link' : { over: 'Ended', done: 'Done' }[face] || state);
    text(name, called);
    if (/^(run|sim|play)$/.test(face)) {
      const c = ctx.cut(), here1 = ctx.stations()[c.station], n = ctx.numbers(s);
      text(about, [face === 'run' ? '' : 'Nothing moves on the machine', here1 ? `Holding ${here1.h.n}, ${here1.h.words.toLowerCase()}` : '', jobs.now].filter(Boolean).join('. '));
      text(title, c.title || 'Cutting');
      text(tell, c.tool ? `T${c.tool}, ${ctx.name(c.tool)}` : 'No tool');
      text(more, c.next ? `Next cut: ${c.next}` : '');
      text(feedNow, n.feed);
      text(spinNow, n.spindle);
      text(feedOvr, face === 'run' ? `at ${s.feed_override} %` : '');
      text(spinOvr, face === 'run' ? `at ${s.spindle_override} %` : '');
      feed.classList.toggle('other', face === 'run' && s.feed_override !== 100);
      spin.classList.toggle('other', face === 'run' && s.spindle_override !== 100);
    } else {
      const say = face === 'done' ? [jobs.now, 'Done', s.call && s.call.kind === 'done' ? s.call.text : called ? `${called} is cut` : '', 'Take the part out.'] : face === 'over' ? ['', 'The run has ended', ctx.air(s) || 'It did not come to its end.', 'What comes next is on the whole page.']
        : face === 'idle' ? [jobs.now, called || 'No program open', 'Nothing is running.', 'This view follows as soon as something is cut.'] : asks(s, face);
      [about, title, tell, more].forEach((e, i) => text(e, say[i]));
    }
    nums.hidden = !/^(run|sim|play)$/.test(face);
    pic.hidden = /^(estop|tool)$/.test(face);
    nextOf(timeOf(s, face), face, jobs);
    // a photo: how it was clamped here the last time, and one of now
    const n = holdingNow(s, face), key = n < 0 ? '' : JSON.stringify([n, face, runs, ctx.photos.key()]);
    if (key !== boxKey) { boxKey = key; const row = n < 0 ? null : ctx.photos.row(n, n ? 'turn' : 'end'); photo.hidden = !row; photo.replaceChildren(...(row ? [row] : [])); }
    // its button. Whoever only looks can stop it, as everybody can, and sees no button that goes on
    const m = now(), shows = !!m && (runs || m.kind === 'stop' || face === 'play');
    goes.render();
    go.hidden = !shows;
    bReset.hidden = !(live && !ctx.cutting(s) && runs);
    bShutBig.hidden = !(face === 'done' || face === 'over' || face === 'idle');
    text(note, lost ? 'No link to the machine: what is shown here may be old' : ctx.said() || (live && !shows ? 'Only looking here: it goes on at the machine, or after a login on the whole page' : ''));
    was = face;
  }

  // ---------------------------------------------------------------- open and shut
  function open() {
    if (on) return;
    on = true;
    over = null;
    { const s = ctx.state(); wasLive = !!s && ctx.live(s); }
    box.hidden = false;
    pic.append(picture);
    ctx.opened(true);
    render();
    ctx.redraw();
  }
  function close() {
    pinned = false;
    if (!on) return;
    on = false;
    phoneBox(false);
    goes.release();                       // (a hold that has begun starts nothing any more)
    box.hidden = true;
    if (behind && behind.parentElement === home) behind.before(picture); else home.append(picture);
    ctx.opened(false);
    ctx.redraw();
  }
  // Escape is "Whole page", or shuts the phone's address that lies over this. It goes no further: nothing under this view hears it, and nothing on the machine stops or starts
  doc.addEventListener('keydown', (e) => {
    if (!on || e.key !== 'Escape' || e.defaultPrevented) return;
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat) { if (phone) phoneBox(false); else close(); }
  }, true);
  if (/^\/run$/.test(here.pathname) || here.hash === '#run') { pinned = true; open(); }
  return {
    open, close, render,
    get on() { return on; },
    /** a run has begun: on a small screen it opens by itself */
    begins() { if (small.matches) open(); },
    /** the page goes to Get ready by itself, because something has to be done there. At its own address this view stays */
    leave() { if (!pinned) close(); },
    get face() { return was; },
  };
}
