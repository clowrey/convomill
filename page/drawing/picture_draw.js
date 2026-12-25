// picture_draw.js - a drawing or a printed sheet as pictures, PNG or JPG, made in this browser with nothing sent anywhere. The drawing is an SVG with its styles in it, painted on a
// canvas. A sheet is laid out by the browser itself, one column for each page, so that it breaks where the print does; then its pieces (letters, lines, pictures) are painted one by one
// where they lie. Not by an SVG with the page inside (foreignObject): Safari leaves pictures out of those, or gives the canvas back to nobody. Sizes, names and bytes: picture_file.js.
import { CSS, TYPES, JPG_QUALITY, dotsOf, roomFor, withDots, printedHtml, columnsOf, onPaper, covering } from './picture_file.js';

const loaded = (img, src) => new Promise((ok, no) => { img.onload = () => ok(img); img.onerror = () => no(new Error('one of its pictures could not be read')); img.src = src; });
const svgAddress = (svg) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/** a white canvas of w x h inches; with fewer dots where the browser takes no such big one, which it only tells by painting nothing */
function whiteCanvas(doc, w, h, dots, nav) {
  const room = roomFor(nav);
  for (let go = 0; go < 5; go++, room.most /= 2) {
    const size = dotsOf(w, h, dots, room), canvas = doc.createElement('canvas');
    canvas.width = size.w; canvas.height = size.h;
    const c = canvas.getContext('2d');
    if (c) {
      c.fillStyle = '#fff';
      c.fillRect(0, 0, size.w, size.h);
      let there = false;
      try { there = c.getImageData(size.w - 1, size.h - 1, 1, 1).data[3] === 255; } catch { /* no room for it */ }
      if (there) return { canvas, c, ...size };
    }
    canvas.width = canvas.height = 0;
  }
  throw new Error('this browser has no room for a picture of that size');
}
/** the canvas as a file with its size on paper in it; the canvas is given back */
async function fileOf(q, type) {
  const blob = await new Promise((ok) => { q.canvas.toBlob(ok, TYPES[type], JPG_QUALITY); });
  q.canvas.width = q.canvas.height = 0;                // (a phone keeps the room of a canvas for long otherwise)
  if (!blob || blob.type !== TYPES[type]) throw new Error('this browser could not write the picture');
  return new Blob([withDots(new Uint8Array(await blob.arrayBuffer()), q.dots)], { type: TYPES[type] });
}

/** An SVG that has its own styles, of w x h inches -> {blob, w, h, dots, less: with fewer dots than asked for} */
export async function svgPicture(svg, w, h, dots, type, { doc = document, nav = navigator } = {}) {
  const q = whiteCanvas(doc, w, h, dots, nav);
  // (it says it is as big as the canvas: some browsers draw it at its own size first and then stretch it)
  const img = await loaded(new (doc.defaultView.Image)(), svgAddress(svg.replace(/^<svg([^>]*?) width="[^"]*" height="[^"]*"/, `<svg$1 width="${q.w}" height="${q.h}"`)));
  q.c.drawImage(img, 0, 0, q.w, q.h);
  return { blob: await fileOf(q, type), w: q.w, h: q.h, dots: q.dots, less: q.less };
}

// ------------------------------------------------------------------ a sheet
const px = (v) => parseFloat(v) || 0, clear = (c) => c === 'transparent' || /^rgba\(.*, 0\)$/.test(c);
/** an SVG of the page as a picture of its own: what the page's styles say of it is written into it. k: dots in a pixel */
async function svgPiece(svg, k, view) {
  const copy = svg.cloneNode(true), from = [svg, ...svg.querySelectorAll('*')], box = svg.getBoundingClientRect();
  [copy, ...copy.querySelectorAll('*')].forEach((e, i) => {
    const s = view.getComputedStyle(from[i]);
    // (a line that does not grow with its drawing would stay one dot wide)
    const wide = s.vectorEffect === 'non-scaling-stroke' ? px(s.strokeWidth) * k : px(s.strokeWidth);
    e.setAttribute('style', `fill:${s.fill};fill-opacity:${s.fillOpacity};stroke:${s.stroke};stroke-width:${wide};stroke-dasharray:${s.strokeDasharray};vector-effect:${s.vectorEffect};opacity:${s.opacity};font-family:${s.fontFamily.replace(/"/g, "'")};font-size:${s.fontSize};font-weight:${s.fontWeight};text-anchor:${s.textAnchor};dominant-baseline:${s.dominantBaseline}`);
  });
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  copy.setAttribute('width', box.width * k); copy.setAttribute('height', box.height * k);
  return loaded(new view.Image(), svgAddress(new view.XMLSerializer().serializeToString(copy)));
}

