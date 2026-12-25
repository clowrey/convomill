#!/usr/bin/env python3
"""The part maker (server/assistant/part_features.py) without an assistant: each example's own answer goes in, and the
program that comes out has to cut exactly that part; and what it is not told, it must refuse to guess."""
from __future__ import annotations

import copy
import dataclasses
import json
import math
import os
import random
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest import mock


sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
WEB = folders.REPO
import server  # noqa: E402,F401  (its paths)
import cad_cam_engine as engine  # noqa: E402
import part_features  # noqa: E402

NODE = os.environ.get("NODE") or shutil.which("node", path=str(Path.home() / "opt/node/bin")) or shutil.which("node") or "node"
EXAMPLES = [e for e in json.loads((folders.REPO / "examples/ask-the-assistant/examples.json").read_text(encoding="utf-8"))["examples"] if e["expect"] == "part"]


def spec_of(part: dict, origin: str = "corner") -> dict:
    feats = copy.deepcopy(part["features"])
    for f in feats:
        if f["type"] in ("hole", "pocket", "slot", "outside"):
            f["depth"] = f.get("depth") or "through"
    return {"name": "EXAMPLE", "units": part["units"], "origin": origin, "stock": dict(zip("xyz", part["stock"])), "features": [f for f in feats if f["type"] not in ("chamfer", "note")]}


def random_part(seed: int) -> tuple[dict, dict]:
    """A part with a feature of a random kind and size in each field of its top, and perhaps a face cut and an edge step."""
    rnd = random.Random(seed)
    mm = rnd.random() < 0.4
    k = 25.4 if mm else 1.0

    def size(lo: float, hi: float) -> float:
        v = rnd.uniform(lo, hi) * k
        return round(v, 1 if mm else 3)
    nx, ny = rnd.randint(1, 3), rnd.randint(1, 2)
    X, Y, Z = size(1.7 * nx, 2.6 * nx), size(1.7 * ny, 2.6 * ny), size(0.4, 1.5)
    feats: list[dict] = []
    top = 0.0
    if rnd.random() < 0.25:
        top = size(0.01, 0.08)
        feats.append({"type": "face", "depth": top})
    if rnd.random() < 0.3:
        feats.append({"type": "step", "sides": rnd.sample(["left", "right", "front", "back"], rnd.randint(1, 4)), "width": size(0.05, 0.2), "depth": round(top + size(0.05, 0.25), 3)})
    raised = rnd.random() < 0.2
    for i in range(nx):
        for j in range(ny):
            w, h = X / nx, Y / ny
            c = [round(w * (i + 0.5) + size(-0.05, 0.05), 3), round(h * (j + 0.5) + size(-0.05, 0.05), 3)]
            room = min(w, h) - 0.75 * k                       # what is free in this field, clear of a step
            depth = None if rnd.random() < 0.35 else round(top + rnd.uniform(0.15, 0.8) * (Z - top), 3)
            blind = depth or round(top + 0.4 * (Z - top), 3)
            kind = "outside" if raised and not i and not j else rnd.choice(["hole", "hole", "pocket", "pocket", "slot", "ring", "sunk", "bored"])
            if kind == "outside":
                r = round(rnd.uniform(0, 0.3) * k, 3)
                low = round(top + 0.3 * (Z - top), 3)
                feats.append({"type": "outside", "center": c, "depth": low, **({"dia": round(rnd.uniform(0.6, 1) * room, 3)} if rnd.random() < 0.5 else {"size": [round(rnd.uniform(0.6, 1) * room, 3), round(rnd.uniform(0.6, 1) * room, 3)], "r": min(r, round(0.25 * room, 3))})})
                top = low                                         # the other fields are down there
            elif kind == "hole":
                feats.append({"type": "hole", "at": [c], "dia": round(rnd.choice([rnd.uniform(0.13, 0.5) * k, rnd.uniform(0.3, 1) * room, 0.25 * k, 0.257 * k, 0.201 * k]), 4), "depth": depth})
            elif kind == "sunk":
                feats.append({"type": "hole", "at": [c], "dia": round(rnd.uniform(0.15, 0.3) * k, 3), "depth": None, "csink": {"dia": round(rnd.uniform(0.36, 0.48) * k, 3), "angle": rnd.choice([82, 90])}})
            elif kind == "bored":
                feats.append({"type": "hole", "at": [c], "dia": round(rnd.uniform(0.2, 0.4) * room, 3), "depth": None, "cbore": {"dia": round(rnd.uniform(0.55, 1) * room, 3), "depth": blind}})
                feats[-1]["dia"] = max(feats[-1]["dia"], round(0.13 * k, 3))
            elif kind == "pocket":
                a, b = round(rnd.uniform(0.4, 1) * room, 3), round(rnd.uniform(0.4, 1) * room, 3)
                f = {"type": "pocket", "center": c, "size": [a, b], "depth": depth}
                if rnd.random() < 0.6:
                    f["r"] = round(rnd.uniform(0.0626 * k, min(a, b) / 2), 3)
                if rnd.random() < 0.4:
                    f["angle"] = rnd.choice([15, 30, 45, 90, -20, 137])
                    f["size"] = [round(0.72 * a, 3), round(0.72 * b, 3)]
                    f["r"] = round(rnd.uniform(0.0626 * k, 0.36 * min(a, b)), 3) if "r" in f else None
                feats.append({q: v for q, v in f.items() if v is not None or q == "depth"})
            elif kind == "slot":
                a, width = math.radians(rnd.choice([0, 90, 30, 200])), round(rnd.uniform(0.126 * k, 0.5 * room), 3)
                ln = (room - width) / 2 * rnd.uniform(0.4, 1)
                feats.append({"type": "slot", "from": [round(c[0] - ln * math.cos(a), 4), round(c[1] - ln * math.sin(a), 4)], "to": [round(c[0] + ln * math.cos(a), 4), round(c[1] + ln * math.sin(a), 4)], "width": width, "depth": depth})
            else:
                outer = round(rnd.uniform(0.7, 1) * room, 3)
                feats.append({"type": "ring", "center": c, "outer": outer, "inner": round(outer - 2 * rnd.uniform(0.127 * k, 0.4 * outer), 3), "depth": blind})
    return {"units": "mm" if mm else "inch", "stock": [X, Y, Z], "features": feats}, {"origin": rnd.choice(["corner", "center"]), "material": rnd.choice(["aluminum", "1018", "304 stainless", "delrin"])}


