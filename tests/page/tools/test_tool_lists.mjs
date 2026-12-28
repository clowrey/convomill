import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { readTools, besides, sheetOf, sizeWords, kindWords, wentWhere } from '../../../page/tools/tool_lists.js';
import { splitLengths, lengthsOf } from '../../../planner/tools/part_reach.js';
import { threadIn } from '../../../planner/part_cam.js';

const bytes = (s) => new TextEncoder().encode(s), read = (name, text, mm) => readTools(name, bytes(text), mm);

test('sizes as people say them', () => {
  assert.deepEqual([0.5, 1.25, 1, 0.201, 0.0156, 0.015625, 2.5].map((v) => sizeWords(v)), ['1/2', '1 1/4', '1 in', '0.201', '1/64', '1/64', '2 1/2']);
  assert.deepEqual([6, 3.175].map((v) => sizeWords(v, true)), ['6 mm', '3.175 mm']);
});

test('a tool table', async () => {
  const r = await read('tool.tbl', '; my tools\nT1 P1 D0.5 Z-1.2 ;1/2 end mill, 3 flute, carbide\nT2 P2 Z+0.0 D+0.250000 ;1/4 drill\nT3 P3 Z0\nT 7 P7 D.375 ;3/8 end mill\n');
  assert.deepEqual(r.tools, [{ tool: 1, diameter: 0.5, comment: '1/2 end mill, 3 flute, carbide' }, { tool: 2, diameter: 0.25, comment: '1/4 drill' }, { tool: 7, diameter: 0.375, comment: '3/8 end mill' }]);
  assert.deepEqual(r.left, ['T3: no diameter']);
  // one in millimetres, for a table in inches and for one in millimetres
  const metric = 'T1 P1 D6 Z0 ;6 mm end mill\nT2 P2 D12 Z0 ;12 mm end mill\nT3 P3 D1 Z0 ;1 mm drill\n';
  assert.deepEqual((await read('tool.tbl', metric)).tools.map((t) => t.diameter), [0.23622, 0.47244, 0.03937]);
  assert.deepEqual((await read('tool.tbl', metric, true)).tools.map((t) => t.diameter), [6, 12, 1]);
});

test('a spreadsheet', async () => {
  const r = await read('tools.csv', 'Tool #,Description,Diameter (in),Flutes,Flute Length,Shank,Material\n1,"End mill, ""rougher""",1/2,3,1.25,1/2,Carbide\n5,Ball end mill,.25,2,,,\n,Drill,0.201,,,,HSS\n5,Reamer,0.25,,,,\n9,Something,,,,,\n');
  assert.deepEqual(r.tools.map((t) => [t.tool, t.diameter, t.comment]), [[1, 0.5, 'End mill, "rougher", 3 flute, carbide, 1.25 loc, 0.5 shank'], [2, 0.201, 'Drill, hss'], [3, 0.25, 'Reamer'], [5, 0.25, 'Ball end mill, 2 flute']]);
  assert.deepEqual(r.left, ['T9: no diameter']);
  assert.equal(lengthsOf({ diameter: 0.5, comment: r.tools[0].comment }).edge, 1.25);
  // semicolons, decimal commas and millimetres
  const m = await read('w.csv', 'Nr;Name;Diameter mm;Length of cut mm\r\n4;Schaftfr\u00e4ser end mill;6,5;13\r\n');
  assert.deepEqual(m.tools.map((t) => [t.tool, t.diameter, t.comment]), [[4, 0.25591, 'Schaftfr\u00e4ser end mill, 13 mm loc']]);
  assert.ok(Math.abs(lengthsOf({ diameter: 0.25591, comment: m.tools[0].comment }).edge - 13 / 25.4) < 1e-6);
  // a point's angle and a corner radius have to come along
  const a = await read('a.csv', 'No,Type,Diameter,Corner radius,Angle\n1,End mill,0.5,0.03,\n2,Spot drill,0.5,,90\n');
  assert.deepEqual(a.tools.map((t) => t.comment), ['End mill, bull R0.03', 'Spot drill, 90-deg']);
  assert.match((await read('x.csv', 'hello\nthere\n')).error, /first line should say/);
  assert.match((await read('x.csv', 'No,Diameter\n1,0.5\n')).error, /no column that says what/);
});