/** The head of a table once more on each page that the table goes on to, as a printer has it. (Some browsers do that in columns, too, but don't say where: here it is always done by hand) */
function headsAgain(body, c) {
  const pageOf = (e) => { const r = e.getClientRects()[0], q = body.getBoundingClientRect(); return r ? onPaper(r.left - q.left, r.top - q.top, c).page : 0; };
  for (const table of body.querySelectorAll('table')) {
    if (!table.tHead || table.tHead.getBoundingClientRect().height > c.high / 4) continue;
    let was = pageOf(table.tHead);
    for (const row of [...table.tBodies].flatMap((b) => [...b.rows])) {
      if (pageOf(row) <= was) continue;
      [...table.tHead.rows].forEach((h, i) => { const again = h.cloneNode(true); if (!i) again.style.breakBefore = 'column'; again.style.breakAfter = 'avoid'; row.before(again); });
      was = pageOf(row);
    }
  }
}

/** All that has to be painted, page by page: [[{k: 'fill' | 'word' | 'image', ...}]], in CSS pixels on the paper. body: laid out in columns c */
async function piecesOf(body, c, k) {
  const doc = body.ownerDocument, view = doc.defaultView, corner = body.getBoundingClientRect(), pages = [], range = doc.createRange();
  const put = (r, what) => { const at = onPaper(r.left - corner.left, r.top - corner.top, c); while (pages.length <= at.page) pages.push([]); pages[at.page].push({ x: at.x, y: at.y, w: r.width, h: r.height, ...what }); };
  const word = (t, r, s, more) => put(r, { k: 'word', t, font: [s.fontStyle, s.fontWeight], size: px(s.fontSize), family: s.fontFamily, colour: s.color, ...more });
  const rectsOf = (node, a, b) => { range.setStart(node, a); range.setEnd(node, b); return [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0); };
  function words(node, s) {
    const upper = s.textTransform === 'uppercase';
    for (const m of node.data.matchAll(/\S+/g)) {
      const say = upper ? m[0].toUpperCase() : m[0], rects = rectsOf(node, m.index, m.index + m[0].length);
      if (rects.length === 1) { word(say, rects[0], s); continue; }
      // a word that was broken over two lines, or that changes its letters' font: letter by letter
      let at = m.index;
      for (const letter of m[0]) { for (const r of rectsOf(node, at, at + letter.length).slice(0, 1)) word(upper ? letter.toUpperCase() : letter, r, s); at += letter.length; }
    }
  }
  /** the number before a line of a list, which no text on the page has */
  function mark(li, s) {
    const list = li.parentNode;
    if (s.display !== 'list-item' || s.listStyleType === 'none') return;
    const walk = doc.createTreeWalker(li, 4), text = list.nodeName === 'OL' ? `${(list.start || 1) + [...list.children].indexOf(li)}.` : '•';
    for (let t; (t = walk.nextNode());) {
      const m = /\S+/.exec(t.data), r = m && rectsOf(t, m.index, m.index + 1)[0];
      if (!r) continue;
      const left = [...li.getClientRects()].find((q) => r.top >= q.top - 1 && r.top < q.bottom && r.left >= q.left - 1 && r.left <= q.right) || li.getClientRects()[0];
      word(text, { left: left.left, top: r.top, width: 0, height: r.height }, s, { before: true });
      return;
    }
  }
  function box(e, s) {
    const rects = [...e.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
    rects.forEach((r, i) => {
      if (!clear(s.backgroundColor)) put(r, { k: 'fill', colour: s.backgroundColor });
      const side = (name, x, y, w, h) => { if (w > 0 && h > 0 && s[`border${name}Style`] !== 'none' && !clear(s[`border${name}Color`])) put({ left: x, top: y, width: w, height: h }, { k: 'fill', colour: s[`border${name}Color`] }); };
      const [t, b, l, q] = ['Top', 'Bottom', 'Left', 'Right'].map((n) => px(s[`border${n}Width`]));
      if (i === 0) side('Top', r.left, r.top, r.width, t);
      if (i === rects.length - 1) side('Bottom', r.left, r.bottom - b, r.width, b);
      side('Left', r.left, r.top, l, r.height);
      side('Right', r.right - q, r.top, q, r.height);
    });
  }
  async function walk(e) {
    const s = view.getComputedStyle(e);
    if (s.display === 'none' || s.visibility === 'hidden') return;
    if (e !== body) box(e, s);
    if (e.nodeName === 'IMG') { if (e.naturalWidth) put(e.getBoundingClientRect(), { k: 'image', img: e, cut: s.objectFit === 'cover', round: px(s.borderTopLeftRadius) }); return; }
    if (e.nodeName.toLowerCase() === 'svg') { put(e.getBoundingClientRect(), { k: 'image', img: await svgPiece(e, k, view) }); return; }
    if (e.nodeName === 'LI') mark(e, s);
    for (const child of [...e.childNodes]) { if (child.nodeType === 3) words(child, s); else if (child.nodeType === 1) await walk(child); }
  }
  await walk(body);
  return pages;
}

function paint(c, p, k) {
  const [x, y, w, h] = [p.x, p.y, p.w, p.h].map((v) => v * k);
  if (p.k === 'fill') { c.fillStyle = p.colour; const top = Math.round(y), left = Math.round(x); c.fillRect(left, top, Math.max(1, Math.round(x + w) - left), Math.max(1, Math.round(y + h) - top)); return; }
  if (p.k === 'image') {
    c.save();
    if (p.round) { const r = Math.min(p.round * k, w / 2, h / 2); c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); c.clip(); }
    c.imageSmoothingQuality = 'high';
    if (p.cut) { const q = covering(p.img.naturalWidth, p.img.naturalHeight, w, h); c.drawImage(p.img, q.x, q.y, q.w, q.h, x, y, w, h); } else c.drawImage(p.img, x, y, w, h);
    c.restore();
    return;
  }
  c.font = `${p.font.join(' ')} ${p.size * k}px ${p.family}`;
  c.fillStyle = p.colour;
  const m = c.measureText(p.t), up = m.fontBoundingBoxAscent ?? p.size * k * 0.93, down = m.fontBoundingBoxDescent ?? p.size * k * 0.25, base = y + (h - up - down) / 2 + up;
  if (p.before) { c.fillText(p.t, x - m.width - c.measureText(' ').width, base); return; }
  c.save();
  c.translate(x, base);
  if (m.width > 0) c.scale(w / m.width, 1);           // (small letters are spaced a little otherwise than big ones: the word stays as long as the page has it)
  c.fillText(p.t, 0, 0);
  c.restore();
}

