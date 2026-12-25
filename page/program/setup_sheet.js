// setup_sheet.js - one page to print or keep on the phone beside the mill: the block, where zero is, the tools with
// what each needs, and the cuts in their order. Pure functions: no DOM (test_setup_sheet.mjs).
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** the tools in the order they come in: {tool, minutes, rpm: [low, high], feed: the fastest cut, reach: how far below the
 *  top of the block it goes, low: its lowest Z, in the zero it is cut in}; lengths in inches; feed 0 and rpm [Infinity, 0]: the program does not say. reversed: with M4 (a
 *  tap turns back out: that is none). line: timeline(segments); stations: the program's holdings (stationsOf() in whole_view.js): each counts from the top of what is in its vise, in its own zero */
export function toolUse(program, line, stations = []) {
  const rows = new Map();
  let top = program.workpiece && program.workpiece.max ? program.workpiece.max[2] : 0, k = -1;
  program.result.segments.forEach((s, i) => {
    while (k + 1 < stations.length && i >= stations[k + 1].from) { k += 1; top = stations[k].box.max[2]; }
    if (!s.tool) return;
    if (!rows.has(s.tool)) rows.set(s.tool, { tool: s.tool, minutes: 0, rpm: [Infinity, 0], reversed: false, feed: 0, reach: 0, low: Infinity });
    const r = rows.get(s.tool);
    r.minutes += line.at[i + 1] - line.at[i];
    if (s.type === 'rapid') return;
    if (s.rpm) r.rpm = [Math.min(r.rpm[0], Math.abs(s.rpm)), Math.max(r.rpm[1], Math.abs(s.rpm))];
    if (s.rpm < 0) r.reversed = true;
    r.feed = Math.max(r.feed, s.feed_ipm || 0);
    r.reach = Math.max(r.reach, top - Math.min(s.start[2], s.end[2]));
    r.low = Math.min(r.low, s.start[2], s.end[2]);
  });
  return [...rows.values()];
}

/** how far a tool must stick out of its holder, in inches: what the plan has found (q: sticksOf()'s in part_reach.js), and more where the program
 *  goes deeper by now, or its block is higher; row: toolUse()'s; far: what the clamps ask for as they stand now (part_clamps.js). null: nobody has worked it out */
export const sticksOut = (row, q, far = 0) => { const goes = (row && row.reach) || 0, own = q && q.out > 0 ? q.out + Math.max(0, goes - q.deep) : null; return far > 0 ? Math.max(own ?? goes, far) : own; };

/** d: {name, side: which of the part's sides this is and how it stands for it, from, date, picture: a data: address or '', size, material, zero, minutes, checked, load: what has to be loaded before it starts, a line for each tool (tool_levels.js), or [],
 *      warn: what the card warns of besides, in sentences,
 *      tools: [{tool, place: of the changer, or '', name, rpm, feed, reach, low: its lowest Z, as text, out: how far it must stick out, or '', say: what it must be besides, time}], nose: how wide a holder may be, as text,
 *      photos: [{src, words}] of the clamped part (next_photos.js), those of a page's holding on that page,
 *      many: how many in one go, and how they lie, or '', units: {feed, len}, cuts: [{title, steps: [{title, detail}]}], notes: [], pages: one for each holding of a whole part, {title, says: what to do for it, picture, facts: [[name, text]], cuts: [text]} (pagesOf() in next_whole.js)}, all of it text. inside: it is shown in the
 *      interface, which has the button to print it */