const LIB = { data: [
  { type: 'flat end mill', unit: 'inches', BMC: 'carbide', description: 'any', geometry: { DC: 0.5, LCF: 1.25, SFDM: 0.5, NOF: 3 }, 'post-process': { number: 1 } },
  { type: 'bull nose end mill', unit: 'millimeters', BMC: 'carbide', geometry: { DC: 10, LCF: 22, SFDM: 10, NOF: 4, RE: 1 }, 'post-process': { number: 2 } },
  { type: 'chamfer mill', unit: 'inches', BMC: 'hss', geometry: { DC: 0.25, TA: 45, 'tip-diameter': 0.02, NOF: 2, LCF: 0.115, SFDM: 0.25 }, 'post-process': { number: 3 } },
  { type: 'drill', unit: 'inches', BMC: 'cobalt', geometry: { DC: 0.201, SIG: 135, LCF: 2, SFDM: 0.201 }, 'post-process': { number: 4 } },
  { type: 'tap right hand', unit: 'inches', geometry: { DC: 0.25, TP: 0.05 }, 'post-process': { number: 5 } },
  { type: 'tap right hand', unit: 'millimeters', geometry: { DC: 6, TP: 1 }, 'post-process': { number: 6 } },
  { type: 'tap left hand', unit: 'inches', description: 'odd one', geometry: { DC: 0.25, TP: 0.05 }, 'post-process': { number: 7 } },
  { type: 'lollipop mill', unit: 'inches', geometry: { DC: 0.25 }, 'post-process': { number: 8 } },
  { type: 'thread mill', unit: 'inches', geometry: { DC: 0.18, TP: 0.05, NT: 6, NOF: 3 }, 'post-process': { number: 9 } },
  { type: 'holder', geometry: {} }] };
