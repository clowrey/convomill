#!/usr/bin/env python3
"""through_check.py - programs from start to end on LinuxCNC's own motion, by the page's own buttons: opened, got ready (zero, lengths), held to cut, every tool put in and every turn made.
What the page said at each stop, the way the machine went and how long it took are kept, and held against what the page has planned (way_against.mjs).

  AIR_CHECK_HASTE=20 AIR_CHECK_HAL=$PWD/tests/linuxcnc/through_check.hal AIR_CHECK_PY=$PWD/tests/linuxcnc/through_check.py bash tests/linuxcnc/run-air-check.sh NAME ...

NAME: of a program in examples/programs, or a file. AIR_CHECK_HASTE: how many times as fast the clock of LinuxCNC goes; its feeds and accelerations stay what they are.
THROUGH_OUT: a folder for NAME.json, one for each. THROUGH_MEASURE=1: no tool has a length yet. THROUGH_PLANNED: a folder with the same programs with the feeds as they were planned (AS_PLANNED=FOLDER examples/make_parts.py NAME ...): then it is known where the machine is too fast behind a bend. THROUGH_Z: where the first zero is on the machine, in Z (-0.5). THROUGH_KEEP=1: the way too (NAME.way: x y z length line speed running tool-change paused seconds, about every 5 ms)."""
import json
import os
import pwd
import re
import shutil
import subprocess
import sys
import time
import traceback
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import air_check as A
from air_check import HERE, K, ok

NODE = next((n for n in (os.environ.get("NODE", ""), shutil.which("node") or "", str(Path(pwd.getpwuid(os.getuid()).pw_dir) / "opt/node/bin/node")) if n and Path(n).is_file()), "")
OUT = Path(os.environ.get("THROUGH_OUT") or "/tmp/through")
TRAVEL = ((-15.0, 15.0), (-8.0, 12.0), (-6.0, 12.0))
SYSTEMS = ["G54", "G55", "G56", "G57", "G58", "G59"]


def length(tool):
    """each tool has another one, as in a real drawer"""
    return round(0.4 + 0.013 * (tool * 7 % 50), 4)


def limits(p):
    s = p["result"]["segments"]
    return [(min(min(q["start"][a], q["end"][a]) for q in s), max(max(q["start"][a], q["end"][a]) for q in s)) for a in range(3)]


def sample(b, to):
    b.sampler.terminate()
    b.sampler.wait()
    b.sampler = subprocess.Popen(["halsampler"], stdout=to.open("w"))


def ready(b, file):
    """the program is open, its zero is set, each of its tools has a length: what the service has of it, and how far it goes"""
    name = file.stem
    folder = (Path(b.ini).parent / "../../examples/programs").resolve()
    for f in file.parent.glob(f"{name}.*"):
        shutil.copy(f, folder)
    b.cmd("reset")
    b.on()
    r = b.ask("/api/catalog", {"action": "load", "name": file.name})
    ok(f"{name}: it opens", r["ok"], "" if r["ok"] else r["message"])
    b.until(lambda: b.state()["program_file"].lower().startswith(name.lower()), 30)
    p = b.ask("/api/program")
    box = limits(p)
    tools = sorted({q["tool"] for q in p["result"]["segments"] if q["tool"] > 0})
    # the block is in the middle of the table, and high enough for the longest tool
    zero = [round((t[0] + t[1]) / 2 - (lo + hi) / 2, 3) for t, (lo, hi) in zip(TRAVEL[:2], box)] + [float(os.environ.get("THROUGH_Z") or -0.5)]
    b.mdi("G20 G90", "G54", "G92.1", "G49", *(f"G10 L1 P{t} Z{length(t)}" for t in tools), "G10 L2 P1 X{} Y{} Z{}".format(*zero), "G53 G0 Z3", f"G53 G0 X{zero[0] - 1} Y{zero[1] - 1}")
    if not os.environ.get("THROUGH_MEASURE"):         # (else the page asks for each tool's length when it comes)
        time.sleep(1)
        b.setup(action="tool_holders", on=True)
        for n in tools:
            r = b.setup(action="tool_trust", tool=n)
            if not r["ok"]:
                ok(f"{name}: T{n} has its length from the table", False, r["message"])
    return p, box, tools


def as_planned(name):
    """the G-code of the same program with its feeds as they were planned, when there is one"""
    folder = Path(os.environ.get("THROUGH_PLANNED") or "/nowhere")
    ngc, dp, args = (folder / f"{name}.{k}" for k in ("ngc", "dp", "args"))
    if ngc.is_file() or not dp.is_file():
        return [str(ngc)] if ngc.is_file() else []
    out = f"/tmp/{name}.planned.ngc"
    subprocess.run([sys.executable, str(folders.REPO / "translator/dp2ngc.py"), str(dp), "--no-progress", "-o", out, *(args.read_text().split() if args.is_file() else [])], capture_output=True, check=False)
    return [out] if Path(out).is_file() else []


