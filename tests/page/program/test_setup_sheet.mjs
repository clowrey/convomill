import test from 'node:test';
import assert from 'node:assert/strict';
import { toolUse, sheetHtml, needsCycles, warningsOf } from '../../../page/program/setup_sheet.js';
import { timeline, zeroParts, longTime } from '../../../planner/read-program/next_steps.js';
import { changeWords } from '../../../planner/speeds-and-feeds/machine_time.js';

const seg = (tool, type, a, b, more = {}) => ({ tool, type, start: a, end: b, line: 1, ...more });
const program = { workpiece: { min: [0, 0, -1], max: [2, 2, 0.05] }, result: { segments: [
  seg(5, 'rapid', [0, 0, 1], [0, 0, 0.1]), seg(5, 'feed', [0, 0, 0.1], [0, 0, -0.2], { feed_ipm: 5, rpm: 1000 }), seg(5, 'feed', [0, 0, -0.2], [2, 0, -0.2], { feed_ipm: 12, rpm: 1400 }),
  seg(2, 'feed', [1, 1, 0], [1, 1, -1.1], { feed_ipm: 3, rpm: 2000 }) ] } };

test('what each tool needs: speeds, the fastest feed, how deep it goes', () => {
  const [a, b] = toolUse(program, timeline(program.result.segments));
  assert.deepEqual([a.tool, a.rpm, a.feed, +a.reach.toFixed(3)], [5, [1000, 1400], 12, 0.25]);
  assert.deepEqual([b.tool, b.rpm, +b.reach.toFixed(3)], [2, [2000, 2000], 1.15]);
  assert.ok(a.minutes > 0.2);
});

test('with several holdings each one counts from the top of what is in its vise', () => {
  // (soft jaws are cut 0.31 deep in a zero of their own, 2.4 lower: the sheet asked for a face mill that sticks out 2.75)
  const p = { ...program, result: { segments: [seg(5, 'feed', [0, 0, 0], [2, 0, -0.2]), seg(7, 'feed', [0, 0, -2.4], [2, 0, -2.71])] } };
  const reach = (stations) => toolUse(p, timeline(p.result.segments), stations).map((t) => +t.reach.toFixed(3));
  assert.deepEqual(reach([{ from: 0, box: { max: [2, 2, 0.05] } }, { from: 1, box: { max: [2, 2, -2.4] } }]), [0.25, 0.31]);
  assert.deepEqual(reach(), [0.25, 2.76]);
});

test('what the program does not say stays open, and a spindle that runs backwards is told', () => {
  const p = { result: { segments: [seg(1, 'feed', [0, 0, 0], [1, 0, -0.1]), seg(2, 'feed', [0, 0, 0], [1, 0, -0.1], { rpm: -2000, feed_ipm: 8 })] } };
  const [a, b] = toolUse(p, timeline(p.result.segments));
  assert.deepEqual([a.feed, a.rpm[1], a.reversed], [0, 0, false]);
  assert.deepEqual([b.rpm, b.reversed, b.feed], [[2000, 2000], true, 8]);
});

test('names and notes from files are text on the sheet, never markup', () => {
  const html = sheetHtml({ name: '<img onerror=1>', from: '"x"', date: '', picture: 'javascript:1', size: '2 × 2', material: '', zero: '', minutes: '1 min', checked: '', units: { feed: 'in/min', len: 'in' }, notes: ['<b>'], cuts: [{ title: 'A&B', steps: [{ title: 'Drill', detail: '4 holes' }] }], tools: [{ tool: 5, name: '1/2 <end> mill', rpm: '1000', feed: '12', reach: '0.25', time: '1:00' }] });
  assert.ok(!/<img|<b>|<end>|javascript:/.test(html));
  assert.match(html, /A&amp;B/);
  assert.match(html, /T5/);
  assert.match(html, /<button onclick="print\(\)">/);
});

test('shown in the interface it has no button of its own, and is the same sheet otherwise', () => {
  const d = { name: 'A', from: '', date: '', picture: '', size: '', material: '', zero: '', minutes: '', checked: '', units: { feed: 'in/min', len: 'in' }, notes: [], cuts: [], tools: [] };
  assert.ok(!sheetHtml(d, true).includes('<button'));
  assert.equal(sheetHtml(d).replace(/<button.*<\/button>\n/, ''), sheetHtml(d, true));
});

