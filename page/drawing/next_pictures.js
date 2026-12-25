// next_pictures.js - "Save as PNG" and "Save as JPG", on the drawing of the part and on the setup sheet, beside Print. While the pictures are made the button says so; on a phone or another touch screen they can be
// given to its share sheet as well, by a button that comes when they are ready (a browser opens that only right after a press). Made in picture_draw.js, their names and bytes in picture_file.js.

const LABELS = { png: 'Save as PNG', jpg: 'Save as JPG' }, HINTS = { png: 'A picture with every line sharp, to print or send', jpg: 'A smaller file, which every program opens' };
/** what is said when they are saved */
export function savedWords(files) {
  const f = files[0], many = files.length > 1;
  return `${many ? `${files.length} pictures, one for each page` : 'One picture'}, ${f.dots} dots an inch${files.some((q) => q.less) ? ': more would be too big for this browser' : ''}`;
}

/**
 * ctx: {el, say(text): what went wrong, info(text), save(name, blob, type), make(type, each(n, of)) -> Promise of [{name, blob, dots, less}], nav, view: the browser's, or what a test puts there}
 * -> {buttons: [PNG, JPG, Share], show(yes), able(yes), forget(): what was made is not what is shown any more}
 */
export function pictureButtons(ctx) {
  const { el } = ctx, nav = ctx.nav || navigator, view = ctx.view || globalThis;
  let busy = false, able = true, files = null, shown = true, turn = 0;
  const share = el('button', '', 'Share'), two = Object.keys(LABELS).map((type) => { const b = el('button', '', LABELS[type]); b.title = HINTS[type]; b.onclick = () => go(type, b); return b; });
  share.title = 'To another app on this device, or to its photos';
  const canShare = (list) => { try { return !!(view.matchMedia && view.matchMedia('(pointer: coarse)').matches && nav.canShare && nav.canShare({ files: list })); } catch { return false; } };
  const set = () => { for (const b of two) { b.hidden = !shown; b.disabled = busy || !able; } share.hidden = !shown || !files; share.disabled = busy; };
  const forget = () => { turn += 1; files = null; set(); };
  async function go(type, b) {
    if (busy) return;
    busy = true;
    forget();
    const mine = turn;
    b.textContent = 'Making it';
    try {
      await new Promise((ok) => { setTimeout(ok, 30); });                 // (so that it is seen: the pictures of the 3D view take a moment)
      const made = await ctx.make(type, (n, of) => { if (of > 1) b.textContent = `Page ${n} of ${of}`; });
      for (const [i, f] of made.entries()) { if (i) await new Promise((ok) => { setTimeout(ok, 250); }); ctx.save(f.name, f.blob, f.blob.type); }      // (several at once: some browsers keep only the last)
      ctx.info(savedWords(made));
      const list = typeof File === 'function' ? made.map((f) => new File([f.blob], f.name, { type: f.blob.type })) : [];
      if (mine === turn && list.length && canShare(list)) files = list;
    } catch (e) { console.error(e); ctx.say(`The picture was not made: ${e.message}`); }
    b.textContent = LABELS[type];
    busy = false;
    set();
  }
  share.onclick = async () => { try { await nav.share({ files }); } catch (e) { if (e.name !== 'AbortError') ctx.say(`It could not be shared: ${e.message}`); } };
  set();
  return { buttons: [...two, share], forget, show(yes) { shown = yes; set(); }, able(yes) { able = yes; set(); } };
}
