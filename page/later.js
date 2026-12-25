// later.js - parts of the page that are not needed for its first picture: each is a module that is fetched when somebody needs it, or, one after the other,
// once the page stands and has nothing to do (bringAll). So a click finds them there, and the first picture does not wait for them.
//   const drawings = later(new URL('./new-part/next_dxf.js', import.meta.url).href);   await drawings.need(): the module;   drawings.now: the module when it is there, else null
// The address is worked out where later() is called, from where that module lies: so what comes is of the same version as the page (page_files.py).
export const GONE = 'A part of this page could not be loaded. Load the page again', NO_NET = 'There is no network, and this needs it once. Try again when it is back';
const all = [];
export function later(url, load = (at) => import(at)) {
  let there = null, coming = null, tries = 0;
  const it = {
    url,
    get now() { return there; },
    need() {
      // (a browser remembers that an address failed: the next try has another one)
      coming ||= load(tries ? `${url}?again=${tries}` : url).then((m) => { there = m; return m; }, (e) => { coming = null; tries += 1; console.warn('later:', url, e); throw new Error(globalThis.navigator && globalThis.navigator.onLine === false ? NO_NET : GONE); });
      return coming;
    },
  };
  all.push(it);
  return it;
}
const quiet = () => new Promise((done) => { if (globalThis.requestIdleCallback) requestIdleCallback(() => done(), { timeout: 3000 }); else setTimeout(done, 50); });
/** all of them, one at a time, each when the page has a moment */
export async function bringAll(wait = quiet, list = all) {
  for (const q of list) { await wait(); await q.need().catch(() => {}); }
}