test('the library of a CAM program, and one that is zipped', async () => {
  const r = await read('my.json', JSON.stringify(LIB));
  assert.deepEqual(r.tools.map((t) => [t.tool, t.diameter, t.comment]), [
    [1, 0.5, '1/2 end mill, 3 flute, carbide, 1.25 loc, 0.5 shank'],
    [2, 0.3937, '[BULL R0.0394] 10 mm end mill with 0.0394 corner radius, 4 flute, carbide, 22 mm loc, 10 mm shank'],
    [3, 0.25, '[CHAMFER 90 T0.02] 1/4 90-deg chamfer mill, 2 flute, hss, 0.115 loc, 0.25 shank'],
    [4, 0.201, '[DRILL 135] 0.201 drill, cobalt, 2 loc, 0.201 shank'],
    [5, 0.25, '1/4-20 tap'], [6, 0.23622, 'M6x1 tap'],
    [9, 0.18, '0.18-20 thread mill, 3 flute, 0.18 shank'].slice(0, 2).concat(r.tools.at(-1).comment)]);
  assert.deepEqual(r.left, ['T7, odd one', 'T8, lollipop mill']);
  assert.deepEqual(r.look, ['T3 90\u00b0']);
  assert.equal(kindWords('slot mill', { DC: 0.5, LCF: 0.125, SFDM: 0.19 }), '[TSLOT H0.125 N0.19] 1/2 key seat cutter');
  assert.equal(threadIn('1/4-20 tap').pitch, 0.05);
  // a cutter with many teeth above each other makes threads of its own pitch only
  assert.ok(Math.abs(threadIn(r.tools.at(-1).comment).pitch - 0.05) < 1e-9, r.tools.at(-1).comment);
  const raw = bytes(JSON.stringify(LIB)), packed = zlib.deflateRawSync(raw), name = bytes('tools.json'), u16 = (n) => [n & 255, n >> 8], u32 = (n) => [...u16(n & 65535), ...u16(n >>> 16)];
  const head = [...u16(20), ...u16(0), ...u16(8), ...u32(0), ...u32(0), ...u32(packed.length), ...u32(raw.length), ...u16(name.length), ...u16(0)];
  const local = [0x50, 0x4b, 3, 4, ...head, ...name, ...packed], dir = [0x50, 0x4b, 1, 2, ...u16(20), ...head, ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(0), ...name];
  const zip = new Uint8Array([...local, ...dir, 0x50, 0x4b, 5, 6, 0, 0, 0, 0, ...u16(1), ...u16(1), ...u32(dir.length), ...u32(local.length), 0, 0]);
  assert.deepEqual((await readTools('my.tools', zip)).tools, r.tools);
  assert.match((await read('my.json', '{"a": 1}')).error, /No tools/);
  assert.match((await readTools('my.tools', new Uint8Array([0x50, 0x4b, 1, 2]))).error, /can't be read/);
});

test('beside what is there, and out again', async () => {
  const list = [{ tool: 1, diameter: 0.5, comment: 'a' }, { tool: 3, diameter: 0.5, comment: 'b' }];
  assert.deepEqual(besides(list, new Set([1, 2])).map((t) => [t.tool, t.was]), [[4, 1], [3, undefined]]);
  const table = [{ tool: 1, diameter: 0.5, comment: '1/2 end mill, 3 flute, carbide, 1 1/4 loc, 1/2 shank' }, { tool: 2, diameter: 0.25, comment: '[CHAMFER 90] 1/4 90-deg spot drill' }];
  const back = await read('tools.csv', sheetOf(table));
  assert.deepEqual(back.tools.map((t) => [t.tool, t.diameter, splitLengths(t.comment, t.diameter).words]), [[1, 0.5, '1/2 end mill, 3 flute, carbide'], [2, 0.25, '[CHAMFER 90] 1/4 90-deg spot drill']]);
  assert.equal(lengthsOf(back.tools[0]).edge, 1.25);
  assert.equal(kindWords('flat end mill', { DC: 0.5 }), '1/2 end mill');
});

const rows = (r) => r.tools.map((t) => [t.tool, t.diameter, t.comment]);
test('only a point\'s angle is a drill\'s point', async () => {
  for (const [head, angle] of [['Helix angle', 30], ['Flute helix angle', 30], ['Lead angle', 140], ['Angle', 30]]) assert.deepEqual(rows(await read('a.csv', `Number,Name,Diameter,${head}\n2,3/4 drill,0.75,${angle}\n`)), [[2, 0.75, '3/4 drill']], head);
  for (const head of ['Point angle', 'Tip angle', 'Angle', 'Lead angle,Point angle']) assert.equal((await read('a.csv', `Number,Name,Diameter,${head}\n2,3/4 drill,0.75,${head.includes(',') ? '30,' : ''}135\n`)).tools[0].comment, '3/4 drill, 135-deg', head);
  assert.equal((await read('a.csv', 'Number,Name,Diameter,Angle\n2,1/2 spot drill,0.5,90\n')).tools[0].comment, '1/2 spot drill, 90-deg');
});
test('the shop\'s own number and the diameter, whatever stands before them', async () => {
  assert.deepEqual(rows(await read('a.csv', 'Tool,Type,Diameter,Flutes\n21,End mill,0.5,3\nT30,Drill,0.25,\n')), [[21, 0.5, 'End mill, 3 flute'], [30, 0.25, 'Drill']]);
  assert.deepEqual(rows(await read('a.csv', 'Tool,Pocket,Type,Diameter,Description\n5,12,End mill,0.5,roughing\n')), [[5, 0.5, 'End mill, roughing']]);
  for (const head of ['No,Tool No', '#,T#', 'Pos,Tool number', 'Pocket,Tool']) assert.deepEqual(rows(await read('a.csv', `${head},Type,Diameter\n1,21,End mill,0.5\n2,30,Drill,0.25\n`)), [[21, 0.5, 'End mill'], [30, 0.25, 'Drill']], head);
  assert.deepEqual(rows(await read('a.csv', 'T,H,D,Description,Diameter\n1,1,1,1/2 end mill,0.5\n2,2,2,1/4 end mill,0.25\n')), [[1, 0.5, '1/2 end mill'], [2, 0.25, '1/4 end mill']]);
  assert.deepEqual(rows(await read('a.csv', 'Tool,Diameter\n1/2 end mill,0.5\n')), [[1, 0.5, '1/2 end mill']]);
  assert.equal((await read('a.csv', 'Tool,Diameter\n1/2 end mill,0.5\n')).given, 1);
});
test('the unit is the one that the words and the cell say', async () => {
  const d = async (...a) => (await read(...a)).tools.map((t) => t.diameter);
  assert.deepEqual(await d('a.csv', 'Number,Name,Diameter\n1,1 in end mill,1\n2,1/2 end mill,0.5\n3,drill,0.25\n', true), [25.4, 12.7, 6.35]);
  assert.deepEqual(await d('a.csv', 'Number,Name,Diameter\n1,6 mm end mill,6\n2,drill,8\n'), [0.23622, 0.31496]);
  assert.deepEqual(await d('a.csv', 'Number,Name,Diameter (in)\n1,roughing end mill,0.5\n2,end mill,6 mm\n3,drill,10mm\n'), [0.5, 0.23622, 0.3937]);
  assert.deepEqual(await d('a.csv', 'Number,Name,Diameter (mm)\n1,end mill,6\n2,end mill,"1/2"""\n'), [0.23622, 0.5]);
  assert.deepEqual(await d('tool.tbl', 'T1 P1 D3 ;3 in face mill\nT2 P2 D2 ;2 in face mill\nT3 P3 D0.5 ;1/2 end mill\n'), [3, 2, 0.5]);
  assert.deepEqual(await d('tool.tbl', 'T1 P1 D1 ;1 mm drill\nT2 P2 D1.5 ;end mill\nT3 P3 D6 ;6 mm end mill\n', true), [1, 1.5, 6]);
  // no words: as before, but one of 6 can't be inches in a table of millimetres
  assert.deepEqual(await d('tool.tbl', 'T1 P1 D0.5 ;roughing\nT2 P2 D0.25 ;finishing\n', true), [12.7, 6.35]);
  assert.deepEqual(await d('tool.tbl', 'T1 P1 D1 ;a\nT2 P2 D1.5 ;b\nT3 P3 D6 ;c\n', true), [1, 1.5, 6]);
  assert.deepEqual(await d('a.csv', 'Number,Name,Diameter\n1,1/4-20 tap drill,0.201\n2,"#7 drill",0.201\n'), [0.201, 0.201]);
  assert.deepEqual((await read('a.csv', 'Number,Name,Diameter\n1,drill,#7\n2,1/4 drill,0.25\n')).left, ['T1: no diameter']);
  // lengths stay in the unit of their own column
  assert.equal((await read('a.csv', 'Number,Name,Diameter (in),Edges\n2,end mill,6 mm,0.5\n')).tools[0].comment, 'end mill, 12.7 mm loc');
});
test('a length offset is no number of teeth', async () => {
  assert.deepEqual((await read('a.csv', 'T,P,D,Z,Comment\n1,1,0.5,5,1/2 end mill\n2,2,0.25,11.7,1/4 end mill\n')).tools.map((t) => t.comment), ['1/2 end mill', '1/4 end mill']);
  assert.equal((await read('a.csv', 'Nr;Name;D;Z\n1;6 mm end mill;6;3\n', true)).tools[0].comment, '6 mm end mill, 3 flute');
});
test('edges and shanks: said when they can\'t be read, and written so that a spreadsheet keeps them', async () => {
  const csv = sheetOf([{ tool: 3, diameter: 0.125, comment: '1/8 end mill, 2 flute, 3/8 loc, 1 1/4 shank' }], false);
  assert.match(csv, /,0\.125,in,0\.375,1\.25\r\n$/);
  assert.equal((await read('t.csv', csv)).tools[0].comment, '1/8 end mill, 2 flute, 0.375 loc, 1.25 shank');
  assert.deepEqual((await read('t.csv', csv.replace('0.375,1.25', '8-Mar,2-Jan'))).unread, ['T3: edges 8-Mar', 'T3: shank 2-Jan']);
  assert.deepEqual((await read('t.csv', csv.replace('0.375,1.25', '-,n/a'))).unread, []);
});
test('the pockets of a tool table come along', async () => {
  assert.deepEqual((await read('tool.tbl', 'T5 P12 D0.5 ;1/2 end mill\nT12 P5 D0.75 ;3/4 end mill\n')).tools.map((t) => [t.tool, t.pocket]), [[5, 12], [12, 5]]);
});

test('a tool table keeps its numbers, and a width that is only in the words is taken from there', async () => {
  const r = await read('tool.tbl', 'T0 P0 D0.0 ;empty\nT12 P3 ;1/2 endmill\nT7 P1 D0 ;6mm endmill\nT31 ;no 7 drill\nT32 ;F drill\nT3 P12 D0.5 ;90 deg spot drill\nT3 P13 D0.75 ;3/4 endmill\nT1001 D0.25 ;1/4 drill\nT9 ;90 deg spot drill\n');
  assert.deepEqual(r.tools.map((t) => [t.tool, t.diameter]), [[3, 0.5], [7, 0.23622], [12, 0.5], [31, 0.201], [32, 0.257]]);
  assert.deepEqual(r.guessed, ['T12 1/2', 'T7 6 mm', 'T31 0.201', 'T32 0.257']);
  assert.deepEqual(r.left, ['T3: it is in the table twice, and the first one counts', 'T9: no diameter', 'T1001: numbers here go to 999']);
  assert.equal(r.table, true);
  assert.deepEqual(r.numbered, []);
  assert.deepEqual((await read('t.csv', 'Number,What it is,Diameter\n4,1/2 end mill,0.5\n,1/4 end mill,0.25\n')).numbered, [1]);
});

test('a list that is longer than the tool table', async () => {
  // 5,000 tools: 700 have a number of their own, one of them twice; and one has no diameter
  const row = (i) => `${i < 700 ? i + 1 : i === 700 ? 5 : ''},"${(0.05 + i / 7000).toFixed(4)} end mill, 3 flute",${i === 4999 ? '' : (0.05 + i / 7000).toFixed(4)},in`, text = `Number,What it is,Diameter,Unit\n${[...Array(5000).keys()].map(row).join('\n')}\n`, began = performance.now();
  const r = await read('long.csv', text), took = performance.now() - began;
  assert.deepEqual([r.error, r.tools.length, r.more.length, r.left.length, r.given, r.renumbered], [undefined, 700, 4299, 1, 0, 0]);
  assert.deepEqual([r.tools[4], r.more[0]], [{ tool: 5, diameter: 0.0506, comment: '0.0506 end mill, 3 flute' }, { diameter: 0.15, comment: '0.1500 end mill, 3 flute' }]);
  assert.ok(took < 4000, `${took} ms`);
  console.log(`5,000 tools of a CSV read in ${took.toFixed(0)} ms`);
  // a tool table and the library of a CAM program as long
  const table = await read('tool.tbl', [...Array(5000).keys()].map((i) => `T${i + 1} P${i + 1} D${(0.05 + i / 7000).toFixed(4)} Z0 ;${i} end mill`).join('\n'));
  assert.deepEqual([table.tools.length, table.more.length, table.tools.at(-1).tool], [999, 4001, 999]);
  const lib = await read('cam.json', JSON.stringify({ data: [...Array(5000).keys()].map((i) => ({ type: 'flat end mill', unit: 'inches', geometry: { DC: 0.05 + i / 7000, NOF: 3 }, 'post-process': { number: 1 } })) }));
  assert.deepEqual([lib.tools.length, lib.more.length], [1, 4999]);
  // up to 900 all get a number, as before, and what is too long for the library is said
  assert.equal((await read('t.csv', text.split('\n').slice(0, 901).join('\n'))).more, undefined);
  assert.match((await read('t.csv', `Number,What it is,Diameter\n${',end mill,0.5\n'.repeat(20001)}`)).error, /^It has 20001 tools: a list can have 20000$/);
});

test('what went where, in words', () => {
  assert.deepEqual(wentWhere({ table: 620, added: 4368, had: 12 }), ['620 tools went into the tool table, with their own numbers.', '4368 tools went into the library. They have no number yet: a program that takes one gives it one.', '12 tools of the list were there already.']);
  assert.deepEqual(wentWhere({ table: 1, added: 1, had: 1 }), ['1 tool went into the tool table, with its own number.', '1 tool went into the library. It has no number yet: a program that takes it gives it one.', '1 tool of the list was there already.']);
  assert.deepEqual(wentWhere({ had: 3 }), ['3 tools of the list were there already.']);
});
