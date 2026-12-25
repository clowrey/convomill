#!/usr/bin/env python3
"""The simulator's tool table: what a well equipped machine shop has in its drawers, in standard sizes.

    python3 make_tools.py            writes tool.tbl beside this file
    python3 make_tools.py --check    says whether tool.tbl is what this makes

T1 to T32 are the first tools this simulator had: programs name them, so they keep their numbers and sizes. End mills
are of carbide here, and say so: speeds go by that (edgeOf() in planner/part_cam.js). The others are in
groups by number:

    101-  flat end mills, inch        133-  flat end mills, metric
    161-  ball end mills, inch        173-  ball end mills, metric
    191-  corner radius end mills
    211-  face and shell mills
    221-  spot drills                 229-  centre drills
    241-  chamfer mills               256-  countersinks
    301-  fractional drills           361-  number drills
    421-  letter drills               451-  metric drills
    511-  taps, UNC and UNF           551-  taps, metric         581-  taps, NPT
    601-  thread mills
    621-  reamers, inch               651-  reamers, metric
    671-  counterbores
    701-  T-slot cutters, key seat cutters and slitting saws     731-  dovetail cutters
    741-  corner rounding mills

The words of a comment say what a tool is for (toolUse() in planner/part_cam.js) and its tag in brackets
what shape it has (server/tools/tool_profile.py). Sizes are inches: a metric tool's own size is in its comment. This
is the simulator's table: a real mill's holds the tools that are really there.
"""
from __future__ import annotations

import sys
from fractions import Fraction
from pathlib import Path

TABLE = Path(__file__).resolve().parents[2] / "linuxcnc/practice-machine/tool.tbl"
FIRST = 32                      # the lines up to this tool stay as they are


def frac(v: Fraction) -> str:
    whole, rest = divmod(v, 1)
    if whole and not rest:
        return f"{whole} in"
    return " ".join(x for x in (str(whole) if whole else "", str(rest) if rest else "") if x)


def mm(v: float) -> float:
    return v / 25.4


def num(v: float) -> str:
    return f"{v:.4f}".rstrip("0").rstrip(".")


F = Fraction
# number drills 1 to 60 and letter drills, ANSI B94.11M
NUMBER = [0.2280, 0.2210, 0.2130, 0.2090, 0.2055, 0.2040, 0.2010, 0.1990, 0.1960, 0.1935, 0.1910, 0.1890, 0.1850, 0.1820, 0.1800,
          0.1770, 0.1730, 0.1695, 0.1660, 0.1610, 0.1590, 0.1570, 0.1540, 0.1520, 0.1495, 0.1470, 0.1440, 0.1405, 0.1360, 0.1285,
          0.1200, 0.1160, 0.1130, 0.1110, 0.1100, 0.1065, 0.1040, 0.1015, 0.0995, 0.0980, 0.0960, 0.0935, 0.0890, 0.0860, 0.0820,
          0.0810, 0.0785, 0.0760, 0.0730, 0.0700, 0.0670, 0.0635, 0.0595, 0.0550, 0.0520, 0.0465, 0.0430, 0.0420, 0.0410, 0.0400]
LETTER = [0.234, 0.238, 0.242, 0.246, 0.250, 0.257, 0.261, 0.266, 0.272, 0.277, 0.281, 0.290, 0.295,
          0.302, 0.316, 0.323, 0.332, 0.339, 0.348, 0.358, 0.368, 0.377, 0.386, 0.397, 0.404, 0.413]
METRIC_DRILLS = [1, 1.2, 1.5, 1.6, 1.8, 2, 2.05, 2.2, 2.4, 2.5, 2.7, 2.8, 3, 3.2, 3.3, 3.4, 3.5, 3.7, 3.8, 4, 4.2, 4.3, 4.5, 4.8, 5, 5.2, 5.5, 5.8, 6, 6.4, 6.5, 6.6,
                 6.8, 7, 7.5, 7.8, 8, 8.4, 8.5, 8.8, 9, 9.5, 9.8, 10, 10.2, 10.5, 10.8, 11, 11.5, 12, 12.5, 13, 13.5, 14, 15.5, 16, 17.5, 18]