test('G-code that calls the control\'s cycles is known; a comment about them is none', () => {
  assert.equal(needsCycles('G20\no<dp_hole> call [1] [2]\n'), true);
  assert.equal(needsCycles('G20\n(o<dp_hole> call)\nG1 X1\n'), false);
});

test('how far a tool goes down counts from what is in the vise in that holding, not from the first block', () => {
  const seg = (tool, z) => ({ tool, type: 'feed', start: [0, 0, 0], end: [1, 0, z], feed_ipm: 10, rpm: 1000 }), p = { workpiece: { max: [4, 4, 0.05] }, result: { segments: [seg(214, 0), seg(119, -0.925), seg(214, -0.925)] } };
  // (the bars of soft jaws, and the part in them: their tops are at -0.625 there)
  const stations = [{ from: 0, box: { max: [4, 4, 0.05] } }, { from: 1, box: { max: [4, 4, -0.625] } }], reach = (s) => Object.fromEntries(toolUse(p, { at: [0, 1, 2, 3] }, s).map((t) => [t.tool, +t.reach.toFixed(3)]));
  assert.deepEqual(reach(stations), { 119: 0.3, 214: 0.3 });
  assert.deepEqual(reach([]), { 119: 0.975, 214: 0.975 });
});

test('a tool that sticks out less than it goes down is no crash on the sheet: how low it goes is a height of the machine, and the words say why', () => {
  const [a, b] = toolUse(program, timeline(program.result.segments));
  assert.deepEqual([a.low, b.low], [-0.2, -1.1]);
  const d = { name: 'A', units: { feed: 'in/min', len: 'in' }, notes: [], cuts: [], nose: '1.5 in', tools: [{ tool: 2, name: 'drill', rpm: '2000', feed: '3', reach: '1.150', low: '-1.100', out: '1.1', time: '1:00' }] }, html = sheetHtml(d);
  assert.match(html, /<th class="r">Lowest Z, in<\/th><th class="r">Sticks out at least, in<\/th>/);
  assert.ok(html.includes('-1.100') && !html.includes('1.150') && !html.includes('Goes down'));
  // (nobody has worked out how far it sticks out: then it is how far it goes down)
  const plain = sheetHtml({ ...d, tools: [{ ...d.tools[0], out: '' }] });
  assert.ok(plain.includes('Goes down, in') && plain.includes('1.150') && !plain.includes('Lowest Z'));
});
test('what the card warns of stands on the sheet, once, and what it says anyway is left out', () => {
  const row = (className, text) => ({ className, firstChild: { nodeType: 3, data: text } }), rows = [row('verdict ok', 'All of it is made'), row('verdict bad', 'T244: its holder hits the block'), row('verdict bad', 'T244: its holder hits the block'), row('dim', 'x'), row('verdict next', 'The other side'), { className: 'verdict bad', firstChild: null }, row('verdict', 'Not checked')];
  const warn = warningsOf(rows, ['Not checked']);
  assert.deepEqual(warn, ['T244: its holder hits the block']);
  const html = sheetHtml({ name: 'A', units: { feed: '', len: '' }, notes: [], cuts: [], tools: [], warn, size: '2 × 2 in', blockSays: 'Square it first.' });
  assert.match(html, /<h2>Mind this first<\/h2><p class="mind">T244: its holder hits the block<\/p>/);
  assert.match(html, /<dd>2 × 2 in\. Square it first\.<\/dd>/);
});
test('the tool changes stand beside the minutes of cutting, by what this shop takes for one', () => {
  const order = [22, 323, 22, 22, 115];
  assert.equal(changeWords(order, 2, longTime), ', and 4 tool changes: about 8 minutes more by hand');
  assert.equal(changeWords(order, 0.1, longTime), ', and 4 tool changes: about 24 seconds more');
  assert.equal(changeWords(order, 0, longTime), ', and 4 tool changes');
  assert.equal(changeWords([5, 5], 2, longTime), '');
});
test('a zero at one edge says so, and no length of nothing', () => {
  const show = (v) => `${v.toFixed(3)} in`;
  assert.deepEqual(zeroParts({ min: [0, -0.5, -1], max: [3, 2, 0] }, show), ['at the left edge and 0.500 in inside the front edge', 'on top of the stock']);
});
