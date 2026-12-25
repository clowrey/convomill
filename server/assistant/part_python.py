"""model_part: a part the assistant writes as build123d Python, for shapes a feature list can't say.

The Python is never run here. It is held for the page, which builds it in its sandbox (part_engine.js), makes the
program with the same planner a STEP file goes through (part_make.js) and sends back what went wrong, if anything."""
from __future__ import annotations

import itertools
import math
import re
import time

HELD_S = 900
_ids = itertools.count(1)

DECLARATION = {
    "name": "model_part",
    "description": (
        "Make a part from build123d Python: for what generate_cad_and_cam_part can't say, such as rounded or chamfered "
        "edges, floor fillets, domes, slopes, tapers, curved outlines, tapped holes, pads side by side, or a change to a part "
        "whose Python is shown. The Python runs in the operator's page, which then makes the whole program from the shape and "
        "checks it. Tools, passes and offsets are worked out from the shape: model the finished part only."
    ),
    "parameters": {
        "type": "OBJECT",
        "properties": {
            "name": {"type": "STRING", "description": "Short program name, letters and digits, 8 at most"},
            "units": {"type": "STRING", "description": "inch or mm: the unit of every number in python and stock"},
            "material": {"type": "STRING", "description": "As named, or its grade"},
            "stock": {"type": "OBJECT", "description": "The raw block as it is clamped", "properties": {a: {"type": "NUMBER"} for a in "xyz"}, "required": ["x", "y", "z"]},
            "python": {"type": "STRING", "description": (
                "build123d statements that leave the finished part, one solid, in a variable called part. No imports, units(), setup(), "
                "files or prints: 'from build123d import *' and units are done already. The block's left front TOP corner is X0 Y0 Z0: x to the "
                "right, y to the back, and the part lies at Z0 and below, as in "
                "part = Box(length, width, 0.75, align=(Align.MIN, Align.MIN, Align.MAX)). The operator changes sizes without you: begin with every "
                "size and position somebody may want to change, each on a line of its own as a plain number with a short label, as in "
                "'length = 4  # Length' and 'bore = 1.375  # Bearing bore, diameter'; use the names below them, and work positions out from them "
                "(length / 2, length - inset) so that the part still fits together. A cutout from the top: "
                "part -= Pos(2, 1.5, 0) * extrude(RectangleRounded(2, 1, 0.25), -0.375). A hole: part -= Pos(x, y, 0) * Cylinder(radius, depth, "
                "align=(Align.CENTER, Align.CENTER, Align.MAX)). A tapped hole: part -= tapped_hole(\"1/4-20\", at=[(1, 1), (3, 1)], depth=0.5) "
                "(without depth it goes through). A hole with a fit, for a dowel pin or a shaft: part -= reamed_hole(0.2505, at=[(1, 1)], depth=0.5) "
                "with the reamer's size (a 1/4 dowel is pressed into 0.2495 and slides in 0.2505; metric H7 reamers go by their name: 6). "
                "Holes that a part has already, as in a STEP drawing, by their size, each a line of its own: thread_holes(\"1/4-20\", 0.201), "
                "method=\"machine_tap\", \"thread_mill\" or \"hand_tap\" when it is said; ream_holes(0.25). All sharp edges round what lies flat on top broken, "
                "a line of its own: break_edges(0.01). A size that has to be held closer than the rest, each a line of its own too: hold_size(\"hole\", 0.5, \"H7\"), or \"pocket\", \"slot\", \"boss\", \"outside\" with its size as drawn and tol(0.001) or tol(0, 0.001); tolerance(0.005) for all others, only when it is said. Letters of single lines cut into a flat face, for a part or serial number (a line of its own, nothing is subtracted): "
                "engrave(\"PN 1042\", at=(2, 1), height=0.125, depth=0.005), at being its middle, z=-0.25 on a face that is lower; engrave(\"PN 1042\") alone finds a place with room; put the text in a name of its own, "
                "text = \"PN 1042\"  # Text to engrave. A sign or name plate in a real font, carved with a V tool, a line of its own too: carve_text(\"ALOHA\", at=(2, 1), height=0.5, depth=0.06, font=\"Serif\") or \"Sans\", \\n for another line. Lines, a scale or an arrow: engrave_lines([[(0, 0), (0, 0.2)], [(1, 0), (1, 0.2)]], at=(1, 1), depth=0.005). Edges: part = fillet(part.faces().sort_by(Axis.Z)[-1].outer_wire().edges(), 0.125), or chamfer(...). "
                "A gear is never drawn by hand: part = Pos(1.1, 1.1, 0) * spur_gear(teeth=24, size=\"12 DP\", width=0.5, bore=0.5, mate=48), moved by about half its outside as it is made round X0 Y0; size may be \"module 2\", pressure \"14.5\", \"20\" or \"25\", keyway=\"usual\"; "
                "with typed_in=\"mm\" its lengths are millimetres, else inches. The same way ring_gear(teeth, size, width=0.25, mate=18), gear_rack(teeth, size, width=0.375, high=0.875), which lies along X with its tips to the back, and belt_pulley(teeth, belt=\"HTD 5M\" or \"GT2 2 mm\", \"T5\", \"XL\", \"L\", belt_wide=9, flanges=\"none\", bore=8), whose lengths are millimetres. Helical, worm and bevel gears can't be made. "
                "It is cut on three axes from every side that it needs, all in one program that stops where the part has to be turned: holes, pockets and steps may be on top, underneath and in the four sides, as in "
                "part -= Pos(2, 1.5, -0.75) * Cylinder(0.25, 0.3, align=(Align.CENTER, Align.CENTER, Align.MIN)) from below. Everything has to be seen straight from one of these six sides. Give inside corners a radius a cutter can leave.")},
        },
        "required": ["name", "units", "stock", "python"],
    },
}


def hold(a: dict) -> tuple[dict | None, str]:
    """(the model for the page, '') or (None, what is wrong with the call)"""
    python = str(a.get("python") or "").strip()
    units = "mm" if str(a.get("units") or "").strip().lower().startswith(("mm", "mil", "met")) else "inch" if str(a.get("units") or "").strip().lower().startswith("in") else ""
    name = re.sub(r"[^A-Z0-9_-]", "", str(a.get("name") or "").upper())[:8]
    if not units:
        return None, 'units is "inch" or "mm"'
    if not name:
        return None, "Give it a short name"
    if not re.search(r"^part\s*[-+&]?=", python, re.M) or len(python) > 40_000:
        return None, "python must leave the finished part in a variable called part"
    if re.search(r"^\s*(units|setup)\s*\(", python, re.M):
        return None, "Leave units() and setup() out of python: they are done already"
    python = re.sub(r"^\s*(from|import)\s+(build123d|mill)\b.*\n?", "", python, flags=re.M)
    try:
        stock = [float(a["stock"][k]) for k in "xyz"]
    except (KeyError, TypeError, ValueError):
        return None, "stock needs x, y and z"
    if not all(math.isfinite(v) and 0 < v < 10_000 for v in stock):
        return None, "stock needs x, y and z"
    return {"id": f"{next(_ids)}-{time.time_ns()}", "name": name, "units": units, "material": str(a.get("material") or "aluminum")[:60], "stock": stock, "python": python, "at": time.monotonic()}, ""


def fresh(m: dict | None) -> dict | None:
    return m if m and time.monotonic() - m["at"] < HELD_S else None
