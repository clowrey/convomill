#!/usr/bin/env python3
"""mm chosen in place of inch, and the other way round, in every maker of usual parts (examples/parts/*.py with such a choice): the numbers are turned over as the page does it (turnScript() in
page/part/part_sizes.js), and the part is the same one: as big within 0.0005 in on every side, as much metal, the same threads, limits and words on it. And turned back, the script is the one it was.

    python3 tests/planner/test_both_units.py --all [KIND ...]       each kind in all sizes of its table (examples/makers_table.py) and with every answer to every one of its choices: some minutes

Skipped without a Python with build123d."""
from __future__ import annotations

import json
import re
import subprocess
import sys
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
from test_make_examples import NODE, build_python, clean_env  # noqa: E402

ROOT = folders.REPO
# As makers were before they went by the size: their key, their steps and their screw come from the unit. Parts that were kept so are there, and the page turns them over, too
OLDER = '''from math import ceil
from build123d import *
from mill import *

units("inch")

# Sizes
typed_in = "inch"       # Lengths are typed in: inch | mm
high = 0.5              # Height
bore = 0.75             # Bore
hub = 0                 # Hub, 0 for the usual
holes = 3               # How many

one, said, step = typed(typed_in)
mm = typed_in == "mm"
row = next(r for r in (KEYS_MM if mm else KEYS_INCH) if bore <= r[0] + 1e-6)
D, wide, deep = bore * one, row[1] * one, row[2] * one
need(D <= 3, f"at most {said(3)}", "bore")
HD = hub * one or ceil(1.7 * D / step - 1e-6) * step
part = Cylinder(HD / 2, high * one) - Cylinder(D / 2, 3) - Pos(D / 4 + deep / 2, 0) * Box(D / 2 + deep, wide, 3)
part -= PolarLocations(HD / 2, int(holes)) * Cylinder(0.05, 3)
setup("top", origin="center")
'''
CASES = r"""
import json, re, sys
sys.path.insert(0, sys.argv[1])
import makers as m
from sprockets import sized
out, every, kinds = [], sys.argv[2] == "all", sys.argv[3:]
for f in sorted((m.folders.REPO / "examples/parts").glob("*.py")):
    text, kind = f.read_text(encoding="utf-8"), f.stem
    if not re.search(r'^\w+ = "(?:inch|mm)" *#[^#\n]*typed in: (?:inch|mm) \| (?:inch|mm)$', text, re.M) or (kinds and kind not in kinds):
        continue
    rows = [(name, sizes) for name, sizes, _ in m.TABLE.get(kind, [])]
    picks = {n: [q.strip() for q in w.split("|")] for n, w in re.findall(r'^(\w+) = "[^"]*" *# [^:\n]+: ([^|\n]+(?:\|[^|\n]+)+)$', text, re.M)}
    own = {n: next(q for q in w if q.startswith("own")) for n, w in picks.items() if any(q.startswith("own") for q in w)}
    if not every:
        rows = []
    rows += [("as it comes", {}), ("own", own)] + [(f"{n} own", {n: q}) for n, q in own.items()]
    if every:
        rows += [(f"{n} {q}", {n: q}) for n, w in picks.items() for q in w]
    seen = set()
    for name, sizes in rows:
        script = sized(text, sizes)
        if script not in seen:
            seen.add(script)
            out.append([kind, name, script])
if not kinds or "older" in kinds:
    text = sys.stdin.read()
    out += [["older", f"{bore} {unit}", re.sub(r"(?m)^bore = \S+", f"bore = {bore}", text.replace('typed_in = "inch"', f'typed_in = "{unit}"').replace("high = 0.5 ", f"high = {high} "))] for unit, bore, high in (("inch", 0.75, 0.5), ("inch", 0.7874, 0.5), ("inch", 1.25, 1), ("mm", 20, 12), ("mm", 19.05, 12), ("mm", 6, 10), ("mm", 76.2, 10))]
json.dump(out, sys.stdout)
"""
TURN = r"""
import fs from 'node:fs';
import { scriptSizes, sizesTypedIn, turnScript } from %s;
const out = [];
for (const [kind, name, script] of JSON.parse(fs.readFileSync(0, 'utf8'))) {
  let now = script, back = script;
  const units = scriptSizes(script).flatMap((g) => g.rows.flatMap((r) => r.cells)).filter((c) => c.pick && c.pick.length === 2 && sizesTypedIn(script, c.id).length), other = (c) => c.pick.find((q) => q !== c.text);
  for (const c of units) now = turnScript(now, c.id, other(c));
  back = now;
  for (const c of units) back = turnScript(back, c.id, c.text);
  const say = (s) => scriptSizes(s).flatMap((g) => g.rows.flatMap((r) => r.cells.map((c) => `${c.id} ${c.text}`)));
  out.push([kind, name, script, now, units.length, JSON.stringify(say(back)) === JSON.stringify(say(script))]);
}
process.stdout.write(JSON.stringify(out));
"""
BUILD = r"""
import json, sys
sys.path.insert(0, sys.argv[1])
import makers as m
def built(script):
    m.mill.reset()
    ns = {"__name__": "part"}
    try:
        exec(script, ns)
        part = m.mill.collect(ns)
    except ValueError as e:
        return {"no": str(e).split(":")[0]}
    k, shape = 25.4 if part["units"] == "mm" else 1, ns["part"]
    b, near = shape.bounding_box(), lambda v: round(v / k, 3) + 0.0
    return {"box": [v / k for v in (*b.min, *b.max)], "volume": shape.volume / k ** 3, "area": shape.area / k ** 2, "faces": len(shape.faces()), "threads": sorted([t["thread"], t["face"], *(near(v) for v in t["at"]), near(t["depth"] or 0)] for t in part["threads"]),
            "words": [e.get("text") for e in part.get("engravings", [])], "checks": [[c.get("what"), c["size"] / k] for c in part.get("checks", []) if "size" in c]}
def same(a, b):
    # the same words, and the same numbers but for what a number may be off when it is rounded
    if isinstance(a, list) and isinstance(b, list):
        return len(a) == len(b) and all(same(p, q) for p, q in zip(a, b))
    return abs(a - b) < 0.0015 if isinstance(a, float) and isinstance(b, float) else a == b
out = []
for kind, name, script, now, units, back in json.load(sys.stdin):
    a, b, bad = built(script), built(now), []
    if not units: bad.append("no choice of mm or inch says what it is for")
    if not back: bad.append("turned back it is another script")
    if ("no" in a) != ("no" in b) or a.get("no") != b.get("no"): bad.append(f"{a.get('no', 'made')} / {b.get('no', 'made')}")
    elif "no" not in a:
        off = max(abs(p - q) for p, q in zip(a["box"], b["box"]))
        if off > 0.0005: bad.append(f"its sides are {off:.4f} in off")
        if abs(a["volume"] - b["volume"]) > 1e-5 * a["volume"]: bad.append(f"its volume is {a['volume']:.6f} and {b['volume']:.6f}")
        for q in ("faces", "threads", "words", "checks"):
            if not same(a[q], b[q]): bad.append(f"{q}: {a[q]} and {b[q]}")
    out.append([kind, name, "refused" if "no" in a else "made", bad])
    print(f"{kind}, {name}: {'; '.join(bad) or 'the same, ' + out[-1][2]}", file=sys.stderr, flush=True)
json.dump(out, sys.stdout)
"""