export function sheetHtml(d, inside = false) {
  const photos = (list) => { const good = (list || []).filter((q) => /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(q.src)); return good.length ? `<div class="photos">${good.map((q) => `<figure><img src="${q.src}" alt=""><figcaption>${esc(q.words)}</figcaption></figure>`).join('')}</div>` : ''; };
  const cell = (v, right) => `<td${right ? ' class="r"' : ''}>${esc(v)}</td>`;
  const facts = [['Side', d.side], ['Parts', d.many], ['Block', [[d.size, d.material].filter(Boolean).join(', '), d.blockSays].filter(Boolean).join('. ')], ['Held', d.held], ['Zero', d.zero], ['Time', d.minutes], ['Check', d.checked]].filter(([, v]) => v);
  const outs = d.tools.some((t) => t.out), placed = d.tools.some((t) => t.place);
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(d.name)} setup sheet</title>
<style>
body { font: 15px/1.45 "Segoe UI", system-ui, sans-serif; color: #111; background: #fff; max-width: 820px; margin: 24px auto; padding: 0 16px; }
h1 { font-size: 26px; margin: 0; } h2 { font-size: 16px; margin: 22px 0 6px; } h3 { font-size: 14px; margin: 10px 0 2px; } p { margin: 2px 0; } .warn { font-weight: 600; margin-top: 8px; } .mind { font-weight: 600; border-left: 4px solid #b00; padding-left: 10px; margin: 6px 0; } .dim { color: #555; }
.top { display: flex; gap: 20px; align-items: flex-start; flex-wrap: wrap; } .top > div { flex: 1 1 300px; } .lies svg { width: 100%; max-height: 420px; } .lies rect, .lies path { fill: none; stroke: #555; stroke-width: 1; vector-effect: non-scaling-stroke; } .lies .plate { stroke: #111; stroke-width: 2; } .lies .part { stroke: none; } .lies .clamp { fill: #ddd; } .lies text { font-family: "Segoe UI", system-ui, sans-serif; font-weight: 600; }
.top img { width: 360px; min-width: 0; max-width: 100%; aspect-ratio: 4 / 3; object-fit: cover; border-radius: 8px; }
dl { display: grid; grid-template-columns: auto 1fr; gap: 4px 14px; margin: 14px 0 0; } dt { color: #555; } dd { margin: 0; font-weight: 600; }
table { width: 100%; border-collapse: collapse; } th { text-align: left; font-size: 12px; color: #555; font-weight: 600; } th, td { padding: 5px 8px 5px 0; border-bottom: 1px solid #ccc; vertical-align: top; } .r { text-align: right; } td:first-child { font-weight: 700; white-space: nowrap; }
ol { margin: 0; padding-left: 22px; } .check td:first-child { font-weight: 400; } .check td:last-child { width: 30%; } .cuts { columns: 2; column-gap: 28px; } .cuts section { break-inside: avoid; } button { font: 600 15px system-ui; padding: 10px 18px; margin-bottom: 18px; }
@media (max-width: 600px) { .cuts { columns: 1; } table { font-size: 13px; } } @media print { button { display: none; } body { margin: 0; } h2, h3, thead { break-after: avoid; } thead, tr { break-inside: avoid; } .holding { break-before: page; margin-top: 0; border-top: 0; } }
.holding { margin-top: 34px; padding-top: 14px; border-top: 2px solid #111; } .holding h2 { font-size: 21px; margin-top: 0; } .holding .says { font-size: 17px; margin: 0 0 12px; } .holding .top img { width: 420px; } .holding ol { margin-top: 8px; }
.photos { display: flex; flex-wrap: wrap; gap: 14px; margin: 14px 0; } .photos figure { margin: 0; break-inside: avoid; } .photos img { max-width: 100%; max-height: 300px; border-radius: 8px; } .photos figcaption { font-size: 13px; color: #555; }
</style></head><body>
${inside ? '' : '<button onclick="print()">Print</button>\n'}<div class="top"><div><h1>${esc(d.name)}</h1><p class="dim">${esc([d.from, d.date].filter(Boolean).join(', '))}</p>
<dl>${facts.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl></div>${/^data:image\//.test(d.picture || '') ? `<img src="${esc(d.picture)}" alt="The finished cut">` : ''}</div>
${(d.warn || []).length ? `<h2>Mind this first</h2>${d.warn.map((x) => `<p class="mind">${esc(x)}</p>`).join('')}\n` : ''}${photos(d.photos)}${d.lie ? `<h2>How they lie</h2><div class="lies">${d.lie}</div>\n` : ''}${(d.load || []).length ? `<h2>Load these tools</h2>${d.load.map((x) => `<p>${esc(x)}</p>`).join('')}\n` : ''}<h2>Tools</h2>
<table><thead><tr><th>Tool</th>${placed ? '<th>Place</th>' : ''}<th></th><th class="r">Speed, rpm</th><th class="r">Feed, ${esc(d.units.feed)}</th><th class="r">${outs ? 'Lowest Z' : 'Goes down'}, ${esc(d.units.len)}</th>${outs ? `<th class="r">Sticks out at least, ${esc(d.units.len)}</th>` : ''}<th class="r">Time</th></tr></thead><tbody>
${d.tools.map((t) => `<tr>${cell(`T${t.tool}`)}${placed ? cell(t.place || '') : ''}<td>${esc(t.name)}${t.say ? `<br><span class="dim">${esc(t.say)}</span>` : ''}</td>${cell(t.rpm, 1)}${cell(t.feed, 1)}${cell(outs ? t.low ?? '' : t.reach, 1)}${outs ? cell(t.out || '', 1) : ''}${cell(t.time, 1)}</tr>`).join('\n')}
</tbody></table><p class="dim">${outs ? `Lowest Z: from zero${(d.pages || []).length > 1 ? ', each holding\'s own' : ''}, as the machine shows it. Sticks out: from the end of the holder, which may be ${esc(d.nose)} wide there, to the tip. Then it clears the part, the block and the clamps. It may be less than the tool goes down: where the metal over it is gone by then, or is wide open, the holder has room.` : 'Goes down: how far below the top of the block. The tool must stick out at least that much.'}</p>
<p class="warn">Made by experimental software, without any warranty. Check it, simulate it, and run it in the air first.</p>
${d.notes.length ? `<h2>Good to know</h2>${d.notes.map((n) => `<p>${esc(n)}</p>`).join('')}` : ''}
${(d.sizes || []).length ? `<h2>Sizes to check</h2><table class="check"><thead><tr><th>What</th><th>Drawn, ${esc(d.units.len)}</th><th>Measured</th></tr></thead><tbody>${d.sizes.map((q) => `<tr>${cell(q.what)}${cell(q.size)}<td></td></tr>`).join('')}</tbody></table>` : ''}
${(d.pages || []).length ? d.pages.map((p) => `<section class="holding"><h2>${esc(p.title)}</h2>${p.says ? `<p class="says">${esc(p.says)}</p>` : ''}<div class="top">${/^data:image\//.test(p.picture || '') ? `<img src="${esc(p.picture)}" alt="The piece as it goes in">` : ''}<div><dl>${p.facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl></div></div>${photos(p.photos)}<h2>Cuts</h2><ol>${p.cuts.map((c) => `<li>${esc(c)}</li>`).join('')}</ol></section>`).join('\n') : `<h2>Cuts</h2><div class="cuts">${d.cuts.map((s) => `<section>${s.title ? `<h3>${esc(s.title)}</h3>` : ''}<ol>${s.steps.map((q) => `<li>${esc(q.title)}${q.detail ? ` <span class="dim">${esc(q.detail)}</span>` : ''}</li>`).join('')}</ol></section>`).join('')}</div>`}
</body></html>`;
}

/** What the card warns of, for the sheet that goes to the machine: the text of its lines without their buttons. rows: its elements, but: what the sheet says elsewhere */
export const warningsOf = (rows, but = []) => [...new Set((rows || []).filter((q) => /^verdict(?: bad)?$/.test(q.className || '')).map((q) => (q.firstChild && q.firstChild.nodeType === 3 ? q.firstChild.data : '').trim()).filter((t) => t && !but.includes(t)))];

/** true: this G-code calls the control's own cycles, so it only runs where those are installed */
export const needsCycles = (gcode) => /^[^(;]*\bo<dp_\w+>\s*call/im.test(String(gcode || ''));