# (name, major diameter, threads an inch, its tap drill)
UNC = [("#2-56", 0.086, 56, "#50"), ("#3-48", 0.099, 48, "#47"), ("#4-40", 0.112, 40, "#43"), ("#5-40", 0.125, 40, "#38"), ("#6-32", 0.138, 32, "#36"), ("#8-32", 0.164, 32, "#29"),
       ("#10-24", 0.190, 24, "#25"), ("#12-24", 0.216, 24, "#16"), ("3/8-16", 0.375, 16, "5/16"), ("7/16-14", 0.4375, 14, "U"), ("1/2-13", 0.5, 13, "27/64"),
       ("9/16-12", 0.5625, 12, "31/64"), ("5/8-11", 0.625, 11, "17/32"), ("3/4-10", 0.75, 10, "21/32"), ("7/8-9", 0.875, 9, "49/64"), ("1-8", 1.0, 8, "7/8")]
UNF = [("#0-80", 0.060, 80, "3/64"), ("#2-64", 0.086, 64, "#50"), ("#4-48", 0.112, 48, "#42"), ("#6-40", 0.138, 40, "#33"), ("#8-36", 0.164, 36, "#29"), ("#10-32", 0.190, 32, "#21"),
       ("1/4-28", 0.25, 28, "#3"), ("5/16-24", 0.3125, 24, "I"), ("3/8-24", 0.375, 24, "Q"), ("7/16-20", 0.4375, 20, "25/64"), ("1/2-20", 0.5, 20, "29/64"),
       ("9/16-18", 0.5625, 18, "33/64"), ("5/8-18", 0.625, 18, "37/64"), ("3/4-16", 0.75, 16, "11/16")]
METRIC_TAPS = [(2, 0.4), (2.5, 0.45), (3, 0.5), (4, 0.7), (5, 0.8), (6, 1), (8, 1.25), (10, 1.5), (12, 1.75), (14, 2), (16, 2), (18, 2.5), (20, 2.5), (24, 3),
               (8, 1), (10, 1), (10, 1.25), (12, 1.25), (12, 1.5), (14, 1.5), (16, 1.5), (20, 1.5)]
NPT = [("1/16-27", 0.3125, "C"), ("1/8-27", 0.405, "Q"), ("1/4-18", 0.540, "7/16"), ("3/8-18", 0.675, "9/16"), ("1/2-14", 0.840, "45/64"), ("3/4-14", 1.050, "29/32")]
SCREWS = [("#4", 0.219), ("#5", 0.250), ("#6", 0.281), ("#8", 0.3125), ("#10", 0.375), ("1/4", 0.4375), ("5/16", 0.53125), ("3/8", 0.625), ("7/16", 0.71875), ("1/2", 0.8125)]
METRIC_SCREWS = [(3, 6.5), (4, 8), (5, 10), (6, 11), (8, 15), (10, 18), (12, 20)]


