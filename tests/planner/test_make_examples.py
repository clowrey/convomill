#!/usr/bin/env python3
"""MAKE PROGRAM (planner/part_make.js) against parts with known answers: the new interface's examples and random
parts are built with build123d, made as G-code and as a conversational program, and the moves LinuxCNC's interpreter
makes of each are measured against what was asked for (examples/ask-the-assistant/measure.mjs). A part is right, or it is refused with the reason.

It needs the examples and a Python with build123d, and is skipped without them.
MAKE_EXAMPLES_SEEDS=300 tries that many random parts (default 8)."""
from __future__ import annotations

import dataclasses
import functools
import json
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
REPO = folders.REPO
import canon_moves  # noqa: E402
import server  # noqa: E402

NODE = os.environ.get("NODE") or shutil.which("node", path=str(Path.home() / "opt/node/bin")) or shutil.which("node") or "node"
EXAMPLES = folders.REPO / "examples/ask-the-assistant/examples.json"
SIM_TOOLS = folders.REPO / "linuxcnc/practice-machine/tool.tbl"
MATERIAL = {"1018": "steel", "304 stainless": "stainless", "delrin": "plastic"}
SEEDS = int(os.environ.get("MAKE_EXAMPLES_SEEDS", "8"))

# runs in build123d's Python: part descriptions in, what mill.py's collect() says of each model out
BUILD = """
import json, sys
sys.path[:0] = sys.argv[1:3]
import mill, part_features
out = []
for part, origin in json.load(sys.stdin):
    feats = [dict(f) for f in part["features"] if f["type"] not in ("chamfer", "note")]
    for f in feats:
        if f["type"] in ("hole", "pocket", "slot", "outside"):
            f["depth"] = f.get("depth") or "through"
    norm = {"name": "P", "units": part["units"], "origin": origin, "material": "aluminum", "stock": dict(zip("xyz", part["stock"])), "features": feats}
    ns = {"__name__": "part"}
    exec(part_features.script(norm, part_features.read(norm)), ns)
    mill.reset()
    mill.units(part["units"])
    out.append({**mill.collect({"part": ns["build_part"]()}), "edges": []})
json.dump(out, sys.stdout)
"""


@functools.cache
def build_python() -> str | None:
    """a Python with build123d: CONVOMILL_CAD_PYTHON, the assistant's own, or ~/build123d-venv"""
    for py in (os.environ.get("CONVOMILL_CAD_PYTHON"), Path.home() / ".local/share/convomill-voice/venv/bin/python", Path.home() / "build123d-venv/bin/python"):
        if py and Path(py).exists() and subprocess.run([str(py), "-c", "import build123d"], env=clean_env(), capture_output=True, check=False, timeout=120).returncode == 0:
            return str(py)
    return None


def clean_env() -> dict:
    """without the LinuxCNC sandbox's Python modules and libraries"""
    return {k: v for k, v in os.environ.items() if k not in ("PYTHONPATH", "PYTHONHOME", "LD_LIBRARY_PATH")}


def canon(made: dict) -> list[dict]:
    """what LinuxCNC does with a program makeProgram() gave, conversational ones through the translator"""
    with tempfile.TemporaryDirectory() as tmp:
        f = Path(tmp) / f"P.{made['kind']}"
        f.write_text(made["program"], encoding="utf-8")
        if made["kind"] == "dp":
            r = subprocess.run([sys.executable, str(folders.REPO / "translator/dp2ngc.py"), str(f), "-o", str(f.with_suffix(".ngc"))], capture_output=True, text=True, check=False)
            if r.returncode:
                raise ValueError(r.stderr[-300:])
        return canon_moves.moves(f.with_suffix(".ngc"), SIM_TOOLS)