/** A page of the console (setup_sheet.js) as it prints, one picture for each page -> [{blob, w, h, dots, less}]. paper: one of PAPERS; each(n, of): before page n is made */
export async function sheetPictures(html, paper, dots, type, { doc = document, nav = navigator, each = () => {} } = {}) {
  const frame = doc.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.setAttribute('style', 'position:fixed;left:-20000px;top:0;width:1400px;height:1200px;border:0;color-scheme:light');
  try {
    await new Promise((ok, no) => { const t = setTimeout(() => no(new Error('the page did not open')), 20000); frame.onload = () => { clearTimeout(t); ok(); }; frame.srcdoc = printedHtml(html); doc.body.append(frame); });
    const own = frame.contentDocument, view = frame.contentWindow, body = own.body, s = view.getComputedStyle(body), c = columnsOf(paper, px(s.paddingLeft), px(s.maxWidth) || Infinity);
    for (const [name, v] of Object.entries({ 'box-sizing': 'content-box', margin: '0', padding: '0', 'max-width': 'none', width: `${c.wide}px`, height: `${c.high}px`, 'column-width': `${c.wide}px`, 'column-gap': `${c.gap}px`, 'column-fill': 'auto', '-webkit-text-size-adjust': '100%', 'text-size-adjust': '100%', 'text-rendering': 'geometricPrecision' }))      // (the last: letters as wide as in print, not as they fit the screen's dots)
      body.style.setProperty(name, v, 'important');
    for (const h of own.querySelectorAll('thead')) h.style.breakInside = 'auto';
    if (own.fonts) await own.fonts.ready;
    await Promise.all([...own.images].map((i) => (i.decode ? i.decode().catch(() => {}) : null)));
    if ([...own.images].some((i) => !i.naturalWidth)) throw new Error('one of its pictures could not be read');
    headsAgain(body, c);
    const k = dots / CSS, pages = (await piecesOf(body, c, k)).filter((p) => p.length), out = [];
    for (const [i, list] of pages.entries()) {
      each(i + 1, pages.length);
      await new Promise((ok) => { setTimeout(ok, 0); });                  // (so that the button can say it)
      const q = whiteCanvas(doc, paper.w, paper.h, dots, nav);
      for (const p of list) paint(q.c, p, q.dots / CSS);
      out.push({ blob: await fileOf(q, type), w: q.w, h: q.h, dots: q.dots, less: q.less });
    }
    return out;
  } finally { frame.remove(); }
}
