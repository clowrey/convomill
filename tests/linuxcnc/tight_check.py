#!/usr/bin/env python3
"""tight_check.py - a tight size on LinuxCNC's own motion, with a cutter that is not as wide as the tool table says: the program runs up to its stop to
measure, the touch probe measures the bore as that cutter has left it, the last cuts are made with that, and the bore is measured again.
Then once more without the measuring, to see what it is good for. run-probe-check.sh tight starts it in the place of a screen.

What the cutter cuts is worked out from where LinuxCNC really went (its actual position, polled while it runs) and the cutter's true width;
the pretend block's hole is made that wide, and the probe finds it out by itself."""
import json
import math
import subprocess
import time

import linuxcnc

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
from probe_check import HOLE, K, ROUND, SPOT, TOP, WEB, X0, Y0, find_node, hal, inspect, main, not_ready, ok, part_at, rows_of

PART = folders.REPO / "tests/test-data/parts/part_tight_bore.json"          # 3 x 2 x 0.5 in, a bore of 0.750 H7 where the pretend block has its hole
MAKE = """import fs from 'node:fs';
const [web, part, o] = process.argv.slice(1), { makeProgram } = await import(`${web}/planner/part_make.js`);
const m = makeProgram(JSON.parse(fs.readFileSync(part)), { tools: [{ tool: 7, diameter: 0.5, comment: '1/2 end mill, carbide' }], name: 'TIGHT', ...JSON.parse(o) });
console.log(JSON.stringify({ ok: m.ok, errors: m.errors, program: m.program, sizes: m.sizes, stop: !!m.stop }));"""


def make(**o):
    r = subprocess.run([find_node(), "--input-type=module", "-e", MAKE, "--", str(folders.REPO), str(folders.REPO / "tests/test-data/parts/part_tight_bore.json"), json.dumps(o)], capture_output=True, text=True, timeout=60)
    if r.returncode:
        raise RuntimeError(r.stderr[-1500:])
    return json.loads(r.stdout)


def run(b, text, name, seconds=240):
    """runs it through the service, and gives how far from the bore's middle the cutter's middle got all the way round, inches"""
    b.mdi("M61 Q7")
    b.zero_is(X0, Y0, TOP)
    b.at(X0, Y0, TOP + 2)
    hal(dead=True)                                   # (a cutter is no probe)
    b.load(text, name)                               # (a name of its own each time: what is in the catalog already stays)
    r = b.cmd("cycle_start", {"prog_version": b.state()["prog_version"], "tools": True})
    if not r["ok"]:
        raise RuntimeError(r["message"])
    b.until(lambda: not b.still(), 10)
    far, end, asked, was = [], time.time() + seconds, 0, None
    while time.time() < end:
        s = b.poll()
        x, y, z = (v / K for v in s.actual_position[:3])
        if z < TOP - 0.45 and (x, y) != was:
            far.append((math.hypot(x - X0 - HOLE[0], y - Y0 - HOLE[1]), math.atan2(y - Y0 - HOLE[1], x - X0 - HOLE[0])))
        was = (x, y)
        if time.time() > asked + 1:
            asked = time.time()
            if b.state()["tool_change"]:
                b.cmd("cycle_start", {"resume": True})
        if b.still():
            break
        time.sleep(0.002)
    most = max(q[0] for q in far)
    round_ = [q for q in far if q[0] > most - 0.0005]
    parts = {int((a + math.pi) / (math.pi / 6)) for _, a in round_}
    return most, min(q[0] for q in round_), len(parts)


def bore(b):
    """0.0014 in narrower than the table says: measured at the stop, the bore comes out right; not measured, it doesn't"""
    true = 0.4986
    first = make(measure=True)
    ok("the program with its stop", first["ok"] and first["stop"] and "MEASURE NOW" in first["program"], first["errors"])
    s = first["sizes"][0]["sizes"][0]
    out, inner, parts = run(b, first["program"], "TIGHT1.ngc")
    ok("the first cut went all the way round", parts >= 12, f"{len(range(parts))} twelfths, its middle {inner:.5f} to {out:.5f} in from the bore's")
    made = 2 * out + true
    part_at(b)
    b.probe(do="in")
    time.sleep(0.2)
    b.ready()
    hal(hole_d=made)
    r = inspect(b, "start", **SPOT, items=ROUND[:1])
    got = rows_of(b)["hole"]["got"]
    ok("the probe measures it at the stop", r["ok"] and abs(got - made) < 3e-4, f"{got:.5f}, really {made:.5f}; it should be {s['first']:.5f}")
    for name, file, sized in (("measured", "TIGHT2.ngc", {first["sizes"][0]["id"]: [got]}), ("not measured", "TIGHT3.ngc", {})):
        last = make(measure=True, sized=sized)
        ok(f"{name}: the last cuts", last["ok"] and "TO SIZE" in last["program"], last["errors"])
        out, inner, parts = run(b, last["program"], file)
        end = 2 * out + true
        good = s["size"] + s["lo"] <= end <= s["size"] + s["hi"]
        ok(f"{name}: the bore is {'good' if name == 'measured' else 'too narrow'}", good == (name == "measured") and parts >= 12, f"{end:.5f} in, wanted {s['size'] + s['lo']:.4f} to {s['size'] + s['hi']:.4f}, round within {out - inner:.5f}")
        part_at(b)
        b.probe(do="in")
        time.sleep(0.2)
        b.ready()
        hal(hole_d=end)
        r = inspect(b, "start", **SPOT, items=ROUND[:1])
        ok(f"{name}: the probe says so too", r["ok"] and (s["size"] + s["lo"] <= rows_of(b)["hole"]["got"] <= s["size"] + s["hi"]) == good, f"{rows_of(b)['hole']['got']:.5f}")


if __name__ == "__main__":
    main([not_ready, bore], name="tight check")
