// breath.js - long work in steps: what takes a phone some seconds is cut into pieces, and between two of them the page answers whoever touches it.
//   await breath();              goes on when the page has had its turn, nobody has pressed anything for a moment, and nothing is played (held())
//   await breath.still(2500);    goes on when all of that has been so for so long: for work that nobody waits for
const SIGNS = ['pointerdown', 'pointerup', 'wheel', 'keydown'];
export function createBreath({ held = () => false, calm = 350, most = 5000, now = () => performance.now(), wait = (ms) => new Promise((r) => { setTimeout(r, ms); }), page = globalThis } = {}) {
  let last = -Infinity, down = false;
  for (const s of SIGNS) page.addEventListener(s, () => { last = now(); down = s === 'pointerdown' || (down && s !== 'pointerup'); }, { capture: true, passive: true });
  page.addEventListener('pointercancel', () => { down = false; }, { capture: true, passive: true });
  const breath = async () => {
    const from = now();
    await wait(0);
    while (held() || ((down || now() - last < calm) && now() - from < most)) await wait(60);
  };
  breath.still = async (ms, longest = 20000) => {
    const from = now();
    let begun = from;
    while (held() || (now() - Math.max(begun, last) < ms && now() - from < longest)) { if (held()) begun = now(); await wait(100); }
  };
  return breath;
}
