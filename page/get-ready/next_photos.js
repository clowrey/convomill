// next_photos.js - photos of the clamped part: taken with the phone (or picked) at Get ready, at a turn and at the end, kept with the program (photos.py), and shown
// where the part is clamped the next time. A picture is made small and turned the right way up here, by drawing it anew: what a phone writes into its pictures, such
// as the place, is not drawn and so does not go along. (The service takes it out once more.) Drawn into Get ready, the big view, 3 Program and the setup sheet.

export const SIDE = 1280, BYTES = 480_000;          // the longer side in pixels, and how much a picture may have
/** the size a picture is drawn in: never larger than it is */
export function fitIn(w, h, most = SIDE) { const k = Math.min(1, most / Math.max(w, h, 1)); return [Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))]; }
const day = (seconds) => new Date(seconds * 1000).toLocaleDateString();
/** what stands under one: 'So it was clamped last time (12/3/2026)' */
export function photoWords(q) {
  const what = !q.holding ? 'The finished part' : 'So it was clamped last time';
  return `${what}, ${day(q.at)}${q.same ? '' : '. The program was changed since'}`;
}

/** A picture file as a small JPEG, base64. win: for the test */
export async function smallOf(file, win = window) {
  const url = win.URL.createObjectURL(file), img = new win.Image();
  try {
    img.src = url;
    await img.decode();                      // (a browser draws it the way up that the phone has noted)
    for (const [side, good] of [[SIDE, 0.82], [SIDE, 0.6], [960, 0.6], [640, 0.5]]) {
      const [w, h] = fitIn(img.naturalWidth, img.naturalHeight, side), c = win.document.createElement('canvas');
      Object.assign(c, { width: w, height: h });
      const g = c.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, w, h);
      g.drawImage(img, 0, 0, w, h);
      const [, data] = c.toDataURL('image/jpeg', good).split('base64,');
      if (data && data.length <= BYTES * 4 / 3) return data;
    }
    return '';
  } catch { return ''; } finally { win.URL.revokeObjectURL(url); }
}

/**
 * box: the element in 3 Program. ctx: {el, get(url), post(url, body), say, info, ask(question, yes): Promise, may(): the person may change things, program(): the file's name or '', many(): how many holdings
 *  it has, changed(): something new is to be drawn, win}
 */
