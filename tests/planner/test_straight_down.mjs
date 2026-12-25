// Whole parts, from every side, out of a block that is much bigger than they are: no cutter goes down where its way is not cleared or drilled for certain, and nobody counts on a frame being gone
// that is still there, or holds a frame with the part loose in it. for-developers/check_load.mjs does the looking, from the G-code alone (node --test). All makers in all sizes: for-developers/check_all.mjs.
import { fileNamed } from '../helpers/where.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { checkPart, modules, wordsOf } from '../../for-developers/check_load.mjs';
import { heldRound } from '../../planner/sides/part_piece.js';

const m = await modules(new URL('../..', import.meta.url).href), read = new Map(), file = (n) => { if (!read.has(n)) read.set(n, JSON.parse(fs.readFileSync(fileNamed(`${n}.json`), 'utf8'))); return read.get(n); };
const TOOLS = fs.readFileSync(new URL('../../linuxcnc/practice-machine/tool.tbl', import.meta.url), 'utf8').split('\n').map((l) => /^T(\d+) .*?D([\d.]+).*?;(.*)$/.exec(l)).filter(Boolean).map((q) => ({ tool: +q[1], diameter: +q[2], comment: q[3], profile: m.parseToolCommentProfile(q[3], +q[2]) }));
const SHOP = { tools: TOOLS, material: 'aluminum', maxRpm: 3750, spindle: { hp: 5, full: 3750, low: 420 }, machine: { rapid: 60, accel: 10, change: 2 } };
/** side, over, under: so much more than the part the block has, inches */
const made = (name, key, [side, over, under]) => {
  const q = file(name), part = m.freshPart({ notes: [], edges: [], holding: [], threads: [], reams: [], engravings: [], ...(key ? q[key].part || q[key] : q) }), { min, max } = m.placePart({ ...part, edges: [] }, part.setups[0], 'inch').bounds;
  return checkPart(m, part, { ...SHOP, block: { min: [min[0] - side, min[1] - side, min[2] - under], max: [max[0] + side, max[1] + side, max[2] + over] } });
};
const PLATE = [1, 0, 0], SLAB = [1, 0.05, 0.3];
for (const [name, key, block] of [['part_flat_plate', '', PLATE], ['part_bow', '', PLATE], ['part_later', 'pull', PLATE], ['part_awkward', 'lip', PLATE], ['part_awkward', 'crossed', PLATE], ['part_beside', 'angle_bracket', PLATE],
  ['part_rim', '', PLATE], ['part_faults', 'slot', PLATE], ['part_crossed', 'screws_into_slot', PLATE], ['load_parts', 'hub_plate', SLAB], ['part_gauge', '', SLAB], ['part_flat_plate', '', SLAB]]) {
  test(`${name.replace(/^part_/, '')} ${key} ${block === SLAB ? 'with a slab under it' : 'out of plate'}: nothing goes down into metal, and nothing comes loose`, () => {
    const r = made(name, key, block), w = r.made;
    assert.ok(w.ok, w.errors.join());
    assert.deepEqual(r.finds.filter((f) => ['rapid', 'plunge', 'heavy', 'neck', 'solid', 'loose', 'held'].includes(f.kind)).map(wordsOf), []);
    // (one that cuts at its middle may go down slowly where there is no room for more: half as deep as it is wide in one go)
    for (const c of r.cuts) if (c.straight) assert.ok(c.straight <= 0.5 * TOOLS.find((t) => t.tool === c.tool).diameter + 0.01, `T${c.tool} ${c.title}: ${c.straight.toFixed(3)} straight down through metal, line ${c.straightAt}`);
    // what is said at the turn is what the next holding counts on: sawn out, the piece is no bigger than the part
    const [first, next] = w.holdings.filter((h) => !h.fixture), wide = (h) => h.box.max[0] - h.box.min[0];
    if (next && /^Saw it out/.test(next.say)) assert.ok(wide(next) < wide(first) - 1.5, `${wide(first)} ${wide(next)}`);
  });
}

test('a round part out of plate is sawn out of it: neither the jaws nor a cutter find the corners of its frame', () => {
  const r = made('part_awkward', 'round', PLATE), hs = r.made.holdings.filter((h) => !h.fixture), two = hs[1];
  assert.equal(hs[0].how.kind, 'rim');
  if (two) assert.ok(/^Saw it out/.test(two.say) && two.how.kind !== 'loose', two.say);
  assert.deepEqual(r.finds.filter((f) => ['rapid', 'heavy', 'loose', 'held'].includes(f.kind)).map(wordsOf), []);
});

test('a plate no thicker than a tab is high is not cut free because of that: what nobody has cut round it still stands', () => {
  // a part of 2 x 2 in a block 0.1 bigger all round, as the first holding leaves it: nothing cut, or a groove round the part with a floor of `floor`
  const piece = (high, floor) => { const w = 44, z = new Float32Array(w * w).fill(0); for (let c = 0; c < w * w; c++) { const [x, y] = [c % w, Math.floor(c / w)].map((i) => (i + 0.5) * 0.05 - 0.1), off = Math.max(-x, x - 2, -y, y - 2); if (floor !== null && off > 0) z[c] = floor - high; } return { lo: [-0.1, -0.1, -high], span: [2.2, 2.2, high], w, h: w, z, bottom: -high }; };
  const share = (high, floor) => heldRound(piece(high, floor), { min: [0, 0, -high], max: [2, 2, 0] }, { min: [-0.1, -0.1, -high], max: [2.1, 2.1, 0] }).share;
  assert.equal(share(0.059, null), 1, 'thin, and nothing is cut');
  assert.equal(share(0.04, null), 1);
  assert.equal(share(0.25, null), 1);
  assert.equal(share(0.25, 0.06), 0, 'tabs');
  assert.equal(share(0.059, 0.0295), 0, 'tabs half as high as a thin part');
});
