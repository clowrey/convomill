// stop_shown.js - when a phone's bar may go without its E-STOP: only when it is sure that nothing moves and nothing here could make it move. Whatever is not known
// counts as moving, so the button is there for a state that says nothing, or says it in another way. On a wide screen it always stands there (next_sections.css).

/** the views where nothing on the page moves a machine by hand. A view that is not named here has the button */
export const QUIET = new Set(['make', 'project', 'programs', 'tools', 'shop', 'shelf', 'toolcost', 'runs', 'jobs', 'papers', 'examples']);
/** ms that it stays after a page to move the machine by hand was left, and after a command was sent: what was started a moment ago is in no state yet */
export const STAYS_MS = 2000;

/** true: sure that no E-STOP is needed. s: the state of the machine as the service sends it; known: it is heard of just now; view: what the page shows */
export function stopAway(s, { known, view }) {
  if (known !== true || !QUIET.has(view) || !s || !s.sim) return false;
  if (s.fresh !== true) return false;                                                           // the service itself is held up or fails: what it said last is no longer so for sure
  if (s.real !== false && s.machine_on !== false) return false;                                 // a real machine keeps it as long as its power is on
  if (s.estop !== false) return false;                                                          // pressed: it is the way back out
  if (s.interp !== 'IDLE' || s.paused !== false || s.tool_change !== false) return false;       // a program or a typed command: it runs, is held, waits for a tool or a turn
  if (s.sim.active !== false || s.sim.held !== false) return false;                             // tried without the machine
  if (s.moving !== false || s.spindle_dir !== 'STOP' || s.coolant !== false) return false;      // jogged, homed, or something is switched on
  return [s.probe, s.setter, s.inspect, s.check].every((x) => !!x && x.busy === false) && !!s.air && s.air.up === false;
}

/** the button itself. tell({s, known, view}) at every news, sent() with every command to the machine; what it can't work out leaves the button there */
export function createStopShown(button, { now = () => performance.now(), later = setTimeout } = {}) {
  let last = {}, hands = -Infinity, waits = 0;
  function tell(news = {}) {
    if (last.view && !QUIET.has(last.view)) hands = now();
    last = { ...last, ...news };
    let away = false;
    try {
      away = stopAway(last.s, last);
      const left = hands + STAYS_MS - now();
      if (away && left > 0) { away = false; clearTimeout(waits); waits = later(() => tell(), left + 1); }
    } catch { away = false; }
    button.classList.toggle('away', away);
  }
  return { tell, sent() { hands = now(); tell(); } };
}
