#!/usr/bin/env python3
"""Sheet metal parts against the solids themselves: what planner/python/sheet_metal.py says of parts drawn by build123d's own sheet tools
(tests/test-data/parts-in-python/sheet_parts.py) is still what the fixture has; points of each flat, folded back by page/sheet-metal/sheet_flat.js, lie on the solid with one
thickness of metal under them; the DXF files are read by another reader (ezdxf) and measured; the script that the page makes for the STEP file of a flat
gives a solid of the right size; and the page's own way of asking about a part works. Skipped without build123d or node."""
from __future__ import annotations

import json
import subprocess
import tempfile
import unittest
from pathlib import Path

import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import test_make_examples as tm

JS = """
import fs from 'node:fs';
import * as module from 'node:module';
const [web, dir] = process.argv.slice(1), S = `file://${web}/`;
module.registerHooks({ resolve: (s, c, next) => next(/^\\/[\\w-]+\\.js$/.test(s) ? S + s.slice(1) : s, c) });
const { layFlat, foldBack, inSheet } = await import(S + 'page/sheet-metal/sheet_flat.js'), { dxfOf, nestFlats } = await import(S + 'page/sheet-metal/sheet_dxf.js'), { asking, flatScript } = await import(S + 'page/sheet-metal/next_sheet.js');
const { parts } = JSON.parse(fs.readFileSync(`${web}/tests/test-data/parts/sheet_parts.json`, 'utf8')), source = fs.readFileSync(`${web}/planner/python/sheet_metal.py`, 'utf8'), out = {};
for (const [n, { look, known }] of Object.entries(parts)) {
  const units = known.inch ? 'inch' : 'mm', flat = layFlat(look, { units, k: 0.4 });
  let seed = 11; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, back = [];
  for (let i = 0; i < 9000 && back.length < 120; i++) { const p = [rnd() * flat.size[0], rnd() * flat.size[1]]; if (inSheet(flat.loops, p)) back.push(foldBack(look, flat, p)); }
  fs.writeFileSync(`${dir}/${n}.dxf`, dxfOf([{ flat }], { units, notes: ['one', 'two \\u00d7'] }));
  out[n] = { back, size: flat.size, area: flat.area, loops: flat.loops.length, t: flat.t, units, bend: flat.bends.reduce((s, b) => s + b.lines.reduce((q, [a, c]) => q + Math.hypot(a[0] - c[0], a[1] - c[1]), 0), 0), script: flatScript(source, flat) };
}
const ask = `from build123d import *\\nfrom mill import *\\nunits("inch")\\nfree = 1\\npart = Box(4, 3, 0.125)\\nengrave("A1", at=(0, 0), height=0.5)\\nsetup("top")\\n${asking(source)}`;
fs.writeFileSync(`${dir}/all.json`, JSON.stringify({ parts: out, ask }));
"""
CHECK = """
import json, math, sys
web, folder = sys.argv[1:3]
sys.path[:0] = [web + "/planner/python", web + "/tests/test-data/parts-in-python"]
import build123d, ezdxf, mill, sheet_parts
from ezdxf import path as paths
from build123d import Vector
faults, kept = [], json.load(open(web + "/tests/test-data/parts/sheet_parts.json"))
def same(a, b, where):
    if isinstance(a, dict) and isinstance(b, dict):
        if set(a) != set(b): faults.append(f"{where}: {sorted(a)} and {sorted(b)}")
        for k in set(a) & set(b): same(a[k], b[k], f"{where} {k}")
    elif isinstance(a, list) and isinstance(b, list):
        if len(a) != len(b): faults.append(f"{where}: {len(a)} and {len(b)}")
        for i, (p, q) in enumerate(zip(a, b)): same(p, q, f"{where} {i}")
    elif isinstance(a, (int, float)) and isinstance(b, (int, float)):
        if abs(a - b) > 1e-5 * max(1, abs(a)): faults.append(f"{where}: {a} and {b}")
    elif a != b: faults.append(f"{where}: {a} and {b}")
now = json.loads(json.dumps(sheet_parts.made()))
for kind in kept: same(kept[kind], now[kind], kind)
got = json.load(open(folder + "/all.json"))
def run(code):
    mill.reset()
    ns = {"__name__": "__main__"}
    for m in (build123d, mill): ns.update({k: getattr(m, k) for k in m.__all__})
    before = dict(ns)
    exec(compile(code, "part.py", "exec"), ns)
    return mill.collect({k: v for k, v in ns.items() if before.get(k) is not v})
count = 0
for name, (part, known, _s, _p) in sheet_parts.parts().items():
    q, solid = got["parts"][name], part.solids()[0]
    t, per = q["t"], 1 if q["units"] == "inch" else 25.4
    if len(q["back"]) < 100 or None in q["back"]: faults.append(f"{name}: points of the flat are not on the part")
    for b in filter(None, q["back"]):
        p, n = Vector(*b["p"]), Vector(*b["n"])
        inside = solid.is_inside(p - n * (t / 2)) and not solid.is_inside(p + n * (1e-3 * t)) and not solid.is_inside(p - n * (1.001 * t))
        # (at a countersunk hole there is less under it, or over it)
        if not inside and not known.get("sunk"): faults.append(f"{name}: {b['p']} is not on the part")
        count += 1
    doc = ezdxf.readfile(f"{folder}/{name}.dxf")
    if doc.audit().errors or doc.header["$INSUNITS"] != (1 if per == 1 else 4): faults.append(f"{name}: the DXF has errors, or no units")
    areas, box, bend = [], [1e9, 1e9, -1e9, -1e9], 0
    for e in doc.modelspace():
        if e.dxf.layer == "BEND": bend += math.dist(e.dxf.start, e.dxf.end); continue
        if e.dxf.layer != "CUT" or e.dxftype() != "CIRCLE" and not e.is_closed: faults.append(f"{name}: {e.dxftype()} on {e.dxf.layer}, or an open outline")
        if e.dxftype() == "CIRCLE":
            (x, y, _z), r = e.dxf.center, e.dxf.radius
            areas.append(math.pi * r * r)
            box = [min(box[0], x - r), min(box[1], y - r), max(box[2], x + r), max(box[3], y + r)]
            continue
        pts = [(v.x, v.y) for v in paths.make_path(e).flattening(2e-6 * per)]
        corners, own = [(v.dxf.location.x, v.dxf.location.y, v.dxf.bulge) for v in e.vertices], 0
        for (x0, y0, bulge), (x1, y1, _b) in zip(corners, corners[1:] + corners[:1]):
            own += (x0 * y1 - x1 * y0) / 2
            if bulge:                       # what the arc has more than its chord
                w = 4 * math.atan(bulge)
                own += (math.dist((x0, y0), (x1, y1)) / 2 / math.sin(w / 2)) ** 2 * (w - math.sin(w)) / 2
        areas.append(abs(own))
        box = [min(box[0], *(x for x, _ in pts)), min(box[1], *(y for _, y in pts)), max(box[2], *(x for x, _ in pts)), max(box[3], *(y for _, y in pts))]
    areas.sort()
    if len(areas) != q["loops"] or abs(areas[-1] - sum(areas[:-1]) - q["area"]) > 2e-5 * q["area"] or abs(bend - q["bend"]) > 1e-6 * per: faults.append(f"{name}: the DXF is {areas}, not {q['area']}")
    if max(abs(box[2] - box[0] - q["size"][0]), abs(box[3] - box[1] - q["size"][1]), abs(box[0]), abs(box[1])) > 1e-4 * per: faults.append(f"{name}: the DXF is {box}, not {q['size']}")
    if name in ("one_bend", "tab_inch", "corner_relief", "curves", "washer"):
        r = run(q["script"])
        open(folder + "/flat.step", "w").write(r["sheet"]["step"])
        s = build123d.import_step(folder + "/flat.step").solids()
        b, k = s[0].bounding_box(), 25.4 / per
        if len(s) != 1 or abs(s[0].volume - q["area"] * t * k ** 3) > 1e-4 * s[0].volume or max(abs(b.max.X - b.min.X - k * q["size"][0]), abs(b.max.Y - b.min.Y - k * q["size"][1]), abs(b.max.Z - b.min.Z - k * t)) > 5e-3: faults.append(f"{name}: the STEP file is {b}")
r = run(got["ask"])
if r["sheet"].get("t") != 0.125 or len(r["engravings"]) != 1 or r["units"] != "inch": faults.append(f"asked by the page: {r.get('sheet')}")
print(json.dumps({"faults": faults[:20], "points": count}))
"""


@unittest.skipUnless(Path(tm.NODE).exists() and tm.build_python(), "no build123d or node here")
class SheetMetal(unittest.TestCase):
    def test_flats_against_the_solids(self):
        with tempfile.TemporaryDirectory() as tmp:
            js = subprocess.run([tm.NODE, "--input-type=module", "-e", JS, "--", str(folders.REPO), tmp], capture_output=True, text=True, check=False, timeout=300)
            self.assertEqual(js.returncode, 0, js.stderr[-3000:])
            py = subprocess.run([str(tm.build_python()), "-B", "-c", CHECK, str(folders.REPO), tmp], env=tm.clean_env(), capture_output=True, text=True, check=False, timeout=600)
            self.assertEqual(py.returncode, 0, py.stderr[-3000:])
            got = json.loads(py.stdout.strip().splitlines()[-1])
            self.assertEqual(got["faults"], [])
            self.assertGreater(got["points"], 1800)


if __name__ == "__main__":
    unittest.main()
