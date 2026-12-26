// paper_html.js - a quote or an invoice as a page to print or to save as PDF with the browser's own printing, on letter paper as well as on A4, and as CSV for a bookkeeping
// program. Pure functions: no page (test_next_papers.mjs). Every amount on it is the service's (papers.py): nothing is added up here. What a part's price is made
// of ("own": minutes, what an hour costs, what is put on top) is on it only when the paper says so ("breakdown"), and never in a CSV.
import { money } from './next_price.js';
import { centsText, madeOf } from './quote_parts.js';
import { usual } from '../../planner/usual.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const lines = (s) => esc(s).replace(/\n/g, '<br>');
/** money that can be less than nothing */
export const amount = (cents, sign) => (cents < 0 ? `\u2212${money(-cents, sign)}` : money(cents, sign));
/** '2026-12-23' -> 'December 23, 2026': no two countries read it another way */
export function dayWords(iso) {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(iso || '');
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }) : '';
}
export const kindWord = (p) => (p.kind === 'invoice' ? 'Invoice' : 'Quote');
export const nameOf = (p) => (p.no ? `${kindWord(p)} ${p.no}` : `${kindWord(p)}, not finished`);
/** how it stands: {word, tone: ok | amber | bad | ''}. p: a row or a whole paper; paid: what was paid on it */
export function standing(p, today) {
  if (p.state === 'draft') return { word: 'Not finished', tone: 'amber' };
  if (p.state === 'cancelled') return { word: 'Cancelled', tone: '' };
  if (p.kind === 'quote') return p.state === 'accepted' ? { word: 'Accepted', tone: 'ok' } : p.state === 'declined' ? { word: 'Not wanted', tone: '' } : p.until && p.until < today ? { word: 'Run out', tone: '' } : { word: 'Sent', tone: '' };
  if (p.open <= 0) return { word: 'Paid', tone: 'ok' };
  if (p.until && p.until < today) return { word: 'Overdue', tone: 'bad' };
  return { word: (p.paid_sum ?? p.paid) > 0 ? 'Paid in part' : 'Sent', tone: '' };
}
/** whom it is for; where nobody has said it, the made-up one */
export const whoOf = (p) => p.body.customer.name || p.who || '';
/** a part without a name */
export const partName = (i) => `${usual('paper', 'part')} ${i + 1}`;
export const taxWords = (name, rate) => `${name || 'Tax'}, ${rate} %`;
/** a name for its file */
export const fileOf = (p) => `${kindWord(p)}_${p.no || 'not_finished'}`.replace(/[^\w.-]+/g, '_');

