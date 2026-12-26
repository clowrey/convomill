// next_live.js - the assistant at work, seen while it happens: what is said stands in the box word by word, then what it thinks and what it has
// put into the part so far. All of that comes from /api/ai?live=1 (ai_now() in server.py), asked for only while there is something to see.
import { joined } from './next_talk.js';

export const EVERY_MS = 160;
/** what it is at: [the word for it, what stands under it] */
export function phaseOf(now) {
  if (now.reply && !(now.lines || []).length) return 'Answering';
  if ((now.lines || []).length) return 'Making the part';
  return now.note || 'Thinking';
}

/** ctx: {el, box: the text field, before: what the line "Listening" stands over, ask(): Promise of ai_now(), send(body): Promise of the service's answer, go(): sends what is in the box, redraw(), hidden(), gone(): the box can't be seen any more, place(): which part the box belongs to} */
export function createLive(ctx) {
  const { el, box } = ctx;
  const hear = el('div'), bars = el('span', 'loud'), said = el('span', 'grow');
  hear.setAttribute('id', 'ai-hear');
  hear.setAttribute('role', 'status');
  hear.hidden = true;
  for (let i = 0; i < 5; i += 1) bars.append(el('i'));
  const drop = el('button', 'quiet', 'Cancel');
  drop.type = 'button';
  hear.append(bars, said, drop);
  ctx.before.before(hear);

  const row = el('div', 'at-work'), head = el('div', 'phase'), count = el('div', 'dim'), thought = el('div', 'thought'), list = el('ul'), reply = el('div', 'ans');
  row.append(head, count, thought, list, reply);
  let mine = '', was = '', tid = 0, asking = false, now = {}, sat = 0, follow = true, stood = 0, talk = 0, where = '';       // mine: '' or 'starts', 'hears', 'ends': the talking that began on this page

  function show() {
    const on = mine === 'hears' && now.level !== null && now.level !== undefined;
    hear.hidden = !mine;
    said.textContent = mine === 'ends' ? 'Writing down the last words' : on ? 'Listening. Say what you want' : 'Getting the microphone ready';
    drop.hidden = mine === 'ends';
    [...bars.children].forEach((b, i) => b.classList.toggle('on', on && now.level > [0.01, 0.05, 0.12, 0.25, 0.45][i]));
    box.readOnly = !!mine;
    if (mine === 'hears' && now.heard) put(now.heard);
    // the panel goes along with what grows in it, unless somebody has scrolled up
    const around = row.isConnected ? row.closest('.scroll') : null, along = !!around && around.scrollHeight - around.scrollTop - around.clientHeight < 60;
    head.textContent = `${phaseOf(now)}${sat ? `, ${Math.round((performance.now() - sat) / 1000)} s` : ''}`;
    const words = String(now.thought || '').replace(/\*\*/g, '');
    // what it thinks can be read when it has thought it to the end; until then one sees that it goes on
    count.textContent = `About ${Math.round((now.words || 0) / 10) * 10} words of thought so far`;
    count.hidden = !!words || !(now.words >= 10);
    if (thought.textContent !== words) thought.textContent = words;
    thought.hidden = !words;
    stay();
    const lines = now.lines || [];
    lines.forEach((t, i) => { if (!list.children[i]) list.append(el('li')); if (list.children[i].textContent !== t) list.children[i].textContent = t; list.children[i].classList.toggle('goes', / so far$/.test(t)); });
    while (list.children.length > lines.length) list.lastElementChild.remove();
    list.hidden = !lines.length;
    reply.textContent = String(now.reply || '').replace(/\*\*/g, '');
    reply.hidden = !reply.textContent;
    if (along) around.scrollTop = around.scrollHeight;
  }
  // drawn into the page anew it would stand at its top: it follows what comes, or stays where somebody scrolled to
  function stay() { thought.scrollTop = follow ? thought.scrollHeight : stood; }
  thought.onscroll = () => { if (!thought.isConnected) return; stood = thought.scrollTop; follow = thought.scrollHeight - stood - thought.clientHeight < 30; };
  function put(words) {
    const all = joined(was, words);
    if (box.value === all) return;
    box.value = all;
    box.scrollTop = box.scrollHeight;
    box.dispatchEvent(new Event('input', { bubbles: true }));
  }
  /** asks again and again while the assistant hears or makes something */
  function watch(state) {
    if (state === 'IDLE' && !mine) { clearTimeout(tid); tid = 0; now = {}; sat = 0; return; }
    if (tid || asking) return;
    tid = setTimeout(async () => {
      tid = 0;
      if (!ctx.hidden()) {
        let got = null;
        asking = true;
        try { got = await ctx.ask(); if (got && got.state) { state = got.state; now = state === 'IDLE' ? {} : got; } } catch { /* the next one */ }
        asking = false;
        // IDLE, and still ours: it stopped by itself. The microphone went, or it was long enough
        if (mine === 'hears') {
          // another page took it, or the box belongs to another part now: hands off
          if (got && (state === 'BUSY' || got.talk !== talk)) { leave(was); watch(state); return; }
          if (place() !== where) { const id = talk; leave(null); ctx.send({ action: 'cancel', talk: id }); watch('IDLE'); return; }
          if (state === 'IDLE') { end(); return; }
        }
        // somebody went elsewhere: nobody is listened to there. The words stay in the box, unsent
        if (mine === 'hears' && ctx.gone && ctx.gone()) { end(false); return; }
        show();
      }
      watch(state);
    }, EVERY_MS);
  }
  const place = () => (ctx.place ? ctx.place() : '');
  /** it is no longer this page that is talked to; words: what goes back into the box, null: nothing */
  function leave(words) {
    mine = '';
    talk = 0;
    if (words !== null) { box.value = words; box.dispatchEvent(new Event('input', { bubbles: true })); }
    show();
    ctx.redraw();
  }
  async function start() {
    if (mine) return;
    mine = 'starts';
    where = place();
    was = box.value;
    now = {};
    show();
    const r = await ctx.send({ action: 'dictate_start' });
    if (mine !== 'starts') return;
    mine = r.ok ? 'hears' : '';
    talk = r.talk || 0;
    show();
    if (r.ok) watch('REC');
    ctx.redraw();
  }
  /** all is said: what was understood goes off like something typed */
  async function end(send = true) {
    if (mine === 'ends' || mine === 'starts') return;
    if (!mine) { was = box.value; where = place(); }       // (it began on another page)
    mine = 'ends';
    show();
    ctx.redraw();
    const r = await ctx.send({ action: 'dictate_stop', ...(talk ? { talk } : {}) });
    mine = '';
    talk = 0;
    if (place() !== where) { show(); watch('IDLE'); ctx.redraw(); return; }
    if (r.ok && r.said) put(r.said);
    show();
    watch('IDLE');
    ctx.redraw();
    if (send !== false && r.ok && r.said) ctx.go();
  }
  drop.onclick = async () => {
    if (mine !== 'hears') return;
    const id = talk;
    leave(was);
    await ctx.send({ action: 'cancel', talk: id });
    watch('IDLE');
    ctx.redraw();
  };
  return {
    start, end, watch,
    get mine() { return mine; },
    /** the lines under what was asked, while it is at work; at: when it was sent */
    row(at) { if (at !== sat) follow = true; sat = at || 0; show(); setTimeout(stay); return row; },
  };
}
