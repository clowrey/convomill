// soon.js - when the page loads what builds a part (part_engine.js: some 50 MB the first time, and some seconds each time) before anybody has asked for a part: so that it is
// there when it is needed, and is in nobody's way. The first picture comes first; then it waits until nobody has touched the page for a while. What was never loaded here
// is fetched like that only over a line that is known to be good. Who presses New, or brings a drawing, gets it at once. Tests: test_soon.mjs.
export const STILL = { known: 1000, fresh: 5000 };         // ms
const SIGNS = ['pointerdown', 'pointermove', 'wheel', 'keydown', 'touchstart'];

/** bytes a second that the page itself came with, null: too little came over the line to say. Only of the public copy: the machine's own page comes from next to it, and the rest from afar */
export function speedOf(files = globalThis.publicCopy ? performance.getEntriesByType('resource') : []) {
  const came = files.filter((f) => f.transferSize > 20000 && f.responseEnd > f.requestStart && f.requestStart > 0).sort((p, q) => p.requestStart - q.requestStart), bytes = came.reduce((n, f) => n + f.transferSize, 0);
  let ms = 0, end = 0;
  for (const f of came) { ms += Math.max(0, f.responseEnd - Math.max(end, f.requestStart)); end = Math.max(end, f.responseEnd); }          // (several at once count once)
  return bytes > 300000 && ms > 0 ? (bytes / ms) * 1000 : null;
}
const QUICK = 2e6;                                          // bytes a second: all of it in half a minute
/** a phone: small, and for fingers. Some don't say whether they are on Wi-Fi or on a line that is paid for by the megabyte */
export const isPhone = (page = globalThis) => !!page.matchMedia && page.matchMedia('(pointer: coarse)').matches && !!page.screen && Math.min(page.screen.width, page.screen.height) < 600;
/** true: quick and not paid for by the megabyte, false: slow, or it is, null: nobody knows. (A browser that has not measured its line says 1.5 Mbit/s: that is no answer) */
export function goodLine(line = globalThis.navigator && navigator.connection, speed = speedOf(), phone = isPhone()) {
  if (line && (line.saveData || line.type === 'cellular' || (line.effectiveType && line.effectiveType !== '4g'))) return false;
  if (phone && speed !== null && speed >= QUICK && !(line && /^(wifi|ethernet)$/.test(line.type))) return null;
  if (speed !== null) return speed >= QUICK;
  return line && line.downlink >= 4 ? true : null;
}
/** may it be fetched without being asked for: known: it is in the browser already, null: it would not be kept there, and fetched again with each page */
export const unasked = ({ known, line = goodLine(), memory = globalThis.navigator && navigator.deviceMemory }) => !!known || (known !== null && line === true && !(memory < 4));

/** act() once: when shown() is true, and then nobody has touched the page for ms() (null: not now). stop(): not any more */
export function whenStill({ shown, ms, act, now = () => performance.now(), every = (f) => setInterval(f, 250), never = clearInterval, page = globalThis }) {
  let last = now(), stood = false;
  const touched = () => { last = now(); };
  const stop = () => { never(tid); for (const s of SIGNS) page.removeEventListener(s, touched, true); };
  const tid = every(() => {
    if (!stood) { stood = !!shown(); last = now(); return; }
    const wait = ms();
    if (wait === null || now() - last < wait || (page.document && page.document.hidden)) return;
    stop();
    act();
  });
  for (const s of SIGNS) page.addEventListener(s, touched, { capture: true, passive: true });
  return stop;
}