def against(told, p, dp, way, name):
    """held against the plan by way_against.mjs, which adds to the file told"""
    program = Path(f"/tmp/{name}.program.json")
    program.write_text(json.dumps({"gcode": p["gcode"], "segments": p["result"]["segments"], "dp": dp}))
    r = subprocess.run([NODE, "--max-old-space-size=6000", str(HERE / "way_against.mjs"), str(told), str(program), str(way), *as_planned(name)], capture_output=True, text=True, timeout=600)
    print(r.stdout[-3000:].rstrip(), flush=True)
    if r.returncode:
        ok(f"{name}: the way is the planned one", False, r.stderr[-1500:])
    return program


def zeros_of(b, p):
    return {g: [b.param(5221 + 20 * i + a) / K for a in range(3)] if g in p["gcode"] or g == "G54" else None for i, g in enumerate(SYSTEMS)}


def one(b, file):
    name = file.stem
    p, box, _tools = ready(b, file)
    way = Path(f"/tmp/{name}.way")
    sample(b, way)
    OUT.mkdir(parents=True, exist_ok=True)
    told = OUT / f"{name}.json"
    told.unlink(missing_ok=True)
    began = time.time()
    try:
        r = subprocess.run([NODE, "--max-old-space-size=3000", str(HERE / "through_page.mjs"), str(folders.REPO), str(b.port), str(told)], capture_output=True, text=True, timeout=float(os.environ.get("THROUGH_TIME") or 1500), env={**os.environ, "PAGE_COOKIE": b.cookie})
        said, good = r.stdout[-3000:] + r.stderr[-1500:], r.returncode == 0
    except subprocess.TimeoutExpired as e:
        said, good = f"it took too long: {(e.stdout or b'')[-2500:]}", False
    b.until(b.still, 10)
    time.sleep(0.5)
    b.sampler.terminate()
    b.sampler.wait()
    n = b.poll().g5x_index
    zeros = zeros_of(b, p)
    ok(f"{name}: from the first press to the end ({time.time() - began:.0f} s)", good, said if not good else "")
    d = json.loads(told.read_text()) if told.exists() else {"stops": []}
    d.update({"name": name, "ok": good, "zeros": zeros, "last_system": n, "box": box, "haste": float(os.environ.get("AIR_CHECK_HASTE") or 1), "accel": float(b.poll().max_acceleration) / K, "unit": K})          # (unit: the way is in the machine's own, inches or mm)
    told.write_text(json.dumps(d))
    program = against(told, p, file.suffix == ".dp", way, name)
    d = json.loads(told.read_text())
    if good and "real" in d:
        ok(f"{name}: all of it was cut", d["reached"] >= d["moves_of"] - 3, (d["reached"] + 1, d["moves_of"], d.get("end")))
        ok(f"{name}: on its way", d["off"]["off"] < 0.0025 or d["too_far"]["count"] < 8, d["off"])
        if d["too_fast"]["planned"]:
            ok(f"{name}: slow in time where a slower stretch begins", not d["too_fast"]["count"], d["too_fast"]["furthest"])
        ok(f"{name}: the page's clock is right to a twentieth", abs(d["planned"] / d["real"] - 1) < 0.05, (d["planned"], d["real"]))
    if os.environ.get("THROUGH_KEEP"):
        shutil.copy(way, OUT / way.name)
        shutil.copy(program, OUT / program.name)
    way.unlink()
    program.unlink()


def main():
    b, ini = None, sys.argv[sys.argv.index("-ini") + 1]
    try:
        b = A.Bench(ini)
        b.on()
        for w in os.environ.get("AIR_CHECK_TESTS", "").split():
            file = Path(w) if Path(w).is_file() else next(f for f in (folders.REPO / "examples/programs").glob(f"{w}.*") if f.suffix in (".ngc", ".dp"))
            print(f"    > {file.stem}", flush=True)
            try:
                one(b, file)
            except Exception:
                traceback.print_exc()
                ok(f"{file.stem}: an exception", False, traceback.format_exc()[-1500:])
    except Exception:
        print("    > " + traceback.format_exc().strip().replace("\n", "\n    > "), flush=True)
        A.FAILS.append("an exception")
    if A.FAILS and A.LOG.exists():
        print("    > service: " + A.LOG.read_text()[-2000:].replace("\n", "\n    > "), flush=True)
    print(f"air check: {'all ok' if not A.FAILS else f'{len(A.FAILS)} FAILED: ' + ', '.join(A.FAILS)}", flush=True)
    Path(os.environ["AIR_CHECK_RESULT"]).write_text("FAIL" if A.FAILS else "PASS")
    if b:
        b.srv.terminate()
        b.sampler.terminate()


if __name__ == "__main__":
    main()