def groups() -> list[tuple[int, list[tuple[float, str]]]]:
    """(first number, [(diameter in inches, comment)]) for each group"""
    have = {F(n, 16) for n in range(2, 17)}             # T1 to T15
    ends = [F(1, 32), F(3, 64), F(1, 16), F(5, 64), F(3, 32), F(7, 64), F(9, 64), F(5, 32), F(11, 64), F(13, 64), F(7, 32), F(15, 64), F(9, 32), F(11, 32), F(13, 32), F(15, 32),
            F(9, 8), F(5, 4), F(3, 2), F(2)]
    out = []

    def add(first, tools):
        out.append((first, tools))

    add(101, [(float(d), f"{frac(d)} end mill, {'4' if d >= F(3, 4) else '2'} flute") for d in ends if d not in have])
    add(133, [(mm(d), f"{num(d)} mm end mill") for d in (0.5, 0.8, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6, 7, 8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 25)])
    add(161, [(float(d), f"[BALL] {frac(d)} ball end mill") for d in (F(1, 32), F(3, 64), F(1, 16), F(3, 32), F(5, 32), F(3, 16), F(5, 16), F(3, 8), F(5, 8), F(3, 4), F(1))])
    add(173, [(mm(d), f"[BALL] {num(d)} mm ball end mill") for d in (1, 1.5, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20)])
    add(191, [(float(d), f"[BULL R{num(r)}] {frac(d)} end mill with {num(r)} corner radius") for d, r in (
        (F(1, 8), 0.015), (F(3, 16), 0.015), (F(1, 4), 0.015), (F(1, 4), 0.03), (F(1, 4), 0.06), (F(3, 8), 0.03), (F(3, 8), 0.06), (F(1, 2), 0.03), (F(1, 2), 0.06), (F(1, 2), 0.125), (F(5, 8), 0.06), (F(3, 4), 0.03), (F(3, 4), 0.06), (F(3, 4), 0.125), (F(1), 0.06), (F(1), 0.125))])
    add(211, [(d, f"{t} face mill, {n} inserts") for d, t, n in ((1.5, "1 1/2 in", 3), (2, "2 in", 4), (2.5, "2 1/2 in", 5), (3, "3 in", 6), (4, "4 in", 8), (mm(40), "40 mm", 4), (mm(50), "50 mm", 5), (mm(63), "63 mm", 6))] + [(2.5, "2 1/2 in fly cutter")])
    add(221, [(float(d), f"[CHAMFER {a}] {frac(d)} {a}-deg spot drill") for d, a in ((F(1, 8), 90), (F(1, 4), 90), (F(3, 8), 90), (F(5, 8), 90), (F(1, 4), 120), (F(3, 8), 120), (F(1, 2), 120))])
    add(229, [(d, f"[CHAMFER 60 T{num(t)}] #{n} center drill") for n, d, t in ((1, 0.125, 0.047), (2, 0.1875, 0.078), (3, 0.25, 0.109), (4, 0.3125, 0.125), (5, 0.4375, 0.1875), (6, 0.5, 0.21875))])
    add(241, [(float(d), f"[CHAMFER {a}] {frac(d)} {a}-deg chamfer mill") for a, sizes in ((90, (F(1, 8), F(3, 16), F(1, 4), F(3, 8), F(1, 2), F(3, 4), F(1))), (60, (F(1, 4), F(3, 8), F(1, 2), F(3, 4))), (120, (F(1, 4), F(3, 8), F(1, 2), F(3, 4)))) for d in sizes])
    add(256, [(float(d), f"[CHAMFER {a}] {frac(d)} {a}-deg countersink") for a, sizes in ((82, (F(1, 4), F(3, 8), F(1, 2), F(1))), (90, (F(1, 4), F(1, 2), F(3, 4), F(1))), (100, (F(3, 8), F(1, 2), F(3, 4))), (60, (F(1, 2), F(3, 4), F(1)))) for d in sizes])
    add(301, [(float(d), f"[DRILL 118] {frac(d)} drill") for d in [F(n, 64) for n in range(2, 49)] + [F(n, 32) for n in range(25, 33)]])
    add(361, [(d, f"[DRILL 118] #{n} drill") for n, d in enumerate(NUMBER, 1) if n != 7])                    # T24 is the #7
    add(421, [(d, f"[DRILL 118] {chr(65 + i)} drill") for i, d in enumerate(LETTER) if chr(65 + i) not in "FHE"])      # T23, T25; E is 1/4
    add(451, [(mm(d), f"[DRILL 118] {num(d)} mm drill") for d in METRIC_DRILLS])
    add(511, [(d, f"{t} tap for a {drill} hole") for t, d, _n, drill in UNC + UNF])
    add(551, [(mm(d), f"M{num(d)}x{num(p)} tap for a {num(d - p)} mm hole") for d, p in METRIC_TAPS])
    add(581, [(d, f"{t} NPT tap for a {drill} hole") for t, d, drill in NPT])
    add(601, [(d, f"[TSLOT H{num(h)} N{num(n)}] {what} single-point thread mill{', 3 flute' if d > 0.11 else ''}") for d, h, n, what in (
        (0.075, 0.015, 0.045, "#4 and up"), (0.1, 0.02, 0.06, "#6 and up"), (0.12, 0.025, 0.075, "#8 and up"), (0.24, 0.05, 0.16, "5/16 and up"), (0.3, 0.06, 0.2, "3/8 and up"), (0.37, 0.08, 0.25, "1/2 and up"), (0.495, 0.1, 0.34, "5/8 and up"),
        (mm(2.4), 0.016, 0.055, "M3 and up"), (mm(3.9), 0.03, 0.09, "M5 and up"), (mm(7.7), 0.06, 0.19, "M10 and up"))])
    add(621, [(float(d) + o, f"{frac(d)} reamer{w}") for d in (F(1, 8), F(3, 16), F(1, 4), F(5, 16), F(3, 8), F(7, 16), F(1, 2), F(5, 8), F(3, 4)) for o, w in ((-0.0005, ", 0.0005 under for a press fit"), (0, ""), (0.0005, ", 0.0005 over for a slip fit"))])
    add(651, [(mm(d), f"{num(d)} mm H7 reamer") for d in (2, 2.5, 3, 4, 5, 6, 7, 8, 10, 12, 14, 16, 20)])
    add(671, [(d, f"{s} socket head screw counterbore") for s, d in SCREWS] + [(mm(d), f"M{s} socket head screw counterbore") for s, d in METRIC_SCREWS])
    add(701, [(d, f"[TSLOT H{num(h)} N{num(n)}] {t} T-slot cutter") for d, h, n, t in ((0.5625, 0.234, 0.25, "1/4"), (0.6875, 0.266, 0.3125, "5/16"), (0.8125, 0.328, 0.40625, "3/8"), (0.96875, 0.391, 0.5, "1/2"), (1.25, 0.484, 0.65625, "5/8"))]
        + [(d, f"[TSLOT H{num(h)} N{num(n)}] #{t} key seat cutter") for d, h, n, t in ((0.5, 0.0625, 0.19, 204), (0.5, 0.125, 0.19, 404), (0.625, 0.125, 0.25, 405), (0.75, 0.125, 0.25, 406), (0.75, 0.1875, 0.25, 606), (0.875, 0.1875, 0.3, 607), (1, 0.25, 0.35, 808))]
        + [(d, f"[TSLOT H{num(h)} N{num(n)}] {t} slitting saw") for d, h, n, t in ((2, 0.03125, 0.75, "2 x 1/32"), (2.5, 0.0625, 1, "2 1/2 x 1/16"), (3, 0.0938, 1, "3 x 3/32"), (3, 0.125, 1, "3 x 1/8"))])
    add(731, [(float(d), f"{frac(d)} {a}-deg dovetail cutter") for d, a in ((F(3, 8), 45), (F(1, 2), 45), (F(3, 4), 45), (F(1), 45), (F(3, 8), 60), (F(1, 2), 60), (F(3, 4), 60), (F(1), 60))])
    add(741, [(d, f"{frac(r)} R corner rounding mill, {small} small end, 4 flute") for r, d, small in ((F(1, 32), 0.3125, "1/4"), (F(1, 16), 0.4375, "1/4"), (F(3, 32), 0.5, "1/4"), (F(1, 8), 0.625, "1/4"), (F(3, 16), 0.875, "3/8"), (F(1, 4), 1.0, "3/8"))])
    return out


def lines() -> list[str]:
    kept = [line for line in TABLE.read_text(encoding="utf-8").splitlines() if line.startswith("T") and int(line.split()[0][1:]) <= FIRST]
    seen = {int(line.split()[0][1:]) for line in kept}
    for first, tools in groups():
        for i, (d, comment) in enumerate(tools):
            t = first + i
            assert t not in seen and t < 1000, f"T{t} is there twice: {comment}"
            seen.add(t)
            kept.append(f"T{t} P{t} D{num(round(d, 4)) if abs(d - round(d, 4)) < 1e-9 else f'{d:.5f}'.rstrip('0')} Z0 ;{comment}{', carbide' if 'end mill' in comment else ''}, sim tool")
    return kept


if __name__ == "__main__":
    text = "\n".join(lines()) + "\n"
    if "--check" in sys.argv:
        sys.exit(0 if TABLE.read_text(encoding="utf-8") == text else "tool.tbl is not what make_tools.py makes: run it")
    TABLE.write_text(text, encoding="utf-8")
    print(f"{len(text.splitlines())} tools")
