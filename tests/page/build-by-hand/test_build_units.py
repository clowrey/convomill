#!/usr/bin/env python3
"""A part put together on the page, and mm chosen in place of inch or the other way round (inUnits() in build_design.js): it is built both ways in real build123d and is the same part, within 0.0005 in on every
side and as much metal; turned back, every number is the text that was typed. Parts typed at random (tests/helpers/built_parts.mjs), parts worked on from all six sides, every fifth of the ready-made shapes,
and one's own building blocks. UNIT_PARTS=100 takes that many of the first (default 10). Skipped without build123d or node."""
from __future__ import annotations

import json
import os
import unittest
from pathlib import Path

import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import test_make_examples as tm
from test_build_free import run

COUNT = int(os.environ.get("UNIT_PARTS", "10"))
ASK = r"""
import { buildScript, inUnits, look, newForm, readScript } from './page/build-by-hand/build_design.js';
import { newMade } from './page/build-by-hand/shapes.js';
import { ROWS } from './page/build-by-hand/shapes_data.js';
import { newOwn, STARTERS } from './page/build-by-hand/own_blocks.js';
import { randomForm } from './tests/helpers/built_parts.mjs';
import { sideForm } from './tests/helpers/side_forms.mjs';
const N = Number(process.env.COUNT), forms = [];
for (let i = 1; i <= N; i += 1) { const q = randomForm(i); forms.push([`random ${i}`, q.form || q]); }
for (let i = 1; i <= N / 2; i += 1) { const q = sideForm(i); forms.push([`sides ${i}`, q.form || q]); }
ROWS.forEach((row, i) => { if (i % Math.max(3, Math.round(50 / N)) === 2) { const f = newForm(i % 2 ? 'mm' : 'inch'), k = f.units === 'mm' ? 25.4 : 1; Object.assign(f.plate, { w: String(24 * k), h: String(20 * k), t: String(2 * k) }); f.shapes = [newMade(f, row, { T: 2 * k, mid: [12 * k, 10 * k] })]; forms.push([`ready-made ${row.id || row.n}`, f]); } });
for (const block of STARTERS || []) for (const units of ['inch', 'mm']) { const f = newForm(units), k = units === 'mm' ? 25.4 : 1; Object.assign(f.plate, { w: String(12 * k), h: String(12 * k), t: String(k) }); f.shapes = [newOwn(f, { block }, { T: k, mid: [6 * k, 6 * k] })]; forms.push([`own block ${block.name}, ${units}`, f]); }
const out = [], left = [];
for (const [name, f] of forms) {
  const bad = (q) => look(q).wrong.filter((w) => !w.warn).map((w) => w.text), to = f.units === 'mm' ? 'inch' : 'mm', was = new Map(), now = inUnits(f, to, was), back = inUnits(now, f.units, was), a = bad(f), b = bad(now);
  // (one of those typed at random may be no part at all: refused in both units)
  if (a.length && b.length) { left.push(name); continue; }
  const again = readScript(buildScript(now));
  out.push({ name, wrong: [...a.map((t) => `before: ${t}`), ...b.map((t) => `turned: ${t}`)], back: JSON.stringify(back) === JSON.stringify(f), kept: again && again.units === to && JSON.stringify(again.plate) === JSON.stringify(readScript(buildScript(again)).plate), scripts: a.length || b.length ? [] : [buildScript(f), buildScript(now)] });
}
console.log(JSON.stringify({ out, left, all: forms.length }));
"""
BUILD = r"""
import json, sys
sys.path[:0] = sys.argv[1:2]
import mill
from build123d import GeomType
def built(script):
    mill.reset()
    ns = {"__name__": "part"}
    exec(script, ns)
    got, p = mill.collect(ns), ns["part"]
    k, b = 25.4 if got["units"] == "mm" else 1, p.bounding_box()
    return {"volume": p.volume / k ** 3, "area": p.area / k ** 2, "box": [v / k for v in (*b.min, *b.max)], "round": sum(f.area for f in p.faces() if f.geom_type != GeomType.PLANE) / k ** 2, "threads": len(got["threads"])}
out = {}
for q in json.load(sys.stdin):
    try:
        out[q["name"]] = [built(s) for s in q["scripts"]]
    except Exception as e:
        out[q["name"]] = str(e)[:200]
json.dump(out, sys.stdout)
"""


@unittest.skipUnless(Path(tm.NODE).exists() and tm.build_python(), "no build123d or node")
class BothUnits(unittest.TestCase):
    def test_the_part_stays_the_same_in_the_other_unit(self):
        os.environ["COUNT"] = str(COUNT)
        got = run(tm.NODE, "--input-type=module", "-e", ASK, "asked")
        asked, left = got["out"], got["left"]
        parts = run(tm.build_python(), "-B", "-c", BUILD, str(folders.REPO / "planner/python"), data=json.dumps(asked))
        # (each of the ready-made shapes and own blocks is looked at, and nearly all of those typed at random)
        self.assertEqual([len(asked) + len(left), [n for n in left if not n.startswith(("random ", "sides "))]], [got["all"], []])
        self.assertLessEqual(len(left), 0.2 * COUNT, left)
        for kind, least in (("random ", COUNT), ("sides ", COUNT // 2), ("ready-made ", 40), ("own block ", 4)):
            self.assertGreaterEqual(sum(q["name"].startswith(kind) for q in asked + [{"name": n} for n in left]), least, kind)
        for q in asked:
            with self.subTest(q["name"]):
                self.assertEqual((q["wrong"], q["back"], q["kept"]), ([], True, True))
                self.assertIsInstance(parts[q["name"]], list, parts[q["name"]])
                a, b = parts[q["name"]]
                self.assertLess(max(abs(x - y) for x, y in zip(a["box"], b["box"])), 0.0005)
                self.assertLess(abs(a["volume"] - b["volume"]), 1e-4 * a["area"])
                # (as much of it round, and as much flat. Not how many faces: the kernel parts a round wall at its seam, or not, when a number is a hair another one)
                for what in ("area", "round"):
                    self.assertLess(abs(a[what] - b[what]), 1e-3 * a["area"], what)
                self.assertEqual(a["threads"], b["threads"])


if __name__ == "__main__":
    unittest.main()
