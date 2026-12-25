// next_waiting.js - what somebody has set up for a program and not made yet: the sizes that are typed, what is chosen in the list of cuts, how many, the tools for this job, how the
// block lies and is held with its clamps. It is kept with its part on the service (part_history.py) as it is typed, so it is here again after a reload, after another
// program was open in between, and in another browser. Making the program takes it away; so does "Leave it as it was".
// Kept is not saved: "Saved" by the program's name means that it is as it was when somebody pressed Save (next_save.js). While a new part is begun nothing of this is on the page, and
// what is kept stays as it was (hold, let).

const SOON = 500;            // ms after the last change

/**
 * ctx: {get(url), post(url, body), title(): the open program's file, or '', version(): of the program that is open, may(): this page may change something, busy(): something is being made, told(name): it is here again, aside(): a new part is begun, and nothing of the open one is on the page,
 *   box: {get(name) -> {set, saved, of} or null, put(name, that), of(): a mark of the open program: what waited for it as it was before it was made again is in it}: a place in the browser, for a service that keeps nothing (a demo), or nothing,
 *   parts: {name: {get(): what waits there, or null, put(v): there it is again; null: nothing waits; false: not possible yet}}, later(f, ms), never(id): for tests}
 */
export function createWaiting(ctx) {
  const later = ctx.later || ((f, ms) => setTimeout(f, ms)), never = ctx.never || clearTimeout;
  let at = '', last = 'null', todo = {}, tid = 0, no = 0, on = false, sending = null, seen = null, saved = 'null', held = null, off = false;
  /** the service, or the browser where that keeps nothing */
  let mine = false;
  async function ask(title) { const v = await ctx.get(`/api/history?name=${encodeURIComponent(title)}&waits=1`); mine = !v.on && !!ctx.box; const got = mine && ctx.box.get(title); return mine ? { on: true, waits: got && got.of === ctx.box.of() ? got : null } : v; }
  async function tellIt(body) {
    if (!mine) return ctx.post('/api/history', { action: 'waiting', ...body });
    const was = ctx.box.get(body.name) || {}, of = body.name === ctx.title() ? ctx.box.of() : was.of, saved1 = body.save ? body.set : (was.of === of && was.saved) || null;
    ctx.box.put(body.name, body.set || saved1 ? { set: body.set, saved: saved1, of } : null);
    return { ok: true };
  }
  const plain = (v) => (v === undefined || v === null ? null : JSON.parse(JSON.stringify(v)));
  /** all that waits now, also what could not be put back yet: {part: ...}, or null */
  function now() {
    const out = { ...todo };
    for (const [name, p] of Object.entries(ctx.parts)) { const v = plain(p.get()); if (v !== null) out[name] = v; }
    return Object.keys(out).length ? out : null;
  }
  // (in the same order whoever wrote it)
  const text = (v) => JSON.stringify(v, (_k, q) => (q && typeof q === 'object' && !Array.isArray(q) ? Object.fromEntries(Object.entries(q).sort(([a], [b]) => (a < b ? -1 : 1))) : q));
  const here = () => on && at !== '' && at === ctx.title();
  /** what waits, as text: while it is held, what it was then */
  const nowText = () => (held ? held.text : text(now()));
  function putBack() { for (const [name, v] of Object.entries(todo)) if (!ctx.parts[name] || ctx.parts[name].put(v) !== false) delete todo[name]; }
  async function send() {
    never(tid);
    tid = 0;
    if (held || !here() || ctx.busy() || !ctx.may()) return;
    if (Object.keys(todo).length) putBack();
    const set = now(), said = text(set), title = at;
    if (said === last) return;
    const was = last;
    last = said;
    sending = tellIt({ name: title, version: ctx.version(), set });
    const r = await sending;
    sending = null;
    if (!r.ok && at === title && last === said) last = was;           // (no connection: it is tried again with the next change)
  }
  return {
    /** something was typed or chosen, perhaps */
    tell() { if (!held && here() && !tid) tid = later(send, SOON); },
    /** it is written down now: another program is about to be opened */
    async flush() { if (tid || here()) await send(); if (sending) await sending; },
    /** another program has arrived, or this one was made: its card still has what was typed before */
    gone() { at = ''; held = null; saved = 'null'; no += 1; never(tid); tid = 0; },
    /** and now all that is on its card is there */
    async arrived() {
      const mine = (no += 1), title = ctx.title();
      at = '';
      never(tid);
      tid = 0;
      if (!title) return;
      const v = await ask(title);
      if (mine !== no || title !== ctx.title()) return;
      on = !!v.on;
      off = !on;
      if (!on) return;
      const set = v.waits ? v.waits.set : null;
      last = text(set);
      saved = text((v.waits && v.waits.saved) || null);
      // (a new part is begun on the page, as after the page was loaded again: that stays there, and this waits until the open one is back)
      if (ctx.aside && ctx.aside()) { at = title; todo = {}; held = { text: last, set }; return; }
      // (what was typed since it arrived is newer)
      todo = Object.fromEntries(Object.entries(set || {}).filter(([name]) => ctx.parts[name] && ctx.parts[name].get() === null));
      const names = Object.keys(todo);
      at = title;
      putBack();
      if (names.length) ctx.told(title);
      if (text(now()) !== last) this.tell();
    },
    /** another page may have changed it. version: of all that is kept */
    async onVersion(version) {
      if (version === undefined || version === seen) return;
      const first = seen === null;
      seen = version;
      if (first || held || !here() || ctx.busy()) return;
      const mine = no, title = at, v = await ask(title);
      if (mine !== no || !here() || ctx.busy() || held || !v.on) return;
      const set = v.waits ? v.waits.set : null, said = text(set);
      saved = text((v.waits && v.waits.saved) || null);
      if (said === last || text(now()) !== last) return;             // (what is being typed here goes on)
      last = said;
      todo = { ...set };
      for (const [name, p] of Object.entries(ctx.parts)) if (!(name in todo) && p.get() !== null) p.put(null);
      putBack();
    },
    /** all that waits is written down: the page may be left */
    get safe() { return here() && nowText() === last; },
    /** something is set up that nobody has saved. (Where nothing is kept, whatever is set up is not) */
    get unsaved() { return off ? nowText() !== 'null' : at !== '' && at === ctx.title() && nowText() !== saved; },
    /** what somebody saved last, for whoever takes the rest away again */
    get savedSet() { return JSON.parse(saved); },
    /** of a program that is not open any more */
    other: (name, set) => tellIt({ name, set }),
    /** Save was pressed. true: it is kept so */
    async save() {
      await this.flush();
      if (!on || !here()) return nowText() === 'null';
      const set = JSON.parse(nowText()), r = await tellIt({ name: at, version: ctx.version(), set, save: true });
      if (r.ok) { last = saved = text(set); }
      return !!r.ok;
    },
    /** nothing of it is on the page for a while: what is kept is how it is now */
    hold() { if (held) return; const t = text(now()); if (here()) send(); held = { text: t, set: JSON.parse(t) }; },
    /** it is on the page again: what went off it meanwhile is put back */
    let() {
      if (!held) return;
      const { set } = held;
      held = null;
      if (!here()) return;
      for (const [name, v] of Object.entries(set || {})) if (ctx.parts[name] && plain(ctx.parts[name].get()) === null) todo[name] = v;
      putBack();
      this.tell();
    },
    /** how all of it is now, and that again: for Undo */
    snap: () => (here() && !held ? now() : null),
    again(set) { if (!here() || held) return; todo = { ...(set || {}) }; putBack(); this.tell(); },
    get on() { return on; },
  };
}