/** p: a whole paper as the service gives it. inside: it is shown in the interface, which has the button to print it */
export function paperHtml(p, inside = false) {
  const { body: b, head: h, sums: s } = p, sign = b.sign, m = (c) => esc(amount(c, sign)), picture = (n) => { const d = (p.pictures || {})[n] || ''; return /^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(d) ? d : ''; };
  const pics = b.parts.some((q) => picture(q.picture)), logo = picture(h.logo), invoice = p.kind === 'invoice';
  const facts = [[invoice ? 'Invoice' : 'Quote', p.no], ['Date', dayWords(p.date)], [invoice ? 'Due' : 'Valid until', dayWords(p.until)], ['Your reference', b.ref]].filter(([, v]) => v);
  const row = (what, many, one, sum, img = '', cls = '') => `<tr${cls ? ` class="${cls}"` : ''}>${pics ? `<td class="pic">${img ? `<img src="${img}" alt="">` : ''}</td>` : ''}<td>${what}</td><td class="r">${many}</td><td class="r">${one}</td><td class="r">${sum}</td></tr>`;
  const madeRow = (made) => (made ? [`<tr class="made">${pics ? '<td class="pic"></td>' : ''}<td colspan="4"><p>${esc(made.title)}</p><table><tbody>${made.rows.map(([k, c]) => `<tr><td>${esc(k)}</td><td class="r">${m(c)}</td></tr>`).join('')}</tbody></table></td></tr>`] : []);
  const rows = b.parts.flatMap((q, i) => {
    const at = s.parts[i], others = q.steps.filter((t, k) => k !== q.pick && t.one !== null);
    const what = `<b>${esc(q.name || partName(i))}</b>${[q.size, q.material].filter(Boolean).map((t) => `<br>${esc(t)}`).join('')}${q.note ? `<br>${lines(q.note)}` : ''}${others.length ? `<br><span class="dim">Other numbers: ${others.map((t) => `${t.many} at ${m(t.one)} each`).join(', ')}</span>` : ''}`;
    return at ? [row(what, String(at.many), m(at.one), m(at.goods), picture(q.picture)), ...(at.setup ? [row(`Set-up for ${esc(q.name || partName(i))}, once`, '', '', m(at.setup), '', 'setup')] : []), ...madeRow(b.breakdown ? madeOf(q.own, at, sign) : null)] : [row(what, '', '', 'not said', picture(q.picture))];
  });
  b.extras.forEach((x, i) => rows.push(row(`${esc(x.text || (x.less ? 'Discount' : 'Extra'))}${x.percent === null ? '' : `, ${esc(x.percent)} % of ${m(s.extras[i].of)}`}`, '', '', m(s.extras[i].sum))));
  const paid = p.paid || [], total = [...(s.tax === null ? [] : [['Sum', m(s.net)], [esc(taxWords(b.tax_name, b.tax_rate)), m(s.tax)]]), ['Total', m(s.total), 'all'], ...paid.map((q) => [`Paid, ${dayWords(q.at)}`, m(-q.sum)]), ...(paid.length ? [['Still to pay', m(p.open), 'all']] : [])];
  const band = p.state === 'draft' ? `Not finished: this is no ${invoice ? 'invoice' : 'quote'} yet` : p.state === 'cancelled' ? 'Cancelled: nothing is to be paid on it' : '';
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc([nameOf(p), whoOf(p)].filter(Boolean).join(', '))}</title>
<style>
@page { margin: 16mm 15mm; }
* { box-sizing: border-box; } body { font: 14px/1.45 "Segoe UI", system-ui, sans-serif; color: #111; background: #fff; max-width: 186mm; margin: 24px auto; padding: 0 16px; overflow-wrap: anywhere; }
h1 { font-size: 27px; line-height: 1.2; margin: 0 0 8px; } p { margin: 0; } .dim { color: #555; } .r { text-align: right; white-space: nowrap; }
.top { display: flex; justify-content: space-between; gap: 28px; } .top > div { min-width: 0; } .shop { flex: 1; } .shop b { font-size: 17px; } .shop img { display: block; max-width: 62mm; max-height: 24mm; margin-bottom: 8px; }
dl { display: grid; grid-template-columns: auto auto; gap: 2px 14px; margin: 0; } dt { color: #555; } dd { margin: 0; font-weight: 600; text-align: right; }
.for { margin: 30px 0 26px; } .band { margin: 0 0 18px; padding: 6px 10px; border: 2px solid #111; font-weight: 700; }
table { width: 100%; border-collapse: collapse; } thead { display: table-header-group; } th { text-align: left; font-size: 12px; font-weight: 600; color: #555; } th.r { text-align: right; } th, td { padding: 7px 0 7px 12px; border-bottom: 1px solid #ccc; vertical-align: top; } th:first-child, td:first-child { padding-left: 0; } tr { break-inside: avoid; }
.pic { width: 30mm; } .pic img { display: block; width: 28mm; height: 21mm; object-fit: cover; border-radius: 3px; }
.made p { font-weight: 600; } .made table { width: auto; min-width: 60%; } .made td td { border: 0; padding: 1px 0 1px 18px; } .made, .made td td { font-size: 12.5px; color: #444; } tr:has(+ .made), tr:has(+ .setup) { break-after: avoid; } tr:has(+ .made) > td { border-bottom: 0; } .made > td { padding-top: 0; }
.sums { width: auto; min-width: 74mm; margin: 12px 0 0 auto; break-inside: avoid; } .sums td { border: 0; padding: 3px 0 3px 18px; } .sums .all td { font-size: 17px; font-weight: 700; border-top: 1px solid #111; padding-top: 6px; }
.more { margin-top: 24px; break-inside: avoid-page; } .more b { display: block; } .sample { margin-top: 28px; font-size: 12px; color: #555; } button { font: 600 15px system-ui; padding: 10px 18px; margin-bottom: 18px; }
@media (max-width: 560px) { .top { flex-direction: column; } .pic { width: 64px; } .pic img { width: 60px; height: 45px; } th, td { padding-left: 8px; } }
@media print { button { display: none; } body { margin: 0; padding: 0; max-width: none; font-size: 10.5pt; } .top { flex-direction: row; } }
</style></head><body>
${inside ? '' : '<button onclick="print()">Print</button>\n'}${band ? `<p class="band">${esc(band)}</p>\n` : ''}<div class="top"><div class="shop">${logo ? `<img src="${logo}" alt="">` : ''}<b>${esc(h.name || 'Your shop')}</b>${[h.address, h.contact].filter(Boolean).map((t) => `<p>${lines(t)}</p>`).join('')}${h.tax_no ? `<p>Tax number ${esc(h.tax_no)}</p>` : ''}</div>
<div><h1>${kindWord(p)}</h1><dl>${facts.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl></div></div>
<div class="for"><p class="dim">For</p><p><b>${esc(whoOf(p))}</b></p>${b.customer.address ? `<p>${lines(b.customer.address)}</p>` : ''}${b.customer.tax_no ? `<p>Tax number ${esc(b.customer.tax_no)}</p>` : ''}</div>
<table><thead><tr>${pics ? '<th></th>' : ''}<th>What</th><th class="r">How many</th><th class="r">Each</th><th class="r">Sum</th></tr></thead><tbody>
${rows.join('\n')}
</tbody></table>
<table class="sums"><tbody>${total.map(([k, v, c]) => `<tr${c ? ` class="${c}"` : ''}><td>${k}</td><td class="r">${v}</td></tr>`).join('')}</tbody></table>
${b.text ? `<p class="more">${lines(b.text)}</p>\n` : ''}${invoice && h.pay ? `<p class="more"><b>How to pay</b>${lines(h.pay)}</p>\n` : ''}${h.terms ? `<p class="more"><b>Terms</b>${lines(h.terms)}</p>\n` : ''}${p.sample ? `<p class="sample">${esc(p.sample)}</p>\n` : ''}</body></html>`;
}

// ------------------------------------------------------------------ for a bookkeeping program
/** (text that begins like a formula would be one in a spreadsheet; numbers are given as they are) */
const cell = (v) => { const s = String(v ?? ''), t = !(v instanceof Number) && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
const csv = (rows) => `${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`;
/** cents as a plain number with a point: a cell that is one also when it is less than nothing */
const cash = (c) => (c === null || c === undefined ? '' : Object.assign(new Number(c), { toString: () => centsText(c) }));

/** one line for each paper: rows of the list */
export function listCsv(papers, today) {
  return csv([['Kind', 'Number', 'Date', 'Due or valid until', 'Customer', 'Reference', 'Parts', 'Net', 'Tax name', 'Tax %', 'Tax', 'Total', 'Paid', 'Open', 'Currency', 'State'],
    ...papers.map((p) => [kindWord(p), p.no, p.date, p.until, p.customer, p.ref, p.parts.join('; '), cash(p.net), p.tax_rate === null ? '' : p.tax_name || 'Tax', p.tax_rate ?? '', cash(p.tax), cash(p.total), p.kind === 'invoice' ? cash(p.paid) : '', p.kind === 'invoice' ? cash(p.open) : '', p.sign, standing(p, today).word])]);
}
/** all lines of one paper, each with its number: they add up to the total */
export function paperCsv(p) {
  const { body: b, sums: s } = p, of = [kindWord(p), p.no, p.date, p.until, whoOf(p), b.ref], rows = [];
  const line = (item, text, many, one, sum) => rows.push([...of, item, text, many, cash(one), cash(sum), b.sign]);
  b.parts.forEach((q, i) => {
    const at = s.parts[i];
    if (!at) return;
    line(q.name, [q.size, q.material, q.note].filter(Boolean).join(', ').replace(/\n/g, ' '), at.many, at.one, at.goods);
    if (at.setup) line(`Set-up for ${q.name}`, 'once', 1, at.setup, at.setup);
  });
  b.extras.forEach((x, i) => line(x.text, x.percent === null ? '' : `${x.percent} %`, 1, s.extras[i].sum, s.extras[i].sum));
  if (s.tax !== null) line(b.tax_name || 'Tax', `${b.tax_rate} %`, 1, s.tax, s.tax);
  return csv([['Kind', 'Number', 'Date', 'Due or valid until', 'Customer', 'Reference', 'Item', 'Text', 'How many', 'Each', 'Sum', 'Currency'], ...rows]);
}
