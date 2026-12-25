// add_ons.js - what a shop has beside the page, each in a folder of its own under add-ons/. The service names those that are there in the page's head (page_files.py), so
// nothing is asked for that isn't: without its folder the page goes on as if nobody had thought of it. An add-on begins with its add_on.js.

/** What the page asks: .now. without: what it is as long as (and where) the add-on isn't there; begin(module): makes it; then(): from now on it is there */
export function addOn(name, without, begin, then = () => {}) {
  const it = { now: without, there: false }, tag = [...document.querySelectorAll('meta')].find((m) => m.getAttribute('name') === 'add-on' && String(m.getAttribute('content')).includes(`/${name}/`));
  if (tag) it.coming = import(tag.getAttribute('content')).then((m) => { it.now = begin(m); it.there = true; then(); }).catch((e) => console.warn('add-on:', name, e));
  return it;
}
