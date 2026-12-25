// Which tools are at hand (part_cost.js, part_shortlist.js, and what part_cam.js, part_fewer.js and part_make.js make of it): a tool that has to be fetched costs that once,
// one that is near does a cut where it does it as well, nothing gets less exact for it, and a list of thousands gives the very same program as what is left of it.
import { fileNamed } from '../../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeProgram, makeAll } from '../../../planner/part_make.js';
import { planPart, cleanCam } from '../../../planner/part_program.js';
import { cleanMachine } from '../../../planner/speeds-and-feeds/machine_time.js';
import { minutesOf, timesOf } from '../../../planner/other-ways/part_fewer.js';
import { toolsInOrder, placePart, freshPart } from '../../../planner/part_geom.js';
import { parseToolCommentProfile } from '../../../page/tools/tools.js';
import { costOf, fetchOf, near, thin, numbersFor, withNumbers, loadOf, tooMany, NO_NUMBER } from '../../../planner/other-ways/part_cost.js';
import { shortlist } from '../../../planner/tools/part_shortlist.js';
import { joined } from '../../../planner/several-parts/part_nest.js';

const HERE = new URL('.', import.meta.url), FIXTURE = (n) => { const all = JSON.parse(fs.readFileSync(fileNamed(`${n}.json`), 'utf8')); return { edges: [], ...(all.part || all) }; };
/** the shops: every tool of a shop as [number, diameter, words], with those of the short lists by number (tests/test-data/shops.json, which tests/test-data/shops.py makes) */
const SHOPS = JSON.parse(fs.readFileSync(new URL('../../test-data/shops.json', HERE), 'utf8')), ALL = SHOPS.tools.map(([tool, diameter, comment]) => ({ tool, diameter, comment })), FREE = Array.from({ length: 999 }, (_v, i) => i + 1).filter((n) => !ALL.some((t) => t.tool === n)).slice(0, 100);
function library(n) {
  const kinds = [(d, w, r) => `${w} end mill, ${[2, 3, 4][r % 3]} flute, ${r % 5 === 3 ? 'HSS' : 'carbide'}, ${([1.5, 2.5, 4, 6][r % 4] * d).toFixed(3)} loc, ${Math.max(d, 0.125).toFixed(3)} shank`, (d, w, r) => `[DRILL ${r % 2 ? 135 : 118}] ${w} drill, maker ${r}`, (d, w, r) => `[BALL] ${w} ball end mill, carbide, maker ${r}`, (d, w, r) => `[CHAMFER 90] ${w} chamfer mill, maker ${r}`, (d, w, r) => `${w} reamer, maker ${r}`], out = [];
  for (let r = 0; out.length < n; r++) for (let i = 1; i <= 64 && out.length < n; i++) out.push({ tool: NO_NUMBER + out.length + 1, lib: `L${out.length + 1}`, diameter: i / 64, comment: kinds[r % 5](i / 64, `${i}/64`, Math.floor(r / 5)), level: 'rest' });
  return out;
}
const SHOP = (name, lib = 0) => { const s = SHOPS.shops[name], here = new Set(s.here || []), reserve = new Set(s.reserve || []), tools = ALL.map((t) => (here.size ? { ...t, level: here.has(t.tool) ? 'here' : reserve.has(t.tool) ? 'reserve' : 'rest' } : t)); return { tools: [...tools, ...library(lib)], free: FREE, machine: s.machine, material: 'aluminum' }; };
const PARTS = ['part_pockets', 'part_pads', 'part_screws', 'part_flange', 'part_notch', 'part_deep'], change = { change: 2 };
const bare = (m) => m.program.split('\n').filter((l) => !/\(LOAD T/.test(l)).join('\n');
const total = (m, o) => { const t = minutesOf(m.program, cleanMachine(o.machine)), at = new Map(o.tools.map((q) => [q.tool, q])); return t.minutes + cleanMachine(o.machine).change * t.changes + m.tools.reduce((n, T) => n + fetchOf(at.get(T), cleanMachine(o.machine)), 0); };
const M = (tool, diameter, comment, level) => ({ tool, diameter, comment, level });

test('one function says what a tool costs: its change, and fetching it, unless the program has it or somebody wants it', () => {
  const m = { change: 2, fetch: { reserve: 7, rest: 30 } };
  assert.equal(costOf(M(1, 0.5, '', 'here'), m), 2);
  assert.equal(costOf(M(1, 0.5, ''), m), 2);
  assert.equal(costOf(M(1, 0.5, '', 'reserve'), m), 9);
  assert.equal(costOf(M(1, 0.5, '', 'rest'), m), 32);
  assert.equal(costOf(M(1, 0.5, '', 'rest'), { change: 0 }), 20);
  assert.equal(costOf(M(1, 0.5, '', 'rest'), m, true), 0);
  assert.equal(costOf({ ...M(1, 0.5, '', 'rest'), named: true }, m), 2);
  assert.deepEqual(cleanMachine({ fetch: { reserve: 3 }, places: 21 }).fetch, { reserve: 3, rest: 20 });
  assert.equal(cleanMachine({ places: 21 }).places, 21);
  assert.ok(!('fetch' in cleanMachine({})) && !('places' in cleanMachine({ places: 0 })));
});

test('of those that do as well the nearest is taken, then what comes first anyway', () => {
  const [a, b, c, d] = [M(1, 0.25, '', 'rest'), M(2, 0.25, '', 'reserve'), M(3, 0.2, '', 'here'), M(4, 0.25, '', 'here')], good = [a, b, c, d], as = (t) => t.diameter === 0.25;
  assert.equal(near(good, a, as), d);
  assert.equal(near(good, a, () => false), a);
  assert.equal(near([a, b, c], a, as), b);
  assert.equal(near(good, a, as, (t) => t === a), a);                    // (the program has got it)
  assert.equal(near([...good, { ...b, tool: 9, named: true }], a, as).tool, 9);
  const sizes = (n) => Array.from({ length: n }, (_v, i) => M(i, (n - i) / 100, '', i % 2 ? 'rest' : 'here')), far = (t) => t.level === 'rest';
  assert.equal(thin(sizes(200), far).length, 200);
  const few = thin(sizes(400), far), left = few.filter(far).map((t) => t.diameter);
  assert.equal(few.length - left.length, 200);                   // (what is at hand stays)
  assert.ok(left.length < 60 && left.at(-1) === 0.01 && left.every((v, i) => !i || v <= left[i - 1] / 1.1 + 1e-9 || v === 0.01));
});

test('without a short list nothing changes: the same program, level or not, and nothing about loading in it', () => {
  for (const name of PARTS.slice(0, 3)) {
    const o = { ...SHOP('none'), machine: change, partial: true }, one = makeProgram(FIXTURE(name), o), two = makeProgram(FIXTURE(name), { ...o, tools: o.tools.map((t) => ({ ...t, level: 'here' })) });
    assert.ok(one.ok, name);
    assert.equal(one.program, two.program);
    assert.doesNotMatch(one.program, /LOAD T/);
    assert.deepEqual(one.load.map((q) => q.tool), [...new Set([...one.program.matchAll(/^T(\d+) M6/gm)].map((m) => Number(m[1])))]);
    assert.ok(one.load.every((q) => q.level === 'here' && !q.why));
  }
});

test('with one: never longer, all in all, than the program that all tools at hand would give, made in this shop; nothing left out, and no rounder corner', () => {
  let saved = 0;
  for (const shop of ['by hand', 'changer']) for (const [i, name] of PARTS.entries()) {
    if (shop === 'changer' && i % 3) continue;
    const o = { ...SHOP(shop), partial: true }, own = makeProgram(FIXTURE(name), o), all = makeProgram(FIXTURE(name), { ...o, tools: ALL });
    assert.equal(own.ok, all.ok, `${name}: ${own.errors}`);
    if (!own.ok) continue;
    const [t, w] = [total(own, o), total(all, o)];
    saved += w - t;
    assert.ok(t <= w + 0.06, `${name}, ${shop}: ${t} and ${w}`);
    const lost = (m) => m.warnings.filter((q) => /^Not made/.test(q)).length, lacks = (m) => Math.max(0, ...m.warnings.filter((q) => /need an end mill/.test(q)).map(() => 1));
    assert.ok(lost(own) <= lost(all) && lacks(own) <= lacks(all), `${name}: ${own.warnings}`);
    // (the radius that stays in corners, cut by cut)
    const round = (m) => new Map(m.cuts.flatMap((c) => c.notes.map((n) => /keep the cutter's radius, ([\d.]+)/.exec(n)).filter(Boolean).map((q) => [c.title, Number(q[1])]))), [r, s] = [round(own), round(all)];
    for (const [title, v] of r) if (s.has(title)) assert.ok(v <= s.get(title) + 1e-3, `${name}, ${title}: ${v} and ${s.get(title)}`);
    for (const q of own.load) assert.equal(!!q.why, q.level !== 'here', JSON.stringify(q));
    assert.equal((own.program.match(/^\(LOAD T/gm) || []).length, own.load.length);
  }
  assert.ok(saved > 30, `${saved} minutes`);
});

test('what only a far tool makes is made with it, and the reason says so', () => {
  const o = { ...SHOP('by hand'), partial: true, machine: { change: 2, taps: true } }, m = makeProgram(FIXTURE('part_screws'), o), t = m.load.filter((q) => q.level !== 'here');
  assert.ok(t.length, JSON.stringify(m.load));
  for (const q of t) assert.match(q.why, /^Nothing on the short list or in reserve makes |^T\d+ from the (long list|reserve) (saves|is the quicker way|was)/);
  assert.ok(t.some((q) => /^Nothing/.test(q.why)));
});

test('a few holes whose drill is far away are made with an end mill that is near', () => {
  const part = { ...FIXTURE('part_flange'), threads: [], reams: [] }, far = [M(1, 0.125, '1/8 end mill', 'here'), M(3, 0.25, '1/4 end mill', 'here'), M(7, 0.5, '1/2 end mill', 'here')], drills = ALL.filter((t) => /drill/i.test(t.comment) && !/spot|cent/i.test(t.comment)).map((t) => ({ ...t, level: 'rest' }));
  const o = { tools: [...far, ...drills], machine: change, material: 'aluminum', partial: true }, near1 = makeProgram(part, o), all = makeProgram(part, { ...o, tools: o.tools.map(({ level, ...t }) => t) });
  assert.ok(near1.ok && all.ok, near1.errors.join());
  assert.ok(total(near1, o) <= total(all, o) + 0.05);
});

test('tools somebody names for a job: used wherever they do as well, and with nothing but these what they can\'t make is left out and named', () => {
  const o = { ...SHOP('by hand'), partial: true }, usual = makeProgram(FIXTURE('part_pockets'), o), first = makeProgram(FIXTURE('part_pockets'), { ...o, job: { first: [2], only: false } });
  assert.ok(first.ok);
  assert.ok(!usual.tools.includes(2) && first.tools.includes(2), `${usual.tools} ${first.tools}`);
  const only = makeProgram(FIXTURE('part_pockets'), { ...o, job: { first: [7, 3], only: true } });
  assert.ok(only.tools.every((t) => [7, 3].includes(t)), `${only.tools}`);
  const lost = [...only.warnings, ...only.errors].filter((w) => /Not made|would make it/.test(w));
  assert.ok(lost.length && lost.some((w) => /T\d+, .*would make it/.test(w)), lost.join('\n'));
});

test('a tool that was chosen by hand for a cut stays, whatever it costs', () => {
  const o = { ...SHOP('by hand'), partial: true }, m = makeProgram(FIXTURE('part_pads'), o), c = m.list.cuts.find((q) => ['pocket', 'outline'].includes(q.kind)), other = c.choices.find((n) => n !== c.tool && m.load.every((q) => q.tool !== n) && ALL.find((t) => t.tool === n).diameter > 0.2 && ALL.find((t) => t.tool === n).diameter < 0.6);
  const by = makeProgram(FIXTURE('part_pads'), { ...o, over: { [c.key]: { tool: other } } });
  assert.equal(by.list.cuts.find((q) => q.key === c.key).tool, other);
  assert.ok(by.load.some((q) => q.tool === other));
});

test('thousands of tools: what is left of the list gives the very same program as all of it', () => {
  let less = 0;
  for (const [shop, lib] of [['by hand', 0], ['changer', 700], ['none', 0]]) {
    const { tools, machine } = SHOP(shop, lib), long = toolsInOrder(tools, parseToolCommentProfile), short = shortlist(long);
    less += long.length - short.length;
    for (const name of ['part_pockets', 'part_screws', ...(shop === 'by hand' ? ['part_curves'] : [])]) {
      const part = freshPart(FIXTURE(name)), bounds = placePart(part, part.setups[0], 'inch').bounds;
      const say = (list, p = freshPart(part)) => { const plan = planPart(p, p.setups[0], bounds, list, cleanCam({ material: 'aluminum', machine, partial: true, finish: 'quick' }, 'x'), null); return JSON.stringify([plan.errors, plan.cuts.map((c) => [c.key, c.tool && c.tool.tool, c.rpm, c.feed, c.at])]); };
      assert.ok(say(short) === say(long), `${name}, ${shop}`);
    }
  }
  assert.ok(less > 100, `${less} less`);
});

test('a tool goes only when another one is the same and is taken before it anyway', () => {
  const list = (...tools) => shortlist(toolsInOrder(tools, parseToolCommentProfile)), left = (...tools) => list(...tools).map((t) => t.tool);
  assert.deepEqual(left(M(1, 0.25, '1/4 end mill'), M(2, 0.25, '1/4 end mill, long name')), [1]);
  assert.deepEqual(left(M(1, 0.25, '1/4 end mill', 'rest'), M(2, 0.25, '1/4 end mill', 'here')), [2]);
  assert.deepEqual(left(M(1, 0.25, '1/4 end mill, 0.5 loc'), M(2, 0.25, '1/4 end mill, 1.5 loc')), [1, 2]);         // (where depth asks for it)
  assert.deepEqual(left(M(1, 0.25, '1/4 end mill, 1.5 loc'), M(2, 0.25, '1/4 end mill, 0.5 loc')), [1]);
  assert.deepEqual(left(M(1, 0.25, '1/4 end mill'), M(2, 0.25, '1/4 end mill, carbide')), [1, 2]);
  assert.deepEqual(left(M(1, 0.25, '1/4-20 tap'), M(2, 0.25, '1/4-28 tap'), M(3, 0.25, '1/4-20 tap for a #7 hole')), [1, 2]);
  assert.deepEqual(list(M(1, 0.25, '1/4 end mill'), M(2, 0.25, '1/4 end mill')).all(1), [1, 2]);
  assert.deepEqual(shortlist(toolsInOrder([M(1, 0.25, '1/4 end mill'), M(2, 0.25, '1/4 end mill')], parseToolCommentProfile), new Set([2])).map((t) => t.tool), [1, 2]);          // (chosen by hand)
});

test('tools out of the library get the free numbers in the order they are first used, and no other number is ever said', () => {
  const o = { ...SHOP('by hand', 400), partial: true };
  // (no end mill in the table is small enough for its corners, and the library has some)
  o.tools = o.tools.filter((t) => t.lib || (t.level === 'here' && ![1, 3].includes(t.tool)));
  for (const out of ['ngc', 'dp']) {
    const m = makeProgram(FIXTURE('part_pockets'), { ...o, out });
    assert.ok(m.ok, m.errors.join());
    assert.ok(m.take.length, 'none taken');
    assert.deepEqual(m.take.map((q) => q.tool), FREE.slice(0, m.take.length));
    assert.deepEqual(m.load.filter((q) => q.lib).map(({ lib, tool }) => ({ lib, tool })), m.take);
    const said = JSON.stringify([m.warnings, m.cuts, m.list, m.tools, m.load.map((q) => q.why)]) + (out === 'ngc' ? m.program : '');
    assert.doesNotMatch(said, /\b1\d{4}\b|T1\d{4}/);
    if (out === 'dp') assert.ok(m.take.every((q) => m.program.includes(q.tool > 99 ? `T${q.tool}${q.tool}` : `T${q.tool}$`)) && !/T1\d{4}/.test(m.program));
    // too few numbers: made without the library
    const none = makeProgram(FIXTURE('part_pockets'), { ...o, out, free: [] });
    assert.ok(!none.take && none.tools.every((n) => n < NO_NUMBER));
  }
  assert.equal(numbersFor([{ tool: 10001, lib: 'L1' }], []), null);
  assert.equal(withNumbers('T10001 and T10002, T3', new Map([[10001, 40]])), 'T40 and A tool of the library, T3');
});

test('for the other sides a tool that got a number is no tool of the library any more', () => {
  const { part } = JSON.parse(fs.readFileSync(new URL('../../test-data/parts/part_sides.json', HERE), 'utf8')).under_and_front, o = { ...SHOP('by hand', 400), partial: true };
  o.tools = o.tools.filter((t) => t.lib || (t.level === 'here' && t.diameter > 0.3));
  const all = makeAll({ edges: [], ...part, holding: [] }, o), taken = all.programs.flatMap((p) => p.take || []);
  assert.ok(all.programs.length > 1);
  assert.ok(taken.length, 'none taken');
  assert.equal(new Set(taken.map((q) => q.tool)).size, taken.length);
  assert.equal(new Set(taken.map((q) => q.lib)).size, taken.length);
});

test('several parts out of one plate know it too', () => {
  const thick = (part) => ({ ...part, holding: [], notes: part.notes || [], setups: [{ name: 'top', face: '+Z', origin: 'corner' }] }), nest = joined([{ name: 'one', res: thick(FIXTURE('part_screws')) }, { name: 'other', res: thick(FIXTURE('part_pads')) }], 'inch');
  const o = { ...SHOP('by hand', 300), partial: true, fast: false, nest: { parts: [{ count: 2, only: true }, { count: 1, only: true }] } }, m = makeProgram(nest, o);
  assert.ok(m.ok, m.errors.join());
  assert.deepEqual([...m.load.map((q) => q.tool)].sort(), [...m.tools].sort());
  assert.ok(m.load.every((q) => q.level === 'here' || q.why) && m.tools.every((n) => n < NO_NUMBER));
  assert.match(m.program, /\(LOAD T/);
  assert.equal(makeProgram(nest, o).program, m.program);
});

test('the changer: which place, and a warning when more tools are needed than there are places', () => {
  const m = makeProgram(FIXTURE('part_screws'), { ...SHOP('changer'), machine: { change: 0.2, places: 2 }, partial: true });
  assert.equal(m.places.has, 2);
  assert.equal(m.places.needs, m.load.length);
  assert.ok(m.warnings.some((w) => /needs \d+ tools and the changer holds 2/.test(w)));
  assert.equal(tooMany([1, 2], { places: 2 }), null);
  const T = [M(1, 1, ''), M(2, 1, ''), M(3, 1, '', 'reserve')].map((t, i) => ({ ...t, use: 'mill', place: [2, 1, 0][i] })), cut = (t) => ({ tool: t, title: 'OUTLINE', choices: [t], at: [] });
  assert.deepEqual(loadOf([cut(T[2]), cut(T[0])], { machine: { places: 3 }, all: T }).map((q) => [q.tool, q.place]), [[3, 3], [1, 2]]);
  assert.deepEqual(loadOf([cut(T[2]), cut(T[0])], { machine: { places: 2 }, all: T }).map((q) => [q.tool, q.place]), [[3, 1], [1, 2]]);
});

test('the same shop and part, the same program; and each cut says what else would do', () => {
  const o = { ...SHOP('changer', 500), partial: true, finish: 'quick' }, [a, b] = [1, 2].map(() => makeProgram(FIXTURE('part_chamfer'), o));
  assert.equal(a.program, b.program);
  assert.deepEqual(a.load, b.load);
  for (const c of a.list.cuts) { assert.ok(c.options.length <= 5 && c.options.every((n) => c.choices.includes(n)), c.title); if (!c.skip) assert.ok(c.options.length, c.title); }
  assert.ok(timesOf(a.program).by.size === new Set(a.tools).size);
});