@unittest.skipUnless(Path(NODE).exists() and canon_moves.available(), "no node or no LinuxCNC interpreter here")
class BothKinds(unittest.TestCase):
    def test_the_conversational_cuts_where_the_g_code_does_on_linuxcnc(self):
        """In mm too: the control's cycles took the tool's diameter in the machine's inches, and cut a diameter too wide."""
        tools = [{"tool": int(m[1]), "diameter": float(m[2]), "comment": m[3]} for m in re.finditer(r"^T(\d+) .*?D([\d.]+).*?;(.*)$", SIM_TOOLS.read_text(encoding="utf-8"), re.M)]
        for name, top in (("part_tricky", [90 / 25.4, 60 / 25.4, 20 / 25.4]), ("part_pads", [5, 2, 1]), ("part_pockets", [8, 5, 1]), ("part_curves", None), ("part_mitre", None), ("part_fillet", None)):
            part = json.loads((folders.FIXTURES / f"{name}.json").read_text(encoding="utf-8"))
            block = {"block": {"min": [0, 0, -top[2]], "max": [top[0], top[1], 0]}} if top else {}
            # (light, quick cuts are taken for more in G-code: they come in from further out, and so other tools may be saved in the one than in the other)
            jobs = [{"part": part, "options": {"tools": tools, "out": out, "fast": False, "few": False, **block}} for out in ("ngc", "dp")]
            r = subprocess.run([NODE, str(folders.REPO / "for-developers/make_program.mjs")], input=json.dumps(jobs), capture_output=True, text=True, check=True)
            reach = []
            for made in json.loads(r.stdout):
                self.assertEqual(made["errors"], [], name)
                box: dict = {}
                for s in canon(made):
                    if s["type"] == "feed" and s["end"][2] < -0.02:
                        b = box.setdefault(s["tool"], [9.0, 9.0, 9.0, -9.0, -9.0])
                        x, y, z = s["end"]
                        b[:] = [min(b[0], x), min(b[1], y), min(b[2], z), max(b[3], x), max(b[4], y)]
                reach.append(box)
            self.assertEqual(sorted(reach[0]), sorted(reach[1]), name)
            for t, b in reach[0].items():
                for u, v in zip(b, reach[1][t]):
                    self.assertAlmostEqual(u, v, delta=0.03, msg=f"{name}: T{t} {b} {reach[1][t]}")

    def test_the_example_parts_that_are_g_code_run_on_linuxcnc(self):
        """And stay within a tool's reach of their block, and don't go under it further than a drill's point."""
        found = 0
        for f in sorted((folders.ALL_PROGRAMS).glob("*.ngc")):
            side = f.with_suffix(".cad.json")
            if not side.is_file():
                continue
            found += 1
            raw = json.loads(side.read_text(encoding="utf-8"))
            k, box = 1 / 25.4 if raw["units"] == "mm" else 1, raw["stock_bbox"]
            cuts = [s for s in canon({"kind": "ngc", "program": f.read_text(encoding="utf-8")}) if s["type"] in ("feed", "arc")]
            self.assertGreater(len(cuts), 50, f.name)
            # (each holding counts from its own zero, on what is left of the block by then)
            holds = ((raw.get("part_cuts") or {}).get("whole") or {}).get("holdings") or []
            rows, moves, parts = f.read_text(encoding="utf-8").splitlines(), canon({"kind": "ngc", "program": f.read_text(encoding="utf-8")}), []
            # (LinuxCNC's line numbers run ahead: a holding ends with the move to where the tool waits, the last one before the stop)
            for stop in [i for i, row in enumerate(rows) if row.strip() == "M0"] if holds else []:
                x, y = next(m.groups() for row in reversed(rows[:stop]) if (m := re.match(r"G0 X(\S+) Y(\S+)$", row.strip())))
                # (the next holding may begin at that very place: the one that ends has cut something)
                begun = next(i for i, s in enumerate(moves) if s["type"] in ("feed", "arc"))
                at = next(i for i, s in enumerate(moves) if i > begun and s["type"] == "rapid" and s["line"] >= stop and math.dist(s["end"][:2], [float(x) * k, float(y) * k]) < 1e-3)
                parts.append(moves[:at + 1])
                moves = moves[at + 1:]
            parts.append(moves)
            boxes = [list(zip(h["box"]["min"], h["box"]["max"])) for h in holds] or [[(box[a][0] * k, box[a][1] * k) for a in "xyz"]]
            self.assertEqual(len(parts), len(boxes), f.name)
            for n, (all_of_it, b) in enumerate(zip(parts, boxes)):
                mine = [s for s in all_of_it if s["type"] in ("feed", "arc")]
                self.assertTrue(mine, f"{f.name}, holding {n + 1}")
                for i, a in enumerate("xyz"):
                    low, high = min(s["end"][i] for s in mine), max(s["end"][i] for s in mine)
                    self.assertGreater(low, b[i][0] - (0.35 if a == "z" else 1.6), f"{f.name} {a}, holding {n + 1}")
                    self.assertLess(high, b[i][1] + 1.6, f"{f.name} {a}, holding {n + 1}")
        self.assertGreater(found, 3)

    def test_several_parts_are_cut_alike_in_both_and_each_like_the_first(self):
        """Out of one plate, in vises, and in vises with zeros of their own (all of them 0 here): what the control's Repeat makes
        of one part is what the G-code says for each."""
        tools = [{"tool": int(m[1]), "diameter": float(m[2]), "comment": m[3]} for m in re.finditer(r"^T(\d+) .*?D([\d.]+).*?;(.*)$", SIM_TOOLS.read_text(encoding="utf-8"), re.M)]
        part = json.loads((folders.REPO / "tests/test-data/parts/part_pads.json").read_text(encoding="utf-8"))
        thick = {"min": [0, 0, -1.2], "max": [5, 2, 0]}              # (they stay on a slab, without tabs)
        ways = [({"way": "plate", "nx": 3, "ny": 2, "count": 5, "gapX": 1.0, "gapY": 1.0}, 5), ({"way": "plate", "nx": 3, "ny": 3, "gapX": 1.0, "gapY": 1.0, "slab": True}, 9), ({"way": "vises", "nx": 2, "ny": 2, "stepX": 9, "stepY": 6.5}, 4), ({"way": "vises", "nx": 3, "ny": 1, "wcs": True}, 1)]
        jobs = [{"part": part, "options": {"tools": tools, "out": out, "copies": c, "fast": False, "few": False, **({"block": thick} if c.get("slab") else {})}} for c, _n in ways for out in ("ngc", "dp")]
        r = subprocess.run([NODE, str(folders.REPO / "for-developers/make_program.mjs")], input=json.dumps(jobs), capture_output=True, text=True, check=True)
        made = json.loads(r.stdout)
        for n, (ask, places) in enumerate(ways):
            both = []
            for m in made[2 * n:2 * n + 2]:
                self.assertEqual(m["errors"], [], ask)
                self.assertEqual("(6)" in m["program"], m["kind"] == "dp" and not ask.get("wcs"))
                c, seen, order = m["copies"], {}, []
                for s in canon(m):
                    if not order or order[-1] != s["tool"]:
                        order.append(s["tool"])
                    if s["type"] == "feed" and s["end"][2] < -0.02:
                        x, y, z = s["end"]
                        # which part it is at, and where in it (from the middle between two of them on it is the next one)
                        at = [min(max(int((v - f - w / 2 + d / 2) // d), 0), k - 1) if d else 0 for v, f, w, d, k in ((x, c["from"][0], 5, c["stepX"], c["nx"]), (y, c["from"][1], 2, c["stepY"], c["ny"]))]
                        u, v = x - c["from"][0] - at[0] * c["stepX"], y - c["from"][1] - at[1] * c["stepY"]
                        b = seen.setdefault((at[1] * c["nx"] + at[0], s["tool"]), [9.0, 9.0, 9.0, -9.0, -9.0])
                        b[:] = [min(b[0], u), min(b[1], v), min(b[2], z), max(b[3], u), max(b[4], v)]
                self.assertEqual({p for p, _t in seen}, set(range(places)), ask)
                for (p, t), b in seen.items():
                    for u, v in zip(b, seen[0, t]):
                        self.assertAlmostEqual(u, v, delta=0.002, msg=f"{m['kind']} {ask}: part {p + 1}, T{t}")
                both.append((order, seen))
            self.assertEqual(both[0][0], both[1][0], ask)
            for key, b in both[0][1].items():
                for u, v in zip(b, both[1][1][key]):
                    self.assertAlmostEqual(u, v, delta=0.03, msg=f"{ask}: {key}")

    def test_between_vises_no_tool_goes_through_a_higher_one(self):
        """Each with a zero of its own: whatever their heights are and however far each tool hangs down, on the way out, back and at a change."""
        tools = [{"tool": t, "diameter": d, "comment": c} for t, d, c in ((7, 0.5, "1/2 end mill"), (3, 0.25, "1/4 end mill"), (1, 0.125, "1/8 end mill"), (5, 0.375, "3/8 end mill"))]
        part = json.loads((folders.REPO / "tests/test-data/parts/part_pads.json").read_text(encoding="utf-8"))
        row, square = [(0, 0), (10, 0), (20, 0), (30, 0)], [(0, 0), (5.6, 0), (0, 2.6), (5.6, 2.6)]
        jobs = [{"part": part, "options": {"tools": tools, "out": out, "copies": {"way": "vises", "nx": 4, "ny": 1, "wcs": True}}} for out in ("ngc", "dp")]
        r = subprocess.run([NODE, str(folders.REPO / "for-developers/make_program.mjs")], input=json.dumps(jobs), capture_output=True, text=True, check=True)
        for made in json.loads(r.stdout):
            self.assertEqual(made["errors"], [])
            # (a conversational program needs them in a row)
            for places in (row, square) if made["kind"] == "ngc" else (row,):
                for tops in ((0, 2, 0, 0), (0, 0.3, 3, 1), (1.5, 0, 0, 2.5)):
                    for length in ({}, {7: 0.0, 1: 1.8, 5: 0.4, 3: 1.0}, {7: 2.0, 1: 0.2, 5: 1.4, 3: 0.0}):
                        name = f"{made['kind']}, tops {tops} at {places[1]}, lengths {length}"
                        ways, seen = 0, set()
                        for tool, rapid, a, b in self.in_the_machine(made, places, tops, length):
                            near = [min(range(4), key=lambda i: math.hypot(p[0] - places[i][0] - 2.5, p[1] - places[i][1] - 1)) for p in (a, b)]
                            if not rapid:
                                seen.add((tool, near[1]))
                            if near[0] == near[1]:
                                continue
                            ways += 1
                            self.assertTrue(rapid, name)
                            for k in range(401):
                                x, y, z = (u + (v - u) * k / 400 for u, v in zip(a, b))
                                for (px, py), top in zip(places, tops):
                                    if px - 0.25 < x < px + 5.25 and py - 0.25 < y < py + 2.25:
                                        self.assertGreater(z, top + 0.9, f"{name}: T{tool} from {a} to {b}")
                        # each tool at each vise; between them once out and once back, but for the last one
                        used = {t for t, _v in seen}
                        self.assertEqual(seen, {(t, v) for t in used for v in range(4)}, name)
                        self.assertGreaterEqual(ways, 3 * len(used), name)

    def in_the_machine(self, made: dict, places: list, tops: tuple, length: dict) -> list:
        """[(tool, rapid, start, end)]: where the tool's tip goes in the machine, by LinuxCNC's interpreter, with these work offsets and tool lengths"""
        with tempfile.TemporaryDirectory() as tmp:
            f, table = Path(tmp) / f"P.{made['kind']}", Path(tmp) / "tool.tbl"
            f.write_text(made["program"], encoding="utf-8")
            if made["kind"] == "dp":
                subprocess.run([sys.executable, str(folders.REPO / "translator/dp2ngc.py"), str(f), "-o", str(f.with_suffix(".ngc"))], capture_output=True, check=True)
            g = f.with_suffix(".ngc")
            lines = g.read_text(encoding="utf-8").split("\n")
            at = next(i for i, x in enumerate(lines) if x == "G54")
            lines[at:at] = [f"G10 L2 P{i + 1} X{x} Y{y} Z{z}" for i, ((x, y), z) in enumerate(zip(places, tops))]
            g.write_text("\n".join(lines), encoding="utf-8")
            table.write_text("\n".join(re.sub(r"Z0 ", f"Z{length.get(int(x[1:].split()[0]), 0)} ", x) for x in SIM_TOOLS.read_text(encoding="utf-8").split("\n") if x.startswith("T")) + "\n", encoding="utf-8")
            r = subprocess.run(["bash", str(folders.REPO / "linuxcnc/get-linuxcnc/rs274.sh"), str(g), "--subpath", str(folders.REPO / "linuxcnc/subroutines"), "--tools", str(table)], capture_output=True, text=True, check=False)
        self.assertIn("PROGRAM_END", r.stdout, r.stderr[-300:])
        out, off, pos, tool, chosen, long = [], [0, 0, 0], None, 0, 0, 0.0
        for line in r.stdout.splitlines():
            m = canon_moves.CALL.match(line)
            if not m:
                continue
            v = [float(q) for q in re.findall(r"-?\d+\.?\d*", m[2])] if m[1] != "COMMENT" else []
            if m[1] == "SET_G5X_OFFSET":
                off = v[1:4]
            elif m[1] == "SELECT_TOOL":
                chosen = int(v[0])
            elif m[1] == "CHANGE_TOOL":
                tool = chosen
            elif m[1] == "USE_TOOL_LENGTH_OFFSET":
                if pos:                                      # the machine stands still, and the next one hangs lower or higher by the difference
                    pos = [pos[0], pos[1], pos[2] - (v[2] - long)]
                long = v[2]
            elif m[1] in ("STRAIGHT_TRAVERSE", "STRAIGHT_FEED", "ARC_FEED"):
                to = [q + o for q, o in zip((v[0], v[1], v[5] if m[1] == "ARC_FEED" else v[2]), off)]
                if pos and tool:
                    out.append((tool, m[1] == "STRAIGHT_TRAVERSE", pos, to))
                pos = to
        return out

    def test_a_reamer_goes_straight_in_and_out_at_its_feed_in_both(self):
        """Not at rapid on the way out either; and its drill has been there first."""
        tools = [{"tool": int(m[1]), "diameter": float(m[2]), "comment": m[3]} for m in re.finditer(r"^T(\d+) .*?D([\d.]+).*?;(.*)$", SIM_TOOLS.read_text(encoding="utf-8"), re.M)]
        part = json.loads((folders.REPO / "tests/test-data/parts/part_fits.json").read_text(encoding="utf-8"))
        r = subprocess.run([NODE, str(folders.REPO / "for-developers/make_program.mjs")], input=json.dumps([{"part": part, "options": {"tools": tools, "out": out}} for out in ("ngc", "dp")]), capture_output=True, text=True, check=True)
        size, reamers = {t["tool"]: t["diameter"] for t in tools}, {t["tool"] for t in tools if "reamer" in t["comment"]}
        reached = []
        for made in json.loads(r.stdout):
            self.assertEqual(made["errors"], [])
            holes: dict = {}
            for s in canon(made):
                x, y, z = s["end"]
                at = (round(x, 3), round(y, 3))
                if s["tool"] not in reamers:
                    if s["type"] == "feed" and x == s["start"][0] and y == s["start"][1]:
                        holes[at] = [min(z, holes.get(at, [9])[0]), size[s["tool"]]]
                elif min(s["start"][2], z) < 0:
                    self.assertEqual((s["type"], s["start"][:2]), ("feed", [x, y]), f"{made['kind']}: {s}")
                    self.assertIn(at, holes, "no drill was here")
                    holes[at] = [*holes[at][:2], s["tool"], min(z, holes[at][3] if len(holes[at]) > 3 else 9)]
            reached.append({at: h[2:] for at, h in holes.items() if len(h) > 2})
        self.assertEqual(len(reached[0]), 6)
        self.assertEqual(reached[0], reached[1])

    def test_a_counterbore_s_pilot_only_goes_into_its_hole_in_both(self):
        """It hangs half the cutter's diameter under its edges: across only over everything, down at feed."""
        tools = [{"tool": int(m[1]), "diameter": float(m[2]), "comment": m[3]} for m in re.finditer(r"^T(\d+) .*?D([\d.]+).*?;(.*)$", SIM_TOOLS.read_text(encoding="utf-8"), re.M) if "end mill" not in m[3]]
        part = json.loads((folders.REPO / "tests/test-data/parts/part_screws.json").read_text(encoding="utf-8"))
        r = subprocess.run([NODE, str(folders.REPO / "for-developers/make_program.mjs")], input=json.dumps([{"part": part, "options": {"tools": tools, "out": out}} for out in ("ngc", "dp")]), capture_output=True, text=True, check=True)
        long = {t["tool"]: t["diameter"] / 2 for t in tools if "counterbore" in t["comment"]}
        went = []
        for made in json.loads(r.stdout):
            self.assertEqual(made["errors"], [])
            mine, drilled = [], set()
            for s in canon(made):
                (x, y, z), (x1, y1, z1) = s["start"], s["end"]
                if s["tool"] not in long:
                    if z1 < -0.75:
                        drilled.add((round(x1, 3), round(y1, 3)))
                elif min(z, z1) - long[s["tool"]] < 0:
                    self.assertEqual((x, y), (x1, y1), f"{made['kind']}: across with its pilot in the metal: {s}")
                    self.assertIn((round(x, 3), round(y, 3)), drilled)
                    self.assertTrue(z1 > z or s["type"] == "feed", s)
                    mine.append((s["tool"], round(x, 3), round(y, 3), round(min(z, z1), 3), z1 > z))
            went.append(mine)
        self.assertEqual(len(went[0]), 10)
        self.assertEqual(went[0], went[1])


@unittest.skipUnless(EXAMPLES.exists() and canon_moves.available() and Path(NODE).exists() and (folders.REPO / "server/assistant/part_features.py").exists() and build_python(), "no examples, node or build123d here")
class MakeExamples(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = server.WebConsole(server.make_backend(demo=True))
        cls.addClassCleanup(cls.app.stop)
        cls.tools = [dataclasses.asdict(t) for t in cls.app.backend.read_tool_table()]
        cls.table = {t["tool"]: t["diameter"] for t in cls.tools}
        cls.profiles = cls.app._infer_profiles_for_gcode("".join(f"T{t} M6\n" for t in cls.table))

    def node(self, script: Path, data: object) -> object:
        for _ in range(3):
            r = subprocess.run([NODE, str(script)], input=json.dumps(data, default=dataclasses.asdict), capture_output=True, text=True, check=False)
            if r.returncode >= 0:                    # below 0: node itself died
                break
        self.assertEqual(r.returncode, 0, r.stderr[-800:])
        return json.loads(r.stdout)

    def make(self, parts: list[tuple[str, dict, str, str]], tools: list[dict]) -> list[tuple[str, dict, dict]]:
        """(name, the part, makeProgram's answer) in both kinds"""
        models = []
        for i in range(0, len(parts), 20):
            r = subprocess.run([build_python(), "-B", "-c", BUILD, str(folders.REPO / "planner/python"), str(folders.REPO / "server/assistant")], input=json.dumps([[p, o] for _n, p, o, _m in parts[i:i + 20]]), env=clean_env(), capture_output=True, text=True, check=False)
            self.assertEqual(r.returncode, 0, r.stderr[-800:])
            models += json.loads(r.stdout)
        jobs, names = [], []
        for (name, part, origin, material), model in zip(parts, models):
            b = self.block(part, origin)
            for out in ("ngc", "dp"):
                names.append((f"{name} {out}", part, origin))
                jobs.append({"part": model, "options": {"tools": [{k: t[k] for k in ("tool", "diameter", "comment")} for t in tools], "block": b, "material": material, "maxRpm": 6000, "out": out, "name": "EXAMPLE"}})
        chunks = [jobs[i:i + 12] for i in range(0, len(jobs), 12)]
        with ThreadPoolExecutor(6) as pool:
            made = [m for chunk in pool.map(lambda c: self.node(folders.REPO / "for-developers/make_program.mjs", c), chunks) for m in chunk]
        return [(n, p, {**m, "origin": o}) for (n, p, o), m in zip(names, made)]

    @staticmethod
    def block(part: dict, origin: str) -> dict:
        x, y, z = (v / (25.4 if part["units"] == "mm" else 1) for v in part["stock"])
        ox, oy = (x / 2, y / 2) if origin == "center" else (0, 0)
        return {"min": [-ox, -oy, -z], "max": [x - ox, y - oy, 0]}

    def faults(self, job: tuple[str, dict, dict]) -> list:
        _name, part, m = job
        try:
            segments = canon(m)
        except ValueError as e:
            return [str(e)]
        prog = {"result": {"segments": segments}, "tool_table": self.table, "tool_profiles": self.profiles, "workpiece": {**self.block(part, m["origin"]), "estimated": False}}
        return self.node(folders.REPO / "examples/ask-the-assistant/measure.mjs", {"program": prog, "part": part})["faults"]

    def check(self, parts: list, tools: list[dict]) -> tuple[int, int]:
        made = self.make(parts, tools)
        good = [m for m in made if m[2]["ok"]]
        with ThreadPoolExecutor(6) as pool:
            for job, faults in zip(good, pool.map(self.faults, good)):
                with self.subTest(job[0]):
                    self.assertEqual(faults, [])
        for name, _part, m in made:
            if not m["ok"]:
                with self.subTest(name):
                    self.assertTrue(m["errors"] and not m["program"])
                    self.assertNotIn("It failed", " ".join(m["errors"]))
        return len(good), len(made)

    def random(self, seeds: range) -> list:
        from test_examples import random_part
        return [(f"random {s}", p, more["origin"], MATERIAL.get(more["material"], "aluminum")) for s in seeds for p, more in [random_part(s)]]

    def test_every_example_is_made_right_in_both_kinds(self):
        examples = [e for e in json.loads(EXAMPLES.read_text(encoding="utf-8"))["examples"] if e["expect"] == "part"]
        good, of = self.check([(e["id"], e["part"], "center" if i % 2 else "corner", "aluminum") for i, e in enumerate(examples)], self.tools)
        self.assertEqual(good, of)

    def test_random_parts_are_made_right(self):
        good, of = self.check(self.random(range(1000, 1000 + SEEDS)), self.tools)
        self.assertEqual(good, of)

    def test_with_few_tools_a_part_is_right_or_refused(self):
        good, of = self.check(self.random(range(2000, 2000 + SEEDS)), [t for t in self.tools if t["tool"] in (2, 5, 7, 22, 23, 25)])
        self.assertTrue(0 < good < of)


@unittest.skipUnless(build_python(), "needs a Python with build123d")
class WholeExamples(unittest.TestCase):
    """The examples of the program list that are cut from several sides: the card, COMPARE for each holding and COMPARE for the whole piece say the same (simulator/compare/whole_held.js)."""

    def test_card_and_compare_agree(self):
        programs, built = folders.ALL_PROGRAMS, "import json, sys\nsys.path.insert(0, sys.argv[1])\nimport mill\nout = {}\nfor name, script in json.load(sys.stdin).items():\n    mill.reset()\n    ns = {'__name__': 'part'}\n    exec(script, ns)\n    out[name] = {**mill.collect(ns), 'edges': []}\njson.dump(out, sys.stdout)"
        kept = {f.name.split(".")[0]: json.loads(f.read_text(encoding="utf-8")) for f in sorted(programs.glob("*.cad.json"))}
        whole = {name: raw for name, raw in kept.items() if (raw.get("part_cuts") or {}).get("whole") and (programs / f"{name}.ngc").exists()}
        self.assertGreaterEqual(len(whole), 5)
        parts = json.loads(subprocess.run([build_python(), "-B", "-c", built, str(folders.REPO / "planner/python")], input=json.dumps({n: r["part_script"] for n, r in whole.items()}), env=clean_env(), capture_output=True, text=True, check=True).stdout)
        tools = [{"tool": int(m[1]), "diameter": float(m[2]), "comment": m[3]} for m in re.finditer(r"^T(\d+) .*?D([\d.]+).*?;(.*)$", SIM_TOOLS.read_text(encoding="utf-8"), re.M)]
        jobs = [{"name": n, "part": parts[n], "tools": tools, "program": (programs / f"{n}.ngc").read_text(encoding="utf-8"), "whole": r["part_cuts"]["whole"]} for n, r in whole.items()]
        r = subprocess.run([NODE, str(folders.REPO / "tests/helpers/held_by_all.mjs")], input=json.dumps(jobs), capture_output=True, text=True, check=False)
        self.assertEqual(r.returncode, 0, r.stderr[-600:])
        for q in json.loads(r.stdout):
            with self.subTest(q["name"]):
                self.assertTrue(q["card"].startswith("All of it is made"), q)
                self.assertIn("holdings: all of it is made", q["whole"])
                self.assertFalse([t for t in q["holdings"] if "too deep" in t or "left on" in t or "stays" in t], q)


if __name__ == "__main__":
    unittest.main()
