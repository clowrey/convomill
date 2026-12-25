"""Check the machine: the program of the test ring. A round boss is left standing in the middle of a square block and finished in two
bands: the upper one clockwise, the lower one, a little wider, anticlockwise. What the mill loses when an axis turns round makes the two
bands out of round in opposite ways, and X and Y out of square in the same way (check_sums.ring). Nicks in the top edge show where to
measure across: beside the places where an axis turns round, where there would be a step in the wall.

It is an ordinary G-code program in the list of programs: it is looked at, simulated and cut like any other. Zero is the middle of the
block, on top. The cutter comes down beside the block only, and goes round it from outside inwards.
"""
from __future__ import annotations

import math

NAME = "CHECK_RING.ngc"
WIDER = 0.03                     # the lower band stands out by so much all round, so that its cut does not reach the upper one
LEAVE = 0.02                     # for finishing
# (feet a minute, inches a tooth of a 1/2 in cutter): easy on a light mill, for high-speed steel with two edges
STOCK = {"aluminium": (250, 0.003), "steel": (70, 0.002), "plastic": (300, 0.004)}


def why_not(dia: float, block: float, high: float, cutter: float) -> str:
    """What is wrong with these sizes, inches; "" when nothing is"""
    if not 1.0 <= dia <= 8:
        return "The ring: 1 to 8 in across (25 to 200 mm)"
    if not 0.24 <= cutter <= 1.01:
        return "Take an end mill of 1/4 to 1 in (6 to 25 mm)"
    if cutter > dia / 2:
        return "That cutter is too big for this ring"
    if not dia + 2 * WIDER + 0.02 <= block <= dia + 2:
        return "The block has to be a little wider than the ring, and at most 2 in (50 mm)"
    if not 0.1 <= high <= 0.5:
        return "Each band: 0.1 to 0.5 in high (3 to 12 mm)"
    return ""


def program(tool: int, cutter: float, dia: float = 2.5, block: float = 2.75, high: float = 0.2, stuff: str = "aluminium", top_rpm: float = 2500, mm: bool = False) -> str:
    """The G-code. Lengths in inches; mm: written in millimetres."""
    k, r = (25.4 if mm else 1.0), cutter / 2
    n = lambda v: f"{v * k:.{3 if mm else 4}f}".rstrip("0").rstrip(".") if abs(v * k) > 5e-5 else "0"  # noqa: E731
    feet, tooth = STOCK[stuff]
    rpm = max(100, min(top_rpm, feet * 12 / math.pi / cutter))
    rpm = int(rpm // 10 * 10)
    feed = rpm * 2 * tooth * min(1.0, cutter / 0.5)
    one, two = dia / 2 + r, dia / 2 + WIDER + r                    # where the cutter's middle goes round for the two bands
    start = block / 2 * math.sqrt(2) + r + 0.1                     # clear of the block's corners
    out = [f"(Test ring {n(dia)} {'mm' if mm else 'in'} for Check the machine)", f"(Block {n(block)} square, at least {n(2 * high + 0.1)} high above the vise. Zero: its middle, on top)",
           f"(Upper band cut clockwise, lower band anticlockwise and {n(2 * WIDER)} wider. Measure across at the nicks)",
           f"{'G21' if mm else 'G20'} G17 G40 G80 G90 G94", "G54", f"T{tool} M6 G43 H{tool}", f"S{rpm} M3", f"G0 X{n(start)} Y0", f"G0 Z{n(0.5)}"]

    def down(z):
        out.extend([f"G0 X{n(start)} Y0", f"G0 Z{n(z + 0.1)}", f"G1 Z{n(z)} F{n(feed)}"])

    def round_(rad, turn="G2", f=feed):
        """once round, from X+"""
        out.extend([f"G1 X{n(rad)} F{n(f)}", f"{turn} X{n(rad)} Y0 I{n(-rad)} J0 F{n(f)}"])

    def rough(to, z):
        rad, step = start, 0.4 * cutter
        down(z)
        while rad > to + 1e-6:
            rad = max(to, rad - step)
            round_(rad)
        out.append(f"G1 X{n(start)} F{n(feed * 3)}")
    layers, bite = 2 * high, min(high, 0.4 * cutter)
    count = math.ceil(layers / bite - 1e-9)
    for i in range(1, count + 1):
        rough(two + LEAVE, -layers * i / count)
    for i in range(1, (upper := math.ceil(high / bite - 1e-9)) + 1):
        down(-high * i / upper)
        round_(one + LEAVE)
        out.append(f"G1 X{n(start)} F{n(feed * 3)}")

    def finish(rad, z, turn):
        """in and out aslant, twice round: the second time takes what the cutter gave way"""
        side, a, slow = (1 if turn == "G2" else -1), LEAVE + 0.1, feed * 0.6
        out.extend([f"G0 X{n(start)} Y0", f"G0 Z{n(z + 0.1)}", f"G0 X{n(start)} Y{n(side * a)}", f"G1 Z{n(z)} F{n(feed)}", f"G1 X{n(rad + a)} F{n(feed)}", f"G1 X{n(rad)} Y0 F{n(slow)}"])
        out.extend([f"{turn} X{n(rad)} Y0 I{n(-rad)} J0 F{n(slow)}"] * 2)
        out.extend([f"G1 X{n(rad + a)} Y{n(-side * a)}", f"G1 X{n(start)} F{n(feed * 3)}", f"G0 Z{n(0.5)}"])
    out.append(f"G0 Z{n(0.5)}")
    finish(two, -layers, "G3")
    finish(one, -high, "G2")
    # nicks in the top edge, where to measure across
    out.append("(Nicks: measure across just under them)")
    for i in range(8):
        a = math.radians(22.5 + 45 * i)
        far, near = dia / 2 + r + 0.1, dia / 2 + r - 0.02
        out.extend([f"G0 X{n(far * math.cos(a))} Y{n(far * math.sin(a))}", f"G0 Z{n(0.1)}", f"G1 Z{n(-0.02)} F{n(feed)}", f"G1 X{n(near * math.cos(a))} Y{n(near * math.sin(a))}",
                    f"G1 X{n(far * math.cos(a))} Y{n(far * math.sin(a))}", f"G0 Z{n(0.5)}"])
    return "\n".join([*out, "M5", "M30", ""])
