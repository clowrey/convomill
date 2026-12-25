#!/usr/bin/env python3
"""What is cut under a ledge is held against the part (planner/check/undercut_check.js), here with the moves that LinuxCNC's own interpreter makes: of
examples/programs/tslot_plate.ngc and of random plates with T-slots, put together as on the page (tests/helpers/tee_plates.mjs) and built in real
build123d. As they are they are right; 0.01 in too deep, too high or to a side, held back, or all in rapid moves they are not. Skipped without
build123d, node or LinuxCNC's interpreter. TEE_PLATES=40 takes that many (default 4), TEE_FIRST the first of them."""
from __future__ import annotations

import json
import os
import re
import subprocess
import tempfile
import unittest
from pathlib import Path

import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import canon_moves
import test_make_examples as tm

PROGRAMS = folders.ALL_PROGRAMS
COUNT, FIRST = int(os.environ.get("TEE_PLATES", "4")), int(os.environ.get("TEE_FIRST", "1"))
BUILD = """
import json, sys
sys.path.insert(0, sys.argv[1])
import mill
out = {}
for name, text in json.load(sys.stdin).items():
    mill.reset()
    ns = {"__name__": "part"}
    exec(text, ns)
    out[name] = {**mill.collect(ns), "edges": []}
json.dump(out, sys.stdout)
"""
CHECK = r"""
import fs from 'node:fs';
const [S, file] = process.argv.slice(2), { checkUndercuts, judgeUndercut } = await import(`${S}/planner/check/undercut_check.js`), { placePart } = await import(`${S}/planner/part_geom.js`), { undercutsOf } = await import(`${S}/planner/grooves/part_undercut.js`), { toolUse } = await import(`${S}/planner/part_cam.js`), { parseToolCommentProfile } = await import(`${S}/page/tools/tools.js`), out = {};
for (const [name, { part, tools: table, segments, block }] of Object.entries(JSON.parse(fs.readFileSync(file)))) {
  const tools = table.map((t) => ({ ...t, profile: parseToolCommentProfile(t.comment, t.diameter) }));
  const setup = part.setups[0], b = block || placePart(part, setup, 'inch').bounds, [q] = undercutsOf(part, setup), under = new Set(tools.filter((t) => toolUse(t) === 'undercut').map((t) => t.tool)), u = [-q.F.dy, q.F.dx];
  const each = (f) => segments.map((s) => (under.has(s.tool) ? { ...s, ...f(s) } : s)), move = (d) => each((s) => ({ start: s.start.map((v, i) => v + d[i]), end: s.end.map((v, i) => v + d[i]) }));
  const hold = (p) => { const [s, t] = q.F.st(p[0], p[1]), at = q.F.s1 - 0.6; return s > at ? [...q.F.xy(at, t), p[2]] : p; };
  const say = (list) => { const r = checkUndercuts({ res: part, setup, segments: list, tools, block: { min: b.min, max: b.max } }), v = judgeUndercut({ ok: true, text: 'right' }, r, (n) => `${n.toFixed(3)} in`); return { ok: v.ok, text: v.text, deep: r.deep[0] ? r.deep[0].depth : 0 }; };
  out[name] = { slots: undercutsOf(part, setup).length, cutters: segments.filter((s) => under.has(s.tool)).length, right: say(segments), deep: say(move([0, 0, -0.01])), high: say(move([0, 0, 0.01])), left: say(move([u[0] * 0.01, u[1] * 0.01, 0])), aside: say(move([-u[0] * 0.01, -u[1] * 0.01, 0])), short: say(each((s) => ({ start: hold(s.start), end: hold(s.end) }))), rapid: say(each(() => ({ type: 'rapid' }))), none: say(segments.filter((s) => !under.has(s.tool))) };
}
fs.writeFileSync(1, JSON.stringify(out));
"""


@unittest.skipUnless(Path(tm.NODE).exists() and canon_moves.available() and tm.build_python(), "no build123d, node or LinuxCNC interpreter here")
class UndercutCheckTests(unittest.TestCase):
    def test_moves_of_linuxcnc(self):
        node = lambda *a, **k: subprocess.run([tm.NODE, *map(str, a)], capture_output=True, text=True, check=True, **k).stdout  # noqa: E731
        tools = [{"tool": int(m[1]), "diameter": float(m[2]), "comment": m[3]} for m in re.finditer(r"^T(\d+) .*?D([\d.]+).*?;(.*)$", tm.SIM_TOOLS.read_text(encoding="utf-8"), re.M)]
        made: dict = {}
        plate = json.loads((folders.REPO / "examples/programs/tslot_plate.cad.json").read_text(encoding="utf-8"))
        scripts = {"tslot_plate": plate["part_script"], **json.loads(node(folders.REPO / "tests/helpers/tee_plates.mjs", COUNT, FIRST))}
        parts = json.loads(subprocess.run([tm.build_python(), "-c", BUILD, str(folders.REPO / "planner/python")], input=json.dumps(scripts), capture_output=True, text=True, check=True, env=tm.clean_env()).stdout)
        names = [n for n in parts if n != "tslot_plate"]
        programs = json.loads(node(folders.REPO / "for-developers/make_program.mjs", input=json.dumps([{"part": parts[n], "options": {"tools": tools, "few": False, "fast": False}} for n in names])))
        for n, m in zip(names, programs):
            self.assertTrue(m["ok"], (n, m["errors"]))
            made[n] = {"part": parts[n], "tools": tools, "segments": tm.canon(m)}
        box = plate["stock_bbox"]
        made["tslot_plate"] = {"part": parts["tslot_plate"], "tools": tools, "block": {"min": [box[a][0] for a in "xyz"], "max": [box[a][1] for a in "xyz"]},
                               "segments": tm.canon({"kind": "ngc", "program": (folders.REPO / "examples/programs/tslot_plate.ngc").read_text(encoding="utf-8")})}
        with tempfile.TemporaryDirectory() as d:
            (Path(d) / "check.mjs").write_text(CHECK, encoding="utf-8")
            (Path(d) / "jobs.json").write_text(json.dumps(made), encoding="utf-8")
            found = json.loads(node(Path(d) / "check.mjs", folders.TOP, Path(d) / "jobs.json"))
        self.assertEqual(set(found), set(made))
        for n, r in found.items():
            with self.subTest(n):
                self.assertTrue(r["slots"] and r["cutters"])
                self.assertEqual(r["right"], {"ok": True, "text": "right", "deep": 0})
                self.assertAlmostEqual(r["deep"]["deep"], 0.01, delta=5e-4)
                self.assertRegex(r["deep"]["text"], r"^Cuts 0\.010 in too deep under the ledge of the T-slot")
                for broken in ("high", "left", "aside", "short", "rapid", "none"):
                    self.assertIs(r[broken]["ok"], False, (broken, r[broken]))
                self.assertRegex(r["rapid"]["text"], "goes through metal in a rapid move")
                self.assertRegex(r["none"]["text"], "not made")


if __name__ == "__main__":
    unittest.main()