def run(args: list, text: str = "", quiet: bool = True) -> str:
    r = subprocess.run(args, input=text, capture_output=quiet, stdout=None if quiet else subprocess.PIPE, text=True, env=clean_env(), timeout=3000, check=False)
    if r.returncode:
        raise AssertionError((r.stderr or "")[-1500:])
    return r.stdout


def compared(python: str, every: bool = False, kinds: list | None = None, quiet: bool = True) -> list:
    """[[kind, which sizes, 'made' or 'refused' (the same way in both units), what is wrong]]"""
    here = str(ROOT / "examples")
    cases = run([python, "-c", CASES, here, "all" if every else "some", *(kinds or [])], OLDER)
    turned = run([NODE, "--input-type=module", "-e", TURN % json.dumps((ROOT / "page/part/part_sizes.js").as_uri())], cases)
    # (three at a time)
    rows = json.loads(turned)
    with ThreadPoolExecutor(3) as pool:
        parts = list(pool.map(lambda i: json.loads(run([python, "-c", BUILD, here], json.dumps(rows[i::3]), quiet)), range(3)))
    return sorted(q for part in parts for q in part)


class BothUnits(unittest.TestCase):
    @unittest.skipUnless(NODE and build_python(), "needs node and a Python with build123d")
    def test_every_maker_gives_the_same_part_in_mm_and_in_inches(self):
        got = compared(build_python())
        self.assertEqual([q for q in got if q[3]], [])
        self.assertGreater(len({q[0] for q in got}), 25)
        self.assertEqual(sum(q[0] == "older" and q[2] == "made" for q in got), 7)
        self.assertGreater(sum(q[2] == "made" for q in got), 50)

    def test_every_choice_of_mm_or_inch_says_once_what_it_is_for(self):
        for f in sorted((ROOT / "examples/parts").glob("*.py")):
            text = f.read_text(encoding="utf-8")
            for name in re.findall(r'^(\w+) = "(?:inch|mm)" *#[^#\n]*typed in: (?:inch|mm) \| (?:inch|mm)$', text, re.M):
                self.assertEqual(len(re.findall(rf"\b{name} is for: \w", text)), 1, f"{f.name}: {name}")


if __name__ == "__main__":
    if "--all" in sys.argv:
        rows = compared(build_python(), True, [a for a in sys.argv[1:] if a != "--all"], quiet=False)
        wrong = [q for q in rows if q[3]]
        print(f"{len(rows)} looked at in both units, {sum(q[2] == 'made' for q in rows)} made, {len(rows) - sum(q[2] == 'made' for q in rows)} refused in both, {len(wrong)} not the same")
        raise SystemExit(bool(wrong))
    unittest.main()
