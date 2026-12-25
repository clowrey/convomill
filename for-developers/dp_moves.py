"""dp_moves.py - a conversational program from standard input, through the translator and LinuxCNC's own interpreter, as plain straight moves in inches with
their feeds, speeds, tools and the program's own remarks: what check_load.mjs reads with DP=1. Run it with linuxcnc/get-linuxcnc/lcnc-env.sh."""
import sys
from pathlib import Path


sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "server"))
import folders  # noqa: E402

folders.import_all(tests=True)
import test_make_examples as made  # noqa: E402

tool = feed = rpm = None
said = None
for s in made.canon({"kind": "dp", "program": sys.stdin.read()}):
    if s["said"] is not said:
        said = s["said"]
        print("\n".join(f"({t})" for t in said if t.strip() and "(" not in t and ")" not in t))
        if any(t.startswith("HOLDING ") for t in said):          # (a holding is read by itself: its tool and speed are said again)
            tool = rpm = None
    if s["tool"] != tool:
        tool = s["tool"]
        print(f"T{tool}")
    if s["rpm"] != rpm:
        rpm = s["rpm"]
        print(f"S{rpm:g}")
    x, y, z = s["end"]
    print(f"{'G1' if s['type'] == 'feed' else 'G0'} X{x:.5f} Y{y:.5f} Z{z:.5f} F{s['feed']:.4f}")