class ExampleParts(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.app = server.WebConsole(server.make_backend(demo=True))
        cls.addClassCleanup(cls.app.stop)
        cls.tools = [dataclasses.asdict(t) for t in cls.app.backend.read_tool_table()]
        cls.addClassCleanup(setattr, engine, "find_build123d_python", engine.find_build123d_python)
        engine.find_build123d_python = lambda: None              # the model is checked in the page

    def cut(self, part: dict, origin: str = "corner", res: dict | None = None) -> tuple[dict, dict]:
        res = res or engine.compile_spec_to_dp(spec_of(part, origin), self.tools)
        self.assertTrue(res["ok"], res["errors"])
        table = self.app._tool_table()
        prev = {"result": server._segments_result(server.parse_gcode_segments(res["gcode"], tool_diameters=table), changes=server.tool_changes(res["gcode"]), gcode=res["gcode"]), "tool_table": table, "tool_profiles": self.app._infer_profiles_for_gcode(res["gcode"])}
        x, y, z = (v / (25.4 if part["units"] == "mm" else 1) for v in part["stock"])
        ox, oy = (x / 2, y / 2) if origin == "center" else (0, 0)
        return res, {"result": prev["result"], "tool_table": prev["tool_table"], "tool_profiles": prev["tool_profiles"], "workpiece": {"min": [-ox, -oy, -z], "max": [x - ox, y - oy, 0], "estimated": False}}

    def test_every_example_part_is_cut_as_described(self):
        jobs = []
        for i, e in enumerate(EXAMPLES):
            origin = "center" if i % 2 else "corner"
            with self.subTest(e["id"]):
                jobs.append((e["id"], json.dumps({"program": self.cut(e["part"], origin)[1], "part": e["part"]}, default=dataclasses.asdict)))

        for (name, _job), m in zip(jobs, self.measured([j for _n, j in jobs])):
            with self.subTest(name):
                self.assertTrue(m["ok"], m["faults"])

    def measured(self, jobs: list[str]) -> list[dict]:
        """What measure.mjs says of each {"program", "part"}, in a few processes side by side."""
        lots = [jobs[i::6] for i in range(6)]
        with ThreadPoolExecutor(6) as pool:
            done = list(pool.map(lambda lot: subprocess.run([NODE, str(folders.REPO / "examples/ask-the-assistant/measure.mjs")], input="\n".join(lot), capture_output=True, text=True, check=False), lots))
        for r in done:
            self.assertEqual(r.returncode, 0, r.stderr[-600:])
        answers = [iter(r.stdout.splitlines()) for r in done]
        return [json.loads(next(answers[i % 6])) for i in range(len(jobs))]

    def make(self, *features: dict, units: str = "inch", origin: str = "corner", stock: tuple = (4, 3, 0.5), **more) -> dict:
        return engine.compile_spec_to_dp({"name": "T", "units": units, "origin": origin, "stock": dict(zip("xyz", stock)), "features": list(features), **more}, self.tools)

    def test_nothing_is_guessed(self):
        """What is missing, unknown or impossible is named; before this a hole without a position it knew went to the middle."""
        hole = {"type": "hole", "at": [[1, 1]], "dia": 0.25, "depth": "through"}
        for words, *features in (
            ("at missing", {"type": "hole", "dia": 0.25, "depth": 0.5}),
            ("'pos'", {"type": "hole", "pos": [[1, 1]], "dia": 0.25, "depth": 0.5}),
            ("depth missing", {"type": "hole", "at": [[1, 1]], "dia": 0.25}),
            ("dia missing", {"type": "hole", "at": [[1, 1]], "depth": 0.5}),
            ("outside the block", {**hole, "at": [[1, 1], [-1, 1]]}),
            ("more than the block", {**hole, "depth": 2}),
            ("width missing", {"type": "slot", "from": [1, 1], "to": [2, 1], "depth": 0.2}),
            ("from, to, ", {"type": "slot", "center": [1.5, 1], "length": 1.5, "width": 0.5, "depth": 0.2}),
            ("center missing", {"type": "pocket", "size": [1, 1], "depth": 0.2}),
            ("either size or dia", {"type": "outside", "center": [2, 1.5], "depth": 0.2}),
            ("use outside for a boss", {"type": "circle_profile", "cx": 1, "cy": 1, "radius": 0.5, "depth": 0.2}),
            ("not one of", {"type": "chamfer", "size": 0.05}),
            ("cbore needs", {**hole, "cbore": {"dia": 0.2, "depth": 0.1}}),
            ("smallest in the tool table", {"type": "slot", "from": [1, 1], "to": [2, 1], "width": 0.015, "depth": 0.1}),
            ("smallest in the tool table", {"type": "pocket", "center": [2, 1], "size": [1, 1], "r": 0.005, "depth": 0.1}),
            ("square corners", {"type": "pocket", "center": [2, 1], "size": [1, 1], "r": 0, "depth": 0.1}),
            ("no such tool", {**hole, "csink": {"dia": 0.5, "angle": 110}}),
        ):
            with self.subTest(words), self.assertRaises(ValueError) as err:
                self.make(hole, *features)
            self.assertIn(words, str(err.exception))

    def lines(self, res: dict, event: str = "") -> list[str]:
        return [ln for ln in res["dp_text"].splitlines() if f"({event}" in ln]

    def head(self, res: dict, tool: int) -> tuple[float, float]:
        """Speed of a tool and the feed of its first cut."""
        text = res["dp_text"][res["dp_text"].index(f"T{tool}$"):]
        return float(re.search(r"M3S(\d+)[^\n]*T%d\$" % tool, res["dp_text"]).group(1)), float(re.search(r"F([\d.]+)\$", text).group(1))

    def test_a_tool_that_does_not_fit_is_not_used_and_it_is_said(self):
        nine = {"type": "hole", "at": [[20, 20]], "dia": 9, "depth": "through", "tool": "T3"}
        res = self.make(nine, units="mm", stock=(90, 60, 20))
        self.assertEqual([round(t["diameter"] * 25.4, 2) for t in self.tools if t["tool"] in res["tools_used"]], [9])      # its own drill, not drilled at 6.35
        self.assertIn("T3 (6.35 mm) does not fit", " ".join(res["warnings"]))
        for feature, tool, words in (({"dia": 0.25, "tool": "T7"}, 315, "T7 (0.5 in) does not fit"), ({"dia": 0.25, "tool": "T99"}, 315, "T99 is not in the tool table"), ({"dia": 0.9, "tool": "0.3 end mill"}, 7, "no 0.3 end mill in the tool table")):
            res = self.make({"type": "hole", "at": [[1, 1]], "depth": "through", **feature})
            self.assertEqual(res["tools_used"], [tool])
            self.assertIn(words, " ".join(res["warnings"]))
        self.assertEqual(self.make({"type": "hole", "at": [[1, 1]], "dia": 0.25, "depth": "through", "tool": "T3"})["warnings"], [])

    def test_only_an_end_mill_mills(self):
        pocket = {"type": "pocket", "center": [2, 1.5], "size": [2, 1], "r": 0.22, "depth": 0.4}
        for comment in ("7/16 drill", "7/16 center drill", "7/16 v-bit", "[T-SLOT H0.2 N0.2] 7/16 keyseat cutter", "[BULL R0.06] 7/16", "7/16 boring bar", "edge finder .4375", "7/16 reamer", "7/16-14 tap", "7/16 ball"):
            tools = [{**t, "comment": comment} if t["tool"] == 6 else t for t in self.tools]
            res = engine.compile_spec_to_dp({"name": "T", "stock": {"x": 4, "y": 3, "z": 0.5}, "features": [pocket]}, tools)
            self.assertNotIn(6, res["tools_used"], comment)
        drill = [{**t, "comment": "7/16 drill"} if t["tool"] == 6 else t for t in self.tools]
        res = engine.compile_spec_to_dp({"name": "T", "stock": {"x": 4, "y": 3, "z": 1}, "features": [{"type": "hole", "at": [[1, 1]], "dia": 0.4375, "depth": 0.5}]}, drill)
        self.assertIn("Z-0.6314", res["dp_text"])                          # its point goes below the full diameter

    def test_speeds_belong_to_the_material_the_tool_and_the_spindle(self):
        def speed(material: str, **size) -> tuple[float, float]:
            f = {"type": "pocket", "center": [2, 1.5], "size": [2, 1], "r": 0.25, "depth": 0.4, **size}
            res = self.make(f, material=material)
            return (*self.head(res, res["tools_used"][0]), " ".join(res["warnings"]))
        # by high-speed steel first: the simulator's end mills are carbide
        carbide, self.tools = self.tools, [{**t, "comment": t["comment"].replace("carbide", "HSS")} for t in self.tools]
        steel, alu = speed("steel"), speed("aluminum")
        for name in ("1018", "A36", "CRS"):
            self.assertEqual(speed(name), steel, name)
        for name in ("6061-T6", "7075", "Aluminium 6082", "alu"):
            self.assertEqual(speed(name), alu, name)
        for name in ("304", "stainless steel", "SS 316", "titanium", "cast iron", "4140 PH", "D2", "4130"):
            self.assertLess(speed(name)[0], steel[0], name)
        self.assertIn("not known here", speed("unobtainium")[2])
        self.assertLessEqual(speed("unobtainium")[0], speed("304")[0])
        self.assertLess(steel[0], 700)
        self.assertEqual(speed("aluminum", size=[0.3, 0.3], r=0.0625)[0], 3750)              # not faster than the spindle
        self.assertLess(speed("aluminum", size=[0.3, 0.3], r=0.0625)[1], 9)                  # a 1/8 cutter takes a small bite
        slow = engine.compile_spec_to_dp({"name": "T", "stock": {"x": 4, "y": 3, "z": 0.5}, "features": [{"type": "pocket", "center": [2, 1.5], "size": [2, 1], "depth": 0.1}]}, self.tools, max_rpm=1200)
        self.assertEqual(self.head(slow, slow["tools_used"][0])[0], 1200)
        big = self.make({"type": "outside", "center": [45, 30], "dia": 40, "depth": 5}, units="mm", stock=(90, 60, 20), material="steel")
        self.assertLess(self.head(big, big["tools_used"][0])[0], 700)                                             # it was 6000 when 0.75 was read as mm
        self.tools = carbide
        self.assertGreater(speed("steel")[0], 3 * steel[0])
        self.assertGreater(speed("steel")[1], 3 * steel[1])
        self.assertGreaterEqual(speed("aluminum")[1], alu[1])
        # a spindle asks for its own: weak at low speed, strong again in its low gear
        p = lambda d, **s: engine.default_cutting_params("steel", d, edge="carbide", spindle=s)
        self.assertGreater(p(1.0, hp=5, full=3750, low=420)["feed"], p(1.0, hp=1, full=3750, low=0)["feed"])
        self.assertLessEqual(p(2.0, hp=5, full=3750, low=420)["rpm"], 420)
        self.assertGreater(p(2.0, hp=5, full=3750, low=0)["rpm"], 420)

    def test_the_block_its_units_and_zero_are_not_guessed(self):
        hole = {"type": "hole", "at": [[1, 1]], "dia": 0.25, "depth": "through"}
        for words, spec in (("stock y is missing", {"stock": {"x": 4, "z": 1}}), ("stock x is missing", {}), ("units", {"units": "furlong", "stock": {"x": 4, "y": 3, "z": 1}}), ("origin", {"origin": "back edge", "stock": {"x": 4, "y": 3, "z": 1}}),
                            ("'length'", {"stock": {"length": 4, "x": 4, "y": 3, "z": 1}}), ("not a size", {"stock": {"x": "four", "y": 3, "z": 1}})):
            with self.subTest(words), self.assertRaises(ValueError) as err:
                engine.compile_spec_to_dp({"name": "T", "features": [hole], **spec}, self.tools)
            self.assertIn(words, str(err.exception))
        for said, unit in (("mm.", "mm"), ("Metric", "mm"), ("millimeters", "mm"), ("in", "inch"), ("Inches", "inch")):
            self.assertEqual(engine.normalize_part_spec({"units": said, "stock": {"x": 4, "y": 3, "z": 1}, "features": [hole]})["units"], unit)
        for said, zero in (("centre", "center"), ("top center", "center"), ("middle", "center"), ("lower left corner", "corner"), ("left front corner", "corner"), ("corner", "corner")):
            self.assertEqual(engine.normalize_part_spec({"origin": said, "stock": {"x": 4, "y": 3, "z": 1}, "features": [hole]})["origin"], zero)

    def test_what_contradicts_itself_is_refused(self):
        for words, *features in (
            ("two raised outlines", {"type": "outside", "center": [1, 1.5], "dia": 1, "depth": 0.2}, {"type": "outside", "center": [3, 1.5], "dia": 1, "depth": 0.2}),
            ("surface there is already 0.3 down", {"type": "outside", "center": [1, 1], "dia": 1, "depth": 0.3}, {"type": "hole", "at": [[3, 1]], "dia": 0.25, "depth": 0.2}),
            ("cbore is as deep", {"type": "hole", "at": [[1, 1]], "dia": 0.25, "depth": 0.2, "cbore": {"dia": 0.5, "depth": 0.3}}),
            ("outside the block", {"type": "slot", "from": [6, 1], "to": [8, 1], "width": 0.25, "depth": 0.2}),
            ("csink does not know 'depth'", {"type": "hole", "at": [[1, 1]], "dia": 0.25, "depth": "through", "csink": {"dia": 0.5, "angle": 82, "depth": 0.1}}),
            ("a bowl needs a ball end mill", {"type": "cavity", "center": [2, 1.5], "radius": 0.75, "depth": 0.25}),
            ("a round spot is a hole", {"type": "face", "center": [2, 1.5], "dia": 1.5, "depth": 0.1}),
            ("center, start_angle missing", {"type": "bolt_circle", "circle_dia": 2, "count": 4, "dia": 0.25, "depth": "through"}),
        ):
            with self.subTest(words), self.assertRaises(ValueError) as err:
                self.make(*features)
            self.assertIn(words, str(err.exception))
        # a smaller outline on a larger one is a stepped boss
        part = {"units": "inch", "stock": [4, 3, 1], "features": [{"type": "outside", "center": [2, 1.5], "dia": 1, "depth": 0.2}, {"type": "outside", "center": [2, 1.5], "dia": 2, "depth": 0.5}]}
        self.assertEqual(self.wrong(spec_of(part), part), [])

    def test_countersinks_start_at_the_surface_and_come_last(self):
        sunk = {"type": "hole", "at": [[1, 1], [3, 1]], "dia": 0.25, "csink": {"dia": 0.5, "angle": 82}}
        for under in ([{"type": "face", "depth": 0.05}], [{"type": "step", "sides": ["left"], "width": 2, "depth": 0.25}], [{"type": "pocket", "center": [1, 1], "size": [1, 1], "r": 0.25, "depth": 0.2}], [{"type": "outside", "center": [3, 1], "dia": 1.2, "depth": 0.3}]):
            part = {"units": "inch", "stock": [4, 3, 0.75], "features": [*under, sunk]}
            self.assertEqual(self.wrong(spec_of(part), part), [], under)
        res = self.make({"type": "hole", "at": [[1, 1]], "dia": 0.257, "depth": "through", "csink": {"dia": 0.5, "angle": 82}}, {"type": "hole", "at": [[3, 1]], "dia": 0.25, "depth": "through", "csink": {"dia": 0.5, "angle": 82}})
        self.assertEqual(res["tools_used"][-1], 28)
        flat = [{**t, "comment": "[CHAMFER 82 T0.12] 3/4 csk"} if t["tool"] == 28 else t for t in self.tools]
        res = engine.compile_spec_to_dp({"name": "T", "stock": {"x": 4, "y": 3, "z": 0.5}, "features": [{**sunk, "depth": "through"}]}, flat)
        self.assertIn("Z-0.2186", res["dp_text"])                          # (0.5 - 0.12) / 2 / tan 41

    def test_a_drills_point_stays_in_the_part_and_long_reaches_are_said(self):
        res = self.make({"type": "hole", "at": [[1, 1]], "dia": 0.257, "depth": 0.45})
        self.assertNotIn(23, res["tools_used"])
        self.assertIn("would come out of the bottom", " ".join(res["warnings"]))
        res = self.make({"type": "hole", "at": [[1, 1]], "dia": 0.3, "depth": "through"}, stock=(4, 3, 1.5), material="steel")
        self.assertIn("over 4 times its diameter", " ".join(res["warnings"]))
        res = self.make({"type": "ring", "center": [2, 1.5], "outer": 2.5, "inner": 2, "depth": "through"})
        self.assertIn("loose disc", " ".join(res["warnings"]))

    def test_turned_pockets(self):
        for size, angle, r in (([1.1, 1.1], 45, None), ([1.05, 1.05], 30, None), ([1.15, 1.15], 45, 0.125), ([3, 1.2], 90, 0.25), ([3, 1.2], 270, 0.25), ([1.2, 3], 180, 0.25)):
            f = {"type": "pocket", "center": [2, 1.5], "size": size, "angle": angle, "depth": 0.2, **({"r": r} if r else {})}
            want = f if angle % 90 else {"type": "slot", "from": [2, -1], "to": [2, 4], "width": 1.2, "depth": 0.2}
            stock = {"units": "inch", "stock": [4, 3, 0.5]}
            self.assertEqual(self.wrong(spec_of({**stock, "features": [f]}), {**stock, "features": [want]}), [], (size, angle))

    def test_a_counterbore_is_not_cut_with_a_pointed_drill(self):
        res = self.make({"type": "hole", "at": [[1, 1]], "dia": 0.125, "depth": "through", "cbore": {"dia": 0.257, "depth": 0.1}})
        self.assertNotIn(23, res["tools_used"])                            # T23 is a .257 drill
        self.assertIn(23, self.make({"type": "hole", "at": [[1, 1]], "dia": 0.257, "depth": 0.25})["tools_used"])

    def test_the_words_of_earlier_descriptions_still_mean_the_same(self):
        res = self.make({"type": "corner_holes", "inset": 0.5, "hole_diameter": 0.25, "depth": -0.5}, {"type": "bore", "cx": 2.0, "cy": 1.5, "diameter": 1.0, "depth": -0.25},
                        {"type": "frame_pocket", "cx": 1.0, "cy": 1.5, "width": 0.8, "height": 1.0, "corner_radius": 0.25, "depth": -0.1})
        part = {"units": "inch", "stock": [4, 3, 0.5], "features": [{"type": "hole", "at": [[0.5, 0.5], [3.5, 0.5], [3.5, 2.5], [0.5, 2.5]], "dia": 0.25}, {"type": "hole", "at": [[2, 1.5]], "dia": 1.0, "depth": 0.25},
                                                                  {"type": "pocket", "center": [1, 1.5], "size": [0.8, 1.0], "r": 0.25, "depth": 0.1}]}
        same = engine.compile_spec_to_dp(spec_of(part), self.tools)
        self.assertEqual(res["dp_text"].splitlines()[2:], same["dp_text"].splitlines()[2:])
        middle = self.make({"type": "hole", "x": 0.5, "y": -0.5, "diameter": 0.25, "depth": -0.5}, origin="center")       # x, y counted from program zero
        self.assertIn("X0.5Y-0.5", middle["dp_text"])
        corner = self.make({"type": "hole", "at": [2.5, 1.0], "dia": 0.25, "depth": "through"}, origin="center")          # at: from the corner
        self.assertIn("X0.5Y-0.5", corner["dp_text"])

    def test_a_pocket_up_to_the_edge_is_open_there(self):
        groove = {"type": "pocket", "center": [2, 1.5], "size": [1.2, 3], "depth": 0.2}
        notch = {"type": "pocket", "center": [0.4, 1.5], "size": [0.8, 1], "r": 0.25, "depth": 0.3}
        want = [{"type": "slot", "from": [2, -1], "to": [2, 4], "width": 1.2, "depth": 0.2}, {"type": "pocket", "center": [0.1, 1.5], "size": [1.4, 1], "r": 0.25, "depth": 0.3}]
        for origin in ("corner", "center"):
            spec = spec_of({"units": "inch", "stock": [4, 3, 0.5], "features": [groove, notch]}, origin)
            self.assertEqual(self.wrong(spec, {"units": "inch", "stock": [4, 3, 0.5], "features": want}, origin), [])

    def test_an_angled_pocket_and_a_countersink(self):
        part = {"units": "inch", "stock": [4, 3, 0.5], "features": [{"type": "pocket", "center": [2, 1.5], "size": [1.5, 0.75], "angle": 30, "r": 0.25, "depth": 0.2},
                                                                  {"type": "hole", "at": [[0.5, 0.5]], "dia": 0.25, "csink": {"dia": 0.4, "angle": 82}}]}
        self.assertEqual(self.measured([json.dumps({"program": self.cut(part)[1], "part": part}, default=dataclasses.asdict)])[0]["faults"], [])

    def test_the_built_in_reader_makes_what_it_understands_and_nothing_else(self):
        """Without an AI a request is made right or not at all. It used to make a plate with some pocket of anything."""
        from voice_assistant import parse_local_voice_command as read
        hole = {"type": "hole", "at": [[2, 1.5]], "dia": 1.5}
        for text, *feats in (
            ("A 4 by 3 aluminum plate 0.5 thick with a 1.5 inch center bore and 4 quarter inch holes on a 2.4 inch circle", hole, {"type": "hole", "at": [[3.2, 1.5], [2, 2.7], [0.8, 1.5], [2, 0.3]], "dia": 0.25}),
            ("a 4 x 3 x 1/2 plate with a 1-1/2 inch hole", hole),
            ("4 by 3 steel plate 0.5 thick with a 2 by 1 pocket 0.25 deep", {"type": "pocket", "center": [2, 1.5], "size": [2, 1], "depth": 0.25}),
        ):
            (name, args), = read(text, self.tools)
            self.assertEqual(name, "generate_cad_and_cam_part", text)
            self.assertEqual(self.wrong(args["part_spec"], {"units": "inch", "stock": [4, 3, 0.5], "features": feats}), [], text)
        blind = {"type": "hole", "at": [[3, 1.5], [2, 2.5], [1, 1.5], [2, 0.5]], "dia": 0.25, "depth": 0.25}
        (_name, args), = read("a 4 by 3 plate 0.5 thick with four 0.25 inch holes 0.25 deep on a 2 inch circle", self.tools)
        self.assertEqual(self.wrong(args["part_spec"], {"units": "inch", "stock": [4, 3, 0.5], "features": [blind]}), [])
        self.assertEqual(read("a 4 by 3 titanium plate 0.5 thick with a 1 inch bore", self.tools)[0][1]["part_spec"]["material"], "titanium")
        self.assertEqual(read("a 100 by 80 plate 12 mm thick with a 25 mm hole", self.tools)[0][1]["part_spec"]["units"], "mm")
        plate = "a 4 by 3 plate 0.5 thick with a 1 inch bore"
        for text, words in (("a 4 by 3 plate with a 1 inch bore", "how thick"), ("a 4 by 3 plate 0.5 thick with a 1 inch bore and 4 holes on a 2 inch circle", "how big the holes"), ("a 4 by 3 plate 0.5 thick with a pocket", "how deep"),
                            (plate + " 0.3 off center", "0.3"), ("a 4 by 3 plate 0.5 thick", "only simple parts"), (plate + " and a slot", "slot"), (plate + " 1 inch from the left edge", "left"), (plate + " on the left", "left"), (plate + " not centered", "not"),
                            ("a 4 by 3 plate 0.5 thick with a hole of 0.5 radius", "radius"), (plate + " and four mounting holes", "holes"), ("a 4 by 3 plate 0.5 thick with two 1 by 1 pockets 0.25 deep", "pockets"), (plate + " tapped", "tapped"), (plate + " with a keyway", "keyway"),
                            ("a 4 by 4 round plate 0.5 thick with a 1 inch hole", "round"), ("a 4 by 3 inch plate 0.5 thick with a 12 mm hole", "inches and mm"), (plate + ", rounded edges", "rounded")):
            (name, args), = read(text, self.tools)
            self.assertEqual(name, "answer_operator_question", text)
            self.assertIn(words, args["answer"], text)
        # single commands: what is said is used, in its place, or nothing is put in
        for text, event, words in (("bore 1 inch 0.25 deep", None, ""), ("bolt circle 4 holes diameter 3 depth -0.5", "5", {"R": 1.5, "Z": -0.5, "H": 4}), ("drill 4 holes on a 2 inch bolt circle 0.5 deep", "5", {"R": 1, "Z": -0.5}),
                                   ("frame mill 3 by 2 depth 0.5", "3", {"X": 3, "Y": 2, "Z": -0.5, "D": 1}), ("circle mill x 1 y 2 radius 0.5 depth 0.25", "4", {"R": 0.5, "Z": -0.25})):
            name, args = read(text, self.tools)[-1]
            if name == "answer_operator_question":
                self.assertIsNone(event, (text, args))
                continue
            for k, v in (words or {}).items():
                self.assertAlmostEqual(float(args["fields"][k]), v, msg=text)
            self.assertTrue(event is None or args["event_id"] == event, text)
        for text in ("delete 4 holes from the plate", "remove 1 inch from the plate"):
            self.assertNotEqual(read(text, self.tools)[0][0], "delete_conversational_block", text)
        for text in ("delete block 4", "delete N4", "remove line 12.5", "delete 4"):
            self.assertEqual(read(text, self.tools)[0][0], "delete_conversational_block", text)
        everything = json.loads((folders.REPO / "examples/ask-the-assistant/examples.json").read_text(encoding="utf-8"))["examples"]
        for e in everything:
            for text in e["say"] if e["kind"] == "words" else []:
                calls = read(text, self.tools)
                with self.subTest(e["id"]):
                    for name, args in calls:
                        if name == "generate_cad_and_cam_part":
                            self.assertEqual(self.wrong(args["part_spec"], e["part"]), [])
                        self.assertNotEqual(name, "insert_conversational_block")
        self.assertEqual(read("add a 2 by 1.5 frame mill 0.1 deep", self.tools)[0][0], "insert_conversational_block")

    def wrong(self, spec: dict, part: dict, origin: str = "corner") -> list:
        res = engine.compile_spec_to_dp(spec, self.tools)
        self.assertTrue(res["ok"], res["errors"])
        _res, prog = self.cut(part, origin, res)
        return self.measured([json.dumps({"program": prog, "part": part}, default=dataclasses.asdict)])[0]["faults"]

    def test_random_parts_are_cut_as_described(self):
        self.random_parts(range(48))

    def random_parts(self, seeds) -> None:
        jobs = []
        for seed in seeds:
            part, more = random_part(seed)
            res = engine.compile_spec_to_dp({**spec_of(part, more["origin"]), "material": more["material"]}, self.tools)
            self.assertTrue(res["ok"], (seed, res["errors"]))
            jobs.append((seed, part, json.dumps({"program": self.cut(part, more["origin"], res)[1], "part": part}, default=dataclasses.asdict)))
        for (seed, part, _job), m in zip(jobs, self.measured([j[2] for j in jobs])):
            with self.subTest(seed=seed):
                self.assertTrue(m["ok"], (m["faults"], json.dumps(part)))


class MetricPrograms(unittest.TestCase):
    def write(self, *lines: str, **args) -> dict:
        import voice_assistant as va
        proxy = mock.Mock()
        proxy.upload_cam.return_value = {"ok": True, "job": {"job_id": "X"}}
        proxy.open_dp_in_crt.return_value = {"ok": True}
        proxy.save_to_catalog.return_value = None
        text = "\n".join(["(P)", *(f"N{i}{ln}$" for i, ln in enumerate(lines, 1)), "END"])
        res = va.execute_tool_call("write_dp_program", {"prog_name": "P", "dp_text": text, **args}, proxy)
        return {**res, "units": proxy.upload_cam.call_args.kwargs["units"] if proxy.upload_cam.called else None}

    def test_an_mm_program_switches_to_metric_before_it_moves(self):
        body = ("(9)M3S2500E1T3", "(0)X10.Y10.Z2.G0", "(1)Z-2.F100.", "(0)Z2.G0", "(9)M30")
        for units in ("mm", "metric", "millimeters"):
            res = self.write("(T)PLATE", *body, units=units)
            self.assertFalse(res["ok"], units)
            self.assertIn("(S)P1", res["message"])
        self.assertFalse(self.write(*body[:-1], "(S)P1", body[-1], units="mm")["ok"])                      # too late
        self.assertFalse(self.write("(T)METRIC NEEDS (S)P1", *body, units="mm")["ok"])                     # only talked about
        self.assertFalse(self.write("(S)P1", *body, units="inch")["ok"])                                    # which is it?
        for first in ("(S)P1", "(S)P1A0.B0.", "(S)A0.B0.P1"):
            res = self.write("(T)PLATE", first, *body, units="mm")
            self.assertEqual((res["ok"], res["units"]), (True, "mm"), (first, res["message"]))
        self.assertEqual(self.write("(S)P1", *body)["units"], "mm")
        self.assertEqual(self.write("(T)PLATE", *body)["units"], "inch")


class Catalog(unittest.TestCase):
    def test_another_part_with_the_same_first_letters_gets_its_own_program(self):
        with tempfile.TemporaryDirectory() as tmp:
            app = server.WebConsole(server.make_backend(demo=True))
            self.addCleanup(app.stop)
            app.backend._explicit_program_dir = Path(tmp)
            svc = app._ensure_ai()
            import voice_assistant as va
            hole = {"type": "hole", "at": [[1, 1]], "dia": 0.25, "depth": "through"}

            def make(name: str) -> str:
                res = va.execute_tool_call("generate_cad_and_cam_part", {"part_spec": {"name": name, "stock": {"x": 4, "y": 3, "z": 0.5}, "features": [hole]}}, svc.ptt_client.proxy)
                self.assertTrue(res["ok"], res["message"])
                return Path(res["catalog_path"]).stem
            self.assertEqual([make("MOUNTING PLATE"), make("MOUNTING BRACKET"), make("MOUNTING PLATE"), make("MOUNTING BRACKET")], ["MOUNTING", "MOUNTIN2", "MOUNTING", "MOUNTIN2"])


if __name__ == "__main__":
    unittest.main()
