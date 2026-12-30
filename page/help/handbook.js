// handbook.js - the handbook (handbook.html) one page at a time: which page an address means, the one before and after it, finding a word, and printing.
// Without this script all pages stand under each other. startBook() is given its page and window by the tests.

/** the page that an address is on: a page's own id, or that of a word or a tool in it. null: there is no such place */
export function pageOf(doc, id) {
  const at = id && doc.getElementById(id);
  return (at && at.closest('article, nav')) || null;
}
/** the pages in which every word that is typed can be found, those with it in their title first: [{id, title, says}]; says: the place, a few words of it */
export function findIn(pages, text) {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const all = [];
  for (const { id, title, text: t } of pages) {
    const low = t.toLowerCase(), head = title.toLowerCase();
    if (!words.every((w) => low.includes(w))) continue;
    const i = low.indexOf(words[0], words.every((w) => head.includes(w)) ? head.length : 0), from = i < 0 ? 0 : Math.max(0, t.lastIndexOf(' ', Math.max(0, i - 24)) + 1);
    all.push({ id, title, says: `${from ? '\u2026 ' : ''}${t.slice(from, from + 90).trim()} \u2026`, top: words.every((w) => head.includes(w)) ? 0 : 1 });
  }
  return all.sort((a, b) => a.top - b.top).map(({ id, title, says }) => ({ id, title, says }));
}

export function startBook(doc = document, win = window) {
  const $ = (id) => doc.getElementById(id), nav = $('contents'), pages = doc.querySelectorAll('article');
  const said = (p) => p.querySelector('h2').textContent, plain = (p) => p.textContent.replace(/\s+/g, ' ').trim();
  const text = [...pages].map((p) => ({ id: p.id, title: said(p), text: plain(p) }));
  const list = doc.createElement('div');
  list.setAttribute('id', 'hb-found');
  list.hidden = true;
  nav.before(list);
  doc.body.classList.add('js');
  // (beside the page its name stands over it already)
  if (win.parent && win.parent !== win) { doc.body.classList.add('beside'); $('hb-top').textContent = 'All pages'; }
  for (const id of ['hb-find', 'hb-print', 'hb-foot']) $(id).hidden = false;
  let now = null;
  function show(id) {
    const page = pageOf(doc, id) || nav, all = [...pages], i = all.indexOf(page);
    find('');
    if (page !== now) { for (const p of [nav, ...all]) p.classList.toggle('now', p === page); now = page; }
    for (const [name, to, way] of [['hb-prev', page === nav ? null : all[i - 1] || nav, (t) => `\u2039 ${t}`], ['hb-next', all[i + 1], (t) => `${t} \u203a`]]) {
      const a = $(name);
      a.hidden = !to;
      if (to) { a.textContent = way(to === nav ? 'Contents' : said(to)); a.setAttribute('href', `#${to.id}`); }
    }
    const at = id && $(id);
    if (at && at !== page) at.scrollIntoView({ block: 'start' }); else win.scrollTo(0, 0);
  }
  function find(what) {
    if (!what) $('hb-find').value = '';
    list.hidden = !what.trim();
    if (now) now.classList.toggle('now', list.hidden);
    $('hb-foot').hidden = !list.hidden;
    if (list.hidden) return;
    const got = findIn(text, what);
    list.replaceChildren(...(got.length ? got.map((q) => {
      const p = doc.createElement('p'), a = doc.createElement('a'), s = doc.createElement('div');
      a.textContent = q.title;
      a.setAttribute('href', `#${q.id}`);
      a.onclick = () => { if (now && now.id === q.id) show(q.id); };          // (its address is there already: nothing would happen)
      s.textContent = q.says;
      p.append(a, s);
      return p;
    }) : [doc.createTextNode('Nothing found')]));
  }
  const here = () => show(String(win.location.hash || '').slice(1));
  win.addEventListener('hashchange', here);
  $('hb-find').oninput = () => find($('hb-find').value);
  // the page that is open, or from the contents the whole book
  $('hb-print').onclick = () => { doc.body.classList.toggle('all', now === nav); win.print(); };
  win.addEventListener('afterprint', () => doc.body.classList.remove('all'));
  here();
  return { show, find };
}
if (typeof document !== 'undefined' && document.getElementById('hb-top')) startBook();