export function createPhotos(box, ctx) {
  const { el } = ctx, win = ctx.win || window, doc = box.ownerDocument || win.document;
  let of = '', version = null, list = [], no = 0, busy = false, drawn = '', open = false, large = 0, picker = null;
  const pictures = new Map(), asked = new Set();
  const button = (text, act, title = '', cls = 'quiet') => { const b = el('button', cls, text); b.type = 'button'; b.title = title; b.disabled = busy; b.onclick = act; return b; };
  function redraw() { render(); ctx.changed(); }
  function took(got) { if (got && Array.isArray(got.photos)) { list = got.photos; for (const id of pictures.keys()) if (!list.some((q) => q.id === id)) pictures.delete(id); for (const q of list) if (q.sheet) picture(q); } }
  async function load() {
    const mine = (no += 1), name = of, got = name ? await ctx.get(`/api/photos?program=${encodeURIComponent(name)}`).catch(() => null) : { photos: [] };
    if (mine !== no) return;
    took(got);
    redraw();
  }
  /** its data: address, or '' until it is here */
  function picture(q) {
    if (pictures.has(q.id)) return pictures.get(q.id);
    const name = of, key = `${name} ${q.id}`;
    if (!asked.has(key)) {
      asked.add(key);
      ctx.get(`/api/photos?program=${encodeURIComponent(name)}&id=${q.id}`).then((r) => {
        asked.delete(key);
        if (name === of && r && r.ok && /^[A-Za-z0-9+/]+=*$/.test(r.photo.data)) { pictures.set(q.id, `data:image/jpeg;base64,${r.photo.data}`); redraw(); }
      }).catch(() => asked.delete(key));
    }
    return '';
  }
  async function act(body) {
    const name = of;
    no += 1;
    const r = await ctx.post('/api/photos', { ...body, program: name });
    if (name === of && r.ok) took(r);
    (r.ok ? ctx.info : ctx.say)(r.message || 'That did not work');
    redraw();
    return r.ok;
  }
  /** camera: the phone's camera opens at once, else a picture is chosen */
  function take(holding, when, camera) {
    if (picker) picker.remove();              // (one that was left without a picture)
    const q = picker = el('input'), name = of;
    Object.assign(q, { type: 'file', accept: 'image/*', hidden: true });
    if (camera) q.setAttribute('capture', 'environment');
    q.onchange = async () => {
      const f = q.files && q.files[0];
      q.remove();
      if (!f || busy) return;
      busy = true;
      redraw();
      const data = await smallOf(f, win);
      busy = false;
      // (another program may have been opened meanwhile)
      if (name !== of) ctx.say('Another program was opened: the photo was not kept'); else if (!data) ctx.say('This picture can\'t be read'); else await act({ action: 'add', holding, when, data });
      redraw();
    };
    doc.body.append(q);
    q.click();
  }
  function shot(q, words) {
    const f = el('figure', `photo${large === q.id ? ' large' : ''}`), src = picture(q), b = el('button', 'quiet');
    b.type = 'button';
    b.title = large === q.id ? 'Smaller' : 'Larger';
    b.onclick = () => { large = large === q.id ? 0 : q.id; redraw(); };
    if (src) { const i = el('img'); i.setAttribute('src', src); i.setAttribute('alt', words); b.append(i); } else b.append('One moment');
    f.append(b, el('figcaption', '', words));
    return f;
  }
  const takers = (holding, when, words = 'Take a photo') => [button(busy ? 'One moment' : words, () => take(holding, when, true), 'With the camera of this phone', ''), button('Choose a picture', () => take(holding, when, false), 'One that is taken already')];
  const titleOf = (n) => (!n ? 'Finished' : ctx.many() > 1 ? `Holding ${n}` : 'Clamped');

  /** all of them, in 3 Program */
  function render() {
    const may = ctx.may();
    box.hidden = !of || (!list.length && !may);
    if (box.hidden) { drawn = ''; box.replaceChildren(); return; }
    const now = JSON.stringify([of, list, open, busy, may, large, ctx.many(), [...pictures.keys()]]);
    if (now === drawn) return;
    drawn = now;
    const d = el('details', 'lie');
    d.open = open;
    d.ontoggle = () => { if (open !== d.open) { open = d.open; render(); } };
    d.append(el('summary', '', `Photos${list.length ? `: ${list.length}` : ''}`));
    if (open) {
      if (!list.length) d.append(el('p', 'dim', 'How the part was clamped, for the next time. Take one at Get ready, at a turn or when it is done.'));
      for (const q of [...list].sort((a, b) => (a.holding || 99) - (b.holding || 99) || b.id - a.id)) {
        const row = el('div', 'photo-row'), bar = el('div', 'extras');
        if (may) {
          const s = button('On the setup sheet', () => act({ action: 'sheet', id: q.id, on: !q.sheet }), q.sheet ? 'Takes it off the setup sheet' : 'Puts it on the setup sheet', q.sheet ? 'on' : 'quiet');
          s.setAttribute('aria-pressed', String(q.sheet));
          bar.append(s, button('Take out', async () => { if (await ctx.ask('Take this photo out? It can\'t be brought back.', 'Take it out')) act({ action: 'drop', id: q.id }); }));
        }
        row.append(shot(q, `${titleOf(q.holding)}, ${day(q.at)}${q.same ? '' : '. The program was changed since'}`), bar);
        d.append(row);
      }
      if (may) { const bar = el('div', 'extras'); bar.append(...takers(ctx.many() > 1 ? 0 : 1, 'end', 'Take a photo')); d.append(bar); if (ctx.many() > 1) d.append(el('p', 'dim', 'Here it is kept as one of the finished part. One of a holding is taken at Get ready or at its turn.')); }
    }
    box.replaceChildren(d);
  }
  return {
    render, load,
    /** with every state: another program is open, or somebody took one on another page */
    onState(s) { const name = ctx.program(); if (name === of && s.photos_version === version) return; if (name !== of) { list = []; pictures.clear(); large = 0; } of = name; version = s.photos_version; load(); },
    /** for a holding (0: the finished part): what it looked like the last time, and the buttons to take one. Null: there is nothing to show */
    row(holding, when) {
      const last = list.find((q) => q.holding === holding), may = ctx.may();
      if (!of || (!last && !may)) return null;
      const d = el('div', 'photos');
      if (last) d.append(shot(last, photoWords(last)));
      if (may) { const bar = el('div', 'extras'); bar.append(...takers(holding, when)); d.append(bar); }
      return d;
    },
    /** changes when row() would be another one */
    key: () => [of, busy, large, list.map((q) => [q.id, q.same]), [...pictures.keys()]],
    /** those that go on the setup sheet, of one holding, or of all: [{src, words}] */
    onSheet: (n = null) => list.filter((q) => q.sheet && (n === null || q.holding === n) && pictures.get(q.id)).map((q) => ({ src: pictures.get(q.id), words: `${titleOf(q.holding)}, ${day(q.at)}${q.same ? '' : '. The program was changed since'}` })).reverse(),
    get list() { return list; },
  };
}
